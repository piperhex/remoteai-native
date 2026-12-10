// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useReportChatUnread, useUnreadBadge } from '../../vendor/shared/notifications/useUnreadBadge';
import type { LoungeSnapshot } from '../../vendor/shared/lounge/types';
import type { SidebarSnapshot } from '../../vendor/shared/remote-chat/sidebar';
import type { ReportChatUnread } from '../../vendor/shared/notifications/unreadBadge';

const lounge: LoungeSnapshot = { status: 'connected', unread: 13, unreadByConversation: { '': 10, peer: 3 },
  blocked: [], messages: [], contacts: [], conversation: '', directAvailable: true,
  policy: { moderator: false, mutedUntil: null }, historyRevision: 0, historyError: false };
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

function Computer({ id, sidebar, report }: { id: string; sidebar: SidebarSnapshot; report: ReportChatUnread }) {
  useReportChatUnread({ deviceId: id, sidebar, report });
  return null;
}
function Badge({ scope = 'first', state = lounge, computers = 2, unread = true, revision = 1, mailUnread = 0 }: {
  scope?: string; state?: LoungeSnapshot; computers?: number; unread?: boolean; revision?: number; mailUnread?: number;
}) {
  const badge = useUnreadBadge(scope, state, mailUnread);
  return <><output>{badge.count}</output>{Array.from({ length: computers }, (_, index) =>
    <Computer key={index} id={String(index)} report={badge.reportChatUnread}
      sidebar={{ revision, threads: {}, readState: { thread: { turnId: 'one', unread } } }} />)}</>;
}

it('sums computers and private messages, retains counts during reconnect, and follows reading and removal', async () => {
  await act(() => root.render(<Badge />));
  expect(container.textContent).toBe('5');
  await act(() => root.render(<Badge revision={-1} unread={false} />));
  expect(container.textContent).toBe('5');
  await act(() => root.render(<Badge computers={1} />));
  expect(container.textContent).toBe('4');
  await act(() => root.render(<Badge computers={1} unread={false} />));
  expect(container.textContent).toBe('3');
  await act(() => root.render(<Badge computers={1} unread={false}
    state={{ ...lounge, unreadByConversation: { '': 10, peer: 0 } }} />));
  expect(container.textContent).toBe('0');
});

it('clears old account contributions and clears sign-out immediately', async () => {
  await act(() => root.render(<Badge mailUnread={7} />));
  expect(container.textContent).toBe('12');
  await act(() => root.render(<Badge mailUnread={1} />));
  expect(container.textContent).toBe('6');
  await act(() => root.render(<Badge scope="second" computers={0}
    state={{ ...lounge, unreadByConversation: {} }} />));
  expect(container.textContent).toBe('0');
  await act(() => root.render(<Badge />));
  expect(container.textContent).toBe('5');
  await act(() => root.render(<Badge scope="" mailUnread={7} />));
  expect(container.textContent).toBe('0');
});
