// @vitest-environment jsdom
import React, { act, type ComponentProps, type PropsWithChildren } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { locateMail } from '../../vendor/shared/mailbox/client';
import { MailRows } from './MailRows';

type VisibleRows = { viewableItems: { index: number }[] };
let reportVisible: (rows: VisibleRows) => void;
let reachEnd: (() => void) | undefined;
vi.mock('react-native', () => ({
  View: ({ children }: PropsWithChildren) => children,
  Animated: { Value: class {}, event: () => undefined,
    FlatList: ({ onViewableItemsChanged, onEndReached }: {
      onViewableItemsChanged: typeof reportVisible; onEndReached?: () => void;
    }) => {
      reportVisible = onViewableItemsChanged;
      reachEnd = onEndReached;
      return null;
    } },
}));
vi.mock('../components/ScrollIndicatorThumb', () => ({ ScrollIndicatorThumb: () => null }));
vi.mock('./styles', () => ({ useMailStyles: () => ({ thumb: { color: '#888' } }) }));

it('retries the same page after returning to the list and waits for older rows to come into view', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('React', React);
  const root = createRoot(document.createElement('div'));
  const messages = Array.from({ length: 90 }, (_, index) =>
    locateMail({ id: String(index), subject: '', from: '', date: '', unread: false }, 'one', 'INBOX'));
  const more = vi.fn(async () => true);
  const page = { messages: messages.slice(0, 60), next: '60', more, busy: false, error: '' as const };
  const render = (state: ComponentProps<typeof MailRows>['state'], active = true) => act(() => root.render(
    <MailRows state={state} active={active} renderRow={() => <></>} footer={<></>} empty={null} />));
  const scrollTo = (index: number) => act(() => reportVisible({ viewableItems: [{ index }] }));
  try {
    await render(page);
    await scrollTo(32);
    expect(more).not.toHaveBeenCalled();
    // Fast flings can reach the footer before the visible row indices catch up.
    await act(() => reachEnd?.());
    expect(more).toHaveBeenCalledTimes(1);
    await render({ ...page, busy: true });
    expect(reachEnd).toBeUndefined();
    await scrollTo(59);
    await render({ ...page, error: 'client.mail.unavailable' });
    expect(reachEnd).toBeUndefined();
    await render(page, false);
    expect(reachEnd).toBeUndefined();
    expect(more).toHaveBeenCalledTimes(1);
    await render(page);
    expect(more).toHaveBeenCalledTimes(2);
    await render({ ...page, messages, next: '90' });
    expect(more).toHaveBeenCalledTimes(2);
    await scrollTo(88);
    expect(more).toHaveBeenCalledTimes(3);
    await render({ ...page, messages, next: '' });
    await scrollTo(89);
    expect(more).toHaveBeenCalledTimes(3);
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
