package com.codexswitch.device

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.provider.Settings
import com.facebook.react.bridge.WritableMap

/** Hints only. A VPN, a secondary Wi-Fi network or vendor Settings can obscure either signal. */
internal fun WritableMap.addWirelessHints(context: Context, notice: PairingNotice) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
    val enabled = runCatching {
        Settings.Global.getString(context.contentResolver, "adb_wifi_enabled")
    }.getOrNull()
    if (enabled == "0" || enabled == "1") putBoolean("wirelessEnabled", enabled == "1")
    else putNull("wirelessEnabled")
    val wifi = runCatching {
        val manager = context.getSystemService(ConnectivityManager::class.java)
        val active = manager.activeNetwork ?: return@runCatching false
        val network = manager.getNetworkCapabilities(active) ?: return@runCatching null
        if (network.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return@runCatching null
        network.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
    }.getOrNull()
    if (wifi == null) putNull("wifiActive") else putBoolean("wifiActive", wifi)
    putBoolean("notificationsEnabled", notice.available())
    putString("pairingStage", notice.stage)
}
