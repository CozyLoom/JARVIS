package com.jarvis.assistant.security

import android.content.Context
import android.content.SharedPreferences
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import org.json.JSONArray
import org.json.JSONObject

class SecureVault(context: Context) {

    private val masterKey = MasterKey.Builder(context)
        .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
        .build()

    private val prefs: SharedPreferences = EncryptedSharedPreferences.create(
        context,
        "jarvis_encrypted_vault",
        masterKey,
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
    )

    fun saveGeminiApiKey(key: String) {
        prefs.edit().putString(KEY_API, key.trim()).apply()
    }

    fun getGeminiApiKey(): String = prefs.getString(KEY_API, "") ?: ""

    fun saveUserName(name: String) {
        prefs.edit().putString(KEY_USER_NAME, name.trim()).apply()
    }

    fun getUserName(): String = prefs.getString(KEY_USER_NAME, "") ?: ""

    fun saveVoiceName(voice: String) {
        prefs.edit().putString(KEY_VOICE, voice).apply()
    }

    fun getVoiceName(): String = prefs.getString(KEY_VOICE, "Zephyr") ?: "Zephyr"

    fun saveEnglishAccent(accent: String) {
        val allowed = setOf("en-US", "en-GB", "en-UG")
        val clean = if (accent in allowed) accent else "en-US"
        prefs.edit().putString(KEY_ACCENT, clean).apply()
    }

    fun getEnglishAccent(): String = prefs.getString(KEY_ACCENT, "en-US") ?: "en-US"

    fun setWakeWordEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_WAKE_WORD, enabled).apply()
    }

    fun isWakeWordEnabled(): Boolean = prefs.getBoolean(KEY_WAKE_WORD, false)

    fun saveJsonArray(key: String, array: JSONArray) {
        prefs.edit().putString(key, array.toString()).apply()
    }

    fun loadJsonArray(key: String): JSONArray {
        val raw = prefs.getString(key, "[]") ?: "[]"
        return runCatching { JSONArray(raw) }.getOrElse { JSONArray() }
    }

    companion object {
        private const val KEY_API = "gemini_api_key"
        private const val KEY_USER_NAME = "user_name"
        private const val KEY_VOICE = "voice_name"
        private const val KEY_ACCENT = "english_accent"
        private const val KEY_WAKE_WORD = "wake_word_enabled"
        const val KEY_ACTIVITY_LOG = "activity_log"
        const val KEY_CHAT_HISTORY = "chat_history"

        fun authenticateForSettings(
            activity: FragmentActivity,
            onSuccess: () -> Unit,
            onError: (String) -> Unit
        ) {
            val manager = BiometricManager.from(activity)
            val authenticators =
                BiometricManager.Authenticators.BIOMETRIC_STRONG or
                    BiometricManager.Authenticators.DEVICE_CREDENTIAL

            if (manager.canAuthenticate(authenticators) != BiometricManager.BIOMETRIC_SUCCESS) {
                onSuccess()
                return
            }

            val executor = ContextCompat.getMainExecutor(activity)
            val prompt = BiometricPrompt(
                activity,
                executor,
                object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                        onSuccess()
                    }

                    override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                        onError(errString.toString())
                    }
                }
            )

            val info = BiometricPrompt.PromptInfo.Builder()
                .setTitle("Unlock JARVIS Settings")
                .setSubtitle("Verify your identity to access settings and API configuration")
                .setAllowedAuthenticators(authenticators)
                .build()

            prompt.authenticate(info)
        }
    }
}
