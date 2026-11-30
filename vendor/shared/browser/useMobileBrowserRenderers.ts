import { useCallback, useEffect, useState } from 'react';

const MOBILE_RENDERER_LIMIT = 5;

function recentRenderers(previous: string[], activeId: string, tabs: readonly { id: string }[]) {
  const candidates = activeId ? [activeId, ...previous.filter(id => id !== activeId)] : previous;
  const next = candidates.filter(id => tabs.some(tab => tab.id === id)).slice(0, MOBILE_RENDERER_LIMIT);
  return next.length === previous.length && next.every((id, index) => id === previous[index]) ? previous : next;
}

/** Keep the five most recently viewed pages warm, including while hidden. Restore other tabs lazily. */
export function useMobileBrowserRenderers(activeId: string, visible: boolean, tabs: readonly { id: string }[]) {
  const [recent, setRecent] = useState<string[]>([]);
  const releaseBackground = useCallback(() => {
    setRecent(visible && activeId ? [activeId] : []);
  }, [visible, activeId]);
  useEffect(() => {
    setRecent(previous => recentRenderers(previous, visible ? activeId : '', tabs));
  }, [activeId, visible, tabs]);
  return { resident: recentRenderers(recent, visible ? activeId : '', tabs), releaseBackground };
}
