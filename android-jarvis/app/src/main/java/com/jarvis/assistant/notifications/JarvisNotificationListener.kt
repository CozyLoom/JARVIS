package com.jarvis.assistant.notifications

import android.app.Notification
import android.app.RemoteInput
import android.content.Intent
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONArray
import org.json.JSONObject

class JarvisNotificationListener : NotificationListenerService() {

    override fun onListenerConnected() {
        super.onListenerConnected()
        instance = this
    }

    override fun onListenerDisconnected() {
        if (instance === this) instance = null
        super.onListenerDisconnected()
    }

    fun readActiveNotifications(): JSONArray {
        val out = JSONArray()
        val list: Array<StatusBarNotification> = activeNotifications ?: return out
        for (sbn in list.take(25)) {
            val extras = sbn.notification.extras
            val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
            val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty()
            if (title.isBlank() && text.isBlank()) continue
            out.put(
                JSONObject()
                    .put("key", sbn.key)
                    .put("app", sbn.packageName)
                    .put("title", title)
                    .put("text", text)
                    .put("canReply", findReplyAction(sbn) != null)
            )
        }
        return out
    }

    fun dismissNotification(key: String): Boolean {
        return runCatching {
            cancelNotification(key)
            true
        }.getOrDefault(false)
    }

    fun replyToNotification(key: String, replyText: String): Boolean {
        val sbn = activeNotifications?.firstOrNull { it.key == key } ?: return false
        val pair = findReplyAction(sbn) ?: return false
        val (action, remoteInput) = pair
        val intent = Intent()
        val bundle = Bundle().apply {
            putCharSequence(remoteInput.resultKey, replyText)
        }
        RemoteInput.addResultsToIntent(arrayOf(remoteInput), intent, bundle)
        return runCatching {
            action.actionIntent.send(this, 0, intent)
            true
        }.getOrDefault(false)
    }

    private fun findReplyAction(sbn: StatusBarNotification): Pair<Notification.Action, RemoteInput>? {
        val actions = sbn.notification.actions ?: return null
        for (action in actions) {
            val inputs = action.remoteInputs ?: continue
            if (inputs.isNotEmpty()) {
                return action to inputs[0]
            }
        }
        return null
    }

    companion object {
        @Volatile
        var instance: JarvisNotificationListener? = null
    }
}
