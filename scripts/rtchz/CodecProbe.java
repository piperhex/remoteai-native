import android.graphics.SurfaceTexture;
import android.media.MediaCodec;
import android.media.MediaCodecInfo.CodecCapabilities;
import android.media.MediaCodecInfo.CodecProfileLevel;
import android.media.MediaCodecInfo.VideoCapabilities;
import android.media.MediaFormat;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Surface;

import java.io.IOException;

/**
 * Standalone app_process probe for the Android WebRTC AVC decoder initialization path.
 * No frames are queued. A successful start measures allocation, not sustained decode throughput.
 */
public final class CodecProbe {
    private static final String DECODER = "c2.qti.avc.decoder";
    private static final String MIME = MediaFormat.MIMETYPE_VIDEO_AVC;
    private static final int[][] SIZES = {{1920, 1080}, {2048, 1152}, {2304, 1296}, {2560, 1440}};
    private static final int[] FRAME_RATES = {30, 60, 120};

    public static void main(String[] args) {
        if (Looper.myLooper() == null) Looper.prepare();
        for (int[] size : SIZES) {
            if (!probe(size, "ascending")) return;
        }
        for (int index = SIZES.length - 1; index >= 0; index--) {
            if (!probe(SIZES[index], "descending")) return;
        }
    }

    private static void reportCapabilities(MediaCodec codec) {
        try {
            CodecCapabilities caps = codec.getCodecInfo().getCapabilitiesForType(MIME);
            StringBuilder profiles = new StringBuilder("decoder=").append(DECODER).append(" profileLevelsHex=");
            for (CodecProfileLevel entry : caps.profileLevels) {
                profiles.append(Integer.toHexString(entry.profile)).append('/')
                        .append(Integer.toHexString(entry.level)).append(',');
            }
            System.out.println(profiles);
            for (int[] size : SIZES) reportSize(caps.getVideoCapabilities(), size[0], size[1]);
        } catch (RuntimeException error) {
            System.out.println(failure("capabilities", error));
        }
    }

    private static void reportSize(VideoCapabilities caps, int width, int height) {
        StringBuilder line = new StringBuilder("size=").append(width).append('x').append(height);
        try {
            boolean supported = caps.isSizeSupported(width, height);
            line.append(" supported=").append(supported);
            for (int fps : FRAME_RATES) {
                line.append(" fps").append(fps).append('=').append(caps.areSizeAndRateSupported(width, height, fps));
            }
            if (supported) line.append(" achievable=").append(caps.getAchievableFrameRatesFor(width, height));
        } catch (RuntimeException error) {
            line.append(failure("sizeQuery", error));
        }
        System.out.println(line);
    }

    private static boolean probe(int[] size, String pass) {
        StringBuilder line = new StringBuilder("pass=").append(pass)
                .append(" size=").append(size[0]).append('x').append(size[1]);
        SurfaceTexture texture = null;
        Surface surface = null;
        MediaCodec codec = null;
        String stage = "surface";
        boolean started = false;
        boolean released = true;
        try {
            // A detached SurfaceTexture provides an output target without reading or displaying a screen.
            texture = new SurfaceTexture(false);
            surface = new Surface(texture);
            stage = "create";
            codec = MediaCodec.createByCodecName(DECODER);
            if (size == SIZES[0] && pass.equals("ascending")) reportCapabilities(codec);
            stage = "configure";
            // WebRTC 124 with EGL configures only MIME and dimensions before start().
            codec.configure(MediaFormat.createVideoFormat(MIME, size[0], size[1]), surface, null, 0);
            stage = "start";
            long before = SystemClock.elapsedRealtime();
            codec.start();
            started = true;
            line.append(" started=true startMs=").append(SystemClock.elapsedRealtime() - before);
        } catch (IOException | RuntimeException error) {
            line.append(" started=false").append(failure(stage, error));
        } finally {
            if (started) cleanup(line, "stop", codec::stop);
            if (codec != null) released = cleanup(line, "release", codec::release);
            if (surface != null) released &= cleanup(line, "surfaceRelease", surface::release);
            if (texture != null) released &= cleanup(line, "textureRelease", texture::release);
        }
        System.out.println(line.append(" released=").append(released));
        return released;
    }

    private static boolean cleanup(StringBuilder line, String stage, Runnable action) {
        try {
            action.run();
            return true;
        } catch (RuntimeException error) {
            line.append(failure(stage, error));
            return false;
        }
    }

    private static String failure(String stage, Exception error) {
        String result = " stage=" + stage + " error=" + error.getClass().getSimpleName();
        if (!(error instanceof MediaCodec.CodecException)) return result;
        MediaCodec.CodecException failure = (MediaCodec.CodecException) error;
        String info = failure.getDiagnosticInfo();
        // Exclude arbitrary vendor exception strings and stack traces from the report.
        if (info != null && info.matches("android[.]media[.]MediaCodec[.]error_(neg_)?[0-9]+")) {
            result += " diagnostic=" + info;
        }
        return result + " code=" + failure.getErrorCode() + " transient=" + failure.isTransient()
                + " recoverable=" + failure.isRecoverable();
    }
}
