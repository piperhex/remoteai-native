import { Image } from 'react-native';
import * as Files from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { thumbnailSize } from '../../vendor/shared/mind-map/thumbnail';

export async function nativeMapThumbnail(uri: string) {
  const { width, height } = await Image.getSize(uri);
  const result = await manipulateAsync(uri, [{ resize: thumbnailSize(width, height) }], {
    format: SaveFormat.PNG, base64: true,
  });
  try {
    return result.base64 ? 'data:image/png;base64,' + result.base64 : null;
  } finally {
    await Files.deleteAsync(result.uri, { idempotent: true });
  }
}
