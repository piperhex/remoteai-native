import { createContext, useCallback, useContext, useEffect, useRef } from 'react';

/** Page renderers and file resources share their browser's lifetime, including background tabs. */
export const BrowserMediaSuspended = createContext(false);

/** File players live in the application document. Stop a detached player before
 * releasing its URL, and keep the playback position when only closing its pane. */
export function usePreviewPlayer(inactive = false) {
  const suspended = useContext(BrowserMediaSuspended) || inactive;
  const player = useRef<HTMLMediaElement | null>(null);
  const ref = useCallback((next: HTMLMediaElement | null) => {
    const previous = player.current;
    if (previous && previous !== next && !previous.paused) previous.pause();
    player.current = next;
  }, []);
  const pause = useCallback(() => {
    const current = player.current;
    if (current && !current.paused) current.pause();
  }, []);
  useEffect(() => { if (suspended) pause(); }, [suspended, pause]);
  return { ref, 'data-file-preview-media': true, onPlay: suspended ? pause : undefined };
}
