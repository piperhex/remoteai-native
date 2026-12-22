import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useChatScroll } from './useChatScroll';

const hooks = vi.hoisted(() => ({ values: [] as unknown[], slot: 0, effects: [] as (() => void)[],
  cleanups: [] as (() => void)[], attached: { current: true }, setFollowing: vi.fn(), finishLoadingOlder: vi.fn() }));
vi.mock('react', () => ({
  useRef: <T>(current: T) => {
    const slot = hooks.slot++;
    if (!(slot in hooks.values)) hooks.values[slot] = { current };
    return hooks.values[slot];
  },
  useState: <T>(initial: T) => {
    const slot = hooks.slot++;
    if (!(slot in hooks.values)) hooks.values[slot] = initial;
    return [hooks.values[slot], (next: T | ((previous: T) => T)) => {
      hooks.values[slot] = typeof next === 'function'
        ? (next as (previous: T) => T)(hooks.values[slot] as T) : next;
    }];
  },
  useCallback: <T>(callback: T) => callback,
  useEffect: (effect: () => (() => void) | void) => { hooks.effects.push(() => {
    const cleanup = effect();
    if (cleanup) hooks.cleanups.push(cleanup);
  }); },
}));
vi.mock('./useNativeChatScroll', () => ({ useNativeChatScroll: () => ({
  available: true, attached: hooks.attached, attach: vi.fn(),
  setFollowing: hooks.setFollowing, finishLoadingOlder: hooks.finishLoadingOlder,
}) }));

type Scroll = ReturnType<typeof useChatScroll>;
const VIEWPORT_HEIGHT = 720;
const FIRST_CONTENT_HEIGHT = 10_832;
const FINAL_CONTENT_HEIGHT = 11_074;
const NATIVE_FRAME_INTERVAL_MS = 17;
const FINAL_LAYOUT_DELAY_MS = 21;
const frames = new Map<number, FrameRequestCallback>();
let nextFrame = 0;

beforeEach(() => {
  hooks.values = []; hooks.slot = 0; hooks.effects = []; hooks.cleanups = [];
  hooks.attached.current = true;
  hooks.setFollowing.mockClear();
  hooks.finishLoadingOlder.mockClear();
  frames.clear(); nextFrame = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++nextFrame, callback); return nextFrame;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
});
afterEach(() => { hooks.cleanups.forEach(cleanup => cleanup()); vi.unstubAllGlobals(); });

function render(options: Omit<Parameters<typeof useChatScroll>[0], 'bottomPadding'> = { latestItemId: 'last' }) {
  hooks.slot = 0;
  const scroll = useChatScroll<{ id: string }>({ ...options, bottomPadding: 16 });
  hooks.effects.splice(0).forEach(effect => effect());
  return scroll;
}

function flushFrames() {
  const pending = [...frames.values()];
  frames.clear();
  pending.forEach(callback => callback(0));
}

function layout(scroll: Scroll, height: number) {
  scroll.onLayout({ nativeEvent: { layout: { height: VIEWPORT_HEIGHT } } } as Parameters<Scroll['onLayout']>[0]);
  scroll.onContentSizeChange(393, height);
}

function scrollEvent(height: number, remaining = 0, viewport = VIEWPORT_HEIGHT): Parameters<Scroll['onScroll']>[0] {
  return { nativeEvent: { contentOffset: { y: height - viewport - remaining }, contentSize: { height },
    layoutMeasurement: { height: viewport } } } as Parameters<Scroll['onScroll']>[0];
}

function visibleTail(scroll: Scroll) {
  scroll.onItemLayout('last');
  scroll.onViewableItemsChanged({
    viewableItems: [{ item: { id: 'last' }, key: 'last', index: 15, isViewable: true }],
  });
}

