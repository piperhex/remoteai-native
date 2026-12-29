package com.codexswitch.device

import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.common.LifecycleState
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class AndroidDeviceModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context), LifecycleEventListener {
    private val access = DeviceSession(context)
    private val shell = DeviceShell()
    private val background = CommandBackground(context, access, shell)
    private val notice = PairingNotice(context)
    private val setup = Executors.newSingleThreadExecutor()
    private val checks = Executors.newSingleThreadExecutor()
    private val changing = AtomicBoolean(false)
    @Volatile private var foreground = context.lifecycleState == LifecycleState.RESUMED

    init {
        context.addLifecycleEventListener(this)
    }

    override fun getName() = "AndroidDevice"

    private fun unlocked() = foreground && context.screenUnlocked()

    @ReactMethod
    fun status(promise: Promise) {
        checks.execute {
            val status = access.status()
            status.putString("commandBackground", background.state)
            if (foreground) status.addWirelessHints(context, notice)
            promise.resolve(status)
        }
    }

    @ReactMethod
    fun pair(port: Int, code: String, promise: Promise) {
        change("PAIR", promise) { ticket -> access.pair(ticket, port, code) }
    }

    @ReactMethod
    fun connect(port: Int, promise: Promise) {
        change("CONNECT", promise) { ticket -> access.connect(ticket, port) }
    }

    @ReactMethod
    fun confirmAdbRoot(request: String, promise: Promise) {
        change("CONNECT", promise) { ticket -> access.confirmAdbRoot(ticket, request, ::unlocked) }
    }

    @ReactMethod
    fun enableRoot(promise: Promise) {
        change("ROOT", promise) { ticket ->
            try {
                access.root(ticket)
            } finally {
                if (!unlocked()) access.revoke(rootOnly = true)
            }
            check(access.current() === DeviceAccess.Root)
        }
    }

    @ReactMethod
    fun setCommandBackground(mode: String?) {
        val requested = mode?.takeIf { unlocked() }
        if (access.setBackgroundMode(requested)) shell.cancel()
        if (access.backgroundMode() == null) context.runOnUiQueueThread { background.stop() }
    }

    @ReactMethod
    fun configureCommandBackground(labels: ReadableMap) {
        val mode = access.backgroundMode() ?: return
        val copy = CommandLabels(
            if (mode == "adb") ADB_CHANNEL else ROOT_CHANNEL,
            requireNotNull(labels.getString("title")),
            requireNotNull(labels.getString("message")),
            requireNotNull(labels.getString("stop")),
        )
        context.runOnUiQueueThread { background.configure(copy) }
    }

    private fun change(code: String, promise: Promise, work: (Long) -> Unit) {
        if (!unlocked() || !changing.compareAndSet(false, true)) {
            promise.reject("BUSY", "client.remoteCommand.busy")
            return
        }
        val ticket = access.ticket()
        access.pairingError = null
        setup.execute {
            try {
                work(ticket)
                promise.resolve(access.status())
            } catch (error: Exception) {
                promise.reject((error as? AccessError)?.code ?: code, "client.wifiDebug.connectFailed")
            } catch (_: LinkageError) {
                promise.reject(code, "client.wifiDebug.connectFailed")
            } finally {
                changing.set(false)
            }
        }
    }

    @ReactMethod
    fun prepareNotification(labels: ReadableMap, promise: Promise) {
        context.runOnUiQueueThread {
            try {
                check(unlocked() && !changing.get() && access.current() === DeviceAccess.Basic)
                access.pairingError = null
                notice.show(labels, ::pairFromNotice) { promise.resolve(it) }
            } catch (_: Exception) {
                notice.dismiss()
                promise.resolve(false)
            }
        }
    }

    private fun pairFromNotice(port: Int, code: String, finish: (String) -> Unit) {
        if (!changing.compareAndSet(false, true)) return finish("failed")
        val ticket = access.ticket()
        access.pairingActive = true
        access.pairingError = null
        setup.execute {
            try {
                access.pair(ticket, port, code) { finish("connecting") }
            } catch (error: Exception) {
                access.pairingError = (error as? AccessError)?.code ?: "PAIR"
            } catch (_: LinkageError) {
                access.pairingError = "PAIR"
            } finally {
                access.pairingActive = false
                changing.set(false)
                if (ticket == access.ticket()) finish(pairingResult(access.pairingError))
            }
        }
    }

    private fun pairingResult(error: String?) = when (error) {
        null -> if (access.adbRootRequest != null) "root" else "connected"
        "NO_PAIRING", "PAIR", "PAIR_REQUIRED" -> "retry"
        "CONNECT" -> "paired"
        else -> "failed"
    }

    @ReactMethod
    fun dismissNotification() {
        if (!access.pairingActive) access.dismissAdbRoot()
        context.runOnUiQueueThread {
            notice.dismiss()
            if (!access.pairingActive) access.pairingError = null
        }
    }

    @ReactMethod
    fun disconnect(promise: Promise) {
        dismissNotification()
        shell.cancel()
        access.revoke()
        context.runOnUiQueueThread { background.stop() }
        access.pairingError = null
        status(promise)
    }

    @ReactMethod
    fun info(promise: Promise) {
        checks.execute {
            try {
                check(unlocked() || background.allowsDeviceInfo())
                promise.resolve(deviceInfo(context))
            } catch (_: Exception) {
                promise.reject("INFO", "client.wifiDebug.interrupted")
            }
        }
    }

    @ReactMethod
    fun settings(target: String, promise: Promise) {
        context.runOnUiQueueThread {
            try {
                check(unlocked())
                openSettings(checkNotNull(context.currentActivity), target)
                promise.resolve(true)
            } catch (_: Exception) {
                promise.reject("SETTINGS", "client.wifiDebug.settingsError")
            }
        }
    }

    @ReactMethod
    fun execute(id: String, request: ReadableMap, promise: Promise) {
        try {
            val mode = request.getString("mode")
            require(id.isNotBlank() && id.length <= 80 && (mode == "adb" || mode == "root"))
            val ticket = access.ticket()
            shell.run(id, request.shellCommand(), promise) {
                val current = access.current()
                check(unlocked() || background.permitted())
                check(current.mode == mode && ticket == access.ticket())
                current
            }
        } catch (_: Exception) {
            promise.reject("INVALID", "client.wifiDebug.invalidCommand")
        }
    }

    @ReactMethod
    fun cancel(id: String) = shell.cancel(id)

    override fun onHostResume() {
        foreground = true
        background.resume()
    }

    override fun onHostPause() {
        foreground = false
        if (background.permitted()) return
        shell.cancel()
        access.pause()
    }

    override fun onHostDestroy() {
        foreground = false
        shell.cancel()
        background.stop()
        notice.dismiss()
        access.revoke()
    }

    override fun invalidate() {
        context.removeLifecycleEventListener(this)
        context.runOnUiQueueThread { background.stop() }
        dismissNotification()
        shell.close()
        access.shutdown()
        setup.shutdownNow()
        checks.shutdownNow()
        super.invalidate()
    }
}
