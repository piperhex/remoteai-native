package com.codexswitch.badge

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.codexswitch.mobile.R
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import me.leolin.shortcutbadger.ShortcutBadger

/** One silent notification owns the aggregate badge, independently of alerts and background services. */
class AppBadgeModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private val manager = context.getSystemService(NotificationManager::class.java)
  override fun getName() = "AppBadge"

  @ReactMethod
  fun setCount(count: Int, label: String, promise: Promise) {
    if (count < 0) { promise.reject("INVALID_BADGE_COUNT", "Invalid unread count."); return }
    try {
      if (count == 0) {
        // Never cancelAll(): it would also remove download progress and the connection service notification.
        manager.cancel(NOTIFICATION_ID)
        ShortcutBadger.applyCount(context, 0)
        promise.resolve(true)
        return
      }
      if (!prepareChannel(label)) { promise.resolve(false); return }
      val notification = notification(count, label)
      // MIUI launchers use the notification's vendor count in addition to Android's number field.
      ShortcutBadger.applyNotification(context, notification, count)
      manager.notify(NOTIFICATION_ID, notification)
      ShortcutBadger.applyCount(context, count)
      promise.resolve(true)
    } catch (error: SecurityException) {
      // Notification permission may be revoked between the check and notify().
      promise.resolve(false)
    } catch (error: Exception) {
      promise.reject("BADGE_UNAVAILABLE", "Unable to update unread badge.", error)
    }
  }

  private fun prepareChannel(label: String): Boolean {
    if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true
    manager.createNotificationChannel(NotificationChannel(CHANNEL_ID, label, NotificationManager.IMPORTANCE_LOW).apply {
      setShowBadge(true)
      setSound(null, null)
      enableVibration(false)
    })
    val channel = manager.getNotificationChannel(CHANNEL_ID)
    return channel.importance != NotificationManager.IMPORTANCE_NONE && channel.canShowBadge()
  }

  private fun notification(count: Int, label: String): android.app.Notification {
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
    val pending = launch?.let {
      PendingIntent.getActivity(context, NOTIFICATION_ID, it,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
    return NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(R.drawable.notification_icon).setContentTitle("Remote AI").setContentText(label)
      .setNumber(count).setBadgeIconType(NotificationCompat.BADGE_ICON_SMALL)
      .setContentIntent(pending).setAutoCancel(false).setOnlyAlertOnce(true).setShowWhen(false).setSilent(true)
      .setCategory(NotificationCompat.CATEGORY_MESSAGE).setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .build()
  }

  companion object {
    private const val CHANNEL_ID = "unread-messages"
    private const val NOTIFICATION_ID = 7305
  }
}
