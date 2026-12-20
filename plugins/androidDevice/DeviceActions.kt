package com.codexswitch.device

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.BatteryManager
import android.os.Build
import android.os.StatFs
import android.provider.Settings
import org.json.JSONObject

internal fun deviceInfo(context: Context): String {
    val battery = context.getSystemService(BatteryManager::class.java)
        .getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
    val storage = StatFs(context.filesDir.absolutePath)
    return JSONObject()
        .put("manufacturer", Build.MANUFACTURER)
        .put("model", Build.MODEL)
        .put("androidVersion", Build.VERSION.RELEASE)
        .put("apiLevel", Build.VERSION.SDK_INT)
        .put("batteryPercent", if (battery in 0..100) battery else JSONObject.NULL)
        .put("network", networkType(context))
        .put("availableStorageBytes", storage.availableBytes)
        .toString()
}

private fun networkType(context: Context): String {
    val manager = context.getSystemService(ConnectivityManager::class.java)
    val network = manager.getNetworkCapabilities(manager.activeNetwork) ?: return "offline"
    return when {
        network.hasTransport(NetworkCapabilities.TRANSPORT_VPN) -> "vpn"
        network.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
        network.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
        network.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
        else -> "other"
    }
}

internal fun openSettings(activity: Activity, destination: String) {
    val action = when (destination) {
        "developer" -> Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS
        "wifi" -> Settings.ACTION_WIFI_SETTINGS
        "settings" -> Settings.ACTION_SETTINGS
        else -> throw IllegalArgumentException()
    }
    activity.startActivity(Intent(action))
}
