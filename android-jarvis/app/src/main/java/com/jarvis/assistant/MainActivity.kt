package com.jarvis.assistant

import android.content.Intent
import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Message
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.lifecycleScope
import com.jarvis.assistant.agent.AgentLoop
import com.jarvis.assistant.chat.AndroidChatMessage
import com.jarvis.assistant.chat.GeminiChatClient
import com.jarvis.assistant.overlay.AgentOverlayService
import com.jarvis.assistant.safety.SafetyGuard
import com.jarvis.assistant.security.SecureVault
import com.jarvis.assistant.service.WakeWordForegroundService
import com.jarvis.assistant.system.SystemControlManager
import com.jarvis.assistant.tools.ToolRegistry
import com.jarvis.assistant.ui.screens.CallTabScreen
import com.jarvis.assistant.ui.screens.MessagesTabScreen
import com.jarvis.assistant.ui.screens.PermissionWizardDialog
import com.jarvis.assistant.ui.screens.SettingsAndLogDialog
import com.jarvis.assistant.ui.theme.*
import com.jarvis.assistant.voice.GeminiLiveClient
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

class MainActivity : FragmentActivity() {

    private lateinit var vault: SecureVault
    private lateinit var safety: SafetyGuard
    private lateinit var systemControl: SystemControlManager
    private lateinit var tools: ToolRegistry
    private lateinit var agentLoop: AgentLoop
    private lateinit var liveClient: GeminiLiveClient
    private val chatClient = GeminiChatClient()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        vault = SecureVault(applicationContext)
        safety = SafetyGuard(vault)
        systemControl = SystemControlManager(applicationContext)
        tools = ToolRegistry(systemControl, safety)
        agentLoop = AgentLoop(applicationContext, tools, safety)
        liveClient = GeminiLiveClient(lifecycleScope)

        AgentOverlayService.onStopRequested = { agentLoop.stopImmediately() }
        WakeWordForegroundService.onPauseVoiceCommand = {
            safety.setPaused(true, "Voice command: pause JARVIS")
            agentLoop.stopImmediately()
            liveClient.stop()
        }
        WakeWordForegroundService.onKillSwitchToggled = {
            val next = !safety.isPaused.value
            safety.setPaused(next, "Notification kill switch")
            if (next) {
                agentLoop.stopImmediately()
                liveClient.stop()
            }
        }

