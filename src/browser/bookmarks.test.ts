import { afterEach, expect, it, vi } from 'vitest';
import { BookmarkChannel } from '../../vendor/shared/browser/bookmarks/channel';
import { homeShortcuts } from '../../vendor/shared/browser/bookmarks/homeShortcuts';
import { BookmarkStore } from '../../vendor/shared/browser/bookmarks/store';
import type { BookmarkDocument } from '../../vendor/shared/browser/bookmarks/model';
import { themeColor } from '../../vendor/shared/theme/mode';

afterEach(() => vi.unstubAllGlobals());

it('keeps two rows of links in bookmark order, including nested pages and their full destinations', () => {
  const folder = { id: 'folder', kind: 'folder' as const, title: 'Bookmarks', url: '', parentId: '', position: 0 };
  const links = Array.from({ length: 12 }, (_, index) => ({
    id: String(index), kind: 'link' as const, title: index === 0 ? '文档' : 'page ' + index,
    url: `https://example.test/${index}?mode=reader#section`, parentId: index === 0 ? folder.id : '', position: index,
  }));
  const entries = [folder, ...links];
  const light = homeShortcuts(entries, 393, 1, themeColor('light'));
  const dark = homeShortcuts(entries, 393, 1.3, themeColor('dark'));
  expect(light.total).toBe(links.length);
  expect(light.columns).toBe(4);
  expect(light.items.map(item => item.url)).toEqual(links.slice(0, 8).map(link => link.url));
  expect(light.items[0].initial).toBe('文');
  expect(light.items[1].initial).toBe('P');
  expect(dark.items.map(item => item.id)).toEqual(links.slice(0, 6).map(link => link.id));
  expect(dark.items[0].background).not.toBe(light.items[0].background);
  expect(homeShortcuts([folder], 320, 1.7, themeColor('light'))).toMatchObject({ columns: 2, total: 0, items: [] });
});

it('uses native request IDs and shares PC bookmarks, broadcasts and offline edits through the account channel', async () => {
  vi.stubGlobal('crypto', undefined);
  let sequence = 0;
  let document: BookmarkDocument = { revision: 0, entries: [] };
  const channels: BookmarkChannel[] = [];
  const connect = () => {
    const channel = new BookmarkChannel(frame => {
      queueMicrotask(() => {
        const incoming = frame.bookmarks as BookmarkDocument | undefined;
        const accepted = !!incoming && incoming.revision === document.revision;
        if (accepted) document = { revision: document.revision + 1, entries: incoming.entries };
        channel.receive({ type: 'bookmarks', id: frame.id, accepted, document });
        if (accepted) channels.filter(peer => peer !== channel && peer.available)
          .forEach(peer => peer.receive({ type: 'bookmarks', document }));
      });
      return true;
    }, () => `native-${++sequence}`);
    channels.push(channel); channel.ready(true); return channel;
  };
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); } };
  const pc = new BookmarkStore('account', undefined, connect());
  const mobileChannel = connect();
  const mobile = new BookmarkStore('account', storage, mobileChannel);
  const stops = [pc.start(), mobile.start()];
  try {
    const entry = { id: 'guide', title: 'PC guide', kind: 'link' as const,
      url: 'https://example.test/guide', parentId: '', position: 0 };
    pc.save(entry);
    await vi.waitFor(() => expect(mobile.snapshot().entries).toEqual([entry]));
    mobileChannel.disconnect(); mobile.save({ ...entry, title: 'Mobile edit' });
    expect(new BookmarkStore('account', storage).snapshot().entries[0].title).toBe('Mobile edit');
    expect(new BookmarkStore('another-account', storage).snapshot().entries).toEqual([]);
    mobileChannel.ready(true);
    await vi.waitFor(() => expect(pc.snapshot().entries[0].title).toBe('Mobile edit'));
    expect(sequence).toBeGreaterThan(0);
  } finally { stops.forEach(stop => stop()); channels.forEach(channel => channel.disconnect()); }
});
