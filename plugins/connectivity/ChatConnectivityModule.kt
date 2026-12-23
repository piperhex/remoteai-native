package com.codexswitch.connectivity

import android.util.Base64
import com.facebook.react.bridge.*
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.RejectedExecutionException
import java.util.UUID
import org.json.JSONObject

/** Rust owns bounded sessions and networking. Poll calls stay off the React Native/UI threads. */
class ChatConnectivityModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    private val workers = Executors.newFixedThreadPool(4)
    private val codecs = java.util.concurrent.ThreadPoolExecutor(2, 2, 0, TimeUnit.SECONDS,
        java.util.concurrent.ArrayBlockingQueue<Runnable>(128))
    private val bulkWrites = java.util.concurrent.ThreadPoolExecutor(2, 2, 0, TimeUnit.SECONDS,
        java.util.concurrent.ArrayBlockingQueue<Runnable>(8))
    private val owner = UUID.randomUUID().toString()
    private val bulk = NativeBulkReceiver(owner)
    override fun getName() = "ChatConnectivity"
    override fun getConstants(): Map<String, Any> = mapOf("bulkBinaryAvailable" to true,
        "bulkDuplexAvailable" to true, "packetCompression" to true, "parallelP2p" to true)

    @ReactMethod
    fun sendBulk(id: String, generation: Double, data: String, promise: Promise) {
        if (data.length > 350_000 || !generation.isFinite() || generation <= 0 || generation % 1 != 0.0) {
            promise.reject("CONNECTION_UNAVAILABLE", "连接请求无效，请重试。"); return
        }
        try {
            bulkWrites.execute {
                try {
                    check(NativeConnectivity.sendBulk(owner, id, generation.toLong(), Base64.decode(data, Base64.NO_WRAP)))
                    promise.resolve(null)
                } catch (_: Exception) { promise.reject("CONNECTION_UNAVAILABLE", "连接已中断，请重试。") }
            }
        } catch (_: RejectedExecutionException) { promise.reject("CONNECTION_BUSY", "连接繁忙，请稍后重试。") }
    }

    @ReactMethod
    fun call(request: String, promise: Promise) {
        submit(workers, request, promise)
    }

    @ReactMethod
    fun packetCodec(request: String, promise: Promise) {
        submit(codecs, request, promise)
    }

    private fun submit(executor: java.util.concurrent.ExecutorService, request: String, promise: Promise) {
        try {
            executor.execute {
                try {
                    val input = JSONObject(request)
                    val reply = NativeConnectivity.call(input.put("owner", owner).toString())
                    val id = JSONObject(reply).optString("data")
                    if (input.optString("operation") == "open" && input.optBoolean("bulk") && id.isNotEmpty()) {
                        bulk.start(id)
                    }
                    promise.resolve(reply)
                }
                catch (_: Exception) { promise.reject("CONNECTION_UNAVAILABLE", "暂时无法直连，请稍后重试。") }
            }
        } catch (_: RejectedExecutionException) { promise.reject("CONNECTION_CLOSED", "连接已关闭。") }
    }

    private fun owned(request: String) = JSONObject(request).put("owner", owner).toString()

    override fun invalidate() {
        workers.shutdown()
        codecs.shutdown()
        bulkWrites.shutdown()
        Thread {
            // All queued opens must finish before their owner's handles are released.
            while (!workers.awaitTermination(1, TimeUnit.SECONDS)) { /* waits off the UI thread */ }
            NativeConnectivity.call(owned("{\"operation\":\"reset\"}"))
            bulk.shutdown()
        }.start()
        super.invalidate()
    }
}
