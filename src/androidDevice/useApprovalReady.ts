import { useEffect, useState } from 'react';

const TAP_GUARD_MS = 900;

/** A request may arrive while the user is tapping a different control. */
export function useApprovalReady(request: object | string) {
  const [ready, setReady] = useState<object | string>();
  useEffect(() => {
    const timer = setTimeout(() => setReady(request), TAP_GUARD_MS);
    return () => clearTimeout(timer);
  }, [request]);
  return ready === request;
}
