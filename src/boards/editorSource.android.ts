import { randomUUID } from 'expo-crypto';
import { boardDocument } from '../../vendor/shared/boards/document';

const baseUrl = 'file:///android_asset/boards/';

// Keep the ~25 MB bundle out of the React Native bridge and the Java heap. Android
// exposes APK assets to WebView even when access to ordinary files is disabled.
export async function loadBoardEditor() {
  const nonce = randomUUID().replaceAll('-', '');
  const html = boardDocument({ url: baseUrl + 'editor.js', nonce, scrollbar: '' });
  return { source: { html, baseUrl } };
}
