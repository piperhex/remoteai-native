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
import android.os.SystemClock
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.ReadableMap
import io.github.muntashirakon.adb.android.AdbMdns
import java.util.UUID

internal const val PAIRING_NOTICE = 6842
internal const val PAIRING_CHANNEL = "remoteai-wireless-pairing"
private const val INPUT = "pairingCode"
private const val EXPIRY_MS = 120_000L
private const val RESULT_MS = 20_000L
internal typealias PairFromNotice = (Int, String, (String) -> Unit) -> Unit

/** A search exists only while this sheet's package-scoped notification is active. */
internal class PairingNotice(private val context: Context) {
    private val manager = context.getSystemService(NotificationManager::class.java)
    private val handler = Handler(Looper.getMainLooper())
    private val expire = Runnable { current?.expire() }
    private val clearResult = Runnable { dismiss() }
    private var current: Search? = null
    private var service: PairingService? = null
    private var expiresAt = 0L

    @Volatile var stage: String? = null
        private set

    fun available(): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R &&
        manager.areNotificationsEnabled() &&
        manager.getNotificationChannel(PAIRING_CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE

    fun show(labels: ReadableMap, pair: PairFromNotice, ready: (Boolean) -> Unit) {
        dismiss()
        if (!available()) return ready(false)
        val title = requireNotNull(labels.getString("title"))
        manager.createNotificationChannel(
            NotificationChannel(PAIRING_CHANNEL, title, NotificationManager.IMPORTANCE_DEFAULT)
        )
        val first = Search(labels, pair)
        current = first
        PairingService.launch(context) { started ->
            if (current !== first) {
                started.finish()
                return@launch ready(false)
            }
            service = started
            expiresAt = SystemClock.elapsedRealtime() + EXPIRY_MS
            try {
                first.start()
            } catch (_: RuntimeException) {
                dismiss()
            }
            // Leave the app only after Android has accepted the foreground notification.
            ready(service != null)
        }
    }

    fun dismiss() {
        handler.removeCallbacks(expire)
        handler.removeCallbacks(clearResult)
        current?.close()
        service?.finish()
        service = null
        if (current != null) manager.cancel(PAIRING_NOTICE)
        current = null
        stage = null
    }

    private inner class Search(
        private val labels: ReadableMap,
        private val pair: PairFromNotice
    ) : BroadcastReceiver() {
        private val action = context.packageName + ".pair." + UUID.randomUUID()
        private val stopAction = "$action.stop"
        private var discovery: AdbMdns? = null
        private var port = 0
        private var failedPort: Int? = null
        private var registered = false
        private var replyIntent: PendingIntent? = null
        private var stopIntent: PendingIntent? = null

        fun start(previousPort: Int? = null) {
            handler.postDelayed(expire, expiresAt - SystemClock.elapsedRealtime())
            failedPort = previousPort
            val filter = IntentFilter(action).apply { addAction(stopAction) }
            ContextCompat.registerReceiver(context, this, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
            registered = true
            stage = "searching"
            post(if (failedPort != null) "retry" else "searching")
            if (!registered) return
            try {
                discovery = AdbMdns(context, AdbMdns.SERVICE_TYPE_TLS_PAIRING) { _, found ->
                    handler.post { onPort(found) }
                }.also { it.start() }
            } catch (_: RuntimeException) {
                close()
                progress("missing")
            }
        }

        private fun onPort(found: Int) {
            if (current !== this || !registered) return
            if (SystemClock.elapsedRealtime() >= expiresAt) return expire()
            val next = found.takeIf { it in 1..65535 } ?: 0
            // Android can keep advertising the rejected port until the pairing dialog is reopened.
            if (port == next || failedPort == next) return
            port = next
            replyIntent?.cancel()
            replyIntent = null
            stage = if (port == 0) "searching" else "ready"
            failedPort = null
            post(if (port == 0) "searching" else "ready")
        }

        override fun onReceive(context: Context, intent: Intent) {
            if (current !== this || !registered) return
            if (intent.action == stopAction) return dismiss()
            if (intent.action != action || port == 0) return
            if (SystemClock.elapsedRealtime() >= expiresAt) return expire()
            if (context.getSystemService(KeyguardManager::class.java).isDeviceLocked) return dismiss()
            val code = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(INPUT)?.toString()?.trim().orEmpty()
            if (!code.matches(Regex("[0-9]{6}"))) return post("invalid")
            close()
            handler.removeCallbacks(expire)
            stage = "pairing"
            post("pending")
            pair(port, code) { key -> handler.post { progress(key) } }
        }

        private fun progress(key: String) {
            if (current !== this) return
            if (key == "retry" && available()) {
                if (SystemClock.elapsedRealtime() >= expiresAt) return progress("expired")
                val next = Search(labels, pair)
                current = next
                return next.start(port)
            }
            if (key == "connecting") {
                stage = key
                return post(key)
            }
            stage = null
            handler.removeCallbacks(expire)
            val active = service ?: return
            service = null
            // Reuse the inline reply notification after Android finishes removing its foreground flags.
            active.finish {
                if (current !== this) return@finish
                post(key)
                handler.postDelayed(clearResult, RESULT_MS)
            }
        }

        fun expire() {
            if (!registered) return dismiss()
            close()
            progress("expired")
        }

        private fun pending(action: String, flags: Int) = PendingIntent.getBroadcast(
            context, PAIRING_NOTICE, Intent(action).setPackage(context.packageName),
            PendingIntent.FLAG_ONE_SHOT or flags
        )

        private fun reply(): Notification.Action {
            val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
            val intent = pending(action, flags)
            replyIntent = intent
            return Notification.Action.Builder(null, labels.getString("reply"), intent)
                .addRemoteInput(RemoteInput.Builder(INPUT).setLabel(labels.getString("code")).build())
                .setAllowGeneratedReplies(false)
                .apply { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setAuthenticationRequired(true) }
                .build()
        }

        private fun addControls(builder: Notification.Builder) {
            if (port != 0) builder.addAction(reply())
            val stop = pending(stopAction, PendingIntent.FLAG_IMMUTABLE)
            stopIntent = stop
            builder.setDeleteIntent(stop)
                .addAction(Notification.Action.Builder(null, labels.getString("stop"), stop).build())
        }

        private fun post(key: String) {
            val body = labels.getString(key)
            val builder = Notification.Builder(context, PAIRING_CHANNEL)
                .setSmallIcon(com.codexswitch.mobile.R.drawable.notification_icon)
                .setContentTitle(labels.getString("title"))
                .setContentText(body)
                .setStyle(Notification.BigTextStyle().bigText(body))
                .setVisibility(Notification.VISIBILITY_SECRET)
                .setOnlyAlertOnce(true)
                .setAllowSystemGeneratedContextualActions(false)
                .setTimeoutAfter(if (stage == null) RESULT_MS else EXPIRY_MS + RESULT_MS)
                .setAutoCancel(stage == null)
            if (registered) addControls(builder)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
            }
            context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
                val intent = PendingIntent.getActivity(context, PAIRING_NOTICE, it, PendingIntent.FLAG_IMMUTABLE)
                builder.setContentIntent(intent)
            }
            try {
                val active = service
                if (active != null && !active.promoted) {
                    active.promote(builder.build()) {
                        service = null
                        dismiss()
                    }
                } else manager.notify(PAIRING_NOTICE, builder.build())
            } catch (_: SecurityException) {
                dismiss()
            }
        }

        fun close() {
            if (registered) context.unregisterReceiver(this)
            registered = false
            replyIntent?.cancel()
            stopIntent?.cancel()
            runCatching { discovery?.stop() }
            discovery = null
        }
    }
}
