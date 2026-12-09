package com.jarvis.assistant.accessibility

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Bitmap
import android.graphics.Path
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.util.Base64
import android.view.Display
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import kotlinx.coroutines.CompletableDeferred
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream

class JarvisAccessibilityService : AccessibilityService() {

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Screen state is queried on demand by AgentLoop
    }

    override fun onInterrupt() {
        // Handled by service lifecycle
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        super.onDestroy()
    }

    fun currentPackageName(): String =
        rootInActiveWindow?.packageName?.toString() ?: ""

    fun readScreenSummary(allowSensitive: Boolean = false): JSONObject {
        val root = rootInActiveWindow ?: return JSONObject().put("error", "No active window")
        val pkg = root.packageName?.toString() ?: "unknown"
        val items = JSONArray()
        collectNodes(root, items, allowSensitive, maxNodes = 80)
        return JSONObject()
            .put("packageName", pkg)
            .put("elements", items)
    }

    private fun collectNodes(
        node: AccessibilityNodeInfo?,
        out: JSONArray,
        allowSensitive: Boolean,
        maxNodes: Int
    ) {
        if (node == null || out.length() >= maxNodes) return

        val isPassword = node.isPassword
        if (isPassword && !allowSensitive) {
            out.put(JSONObject().put("type", "password_field_hidden").put("protected", true))
        } else {
            val text = node.text?.toString()?.trim().orEmpty()
            val desc = node.contentDescription?.toString()?.trim().orEmpty()
            val viewId = node.viewIdResourceName?.substringAfterLast("/") ?: ""

            if (text.isNotEmpty() || desc.isNotEmpty() || node.isClickable || node.isEditable) {
                val rect = Rect()
                node.getBoundsInScreen(rect)
                out.put(
                    JSONObject()
                        .put("text", text)
                        .put("desc", desc)
                        .put("id", viewId)
                        .put("clickable", node.isClickable)
                        .put("editable", node.isEditable)
                        .put("bounds", "${rect.left},${rect.top},${rect.right},${rect.bottom}")
                )
            }
        }

        for (i in 0 until node.childCount) {
            if (out.length() >= maxNodes) break
            collectNodes(node.getChild(i), out, allowSensitive, maxNodes)
        }
    }

    fun tapElementByTextOrBounds(query: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val target = findNodeByText(root, query)
        if (target != null) {
            var clickable: AccessibilityNodeInfo? = target
            while (clickable != null && !clickable.isClickable) {
                clickable = clickable.parent
            }
            if (clickable != null && clickable.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                return true
            }
            val rect = Rect()
            target.getBoundsInScreen(rect)
            return tapPoint(rect.exactCenterX(), rect.exactCenterY())
        }
        return false
    }

    fun tapPoint(x: Float, y: Float): Boolean {
        val path = Path().apply { moveTo(x, y) }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 80))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    fun swipe(startX: Float, startY: Float, endX: Float, endY: Float, durationMs: Long = 280): Boolean {
        val path = Path().apply {
            moveTo(startX, startY)
            lineTo(endX, endY)
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, durationMs))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    fun scroll(direction: String): Boolean {
        val dm = resources.displayMetrics
        val cx = dm.widthPixels / 2f
        val top = dm.heightPixels * 0.25f
        val bottom = dm.heightPixels * 0.75f
        return when (direction.lowercase()) {
            "up", "back" -> swipe(cx, top, cx, bottom)
            else -> swipe(cx, bottom, cx, top)
        }
    }

    fun typeIntoFocusedOrField(
        text: String,
        targetHint: String?,
        allowPasswordField: Boolean = false
    ): Boolean {
        val root = rootInActiveWindow ?: return false
        val target = if (!targetHint.isNullOrBlank()) {
            findEditableNode(root, targetHint)
        } else {
            root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT) ?: findFirstEditable(root)
        } ?: return false

        if (target.isPassword && !allowPasswordField) {
            return false
        }

        target.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        }
        return target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
    }

    fun pressBack(): Boolean = performGlobalAction(GLOBAL_ACTION_BACK)
    fun pressHome(): Boolean = performGlobalAction(GLOBAL_ACTION_HOME)
    fun pressRecents(): Boolean = performGlobalAction(GLOBAL_ACTION_RECENTS)
    fun openNotificationShade(): Boolean = performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS)

    suspend fun takeScreenshotBase64(): String? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            return null
        }
        val deferred = CompletableDeferred<String?>()
        takeScreenshot(
            Display.DEFAULT_DISPLAY,
            mainExecutor,
            object : TakeScreenshotCallback {
                override fun onSuccess(screenshot: ScreenshotResult) {
                    val bmp = Bitmap.wrapHardwareBuffer(
                        screenshot.hardwareBuffer,
                        screenshot.colorSpace
                    )
                    val out = ByteArrayOutputStream()
                    bmp?.copy(Bitmap.Config.ARGB_8888, false)
                        ?.compress(Bitmap.CompressFormat.JPEG, 70, out)
                    screenshot.hardwareBuffer.close()
                    val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                    deferred.complete(b64)
                }

                override fun onFailure(errorCode: Int) {
                    deferred.complete(null)
                }
            }
        )
        return deferred.await()
    }

    private fun findNodeByText(root: AccessibilityNodeInfo, query: String): AccessibilityNodeInfo? {
        val q = query.lowercase()
        val text = root.text?.toString()?.lowercase().orEmpty()
        val desc = root.contentDescription?.toString()?.lowercase().orEmpty()
        if (text.contains(q) || desc.contains(q)) return root
        for (i in 0 until root.childCount) {
            val child = root.getChild(i) ?: continue
            val match = findNodeByText(child, query)
            if (match != null) return match
        }
        return null
    }

    private fun findEditableNode(root: AccessibilityNodeInfo, hint: String): AccessibilityNodeInfo? {
        val h = hint.lowercase()
        val label = (root.text?.toString().orEmpty() + " " + root.hintText?.toString().orEmpty()).lowercase()
        if (root.isEditable && label.contains(h)) return root
        for (i in 0 until root.childCount) {
            val child = root.getChild(i) ?: continue
            val match = findEditableNode(child, hint)
            if (match != null) return match
        }
        return null
    }

    private fun findFirstEditable(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        if (root.isEditable) return root
        for (i in 0 until root.childCount) {
            val child = root.getChild(i) ?: continue
            val match = findFirstEditable(child)
            if (match != null) return match
        }
        return null
    }

    companion object {
        @Volatile
        var instance: JarvisAccessibilityService? = null
    }
}
