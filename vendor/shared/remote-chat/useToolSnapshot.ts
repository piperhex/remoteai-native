import { useCallback, useRef, useState } from 'react';
import { sameToolSnapshot } from './sameToolSnapshot';

/** Skip dispatch altogether, including the first repeated delivery after an update or a burst of pushes. */
export function useToolSnapshot<T>(initial: T, unchanged: (current: T, next: T) => boolean = sameToolSnapshot) {
  const [snapshot, setSnapshot] = useState(initial);
  const latest = useRef(initial);
  const publish = useCallback((next: T) => {
    if (unchanged(latest.current, next)) return false;
    latest.current = next;
    setSnapshot(next);
    return true;
  }, [unchanged]);
  return [snapshot, publish] as const;
}
