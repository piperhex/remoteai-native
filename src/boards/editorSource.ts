import { Asset } from 'expo-asset';
import { readAsStringAsync } from 'expo-file-system';
import { boardDocument } from '../../vendor/shared/boards/document';

// iOS uses the existing offline WebView user script.
export async function loadBoardEditor() {
  const asset = Asset.fromModule(require('../../vendor/packages/excalidraw/editor.txt'));
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('client.boards.invalid');
  const injectedJavaScript = (await readAsStringAsync(asset.localUri)) + '\ntrue;';
  return { source: { html: boardDocument() }, injectedJavaScript };
}
