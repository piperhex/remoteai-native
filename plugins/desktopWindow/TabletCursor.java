package com.codexswitch.desktop;

import java.io.DataInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;

/** Native desktop pixels, including the hotspot. Alpha zero with a nonzero color denotes an XOR mask. */
public final class TabletCursor {
    static final int POSITION = -1;
    static final int SHAPE = -2;
    private static final int MAX_EDGE = 512;
    final int width, height, hotX, hotY;
    final int[] colors;
    final boolean inverts;

    static TabletCursor read(DataInputStream input) throws IOException {
        int width = input.readUnsignedShort(), height = input.readUnsignedShort();
        int hotX = input.readUnsignedShort(), hotY = input.readUnsignedShort();
        if ((width | height | hotX | hotY) == 0) return null;
        if (width > MAX_EDGE || height > MAX_EDGE || hotX >= width || hotY >= height) {
            throw new IOException("cursor");
        }
        byte[] data = new byte[width * height * 4];
        input.readFully(data);
        return new TabletCursor(width, height, hotX, hotY, ByteBuffer.wrap(data));
    }

    private TabletCursor(int width, int height, int hotX, int hotY, ByteBuffer rgba) {
        this.width = width;
        this.height = height;
        this.hotX = hotX;
        this.hotY = hotY;
        colors = new int[width * height];
        boolean masked = false;
        for (int i = 0; i < colors.length; i++) {
            int argb = Integer.rotateRight(rgba.getInt(), 8);
            masked |= isMask(argb);
            colors[i] = argb;
        }
        inverts = masked;
    }

    private static boolean isMask(int color) {
        return color != 0 && color >>> 24 == 0;
    }

    /** Resolve legacy Windows inverted cursors against the video only, excluding local overlays. */
    void compose(int[] pixels) {
        for (int i = 0; i < colors.length; i++) {
            int color = colors[i];
            pixels[i] = isMask(color) ? (pixels[i] ^ color) | 0xff000000 : color;
        }
    }
}
