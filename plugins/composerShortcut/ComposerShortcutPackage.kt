package com.codexswitch.composer

import android.view.KeyEvent
import android.view.View
import android.view.inputmethod.BaseInputConnection
import android.widget.EditText
import androidx.core.view.ContentInfoCompat
import androidx.core.view.ViewCompat
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.ViewManager
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.uimanager.events.Event
import com.facebook.react.views.view.ReactViewGroup
import com.facebook.react.views.view.ReactViewManager

private const val SEND_SHORTCUT_EVENT = "topSendShortcut"
private const val LONG_PASTE_EVENT = "topLongPaste"

private class ComposerShortcutView(private val reactContext: ThemedReactContext) : ReactViewGroup(reactContext) {
  private var handledDownTime: Long? = null
  var inlinePasteCharacters = 0
  var inlinePasteLines = 0

  override fun requestChildFocus(child: View, focused: View?) {
    super.requestChildFocus(child, focused)
    if (focused !is EditText) return
    ViewCompat.setOnReceiveContentListener(focused, arrayOf("text/*")) { _, payload ->
      if (receivePaste(payload)) null else payload
    }
  }

  private fun receivePaste(payload: ContentInfoCompat): Boolean {
    if (inlinePasteCharacters <= 0 || inlinePasteLines <= 0) return false
    if (payload.source != ContentInfoCompat.SOURCE_CLIPBOARD &&
      payload.source != ContentInfoCompat.SOURCE_INPUT_METHOD) return false
    val clip = payload.clip
    val text = (0 until clip.itemCount).map { clip.getItemAt(it).text ?: return false }.joinToString("\n")
    // The receive-content callback runs before EditText applies the draft's maxLength filter.
    if (text.length <= inlinePasteCharacters && text.count { it == '\n' } < inlinePasteLines) return false
    val dispatcher = UIManagerHelper.getEventDispatcherForReactTag(reactContext, id) ?: return false
    dispatcher.dispatchEvent(LongPasteEvent(UIManagerHelper.getSurfaceId(reactContext), id, text))
    return true
  }

  override fun dispatchKeyEventPreIme(event: KeyEvent): Boolean =
    handleShortcut(event) || super.dispatchKeyEventPreIme(event)

  override fun dispatchKeyEvent(event: KeyEvent): Boolean =
    handleShortcut(event) || super.dispatchKeyEvent(event)

  private fun handleShortcut(event: KeyEvent): Boolean {
    if (event.keyCode != KeyEvent.KEYCODE_ENTER && event.keyCode != KeyEvent.KEYCODE_NUMPAD_ENTER) return false
    if (handledDownTime == event.downTime) {
      if (event.action == KeyEvent.ACTION_UP) handledDownTime = null
      return true
    }
    if (event.action != KeyEvent.ACTION_DOWN || event.repeatCount != 0 || !event.hasModifiers(KeyEvent.META_CTRL_ON)) {
      return false
    }
    val input = findFocus() as? EditText ?: return false
    if (!input.onCheckIsTextEditor() || !input.isEnabled) return false
    if (BaseInputConnection.getComposingSpanStart(input.text) >= 0) return false
    handledDownTime = event.downTime
    UIManagerHelper.getEventDispatcherForReactTag(reactContext, id)?.dispatchEvent(
      SendShortcutEvent(UIManagerHelper.getSurfaceId(reactContext), id))
    return true
  }
}

private class SendShortcutEvent(surfaceId: Int, viewTag: Int) : Event<SendShortcutEvent>(surfaceId, viewTag) {
  override fun getEventName() = SEND_SHORTCUT_EVENT
  override fun canCoalesce() = false
  override fun getEventData() = Arguments.createMap()
}

private class LongPasteEvent(surfaceId: Int, viewTag: Int, private val text: String) :
  Event<LongPasteEvent>(surfaceId, viewTag) {
  override fun getEventName() = LONG_PASTE_EVENT
  override fun canCoalesce() = false
  override fun getEventData() = Arguments.createMap().apply { putString("text", text) }
}

class ComposerShortcutManager : ReactViewManager() {
  override fun getName() = "ComposerShortcut"
  override fun createViewInstance(context: ThemedReactContext): ReactViewGroup = ComposerShortcutView(context)
  @ReactProp(name = "inlinePasteCharacters")
  fun setInlinePasteCharacters(view: ReactViewGroup, value: Int) {
    (view as ComposerShortcutView).inlinePasteCharacters = value
  }
  @ReactProp(name = "inlinePasteLines")
  fun setInlinePasteLines(view: ReactViewGroup, value: Int) {
    (view as ComposerShortcutView).inlinePasteLines = value
  }
  override fun getExportedCustomDirectEventTypeConstants(): Map<String, Any> =
    mapOf(SEND_SHORTCUT_EVENT to mapOf("registrationName" to "onSendShortcut"),
      LONG_PASTE_EVENT to mapOf("registrationName" to "onLongPaste"))
}

class ComposerShortcutPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = emptyList()
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
    listOf(ComposerShortcutManager())
}
