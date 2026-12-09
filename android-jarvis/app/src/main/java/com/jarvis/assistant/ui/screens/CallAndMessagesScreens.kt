package com.jarvis.assistant.ui.screens

import android.content.Intent
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.CallEnd
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.MicOff
import androidx.compose.material.icons.filled.Send
import androidx.compose.material.icons.filled.VolumeOff
import androidx.compose.material.icons.filled.VolumeUp
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jarvis.assistant.chat.AndroidChatMessage
import com.jarvis.assistant.safety.ActivityLogEntry
import com.jarvis.assistant.ui.theme.*
import com.jarvis.assistant.voice.LiveCaption
import kotlinx.coroutines.delay

@Composable
fun CallTabScreen(
    isConnected: Boolean,
    isMuted: Boolean,
    speakerOn: Boolean,
    captions: List<LiveCaption>,
    errorText: String?,
    onStartCall: () -> Unit,
    onEndCall: () -> Unit,
    onToggleMute: () -> Unit,
    onToggleSpeaker: () -> Unit
) {
    var elapsedSec by remember(isConnected) { mutableIntStateOf(0) }
    LaunchedEffect(isConnected) {
        while (isConnected) {
            delay(1000)
            elapsedSec++
        }
    }

    Column(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text("JARVIS", color = JarvisSoftWhite, fontSize = 24.sp, fontWeight = FontWeight.Bold)
            Text(
                "%02d:%02d".format(elapsedSec / 60, elapsedSec % 60),
                color = JarvisBlueHighlight,
                fontSize = 18.sp,
                fontWeight = FontWeight.SemiBold
            )
            Text(
                if (isConnected) "Listening in English — interrupt anytime" else "Tap Call JARVIS to talk",
                color = JarvisSoftWhite.copy(alpha = 0.7f),
                fontSize = 13.sp
            )
        }

        // Glowing Blue Orb
        Box(
            modifier = Modifier
                .size(180.dp)
                .clip(CircleShape)
                .background(
                    Brush.radialGradient(
                        listOf(
                            JarvisBlueHighlight.copy(alpha = 0.65f),
                            JarvisBluePrimary.copy(alpha = 0.4f),
                            JarvisNavy
                        )
                    )
                ),
            contentAlignment = Alignment.Center
        ) {
            Text(
                if (isConnected) "LIVE" else "READY",
                color = JarvisSoftWhite,
                fontWeight = FontWeight.Bold,
                fontSize = 15.sp
            )
        }

        // Live Captions Box
        Surface(
            modifier = Modifier.fillMaxWidth().height(110.dp),
            color = JarvisGlass.copy(alpha = 0.8f),
            shape = RoundedCornerShape(20.dp),
            border = BorderStroke(1.dp, JarvisBlueHighlight.copy(alpha = 0.3f))
        ) {
            LazyColumn(modifier = Modifier.padding(12.dp)) {
                items(captions) { cap ->
                    Text(
                        "${cap.speaker}: ${cap.text}",
                        color = if (cap.speaker == "You") JarvisBlueHighlight else JarvisSoftWhite,
                        fontSize = 13.sp
                    )
                }
            }
        }

        if (!errorText.isNullOrBlank()) {
            Text(errorText, color = Color(0xFFFCA5A5), fontSize = 12.sp)
        }

        if (!isConnected) {
            Button(
                onClick = onStartCall,
                modifier = Modifier.fillMaxWidth(0.8f).height(58.dp),
                colors = ButtonDefaults.buttonColors(containerColor = JarvisSuccess),
                shape = RoundedCornerShape(29.dp)
            ) {
                Icon(Icons.Default.Call, contentDescription = null, tint = JarvisNavy)
                Spacer(Modifier.width(10.dp))
                Text("Call JARVIS", color = JarvisNavy, fontWeight = FontWeight.Bold, fontSize = 16.sp)
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                FilledIconButton(onClick = onToggleMute, modifier = Modifier.size(58.dp)) {
                    Icon(if (isMuted) Icons.Default.MicOff else Icons.Default.Mic, "Mute")
                }
                FilledIconButton(
                    onClick = onEndCall,
                    modifier = Modifier.size(64.dp),
                    colors = IconButtonDefaults.filledIconButtonColors(containerColor = JarvisDanger)
                ) {
                    Icon(Icons.Default.CallEnd, "End Call", tint = Color.White)
                }
                FilledIconButton(onClick = onToggleSpeaker, modifier = Modifier.size(58.dp)) {
                    Icon(if (speakerOn) Icons.Default.VolumeUp else Icons.Default.VolumeOff, "Speaker")
                }
            }
        }
    }
}

