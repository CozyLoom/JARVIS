package com.jarvis.assistant.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val JarvisNavy = Color(0xFF050B1A)
val JarvisGlass = Color(0xFF0D1B3A)
val JarvisBluePrimary = Color(0xFF2F80FF)
val JarvisBlueHighlight = Color(0xFF4FC3FF)
val JarvisSoftWhite = Color(0xFFEAF4FF)
val JarvisDanger = Color(0xFFE11D48)
val JarvisSuccess = Color(0xFF10B981)

private val JarvisDarkScheme = darkColorScheme(
    primary = JarvisBluePrimary,
    secondary = JarvisBlueHighlight,
    background = JarvisNavy,
    surface = JarvisGlass,
    onPrimary = Color.White,
    onSecondary = JarvisNavy,
    onBackground = JarvisSoftWhite,
    onSurface = JarvisSoftWhite
)

@Composable
fun JarvisTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = JarvisDarkScheme,
        content = content
    )
}
