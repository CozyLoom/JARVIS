# JARVIS Native Android App — Build & Phone Install Guide

This folder (`android-jarvis/`) contains the modular **Kotlin + Jetpack Compose** Android project (`minSdk 26`, `targetSdk 35`) for **JARVIS (English Only)**.

## Architecture Modules
- `ui/theme/Theme.kt` — Navy (`#050B1A`), primary blue (`#2F80FF`), highlight (`#4FC3FF`), soft white (`#EAF4FF`).
- `ui/screens/CallAndMessagesScreens.kt` — **CALL** (live orb, timer, mute/speaker/end, live English captions) and **MESSAGES** (chat bubbles, English voice dictation, agent step STOP bar), plus **Settings & Activity Log**.
- `ui/screens/PermissionWizardScreen.kt` — Guided setup wizard with plain-English explanations and direct Android Settings launchers.
- `voice/GeminiLiveClient.kt` — Direct `v1beta` WebSocket client (`gemini-4-live`) for 16 kHz capture / 24 kHz playback, English-only system prompt, and African/UK/US English accent tolerance (`en-UG`, `en-GB`, `en-US`).
- `chat/GeminiChatClient.kt` — English-only chat (`gemini-4-hydrogen` with `gemini-3.1-flash-lite` fallback).
- `accessibility/JarvisAccessibilityService.kt` — Screen tree reading, tap/swipe/scroll/type, Back/Home/Recents/Notifications, and screenshot capture.
- `notifications/JarvisNotificationListener.kt` — Read active notifications, reply via `RemoteInput`, and dismiss.
- `system/SystemControlManager.kt` & `ScreenCaptureService.kt` — Launch apps by name, deep links, Phone/SMS/Contacts/Call Log, brightness, volume, flashlight, DND, alarms/timers, rotation, media controls, file search, and MediaProjection capture.
- `tools/ToolRegistry.kt` & `agent/AgentLoop.kt` — Gemini function-calling planner loop running one step at a time with instant STOP cancellation.
- `overlay/AgentOverlayService.kt` — Floating step indicator + big red **STOP** button.
- `safety/SafetyGuard.kt` & `security/SecureVault.kt` — Mandatory confirmations for calls/SMS/deletes/payments/banking/passwords/installs/posts, password & banking blocking, timestamped activity log, Android Keystore `EncryptedSharedPreferences`, BiometricPrompt settings lock, and notification kill switch.

## How to Build & Install on Your Phone

1. **Open in Android Studio** (Ladybug / 2024.2 or newer with JDK 17):
   - Choose **File > Open** and select the `android-jarvis` folder.
   - Let Gradle sync and download the Jetpack Compose, OkHttp, Biometric, and Security Crypto dependencies.
2. **Build the APK**:
   - Click **Build > Build Bundle(s) / APK(s) > Build APK(s)** (or run `./gradlew assembleDebug` in a terminal inside `android-jarvis/`).
3. **Install on Your Android Phone**:
   - **Option A (USB Debugging)**: Enable *Developer Options > USB Debugging* on your phone, connect via USB, and click **Run** in Android Studio (or run `adb install app/build/outputs/apk/debug/app-debug.apk`).
   - **Option B (APK Copy)**: Transfer `app/build/outputs/apk/debug/app-debug.apk` to your phone and tap it to install.
4. **First Launch Setup**:
   - Follow the **Phone Control Setup** wizard to enable Accessibility Service, Notification Access, Floating Overlay, Microphone, and Phone/SMS permissions.
   - Tap the **Settings** gear (unlocks with fingerprint/PIN), paste your Gemini API key (encrypted locally in Android Keystore), and choose your preferred English accent (`en-US`, `en-GB`, or `en-UG`).
