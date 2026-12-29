package com.codexswitch.desktop

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.view.MotionEvent
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.widget.FrameLayout
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp

class TabletSurfaceManager : SimpleViewManager<TabletSurface>() {
  override fun getName() = "RemoteTabletSurface"
  override fun createViewInstance(context: ThemedReactContext) = TabletSurface(context)

  @ReactProp(name = "direct", defaultBoolean = true)
  fun setDirect(view: TabletSurface, direct: Boolean) { view.direct = direct }

  override fun onDropViewInstance(view: TabletSurface) {
    view.dispose()
    super.onDropViewInstance(view)
  }
}

class TabletSurface(private val react: ThemedReactContext) : FrameLayout(react),
  SurfaceHolder.Callback, LifecycleEventListener {
  private val video = SurfaceView(context)
  private val window = TabletWindow(this)
  private val touch = TabletTouch(this, ::input)
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val cursor = Path().apply {
    moveTo(0f, 0f); lineTo(1f, 18f); lineTo(5f, 14f); lineTo(9f, 21f)
    lineTo(12f, 19f); lineTo(8f, 12f); lineTo(14f, 12f); close()
  }
  private var px = -1
  private var py = -1
  private var active = false
  private var disposed = false
  private var generation = 0
  private var receiver: TabletReceiver? = null
  private var offer: TabletOffer? = null
  private var mode: TabletMode? = null
  var direct: Boolean
    get() = touch.direct
    set(value) { touch.direct = value }

  init {
    addView(video, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    video.holder.addCallback(this)
    react.addLifecycleEventListener(this)
  }

  internal fun attach(value: String, next: TabletMode) {
    if (disposed || !next.valid) return
    if (next != mode) {
      stop(true)
      mode = next
    }
    if (offer != null) return start()
    val stamp = ++generation
    // A single viewer keeps the same authenticated client across rotation and Surface recreation.
    Thread({
      val candidate = try { TabletOffer(value) } catch (_: Exception) { null }
      post {
        if (!disposed && stamp == generation) {
          offer = candidate
          if (candidate == null) state("ended", null, "invalid") else start()
        }
      }
    }, "TabletOffer").start()
  }

  fun input(events: String) { receiver?.input(events) }

  private fun start() {
    val currentOffer = offer ?: return
    val selected = mode ?: return
    if (!active || disposed || receiver != null || !isAttachedToWindow || !video.holder.surface.isValid) return
    keepScreenOn = true
    window.request(selected, react.currentActivity)
    val stamp = ++generation
    receiver = TabletReceiver(context, currentOffer, video.holder.surface, selected.width,
      selected.height, selected.fps, Listener(stamp, selected)).also { it.start() }
  }

  private fun stop(pause: Boolean) {
    touch.cancel()
    val current = receiver ?: return
    ++generation
    receiver = null
    current.stop(pause)
    px = -1
    invalidate()
    keepScreenOn = false
    window.reset()
    if (pause) state("paused", null, null)
  }

  fun dispose() {
    disposed = true
    ++generation
    stop(false)
    offer = null
    react.removeLifecycleEventListener(this)
    video.holder.removeCallback(this)
  }

  override fun surfaceCreated(holder: SurfaceHolder) = start()
  override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) = start()
  override fun surfaceDestroyed(holder: SurfaceHolder) = stop(true)
  override fun onHostResume() { active = true; start() }
  override fun onHostPause() { active = false; stop(true) }
  override fun onHostDestroy() = dispose()

  override fun onTouchEvent(event: MotionEvent): Boolean = touch.touch(event)

  override fun dispatchDraw(canvas: Canvas) {
    super.dispatchDraw(canvas)
    val selected = mode ?: return
    if (px < 0 || py < 0) return
    canvas.save()
    canvas.translate(width.toFloat() * px / selected.width, height.toFloat() * py / selected.height)
    val density = resources.displayMetrics.density
    canvas.scale(density, density)
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = 2f
    paint.color = Color.WHITE
    canvas.drawPath(cursor, paint)
    paint.style = Paint.Style.FILL
    paint.color = Color.BLACK
    canvas.drawPath(cursor, paint)
    canvas.restore()
  }

  private fun update(block: WritableMap.() -> Unit) {
    if (disposed || !react.hasActiveReactInstance()) return
    val data = Arguments.createMap().apply {
      putInt("tag", id)
      putDouble("hz", display?.refreshRate?.toDouble() ?: 0.0)
      block()
    }
    react.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit("tabletDisplayUpdate", data)
  }

  private fun state(state: String, route: String?, error: String?) = update {
    putString("state", state)
    putString("route", route)
    putString("error", error)
  }

  private inner class Listener(private val stamp: Int, private val selected: TabletMode) :
    TabletReceiver.Listener {
    override fun status(state: String, route: String?, error: String?) {
      post { if (generation == stamp) state(state, route, error) }
    }

    override fun cursor(x: Int, y: Int) {
      post {
        if (generation == stamp) {
          px = x
          py = y
          touch.cursor(x, y, selected)
          invalidate()
        }
      }
    }

    override fun sample(route: String, codec: String, received: Double, decoded: Double, rendered: Double,
                        mbps: Double, decodeMs: Double, pending: Long) {
      post {
        if (generation == stamp) update {
          putString("route", route)
          putString("codec", codec)
          putDouble("received", received)
          putDouble("decoded", decoded)
          putDouble("rendered", rendered)
          putDouble("mbps", mbps)
          putDouble("decodeMs", decodeMs)
          putDouble("pending", pending.toDouble())
        }
      }
    }
  }
}
