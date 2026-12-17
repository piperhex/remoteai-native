import { useRef } from 'react';

const PULL_DISTANCE = 60;
export interface HistoryPullPoint { x: number; y: number }

/** Recognize one outward pull at a list edge without taking over the platform's scrolling. */
export function useHistoryPull(atEdge: () => boolean, load: () => void, direction: 'down' | 'up' = 'down') {
  const start = useRef<HistoryPullPoint | undefined>(undefined);
  const begin = (point?: HistoryPullPoint) => { start.current = atEdge() ? point : undefined; };
  const clear = () => { start.current = undefined; };
  const move = (point?: HistoryPullPoint) => {
    if (!start.current) return;
    if (!point || !atEdge()) { clear(); return; }
    const dx = Math.abs(point.x - start.current.x);
    const dy = (point.y - start.current.y) * (direction === 'down' ? 1 : -1);
    if (dx > PULL_DISTANCE || dy < 0) { clear(); return; }
    if (dy < PULL_DISTANCE || dy <= dx) return;
    clear();
    load();
  };
  return { begin, move, clear };
}
