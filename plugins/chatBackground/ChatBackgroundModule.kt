package com.codexswitch.chat

import android.content.Intent
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.common.LifecycleState

class ChatBackgroundModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "ChatBackground"

  /** Interface-language copy for the foreground-service channel and notification. */
  @ReactMethod
  fun setLabels(values: ReadableMap) {
    val labels = ChatConnectionLabels.from(values.toHashMap())
    context.runOnUiQueueThread { ChatConnectionService.setLabels(context, labels) }
  }

  @ReactMethod
  fun start(promise: Promise) {
    if (ChatConnectionService.running) { promise.resolve(true); return }
    if (context.lifecycleState != LifecycleState.RESUMED) { promise.resolve(false); return }
    try {
      ContextCompat.startForegroundService(context, Intent(context, ChatConnectionService::class.java))
      promise.resolve(true)
    } catch (error: Exception) {
      promise.reject("CHAT_BACKGROUND_UNAVAILABLE", "暂时无法保持后台聊天，请重新打开应用。", error)
    }
  }

  @ReactMethod
  fun setPortMappingEnabled(enabled: Boolean, promise: Promise) {
    if (enabled && context.lifecycleState != LifecycleState.RESUMED) { promise.resolve(false); return }
    context.runOnUiQueueThread {
      try {
        ChatConnectionService.setPortMappingEnabled(enabled)
        if (enabled && !ChatConnectionService.running) {
          ContextCompat.startForegroundService(context, Intent(context, ChatConnectionService::class.java))
        }
        promise.resolve(true)
      } catch (error: Exception) {
        promise.reject("PORT_MAPPING_BACKGROUND_UNAVAILABLE", "请返回应用后重新启动映射。", error)
      }
    }
  }

  @ReactMethod
  fun setMailEnabled(title: String, promise: Promise) {
    context.runOnUiQueueThread {
      if (title.isNotEmpty() && !ChatConnectionService.running && context.lifecycleState != LifecycleState.RESUMED) {
        promise.resolve(false)
        return@runOnUiQueueThread
      }
      try {
        ChatConnectionService.setMailTitle(title)
        if (title.isNotEmpty() && !ChatConnectionService.running) {
          ContextCompat.startForegroundService(context, Intent(context, ChatConnectionService::class.java))
        }
        promise.resolve(true)
      } catch (error: Exception) {
        ChatConnectionService.setMailTitle("")
        promise.reject("MAIL_BACKGROUND_UNAVAILABLE", error)
      }
    }
  }

  @ReactMethod
  fun stop(promise: Promise) {
    context.stopService(Intent(context, ChatConnectionService::class.java))
    promise.resolve(null)
  }

  override fun invalidate() {
    context.stopService(Intent(context, ChatConnectionService::class.java))
    super.invalidate()
  }
}
