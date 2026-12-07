package com.codexswitch.browserdata

import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import com.facebook.react.bridge.*

class BrowserMappingRoutes(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "BrowserMappingRoutes"
  override fun getConstants(): Map<String, Any> = mapOf("supported" to
    WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE_REVERSE_BYPASS))
  companion object { private var activeOwner: BrowserMappingRoutes? = null }
  private var mapped: ProxyConfig? = null
  private var endpoint: String? = null

  private fun apply(config: ProxyConfig?, promise: Promise) {
    if (config == null && activeOwner !== this) { promise.resolve(null); return }
    val proxy = ProxyController.getInstance()
    val executor = java.util.concurrent.Executor { it.run() }
    if (config == null) {
      activeOwner = null
      proxy.clearProxyOverride(executor) { promise.resolve(null) }
    } else {
      activeOwner = this
      proxy.setProxyOverride(config, executor) { promise.resolve(null) }
    }
  }

  @ReactMethod
  fun profileProxy(value: String?, promise: Promise) {
    UiThreadUtil.runOnUiThread {
      try {
        if (value != null && mapped != null) throw IllegalStateException("Active browser mappings")
        val config = value?.let {
          val endpoint = java.net.URI(it)
          require(endpoint.scheme in listOf("http", "socks5") && endpoint.host != null &&
            endpoint.port in 1..65535 && endpoint.userInfo == null && endpoint.path.isNullOrEmpty())
          ProxyConfig.Builder().addProxyRule(it.replaceFirst("socks5://", "socks://")).build()
        }
        apply(config ?: mapped, promise)
        endpoint = value
      } catch (error: Exception) { promise.reject("browser-profile", error) }
    }
  }

  @ReactMethod
  fun configure(port: Int, routes: ReadableArray, promise: Promise) {
    UiThreadUtil.runOnUiThread {
      try {
        if (routes.size() == 0 && mapped == null) { promise.resolve(null); return@runOnUiThread }
        if (endpoint != null) throw IllegalStateException("Active browser proxy")
        val config = if (routes.size() == 0) null else {
          require(port in 1..65535)
          val builder = ProxyConfig.Builder().addProxyRule("socks://127.0.0.1:$port").setReverseBypassEnabled(true)
          for (index in 0 until routes.size()) {
            val route = requireNotNull(routes.getMap(index))
            builder.addBypassRule("${route.getString("domain")}:${route.getInt("port")}")
          }
          builder.build()
        }
        apply(config, promise)
        mapped = config
      } catch (error: Exception) { promise.reject("browser-mappings", error) }
    }
  }

  override fun invalidate() {
    UiThreadUtil.runOnUiThread {
      if (activeOwner === this) {
        activeOwner = null
        ProxyController.getInstance().clearProxyOverride({ it.run() }) {}
      }
    }
    super.invalidate()
  }
}
