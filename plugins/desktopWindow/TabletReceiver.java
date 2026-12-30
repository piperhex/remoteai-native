package com.codexswitch.desktop;

import android.content.Context;
import android.hardware.display.DisplayManager;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Process;
import android.os.SystemClock;
import android.view.Display;
import android.view.Surface;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONArray;
import java.io.BufferedInputStream;
import java.io.Closeable;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.net.ServerSocket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.SSLSocket;

/** The video loop and decoder stay off the UI thread. React receives only low-rate statistics. */
public final class TabletReceiver implements AutoCloseable {
    public interface Listener {
        void status(String state, String route, String error);
        void cursor(int x, int y, TabletCursor image);
        void sample(String route, String codec, double received, double decoded, double rendered,
                    double mbps, double decodeMs, long pending);
    }

    private final Context context;
    private final TabletOffer offer;
    private final Surface surface;
    private final Listener listener;
    private final int width, height, fps;
    private final ArrayBlockingQueue<SSLSocket> cable = new ArrayBlockingQueue<>(1);
    private final ArrayBlockingQueue<String> controls = new ArrayBlockingQueue<>(64);
    private volatile ServerSocket server;
    private volatile SSLSocket current;
    private volatile boolean running = true, usbActive, ready, authenticated;
    private volatile String failure;
    private volatile long received, bytes;
    private boolean hevc, avc, sendDecodeTiming;

    public TabletReceiver(Context context, TabletOffer offer, Surface surface,
                          int width, int height, int fps, Listener listener) {
        this.context = context.getApplicationContext();
        this.offer = offer;
        this.surface = surface;
        this.width = width;
        this.height = height;
        this.fps = fps;
        this.listener = listener;
    }

    public void start() {
        new Thread(this::run, "TabletMedia").start();
    }

    public void input(String events) {
        if (!ready || !running || events.length() > 12_000) return;
        try {
            String packet = new JSONObject().put("type", "input").put("events", new JSONArray(events)).toString();
            // Never silently lose a button-up. Reconnecting releases the current input lease.
            if (!controls.offer(packet)) {
                ready = false;
                SSLSocket active = current;
                new Thread(() -> abort(active), "TabletInputOverflow").start();
            }
        } catch (JSONException ignored) {
            // Malformed local input is discarded before crossing the connection.
        }
    }

    private void run() {
        Process.setThreadPriority(Process.THREAD_PRIORITY_DISPLAY);
        try {
            hevc = TabletDecoder.hardware("video/hevc", width, height, fps) != null;
            avc = TabletDecoder.hardware("video/avc", width, height, fps) != null;
            if (!hevc && !avc) { fail("modeError"); return; }
            if (offer.hasUsb()) new Thread(this::accept, "TabletUsb").start();
            long since = SystemClock.elapsedRealtime();
            while (running && surface.isValid() && failure == null) {
                listener.status(authenticated ? "reconnecting" : "connecting", null, null);
                try {
                    connect();
                } catch (IOException | JSONException | RuntimeException error) {
                    // A disconnected pipe, network change or suspended Surface can recover.
                } catch (InterruptedException cancelled) {
                    Thread.currentThread().interrupt();
                    return;
                } finally {
                    ready = false;
                    abort(current);
                    current = null;
                    controls.clear();
                }
                if (!running || failure != null) break;
                if (authenticated && received > 0) since = SystemClock.elapsedRealtime();
                if (SystemClock.elapsedRealtime() - since > 18_000) {
                    fail(authenticated ? "lost" : offer.hasLan() ? "noLan" : "noUsb");
                    break;
                }
                if (!authenticated && System.currentTimeMillis() >= offer.expiresAt) { fail("invalid"); break; }
                SystemClock.sleep(120);
            }
        } finally {
            running = false;
            abort(server);
            abort(cable.poll());
            if (failure != null) listener.status("ended", null, failure);
        }
    }

