package com.codexswitch.device

import android.app.Notification
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.ServiceCompat

/** Keep local discovery responsive while the user reads the code in Android Settings. */
internal class PairingService : Service() {
    private var onStopped: (() -> Unit)? = null
    val promoted: Boolean get() = onStopped != null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val begin = pending
        pending = null
        if (begin == null) stopSelf(startId) else begin(this)
        return START_NOT_STICKY
    }

    fun promote(notification: Notification, onInterrupted: () -> Unit) {
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE
        } else 0
        ServiceCompat.startForeground(this, PAIRING_NOTICE, notification, type)
        onStopped = onInterrupted
    }

    fun finish(afterStop: (() -> Unit)? = null) {
        onStopped = afterStop
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onTimeout(startId: Int) = stopSelf()

    override fun onDestroy() {
        super.onDestroy()
        onStopped?.invoke()
        onStopped = null
    }

    companion object {
        // Both the request and the service run on the main thread in this process. No PIN crosses an Intent.
        private var pending: ((PairingService) -> Unit)? = null

        fun launch(context: Context, begin: (PairingService) -> Unit) {
            check(pending == null)
            checkNotNull(context.startForegroundService(Intent(context, PairingService::class.java)))
            pending = begin
        }
    }
}
