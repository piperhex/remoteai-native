import { Image } from 'react-native';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as Files from 'expo-file-system';
import { toByteArray } from 'base64-js';
import { THUMBNAIL_EDGE, THUMBNAIL_LIMIT } from '../../vendor/shared/lounge/imagePreviewCipher';

export async function nativeImageThumbnail(uri: string) {
  if (!/^data:image\/(png|jpeg|gif);base64,/.test(uri) && !uri.startsWith('file://')) return;
  const { width, height } = await Image.getSize(uri);
  if (!width || !height || width * height > 20_000_000) return;
  for (const edge of [THUMBNAIL_EDGE, 112]) {
    const scale = Math.min(1, edge / Math.max(width, height));
    const resize = { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
    const result = await manipulateAsync(uri, [{ resize }], { base64: true, format: SaveFormat.JPEG, compress: 0.6 });
    try {
      const bytes = result.base64 && toByteArray(result.base64);
      if (bytes && bytes.length <= THUMBNAIL_LIMIT) return bytes;
    } finally { await Files.deleteAsync(result.uri, { idempotent: true }); }
  }
}