it('reveals long history after two native bottom adjustments within the normal throttle interval', () => {
  const scroll = render();
  layout(scroll, FIRST_CONTENT_HEIGHT);
  scroll.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT));
  scroll.onContentSizeChange(393, FINAL_CONTENT_HEIGHT);
  visibleTail(scroll);
  flushFrames();
  expect(render().initializing).toBe(true);
  // Android drops, rather than defers, a scroll event that arrives inside this throttle window.
  const nativeDropsFinalOffset = scroll.scrollEventThrottle
    >= Math.max(NATIVE_FRAME_INTERVAL_MS, FINAL_LAYOUT_DELAY_MS);
  if (!nativeDropsFinalOffset) scroll.onScroll(scrollEvent(FINAL_CONTENT_HEIGHT));
  flushFrames();
  const ready = render();
  expect(ready.initializing).toBe(false);
  expect(ready.scrollEventThrottle).toBe(100);
});

it('keeps the old viewport mounted while the first folded page is prepended', () => {
  const live = render();
  layout(live, FINAL_CONTENT_HEIGHT);
  live.onScroll(scrollEvent(FINAL_CONTENT_HEIGHT));
  visibleTail(live);
  flushFrames();
  const ready = render();
  const page = { threadId: 'dense', count: 200, durationMs: 150, completedAt: 1 };
  // On Android the incoming page added 14 rows above the original 22. An estimated tail spacer
  // clamped the offset to 1900 instead of 2960 before the next batch could render.
  const reading = render({ latestItemId: 'last', hasNewer: true, historyLoad: page });
  expect(ready.initialNumToRender).toBe(10);
  expect(reading.initialNumToRender).toBeGreaterThanOrEqual(14 + 22);
  expect(reading.initialNumToRender).toBeLessThan(page.count);
  expect(render({ loadingMore: true }).scrollEventThrottle).toBeLessThan(NATIVE_FRAME_INTERVAL_MS);
  expect(render({ hasNewer: true, loading: true }).scrollEventThrottle).toBeLessThan(NATIVE_FRAME_INTERVAL_MS);
  expect(render().initialNumToRender).toBe(ready.initialNumToRender);
});

function touch(x: number, y: number, touches = 1): Parameters<Scroll['onTouchStart']>[0] {
  return { nativeEvent: { pageX: x, pageY: y, touches: Array(touches).fill({}) } } as
    Parameters<Scroll['onTouchStart']>[0];
}

it('loads short history once per downward pull without requiring a refresh control', async () => {
  const loadOlder = vi.fn(async () => {});
  const scroll = render({ latestItemId: 'last', loadOlder, hasMore: true });
  scroll.onTouchStart(touch(20, 20));
  scroll.onTouchMove(touch(20, 45));
  expect(loadOlder).not.toHaveBeenCalled();
  scroll.onTouchMove(touch(20, 90));
  await Promise.resolve();
  scroll.onTouchMove(touch(20, 180));
  scroll.onTouchEnd();
  expect(loadOlder).toHaveBeenCalledOnce();
});

it('ignores sideways, upward, cancelled, multitouch and non-top pulls', () => {
  const loadOlder = vi.fn(async () => {});
  const scroll = render({ latestItemId: 'last', loadOlder, hasMore: true });
  for (const move of [touch(100, 100), touch(20, 10), touch(20, 100, 2)]) {
    scroll.onTouchStart(touch(20, 20));
    scroll.onTouchMove(move);
    scroll.onTouchEnd();
  }
  scroll.onTouchStart(touch(20, 20));
  scroll.onTouchCancel();
  scroll.onTouchMove(touch(20, 100));
  scroll.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT));
  scroll.onTouchStart(touch(20, 20));
  scroll.onTouchMove(touch(20, 100));
  expect(loadOlder).not.toHaveBeenCalled();
});

it('prevents overlapping pulls and still loads when scrolling lands exactly at the top', async () => {
  let finish!: () => void;
  const loadOlder = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  const scroll = render({ latestItemId: 'last', loadOlder, hasMore: true });
  scroll.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT));
  scroll.onScrollBeginDrag();
  scroll.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT, FIRST_CONTENT_HEIGHT - VIEWPORT_HEIGHT));
  expect(loadOlder).toHaveBeenCalledOnce();
  scroll.onTouchStart(touch(20, 20));
  scroll.onTouchMove(touch(20, 100));
  expect(loadOlder).toHaveBeenCalledOnce();
  finish();
  await Promise.resolve();
});

