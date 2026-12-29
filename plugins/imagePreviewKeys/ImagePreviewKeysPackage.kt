package com.codexswitch.preview

import android.view.KeyEvent
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.ViewManager
import com.facebook.react.uimanager.events.Event
import com.facebook.react.views.view.ReactViewGroup
import com.facebook.react.views.view.ReactViewManager

private const val PAGE_EVENT = "topImagePage"

private class PreviewKeys(private val reactContext: ThemedReactContext) : ReactViewGroup(reactContext) {
  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    // The modal owns a separate window. Keep keys in its focus chain even after a touch.
    isFocusableInTouchMode = true
    requestFocus()
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    if (!event.hasNoModifiers() || findFocus()?.onCheckIsTextEditor() == true) return super.dispatchKeyEvent(event)
    val direction = when (event.keyCode) {
      KeyEvent.KEYCODE_DPAD_LEFT -> "previous"
      KeyEvent.KEYCODE_DPAD_RIGHT -> "next"
      else -> return super.dispatchKeyEvent(event)
    }
    if (event.action == KeyEvent.ACTION_DOWN) {
      UIManagerHelper.getEventDispatcherForReactTag(reactContext, id)?.dispatchEvent(
        ImagePageEvent(UIManagerHelper.getSurfaceId(reactContext), id, direction))
    }
    return true
  }
}

private class ImagePageEvent(surfaceId: Int, viewTag: Int, private val direction: String) :
  Event<ImagePageEvent>(surfaceId, viewTag) {
  override fun getEventName() = PAGE_EVENT
  override fun canCoalesce() = false
  override fun getEventData() = Arguments.createMap().apply { putString("direction", direction) }
}

private class ImagePreviewKeysManager : ReactViewManager() {
  override fun getName() = "ImagePreviewKeys"
  override fun createViewInstance(context: ThemedReactContext): ReactViewGroup = PreviewKeys(context)
  override fun getExportedCustomDirectEventTypeConstants(): Map<String, Any> =
    mapOf(PAGE_EVENT to mapOf("registrationName" to "onImagePage"))
}

class ImagePreviewKeysPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = emptyList()
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
    listOf(ImagePreviewKeysManager())
}
