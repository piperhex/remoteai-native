package com.codexswitch.device

import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.ReadableMap
import java.util.UUID

private const val NOTICE = 6842
private const val CHANNEL = "remoteai-wireless-pairing"
private const val INPUT = "pairingCode"
private const val EXPIRY_MS = 120_000L

/** A short-lived, package-scoped reply keeps Android's one-time pairing dialog in front. */
internal class PairingNotice(private val context: Context) {
    private val manager = context.getSystemService(NotificationManager::class.java)
    private val handler = Handler(Looper.getMainLooper())
    private val expire = Runnable { dismiss() }
    private var receiver: BroadcastReceiver? = null
    private var replyIntent: PendingIntent? = null
    private var attempt: String? = null

    fun show(labels: ReadableMap, pair: (String, (String) -> Unit) -> Unit): Boolean {
        dismiss()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || !manager.areNotificationsEnabled()) return false
        val title = requireNotNull(labels.getString("title"))
        manager.createNotificationChannel(NotificationChannel(CHANNEL, title, NotificationManager.IMPORTANCE_DEFAULT))
        if (manager.getNotificationChannel(CHANNEL)?.importance == NotificationManager.IMPORTANCE_NONE) return false
        val action = context.packageName + ".pair." + UUID.randomUUID()
        attempt = action
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                if (attempt != action || intent.action != action) return
                if (context.getSystemService(KeyguardManager::class.java).isDeviceLocked) return
                val code = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(INPUT)?.toString()?.trim().orEmpty()
                unregister()
                post(title, requireNotNull(labels.getString("pending")))
                pair(code) { key ->
                    handler.post {
                        if (attempt == action) post(title, requireNotNull(labels.getString(key)))
                    }
                }
            }
        }
        ContextCompat.registerReceiver(context, receiver, IntentFilter(action), ContextCompat.RECEIVER_NOT_EXPORTED)
        this.receiver = receiver
        handler.postDelayed(expire, EXPIRY_MS)
        post(title, requireNotNull(labels.getString("hint")), reply(action, labels))
        return true
    }

    private fun reply(action: String, labels: ReadableMap): Notification.Action {
        val intent = Intent(action).setPackage(context.packageName)
        val flags = PendingIntent.FLAG_ONE_SHOT or
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
        val pending = PendingIntent.getBroadcast(context, NOTICE, intent, flags)
        replyIntent = pending
        return Notification.Action.Builder(null, labels.getString("reply"), pending)
            .addRemoteInput(RemoteInput.Builder(INPUT).setLabel(labels.getString("code")).build())
            .setAllowGeneratedReplies(false)
            .apply { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setAuthenticationRequired(true) }
            .build()
    }

    private fun post(title: String, message: String, reply: Notification.Action? = null) {
        val notification = Notification.Builder(context, CHANNEL)
            .setSmallIcon(com.codexswitch.mobile.R.drawable.notification_icon)
            .setContentTitle(title)
            .setContentText(message)
            .setStyle(Notification.BigTextStyle().bigText(message))
            .setVisibility(Notification.VISIBILITY_SECRET)
            .setOnlyAlertOnce(true)
            .setAllowSystemGeneratedContextualActions(false)
            .setTimeoutAfter(if (reply != null) EXPIRY_MS else 20_000L)
            .apply { if (reply != null) addAction(reply) }
            .build()
        manager.notify(NOTICE, notification)
    }

    private fun unregister() {
        receiver?.let { context.unregisterReceiver(it) }
        receiver = null
        replyIntent?.cancel()
        replyIntent = null
    }

    fun dismiss() {
        handler.removeCallbacks(expire)
        unregister()
        if (attempt != null) manager.cancel(NOTICE)
        attempt = null
    }
}
