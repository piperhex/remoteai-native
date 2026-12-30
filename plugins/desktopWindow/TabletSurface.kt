package com.codexswitch.desktop

import android.graphics.Canvas
import android.view.MotionEvent
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.View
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
  // Android calculates the window's transparent region in child order. A cursor painted
  // in dispatchDraw is invisible to that calculation, so a SurfaceView can punch through
  // both the cursor and the area the collapsed toolbar will occupy when expanded.
  private val pointerLayer: View = object : View(context) {
    override fun onDraw(canvas: Canvas) = pointer.draw(canvas)
  }
  private val pointer = TabletPointer(pointerLayer, video)
  private var active = false
  private var disposed = false
  private var generation = 0
  private var receiver: TabletReceiver? = null
  private var offer: TabletOffer? = null
  private var mode: TabletMode? = null
  private var cursorX = -1.0
  private var cursorY = -1.0
  private var cursorPending = false
  // Windows cursor images stay native. Only the optional mouse panel needs position updates.
  private val publishCursor = Runnable {
    cursorPending = false
    if (!direct) update("tabletDisplayCursor") {
      putDouble("x", cursorX)
      putDouble("y", cursorY)
    }
  }
  var direct = true
    set(value) {
      if (value == field) return
      touch.cancel()
      field = value
      removeCallbacks(publishCursor)
      publishCursor.run()
    }

  init {
    addView(video, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    pointerLayer.importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    addView(pointerLayer, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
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
    clearCursor()
    val current = receiver ?: return
    ++generation
    receiver = null
    current.stop(pause)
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

  // The remote desktop mouse panel handles the whole stage in mouse mode.
  override fun onTouchEvent(event: MotionEvent): Boolean = direct && touch.touch(event)

  private fun clearCursor() {
    pointer.clear()
    cursorX = -1.0
    cursorY = -1.0
    removeCallbacks(publishCursor)
    cursorPending = false
  }

  private fun update(event: String = "tabletDisplayUpdate", block: WritableMap.() -> Unit) {
    if (disposed || !react.hasActiveReactInstance()) return
    val data = Arguments.createMap().apply {
      putInt("tag", id)
      putDouble("hz", display?.refreshRate?.toDouble() ?: 0.0)
      block()
    }
    react.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit(event, data)
  }

  private fun state(state: String, route: String?, error: String?) = update {
    putString("state", state)
    putString("route", route)
    putString("error", error)
  }

  private inner class Listener(private val stamp: Int, private val selected: TabletMode) :
    TabletReceiver.Listener {
    override fun status(state: String, route: String?, error: String?) {
      post {
        if (generation != stamp) return@post
        if (state != "connected") clearCursor()
        state(state, route, error)
      }
    }

    override fun cursor(x: Int, y: Int, image: TabletCursor?) {
      post {
        if (generation == stamp) {
          pointer.update(x, y, image, selected)
          cursorX = x.toDouble() / (selected.width - 1)
          cursorY = y.toDouble() / (selected.height - 1)
          if (!direct && !cursorPending) {
            cursorPending = true
            postDelayed(publishCursor, 50)
          }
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
          if (decodeMs >= 0) putDouble("decodeMs", decodeMs)
          putDouble("pending", pending.toDouble())
        }
      }
    }
  }
}
