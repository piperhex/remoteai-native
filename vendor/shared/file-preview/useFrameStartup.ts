import { useCallback, useEffect, useState } from 'react';

const LOAD_TIMEOUT = 15_000;
const REPLY_TIMEOUT = 2_000;
type Phase = 'loading' | 'waiting' | 'ready' | 'failed';

/** A sandbox can fire load even when WebKit refused to run its script. Require a reply from the frame. */
export function useFrameStartup(loadTimeout = LOAD_TIMEOUT) {
  const [phase, setPhase] = useState<Phase>('loading');
  useEffect(() => {
    if (phase !== 'loading' && phase !== 'waiting') return;
    const timer = window.setTimeout(() => setPhase(current => current === phase ? 'failed' : current),
      phase === 'loading' ? loadTimeout : REPLY_TIMEOUT);
    return () => window.clearTimeout(timer);
  }, [phase, loadTimeout]);
  const ready = useCallback(() => setPhase(current => current === 'failed' ? current : 'ready'), []);
  const waitForReply = () => setPhase(current => current === 'loading' ? 'waiting' : current);
  return { phase, ready, waitForReply, retry: () => setPhase('loading') };
}
