// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { htmlMediaReceiverUrl, htmlPreparationDocument } from './htmlPreparation.generated';
import { HTML_ASSET_TIMEOUT_MS } from '../../../vendor/shared/file-preview/htmlAssetLoad';

type Reply = {
  type: string; id?: number; path?: string; html?: string; failed?: boolean; value?: string; channel?: string;
};
const host = window as Window & typeof globalThis & {
  prepareHtml: (input: { text: string; path: string; mediaReceiverUrl: string }) => Promise<void>;
  startHtmlMedia?: () => Promise<void>;
  htmlAsset: (reply: { id: number; base64?: string; mime?: string }) => void;
};

async function prepare(text: string, receive?: (reply: Reply) => void) {
  const replies: Reply[] = [];
  vi.stubGlobal('ReactNativeWebView', { postMessage: (value: string) => {
    const message = JSON.parse(value) as Reply;
    replies.push(message);
    receive?.(message);
  } });
  const parser = new DOMParser().parseFromString(htmlPreparationDocument, 'text/html');
  window.eval(parser.querySelector('script')!.textContent!);
  await host.prepareHtml({ path: 'F:/report/index.html', text, mediaReceiverUrl: htmlMediaReceiverUrl });
  return replies;
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('sends a usable 200-image report before any image read and bounds work until the viewer is ready', async () => {
  const images = Array.from({ length: 200 }, (_, i) => `<a href="${i}.png"><img src="${i}.png"></a>`);
  let active = 0, peak = 0;
  const replies = await prepare('<h1>Report</h1>' + images.join(''), reply => {
    if (reply.type !== 'asset') return;
    peak = Math.max(peak, ++active);
    queueMicrotask(() => {
      active--;
      host.htmlAsset({ id: reply.id!, mime: 'image/png', base64: 'YWJj' });
    });
  });
  expect(replies.map(reply => reply.type)).toEqual(['ready', 'prepared']);
  const prepared = replies[1];
  const page = new DOMParser().parseFromString(prepared.html!, 'text/html');
  expect(page.querySelector('h1')?.textContent).toBe('Report');
  expect(page.querySelectorAll('img[aria-busy="true"]')).toHaveLength(200);
  expect(page.querySelectorAll('a[data-preview-image-link]')).toHaveLength(200);
  expect(page.querySelector('script')?.getAttribute('src')).toBe(htmlMediaReceiverUrl);
  await host.startHtmlMedia!();
  expect(host.startHtmlMedia).toBeUndefined();
  expect(peak).toBe(3);
  const updates = replies.filter(reply => reply.type === 'media');
  expect(new Set(updates.map(update => update.id)).size).toBe(200);
  expect(updates.every(update => update.channel === prepared.channel && update.value === 'data:image/png;base64,YWJj'))
    .toBe(true);
  expect(replies.at(-1)).toMatchObject({ type: 'complete', failed: false });
});

it('cancels a stalled transfer, reuses duplicate paths and ignores a late reply', async () => {
  vi.useFakeTimers();
  const replies = await prepare('<img src="slow.png"><img src="slow.png"><img src="missing.png">', reply => {
    if (reply.path?.endsWith('missing.png')) host.htmlAsset({ id: reply.id! });
  });
  const finished = host.startHtmlMedia!();
  await vi.advanceTimersByTimeAsync(HTML_ASSET_TIMEOUT_MS);
  await finished;
  expect(replies.filter(reply => reply.type === 'asset')).toHaveLength(2);
  expect(replies.filter(reply => reply.type === 'cancel')).toEqual([{ type: 'cancel', id: 0 }]);
  expect(replies.filter(reply => reply.type === 'media')).toHaveLength(3);
  expect(replies.at(-1)).toMatchObject({ type: 'complete', failed: true });
  host.htmlAsset({ id: 0, base64: 'YWJj', mime: 'image/png' });
  expect(replies.at(-1)?.type).toBe('complete');
});