it.each(['onScrollEndDrag', 'onMomentumScrollEnd'] as const)(
  'loads at the top on %s even if Android cancels touches and drops the last scroll event', async (finish) => {
    const loadOlder = vi.fn(async () => {});
    const scroll = render({ latestItemId: 'last', loadOlder, hasMore: true });
    scroll.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT, FIRST_CONTENT_HEIGHT - VIEWPORT_HEIGHT - 120));
    scroll.onTouchStart(touch(20, 20));
    scroll.onScrollBeginDrag();
    scroll.onTouchCancel();
    scroll[finish](scrollEvent(FIRST_CONTENT_HEIGHT, FIRST_CONTENT_HEIGHT - VIEWPORT_HEIGHT));
    expect(loadOlder).toHaveBeenCalledOnce();
    await Promise.resolve();
    expect(render().preservePosition).toBe(true);
  },
);

it('loads on a native drag at the top after touch cancellation', () => {
  const loadOlder = vi.fn(async () => {});
  const scroll = render({ latestItemId: 'last', loadOlder, hasMore: true });
  scroll.onTouchStart(touch(20, 20));
  scroll.onScrollBeginDrag();
  scroll.onTouchCancel();
  scroll.onScrollEndDrag(scrollEvent(FIRST_CONTENT_HEIGHT, FIRST_CONTENT_HEIGHT - VIEWPORT_HEIGHT));
  expect(loadOlder).toHaveBeenCalledOnce();
});

it('prefetches newer records on a downward scroll and never follows the end of a partial page', async () => {
  hooks.attached.current = false;
  let finish!: () => void;
  const loadNewer = vi.fn(() => new Promise<void>(done => { finish = done; }));
  const onHistoryScroll = vi.fn();
  const options = { latestItemId: 'earlier', hasNewer: true, loadNewer, showLatest: vi.fn(), onHistoryScroll };
  const scroll = render(options);
  layout(scroll, FIRST_CONTENT_HEIGHT);
  scroll.onViewableItemsChanged({ viewableItems: ['first', 'last'].map((id, index) =>
    ({ item: { id }, key: id, isViewable: true, index })) });
  scroll.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT, 500));
  expect(onHistoryScroll).not.toHaveBeenCalled();
  expect(loadNewer).not.toHaveBeenCalled();
  scroll.onScrollBeginDrag();
  scroll.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT, 360));
  expect(loadNewer).toHaveBeenCalledWith('first', false);
  scroll.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT));
  scroll.onScrollEndDrag(scrollEvent(FIRST_CONTENT_HEIGHT, 90));
  expect(onHistoryScroll).toHaveBeenLastCalledWith(-90);
  expect(loadNewer).toHaveBeenCalledOnce();
  expect(render(options).preservePosition).toBe(true);
  expect(options.showLatest).not.toHaveBeenCalled();
  finish();
  await Promise.resolve();
  expect(hooks.setFollowing).toHaveBeenCalledWith(false);
  expect(hooks.finishLoadingOlder).not.toHaveBeenCalled();
  const live = render({ ...options, hasNewer: false, latestItemId: 'last' });
  live.onContentSizeChange(393, FINAL_CONTENT_HEIGHT);
  live.onMomentumScrollEnd(scrollEvent(FIRST_CONTENT_HEIGHT, 30));
  expect(hooks.setFollowing).not.toHaveBeenCalledWith(true);
  live.onScrollBeginDrag();
  live.onScrollEndDrag(scrollEvent(FINAL_CONTENT_HEIGHT));
  expect(options.showLatest).toHaveBeenCalledOnce();
  expect(hooks.setFollowing).toHaveBeenLastCalledWith(true);
});

