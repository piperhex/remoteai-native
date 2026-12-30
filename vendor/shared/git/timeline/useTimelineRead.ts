import { useEffect, useMemo, useRef, useState } from 'react';
import { gitErrorText } from '../../remote-chat/useGitRequests';
import type { TimelineClient, TimelineRequest, TimelineResponse } from '../../remote-chat/gitExtras/timeline';

type ReadRequest = Exclude<TimelineRequest, { action: 'apply' | 'integration' | 'acceptSide' | 'reopen' }>;
type ResponseKind = TimelineResponse['kind'];

function hasKind<K extends ResponseKind>(
  response: TimelineResponse, kind: K,
): response is Extract<TimelineResponse, { kind: K }> {
  return response.kind === kind;
}

/** Reject replies for old previews when a workspace update changes the selected repository. */
export function useTimelineRead<K extends ResponseKind>(client: TimelineClient | undefined, root: string,
  request: ReadRequest | undefined, kind: K) {
  const key = JSON.stringify(request);
  const [attempt, setAttempt] = useState(0);
  const scope = useMemo(() => ({}), [client, root, key, kind, attempt]);
  const latest = useRef(request);
  latest.current = request;
  const [result, setResult] = useState<{
    scope: object; data?: Extract<TimelineResponse, { kind: K }>; error?: string;
  }>();
  useEffect(() => {
    const input = latest.current;
    if (!client || !input) return;
    let cancelled = false;
    // Skip selections discarded in the same turn, including Strict Mode's first mount.
    queueMicrotask(async () => {
      if (cancelled) return;
      try {
        const data = await client(root, input);
        if (!hasKind(data, kind)) throw new Error('client.gitTimeline.unavailable');
        if (!cancelled) setResult({ scope, data });
      } catch (error) {
        if (!cancelled) setResult({ scope, error: gitErrorText(error) });
      }
    });
    return () => { cancelled = true; };
  }, [scope, root, client, kind]);
  const current = result?.scope === scope ? result : undefined;
  return { data: current?.data, error: current?.error, loading: !!(client && request && !current),
    retry: () => setAttempt(value => value + 1) };
}
