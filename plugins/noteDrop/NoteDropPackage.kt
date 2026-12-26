package com.codexswitch.notes

import android.content.ContentResolver
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import android.view.DragEvent
import android.view.KeyEvent
import android.webkit.WebView
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.ViewManager
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.uimanager.events.Event
import com.facebook.react.views.view.ReactViewGroup
import com.facebook.react.views.view.ReactViewManager
import java.io.ByteArrayOutputStream
import kotlin.concurrent.thread

private const val DROP_EVENT = "topNoteDrop"
private fun message(state: String) = Arguments.createMap().apply { putString("state", state) }

private class NoteDropEvent(surface: Int, tag: Int, private val data: WritableMap) :
  Event<NoteDropEvent>(surface, tag) {
  override fun getEventName() = DROP_EVENT
  override fun canCoalesce() = false
  override fun getEventData() = data
}

private class NoteDropView(private val react: ThemedReactContext) : ReactViewGroup(react) {
  var limit = 0
    set(value) {
      if (field != value) generation++
      if (value == 0) over = false
      field = value
    }
  private var generation = 0
  private var reading = false
  private var accepting = false
  private var over = false

  // Some IMEs turn hardware Undo into an ordinary text replacement. Route history keys to
  // the focused notes WebView first, so the toolbar and keyboard restore the same selection.
  override fun dispatchKeyEventPreIme(event: KeyEvent): Boolean {
    if (isHistoryShortcut(event) && isShown && findFocus() is WebView && super.dispatchKeyEvent(event)) {
      return true
    }
    return super.dispatchKeyEventPreIme(event)
  }

  private fun isHistoryShortcut(event: KeyEvent): Boolean {
    if (!event.isCtrlPressed || event.isAltPressed || event.isMetaPressed) return false
    val key = when (event.getUnicodeChar(0)) {
      'z'.code -> KeyEvent.KEYCODE_Z
      'y'.code -> KeyEvent.KEYCODE_Y
      else -> event.keyCode
    }
    if (key == KeyEvent.KEYCODE_Z && event.hasModifiers(KeyEvent.META_CTRL_ON or KeyEvent.META_SHIFT_ON)) return true
    return (key == KeyEvent.KEYCODE_Z || key == KeyEvent.KEYCODE_Y) && event.hasModifiers(KeyEvent.META_CTRL_ON)
  }

  private fun send(data: WritableMap) {
    if (!isAttachedToWindow || limit == 0) return
    UIManagerHelper.getEventDispatcherForReactTag(react, id)?.dispatchEvent(
      NoteDropEvent(UIManagerHelper.getSurfaceId(react), id, data))
  }

  private fun hover(value: Boolean) {
    if (over == value) return
    over = value
    send(message(if (over) "over" else "leave"))
  }

  // A file dropped above a text input or WebView opens a new note instead of modifying that child.
  override fun dispatchDragEvent(event: DragEvent): Boolean {
    if (event.action == DragEvent.ACTION_DRAG_STARTED) {
      accepting = isShown && limit > 0 && !reading && event.localState == null
    }
    if (!accepting) return super.dispatchDragEvent(event)
    when (event.action) {
      // A cross-window drag can start delivering locations without an enter event.
      DragEvent.ACTION_DRAG_ENTERED, DragEvent.ACTION_DRAG_LOCATION -> hover(true)
      DragEvent.ACTION_DRAG_EXITED -> hover(false)
      DragEvent.ACTION_DROP -> if (limit > 0 && isShown) drop(event)
      DragEvent.ACTION_DRAG_ENDED -> {
        accepting = false
        hover(false)
      }
    }
    return true
  }

  private fun drop(event: DragEvent) {
    val clip = event.clipData ?: return
    val uris = (0 until clip.itemCount).map { clip.getItemAt(it).uri }
    if (uris.isEmpty() || uris.any { it?.scheme != ContentResolver.SCHEME_CONTENT }) {
      send(message("fileType"))
      return
    }
    val grant = react.currentActivity?.requestDragAndDropPermissions(event)
    if (grant == null) {
      send(message("importFailed"))
      return
    }
    val version = generation
    val maxBytes = limit
    reading = true
    thread(name = "Notes file drop") {
      val result = try {
        readFiles(react.contentResolver, uris.filterNotNull(), maxBytes)
      } catch (_: Exception) {
        message("importFailed")
      } finally {
        grant.release()
      }
      post {
        reading = false
        if (generation == version) send(result)
      }
    }
  }
}

private fun readFiles(resolver: ContentResolver, uris: List<Uri>, limit: Int): WritableMap {
  val files = Arguments.createArray()
  var remaining = limit
  val buffer = ByteArray(64 * 1024)
  for (uri in uris) {
    val name = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
      if (it.moveToFirst()) it.getString(0) else null
    } ?: return message("importFailed")
    if (!name.endsWith(".md", true) && !name.endsWith(".markdown", true)) return message("fileType")
    val bytes = ByteArrayOutputStream()
    val input = resolver.openInputStream(uri) ?: return message("importFailed")
    input.use {
      while (true) {
        val count = it.read(buffer)
        if (count < 0) break
        remaining -= count
        if (remaining < 0) return message("importLimit")
        bytes.write(buffer, 0, count)
      }
    }
    files.pushMap(Arguments.createMap().apply {
      putString("name", name)
      putInt("size", bytes.size())
      putString("data", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP))
    })
  }
  return message("drop").apply { putArray("files", files) }
}

class NoteDropManager : ReactViewManager() {
  override fun getName() = "NoteDrop"
  override fun createViewInstance(context: ThemedReactContext): ReactViewGroup = NoteDropView(context)
  @ReactProp(name = "maxDropBytes")
  fun setLimit(view: ReactViewGroup, value: Int) { (view as NoteDropView).limit = value }
  override fun getExportedCustomDirectEventTypeConstants(): Map<String, Any> =
    mapOf(DROP_EVENT to mapOf("registrationName" to "onNoteDrop"))
}

class NoteDropPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = emptyList()
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
    listOf(NoteDropManager())
}