        setContent {
            JarvisTheme {
                var activeTab by remember { mutableStateOf("call") }
                var showSettings by remember { mutableStateOf(false) }
                var showWizard by remember { mutableStateOf(vault.getGeminiApiKey().isBlank()) }
                var callError by remember { mutableStateOf<String?>(null) }
                var isMuted by remember { mutableStateOf(false) }
                var speakerOn by remember { mutableStateOf(true) }
                var chatBusy by remember { mutableStateOf(false) }
                var chatMessages by remember { mutableStateOf<List<AndroidChatMessage>>(emptyList()) }
                var activeAgentJob by remember { mutableStateOf<Job?>(null) }

                val liveConnected by liveClient.isConnected.collectAsState()
                val captions by liveClient.captions.collectAsState()
                val currentStep by agentLoop.currentStep.collectAsState()
                val isPaused by safety.isPaused.collectAsState()
                val pendingConfirm by safety.pendingConfirmation.collectAsState()
                val activityLog by safety.activityLog.collectAsState()

                Scaffold(
                    containerColor = JarvisNavy,
                    topBar = {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp, vertical = 12.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("JARVIS", color = JarvisSoftWhite, fontWeight = FontWeight.Bold, fontSize = 20.sp)
                                Spacer(Modifier.width(8.dp))
                                Box(
                                    modifier = Modifier
                                        .size(10.dp)
                                        .clip(CircleShape)
                                        .background(if (isPaused) JarvisDanger else JarvisBlueHighlight)
                                )
                            }
                            IconButton(onClick = {
                                SecureVault.authenticateForSettings(
                                    activity = this@MainActivity,
                                    onSuccess = { showSettings = true },
                                    onError = { callError = it }
                                )
                            }) {
                                Icon(Icons.Default.Settings, "Settings", tint = JarvisBlueHighlight)
                            }
                        }
                    },
                    bottomBar = {
                        NavigationBar(containerColor = JarvisNavy) {
                            NavigationBarItem(
                                selected = activeTab == "call",
                                onClick = { activeTab = "call" },
                                icon = { Icon(Icons.Default.Call, "Call") },
                                label = { Text("CALL") }
                            )
                            NavigationBarItem(
                                selected = activeTab == "messages",
                                onClick = { activeTab = "messages" },
                                icon = { Icon(Icons.Default.Message, "Messages") },
                                label = { Text("MESSAGES") }
                            )
                        }
                    }
                ) { padding ->
                    Box(modifier = Modifier.fillMaxSize().padding(padding)) {
                        if (activeTab == "call") {
                            CallTabScreen(
                                isConnected = liveConnected,
                                isMuted = isMuted,
                                speakerOn = speakerOn,
                                captions = captions,
                                errorText = callError,
                                onStartCall = {
                                    callError = null
                                    liveClient.start(
                                        apiKey = vault.getGeminiApiKey(),
                                        voiceName = vault.getVoiceName(),
                                        userName = vault.getUserName(),
                                        accent = vault.getEnglishAccent(),
                                        onPauseRequested = {
                                            safety.setPaused(true, "Live voice pause")
                                            liveClient.stop()
                                        },
                                        onError = { callError = it }
                                    )
                                },
                                onEndCall = { liveClient.stop() },
                                onToggleMute = {
                                    isMuted = !isMuted
                                    liveClient.isMuted = isMuted
                                },
                                onToggleSpeaker = {
                                    speakerOn = !speakerOn
                                    liveClient.speakerOn = speakerOn
                                }
                            )
                        } else {
                            MessagesTabScreen(
                                messages = chatMessages,
                                activeStep = currentStep,
                                englishAccent = vault.getEnglishAccent(),
                                isBusy = chatBusy,
                                onStopAgent = {
                                    activeAgentJob?.cancel()
                                    agentLoop.stopImmediately()
                                },
                                onSendText = { userText ->
                                    chatMessages = chatMessages + AndroidChatMessage("user", userText)
                                    chatBusy = true
                                    val job = lifecycleScope.launch {
                                        val looksLikePhoneTask = listOf(
                                            "open ", "tap ", "scroll ", "turn on", "turn off",
                                            "set brightness", "set alarm", "set timer", "call ",
                                            "send sms", "what's on my screen", "notifications"
                                        ).any { userText.lowercase().contains(it) }

                                        val reply = if (looksLikePhoneTask) {
                                            agentLoop.runTask(
                                                goal = userText,
                                                apiKey = vault.getGeminiApiKey(),
                                                jobHandle = coroutineContext[Job]!!
                                            )
                                        } else {
                                            chatClient.sendMessage(
                                                apiKey = vault.getGeminiApiKey(),
                                                history = chatMessages,
                                                userName = vault.getUserName()
                                            )
                                        }
                                        chatMessages = chatMessages + AndroidChatMessage("jarvis", reply)
                                        chatBusy = false
                                    }
                                    activeAgentJob = job
                                }
                            )
                        }
                    }
                }

                // Safety Confirmation Gate
                pendingConfirm?.let { confirm ->
                    AlertDialog(
                        onDismissRequest = { safety.resolveConfirmation(false) },
                        containerColor = JarvisGlass,
                        title = { Text(confirm.title, color = JarvisSoftWhite) },
                        text = { Text(confirm.description, color = JarvisSoftWhite.copy(alpha = 0.85f)) },
                        confirmButton = {
                            Button(onClick = { safety.resolveConfirmation(true) }) {
                                Text("Approve")
                            }
                        },
                        dismissButton = {
                            TextButton(onClick = { safety.resolveConfirmation(false) }) {
                                Text("Deny", color = JarvisDanger)
                            }
                        }
                    )
                }

                if (showSettings) {
                    SettingsAndLogDialog(
                        initialName = vault.getUserName(),
                        initialApiKey = vault.getGeminiApiKey(),
                        initialVoice = vault.getVoiceName(),
                        initialAccent = vault.getEnglishAccent(),
                        wakeWordEnabled = vault.isWakeWordEnabled(),
                        activityLog = activityLog,
                        onOpenPermissions = { showSettings = false; showWizard = true },
                        onSave = { name, key, voice, accent, wake ->
                            vault.saveUserName(name)
                            vault.saveGeminiApiKey(key)
                            vault.saveVoiceName(voice)
                            vault.saveEnglishAccent(accent)
                            vault.setWakeWordEnabled(wake)
                            val svcIntent = Intent(this@MainActivity, WakeWordForegroundService::class.java)
                                .putExtra(WakeWordForegroundService.EXTRA_ACCENT, accent)
                            if (wake) startForegroundService(svcIntent) else stopService(svcIntent)
                        },
                        onDismiss = { showSettings = false }
                    )
                }

                if (showWizard) {
                    PermissionWizardDialog(onDismiss = { showWizard = false })
                }
            }
        }
    }
}