it('loads newer records after a cancelled touch and throttled final scroll event', () => {
  const loadNewer = vi.fn(async () => {});
  const scroll = render({ hasNewer: true, loadNewer });
  scroll.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT, 500));
  scroll.onScrollBeginDrag();
  scroll.onTouchCancel();
  scroll.onScrollEndDrag(scrollEvent(FIRST_CONTENT_HEIGHT));
  expect(loadNewer).toHaveBeenCalledOnce();
});

it('ignores the old drag and list restoration events after a backward page replacement', async () => {
  const loadOlder = vi.fn(async () => {});
  const loadNewer = vi.fn(async () => {});
  const options = { hasMore: true, loadOlder, latestItemId: 'last', threadId: 'dense' };
  const scroll = render(options);
  layout(scroll, FIRST_CONTENT_HEIGHT);
  scroll.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT, 500));
  scroll.onScrollBeginDrag();
  const top = scrollEvent(FIRST_CONTENT_HEIGHT, FIRST_CONTENT_HEIGHT - VIEWPORT_HEIGHT);
  scroll.onScroll(top);
  await Promise.resolve();
  const next = render({ ...options, hasMessages: true, hasNewer: true, loadNewer, latestItemId: 'earlier',
    historyLoad: { threadId: 'dense', count: 200, durationMs: 100, completedAt: 1 } });
  next.onScrollEndDrag(top);
  next.onMomentumScrollBegin();
  next.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT));
  next.onMomentumScrollEnd(scrollEvent(FIRST_CONTENT_HEIGHT));
  expect(loadOlder).toHaveBeenCalledOnce();
  expect(loadNewer).not.toHaveBeenCalled();
  next.onScrollBeginDrag();
  next.onScroll(top);
  expect(loadOlder).toHaveBeenCalledTimes(2);
});

it('supports an upward swipe at the bottom even when there is no scroll range', () => {
  const loadNewer = vi.fn(async () => {});
  const loadOlder = vi.fn(async () => {});
  const scroll = render({ hasNewer: true, hasMore: true, loadNewer, loadOlder });
  layout(scroll, VIEWPORT_HEIGHT);
  scroll.onTouchStart(touch(20, 160));
  scroll.onTouchMove(touch(20, 70));
  scroll.onTouchMove(touch(20, 20));
  scroll.onTouchEnd();
  expect(loadNewer).toHaveBeenCalledOnce();
  expect(loadOlder).not.toHaveBeenCalled();
});

it('resumes following when the visible live tail stays in place after releasing the overlap', () => {
  const loadNewer = vi.fn(async () => {});
  const showLatest = vi.fn();
  const scroll = render({ latestItemId: 'last', hasNewer: true, loadNewer, showLatest });
  layout(scroll, FIRST_CONTENT_HEIGHT);
  visibleTail(scroll);
  scroll.onScrollBeginDrag();
  scroll.onScrollEndDrag(scrollEvent(FIRST_CONTENT_HEIGHT));
  expect(loadNewer).toHaveBeenCalledWith('last', true);
  render({ latestItemId: 'last', hasNewer: false, showLatest });
  expect(hooks.setFollowing).toHaveBeenLastCalledWith(true);
  expect(showLatest).toHaveBeenCalledOnce();
});

it.each([true, false])('resumes following only if the final page still fits after a swipe (%s)', fits => {
  const showLatest = vi.fn();
  const scroll = render({ latestItemId: 'earlier', hasNewer: true, loadNewer: async () => {}, showLatest });
  layout(scroll, VIEWPORT_HEIGHT / 2);
  scroll.onTouchStart(touch(20, 160));
  scroll.onTouchMove(touch(20, 70));
  scroll.onTouchEnd();
  expect(hooks.setFollowing).toHaveBeenLastCalledWith(false);
  const next = render({ latestItemId: 'last', hasNewer: false, showLatest });
  flushFrames();
  expect(showLatest).not.toHaveBeenCalled();
  layout(next, fits ? VIEWPORT_HEIGHT : FIRST_CONTENT_HEIGHT);
  visibleTail(next);
  flushFrames();
  expect(hooks.setFollowing).toHaveBeenLastCalledWith(fits);
  expect(showLatest).toHaveBeenCalledTimes(fits ? 1 : 0);
});

