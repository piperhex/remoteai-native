import { useEffect, useRef } from 'react';

import type { WatchGuiTool } from './toolUpdates';
import type { TerminalInfo } from '../terminal/types';

/** Track tabs opened or closed by another viewer, and script completion while the panel is hidden. */
export function useTerminalListRefresh(options: {
  scope: object; enabled: boolean; watch?: WatchGuiTool; cwd: string; receive: (sessions: TerminalInfo[]) => void;
}) {
  const latest = useRef(options.receive);
  latest.current = options.receive;
  useEffect(() => {
    if (!options.enabled || !options.watch) return;
    // Older peers still provide the list when the panel opens or the user performs an action.
    let active = true;
    const stop = options.watch<TerminalInfo[]>({ operation: 'guiTerminalList', cwd: options.cwd },
      sessions => { if (active && Array.isArray(sessions)) latest.current(sessions); }, () => undefined);
    return () => { active = false; stop(); };
  }, [options.scope, options.enabled, options.watch, options.cwd]);
}
