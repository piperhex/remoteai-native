package com.codexswitch.downloads

import android.content.Intent
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONObject

class DownloadModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private val engine = DownloadEngine(DownloadStorage(context), { event, data ->
    if (context.hasActiveReactInstance()) {
      context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit(event, data)
    }
  })
  override fun getName() = "FileDownloads"
  override fun getConstants(): Map<String, Any> = mapOf("parallelRecords" to true, "bulkBinaryAvailable" to
    runCatching { javax.crypto.Cipher.getInstance(com.codexswitch.crypto.PacketCipher.TRANSFORMATION) }.isSuccess)

  private fun run(promise: Promise, action: () -> Any?) {
    engine.submit(action, { promise.resolve(it) }, {
      promise.reject("DOWNLOAD_FAILED", "暂时无法完成操作，请检查连接和存储空间后重试。")
    })
  }

  @ReactMethod fun list(promise: Promise) = run(promise) { engine.snapshot() }
  @ReactMethod fun setRetrySettings(limit: Int, seconds: Int, promise: Promise) =
    run(promise) { engine.setRetrySettings(limit, seconds); null }
  @ReactMethod fun enqueue(source: String, promise: Promise) = run(promise) { engine.enqueue(JSONObject(source)) }
  @ReactMethod fun addExport(token: String, source: String, size: Int, promise: Promise) =
    run(promise) { engine.addExport(token, JSONObject(source), size) }
  @ReactMethod fun previewText(id: String, promise: Promise) = run(promise) { engine.previewText(id) }
  @ReactMethod fun previewUri(id: String, promise: Promise) = run(promise) { engine.previewUri(id) }
  @ReactMethod fun discardPreview(id: String, promise: Promise) = run(promise) { engine.discardPreview(id); null }
  @ReactMethod fun exportImage(id: String, promise: Promise) {
    engine.submit({ engine.exportImage(id) { error ->
      if (error == null) promise.resolve(null)
      else promise.reject("DOWNLOAD_FAILED", "保存失败，请检查存储空间和权限后重试。")
    } }, {}, { promise.reject("DOWNLOAD_FAILED", "请重新加载原图后保存。") })
  }
  @ReactMethod fun pause(id: String, promise: Promise) = run(promise) { engine.pause(id); null }
  @ReactMethod fun resume(id: String, promise: Promise) = run(promise) { engine.resume(id); null }
  @ReactMethod fun delete(id: String, promise: Promise) = run(promise) { engine.delete(id); null }
  @ReactMethod fun share(id: String, promise: Promise) = shareFile(promise) { engine.shareIntent(id) }
  @ReactMethod fun shareBrowserFile(path: String, mimeType: String, promise: Promise) =
    shareFile(promise) { DownloadSharing(context).browserFile(path, mimeType) }

  private fun shareFile(promise: Promise, source: () -> Intent) {
    val failure = { _: Exception ->
      promise.reject("SHARE_FAILED", "无法分享，请确认文件仍在手机上后重试。")
    }
    engine.submit({ Intent.createChooser(source(), null) }, { intent ->
      UiThreadUtil.runOnUiThread {
        try {
          val activity = checkNotNull(context.currentActivity)
          check(!activity.isFinishing && !activity.isDestroyed)
          activity.startActivity(intent as Intent)
          promise.resolve(null)
        } catch (error: Exception) { failure(error) }
      }
    }, failure)
  }
  @ReactMethod fun connection(owner: String, deviceId: String, window: Int, promise: Promise) =
    run(promise) { engine.connection(owner, deviceId, window); null }
  @ReactMethod fun accept(requestId: String, result: String?, failed: Boolean, promise: Promise) =
    run(promise) { engine.accept(requestId, result, failed) }
  @ReactMethod fun preparationProgress(requestId: String, progress: String, promise: Promise) =
    run(promise) { engine.preparationProgress(requestId, JSONObject(progress)); null }
  @ReactMethod fun manifestPage(id: String, page: String, promise: Promise) =
    run(promise) { engine.manifestPage(id, page); null }
  @ReactMethod fun invalidateBulk(owner: String, deviceId: String, promise: Promise) =
    run(promise) { engine.invalidateBulk(owner, deviceId); null }
  @ReactMethod fun failBulk(id: String, epoch: String, code: String, promise: Promise) =
    run(promise) { engine.failBulk(id, epoch, code); null }

  override fun invalidate() { engine.shutdown(); super.invalidate() }
}