it.each(['folded', 'changed', 'fits'])('chains a forward read only for folded pages (%s)', async mode => {
  const loadNewer = vi.fn(async () => {});
  const options = { hasNewer: true, loadNewer, latestItemId: 'last', historyEndId: 'old-end' };
  const scroll = render(options);
  layout(scroll, FIRST_CONTENT_HEIGHT);
  scroll.onScrollBeginDrag();
  scroll.onScrollEndDrag(scrollEvent(FIRST_CONTENT_HEIGHT));
  await new Promise(resolve => setTimeout(resolve, 0));
  // The next batch may have the same height and share a folded header. The old offset alone is inconclusive.
  const next = render({ ...options, historyEndId: 'new-end', latestItemId: mode === 'changed' ? 'new' : 'last',
    hasMessages: mode === 'fits' });
  if (mode === 'fits') layout(next, VIEWPORT_HEIGHT);
  visibleTail(next);
  flushFrames();
  flushFrames();
  expect(loadNewer).toHaveBeenCalledTimes(mode === 'folded' ? 2 : 1);
});

it('ignores momentum from the old page until the reading position is restored', async () => {
  const loadNewer = vi.fn(async () => {});
  const options = { hasNewer: true, loadNewer, latestItemId: 'reply-49' };
  const scroll = render(options);
  layout(scroll, FIRST_CONTENT_HEIGHT);
  scroll.onScrollBeginDrag();
  scroll.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT, 280));
  scroll.onScrollEndDrag(scrollEvent(FIRST_CONTENT_HEIGHT, 120));
  scroll.onMomentumScrollBegin();
  await new Promise(resolve => setTimeout(resolve, 0));
  const next = render({ ...options, latestItemId: 'reply-59' });
  next.onViewableItemsChanged({ viewableItems: [
    { item: { id: 'reply-59' }, key: 'reply-59', index: 19, isViewable: true },
  ] });
  next.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT, 70));
  flushFrames();
  flushFrames();
  next.onMomentumScrollEnd(scrollEvent(FIRST_CONTENT_HEIGHT, 1900));
  expect(loadNewer).toHaveBeenCalledOnce();
  next.onScrollBeginDrag();
  next.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT, 300));
  expect(loadNewer).toHaveBeenCalledTimes(2);
});

it.each([{ hasMore: false }, { hasMore: true, loadingMore: true }, { hasMore: true, loading: true }])(
  'does not request unavailable or already loading history: %j', async (options) => {
    const loadOlder = vi.fn(async () => {});
    const scroll = render({ latestItemId: 'last', loadOlder, ...options });
    scroll.onTouchStart(touch(20, 20));
    scroll.onTouchMove(touch(20, 100));
    await scroll.more();
    expect(loadOlder).not.toHaveBeenCalled();
  },
);

it.each([400, 720])('prefetches within half of a %i pixel viewport only when reading toward the top', (viewport) => {
  const loadOlder = vi.fn(async () => {});
  const scroll = render({ latestItemId: 'last', loadOlder, hasMore: true });
  const at = (offset: number) => scrollEvent(FIRST_CONTENT_HEIGHT, FIRST_CONTENT_HEIGHT - viewport - offset, viewport);
  scroll.onScroll(at(viewport / 2));
  expect(loadOlder).not.toHaveBeenCalled();
  scroll.onScrollBeginDrag();
  scroll.onScroll(at(viewport / 2 + 1));
  expect(loadOlder).not.toHaveBeenCalled();
  scroll.onScroll(at(viewport / 2));
  expect(loadOlder).toHaveBeenCalledOnce();
  scroll.onScroll(at(0));
  scroll.onScrollEndDrag(at(0));
  expect(loadOlder).toHaveBeenCalledOnce();
});

