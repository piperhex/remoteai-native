// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { HtmlPreparation } from './HtmlPreparation';
import type { FileRead, FileChunk } from '../../../vendor/shared/remote-chat/fileDownload';

interface ParserProps {
  ref: React.Ref<{ injectJavaScript: (source: string) => void }>;
  onMessage: (event: { nativeEvent: { data: string } }) => void;
}
const parser = vi.hoisted(() => ({ injectJavaScript: vi.fn(), send: vi.fn<(data: object) => void>() }));
vi.mock('react-native-webview', () => ({
  WebView: ({ ref, onMessage }: ParserProps) => {
    React.useImperativeHandle(ref, () => parser);
    parser.send.mockImplementation(data => onMessage({ nativeEvent: { data: JSON.stringify(data) } }));
    return null;
  },
}));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('cancels only the timed-out file and closes remaining reads without delivering late replies', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('React', React);
  const reads: Array<() => void> = [];
  const client = {
    open: vi.fn(async (_thread: string, path: string) => ({
      id: crypto.randomUUID(), name: path, size: 3, mimeType: 'image/png',
    })),
    read: ({ offset }: FileRead) => new Promise<FileChunk>(resolve => {
      reads.push(() => resolve({ offset, data: 'YWJj' }));
    }),
    close: vi.fn(async () => {}),
  };
  const context = { path: 'index.html', threadId: 'thread', client };
  const root = createRoot(document.createElement('div'));
  const fail = vi.fn();
  const render = (startMedia: boolean) => act(() => root.render(<HtmlPreparation text="<img>" context={context}
    startMedia={startMedia} prepared={vi.fn()} update={vi.fn()} complete={vi.fn()} fail={fail} />));
  render(false);
  expect(parser.injectJavaScript).not.toHaveBeenCalled();
  render(true);
  expect(parser.injectJavaScript).toHaveBeenCalledWith(expect.stringContaining('startHtmlMedia'));
  parser.injectJavaScript.mockClear();
  for (const id of [0, 1, 1, 2]) parser.send({ type: 'asset', id, path: `${id}.png` });
  await vi.waitFor(() => expect(reads).toHaveLength(3));
  expect(client.open).toHaveBeenCalledTimes(3);
  parser.send({ type: 'cancel', id: 0 });
  reads[0]();
  reads[1]();
  await vi.waitFor(() => expect(client.close).toHaveBeenCalledTimes(2));
  expect(parser.injectJavaScript).toHaveBeenCalledOnce();
  expect(parser.injectJavaScript).toHaveBeenCalledWith(expect.stringContaining('"id":1,"base64":"YWJj"'));
  act(() => root.unmount());
  reads[2]();
  await vi.waitFor(() => expect(client.close).toHaveBeenCalledTimes(3));
  expect(parser.injectJavaScript).toHaveBeenCalledOnce();
  expect(fail).not.toHaveBeenCalled();
});
