package com.codexswitch.device

import android.app.KeyguardManager
import android.app.NotificationManager
import android.content.Context
import android.os.PowerManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.common.LifecycleState
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.facebook.react.modules.core.DeviceEventManagerModule

internal fun Context.screenUnlocked(): Boolean {
    val keyguard = getSystemService(KeyguardManager::class.java)
    return getSystemService(PowerManager::class.java).isInteractive &&
        !keyguard.isDeviceLocked && !keyguard.isKeyguardLocked
}

/** Owned by one React instance. Only the UI thread changes the service and its notification. */
internal class CommandBackground(
    private val context: ReactApplicationContext,
    private val access: DeviceSession,
    private val shell: DeviceShell,
) {
    private val notifications = context.getSystemService(NotificationManager::class.java)
    @Volatile private var labels: CommandLabels? = null
    private var service: RootCommandService? = null
    private var task: Int? = null
    @Volatile var state: String? = null
        private set

    private fun currentLabels(): CommandLabels? {
        val mode = access.backgroundMode() ?: return null
        val channel = if (mode == "adb") ADB_CHANNEL else ROOT_CHANNEL
        return labels?.takeIf { it.channel == channel }
    }

    private fun visible(): Boolean {
        val copy = currentLabels() ?: return false
        return notifications.commandNotificationsEnabled(copy.channel)
    }

    fun permitted(): Boolean = state == "active" && context.screenUnlocked() && visible()

    fun allowsDeviceInfo(): Boolean = (state == "active" || state == "locked") && visible()

    fun configure(next: CommandLabels) {
        if (access.backgroundMode() == null) return
        val changed = labels != next
        labels = next
        resume(changed)
    }

    fun resume(updateLabels: Boolean = false) {
        val copy = currentLabels() ?: return
        if (context.lifecycleState != LifecycleState.RESUMED) return
        try {
            if (!notifications.allowCommandNotice(copy)) return stop("notifications")
            val running = service
            if (running != null) {
                if (updateLabels) running.display(copy)
                deviceChanged()
            } else if (state != "starting" && context.screenUnlocked()) {
                publish("starting")
                RootCommandService.launch(context, this)
            }
        } catch (_: Exception) {
            stop("unavailable")
        }
    }

    fun attach(started: RootCommandService) {
        val copy = currentLabels()
        if (copy == null || !context.hasActiveReactInstance()) {
            started.finish()
            return
        }
        service = started
        try {
            if (!notifications.commandNotificationsEnabled(copy.channel)) return stop("notifications")
            started.display(copy)
            // Run reconnect timers in the existing React instance without a second socket or a wake lock.
            task = HeadlessJsTaskContext.getInstance(context).startTask(
                HeadlessJsTaskConfig("RemoteAIBackgroundCommands", Arguments.createMap(), 0, true)
            )
            deviceChanged()
        } catch (_: Exception) {
            stop("unavailable")
        }
    }

    fun deviceChanged(screenOff: Boolean = false) {
        if (service == null) return
        if (currentLabels() == null) return stop()
        if (!visible()) return stop("notifications")
        if (screenOff || !context.screenUnlocked()) {
            suspendCommands()
            publish("locked")
        } else {
            publish("active")
        }
    }

    private fun suspendCommands() {
        if (access.backgroundMode() == null) return
        access.pause()
        shell.cancel()
    }

    fun interrupted(instance: RootCommandService) {
        if (service !== instance) return
        service = null
        turnOff()
    }

    fun turnOff() {
        if (access.backgroundMode() != null) {
            access.revoke()
            shell.cancel()
        }
        stop()
    }

    fun stop(reason: String? = null) {
        if (reason == null) labels = null
        if (service != null) suspendCommands()
        RootCommandService.cancel(this)
        service?.finish()
        service = null
        task?.let { HeadlessJsTaskContext.getInstance(context).finishTask(it) }
        task = null
        publish(reason)
    }

    private fun publish(next: String?) {
        if (state == next) return
        state = next
        if (!context.hasActiveReactInstance()) return
        context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("remoteAiCommandBackgroundChanged", null)
    }
}
