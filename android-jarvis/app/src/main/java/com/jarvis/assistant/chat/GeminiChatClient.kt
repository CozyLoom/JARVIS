package com.jarvis.assistant.chat

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

data class AndroidChatMessage(
    val role: String,
    val text: String
)

class GeminiChatClient {

    private val client = OkHttpClient()

    suspend fun sendMessage(
        apiKey: String,
        history: List<AndroidChatMessage>,
        userName: String
    ): String = withContext(Dispatchers.IO) {
        if (apiKey.isBlank()) {
            return@withContext "Please add your Gemini API key in Settings first."
        }

        val addressRule = if (userName.isBlank()) {
            "Address the user warmly as Sir when greeting or replying (e.g. Hello -> Hey Sir!)."
        } else {
            "Address the user as $userName."
        }

        val systemText = """
            You are JARVIS, a natural, friendly, fast personal AI assistant.
            $addressRule
            Always understand and reply in English only. If the user speaks another language, politely reply in English that you only support English.
        """.trimIndent()

        val contents = JSONArray()
        history.takeLast(20).forEach { msg ->
            contents.put(
                JSONObject()
                    .put("role", if (msg.role == "user") "user" else "model")
                    .put("parts", JSONArray().put(JSONObject().put("text", msg.text)))
            )
        }

        val body = JSONObject()
            .put(
                "systemInstruction",
                JSONObject().put("parts", JSONArray().put(JSONObject().put("text", systemText)))
            )
            .put("contents", contents)

        for (model in listOf("gemini-4-hydrogen", "gemini-3.1-flash-lite")) {
            val url =
                "https://generativelanguage.googleapis.com/v1beta/models/$model:generateContent?key=$apiKey"
            val req = Request.Builder()
                .url(url)
                .post(body.toString().toRequestBody("application/json".toMediaType()))
                .build()
            client.newCall(req).execute().use { resp ->
                val raw = resp.body?.string().orEmpty()
                if (resp.isSuccessful) {
                    val text = JSONObject(raw)
                        .optJSONArray("candidates")
                        ?.optJSONObject(0)
                        ?.optJSONObject("content")
                        ?.optJSONArray("parts")
                        ?.optJSONObject(0)
                        ?.optString("text")
                        .orEmpty()
                    if (text.isNotBlank()) return@withContext text.trim()
                }
            }
        }
        "Unable to reach JARVIS right now. Please check your internet connection and API key."
    }
}
