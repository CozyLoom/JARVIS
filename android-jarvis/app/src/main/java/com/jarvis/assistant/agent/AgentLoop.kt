package com.jarvis.assistant.agent

import android.content.Context
import android.content.Intent
import com.jarvis.assistant.accessibility.JarvisAccessibilityService
import com.jarvis.assistant.overlay.AgentOverlayService
import com.jarvis.assistant.safety.SafetyGuard
import com.jarvis.assistant.tools.ToolRegistry
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

class AgentLoop(
    private val context: Context,
    private val tools: ToolRegistry,
    private val safety: SafetyGuard
) {
    private val client = OkHttpClient()
    private val _currentStep = MutableStateFlow<String?>(null)
    val currentStep: StateFlow<String?> = _currentStep

    @Volatile
    private var activeJob: Job? = null

    fun stopImmediately() {
        activeJob?.cancel()
        activeJob = null
        safety.cancelAllPending()
        _currentStep.value = null
        context.stopService(Intent(context, AgentOverlayService::class.java))
        safety.logAction("STOP", "Agent loop cancelled by user", "STOPPED")
    }

    suspend fun runTask(goal: String, apiKey: String, jobHandle: Job): String {
        activeJob = jobHandle
        if (safety.isPaused.value) {
            return "JARVIS is paused. Resume JARVIS first."
        }
        if (apiKey.isBlank()) {
            return "Please add your Gemini API key in Settings first."
        }

        val systemInstruction = """
            You are JARVIS, an English-only Android phone control agent.
            Always understand and reply in English only. If the user speaks another language, politely reply in English that you only support English.
            Plan steps and call ONE tool at a time, observe the result, and stop once the goal is complete.
        """.trimIndent()

        val contents = JSONArray()
        val initialScreen = JarvisAccessibilityService.instance?.readScreenSummary()
            ?: JSONObject().put("note", "Accessibility screen not active")
        contents.put(
            JSONObject()
                .put("role", "user")
                .put(
                    "parts",
                    JSONArray().put(
                        JSONObject().put("text", "Goal: $goal\nCurrent screen: $initialScreen")
                    )
                )
        )

        showOverlay("Planning: $goal")

        try {
            repeat(12) { step ->
                if (!jobHandle.isActive || safety.isPaused.value) return "Task stopped."
                _currentStep.value = "Step ${step + 1}: Thinking..."
                showOverlay("Step ${step + 1}: Thinking...")

                val response = callGeminiWithTools(apiKey, systemInstruction, contents)
                val candidate = response.optJSONArray("candidates")?.optJSONObject(0)
                val modelContent = candidate?.optJSONObject("content")
                val parts = modelContent?.optJSONArray("parts") ?: JSONArray()

                if (modelContent != null) contents.put(modelContent)

                var toolCallObj: JSONObject? = null
                var finalText = ""
                for (i in 0 until parts.length()) {
                    val p = parts.getJSONObject(i)
                    if (p.has("functionCall")) {
                        toolCallObj = p.getJSONObject("functionCall")
                    } else if (p.has("text")) {
                        finalText += p.getString("text")
                    }
                }

                if (toolCallObj == null) {
                    return finalText.ifBlank { "Done, Sir." }
                }

                val toolName = toolCallObj.getString("name")
                val toolArgs = toolCallObj.optJSONObject("args") ?: JSONObject()
                _currentStep.value = "Running $toolName..."
                showOverlay("Running $toolName...")

                val toolResult = tools.execute(toolName, toolArgs)
                contents.put(
                    JSONObject()
                        .put("role", "function")
                        .put(
                            "parts",
                            JSONArray().put(
                                JSONObject().put(
                                    "functionResponse",
                                    JSONObject()
                                        .put("name", toolName)
                                        .put("response", toolResult)
                                )
                            )
                        )
                )
                delay(450)
            }
            return "Reached maximum steps for safety, Sir."
        } catch (_: CancellationException) {
            return "Stopped immediately."
        } finally {
            _currentStep.value = null
            context.stopService(Intent(context, AgentOverlayService::class.java))
        }
    }

    private suspend fun callGeminiWithTools(
        apiKey: String,
        systemInstruction: String,
        contents: JSONArray
    ): JSONObject = withContext(Dispatchers.IO) {
        val body = JSONObject()
            .put(
                "systemInstruction",
                JSONObject().put("parts", JSONArray().put(JSONObject().put("text", systemInstruction)))
            )
            .put("contents", contents)
            .put(
                "tools",
                JSONArray().put(JSONObject().put("functionDeclarations", tools.geminiFunctionDeclarations()))
            )

        for (model in listOf("gemini-4-hydrogen", "gemini-3.1-flash-lite")) {
            val url =
                "https://generativelanguage.googleapis.com/v1beta/models/$model:generateContent?key=$apiKey"
            val req = Request.Builder()
                .url(url)
                .post(body.toString().toRequestBody("application/json".toMediaType()))
                .build()
            client.newCall(req).execute().use { resp ->
                val raw = resp.body?.string().orEmpty()
                if (resp.isSuccessful) return@withContext JSONObject(raw)
                if (resp.code != 429 && resp.code != 503) {
                    throw IllegalStateException("Gemini HTTP ${resp.code}: $raw")
                }
            }
        }
        throw IllegalStateException("Gemini models unavailable right now.")
    }

    private fun showOverlay(stepText: String) {
        val intent = Intent(context, AgentOverlayService::class.java).apply {
            putExtra(AgentOverlayService.EXTRA_STEP, stepText)
        }
        runCatching { context.startService(intent) }
    }
}
