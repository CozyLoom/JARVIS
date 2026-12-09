package com.jarvis.assistant.system

import android.app.NotificationManager
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.provider.AlarmClock
import android.provider.CallLog
import android.provider.ContactsContract
import android.provider.MediaStore
import android.provider.Settings
import android.telephony.SmsManager
import android.view.KeyEvent
import org.json.JSONArray
import org.json.JSONObject

class SystemControlManager(private val context: Context) {

    fun openAppByName(appName: String): Boolean {
        val pm = context.packageManager
        val intent = Intent(Intent.ACTION_MAIN, null).addCategory(Intent.CATEGORY_LAUNCHER)
        val apps = pm.queryIntentActivities(intent, 0)
        val target = appName.trim().lowercase()

        val match = apps.firstOrNull {
            it.loadLabel(pm).toString().lowercase().contains(target) ||
                it.activityInfo.packageName.lowercase().contains(target)
        } ?: return false

        val launch = pm.getLaunchIntentForPackage(match.activityInfo.packageName) ?: return false
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(launch)
        return true
    }

    fun openDeepLink(url: String): Boolean = runCatching {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        true
    }.getOrDefault(false)

    fun makePhoneCall(number: String): Boolean {
        val hasPerm = context.checkSelfPermission(android.Manifest.permission.CALL_PHONE) ==
            PackageManager.PERMISSION_GRANTED
        val action = if (hasPerm) Intent.ACTION_CALL else Intent.ACTION_DIAL
        val intent = Intent(action, Uri.parse("tel:${Uri.encode(number)}")).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        return true
    }

    @Suppress("DEPRECATION")
    fun sendSms(number: String, message: String): Boolean {
        if (context.checkSelfPermission(android.Manifest.permission.SEND_SMS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            return false
        }
        val sms = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            context.getSystemService(SmsManager::class.java)
        } else {
            SmsManager.getDefault()
        }
        val parts = sms.divideMessage(message)
        sms.sendMultipartTextMessage(number, null, parts, null, null)
        return true
    }

    fun readContacts(query: String = ""): JSONArray {
        val out = JSONArray()
        if (context.checkSelfPermission(android.Manifest.permission.READ_CONTACTS) !=
            PackageManager.PERMISSION_GRANTED
        ) return out

        val cursor = context.contentResolver.query(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            arrayOf(
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                ContactsContract.CommonDataKinds.Phone.NUMBER
            ),
            null,
            null,
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC"
        ) ?: return out

        val q = query.trim().lowercase()
        cursor.use {
            while (it.moveToNext() && out.length() < 30) {
                val name = it.getString(0) ?: continue
                val number = it.getString(1) ?: continue
                if (q.isEmpty() || name.lowercase().contains(q)) {
                    out.put(JSONObject().put("name", name).put("number", number))
                }
            }
        }
        return out
    }

    fun readRecentCalls(): JSONArray {
        val out = JSONArray()
        if (context.checkSelfPermission(android.Manifest.permission.READ_CALL_LOG) !=
            PackageManager.PERMISSION_GRANTED
        ) return out

        val cursor = context.contentResolver.query(
            CallLog.Calls.CONTENT_URI,
            arrayOf(CallLog.Calls.CACHED_NAME, CallLog.Calls.NUMBER, CallLog.Calls.TYPE),
            null,
            null,
            "${CallLog.Calls.DATE} DESC"
        ) ?: return out

        cursor.use {
            while (it.moveToNext() && out.length() < 15) {
                out.put(
                    JSONObject()
                        .put("name", it.getString(0) ?: "Unknown")
                        .put("number", it.getString(1) ?: "")
                        .put("type", it.getInt(2))
                )
            }
        }
        return out
    }

