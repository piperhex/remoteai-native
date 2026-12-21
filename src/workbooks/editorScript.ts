import { Asset } from 'expo-asset';
import { readAsStringAsync } from 'expo-file-system';

/** Reuse the same offline asset in Discover, conversation previews and project file tabs. */
export async function readWorkbookScript() {
  const asset = Asset.fromModule(require('../../vendor/packages/xlsx-viewer/editor.txt'));
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('client.workbooks.loadFailed');
  return readAsStringAsync(asset.localUri);
}
