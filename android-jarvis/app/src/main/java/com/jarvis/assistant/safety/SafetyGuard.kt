package com.jarvis.assistant.safety

import com.jarvis.assistant.security.SecureVault
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class ActivityLogEntry(
    val timestamp: String,
    val action: String,
    val detail: String,
    val status: String
)

data class PendingConfirmation(
    val title: String,
    val description: String,
    val deferred: CompletableDeferred<Boolean>
)

class SafetyGuard(private val vault: SecureVault) {

    private val _isPaused = MutableStateFlow(false)
    val isPaused: StateFlow<Boolean> = _isPaused

    private val _pendingConfirmation = MutableStateFlow<PendingConfirmation?>(null)
    val pendingConfirmation: StateFlow<PendingConfirmation?> = _pendingConfirmation

    private val _activityLog = MutableStateFlow<List<ActivityLogEntry>>(loadInitialLog())
    val activityLog: StateFlow<List<ActivityLogEntry>> = _activityLog

    private val timeFmt = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US)

    private val sensitivePackages = listOf(
        "bank", "wallet", "paypal", "venmo", "cash", "stripe",
        "revolut", "monzo", "wise", "momo", "airtelmoney", "mpesa",
        "authenticator", "1password", "bitwarden", "lastpass", "pay"
    )

    private val highRiskToolNames = setOf(
        "sendSms", "makeCall", "replyNotification", "deleteFile",
        "uninstallApp", "installApp", "sendEmail"
    )

    private val sensitiveKeywords = listOf(
        "pay", "purchase", "buy", "checkout", "transfer", "send money",
        "delete", "remove", "erase", "password", "pin", "passcode",
        "uninstall", "install", "post", "publish", "tweet", "share publicly"
    )

    fun setPaused(paused: Boolean, reason: String) {
        _isPaused.value = paused
        logAction(if (paused) "pauseJarvis" else "resumeJarvis", reason, "OK")
    }

    fun isSensitiveApp(packageName: String): Boolean {
        val lower = packageName.lowercase(Locale.US)
        return sensitivePackages.any { lower.contains(it) }
    }

    fun requiresConfirmation(toolName: String, summary: String): Boolean {
        if (toolName in highRiskToolNames) return true
        val lower = summary.lowercase(Locale.US)
        return sensitiveKeywords.any { lower.contains(it) }
    }

    suspend fun requestConfirmation(title: String, description: String): Boolean {
        val deferred = CompletableDeferred<Boolean>()
        _pendingConfirmation.value = PendingConfirmation(title, description, deferred)
        val approved = deferred.await()
        _pendingConfirmation.value = null
        logAction("confirm:$title", description, if (approved) "APPROVED" else "DENIED")
        return approved
    }

    fun resolveConfirmation(approved: Boolean) {
        _pendingConfirmation.value?.deferred?.complete(approved)
    }

    fun cancelAllPending() {
        _pendingConfirmation.value?.deferred?.complete(false)
        _pendingConfirmation.value = null
    }

    fun logAction(action: String, detail: String, status: String) {
        val entry = ActivityLogEntry(
            timestamp = timeFmt.format(Date()),
            action = action,
            detail = detail,
            status = status
        )
        val updated = (listOf(entry) + _activityLog.value).take(200)
        _activityLog.value = updated

        val json = JSONArray()
        updated.forEach {
            json.put(
                JSONObject()
                    .put("timestamp", it.timestamp)
                    .put("action", it.action)
                    .put("detail", it.detail)
                    .put("status", it.status)
            )
        }
        vault.saveJsonArray(SecureVault.KEY_ACTIVITY_LOG, json)
    }

    private fun loadInitialLog(): List<ActivityLogEntry> {
        val arr = vault.loadJsonArray(SecureVault.KEY_ACTIVITY_LOG)
        val out = mutableListOf<ActivityLogEntry>()
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            out.add(
                ActivityLogEntry(
                    timestamp = obj.optString("timestamp"),
                    action = obj.optString("action"),
                    detail = obj.optString("detail"),
                    status = obj.optString("status")
                )
            )
        }
        return out
    }
}
