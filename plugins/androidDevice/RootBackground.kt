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
internal class RootBackground(
    private val context: ReactApplicationContext,
    private val access: DeviceSession,
    private val shell: DeviceShell,
) {
    private val notifications = context.getSystemService(NotificationManager::class.java)
    private var labels: RootLabels? = null
    private var service: RootCommandService? = null
    private var task: Int? = null
    @Volatile var state: String? = null
        private set

    fun permitted(): Boolean = state == "active" && access.keepsRoot() &&
        context.screenUnlocked() && notifications.rootNotificationsEnabled()

    fun configure(next: RootLabels) {
        if (!access.keepsRoot()) return
        val changed = labels != next
        labels = next
        resume(changed)
    }

    fun resume(updateLabels: Boolean = false) {
        val copy = labels ?: return
        if (!access.keepsRoot() || context.lifecycleState != LifecycleState.RESUMED) return
        try {
            if (!notifications.allowRootNotice(copy)) return stop("notifications")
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
        val copy = labels
        if (!access.keepsRoot() || copy == null || !context.hasActiveReactInstance()) {
            started.finish()
            return
        }
        service = started
        try {
            if (!notifications.rootNotificationsEnabled()) return stop("notifications")
            started.display(copy)
            // Run reconnect timers in the existing React instance without a second socket or a wake lock.
            task = HeadlessJsTaskContext.getInstance(context).startTask(
                HeadlessJsTaskConfig("RemoteAIRootCommands", Arguments.createMap(), 0, true)
            )
            deviceChanged()
        } catch (_: Exception) {
            stop("unavailable")
        }
    }

    fun deviceChanged(screenOff: Boolean = false) {
        if (service == null) return
        if (!access.keepsRoot()) return stop()
        if (!notifications.rootNotificationsEnabled()) return stop("notifications")
        if (screenOff || !context.screenUnlocked()) {
            suspendCommands()
            publish("locked")
        } else {
            publish("active")
        }
    }

    private fun suspendCommands() {
        if (!access.keepsRoot()) return
        access.pause()
        shell.cancel()
    }

    fun interrupted(instance: RootCommandService) {
        if (service !== instance) return
        service = null
        turnOff()
    }

    fun turnOff() {
        if (access.keepsRoot()) {
            access.revoke(rootOnly = true)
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
            .emit("remoteAiRootChanged", null)
    }
}
