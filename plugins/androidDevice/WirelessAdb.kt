package com.codexswitch.device

import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import io.github.muntashirakon.adb.AbsAdbConnectionManager
import io.github.muntashirakon.adb.android.AdbMdns
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import javax.security.auth.x500.X500Principal

private const val KEY_ALIAS = "remoteai.wireless-adb.tls.v1"
private const val LOOPBACK = "127.0.0.1"
private const val DISCOVERY_SECONDS = 4L

/** Keep the ADB identity in the app's keystore, separate from account tokens and backups. */
private fun identity(): KeyStore.PrivateKeyEntry {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    if (!store.containsAlias(KEY_ALIAS)) {
        val spec = KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_SIGN)
            .setKeySize(2048)
            .setCertificateSubject(X500Principal("CN=Remote AI"))
            // Conscrypt prepares the TLS 1.3 digest and padding before requesting a keystore signature.
            .setDigests(KeyProperties.DIGEST_NONE, KeyProperties.DIGEST_SHA256,
                KeyProperties.DIGEST_SHA384, KeyProperties.DIGEST_SHA512)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setSignaturePaddings(KeyProperties.SIGNATURE_PADDING_RSA_PSS, KeyProperties.SIGNATURE_PADDING_RSA_PKCS1)
            .build()
        KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, "AndroidKeyStore").apply {
            initialize(spec)
            generateKeyPair()
        }
    }
    return store.getEntry(KEY_ALIAS, null) as KeyStore.PrivateKeyEntry
}

internal class WirelessAdb : AbsAdbConnectionManager() {
    private val key = identity()

    init {
        setApi(Build.VERSION.SDK_INT)
        setTimeout(6, TimeUnit.SECONDS)
        setThrowOnUnauthorised(true)
    }

    override fun getPrivateKey() = key.privateKey
    override fun getCertificate() = key.certificate
    override fun getDeviceName() = "RemoteAI@Android"

    fun pairLocal(port: Int, code: String) {
        require(port in 1..65535 && code.matches(Regex("[0-9]{6}")))
        check(pair(LOOPBACK, port, code))
    }

    fun connectLocal(port: Int) {
        require(port in 1..65535)
        check(connect(LOOPBACK, port) && isConnected)
    }
}

/** The library accepts advertisements for local interfaces only. Never dial an advertised LAN address. */
internal fun localAdbPort(context: Context, pairing: Boolean): Int {
    val service = if (pairing) AdbMdns.SERVICE_TYPE_TLS_PAIRING else AdbMdns.SERVICE_TYPE_TLS_CONNECT
    val received = CountDownLatch(1)
    var port = 0
    var discovery: AdbMdns? = null
    try {
        discovery = AdbMdns(context, service) { _, discovered ->
            if (discovered in 1..65535) {
                port = discovered
                received.countDown()
            }
        }
        discovery.start()
        received.await(DISCOVERY_SECONDS, TimeUnit.SECONDS)
        return port
    } catch (_: RuntimeException) {
        // Discovery can be unavailable even after pairing succeeded. Offer the corresponding manual port.
        return 0
    } finally {
        runCatching { discovery?.stop() }
    }
}
