package com.codexswitch.device

import android.app.Activity
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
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
        "wireless" -> Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS
        "notifications", "rootNotifications", "adbNotifications" -> Settings.ACTION_APP_NOTIFICATION_SETTINGS
        "wifi" -> Settings.ACTION_WIFI_SETTINGS
        "settings" -> Settings.ACTION_SETTINGS
        else -> throw IllegalArgumentException()
    }
    val intent = Intent(action)
    if (destination == "wireless") {
        // AOSP Settings can scroll to this preference. Other ROMs open Developer options normally.
        val key = ":settings:fragment_args_key"
        val preference = "toggle_adb_wireless"
        intent.putExtra(key, preference)
        intent.putExtra(":settings:show_fragment_args", Bundle().apply { putString(key, preference) })
    }
    if (action == Settings.ACTION_APP_NOTIFICATION_SETTINGS && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        intent.putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
        val manager = activity.getSystemService(NotificationManager::class.java)
        val channel = when (destination) {
            "rootNotifications" -> ROOT_CHANNEL
            "adbNotifications" -> ADB_CHANNEL
            else -> PAIRING_CHANNEL
        }
        if (manager.areNotificationsEnabled() &&
            manager.getNotificationChannel(channel)?.importance == NotificationManager.IMPORTANCE_NONE) {
            intent.action = Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS
            intent.putExtra(Settings.EXTRA_CHANNEL_ID, channel)
        }
    }
    activity.startActivity(intent)
}
