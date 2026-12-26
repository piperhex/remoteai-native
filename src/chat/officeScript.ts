import { Asset } from 'expo-asset';
import { readAsStringAsync } from 'expo-file-system';
import type { OfficeScriptFormat } from '../../vendor/shared/file-preview/office/format';

const scripts = {
  docx: () => require('../../assets/office-docx.txt'),
  pptx: () => require('../../vendor/packages/ppt/preview.txt'),
  presentation: () => require('../../vendor/packages/ppt/editor.txt'),
};

export async function readOfficeScript(format: OfficeScriptFormat) {
  const asset = Asset.fromModule(scripts[format]());
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('client.filePreview.unavailable');
  return readAsStringAsync(asset.localUri);
}
