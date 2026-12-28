import { expect, it, vi } from 'vitest';
import { PageDownloads } from './pageDownloads';
import { PAGE_DOWNLOAD_PREFIX } from './pageDownloadScript';

it.each([
  ['https://example.test/a.pdf?x=%2F#page=2', 'https://example.test/a.pdf?x=%2F'],
  ['https://elsewhere.test/file', undefined],
  ['https://a:b@example.test/doc', undefined],
  ['blob:https://example.test/abc', undefined],
  [undefined, undefined],
])('keeps only a same-origin download URL from the page message %s', async (downloadUrl, expected) => {
  const file = { write: vi.fn(), finish: vi.fn(), discard: vi.fn() };
  const handlers = { begin: vi.fn(async () => file), finished: vi.fn(), failed: vi.fn() };
  const downloads = new PageDownloads();
  const packet = { id: 'page-1', action: 'start', name: 'file.pdf', mimeType: 'application/pdf', size: 3, downloadUrl };
  downloads.receive(PAGE_DOWNLOAD_PREFIX + JSON.stringify(packet), 'https://example.test/page', handlers, vi.fn());
  expect(handlers.begin).toHaveBeenCalledWith(expect.objectContaining({ downloadUrl: expected }));
  downloads.reset();
});

it('waits for each write before acknowledging it and cleans up when the tab closes', async () => {
  const file = { write: vi.fn(async () => {}), finish: vi.fn(async () => {}), discard: vi.fn(async () => {}) };
  const handlers = { begin: vi.fn(async () => file), finished: vi.fn(), failed: vi.fn() };
  const acknowledge = vi.fn();
  const downloads = new PageDownloads();
  const send = (packet: object) => {
    downloads.receive(PAGE_DOWNLOAD_PREFIX + JSON.stringify({ id: 'page-1', ...packet }),
      'https://example.test/report', handlers, acknowledge);
  };
  send({ action: 'start', name: 'report.md', mimeType: 'text/markdown', size: 3 });
  await vi.waitFor(() => expect(acknowledge).toHaveBeenCalledTimes(1));
  send({ action: 'write', offset: 0, data: 'YWJj' });
  await vi.waitFor(() => expect(acknowledge).toHaveBeenCalledTimes(2));
  expect(file.write).toHaveBeenCalledExactlyOnceWith(0, 'YWJj', 3);
  send({ action: 'finish' });
  await vi.waitFor(() => expect(handlers.finished).toHaveBeenCalledOnce());
  expect(file.finish).toHaveBeenCalledOnce();

  send({ action: 'start', name: 'incomplete.md', mimeType: 'text/plain', size: 4 });
  await vi.waitFor(() => expect(acknowledge).toHaveBeenCalledTimes(4));
  downloads.reset();
  await vi.waitFor(() => expect(file.discard).toHaveBeenCalledOnce());
});

it('acknowledges a PDF preview without announcing a completed download', async () => {
  const file = { previewOnly: true, write: vi.fn(), finish: vi.fn(), discard: vi.fn() };
  const handlers = { begin: vi.fn(async () => file), finished: vi.fn(), failed: vi.fn() };
  const acknowledge = vi.fn();
  const downloads = new PageDownloads();
  const packets = [
    { action: 'start', name: 'Report.pdf', mimeType: 'application/pdf', size: 3 },
    { action: 'write', offset: 0, data: 'YWJj' },
    { action: 'finish' },
  ];
  for (const packet of packets) {
    acknowledge.mockClear();
    downloads.receive(PAGE_DOWNLOAD_PREFIX + JSON.stringify({ id: 'pdf-1', ...packet }),
      'https://example.test/report', handlers, acknowledge);
    await vi.waitFor(() => expect(acknowledge).toHaveBeenCalledExactlyOnceWith('pdf-1', true));
  }
  expect(file.finish).toHaveBeenCalledOnce();
  expect(handlers.finished).not.toHaveBeenCalled();
  expect(handlers.failed).not.toHaveBeenCalled();
});
