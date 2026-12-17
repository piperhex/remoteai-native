// @vitest-environment jsdom
import React, { act, type ComponentProps, type PropsWithChildren } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { locateMail, type LocatedMailSummary } from '../../vendor/shared/mailbox/client';
import { MailRows } from './MailRows';
import type { MailPositions } from './useMailPosition';

type VisibleRows = { viewableItems: { index: number }[] };
let reportVisible: (rows: VisibleRows) => void;
let reachEnd: (() => void) | undefined;
let reportScroll: (event: object) => void;
let initialIndex: number | undefined;
let reportSize: (width: number, height: number) => void;
let failScroll: (info: { index: number; averageItemLength: number }) => void;
let beginDrag: () => void;
const scrollToIndex = vi.fn();
const scrollToOffset = vi.fn();
const scrollToEnd = vi.fn();
vi.mock('react-native', () => ({
  View: ({ children }: PropsWithChildren) => children,
  Animated: { Value: class {}, event: (_: unknown, options: { listener: typeof reportScroll }) => {
    reportScroll = options.listener;
    return options.listener;
  },
    FlatList: ({ ref, onViewableItemsChanged, onEndReached, initialScrollIndex, onScrollToIndexFailed,
      onScrollBeginDrag, onContentSizeChange }: {
      ref: React.Ref<{ scrollToIndex: typeof scrollToIndex; scrollToOffset: typeof scrollToOffset }>;
      initialScrollIndex?: number; onScrollToIndexFailed: typeof failScroll; onScrollBeginDrag: typeof beginDrag;
      onContentSizeChange: typeof reportSize;
      onViewableItemsChanged: typeof reportVisible; onEndReached?: () => void;
    }) => {
      React.useImperativeHandle(ref, () => ({ scrollToIndex, scrollToOffset, scrollToEnd }));
      initialIndex = initialScrollIndex;
      reportSize = onContentSizeChange;
      failScroll = onScrollToIndexFailed;
      beginDrag = onScrollBeginDrag;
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
  const setVisibleRange = vi.fn();
  const page = { messages: messages.slice(0, 60), next: '60', more, busy: false, error: '' as const, setVisibleRange };
  const render = (state: ComponentProps<typeof MailRows>['state'], active = true) => act(() => root.render(
    <MailRows state={state} active={active} renderRow={() => <></>} footer={<></>} empty={null} />));
  const scrollTo = (index: number) => act(() => reportVisible({ viewableItems: [{ index }] }));
  try {
    await render(page);
    await scrollTo(32);
    expect(setVisibleRange).toHaveBeenLastCalledWith(32, 33);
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
    expect(setVisibleRange).toHaveBeenLastCalledWith(0, 0);
    expect(reachEnd).toBeUndefined();
    expect(more).toHaveBeenCalledTimes(1);
    await render(page);
    expect(setVisibleRange).toHaveBeenLastCalledWith(59, 60);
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
    expect(setVisibleRange).toHaveBeenLastCalledWith(0, 0);
    vi.unstubAllGlobals();
  }
});

function positionFixture() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('React', React);
  scrollToIndex.mockReset();
  scrollToOffset.mockReset();
  scrollToEnd.mockReset();
  const positions: MailPositions = new Map();
  const root = createRoot(document.createElement('div'));
  const rows = (folder: string): LocatedMailSummary[] => Array.from({ length: 120 }, (_, i) =>
    locateMail({ id: '1.' + i, subject: '', from: '', date: '', unread: true }, 'one', folder));
  const inbox = rows('INBOX');
  const sent = rows('Sent');
  const more = vi.fn(async () => true);
  const setVisibleRange = vi.fn();
  const render = (messages = inbox, readerKey?: string, query = '') => {
    const scope = JSON.stringify(['one', messages[0].folderId, query]);
    const state = { messages, next: 'more', more, busy: false, error: '' as const, setVisibleRange };
    return act(() => root.render(
      <MailRows key={scope} scope={scope} positions={positions} state={state} active={!readerKey}
        readerKey={readerKey} renderRow={() => <></>} footer={<></>} empty={null} />));
  };
  const visible = (...indices: number[]) => act(() => reportVisible({
    viewableItems: indices.map(index => ({ index })),
  }));
  const dispose = async () => {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  };
  return { inbox, sent, render, visible, more, setVisibleRange, dispose };
}

it('restores a folder by message key after new arrivals without replaying on pagination or read receipts', async () => {
  const { inbox, sent, render, visible, dispose } = positionFixture();
  try {
    await render();
    await visible(58, 59, 60);
    await render(sent);
    expect(initialIndex).toBeUndefined();
    await visible(25, 26);
    const updated = [{ ...inbox[0], id: '2', key: 'new' }, ...inbox];
    await render(updated);
    expect(initialIndex).toBe(59);
    await visible(59, 60, 61);
    await render([...updated.map(item => ({ ...item, unread: false })), { ...inbox[0], key: 'older' }]);
    expect(scrollToIndex).not.toHaveBeenCalled();
    await render(sent);
    expect(initialIndex).toBe(25);
    await render(inbox, undefined, 'query');
    expect(initialIndex).toBeUndefined();
    await render(inbox.map(item => ({ ...item, source: 'rebound' })));
    expect(initialIndex).toBeUndefined();
  } finally { await dispose(); }
});

it('only reveals the read message if a resized viewport no longer shows it', async () => {
  const { inbox, render, visible, setVisibleRange, more, dispose } = positionFixture();
  try {
    await render();
    await visible(20, 21, 22, 23, 24);
    await render(inbox, inbox[24].key);
    await render();
    expect(scrollToIndex).not.toHaveBeenCalled();
    await render(inbox, inbox[24].key);
    await visible(20, 21, 22);
    const updated = [{ ...inbox[0], key: 'new' }, ...inbox];
    await render(updated);
    expect(scrollToIndex).toHaveBeenCalledExactlyOnceWith({ index: 25, viewPosition: 0.5, animated: false });
    expect(setVisibleRange).toHaveBeenLastCalledWith(0, 0);
    await visible(24, 25, 26);
    expect(setVisibleRange).toHaveBeenLastCalledWith(24, 27);
    await render(updated.map(item => ({ ...item, unread: false })));
    expect(scrollToIndex).toHaveBeenCalledTimes(1);
    expect(more).not.toHaveBeenCalled();
  } finally { await dispose(); }
});

it('retries an unmeasured row without paging and cancels the retry on drag or unmount', async () => {
  vi.useFakeTimers();
  const { inbox, sent, render, visible, more, dispose } = positionFixture();
  const fail = () => failScroll({ index: 61, averageItemLength: 80 });
  try {
    await render();
    await visible(61, 62);
    await render(sent);
    await render(inbox);
    fail();
    reachEnd?.();
    expect(scrollToOffset).toHaveBeenCalledExactlyOnceWith({ offset: 4880, animated: false });
    expect(more).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(scrollToIndex).toHaveBeenCalledExactlyOnceWith({ index: 61, viewPosition: 0, animated: false });
    fail();
    beginDrag();
    await act(() => vi.runAllTimersAsync());
    expect(scrollToIndex).toHaveBeenCalledTimes(1);
    await visible(61, 62);
    await render(sent);
    await render(inbox);
    fail();
    await render(sent);
    await act(() => vi.runAllTimersAsync());
    expect(scrollToIndex).toHaveBeenCalledTimes(1);
  } finally {
    await dispose();
    vi.useRealTimers();
  }
});

it('does not block paging indefinitely if native scrolling stops delivering visibility events', async () => {
  vi.useFakeTimers();
  const { inbox, sent, render, visible, more, dispose } = positionFixture();
  try {
    await render();
    await visible(75, 76);
    await render(sent);
    await render(inbox);
    await act(() => vi.runAllTimersAsync());
    await act(() => reachEnd?.());
    expect(more).toHaveBeenCalledTimes(1);
  } finally {
    await dispose();
    vi.useRealTimers();
  }
});

it('releases the start index after layout so FlatList can measure row zero and report restored ranges', async () => {
  const { inbox, sent, render, visible, setVisibleRange, dispose } = positionFixture();
  try {
    await render();
    await visible(112, 119);
    await render(sent);
    await render(inbox);
    expect(initialIndex).toBe(112);
    await act(() => reportSize(390, 0));
    expect(initialIndex).toBe(112);
    await act(() => reportSize(390, 9600));
    expect(initialIndex).toBeUndefined();
    await visible(112, 119);
    expect(setVisibleRange).toHaveBeenLastCalledWith(112, 120);
    beginDrag();
    await visible(70, 77);
    expect(setVisibleRange).toHaveBeenLastCalledWith(70, 78);
  } finally { await dispose(); }
});

it('returns to the bottom after changing folders even when initial layout emits no visible rows', async () => {
  vi.useFakeTimers();
  const { inbox, sent, render, visible, dispose } = positionFixture();
  try {
    await render();
    await visible(113, 119);
    await render(sent);
    await render(inbox);
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(scrollToEnd).toHaveBeenCalledWith({ animated: false });
    await visible(113, 119);
    await render(sent);
    await render([...inbox, { ...inbox[0], id: '1.120', key: 'older' }]);
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(scrollToIndex).toHaveBeenCalledWith({ index: 113, viewPosition: 0, animated: false });
  } finally { await dispose(); vi.useRealTimers(); }
});

it('realigns the last row if native layout moves back to zero after reporting it visible', async () => {
  vi.useFakeTimers();
  const { inbox, sent, render, visible, setVisibleRange, dispose } = positionFixture();
  const shift = () => reportScroll({ nativeEvent: {
    contentOffset: { y: 0 }, contentSize: { height: 9600 }, layoutMeasurement: { height: 600 },
  } });
  try {
    await render();
    await visible(112, 119);
    await render(sent);
    await render(inbox);
    await visible(112, 119);
    await visible(0, 7);
    shift();
    expect(scrollToOffset).toHaveBeenCalledExactlyOnceWith({ offset: 9000, animated: false });
    expect(setVisibleRange).toHaveBeenLastCalledWith(112, 120);
    beginDrag();
    shift();
    await visible(0, 7);
    expect(scrollToOffset).toHaveBeenCalledTimes(1);
    expect(setVisibleRange).toHaveBeenLastCalledWith(0, 8);
  } finally { await dispose(); vi.useRealTimers(); }
});

it('prepares the next page sooner for a fast fling and does not overlap requests or load while hidden', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('React', React);
  const root = createRoot(document.createElement('div'));
  const messages = Array.from({ length: 30 }, (_, index) =>
    locateMail({ id: String(index), subject: '', from: '', date: '', unread: false }, 'one', 'INBOX'));
  let finish!: (success: boolean) => void;
  const more = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
  const setVisibleRange = vi.fn();
  const page = { messages, next: '30', more, busy: false, error: '' as const, setVisibleRange };
  const render = (active: boolean) => act(() => root.render(
    <MailRows state={page} active={active} renderRow={() => <></>} footer={<></>} empty={null} />));
  let now = 1000;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
  const scroll = (y: number) => reportScroll({ nativeEvent: {
    contentOffset: { y }, contentSize: { height: 2400 }, layoutMeasurement: { height: 600 },
  } });
  try {
    await render(true);
    reportVisible({ viewableItems: [{ index: 10 }, { index: 17 }] });
    expect(setVisibleRange).toHaveBeenLastCalledWith(10, 18);
    scroll(700);
    expect(more).not.toHaveBeenCalled();
    now += 50;
    scroll(820); // 980 dp from the bottom, farther than a full viewport.
    scroll(1000);
    reachEnd?.();
    expect(more).toHaveBeenCalledTimes(1);
    finish(true);
    await render(false);
    scroll(1799);
    reportVisible({ viewableItems: [{ index: 29 }] });
    expect(more).toHaveBeenCalledTimes(1);
    expect(setVisibleRange).toHaveBeenLastCalledWith(0, 0);
  } finally {
    clock.mockRestore();
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
