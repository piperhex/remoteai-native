package com.codexswitch.mindmap

import android.content.ContentResolver
import android.net.Uri
import android.provider.OpenableColumns
import android.view.DragEvent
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
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import kotlin.concurrent.thread

private const val EVENT = "topMapFileDrop"
private fun result(state: String) = Arguments.createMap().apply { putString("state", state) }

// Providers may omit or misreport the length. Enforce the bound on the stream itself.
private fun copyLimited(input: InputStream, output: OutputStream, limit: Int): Int? {
  val buffer = ByteArray(64 * 1024)
  var size = 0
  while (true) {
    val count = input.read(buffer)
    if (count < 0) return size
    if (count > limit - size) return null
    output.write(buffer, 0, count)
    size += count
  }
}

private class DropEvent(surface: Int, tag: Int, private val value: WritableMap) : Event<DropEvent>(surface, tag) {
  override fun canCoalesce() = false
  override fun getEventName() = EVENT
  override fun getEventData() = value
}

/** Android WebView does not expose external documents as File objects. Hold the grant only during the copy. */
private class MapDropView(private val react: ThemedReactContext) : ReactViewGroup(react) {
  var rmindLimit = 0
  var xmindLimit = 0
  private var accepting = false
  private var inside = false
  private var copying = false

  private fun emit(value: WritableMap): Boolean {
    if (!isAttachedToWindow || !isShown) return false
    val dispatcher = UIManagerHelper.getEventDispatcherForReactTag(react, id) ?: return false
    dispatcher.dispatchEvent(DropEvent(UIManagerHelper.getSurfaceId(react), id, value))
    return true
  }

  override fun dispatchDragEvent(event: DragEvent): Boolean {
    if (event.action == DragEvent.ACTION_DRAG_STARTED) {
      accepting = !copying && isShown && event.localState == null && rmindLimit > 0 && xmindLimit > 0
    }
    if (!accepting) return super.dispatchDragEvent(event)
    val over = event.action == DragEvent.ACTION_DRAG_LOCATION || event.action == DragEvent.ACTION_DRAG_ENTERED
    if (inside != over) {
      inside = over
      emit(result(if (inside) "over" else "leave"))
    }
    if (event.action == DragEvent.ACTION_DROP && isShown) receive(event)
    if (event.action == DragEvent.ACTION_DRAG_ENDED) accepting = false
    return true
  }

  private fun receive(event: DragEvent) {
    val clip = event.clipData
    val uri = clip?.takeIf { it.itemCount == 1 }?.getItemAt(0)?.uri
    if (uri == null || uri.scheme != ContentResolver.SCHEME_CONTENT) {
      emit(result("mapFileType"))
      return
    }
    val grant = try {
      react.currentActivity?.requestDragAndDropPermissions(event)
    } catch (_: SecurityException) { null }
    if (grant == null) {
      emit(result("fileError"))
      return
    }
    copying = true
    val limits = mapOf("rmind" to rmindLimit, "xmind" to xmindLimit)
    val tag = id
    thread(name = "Map file import") {
      var temp: File? = null
      val value = try {
        copyDocument(uri, limits) { File.createTempFile("map-drop-", ".tmp", react.cacheDir).also { temp = it } }
      } catch (_: Exception) {
        result("fileError")
      } finally {
        grant.release()
      }
      if (!value.hasKey("uri")) {
        temp?.delete()
        temp = null
      }
      // A drop belongs to the exact library or editor where the user released the file.
      react.runOnUiQueueThread {
        copying = false
        if (tag != id || !emit(value)) temp?.let { file -> thread { file.delete() } }
      }
    }
  }

  private fun copyDocument(uri: Uri, limits: Map<String, Int>, create: () -> File): WritableMap {
    val authority = requireNotNull(uri.authority).substringAfterLast('@')
    val provider = react.packageManager.resolveContentProvider(authority, 0)
    require(provider?.applicationInfo?.uid != react.applicationInfo.uid)
    require(!authority.startsWith(react.packageName + "."))
    val resolver = react.contentResolver
    val label = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
      if (it.moveToFirst()) it.getString(0) else null
    } ?: return result("mapFileType")
    val name = label.substringAfterLast('/').substringAfterLast('\\')
    val limit = limits[name.substringAfterLast('.', "").lowercase()] ?: return result("mapFileType")
    val file = create()
    val size = requireNotNull(resolver.openInputStream(uri)).use { input ->
      file.outputStream().use { output -> copyLimited(input, output, limit) }
    } ?: return result("mapFileTooLarge")
    return result("file").apply {
      putString("name", name)
      putString("uri", Uri.fromFile(file).toString())
      putInt("size", size)
    }
  }
}

class MapFileDropManager : ReactViewManager() {
  override fun getName() = "MapFileDrop"
  override fun createViewInstance(context: ThemedReactContext): ReactViewGroup = MapDropView(context)
  @ReactProp(name = "rmindLimit")
  fun setRmindLimit(view: ReactViewGroup, value: Int) { (view as MapDropView).rmindLimit = value }
  @ReactProp(name = "xmindLimit")
  fun setXmindLimit(view: ReactViewGroup, value: Int) { (view as MapDropView).xmindLimit = value }
  override fun getExportedCustomDirectEventTypeConstants(): Map<String, Any> =
    mapOf(EVENT to mapOf("registrationName" to "onMapFileDrop"))
}

class MapFileDropPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = emptyList()
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
    listOf(MapFileDropManager())
}
