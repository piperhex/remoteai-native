package com.codexswitch.desktop

import android.app.Activity
import android.os.Build
import android.view.Display
import android.view.View
import android.view.WindowManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableArray
import kotlin.math.min
import kotlin.math.roundToInt

internal data class TabletMode(val width: Int, val height: Int, val fps: Int) {
  val valid: Boolean get() = width in 320..4096 && height in 320..4096 &&
    width % 2 == 0 && height % 2 == 0 && width * height <= 4096 * 2304 && fps in 24..144

  fun supportsDecoder(): Boolean = valid && listOf("video/hevc", "video/avc").any {
    TabletDecoder.hardware(it, width, height, fps) != null
  }
}

// Offer native timing first, then common lower refresh rates and a 1080p compatibility mode.
// Rotation transposes a mode without changing its pixel budget.
internal fun tabletModes(supported: Array<Display.Mode>): WritableArray {
  val modes = linkedSetOf<TabletMode>()
  val ordered = supported.sortedWith(compareByDescending<Display.Mode> {
    it.physicalWidth.toLong() * it.physicalHeight
  }.thenByDescending { it.refreshRate })
  for (display in ordered) {
    val w = maxOf(display.physicalWidth, display.physicalHeight)
    val h = minOf(display.physicalWidth, display.physicalHeight)
    val scale = min(1.0, min(4096.0 / w, 2304.0 / h))
    val maximum = min(144, display.refreshRate.roundToInt())
    if (maximum < 60 && modes.isNotEmpty()) continue
    modes.add(TabletMode((w * scale / 2).toInt() * 2, (h * scale / 2).toInt() * 2, maximum))
  }
  modes.add(TabletMode(1920, 1080, 60))
  return Arguments.createArray().apply {
    modes.filter { it.supportsDecoder() }.take(8).forEach { mode ->
      pushMap(Arguments.createMap().apply {
        putInt("width", mode.width)
        putInt("height", mode.height)
        putInt("fps", mode.fps)
      })
    }
  }
}

private data class WindowTiming(val id: Int, val rate: Float, val balanced: Boolean) {
  fun applyTo(params: WindowManager.LayoutParams) {
    params.preferredDisplayModeId = id
    params.preferredRefreshRate = rate
    if (Build.VERSION.SDK_INT >= 35) params.isFrameRatePowerSavingsBalanced = balanced
  }

  companion object {
    fun read(params: WindowManager.LayoutParams) = WindowTiming(
      params.preferredDisplayModeId, params.preferredRefreshRate,
      Build.VERSION.SDK_INT >= 35 && params.isFrameRatePowerSavingsBalanced
    )
  }
}

/** Request the same display mode on the activity and its dialog. Restore both on pause. */
internal class TabletWindow(private val view: View) {
  private var restore: (() -> Unit)? = null

  fun request(mode: TabletMode, activity: Activity?) {
    val root = view.rootView
    val params = root.layoutParams as? WindowManager.LayoutParams ?: return
    val display = view.display ?: return
    val manager = view.context.getSystemService(WindowManager::class.java) ?: return
    val candidates = display.supportedModes.filter { it.refreshRate.roundToInt() == mode.fps }
    val target = candidates.find {
      maxOf(it.physicalWidth, it.physicalHeight) == maxOf(mode.width, mode.height) &&
        minOf(it.physicalWidth, it.physicalHeight) == minOf(mode.width, mode.height)
    } ?: candidates.find { it.physicalWidth == display.mode.physicalWidth &&
      it.physicalHeight == display.mode.physicalHeight }
    val old = WindowTiming.read(params)
    val viewRate = if (Build.VERSION.SDK_INT >= 35) view.requestedFrameRate else 0f
    fun update(timing: WindowTiming) {
      timing.applyTo(params)
      if (root.isAttachedToWindow) {
        try { manager.updateViewLayout(root, params) }
        catch (_: IllegalArgumentException) { /* The modal has already been dismissed. */ }
      }
    }
    // Some Android builds derive the refresh limit from the underlying activity,
    // even when a full-screen dialog owns the visible surface.
    val parent = activity?.window?.takeIf { it.decorView !== root }
    val parentTiming = parent?.attributes?.let { WindowTiming.read(it) }
    fun updateParent(timing: WindowTiming) {
      if (parent == null || !parent.decorView.isAttachedToWindow) return
      parent.attributes = parent.attributes.also(timing::applyTo)
    }
    restore = {
      if (Build.VERSION.SDK_INT >= 35) view.requestedFrameRate = viewRate
      update(old)
      parentTiming?.let(::updateParent)
    }
    val requested = WindowTiming(target?.modeId ?: 0, mode.fps.toFloat(), false)
    if (Build.VERSION.SDK_INT >= 35) view.requestedFrameRate = requested.rate
    updateParent(requested)
    update(requested)
  }

  fun reset() {
    restore?.invoke()
    restore = null
  }
}
