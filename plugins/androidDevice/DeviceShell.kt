package com.codexswitch.device

import com.facebook.react.bridge.Promise
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/** The caller rechecks the current grant and device state before any command reaches the shell. */
internal class DeviceShell {
    private val worker = Executors.newSingleThreadExecutor()
    private val timer = Executors.newSingleThreadScheduledExecutor()
    private val active = AtomicReference<Task?>()

    private class Task(val id: String, val reply: Promise) {
        val result = ShellResult()
        @Volatile var process: Process? = null
        @Volatile var thread: Thread? = null

        fun stop() {
            thread?.interrupt()
            process?.destroyForcibly()
        }
    }

    fun run(id: String, command: ShellCommand, reply: Promise, access: () -> DeviceAccess) {
        val task = Task(id, reply)
        if (!active.compareAndSet(null, task)) {
            reply.reject("BUSY", "client.remoteCommand.busy")
            return
        }
        worker.execute {
            task.thread = Thread.currentThread()
            val alarm = timer.schedule({ cancel(id, true) }, command.timeout.toLong(), TimeUnit.SECONDS)
            try {
                if (active.get() !== task) return@execute
                val session = access()
                val checkActive = { check(active.get() === task && access() === session) }
                when (session) {
                    is DeviceAccess.Debug -> runAdb(session, command, task.result, checkActive)
                    DeviceAccess.Root -> RootShell().execute(command, task.result, checkActive) { process ->
                        task.process = process
                        if (active.get() !== task) process.destroyForcibly()
                    }
                    DeviceAccess.Basic -> throw IllegalStateException()
                }
                if (active.compareAndSet(task, null)) reply.resolve(task.result.response())
            } catch (_: AdbIdentityChanged) {
                if (active.compareAndSet(task, null)) reply.reject("ADB_ROOT", "client.wifiDebug.adbRoot")
            } catch (_: RootDenied) {
                if (active.compareAndSet(task, null)) reply.reject("ROOT", "client.wifiDebug.rootDenied")
            } catch (_: Exception) {
                if (active.compareAndSet(task, null)) reply.reject("INTERRUPTED", "client.wifiDebug.interrupted")
            } finally {
                alarm.cancel(false)
                task.thread = null
                task.process = null
                Thread.interrupted()
            }
        }
    }

    fun cancel(id: String? = null, timedOut: Boolean = false) {
        val task = active.get() ?: return
        if ((id != null && task.id != id) || !active.compareAndSet(task, null)) return
        task.stop()
        if (timedOut) task.reply.resolve(task.result.response(true))
        else task.reply.reject("CANCELLED", "client.wifiDebug.interrupted")
    }

    fun close() {
        cancel()
        worker.shutdownNow()
        timer.shutdownNow()
    }
}
