import { useEffect, useState } from 'react';
import { SECOND_MS } from './turnTiming';

export function useRetrySeconds(retryAtMs?: number) {
  const [now, setNow] = useState(Date.now);
  const seconds = Math.max(0, Math.ceil(((retryAtMs ?? now) - now) / SECOND_MS));
  useEffect(() => {
    if (!retryAtMs) return;
    // A backgrounded viewer resumes from the host deadline. The engine owns automatic dispatch.
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const current = Date.now();
      setNow(current);
      const remaining = retryAtMs - current;
      if (remaining > 0) timer = setTimeout(tick, remaining % SECOND_MS || SECOND_MS);
    };
    tick();
    return () => clearTimeout(timer);
  }, [retryAtMs]);
  return seconds;
}