    private void accept() {
        while (running) {
            try (ServerSocket listener = offer.listen()) {
                server = listener;
                while (running) {
                    try {
                        SSLSocket next = offer.accept(listener);
                        if (!running || !cable.offer(next)) { abort(next); continue; }
                        // The cable can take over a live LAN connection only after certificate verification.
                        if (!usbActive) abort(current);
                    } catch (SocketTimeoutException idle) {
                        // A periodic wake lets us observe cancellation without polling ADB.
                    }
                }
            } catch (IOException | RuntimeException error) {
                SystemClock.sleep(200);
            }
        }
    }

    private void connect() throws IOException, JSONException, InterruptedException {
        received = 0;
        SSLSocket tcp = offer.hasUsb() ? cable.poll(authenticated ? 700 : 1600, TimeUnit.MILLISECONDS) : null;
        usbActive = tcp != null;
        if (tcp == null && offer.hasLan()) tcp = offer.connect(context);
        if (tcp == null) return;
        current = tcp;
        if (!running || (!usbActive && !cable.isEmpty())) return;
        tcp.setSoTimeout(30_000);
        DataOutputStream output = new DataOutputStream(tcp.getOutputStream());
        write(output, offer.hello(width, height, fps, hevc, avc).toString());
        DataInputStream input = new DataInputStream(new BufferedInputStream(tcp.getInputStream(), 131072));
        JSONObject reply = response(input);
        if (reply.has("error")) { fail(reply.getString("error")); return; }
        String route = usbActive ? "usb" : "lan";
        String codec = reply.getString("codec");
        // Older hosts reject unknown acknowledgement fields, including explicit nulls.
        sendDecodeTiming = Boolean.TRUE.equals(reply.opt("decodeTiming"));
        JSONObject mode = reply.getJSONObject("mode");
        if (!route.equals(reply.getString("route")) || width != mode.getInt("width")
                || height != mode.getInt("height") || fps != mode.getInt("fps")
                || !(hevc && codec.equals("h265") || avc && codec.equals("h264"))) {
            fail("modeError");
            return;
        }
        authenticated = true;
        tcp.setSoTimeout(3500);
        WifiManager.WifiLock lock = usbActive ? null : lowLatencyWifi();
        try {
            receive(input, output, tcp, codec, route);
        } catch (IllegalStateException error) {
            if (running && surface.isValid()) fail("modeError");
        } finally {
            if (lock != null && lock.isHeld()) lock.release();
        }
    }

    private WifiManager.WifiLock lowLatencyWifi() {
        if (Build.VERSION.SDK_INT < 29) return null;
        try {
            WifiManager manager = context.getSystemService(WifiManager.class);
            if (manager == null) return null;
            WifiManager.WifiLock lock = manager.createWifiLock(
                    WifiManager.WIFI_MODE_FULL_LOW_LATENCY, "RemoteAI:TabletDisplay");
            lock.setReferenceCounted(false);
            lock.acquire();
            return lock;
        } catch (RuntimeException unavailable) {
            return null;
        }
    }

