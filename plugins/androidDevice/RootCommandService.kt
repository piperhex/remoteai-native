package com.codexswitch.device

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.util.UUID

internal const val ROOT_CHANNEL = "remoteai-root-commands"
private const val ROOT_NOTICE = 6844

internal data class RootLabels(val title: String, val message: String, val stop: String)

/** Only an in-memory request made from the unlocked app can start this service. */
internal class RootCommandService : Service() {
    private var owner: RootBackground? = null
    private val stopAction = "com.codexswitch.device.STOP_ROOT." + UUID.randomUUID()
    private val changes = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            owner?.deviceChanged(intent.action == Intent.ACTION_SCREEN_OFF)
        }
    }
    // System UI can send this protected broadcast under its own UID. Recheck the keyguard and
    // the current local grant instead of treating the broadcast itself as proof of unlock.
    private val userPresent = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == Intent.ACTION_USER_PRESENT) owner?.deviceChanged()
        }
    }

    override fun onCreate() {
        super.onCreate()
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_SCREEN_ON)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                addAction(NotificationManager.ACTION_APP_BLOCK_STATE_CHANGED)
                addAction(NotificationManager.ACTION_NOTIFICATION_CHANNEL_BLOCK_STATE_CHANGED)
            }
        }
        ContextCompat.registerReceiver(this, changes, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
        ContextCompat.registerReceiver(
            this, userPresent, IntentFilter(Intent.ACTION_USER_PRESENT), ContextCompat.RECEIVER_EXPORTED
        )
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val request = pending
        if (intent?.action == stopAction) {
            owner?.turnOff()
        } else if (request != null && intent?.action == request.id) {
            pending = null
            owner = request.session
            request.session.attach(this)
        }
        if (owner == null && pending == null) stopSelf(startId)
        return START_NOT_STICKY
    }

    fun display(labels: RootLabels) {
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
        } else 0
        ServiceCompat.startForeground(this, ROOT_NOTICE, notification(labels), type)
    }

    private fun notification(labels: RootLabels): Notification {
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val launch = packageManager.getLaunchIntentForPackage(packageName)
        val stop = PendingIntent.getService(this, 0, Intent(this, javaClass).setAction(stopAction), flags)
        return NotificationCompat.Builder(this, ROOT_CHANNEL)
            .setSmallIcon(com.codexswitch.mobile.R.drawable.notification_icon)
            .setContentTitle(labels.title)
            .setContentText(labels.message)
            .setStyle(NotificationCompat.BigTextStyle().bigText(labels.message))
            .setContentIntent(launch?.let { PendingIntent.getActivity(this, ROOT_NOTICE, it, flags) })
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setOngoing(true).setShowWhen(false).setOnlyAlertOnce(true)
            .setDeleteIntent(stop)
            .addAction(0, labels.stop, stop)
            .build()
    }

    fun finish() {
        owner = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        unregisterReceiver(userPresent)
        unregisterReceiver(changes)
        owner?.interrupted(this)
        owner = null
        super.onDestroy()
    }

    private data class Request(val session: RootBackground, val id: String = UUID.randomUUID().toString())

    companion object {
        // Accessed only on Android's main thread. Intents never hold a grant, credentials or commands.
        private var pending: Request? = null

        fun launch(context: Context, session: RootBackground) {
            val request = Request(session)
            val intent = Intent(context, RootCommandService::class.java).setAction(request.id)
            checkNotNull(ContextCompat.startForegroundService(context, intent))
            pending = request
        }

        fun cancel(session: RootBackground) {
            if (pending?.session === session) pending = null
        }
    }
}

internal fun NotificationManager.allowRootNotice(labels: RootLabels): Boolean {
    createNotificationChannel(NotificationChannel(ROOT_CHANNEL, labels.title, NotificationManager.IMPORTANCE_LOW)
        .apply { setShowBadge(false) })
    return rootNotificationsEnabled()
}

internal fun NotificationManager.rootNotificationsEnabled(): Boolean {
    val channel = getNotificationChannel(ROOT_CHANNEL) ?: return false
    return areNotificationsEnabled() && channel.importance != NotificationManager.IMPORTANCE_NONE
}
