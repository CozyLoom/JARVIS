package com.jarvis.assistant.service

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.IBinder
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.core.app.NotificationCompat
import com.jarvis.assistant.MainActivity

class WakeWordForegroundService : Service() {

    private var recognizer: SpeechRecognizer? = null
    private var accent: String = "en-US"

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_TOGGLE_PAUSE -> {
                onKillSwitchToggled?.invoke()
                return START_STICKY
            }
        }
        accent = intent?.getStringExtra(EXTRA_ACCENT) ?: "en-US"
        ensureChannel()

        val pauseIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, WakeWordForegroundService::class.java).setAction(ACTION_TOGGLE_PAUSE),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val openAppIntent = PendingIntent.getActivity(
            this,
            2,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE
        )

        val notif = NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("JARVIS Voice Ready")
            .setContentText("Listening in English for \"Hey Jarvis\"")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentIntent(openAppIntent)
            .addAction(android.R.drawable.ic_media_pause, "Pause / Kill Switch", pauseIntent)
            .setOngoing(true)
            .build()

        startForeground(NOTIF_ID, notif)
        startListeningLoop()
        return START_STICKY
    }

    private fun startListeningLoop() {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) return
        recognizer?.destroy()
        recognizer = SpeechRecognizer.createSpeechRecognizer(this).apply {
            setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {}
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onPartialResults(partialResults: Bundle?) {}
                override fun onEvent(eventType: Int, params: Bundle?) {}
                override fun onError(error: Int) {
                    startListeningLoop()
                }
                override fun onResults(results: Bundle?) {
                    val heard = results
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()
                        ?.lowercase()
                        .orEmpty()
                    if (heard.contains("pause jarvis")) {
                        onPauseVoiceCommand?.invoke()
                    } else if (heard.contains("hey jarvis")) {
                        onWakeWordDetected?.invoke()
                    }
                    startListeningLoop()
                }
            })
        }

        val recIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, accent)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, accent)
            putExtra(RecognizerIntent.EXTRA_ONLY_RETURN_LANGUAGE_PREFERENCE, true)
        }
        runCatching { recognizer?.startListening(recIntent) }
    }

    override fun onDestroy() {
        recognizer?.destroy()
        recognizer = null
        super.onDestroy()
    }

    private fun ensureChannel() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "JARVIS Wake Word", NotificationManager.IMPORTANCE_LOW)
        )
    }

    companion object {
        private const val CHANNEL_ID = "jarvis_wake_word"
        private const val NOTIF_ID = 401
        const val EXTRA_ACCENT = "accent"
        const val ACTION_TOGGLE_PAUSE = "com.jarvis.assistant.TOGGLE_PAUSE"

        var onWakeWordDetected: (() -> Unit)? = null
        var onPauseVoiceCommand: (() -> Unit)? = null
        var onKillSwitchToggled: (() -> Unit)? = null
    }
}
