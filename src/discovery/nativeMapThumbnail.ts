import { Image } from 'react-native';
import * as Files from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { thumbnailSize } from '../../vendor/shared/mind-map/thumbnail';
import { validMapThumbnail } from '../../vendor/shared/lounge/attachmentExchange';

export async function nativeMapThumbnail(uri: string) {
  const { width, height } = await Image.getSize(uri);
  const result = await manipulateAsync(uri, [{ resize: thumbnailSize(width, height) }], {
    format: SaveFormat.PNG, base64: true,
  });
  try {
    const png = result.base64 && 'data:image/png;base64,' + result.base64;
    if (validMapThumbnail(png)) return png;
    const jpeg = await manipulateAsync(result.uri, [], { format: SaveFormat.JPEG, compress: .85, base64: true });
    try { return jpeg.base64 ? 'data:image/jpeg;base64,' + jpeg.base64 : null; }
    finally { await Files.deleteAsync(jpeg.uri, { idempotent: true }); }
  } finally {
    await Files.deleteAsync(result.uri, { idempotent: true });
  }
}
