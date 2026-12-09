package com.jarvis.assistant.overlay

import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.os.IBinder
import android.provider.Settings
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

class AgentOverlayService : Service() {

    private var windowManager: WindowManager? = null
    private var rootView: LinearLayout? = null
    private var stepTextView: TextView? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        if (!Settings.canDrawOverlays(this)) return

        windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(28, 18, 20, 18)
            setBackgroundColor(Color.parseColor("#E60D1B3A"))
        }

        val label = TextView(this).apply {
            setTextColor(Color.parseColor("#EAF4FF"))
            textSize = 13f
            text = "JARVIS active"
        }

        val stopBtn = Button(this).apply {
            text = "STOP"
            setBackgroundColor(Color.parseColor("#E11D48"))
            setTextColor(Color.WHITE)
            setOnClickListener {
                onStopRequested?.invoke()
                stopSelf()
            }
        }

        container.addView(label)
        container.addView(stopBtn)
        stepTextView = label
        rootView = container

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            y = 120
        }

        windowManager?.addView(container, params)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val text = intent?.getStringExtra(EXTRA_STEP)
        if (!text.isNullOrBlank()) {
            stepTextView?.text = text
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        rootView?.let { windowManager?.removeView(it) }
        rootView = null
        super.onDestroy()
    }

    companion object {
        const val EXTRA_STEP = "step_text"
        var onStopRequested: (() -> Unit)? = null
    }
}
