import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { bookmarkMessage, EditorBookmark } from './editorBookmark';

type Reply = NonNullable<ReturnType<typeof bookmarkMessage>>;
interface Frame { layout: string; position?: EditorBookmark }
const startupTimeout = 2000;

// The parent component is keyed by the document revision. Only a change of labels or toolbar
// within that component can carry a position over. Ordinary scrolling and typing send no bookmarks.
export function useEditorReload(layout: string, active: boolean, request: (id: number) => void) {
  const [frame, setFrame] = useState<Frame>({ layout });
  const [loaded, setLoaded] = useState<Frame>();
  const ready = frame === loaded;
  const markReady = useCallback(() => setLoaded(frame), [frame]);
  const serial = useRef(0);
  const pending = useRef<((message: Reply) => void) | undefined>(undefined);
  const receive = useCallback((message: Reply) => pending.current?.(message), []);
  useLayoutEffect(() => {
    if (!active || layout === frame.layout) return;
    // Another switch while loading should carry the original position straight to the latest frame.
    if (!ready) return setFrame({ layout, position: frame.position });
    const id = ++serial.current;
    // A failed WebView must not block a change of language. An active IME can take longer.
    const timer = setTimeout(() => setFrame({ layout }), startupTimeout);
    pending.current = message => {
      if (message.request !== id) return;
      clearTimeout(timer);
      if ('composing' in message) return;
      pending.current = undefined;
      setFrame({ layout, position: message.position });
    };
    request(id);
    return () => {
      clearTimeout(timer);
      pending.current = undefined;
    };
  }, [layout, active, frame, request, ready]);
  return { frame, receive, ready, markReady };
}
