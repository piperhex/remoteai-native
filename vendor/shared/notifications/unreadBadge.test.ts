import { expect, it, vi } from 'vitest';
import { ChatUnreadCounts, chatUnreadCount, directUnreadCount } from './unreadBadge';
import { projectDirectory, sidebarEntries, validChatDirectoryEntry } from '../chat/directory/documents';

it('counts each unread conversation once without depending on pagination or loaded history', () => {
  expect(chatUnreadCount({ readState: {
    first: { turnId: 'turn-1', unread: true }, second: { turnId: 'turn-2', unread: true },
    read: { turnId: 'turn-3', unread: false },
  } })).toBe(2);
});

it('includes only private unread messages eligible for notifications', () => {
  expect(directUnreadCount({ unreadByConversation: { '': 50, alice: 3, bob: 2, muted: 6, blocked: 9 },
    mutedConversations: ['muted'], blocked: ['blocked'] })).toBe(5);
});

it('preserves the global total through pagination and search, while accepting older hosts', () => {
  const entries = sidebarEntries({ revision: 1, threads: {}, readState: {
    loaded: { turnId: 'one', unread: true }, unloaded: { turnId: 'two', unread: true },
  } }, new Set(['loaded']), value => value);
  const projection = projectDirectory(entries, value => value);
  expect(Object.keys(projection.sidebar.readState)).toEqual(['loaded']);
  expect(chatUnreadCount(projection.sidebar)).toBe(2);
  expect(chatUnreadCount({ unreadCount: 2, readState: {} })).toBe(2);
  expect(validChatDirectoryEntry({ key: '@metadata', kind: 'metadata', revision: 1 })).toBe(true);
  expect(validChatDirectoryEntry({ key: '@metadata', kind: 'metadata', revision: 1, unreadCount: -1 })).toBe(false);
});

it('replaces per-computer counts and removes disconnected owners without duplicate increments', () => {
  const chats = new ChatUnreadCounts();
  const changed = vi.fn();
  const unsubscribe = chats.subscribe(changed);
  chats.report('pc-1', 2); chats.report('pc-2', 3); chats.report('pc-1', 2);
  expect(chats.snapshot()).toBe(5);
  expect(changed).toHaveBeenCalledTimes(2);
  chats.report('pc-1', 0);
  expect(chats.snapshot()).toBe(3);
  chats.report('pc-2');
  expect(chats.snapshot()).toBe(0);
  unsubscribe();
  chats.report('pc-1', 4);
  expect(changed).toHaveBeenCalledTimes(4);
});

it('isolates accounts even when they use the same computer id', () => {
  const oldAccount = new ChatUnreadCounts();
  const newAccount = new ChatUnreadCounts();
  oldAccount.report('pc', 9); newAccount.report('pc', 2);
  oldAccount.report('pc', 12);
  expect(newAccount.snapshot()).toBe(2);
});