@Composable
fun MessagesTabScreen(
    messages: List<AndroidChatMessage>,
    activeStep: String?,
    englishAccent: String,
    isBusy: Boolean,
    onSendText: (String) -> Unit,
    onStopAgent: () -> Unit
) {
    val context = LocalContext.current
    var draft by remember { mutableStateOf("") }

    Column(modifier = Modifier.fillMaxSize().padding(12.dp)) {
        if (!activeStep.isNullOrBlank()) {
            Card(
                colors = CardDefaults.cardColors(containerColor = JarvisGlass),
                border = BorderStroke(1.dp, JarvisBlueHighlight.copy(alpha = 0.45f)),
                modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp)
            ) {
                Row(
                    modifier = Modifier.padding(10.dp).fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(activeStep, color = JarvisSoftWhite, fontSize = 13.sp, modifier = Modifier.weight(1f))
                    Button(
                        onClick = onStopAgent,
                        colors = ButtonDefaults.buttonColors(containerColor = JarvisDanger)
                    ) {
                        Text("STOP", color = Color.White, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }

        LazyColumn(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            items(messages) { msg ->
                val isUser = msg.role == "user"
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = if (isUser) Arrangement.End else Arrangement.Start
                ) {
                    Surface(
                        color = if (isUser) JarvisBluePrimary else JarvisGlass,
                        shape = RoundedCornerShape(18.dp),
                        border = if (isUser) null else BorderStroke(1.dp, JarvisBlueHighlight.copy(alpha = 0.25f)),
                        modifier = Modifier.widthIn(max = 300.dp)
                    ) {
                        Text(
                            msg.text,
                            color = Color.White,
                            fontSize = 14.sp,
                            modifier = Modifier.padding(12.dp)
                        )
                    }
                }
            }
        }

        Spacer(Modifier.height(8.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = {
                if (SpeechRecognizer.isRecognitionAvailable(context)) {
                    val rec = SpeechRecognizer.createSpeechRecognizer(context)
                    rec.setRecognitionListener(object : RecognitionListener {
                        override fun onReadyForSpeech(p: Bundle?) {}
                        override fun onBeginningOfSpeech() {}
                        override fun onRmsChanged(r: Float) {}
                        override fun onBufferReceived(b: ByteArray?) {}
                        override fun onEndOfSpeech() {}
                        override fun onPartialResults(p: Bundle?) {}
                        override fun onEvent(e: Int, p: Bundle?) {}
                        override fun onError(e: Int) { rec.destroy() }
                        override fun onResults(results: Bundle?) {
                            val spoken = results
                                ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                                ?.firstOrNull()
                            if (!spoken.isNullOrBlank()) {
                                draft = if (draft.isBlank()) spoken else "$draft $spoken"
                            }
                            rec.destroy()
                        }
                    })
                    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE, englishAccent)
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, englishAccent)
                    }
                    rec.startListening(intent)
                }
            }) {
                Icon(Icons.Default.Mic, "Dictate in English", tint = JarvisBlueHighlight)
            }

            OutlinedTextField(
                value = draft,
                onValueChange = { draft = it },
                placeholder = { Text("Ask JARVIS or give a phone command...") },
                modifier = Modifier.weight(1f),
                singleLine = false,
                maxLines = 3
            )

            Spacer(Modifier.width(6.dp))
            FilledIconButton(
                enabled = !isBusy && draft.isNotBlank(),
                onClick = {
                    val out = draft.trim()
                    draft = ""
                    onSendText(out)
                }
            ) {
                Icon(Icons.Default.Send, "Send")
            }
        }
    }
}

@Composable
fun SettingsAndLogDialog(
    initialName: String,
    initialApiKey: String,
    initialVoice: String,
    initialAccent: String,
    wakeWordEnabled: Boolean,
    activityLog: List<ActivityLogEntry>,
    onSave: (name: String, apiKey: String, voice: String, accent: String, wakeWord: Boolean) -> Unit,
    onOpenPermissions: () -> Unit,
    onDismiss: () -> Unit
) {
    var name by remember { mutableStateOf(initialName) }
    var apiKey by remember { mutableStateOf(initialApiKey) }
    var voice by remember { mutableStateOf(initialVoice) }
    var accent by remember { mutableStateOf(initialAccent) }
    var wakeWord by remember { mutableStateOf(wakeWordEnabled) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = JarvisGlass,
        title = { Text("JARVIS Settings (English Only)", color = JarvisSoftWhite) },
        text = {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.heightIn(max = 420.dp)) {
                item {
                    OutlinedTextField(
                        value = name,
                        onValueChange = { name = it },
                        label = { Text("Your Name (optional)") },
                        singleLine = true
                    )
                }
                item {
                    OutlinedTextField(
                        value = apiKey,
                        onValueChange = { apiKey = it },
                        label = { Text("Gemini API Key (stored in Keystore)") },
                        singleLine = true
                    )
                }
                item {
                    Text("English Accent", color = JarvisBlueHighlight, fontSize = 12.sp)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("en-US", "en-GB", "en-UG").forEach { code ->
                            FilterChip(
                                selected = accent == code,
                                onClick = { accent = code },
                                label = { Text(code) }
                            )
                        }
                    }
                }
                item {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("Hey Jarvis Wake Word", color = JarvisSoftWhite, modifier = Modifier.weight(1f))
                        Switch(checked = wakeWord, onCheckedChange = { wakeWord = it })
                    }
                }
                item {
                    OutlinedButton(onClick = onOpenPermissions, modifier = Modifier.fillMaxWidth()) {
                        Text("Open Permission Setup Wizard", color = JarvisBlueHighlight)
                    }
                }
                item {
                    Text("Recent Activity Log", color = JarvisBlueHighlight, fontSize = 12.sp)
                }
                items(activityLog.take(15)) { log ->
                    Text(
                        "${log.timestamp} • ${log.action} [${log.status}]",
                        color = JarvisSoftWhite.copy(alpha = 0.78f),
                        fontSize = 11.sp
                    )
                }
            }
        },
        confirmButton = {
            Button(onClick = { onSave(name, apiKey, voice, accent, wakeWord); onDismiss() }) {
                Text("Save")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        }
    )
}