    fun setSystemSetting(setting: String, value: String): String {
        return when (setting.lowercase()) {
            "wifi" -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    context.startActivity(
                        Intent(Settings.Panel.ACTION_WIFI).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    )
                    "Opened Wi-Fi quick panel."
                } else {
                    context.startActivity(
                        Intent(Settings.ACTION_WIFI_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    )
                    "Opened Wi-Fi settings."
                }
            }
            "bluetooth" -> {
                val mgr = context.getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager
                val adapter: BluetoothAdapter? = mgr.adapter
                context.startActivity(
                    Intent(Settings.ACTION_BLUETOOTH_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
                "Opened Bluetooth settings (enabled=${adapter?.isEnabled == true})."
            }
            "brightness" -> {
                if (!Settings.System.canWrite(context)) return "WRITE_SETTINGS permission needed."
                val level = value.toIntOrNull()?.coerceIn(10, 255) ?: 140
                Settings.System.putInt(
                    context.contentResolver,
                    Settings.System.SCREEN_BRIGHTNESS_MODE,
                    Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL
                )
                Settings.System.putInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS, level)
                "Brightness set to $level."
            }
            "volume" -> {
                val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
                val pct = value.toIntOrNull()?.coerceIn(0, 100) ?: 50
                val target = (max * pct) / 100
                audio.setStreamVolume(AudioManager.STREAM_MUSIC, target, AudioManager.FLAG_SHOW_UI)
                "Media volume set to $pct%."
            }
            "flashlight" -> {
                val cam = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
                val id = cam.cameraIdList.firstOrNull() ?: return "No camera flash found."
                val on = value.equals("on", ignoreCase = true) || value == "true"
                cam.setTorchMode(id, on)
                if (on) "Flashlight turned on." else "Flashlight turned off."
            }
            "dnd" -> {
                val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                if (!nm.isNotificationPolicyAccessGranted) return "Do Not Disturb access needed."
                val on = value.equals("on", ignoreCase = true)
                nm.setInterruptionFilter(
                    if (on) NotificationManager.INTERRUPTION_FILTER_NONE
                    else NotificationManager.INTERRUPTION_FILTER_ALL
                )
                if (on) "Do Not Disturb enabled." else "Do Not Disturb turned off."
            }
            "rotation" -> {
                if (!Settings.System.canWrite(context)) return "WRITE_SETTINGS permission needed."
                val on = if (value.equals("on", ignoreCase = true)) 1 else 0
                Settings.System.putInt(
                    context.contentResolver,
                    Settings.System.ACCELEROMETER_ROTATION,
                    on
                )
                if (on == 1) "Auto-rotate enabled." else "Auto-rotate locked."
            }
            else -> "Unsupported setting: $setting"
        }
    }

    fun setAlarm(hour: Int, minute: Int, label: String): Boolean {
        val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
            putExtra(AlarmClock.EXTRA_HOUR, hour)
            putExtra(AlarmClock.EXTRA_MINUTES, minute)
            putExtra(AlarmClock.EXTRA_MESSAGE, label)
            putExtra(AlarmClock.EXTRA_SKIP_UI, true)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        return true
    }

    fun setTimer(seconds: Int, label: String): Boolean {
        val intent = Intent(AlarmClock.ACTION_SET_TIMER).apply {
            putExtra(AlarmClock.EXTRA_LENGTH, seconds)
            putExtra(AlarmClock.EXTRA_MESSAGE, label)
            putExtra(AlarmClock.EXTRA_SKIP_UI, true)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        return true
    }

    fun controlMedia(action: String): String {
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val keyCode = when (action.lowercase()) {
            "play" -> KeyEvent.KEYCODE_MEDIA_PLAY
            "pause" -> KeyEvent.KEYCODE_MEDIA_PAUSE
            "next" -> KeyEvent.KEYCODE_MEDIA_NEXT
            "previous" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS
            else -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
        }
        audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, keyCode))
        audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, keyCode))
        return "Media $action sent."
    }

    fun searchMediaFiles(query: String): JSONArray {
        val out = JSONArray()
        val uri = MediaStore.Files.getContentUri("external")
        val cursor = context.contentResolver.query(
            uri,
            arrayOf(MediaStore.Files.FileColumns.DISPLAY_NAME, MediaStore.Files.FileColumns.DATA),
            "${MediaStore.Files.FileColumns.DISPLAY_NAME} LIKE ?",
            arrayOf("%$query%"),
            null
        ) ?: return out

        cursor.use {
            while (it.moveToNext() && out.length() < 15) {
                out.put(
                    JSONObject()
                        .put("name", it.getString(0) ?: "")
                        .put("path", it.getString(1) ?: "")
                )
            }
        }
        return out
    }
}
