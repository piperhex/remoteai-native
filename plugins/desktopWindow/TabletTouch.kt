package com.codexswitch.desktop

import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.roundToInt

/** Keep pointer motion off the JS bridge, in coordinates relative to the video surface. */
internal class TabletTouch(private val view: View, private val send: (String) -> Unit) {
  private val slop = ViewConfiguration.get(view.context).scaledTouchSlop
  private val density = view.resources.displayMetrics.density
  private var startX = 0f
  private var startY = 0f
  private var previousX = 0f
  private var previousY = 0f
  private var x = .5f
  private var y = .5f
  private var drag = false
  private var multiple = false
  private var moved = false
  private var longPress = false
  private var active = false
  var direct = true
    set(value) {
      if (field != value) cancel()
      field = value
    }

  private fun move() = JSONObject().put("kind", "move").put("x", x.toDouble()).put("y", y.toDouble())
  private fun button(down: Boolean, name: String = "left") =
    JSONObject().put("kind", "button").put("button", name).put("down", down)
  private fun transmit(vararg events: JSONObject) = send(JSONArray(events.toList()).toString())

  private val held = Runnable {
    if (!active || multiple || moved) return@Runnable
    longPress = true
    if (direct) transmit(move(), button(true, "right"), button(false, "right"))
    else {
      drag = true
      transmit(move(), button(true))
    }
  }

  fun cursor(px: Int, py: Int, mode: TabletMode) {
    if (active || px < 0 || py < 0) return
    x = px.toFloat() / mode.width
    y = py.toFloat() / mode.height
  }

  fun cancel() {
    view.removeCallbacks(held)
    if (drag) transmit(button(false))
    drag = false
    active = false
  }

  private fun absolute(px: Float, py: Float) {
    x = (px / view.width).coerceIn(0f, 1f)
    y = (py / view.height).coerceIn(0f, 1f)
  }

  private fun begin(e: MotionEvent) {
    cancel()
    view.parent?.requestDisallowInterceptTouchEvent(true)
    moved = false
    multiple = false
    longPress = false
    active = true
    startX = e.x
    startY = e.y
    previousX = e.x
    previousY = e.y
    if (direct) absolute(e.x, e.y)
    view.postDelayed(held, ViewConfiguration.getLongPressTimeout().toLong())
  }

  private fun scroll(e: MotionEvent) {
    if (e.pointerCount != 2) return
    val px = (e.x + e.getX(1)) / 2
    val py = (e.y + e.getY(1)) / 2
    val dx = px - previousX
    val dy = py - previousY
    if (maxOf(abs(dx), abs(dy)) < density * 9) return
    val horizontal = abs(dx) > abs(dy)
    val delta = (((if (horizontal) -dx else dy) / density * 6).roundToInt()).coerceIn(-1200, 1200)
    transmit(move(), JSONObject().put("kind", "wheel").put("delta", delta).put("horizontal", horizontal))
    previousX = px
    previousY = py
  }

  private fun motion(e: MotionEvent) {
    if (multiple) return scroll(e)
    if (!moved && abs(e.x - startX) + abs(e.y - startY) < slop) return
    moved = true
    view.removeCallbacks(held)
    if (direct) {
      if (longPress) return
      if (!drag) {
        drag = true
        transmit(move(), button(true))
      }
      absolute(e.x, e.y)
    } else {
      x = (x + (e.x - previousX) * 1.35f / view.width).coerceIn(0f, 1f)
      y = (y + (e.y - previousY) * 1.35f / view.height).coerceIn(0f, 1f)
    }
    previousX = e.x
    previousY = e.y
    transmit(move())
  }

  fun touch(e: MotionEvent): Boolean {
    if (view.width == 0 || view.height == 0) return false
    when (e.actionMasked) {
      MotionEvent.ACTION_DOWN -> begin(e)
      MotionEvent.ACTION_POINTER_DOWN -> {
        cancel()
        multiple = true
        if (e.pointerCount == 2) {
          previousX = (e.x + e.getX(1)) / 2
          previousY = (e.y + e.getY(1)) / 2
        }
      }
      MotionEvent.ACTION_MOVE -> motion(e)
      MotionEvent.ACTION_UP -> {
        if (active && !multiple && !moved && !longPress) transmit(move(), button(true), button(false))
        cancel()
      }
      MotionEvent.ACTION_CANCEL -> cancel()
    }
    return true
  }
}