it('keeps initial events unthrottled until the real latest cell replaces the virtualization spacer', () => {
  const scroll = render();
  layout(scroll, FINAL_CONTENT_HEIGHT);
  scroll.onScroll(scrollEvent(FINAL_CONTENT_HEIGHT));
  scroll.onItemLayout('last');
  flushFrames();
  expect(render().initializing).toBe(true);
  expect(render().scrollEventThrottle).toBeLessThan(NATIVE_FRAME_INTERVAL_MS);
  visibleTail(scroll);
  flushFrames();
  expect(render().initializing).toBe(false);
});

it('waits for the first history response even when early content is already positioned', () => {
  render({ loading: true });
  const scroll = render({ latestItemId: 'last', loading: true });
  layout(scroll, FINAL_CONTENT_HEIGHT);
  visibleTail(scroll);
  scroll.onScroll(scrollEvent(FINAL_CONTENT_HEIGHT));
  flushFrames();
  expect(render({ latestItemId: 'last', loading: true }).initializing).toBe(true);
  render({ latestItemId: 'last', loading: false });
  flushFrames();
  expect(render().initializing).toBe(false);
});

it('cancels pending presentation frames when leaving the conversation', () => {
  render();
  expect(frames.size).toBeGreaterThan(0);
  hooks.cleanups.forEach(cleanup => cleanup());
  expect(frames.size).toBe(0);
});

it.each([400, 720])('shows the bottom shortcut only beyond 50 percent of a %i pixel viewport', (viewport) => {
  const scroll = render();
  layout(scroll, FINAL_CONTENT_HEIGHT);
  scroll.onScrollBeginDrag();
  const threshold = viewport * 0.5;
  for (const [remaining, visible] of [[threshold + 1, true], [threshold, false], [0, false]] as const) {
    scroll.onScroll(scrollEvent(FINAL_CONTENT_HEIGHT, remaining, viewport));
    expect(render().showScrollToBottom).toBe(visible);
  }
});

it.each(['onScrollEndDrag', 'onMomentumScrollEnd'] as const)(
  'hides the bottom shortcut on %s when the last scroll event was dropped', (finish) => {
    const scroll = render();
    layout(scroll, FINAL_CONTENT_HEIGHT);
    scroll.onScrollBeginDrag();
    scroll.onScroll(scrollEvent(FINAL_CONTENT_HEIGHT, VIEWPORT_HEIGHT));
    expect(render().showScrollToBottom).toBe(true);
    scroll[finish](scrollEvent(FINAL_CONTENT_HEIGHT));
    expect(render().showScrollToBottom).toBe(false);
  },
);

it('uses content and viewport measurements from the final native event instead of stale layouts', () => {
  const scroll = render();
  layout(scroll, FINAL_CONTENT_HEIGHT);
  scroll.onScrollBeginDrag();
  scroll.onScroll(scrollEvent(FINAL_CONTENT_HEIGHT, VIEWPORT_HEIGHT));
  // A collapsed activity group can update the native scroll range before onContentSizeChange arrives.
  scroll.onMomentumScrollEnd(scrollEvent(FIRST_CONTENT_HEIGHT, 300, 600));
  expect(render().showScrollToBottom).toBe(false);
  scroll.onScrollBeginDrag();
  scroll.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT, 301, 600));
  expect(render().showScrollToBottom).toBe(true);
});