    private void receive(DataInputStream input, DataOutputStream output, SSLSocket tcp, String codec, String route)
            throws IOException {
        String mime = codec.equals("h265") ? "video/hevc" : "video/avc";
        try (TabletDecoder decoder = new TabletDecoder(surface, mime, width, height, fps, !usbActive)) {
            bytes = 0;
            Thread writer = new Thread(() -> feedback(output, tcp, decoder, route, codec), "TabletControls");
            writer.start();
            try {
                byte[] data = new byte[256 * 1024];
                TabletCursor cursor = null;
                while (running && current == tcp) {
                    int size = input.readInt();
                    if (size == 0) continue;
                    if (size == TabletCursor.POSITION || (size == TabletCursor.SHAPE && offer.cursorShape)) {
                        int x = input.readInt(), y = input.readInt();
                        if (size == TabletCursor.SHAPE) cursor = TabletCursor.read(input);
                        if (x < 0 || x >= width || y < 0 || y >= height) listener.cursor(-1, -1, null);
                        else listener.cursor(x, y, cursor);
                        continue;
                    }
                    if (size < 0 || size > 8 * 1024 * 1024) throw new IOException("frame");
                    if (data.length < size) data = new byte[size];
                    input.readFully(data, 0, size);
                    decoder.submit(data, size);
                    bytes += size;
                    received++;
                }
            } finally {
                // Allow the terminal control packet to leave before closing the read side.
                if (running) writer.interrupt();
                try { writer.join(120); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
                abort(tcp);
                writer.interrupt();
            }
        }
    }

    private long start, previous, frames, rendered, previousBytes, totalUs;
    private double decodeMs;

    private void stats(TabletDecoder decoder, String codec, String route) {
        long now = System.nanoTime();
        if (now - start < 1_000_000_000L) return;
        long count = received, volume = bytes;
        long decoded = decoder.decoded.get(), shown = decoder.rendered.get(), us = decoder.decodeUs.get();
        double seconds = (now - start) * 1e-9;
        // Static desktops can send no frames for a full interval. Keep the last measured decode time.
        if (decoded > previous) decodeMs = (us - totalUs) * .001 / (decoded - previous);
        listener.sample(route, codec, (count - frames) / seconds, (decoded - previous) / seconds,
                (shown - rendered) / seconds, (volume - previousBytes) * 8e-6 / seconds,
                decodeMs, Math.max(0, count - decoded));
        frames = count;
        previous = decoded;
        rendered = shown;
        totalUs = us;
        start = now;
        previousBytes = volume;
    }

    private void feedback(DataOutputStream output, SSLSocket tcp, TabletDecoder decoder, String route, String codec) {
        long sent = 0, last = 0, lastRate = 0;
        DisplayManager displays = context.getSystemService(DisplayManager.class);
        start = System.nanoTime();
        previous = frames = rendered = previousBytes = totalUs = 0;
        decodeMs = -1;
        try {
            while (current == tcp && !tcp.isClosed() && !Thread.currentThread().isInterrupted()) {
                stats(decoder, codec, route);
                long now = SystemClock.elapsedRealtime();
                long count = received;
                long decoded = Math.min(count, decoder.decoded.get());
                if ((decoded > 0 && !ready) || count - sent >= 4 || now - last >= 300) {
                    JSONObject ack = new JSONObject().put("type", "ack").put("received", count)
                            .put("decoded", decoded);
                    if (now - lastRate >= 1000) {
                        Display display = displays == null ? null : displays.getDisplay(Display.DEFAULT_DISPLAY);
                        if (display != null) ack.put("hz", display.getRefreshRate());
                        if (sendDecodeTiming && decodeMs >= 0) ack.put("decodeMs", decodeMs);
                        lastRate = now;
                    }
                    write(output, ack.toString());
                    sent = count;
                    last = now;
                    if (decoded > 0 && !ready && running) {
                        ready = true;
                        listener.status("connected", route, null);
                    }
                }
                String packet = controls.poll(12, TimeUnit.MILLISECONDS);
                if (packet != null) {
                    write(output, packet);
                    if (!running && controls.isEmpty()) break;
                }
            }
        } catch (IOException | JSONException error) {
            abort(tcp);
        } catch (InterruptedException stop) {
            Thread.currentThread().interrupt();
        }
    }

    private static void write(DataOutputStream output, String message) throws IOException {
        byte[] data = message.getBytes(StandardCharsets.UTF_8);
        if (data.length > 16 * 1024) throw new IOException("input");
        output.writeInt(data.length);
        output.write(data);
        output.flush();
    }

    private static JSONObject response(DataInputStream input) throws IOException, JSONException {
        int size = input.readInt();
        if (size <= 0 || size > 4096) throw new IOException("reply");
        byte[] data = new byte[size];
        input.readFully(data);
        return new JSONObject(new String(data, StandardCharsets.UTF_8));
    }

    private void fail(String reason) {
        if (running) failure = reason;
    }

    private static void abort(Closeable value) {
        try { if (value != null) value.close(); } catch (IOException ignored) { }
    }

    public void stop(boolean pause) {
        if (!running) return;
        running = false;
        SSLSocket tcp = current;
        controls.clear();
        controls.offer(pause ? "{\"type\":\"pause\"}" : "{\"type\":\"bye\"}");
        new Thread(() -> {
            abort(server);
            SystemClock.sleep(75);
            abort(tcp);
        }, "TabletClose").start();
    }

    @Override public void close() { stop(false); }
}
