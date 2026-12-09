package com.jarvis.assistant.tools

import com.jarvis.assistant.accessibility.JarvisAccessibilityService
import com.jarvis.assistant.notifications.JarvisNotificationListener
import com.jarvis.assistant.safety.SafetyGuard
import com.jarvis.assistant.system.ScreenCaptureService
import com.jarvis.assistant.system.SystemControlManager
import org.json.JSONArray
import org.json.JSONObject

class ToolRegistry(
    private val systemControl: SystemControlManager,
    private val safety: SafetyGuard
) {

    fun geminiFunctionDeclarations(): JSONArray {
        return JSONArray()
            .put(decl("readScreen", "Read UI elements on the active phone screen.", emptyMap()))
            .put(
                decl(
                    "openApp",
                    "Launch an installed app by name.",
                    mapOf("appName" to "string")
                )
            )
            .put(
                decl(
                    "tapElement",
                    "Tap a button or item on screen matching visible text or description.",
                    mapOf("query" to "string")
                )
            )
            .put(
                decl(
                    "typeText",
                    "Type English text into the focused field or matching input hint.",
                    mapOf("text" to "string", "targetHint" to "string")
                )
            )
            .put(
                decl(
                    "scroll",
                    "Scroll the screen up or down.",
                    mapOf("direction" to "string")
                )
            )
            .put(
                decl(
                    "pressNav",
                    "Press a system action: back, home, recents, or notifications.",
                    mapOf("action" to "string")
                )
            )
            .put(
                decl(
                    "makeCall",
                    "Place a phone call to a number (asks user confirmation first).",
                    mapOf("number" to "string", "contactName" to "string")
                )
            )
            .put(
                decl(
                    "sendSms",
                    "Send an SMS message (asks user confirmation first).",
                    mapOf("number" to "string", "message" to "string")
                )
            )
            .put(
                decl(
                    "setSetting",
                    "Change a phone setting: wifi, bluetooth, brightness, volume, flashlight, dnd, rotation.",
                    mapOf("setting" to "string", "value" to "string")
                )
            )
            .put(
                decl(
                    "readNotifications",
                    "Read active notifications on the phone.",
                    emptyMap()
                )
            )
            .put(
                decl(
                    "replyNotification",
                    "Reply to a notification key (asks user confirmation first).",
                    mapOf("key" to "string", "replyText" to "string")
                )
            )
            .put(
                decl(
                    "controlMedia",
                    "Control media playback: play, pause, next, previous.",
                    mapOf("action" to "string")
                )
            )
            .put(
                decl(
                    "captureScreen",
                    "Take a screenshot to answer what is currently on screen.",
                    emptyMap()
                )
            )
            .put(decl("pauseJarvis", "Pause JARVIS actions immediately.", emptyMap()))
    }

    suspend fun execute(name: String, args: JSONObject): JSONObject {
        if (safety.isPaused.value && name != "pauseJarvis") {
            return JSONObject().put("error", "JARVIS is currently paused.")
        }

        val a11y = JarvisAccessibilityService.instance
        val activePkg = a11y?.currentPackageName().orEmpty()

        // Block reading or typing in banking/payment/password apps unless explicitly allowed each time
        if (activePkg.isNotEmpty() && safety.isSensitiveApp(activePkg) &&
            name in setOf("readScreen", "tapElement", "typeText", "captureScreen")
        ) {
            val allowed = safety.requestConfirmation(
                title = "Allow sensitive app access?",
                description = "JARVIS is trying to $name inside $activePkg. Allow this once?"
            )
            if (!allowed) {
                safety.logAction(name, "Blocked on sensitive app $activePkg", "DENIED")
                return JSONObject().put("error", "User denied access to sensitive app.")
            }
        }

        val summary = "$name ${args.toString()}"
        if (safety.requiresConfirmation(name, summary)) {
            val approved = safety.requestConfirmation(
                title = "Confirm $name",
                description = "Allow JARVIS to run: $summary"
            )
            if (!approved) {
                return JSONObject().put("error", "Action cancelled by user confirmation.")
            }
        }

        val result = when (name) {
            "readScreen" -> a11y?.readScreenSummary(allowSensitive = false)
                ?: JSONObject().put("error", "Accessibility Service is not enabled.")

            "openApp" -> {
                val app = args.optString("appName")
                JSONObject().put("ok", systemControl.openAppByName(app))
            }

            "tapElement" -> {
                val q = args.optString("query")
                JSONObject().put("ok", a11y?.tapElementByTextOrBounds(q) ?: false)
            }

            "typeText" -> {
                val text = args.optString("text")
                val hint = args.optString("targetHint")
                val ok = a11y?.typeIntoFocusedOrField(text, hint, allowPasswordField = false) ?: false
                JSONObject().put("ok", ok)
            }

            "scroll" -> {
                val dir = args.optString("direction", "down")
                JSONObject().put("ok", a11y?.scroll(dir) ?: false)
            }

            "pressNav" -> {
                val action = args.optString("action").lowercase()
                val ok = when (action) {
                    "back" -> a11y?.pressBack() ?: false
                    "home" -> a11y?.pressHome() ?: false
                    "recents" -> a11y?.pressRecents() ?: false
                    "notifications" -> a11y?.openNotificationShade() ?: false
                    else -> false
                }
                JSONObject().put("ok", ok)
            }

            "makeCall" -> {
                val num = args.optString("number")
                JSONObject().put("ok", systemControl.makePhoneCall(num))
            }

            "sendSms" -> {
                val num = args.optString("number")
                val msg = args.optString("message")
                JSONObject().put("ok", systemControl.sendSms(num, msg))
            }

            "setSetting" -> {
                val msg = systemControl.setSystemSetting(
                    args.optString("setting"),
                    args.optString("value")
                )
                JSONObject().put("result", msg)
            }

            "readNotifications" -> {
                val list = JarvisNotificationListener.instance?.readActiveNotifications()
                    ?: JSONArray()
                JSONObject().put("notifications", list)
            }

            "replyNotification" -> {
                val ok = JarvisNotificationListener.instance?.replyToNotification(
                    args.optString("key"),
                    args.optString("replyText")
                ) ?: false
                JSONObject().put("ok", ok)
            }

            "controlMedia" -> JSONObject().put(
                "result",
                systemControl.controlMedia(args.optString("action", "toggle"))
            )

            "captureScreen" -> {
                val b64 = ScreenCaptureService.instance?.captureScreenBase64()
                    ?: a11y?.takeScreenshotBase64()
                JSONObject().put("hasImage", b64 != null)
            }

            "pauseJarvis" -> {
                safety.setPaused(true, "Voice/tool command")
                JSONObject().put("paused", true)
            }

            else -> JSONObject().put("error", "Unknown tool: $name")
        }

        safety.logAction(name, args.toString(), "EXECUTED")
        return result
    }

    private fun decl(name: String, description: String, props: Map<String, String>): JSONObject {
        val properties = JSONObject()
        val required = JSONArray()
        props.forEach { (k, t) ->
            properties.put(k, JSONObject().put("type", t.uppercase()))
            required.put(k)
        }
        return JSONObject()
            .put("name", name)
            .put("description", description)
            .put(
                "parameters",
                JSONObject()
                    .put("type", "OBJECT")
                    .put("properties", properties)
                    .put("required", required)
            )
    }
}
