import { expect, it, vi } from 'vitest';
import { loadBoardEditor } from './editorSource.android';

vi.mock('expo-crypto', () => import('node:crypto'));

it('loads the board editor from the APK without sending the script over the Android bridge', async () => {
  const editor = await loadBoardEditor();
  expect(Object.keys(editor)).toEqual(['source']);
  expect(JSON.stringify(editor).length).toBeLessThan(2048);
  const { html, baseUrl } = editor.source;
  expect(baseUrl).toBe('file:///android_asset/boards/');
  const nonce = html.match(/script-src 'nonce-([a-f0-9]{32})';/)?.[1];
  expect(nonce).toBeDefined();
  expect(html).toContain(`<script nonce="${nonce}" src="${baseUrl}editor.js"></script>`);
  expect(html).toContain("default-src 'none'");
  expect((await loadBoardEditor()).source.html).not.toContain(nonce);
});
