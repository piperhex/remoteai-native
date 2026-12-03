import { Asset } from 'expo-asset';
import { readAsStringAsync } from 'expo-file-system';
import type { OfficeFormat } from '../../vendor/shared/file-preview/office/format';

export async function readOfficeScript(format: OfficeFormat) {
  const asset = Asset.fromModule(format === 'docx'
    ? require('../../assets/office-docx.txt') : require('../../assets/office-pptx.txt'));
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('client.filePreview.unavailable');
  return readAsStringAsync(asset.localUri);
}
