package com.jarvis.assistant.voice

import android.annotation.SuppressLint
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.util.Base64
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject

data class LiveCaption(
    val speaker: String,
    val text: String
)

class GeminiLiveClient(private val scope: CoroutineScope) {

    private val client = OkHttpClient()
    private var webSocket: WebSocket? = null
    private var recordJob: Job? = null
    private var audioRecord: AudioRecord? = null
    private var audioTrack: AudioTrack? = null

    private val _isConnected = MutableStateFlow(false)
    val isConnected: StateFlow<Boolean> = _isConnected

    private val _captions = MutableStateFlow<List<LiveCaption>>(emptyList())
    val captions: StateFlow<List<LiveCaption>> = _captions

    @Volatile
    var isMuted: Boolean = false

    @Volatile
    var speakerOn: Boolean = true

    fun start(
        apiKey: String,
        voiceName: String,
        userName: String,
        accent: String,
        onPauseRequested: () -> Unit,
        onError: (String) -> Unit
    ) {
        if (apiKey.isBlank()) {
            onError("Please save your Gemini API key in Settings first.")
            return
        }

        val url =
            "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=$apiKey"
        val req = Request.Builder().url(url).build()

        initOutputTrack()

        webSocket = client.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                val greetingRule = if (userName.isBlank()) {
                    "Call the user Sir naturally (for example, reply to Hello with Hey Sir!)."
                } else {
                    "Call the user $userName naturally."
                }
                val setup = JSONObject().put(
                    "setup",
                    JSONObject()
                        .put("model", "models/gemini-4-live")
                        .put(
                            "generationConfig",
                            JSONObject()
                                .put("responseModalities", JSONArray().put("AUDIO"))
                                .put(
                                    "speechConfig",
                                    JSONObject().put(
                                        "voiceConfig",
                                        JSONObject().put(
                                            "prebuiltVoiceConfig",
                                            JSONObject().put("voiceName", voiceName)
                                        )
                                    )
                                )
                        )
                        .put("inputAudioTranscription", JSONObject())
                        .put("outputAudioTranscription", JSONObject())
                        .put(
                            "systemInstruction",
                            JSONObject().put(
                                "parts",
                                JSONArray().put(
                                    JSONObject().put(
                                        "text",
                                        """
                                        You are JARVIS, a natural, warm, quick-witted personal AI assistant.
                                        $greetingRule
                                        Always understand and reply in English only. If the user speaks another language, politely reply in English that you only support English.
                                        Understand African English (especially Ugandan English en-UG), British English (en-GB), and US English (en-US) accurately. Current accent hint: $accent.
                                        """.trimIndent()
                                    )
                                )
                            )
                        )
                )
                ws.send(setup.toString())
                _isConnected.value = true
                startMicCapture(ws)
            }

            override fun onMessage(ws: WebSocket, text: String) {
                val msg = runCatching { JSONObject(text) }.getOrNull() ?: return
                val content = msg.optJSONObject("serverContent") ?: return

                if (content.optBoolean("interrupted", false)) {
                    audioTrack?.pause()
                    audioTrack?.flush()
                    audioTrack?.play()
                }

                content.optJSONObject("inputTranscription")?.optString("text")?.let { heard ->
                    if (heard.isNotBlank()) {
                        appendCaption("You", heard)
                        if (heard.lowercase().contains("pause jarvis")) {
                            onPauseRequested()
                        }
                    }
                }

                content.optJSONObject("outputTranscription")?.optString("text")?.let { reply ->
                    if (reply.isNotBlank()) appendCaption("JARVIS", reply)
                }

                val parts = content.optJSONObject("modelTurn")?.optJSONArray("parts")
                if (parts != null) {
                    for (i in 0 until parts.length()) {
                        val data = parts.getJSONObject(i)
                            .optJSONObject("inlineData")
                            ?.optString("data")
                        if (!data.isNullOrBlank() && speakerOn) {
                            val pcm = Base64.decode(data, Base64.DEFAULT)
                            audioTrack?.write(pcm, 0, pcm.size)
                        }
                    }
                }
            }

            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                _isConnected.value = false
                onError(t.message ?: "Live call connection failed.")
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                _isConnected.value = false
            }
        })
    }

    @SuppressLint("MissingPermission")
    private fun startMicCapture(ws: WebSocket) {
        val sampleRate = 16000
        val minBuf = AudioRecord.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        )
        val rec = AudioRecord(
            MediaRecorder.AudioSource.VOICE_COMMUNICATION,
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
            minBuf.coerceAtLeast(3200)
        )
        audioRecord = rec
        rec.startRecording()

        recordJob = scope.launch(Dispatchers.IO) {
            val buf = ByteArray(1600)
            while (_isConnected.value) {
                val read = rec.read(buf, 0, buf.size)
                if (read > 0 && !isMuted) {
                    val b64 = Base64.encodeToString(buf.copyOf(read), Base64.NO_WRAP)
                    val frame = JSONObject().put(
                        "realtimeInput",
                        JSONObject().put(
                            "audio",
                            JSONObject()
                                .put("mimeType", "audio/pcm;rate=16000")
                                .put("data", b64)
                        )
                    )
                    ws.send(frame.toString())
                }
            }
        }
    }

    private fun initOutputTrack() {
        val sampleRate = 24000
        val minBuf = AudioTrack.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        )
        audioTrack = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setSampleRate(sampleRate)
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
            )
            .setBufferSizeInBytes(minBuf.coerceAtLeast(4800))
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build().apply { play() }
    }

    private fun appendCaption(speaker: String, text: String) {
        _captions.value = (_captions.value + LiveCaption(speaker, text)).takeLast(30)
    }

    fun stop() {
        _isConnected.value = false
        recordJob?.cancel()
        recordJob = null
        runCatching { audioRecord?.stop(); audioRecord?.release() }
        audioRecord = null
        runCatching { audioTrack?.stop(); audioTrack?.release() }
        audioTrack = null
        webSocket?.close(1000, "Call ended")
        webSocket = null
    }
}