it('refreshes the shortcut when content or viewport height changes while reading earlier messages', () => {
  const scroll = render();
  layout(scroll, FINAL_CONTENT_HEIGHT);
  scroll.onScrollBeginDrag();
  scroll.onScroll(scrollEvent(FINAL_CONTENT_HEIGHT, 400));
  scroll.onScrollEndDrag(scrollEvent(FINAL_CONTENT_HEIGHT, 400));
  expect(render().showScrollToBottom).toBe(true);
  scroll.onContentSizeChange(393, FINAL_CONTENT_HEIGHT - 100);
  expect(render().showScrollToBottom).toBe(false);
  scroll.onContentSizeChange(393, FINAL_CONTENT_HEIGHT);
  expect(render().showScrollToBottom).toBe(true);
  scroll.onLayout({ nativeEvent: { layout: { height: 800 } } } as Parameters<Scroll['onLayout']>[0]);
  expect(render().showScrollToBottom).toBe(false);
});

it.each([true, false])('keeps the shortcut hidden while following growing content (native: %s)', (attached) => {
  hooks.attached.current = attached;
  const scroll = render();
  layout(scroll, FIRST_CONTENT_HEIGHT);
  scroll.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT));
  scroll.onContentSizeChange(393, FINAL_CONTENT_HEIGHT);
  expect(render().showScrollToBottom).toBe(false);
  scroll.onScroll(scrollEvent(FINAL_CONTENT_HEIGHT));
  expect(render().showScrollToBottom).toBe(false);
});

it.each(['onScrollEndDrag', 'onMomentumScrollEnd'] as const)(
  'keeps a small upward scroll paused after %s and subsequent layout updates', (finish) => {
    hooks.attached.current = false;
    const scroll = render();
    const scrollToOffset = vi.fn();
    scroll.list.current = { scrollToOffset } as unknown as NonNullable<typeof scroll.list.current>;
    layout(scroll, FIRST_CONTENT_HEIGHT);
    scroll.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT));
    flushFrames();
    scrollToOffset.mockClear();
    scroll.onScrollBeginDrag();
    scroll.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT, 50));
    scroll[finish](scrollEvent(FIRST_CONTENT_HEIGHT, 50));
    scroll.onContentSizeChange(393, FINAL_CONTENT_HEIGHT);
    flushFrames();
    expect(scrollToOffset).not.toHaveBeenCalled();
  },
);

it('uses an upward final offset when the last drag event was dropped', () => {
  hooks.attached.current = false;
  const scroll = render();
  const scrollToOffset = vi.fn();
  scroll.list.current = { scrollToOffset } as unknown as NonNullable<typeof scroll.list.current>;
  layout(scroll, FIRST_CONTENT_HEIGHT);
  scroll.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT));
  flushFrames();
  scrollToOffset.mockClear();
  scroll.onScrollBeginDrag();
  scroll.onScrollEndDrag(scrollEvent(FIRST_CONTENT_HEIGHT, 50));
  scroll.onMomentumScrollBegin();
  scroll.onMomentumScrollEnd(scrollEvent(FIRST_CONTENT_HEIGHT, 50));
  scroll.onContentSizeChange(393, FINAL_CONTENT_HEIGHT);
  flushFrames();
  expect(scrollToOffset).not.toHaveBeenCalled();
});

it('resumes following when the reader scrolls downward near the bottom', () => {
  hooks.attached.current = false;
  const scroll = render();
  const scrollToOffset = vi.fn();
  scroll.list.current = { scrollToOffset } as unknown as NonNullable<typeof scroll.list.current>;
  layout(scroll, FIRST_CONTENT_HEIGHT);
  scroll.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT));
  flushFrames();
  scrollToOffset.mockClear();
  scroll.onScrollBeginDrag();
  scroll.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT, 80));
  scroll.onScrollEndDrag(scrollEvent(FIRST_CONTENT_HEIGHT, 80));
  scroll.onScrollBeginDrag();
  scroll.onScroll(scrollEvent(FIRST_CONTENT_HEIGHT, 30));
  scroll.onScrollEndDrag(scrollEvent(FIRST_CONTENT_HEIGHT, 30));
  scroll.onContentSizeChange(393, FINAL_CONTENT_HEIGHT);
  flushFrames();
  expect(scrollToOffset).toHaveBeenCalledWith({ offset: FINAL_CONTENT_HEIGHT - VIEWPORT_HEIGHT, animated: false });
});
