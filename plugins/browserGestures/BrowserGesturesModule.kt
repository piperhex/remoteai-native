package com.codexswitch.browser

import android.app.Activity
import android.view.KeyEvent
import android.view.Window
import android.os.Build
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import androidx.annotation.RequiresApi
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.modules.core.DeviceEventManagerModule

/** Browser history owns Back only while a browser screen is visible. Never navigate on cancellation. */
class BrowserGesturesModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context), LifecycleEventListener {
  private var closeShortcutEnabled = false
  private var shortcutWindow: Window? = null
  private var shortcutCallback: Window.Callback? = null
  private var originalCallback: Window.Callback? = null

  @ReactMethod
  fun setCloseShortcutEnabled(value: Boolean) {
    UiThreadUtil.runOnUiThread { closeShortcutEnabled = value; updateShortcut() }
  }

  private fun updateShortcut() {
    val previous = shortcutWindow
    if (previous != null && previous.callback === shortcutCallback) previous.callback = originalCallback
    shortcutWindow = null
    shortcutCallback = null
    originalCallback = null
    if (!closeShortcutEnabled) return
    val window = currentActivity?.window ?: return
    val original = window.callback ?: return
    val callback = object : Window.Callback by original {
      override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode != KeyEvent.KEYCODE_W || !event.hasModifiers(KeyEvent.META_CTRL_ON)
          || !closeShortcutEnabled || !context.hasActiveReactInstance()) return original.dispatchKeyEvent(event)
        if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
          context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("browserCloseTab", null)
        }
        return true
      }
    }
    shortcutWindow = window
    originalCallback = original
    shortcutCallback = callback
    window.callback = callback
  }

  private var enabled = false
  private var registration: AutoCloseable? = null

  init { context.addLifecycleEventListener(this) }
  override fun getName() = "BrowserGestures"

  @ReactMethod
  fun setEnabled(value: Boolean) {
    UiThreadUtil.runOnUiThread {
      enabled = value
      update()
    }
  }

  @ReactMethod fun addListener(event: String) = Unit
  @ReactMethod fun removeListeners(count: Int) = Unit

  @ReactMethod
  fun hideKeyboard() {
    UiThreadUtil.runOnUiThread {
      val window = currentActivity?.window ?: return@runOnUiThread
      WindowCompat.getInsetsController(window, window.decorView).hide(WindowInsetsCompat.Type.ime())
    }
  }

  private fun emit(direction: String) {
    if (enabled && context.hasActiveReactInstance()) {
      context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("browserEdgeNavigation", direction)
    }
  }

  private fun update() {
    detach()
    if (!enabled || Build.VERSION.SDK_INT < 33) return
    val activity = currentActivity ?: return
    registration = Api33.register(activity, ::emit)
  }

  // Isolate platform classes so Android 7–12 can load the module without resolving newer API types.
  @RequiresApi(33)
  private object Api33 {
    fun register(activity: Activity, emit: (String) -> Unit): AutoCloseable {
      val target = activity.onBackInvokedDispatcher
      val handler = OnBackInvokedCallback { emit("back") }
      // Let the IME receive system Back first, including when a WebView owns the input connection.
      target.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, handler)
      return AutoCloseable { target.unregisterOnBackInvokedCallback(handler) }
    }
  }

  private fun detach() {
    registration?.close()
    registration = null
  }

  override fun onHostResume() { update(); updateShortcut() }
  override fun onHostPause() { detach() }
  override fun onHostDestroy() { detach() }
  override fun invalidate() {
    context.removeLifecycleEventListener(this)
    UiThreadUtil.runOnUiThread { enabled = false; closeShortcutEnabled = false; updateShortcut(); detach() }
    super.invalidate()
  }
}
