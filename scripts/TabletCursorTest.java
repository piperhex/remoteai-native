package com.codexswitch.desktop;

import java.io.ByteArrayInputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.Arrays;

/** Standalone JVM checks for the Windows-to-Android pointer records. */
public final class TabletCursorTest {
    private static TabletCursor read(int header, int hotspot, int... rgba) throws IOException {
        ByteBuffer bytes = ByteBuffer.allocate(8 + 4 * rgba.length);
        bytes.putInt(header).putInt(hotspot);
        for (int pixel : rgba) bytes.putInt(pixel);
        return TabletCursor.read(new DataInputStream(new ByteArrayInputStream(bytes.array())));
    }

    private static void invalid(int header, int hotspot) {
        try {
            read(header, hotspot, 0);
            throw new AssertionError("Accepted invalid cursor");
        } catch (IOException expected) {
            // Truncated or invalid frames must terminate the current stream.
        }
    }

    public static void main(String[] args) throws IOException {
        if (read(0, 0) != null) throw new AssertionError("Missing fallback reset");
        TabletCursor icon = read(0x00020001, 0x00010000, 0x12345678, 0x000000ff);
        if (icon.width != 2 || icon.height != 1 || icon.hotX != 1 || icon.hotY != 0 || icon.inverts
                || !Arrays.equals(icon.colors, new int[]{0x78123456, 0xff000000})) {
            throw new AssertionError("Wrong dimensions, hotspot or channel order");
        }
        TabletCursor cursor = read(0x00020002, 1, 0xffffff00, 0, 0xff000000, 0x804020ff);
        int[] video = {0xff112233, 0xff123456, 0xffabcdef, 0xffffffff};
        cursor.compose(video);
        if (!cursor.inverts || cursor.hotY != 1 ||
                !Arrays.equals(video, new int[]{0xffeeddcc, 0, 0xff54cdef, 0xff804020})) {
            throw new AssertionError("Wrong inversion, transparency or opaque color");
        }
        invalid(0x00000001, 0);
        invalid(0x00010000, 0);
        invalid(0x00010001, 1);
        invalid(0x00010001, 0x00010000);
        invalid(0x02010001, 0);
        invalid(0x0001ffff, 0);
        invalid(0x00020001, 0);
    }
}
