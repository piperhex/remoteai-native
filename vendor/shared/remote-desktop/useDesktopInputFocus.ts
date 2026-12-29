import { useEffect, useRef, useState } from 'react';
import type { DesktopInputFocus } from './protocol';
import { desktopInputFocus } from './inputFocus';

/** The active display owns its focus subscription. Older hosts offer a single initial reading. */
export function useDesktopInputFocus(options: {
  watch?: import('./displaySession').DesktopDisplaySession['watchInputFocus'];
  active: boolean; read: () => Promise<DesktopInputFocus | null>; displayId?: string;
}) {
  const { active, displayId } = options;
  const latest = useRef(options); latest.current = options;
  const [focus, setFocus] = useState<{ displayId?: string; value: DesktopInputFocus | null }>();
  useEffect(() => {
    setFocus(undefined);
    if (!active) return;
    let stopped = false;
    const receive = (value: DesktopInputFocus | null) => {
      if (!stopped) setFocus({ displayId, value: desktopInputFocus(value) });
    };
    const fallback = () => {
      if (!stopped) void latest.current.read().then(receive, () => receive(null));
    };
    const stop = latest.current.watch?.(receive, fallback);
    if (!stop) fallback();
    return () => { stopped = true; stop?.(); };
  }, [active, displayId]);
  return active && focus?.displayId === displayId ? focus?.value ?? null : null;
}
