package com.codexswitch.desktop

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorSpace
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PorterDuff
import android.graphics.PorterDuffColorFilter
import android.graphics.Rect
import android.graphics.RectF
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.View

/** Draw in the decoded desktop's pixel space. The coordinates identify the click, not the bitmap corner. */
internal class TabletPointer(private val host: View, private val video: SurfaceView) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
  private val outline = Paint().apply {
    colorFilter = PorterDuffColorFilter(Color.BLACK, PorterDuff.Mode.SRC_IN)
  }
  private val target = RectF()
  private val handler = Handler(Looper.getMainLooper())
  private var x = -1
  private var y = -1
  private var size: TabletMode? = null
  private var shape: TabletCursor? = null
  private var bitmap: Bitmap? = null
  private var mask: InvertedPixels? = null

  // Only used with a position-only Windows host, or if Windows failed to supply the cursor.
  private val fallback = Path().apply {
    moveTo(0f, 0f); lineTo(1f, 18f); lineTo(5f, 14f); lineTo(9f, 21f)
    lineTo(12f, 19f); lineTo(8f, 12f); lineTo(14f, 12f); close()
  }

  fun update(px: Int, py: Int, image: TabletCursor?, mode: TabletMode) {
    if (px < 0 || py < 0) return clear()
    x = px
    y = py
    size = mode
    if (shape !== image) {
      mask?.stop()
      mask = null
      shape = image
      bitmap = image?.let { cursor ->
        val pixels = cursor.colors
        val colors = if (cursor.inverts) IntArray(pixels.size).also(cursor::compose) else pixels
        Bitmap.createBitmap(colors, cursor.width, cursor.height, Bitmap.Config.ARGB_8888)
      }
      if (image?.inverts == true && Build.VERSION.SDK_INT >= 26) {
        mask = InvertedPixels(image, mode).also { handler.post(it) }
      }
    }
    host.invalidate()
  }

  fun clear() {
    mask?.stop()
    mask = null
    bitmap = null
    shape = null
    size = null
    host.invalidate()
  }

  fun draw(canvas: Canvas) {
    val mode = size ?: return
    val scaleX = host.width.toFloat() / mode.width
    val scaleY = host.height.toFloat() / mode.height
    val cursor = shape
    val pixels = bitmap
    if (cursor == null || pixels == null) return drawFallback(canvas, x * scaleX, y * scaleY)
    val left = (x - cursor.hotX) * scaleX
    val top = (y - cursor.hotY) * scaleY
    target.set(left, top, left + cursor.width * scaleX, top + cursor.height * scaleY)
    val resolved = mask?.current()
    if (cursor.inverts && resolved == null) {
      // Keep the shape legible on light backgrounds while waiting for the first video buffer.
      target.offset(1f, 1f)
      canvas.drawBitmap(pixels, null, target, outline)
      target.offset(-1f, -1f)
    }
    canvas.drawBitmap(resolved ?: pixels, null, target, paint)
  }

  private fun drawFallback(canvas: Canvas, left: Float, top: Float) {
    canvas.save()
    canvas.translate(left, top)
    val density = host.resources.displayMetrics.density
    canvas.scale(density, density)
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = 2f
    paint.color = Color.BLACK
    canvas.drawPath(fallback, paint)
    paint.style = Paint.Style.FILL
    paint.color = Color.WHITE
    canvas.drawPath(fallback, paint)
    canvas.restore()
  }

  /** A SurfaceView is composited separately from its parent. Keep a small patch around an XOR
   * cursor so it can move between samples. Ordinary color cursors need no video readback. */
  private inner class InvertedPixels(val image: TabletCursor, val mode: TabletMode) : Runnable {
    private val pixels = IntArray(image.colors.size)
    private val result = Bitmap.createBitmap(image.width, image.height, Bitmap.Config.ARGB_8888)
    private val width = minOf(mode.width, maxOf(image.width, 192))
    private val height = minOf(mode.height, maxOf(image.height, 192))
    private val area = Rect()
    private val visible = Rect()
    private var patch = newPatch()
    private var next = newPatch()
    private var drawnX = -1
    private var drawnY = -1

    private fun newPatch() = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    fun stop() = handler.removeCallbacks(this)

    fun current(): Bitmap? {
      if (drawnX == x && drawnY == y) return result
      val left = x - image.hotX
      val top = y - image.hotY
      visible.set(left, top, left + image.width, top + image.height)
      if (!visible.intersect(0, 0, mode.width, mode.height) || !area.contains(visible)) return null
      val offset = (visible.top - top) * image.width + visible.left - left
      patch.getPixels(pixels, offset, image.width, visible.left - area.left, visible.top - area.top,
        visible.width(), visible.height())
      image.compose(pixels)
      result.setPixels(pixels, 0, image.width, 0, 0, image.width, image.height)
      drawnX = x
      drawnY = y
      return result
    }

    override fun run() {
      if (mask !== this || !video.holder.surface.isValid || Build.VERSION.SDK_INT < 26) return
      val left = (x - image.hotX - (width - image.width) / 2).coerceIn(0, mode.width - width)
      val top = (y - image.hotY - (height - image.height) / 2).coerceIn(0, mode.height - height)
      val rect = Rect(left, top, left + width, top + height)
      try {
        // Preserve the SDR video's encoded values. Windows XOR operates on these bytes,
        // so getPixels must not apply a second transfer curve on the way to the overlay.
        if (Build.VERSION.SDK_INT >= 29) next.setColorSpace(ColorSpace.get(ColorSpace.Named.BT709))
        PixelCopy.request(video, rect, next, { status ->
          if (mask !== this) return@request
          if (status == PixelCopy.SUCCESS) {
            if (Build.VERSION.SDK_INT >= 29) next.setColorSpace(ColorSpace.get(ColorSpace.Named.SRGB))
            val previous = patch
            patch = next
            next = previous
            area.set(rect)
            drawnX = -1
            host.invalidate()
          }
          handler.postDelayed(this, 50)
        }, handler)
      } catch (_: IllegalArgumentException) {
        // The video surface can be destroyed between the validity check and the request.
      }
    }
  }
}
