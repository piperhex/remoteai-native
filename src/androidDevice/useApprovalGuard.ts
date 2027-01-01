import { useEffect, useState } from 'react';

const SECOND_MS = 1000;
const ROOT_CONFIRM_MS = 5 * SECOND_MS;
const TAP_GUARD_MS = 900;
type Request = object | string;

/** Bind the delay to one visible request. A replacement must never inherit a ready button. */
export function useApprovalGuard(request: Request | undefined, kind: 'root' | 'tap') {
  const delay = kind === 'root' ? ROOT_CONFIRM_MS : TAP_GUARD_MS;
  const [timerState, setTimerState] = useState<{ request: Request; seconds: number }>();
  useEffect(() => {
    if (request === undefined) {
      setTimerState(undefined);
      return;
    }
    const deadline = performance.now() + delay;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil(deadline - performance.now()));
      setTimerState({ request, seconds: Math.ceil(remaining / SECOND_MS) });
      if (remaining > 0) timer = setTimeout(tick, remaining % SECOND_MS || SECOND_MS);
    };
    tick();
    return () => clearTimeout(timer);
  }, [request, delay]);

  const seconds = timerState && timerState.request === request ? timerState.seconds : Math.ceil(delay / SECOND_MS);
  return {
    disabled: seconds > 0,
    countdownSeconds: kind === 'root' ? seconds : undefined,
  };
}
