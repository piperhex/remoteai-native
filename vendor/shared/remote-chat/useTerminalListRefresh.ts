import { useEffect, useRef } from 'react';

const TERMINAL_REFRESH_MS = 2000;

/** Track tabs opened or closed by another viewer, and script completion while the panel is hidden. */
export function useTerminalListRefresh(options: {
  scope: object; enabled: boolean; refresh: (current: () => boolean) => Promise<void>;
}) {
  const latest = useRef(options.refresh);
  latest.current = options.refresh;
  useEffect(() => {
    if (!options.enabled) return;
    let pending = false;
    let active = true;
    const timer = setInterval(() => {
      if (pending) return;
      pending = true;
      // A temporary disconnect leaves the current status intact until the next successful refresh.
      void latest.current(() => active).catch(() => undefined).finally(() => { pending = false; });
    }, TERMINAL_REFRESH_MS);
    return () => { active = false; clearInterval(timer); };
  }, [options.scope, options.enabled]);
}
