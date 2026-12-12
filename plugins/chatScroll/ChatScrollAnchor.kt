package com.codexswitch.scroll

import android.view.ViewGroup
import com.facebook.react.bridge.UIManager
import com.facebook.react.bridge.UIManagerListener
import com.facebook.react.common.annotations.UnstableReactNativeAPI
import com.facebook.react.views.scroll.ReactScrollView
import com.facebook.react.views.scroll.ReactScrollViewHelper
import com.facebook.react.views.scroll.ScrollEventType
import java.util.WeakHashMap

/** Apply bottom following in the same native layout pass, before changed messages can be drawn. */
@OptIn(UnstableReactNativeAPI::class)
class ChatScrollAnchor : ReactScrollViewHelper.ScrollListener,
  ReactScrollViewHelper.LayoutChangeListener, UIManagerListener {
  private enum class Motion { IDLE, DRAG, MOMENTUM }

  private data class Position(
    var following: Boolean,
    val edgeDistance: Float,
    var offset: Int,
    var motion: Motion = Motion.IDLE,
    var paused: Boolean = false,
    var mounting: Boolean = false,
    var pinnedBeforeMount: Boolean = false,
  )
  private val positions = WeakHashMap<ReactScrollView, Position>()
  private var listening = false
  private val managers = mutableSetOf<UIManager>()

  fun attach(view: ReactScrollView, following: Boolean, edgeDistance: Float, manager: UIManager) {
    if (!listening) {
      ReactScrollViewHelper.addScrollListener(this)
      ReactScrollViewHelper.addLayoutChangeListener(this)
      listening = true
    }
    if (managers.add(manager)) manager.addUIManagerEventListener(this)
    positions[view] = Position(following, edgeDistance, view.scrollY)
    follow(view)
  }

  fun setFollowing(view: ReactScrollView, following: Boolean) {
    val position = positions[view] ?: return
    position.following = following
    // A pagination request must remain paused through the drag that requested it.
    position.paused = !following
    if (following) position.motion = Motion.IDLE
    follow(view)
  }

  fun detach(view: ReactScrollView) {
    positions.remove(view)
  }

  fun finishLoadingOlder(view: ReactScrollView) {
    positions[view]?.paused = false
  }

  fun clear() {
    positions.clear()
    ReactScrollViewHelper.removeScrollListener(this)
    ReactScrollViewHelper.removeLayoutChangeListener(this)
    managers.forEach { it.removeUIManagerEventListener(this) }
    managers.clear()
    listening = false
  }

  private fun bottom(view: ReactScrollView): Int =
    maxOf(0, (view.getChildAt(0)?.height ?: 0) - view.height + view.paddingTop + view.paddingBottom)

  private fun follow(view: ViewGroup?) {
    if (view !is ReactScrollView || !view.isShown || view.height <= 0) return
    val position = positions[view] ?: return
    if (!position.following || view.getChildAt(0) == null) return
    if (position.motion != Motion.IDLE && !position.pinnedBeforeMount) return
    val target = bottom(view)
    if (view.scrollY != target) view.scrollTo(view.scrollX, target)
  }

  override fun onLayout(scrollView: ViewGroup?) = follow(scrollView)
  override fun onLayoutChange(scrollView: ViewGroup) = follow(scrollView)

  // Read any throttled finger/fling movement before Fabric clamps the offset and restores its visible row.
  override fun willMountItems(uiManager: UIManager) {
    positions.forEach { (view, position) ->
      if (position.motion == Motion.IDLE || position.mounting) return@forEach
      updateFollowing(view, position)
      position.mounting = true
      position.pinnedBeforeMount = position.motion == Motion.MOMENTUM && position.following &&
        view.scrollY == bottom(view)
    }
  }

  // Both adjustments can emit scroll events, or neither may fire. Resume from the final native offset.
  override fun didDispatchMountItems(uiManager: UIManager) {
    positions.keys.toList().forEach { view ->
      follow(view)
      val position = positions[view] ?: return@forEach
      if (position.mounting) {
        position.offset = view.scrollY
        position.mounting = false
        position.pinnedBeforeMount = false
      }
    }
  }
  override fun willDispatchViewUpdates(uiManager: UIManager) = Unit
  override fun didMountItems(uiManager: UIManager) = Unit
  override fun didScheduleMountItems(uiManager: UIManager) = Unit

  private fun updateFollowing(view: ReactScrollView, position: Position) {
    val movement = view.scrollY - position.offset
    position.offset = view.scrollY
    // End events often repeat the final offset; proximity alone must not resume an upward drag.
    if (position.motion == Motion.IDLE || position.paused || movement == 0) return
    position.following = movement > 0 && bottom(view) - view.scrollY < position.edgeDistance
  }

  override fun onScroll(view: ViewGroup?, type: ScrollEventType?, xVelocity: Float, yVelocity: Float) {
    if (view !is ReactScrollView) return
    val position = positions[view] ?: return
    when (type) {
      ScrollEventType.BEGIN_DRAG -> {
        position.offset = view.scrollY
        position.motion = Motion.DRAG
      }
      ScrollEventType.MOMENTUM_BEGIN -> position.motion = Motion.MOMENTUM
      ScrollEventType.END_DRAG, ScrollEventType.MOMENTUM_END -> {
        updateFollowing(view, position)
        position.motion = Motion.IDLE
      }
      ScrollEventType.SCROLL -> if (!position.mounting) updateFollowing(view, position)
      else -> Unit
    }
  }
}
