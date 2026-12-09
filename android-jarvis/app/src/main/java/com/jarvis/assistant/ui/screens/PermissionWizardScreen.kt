package com.jarvis.assistant.ui.screens

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.jarvis.assistant.accessibility.JarvisAccessibilityService
import com.jarvis.assistant.notifications.JarvisNotificationListener
import com.jarvis.assistant.ui.theme.*

data class WizardPermissionItem(
    val title: String,
    val explanation: String,
    val granted: Boolean,
    val onOpenSettings: () -> Unit
)

@Composable
fun PermissionWizardDialog(
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    var refreshTick by remember { mutableIntStateOf(0) }

    val runtimePermsLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        refreshTick++
    }

    val micGranted = remember(refreshTick) {
        ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED
    }
    val commsGranted = remember(refreshTick) {
        ContextCompat.checkSelfPermission(context, Manifest.permission.CALL_PHONE) ==
            PackageManager.PERMISSION_GRANTED &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.SEND_SMS) ==
            PackageManager.PERMISSION_GRANTED
    }
    val a11yGranted = remember(refreshTick) { JarvisAccessibilityService.instance != null }
    val notifGranted = remember(refreshTick) { JarvisNotificationListener.instance != null }
    val overlayGranted = remember(refreshTick) { Settings.canDrawOverlays(context) }
    val writeSettingsGranted = remember(refreshTick) { Settings.System.canWrite(context) }

    val items = listOf(
        WizardPermissionItem(
            title = "Microphone (Voice Calls & Wake Word)",
            explanation = "Lets you talk to JARVIS live in English and say \"Hey Jarvis\".",
            granted = micGranted,
            onOpenSettings = {
                runtimePermsLauncher.launch(
                    arrayOf(Manifest.permission.RECORD_AUDIO, Manifest.permission.POST_NOTIFICATIONS)
                )
            }
        ),
        WizardPermissionItem(
            title = "Accessibility Service (Screen Control)",
            explanation = "Lets JARVIS read your screen and tap, scroll, or type when you ask — never enters passwords or banking apps without your approval.",
            granted = a11yGranted,
            onOpenSettings = {
                context.startActivity(
                    Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
            }
        ),
        WizardPermissionItem(
            title = "Notification Access",
            explanation = "Lets JARVIS read incoming notifications aloud and reply or dismiss them.",
            granted = notifGranted,
            onOpenSettings = {
                context.startActivity(
                    Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
            }
        ),
        WizardPermissionItem(
            title = "Floating STOP Overlay",
            explanation = "Shows the current action step and a big red STOP button over other apps.",
            granted = overlayGranted,
            onOpenSettings = {
                context.startActivity(
                    Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:${context.packageName}")
                    ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
            }
        ),
        WizardPermissionItem(
            title = "Modify System Settings",
            explanation = "Lets JARVIS adjust screen brightness and screen rotation.",
            granted = writeSettingsGranted,
            onOpenSettings = {
                context.startActivity(
                    Intent(
                        Settings.ACTION_MANAGE_WRITE_SETTINGS,
                        Uri.parse("package:${context.packageName}")
                    ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
            }
        ),
        WizardPermissionItem(
            title = "Phone, SMS & Contacts",
            explanation = "Lets JARVIS place calls and send text messages after your confirmation.",
            granted = commsGranted,
            onOpenSettings = {
                runtimePermsLauncher.launch(
                    arrayOf(
                        Manifest.permission.CALL_PHONE,
                        Manifest.permission.SEND_SMS,
                        Manifest.permission.READ_CONTACTS,
                        Manifest.permission.READ_CALL_LOG
                    )
                )
            }
        )
    )

    Surface(
        modifier = Modifier.fillMaxSize(),
        color = JarvisNavy.copy(alpha = 0.96f)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(20.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    "Phone Control Setup",
                    color = JarvisSoftWhite,
                    fontSize = 20.sp,
                    fontWeight = FontWeight.Bold
                )
                TextButton(onClick = { refreshTick++ }) {
                    Text("Refresh", color = JarvisBlueHighlight)
                }
            }
            Text(
                "Grant only what you need. Each step opens the exact Android settings page.",
                color = JarvisSoftWhite.copy(alpha = 0.72f),
                fontSize = 13.sp
            )
            Spacer(Modifier.height(12.dp))

            LazyColumn(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                items(items.size) { idx ->
                    val item = items[idx]
                    Card(
                        colors = CardDefaults.cardColors(containerColor = JarvisGlass),
                        border = BorderStroke(
                            1.dp,
                            if (item.granted) JarvisSuccess.copy(alpha = 0.55f)
                            else JarvisBlueHighlight.copy(alpha = 0.3f)
                        ),
                        shape = RoundedCornerShape(18.dp)
                    ) {
                        Column(Modifier.padding(14.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    item.title,
                                    color = JarvisSoftWhite,
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 14.sp,
                                    modifier = Modifier.weight(1f)
                                )
                                Text(
                                    if (item.granted) "Enabled" else "Needed",
                                    color = if (item.granted) JarvisSuccess else JarvisBlueHighlight,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                            Spacer(Modifier.height(4.dp))
                            Text(
                                item.explanation,
                                color = JarvisSoftWhite.copy(alpha = 0.72f),
                                fontSize = 12.sp
                            )
                            if (!item.granted) {
                                Spacer(Modifier.height(8.dp))
                                Button(
                                    onClick = item.onOpenSettings,
                                    colors = ButtonDefaults.buttonColors(containerColor = JarvisBluePrimary),
                                    shape = RoundedCornerShape(12.dp)
                                ) {
                                    Text("Open Settings", color = androidx.compose.ui.graphics.Color.White)
                                }
                            }
                        }
                    }
                }
            }

            Spacer(Modifier.height(12.dp))
            Button(
                onClick = onDismiss,
                modifier = Modifier.fillMaxWidth().height(52.dp),
                colors = ButtonDefaults.buttonColors(containerColor = JarvisBluePrimary),
                shape = RoundedCornerShape(18.dp)
            ) {
                Text("Done", fontWeight = FontWeight.Bold)
            }
        }
    }
}
