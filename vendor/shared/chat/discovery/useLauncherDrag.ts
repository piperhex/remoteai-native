import { useRef, useState } from 'react';
import { useCommittedCallback } from '../useCommittedCallback';
import type { launcherBounds, Launcher, Point } from './launcher';

const DRAG_THRESHOLD = 6;
type Bounds = ReturnType<typeof launcherBounds>;
interface Drag { start: Point; origin: Point; moved: boolean }

/** Keep pointer updates local to the button, even when the hidden chat still holds a conversation. */
export function useLauncherDrag(launcher: Launcher, bounds: Bounds) {
  const [saved, setSaved] = useState(launcher.saved);
  const position = bounds.place(saved);
  const drag = useRef<Drag | undefined>(undefined);
  const start = useCommittedCallback((point: Point) => {
    drag.current = { start: point, origin: position, moved: false };
  });
  const save = (point: Point) => {
    const next = bounds.fraction(point, saved);
    setSaved(next);
    launcher.save(next);
  };
  const move = useCommittedCallback((point: Point) => {
    const current = drag.current;
    if (!current) return false;
    const dx = point.x - current.start.x, dy = point.y - current.start.y;
    if (!current.moved && Math.hypot(dx, dy) <= DRAG_THRESHOLD) return false;
    current.moved = true;
    save({ x: current.origin.x + dx, y: current.origin.y + dy });
    return true;
  });
  const finish = useCommittedCallback((point?: Point) => {
    if (point) move(point);
    const moved = !!drag.current?.moved;
    drag.current = undefined;
    return moved;
  });
  const nudge = (delta: Point) => save({ x: position.x + delta.x, y: position.y + delta.y });
  return { position, start, move, finish, nudge };
}
