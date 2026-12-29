package com.codexswitch.desktop;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.IOException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/** Ephemeral offer received from the signed-in computer. No token is stored or logged. */
public final class TabletOffer {
    private static final int FLAGS = Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING;
    private final String token;
    private final String clientId;
    private final SSLSocketFactory tls;
    private final int usbPort;
    private final ArrayList<InetSocketAddress> lan = new ArrayList<>();
    final long expiresAt;
    final boolean cursorShape;

    public TabletOffer(String value) throws JSONException, GeneralSecurityException, IOException {
        if (value == null || value.length() > 4096) throw new IOException("invalid");
        JSONObject offer = new JSONObject(value);
        cursorShape = Boolean.TRUE.equals(offer.opt("cursorShape"));
        String policy = offer.getString("policy");
        expiresAt = offer.getLong("expiresAt");
        if (offer.getInt("version") != 1 || expiresAt < System.currentTimeMillis() - 5000
                || expiresAt > System.currentTimeMillis() + 150_000
                || !(policy.equals("usb") || policy.equals("lan") || policy.equals("auto"))) {
            throw new IOException("invalid");
        }
        token = offer.getString("token");
        decode(token);
        byte[] id = new byte[32];
        new SecureRandom().nextBytes(id);
        clientId = Base64.encodeToString(id, FLAGS);
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(null, new TrustManager[]{new PinnedCertificate(decode(offer.getString("certSha256")))}, null);
        tls = context.getSocketFactory();
        usbPort = offer.optInt("usbPort", 0);
        if (usbPort != 0 && (usbPort < 32768 || usbPort > 60999)) throw new IOException("invalid");
        JSONArray endpoints = offer.getJSONArray("lan");
        if (endpoints.length() > 8) throw new IOException("invalid");
        for (int i = 0; i < endpoints.length(); i++) lan.add(endpoint(endpoints.getString(i)));
        if ((!hasLan() && !hasUsb()) || (policy.equals("usb") && hasLan()) || (policy.equals("lan") && hasUsb())) {
            throw new IOException("invalid");
        }
    }

    private static byte[] decode(String text) throws IOException {
        if (!text.matches("[0-9a-zA-Z_-]{43}")) throw new IOException("invalid");
        byte[] bytes = Base64.decode(text, FLAGS);
        if (bytes.length != 32) throw new IOException("invalid");
        return bytes;
    }

    private static InetSocketAddress endpoint(String endpoint) throws IOException {
        if (!endpoint.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}:[0-9]{1,5}")) throw new IOException("invalid");
        String[] parts = endpoint.split(":");
        String[] octets = parts[0].split("\\.");
        byte[] ip = new byte[4];
        for (int i = 0; i < ip.length; i++) {
            int n = Integer.parseInt(octets[i]);
            if (n > 255) throw new IOException("invalid");
            ip[i] = (byte)n;
        }
        InetAddress address = InetAddress.getByAddress(ip);
        int port = Integer.parseInt(parts[1]);
        if (!address.isSiteLocalAddress() || port < 1024 || port > 65535) throw new IOException("invalid");
        return new InetSocketAddress(address, port);
    }

    boolean hasUsb() { return usbPort > 0; }
    boolean hasLan() { return !lan.isEmpty(); }

    JSONObject hello(int width, int height, int fps, boolean hevc, boolean avc) throws JSONException {
        JSONObject mode = new JSONObject().put("width", width).put("height", height).put("fps", fps);
        JSONObject hello = new JSONObject().put("version", 1).put("token", token).put("clientId", clientId)
                .put("mode", mode).put("hevc", hevc).put("avc", avc);
        // Older Windows hosts reject unknown hello fields, even when set to false.
        if (cursorShape) hello.put("cursorShape", true);
        return hello;
    }

    ServerSocket listen() throws IOException {
        ServerSocket server = new ServerSocket();
        try {
            server.setReuseAddress(true);
            server.bind(new InetSocketAddress(InetAddress.getByAddress(new byte[]{127,0,0,1}), usbPort), 1);
            server.setSoTimeout(400);
            return server;
        } catch (IOException error) {
            server.close();
            throw error;
        }
    }

    SSLSocket accept(ServerSocket listener) throws IOException {
        Socket socket = listener.accept();
        if (!socket.getInetAddress().isLoopbackAddress()) {
            socket.close();
            throw new IOException("noUsb");
        }
        return secure(socket);
    }

    // A VPN or cellular route must never be substituted for a missing local link.
    SSLSocket connect(Context context) throws IOException {
        ConnectivityManager manager = context.getSystemService(ConnectivityManager.class);
        if (manager == null) throw new IOException("noLan");
        for (Network network : manager.getAllNetworks()) {
            NetworkCapabilities caps = manager.getNetworkCapabilities(network);
            if (caps == null || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
                    || !(caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                    || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))) continue;
            LinkProperties local = manager.getLinkProperties(network);
            if (local == null) continue;
            for (InetSocketAddress endpoint : lan) {
                if (!onLink(local, endpoint.getAddress())) continue;
                Socket socket = network.getSocketFactory().createSocket();
                try {
                    socket.connect(endpoint, 800);
                    return secure(socket);
                } catch (IOException error) {
                    socket.close();
                }
            }
        }
        throw new IOException("noLan");
    }

    private static boolean onLink(LinkProperties local, InetAddress peer) {
        for (LinkAddress link : local.getLinkAddresses()) {
            InetAddress address = link.getAddress();
            int length = link.getPrefixLength();
            if (!(address instanceof Inet4Address) || !address.isSiteLocalAddress()
                    || address.equals(peer) || length < 8 || length > 30) continue;
            byte[] a = address.getAddress(), b = peer.getAddress();
            int diff = 0;
            for (int i = 0; i < 4; i++) diff = (diff << 8) | ((a[i] ^ b[i]) & 255);
            if ((diff >>> (32 - length)) == 0) return true;
        }
        return false;
    }

    private SSLSocket secure(Socket socket) throws IOException {
        try {
            socket.setTcpNoDelay(true);
            socket.setSoTimeout(3500);
            SSLSocket client = (SSLSocket)tls.createSocket(socket, "tablet.remoteai.invalid", socket.getPort(), true);
            client.setUseClientMode(true);
            client.startHandshake();
            return client;
        } catch (IOException | RuntimeException error) {
            socket.close();
            throw error;
        }
    }

    private static final class PinnedCertificate implements X509TrustManager {
        private final byte[] fingerprint;
        PinnedCertificate(byte[] fingerprint) { this.fingerprint = fingerprint; }

        @Override public void checkServerTrusted(X509Certificate[] chain, String type) throws CertificateException {
            if (chain == null || chain.length != 1) throw new CertificateException();
            try {
                chain[0].checkValidity();
                byte[] actual = MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded());
                if (!MessageDigest.isEqual(fingerprint, actual)) throw new CertificateException();
            } catch (GeneralSecurityException error) {
                throw new CertificateException(error);
            }
        }
        @Override public void checkClientTrusted(X509Certificate[] chain, String type) throws CertificateException {
            throw new CertificateException();
        }
        @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
    }
}
