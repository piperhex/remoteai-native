package com.codexswitch.desktop;

import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import android.media.MediaFormat;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.Process;
import android.view.Surface;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.concurrent.atomic.AtomicLong;

/** A single Annex B access unit is queued per input. Never transfer pixels to React Native. */
public final class TabletDecoder implements AutoCloseable {
    private static final int MAX_FRAME = 8 * 1024 * 1024;
    private final MediaCodec codec;
    private final Thread drain;
    private final long periodNs;
    private final long leadNs;
    private long presentationNs;
    private volatile boolean running = true;
    private volatile boolean failed;
    public final AtomicLong decoded = new AtomicLong();
    public final AtomicLong rendered = new AtomicLong();
    public final AtomicLong decodeUs = new AtomicLong();

    public static String hardware(String mime, int width, int height, int fps) {
        String compatible = null;
        for (MediaCodecInfo info : new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos()) {
            if (info.isEncoder() || !hardware(info)) continue;
            try {
                MediaCodecInfo.CodecCapabilities caps = info.getCapabilitiesForType(mime);
                if (!caps.getVideoCapabilities().areSizeAndRateSupported(width, height, fps)) continue;
                if (Build.VERSION.SDK_INT >= 30 && caps.isFeatureSupported(
                        MediaCodecInfo.CodecCapabilities.FEATURE_LowLatency)) return info.getName();
                if (compatible == null) compatible = info.getName();
            } catch (IllegalArgumentException ignored) {
                // This codec does not advertise the requested media type.
            }
        }
        return compatible;
    }

    private static boolean hardware(MediaCodecInfo info) {
        if (Build.VERSION.SDK_INT >= 29) return info.isHardwareAccelerated();
        return !info.getName().startsWith("OMX.google.") && !info.getName().startsWith("c2.android.");
    }

    public TabletDecoder(Surface surface, String mime, int width, int height, int fps, boolean wireless) throws IOException {
        periodNs = 1_000_000_000L / fps;
        // At native 144 Hz, a large keyframe and a following predicted frame can arrive
        // together. Smooth a short burst without adding six refreshes of delay at 60 Hz.
        leadNs = Math.min(periodNs * 6, wireless ? 48_000_000L : 42_000_000L);
        String name = hardware(mime, width, height, fps);
        if (name == null) throw new IOException("decoder");
        codec = MediaCodec.createByCodecName(name);
        try {
            MediaFormat format = MediaFormat.createVideoFormat(mime, width, height);
            format.setInteger(MediaFormat.KEY_PRIORITY, 0);
            format.setInteger(MediaFormat.KEY_FRAME_RATE, fps);
            format.setFloat(MediaFormat.KEY_OPERATING_RATE, fps);
            if (Build.VERSION.SDK_INT >= 30) {
                format.setInteger(MediaFormat.KEY_LOW_LATENCY, 1);
                if (Build.VERSION.SDK_INT >= 31) {
                    surface.setFrameRate(fps, Surface.FRAME_RATE_COMPATIBILITY_FIXED_SOURCE,
                            Surface.CHANGE_FRAME_RATE_ALWAYS);
                } else {
                    surface.setFrameRate(fps, Surface.FRAME_RATE_COMPATIBILITY_FIXED_SOURCE);
                }
            }
            codec.configure(format, surface, null, 0);
            codec.setOnFrameRenderedListener((decoder, pts, time) -> rendered.incrementAndGet(),
                    new Handler(Looper.getMainLooper()));
            codec.start();
        } catch (RuntimeException error) {
            codec.release();
            throw error;
        }
        drain = new Thread(this::drain, "TabletDecoder");
        drain.start();
    }

    public void submit(byte[] frame, int size) throws IOException {
        if (failed || size < 1 || size > MAX_FRAME) throw new IOException("decoder");
        int slot = codec.dequeueInputBuffer(500_000);
        if (slot < 0) throw new IOException("decoder");
        ByteBuffer buffer = codec.getInputBuffer(slot);
        if (buffer == null || size > buffer.capacity()) throw new IOException("decoder");
        buffer.clear();
        buffer.put(frame, 0, size);
        codec.queueInputBuffer(slot, 0, size, System.nanoTime() / 1000, 0);
    }

    // At 144 Hz an immediate release can present two decoded frames in one refresh interval.
    // Keep the presentation cadence stable but re-anchor after idle or a delayed transfer.
    private long presentationTime() {
        long now = System.nanoTime();
        presentationNs += periodNs;
        if (presentationNs < now || presentationNs > now + leadNs + periodNs * 3) {
            presentationNs = now + leadNs;
        }
        return presentationNs;
    }

    private void drain() {
        Process.setThreadPriority(Process.THREAD_PRIORITY_DISPLAY);
        MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        try {
            while (running) {
                int index = codec.dequeueOutputBuffer(info, 20_000);
                if (index < 0) continue;
                boolean frame = info.size != 0 && (info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0;
                if (frame) codec.releaseOutputBuffer(index, presentationTime());
                else codec.releaseOutputBuffer(index, false);
                if (frame) {
                    decoded.incrementAndGet();
                    decodeUs.addAndGet(Math.max(0, System.nanoTime() / 1000 - info.presentationTimeUs));
                }
            }
        } catch (IllegalStateException stopped) {
            failed = true;
        }
    }

    @Override public void close() {
        running = false;
        try {
            drain.join(500);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        } finally {
            codec.release();
        }
    }
}
