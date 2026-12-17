import { useLayoutEffect, useRef } from 'react';

interface MapSession {
  open(): () => void;
  receive(message: unknown): void;
}

/** A retained WebView announces readiness only once, possibly while another tab is visible. */
export function useMapSession(editor: MapSession, active: boolean) {
  const pendingReady = useRef(false);
  useLayoutEffect(() => {
    if (!active) return;
    const close = editor.open();
    if (pendingReady.current) {
      pendingReady.current = false;
      editor.receive({ type: 'ready' });
    }
    return close;
  }, [active, editor]);

  return (data: string) => {
    let message: unknown;
    try { message = JSON.parse(data); } catch { return; }
    if (active) editor.receive(message);
    else if (message && typeof message === 'object' && 'type' in message && message.type === 'ready') {
      pendingReady.current = true;
    }
  };
}
