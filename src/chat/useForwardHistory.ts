import { useCallback, useEffect, useRef } from 'react';
import { useNewerHistory } from '../../vendor/shared/chat/useNewerHistory';

interface Options {
  threadId?: string;
  latestItemId?: string;
  historyEndId?: string;
  loading: boolean;
  hasNewer?: boolean;
  hasMessages?: boolean;
  loadNewer?: () => Promise<void>;
  nearEnd: () => boolean;
  fits: () => boolean;
  tailVisible: () => boolean;
  pause: () => void;
  resume: () => void;
}

/** Keep the native follower paused while FlatList replaces the previous page and restores the reading position. */
export function useForwardHistory(options: Options) {
  const { threadId, latestItemId, historyEndId, loading, hasNewer, loadNewer } = options;
  const current = useRef(options);
  current.current = options;
  const requestedTail = useRef<string | undefined>(undefined);
  const waitingForLive = useRef(false);
  const pageChanged = () => requestedTail.current !== undefined && requestedTail.current !== latestItemId;
  // During a fling the offset and viewable indices can still describe the previous page.
  // Only chain another page within this drag if it stayed folded or the list cannot scroll at all.
  const nearEnd = () => (!pageChanged() || options.fits()) && options.nearEnd();
  const newer = useNewerHistory({
    threadId, latestItemId: historyEndId ?? latestItemId, loading, nearEnd, hasMessages: options.hasMessages,
    pause: () => {
      requestedTail.current = latestItemId;
      waitingForLive.current = true;
      options.pause();
    },
    loadNewer: hasNewer ? loadNewer : undefined,
  });
  const beginDrag = () => { requestedTail.current = undefined; };
  const reset = () => {
    newer.cancel();
    waitingForLive.current = false;
    requestedTail.current = undefined;
  };
  const resume = useCallback(() => {
    if (!waitingForLive.current) return false;
    waitingForLive.current = false;
    current.current.resume();
    return true;
  }, []);
  // A short page or an already visible live tail has no further drag event to resume following.
  const checkShortPage = useCallback(() => {
    const next = current.current;
    if (!waitingForLive.current || next.hasNewer || next.loading || !next.tailVisible()) return;
    if (next.fits() || requestedTail.current === next.latestItemId) resume();
  }, [resume]);
  useEffect(checkShortPage, [hasNewer, loading, latestItemId, checkShortPage]);
  return { ...newer, nearEnd, beginDrag, reset, pageChanged, resume, checkShortPage };
}
