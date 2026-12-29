package com.codexswitch.device

import android.content.Context
import android.os.Build
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import io.github.muntashirakon.adb.AdbAuthenticationFailedException
import io.github.muntashirakon.adb.AdbPairingRequiredException
import java.util.UUID
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

internal sealed class DeviceAccess(val mode: String) {
    object Basic : DeviceAccess("basic")
    object Root : DeviceAccess("root")
    class Debug(val adb: WirelessAdb, val port: Int, val identity: AdbIdentity) : DeviceAccess(identity.mode)
}

internal class AccessError(val code: String) : Exception()

/** No permission survives a logout. Pairing remembers only the keystore identity, never a port or code. */
internal class DeviceSession(private val context: Context) {
    private class RootPrompt(val port: Int, val id: String = UUID.randomUUID().toString())

    private val access = AtomicReference<DeviceAccess>(DeviceAccess.Basic)
    private val history = context.getSharedPreferences("remoteai.adb", Context.MODE_PRIVATE)
    private val closeWorker = Executors.newSingleThreadExecutor()
    // A wrong manual port may accept TLS without ever replying. Never queue PINs or grow the worker pool.
    private val protocol = ThreadPoolExecutor(0, 1, 10, TimeUnit.SECONDS, SynchronousQueue()) { task, pool ->
        // A completed probe can wake its caller just before the worker is ready for the next handshake.
        if (pool.isShutdown || !pool.queue.offer(task, 100, TimeUnit.MILLISECONDS)) throw AccessError("BUSY")
    }
    private var generation = 0L
    private var retained: DeviceAccess? = null

    @Volatile var pairingActive = false
    @Volatile var pairingError: String? = null
    @Volatile private var rootPrompt: RootPrompt? = null
    val adbRootRequest: String? get() = rootPrompt?.id

    fun current(): DeviceAccess {
        val session = access.get()
        if (session is DeviceAccess.Debug && !session.adb.isConnected) {
            if (access.compareAndSet(session, DeviceAccess.Basic)) closeLater(session.adb)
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
            putString("adbRootRequest", adbRootRequest)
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
        if (rootOnly && access.get().mode != DeviceAccess.Root.mode) return
        rootPrompt = null
        retained = null
        generation++
        val previous = access.getAndSet(DeviceAccess.Basic)
        if (previous is DeviceAccess.Debug) closeLater(previous.adb)
    }

    private fun closeLater(adb: WirelessAdb) = closeWorker.execute {
        try {
            adb.disconnect()
        } catch (_: java.io.IOException) {
            // The peer may have closed the socket when wireless debugging was disabled.
        }
    }

    @Synchronized private fun install(ticket: Long, session: DeviceAccess) {
        check(generation == ticket && access.compareAndSet(DeviceAccess.Basic, session))
        rootPrompt = null
    }

    @Synchronized fun dismissAdbRoot() { rootPrompt = null }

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
        dismissAdbRoot()
        val resolved = if (port == 0) localAdbPort(context, false) else port
        if (resolved !in 1..65535) throw AccessError("CONNECT")
        try {
            openAdb(ticket, resolved)
            history.edit().putBoolean("paired", true).apply()
        } catch (error: AccessError) {
            if (port == 0 && error.code == "PAIR_REQUIRED") {
                history.edit().remove("paired").apply()
            }
            throw error
        }
    }

    /** Consume exactly one local prompt. Never rediscover another port or use su on approval. */
    fun confirmAdbRoot(ticket: Long, request: String, unlocked: () -> Boolean) {
        val prompt = synchronized(this) {
            check(ticket == generation && current() === DeviceAccess.Basic)
            val pending = checkNotNull(rootPrompt)
            check(pending.id == request)
            rootPrompt = null
            pending
        }
        openAdb(ticket, prompt.port, unlocked)
    }

    private fun openAdb(ticket: Long, port: Int, confirmed: (() -> Boolean)? = null) {
        val adb = WirelessAdb()
        var installed = false
        try {
            val identity = withTimeout("CONNECT") {
                check(ticket == ticket())
                adb.connectLocal(port)
                checkAdbAccess(adb)
            }
            synchronized(this) {
                check(ticket == generation && current() === DeviceAccess.Basic)
                if (confirmed == null && identity == AdbIdentity.ROOT) {
                    // Drop the probe connection. Only a one-use prompt survives while the user decides.
                    rootPrompt = RootPrompt(port)
                    return
                }
                if (confirmed != null) check(confirmed() && identity == AdbIdentity.ROOT)
                install(ticket, DeviceAccess.Debug(adb, port, identity))
                installed = true
            }
        } finally {
            if (!installed) closeLater(adb)
        }
    }

    private fun <T> withTimeout(error: String, work: () -> T): T {
        val task = protocol.submit<T>(work)
        try {
            return task.get(12, TimeUnit.SECONDS)
        } catch (e: ExecutionException) {
            throw AccessError(when (e.cause) {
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
