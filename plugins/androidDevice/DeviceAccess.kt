package com.codexswitch.device

import android.content.Context
import android.os.Build
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import io.github.muntashirakon.adb.AdbAuthenticationFailedException
import io.github.muntashirakon.adb.AdbPairingRequiredException
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

internal sealed class DeviceAccess(val mode: String) {
    object Basic : DeviceAccess("basic")
    object Root : DeviceAccess("root")
    class Debug(val adb: WirelessAdb, val port: Int) : DeviceAccess("adb")
}

internal class AccessError(val code: String) : Exception()

/** No permission survives a logout. Pairing remembers only the keystore identity, never a port or code. */
internal class DeviceSession(private val context: Context) {
    private val access = AtomicReference<DeviceAccess>(DeviceAccess.Basic)
    private val history = context.getSharedPreferences("remoteai.adb", Context.MODE_PRIVATE)
    private val closeWorker = Executors.newSingleThreadExecutor()
    // A wrong manual port may accept TLS without ever replying. Never queue PINs or grow the worker pool.
    private val protocol = ThreadPoolExecutor(0, 1, 10, TimeUnit.SECONDS, SynchronousQueue())
    private var generation = 0L
    private var retained: DeviceAccess? = null

    @Volatile var pairingActive = false
    @Volatile var pairingError: String? = null

    fun current(): DeviceAccess {
        val session = access.get()
        if (session is DeviceAccess.Debug && !session.adb.isConnected) {
            if (access.compareAndSet(session, DeviceAccess.Basic)) closeWorker.execute { close(session) }
        }
        return access.get()
    }

    fun status(): WritableMap {
        val session = current()
        return Arguments.createMap().apply {
            putString("mode", session.mode)
            putInt("port", (session as? DeviceAccess.Debug)?.port ?: 0)
            putBoolean("paired", history.getBoolean("paired", false))
            putBoolean("pairing", pairingActive)
            putString("pairingError", pairingError)
        }
    }

    @Synchronized fun ticket(): Long = generation

    @Synchronized fun setBackgroundMode(mode: String?): Boolean {
        val previous = retained
        val session = current()
        retained = session.takeIf { it !== DeviceAccess.Basic && it.mode == mode }
        if (previous == null || previous === retained) return false
        generation++
        return true
    }

    // A new wireless connection cannot inherit a grant from a previous connection on the same port.
    @Synchronized fun backgroundMode(): String? = retained?.takeIf { it === current() }?.mode

    @Synchronized fun pause() {
        // Keep the mode, but invalidate any execution ticket issued before the pause.
        if (backgroundMode() != null) generation++ else revoke(rootOnly = true)
    }

    @Synchronized fun revoke(rootOnly: Boolean = false) {
        if (rootOnly && access.get() !== DeviceAccess.Root) return
        retained = null
        generation++
        val previous = access.getAndSet(DeviceAccess.Basic)
        if (previous is DeviceAccess.Debug) closeWorker.execute { close(previous) }
    }

    private fun close(session: DeviceAccess.Debug) {
        try {
            session.adb.disconnect()
        } catch (_: java.io.IOException) {
            // The peer may have closed the socket when wireless debugging was disabled.
        }
    }

    @Synchronized private fun install(ticket: Long, session: DeviceAccess) {
        check(generation == ticket && access.compareAndSet(DeviceAccess.Basic, session))
    }

    fun root(ticket: Long) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || current() !== DeviceAccess.Basic) throw AccessError("ROOT")
        if (!RootShell().authorize()) throw AccessError("ROOT")
        install(ticket, DeviceAccess.Root)
    }

    fun pair(ticket: Long, port: Int, code: String, onPaired: () -> Unit = {}) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) throw AccessError("UNSUPPORTED")
        check(current() === DeviceAccess.Basic && ticket == ticket())
        if (!code.matches(Regex("[0-9]{6}"))) throw AccessError("PAIR")
        val resolved = if (port == 0) localAdbPort(context, true) else port
        if (resolved !in 1..65535) throw AccessError("NO_PAIRING")
        withTimeout("PAIR") {
            check(ticket == ticket())
            WirelessAdb().pairLocal(resolved, code)
        }
        check(ticket == ticket())
        history.edit().putBoolean("paired", true).apply()
        onPaired()
        connect(ticket, 0)
    }

    fun connect(ticket: Long, port: Int) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) throw AccessError("UNSUPPORTED")
        check(current() === DeviceAccess.Basic && ticket == ticket())
        val resolved = if (port == 0) localAdbPort(context, false) else port
        if (resolved !in 1..65535) throw AccessError("CONNECT")
        val session = DeviceAccess.Debug(WirelessAdb(), resolved)
        try {
            withTimeout("CONNECT") {
                check(ticket == ticket())
                session.adb.connectLocal(resolved)
                checkAdbAccess(session.adb)
            }
            install(ticket, session)
            history.edit().putBoolean("paired", true).apply()
        } catch (error: Exception) {
            closeWorker.execute { close(session) }
            if (port == 0 && error is AccessError && error.code == "PAIR_REQUIRED") {
                history.edit().remove("paired").apply()
            }
            throw (error as? AccessError ?: AccessError("CONNECT"))
        }
    }

    private fun withTimeout(error: String, work: () -> Unit) {
        val task = protocol.submit(work)
        try {
            task.get(12, TimeUnit.SECONDS)
        } catch (e: ExecutionException) {
            throw AccessError(when (e.cause) {
                is PrivilegedAdb -> "ADB_ROOT"
                is AdbPairingRequiredException, is AdbAuthenticationFailedException -> "PAIR_REQUIRED"
                else -> error
            })
        } catch (_: Exception) {
            task.cancel(true)
            throw AccessError(error)
        }
    }

    fun shutdown() {
        revoke()
        protocol.shutdownNow()
        closeWorker.shutdown()
    }
}
