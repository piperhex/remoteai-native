import { useEffect, useMemo, useState } from 'react';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { gitErrorText } from '../../remote-chat/useGitRequests';
import { useGitHost } from '../workspace/host';
import { LOG_OPTIONS_KEY, logOptions, type LogOption, type LogOptions } from './logOptions';

function readOptions(): LogOptions {
  try { return logOptions(JSON.parse(localStorage.getItem(LOG_OPTIONS_KEY) ?? '{}')); }
  catch { return logOptions(); }
}

export function useLogOptions() {
  const host = useGitHost();
  const [options, update] = useState(() => host.logOptions ?? readOptions());
  const toggle = (key: LogOption) => {
    const next = { ...options, [key]: !options[key] };
    update(next);
    if (host.saveLogOptions) return host.saveLogOptions(next);
    try { localStorage.setItem(LOG_OPTIONS_KEY, JSON.stringify(next)); }
    catch { /* In restricted browsing sessions the current view still keeps the new setting. */ }
  };
  return { options, toggle };
}

interface Comparison { identity: object; hashes?: Set<string>; error?: string }

/** Use the applied filter, not an edit in the search box. A new search invalidates even a same-name tip. */
export function useUnpickedCommits(panel: RemoteGit, enabled: boolean) {
  const { client: { timeline }, historyRepository: root, changes } = panel;
  const { result, generation } = panel.timeline;
  const request = result?.request;
  const branch = request?.action === 'search' ? request.filters.branch?.trim() : undefined;
  const supported = !!result?.commits[0]?.commitDate;
  const head = changes?.workspaces?.find(state => state.root === root)?.head ?? changes?.head;
  const identity = useMemo(() => ({}), [root, timeline, head, branch, generation]);
  const [comparison, setComparison] = useState<Comparison>();
  useEffect(() => {
    if (!enabled || !timeline || !branch || !supported || !head) return;
    let active = true;
    void timeline(root, { action: 'unpicked', branch }).then(reply => {
      if (active && reply.kind === 'unpicked') setComparison({ identity, hashes: new Set(reply.hashes) });
    }).catch(error => {
      if (active) setComparison({ identity, error: gitErrorText(error) });
    });
    return () => { active = false; };
  }, [timeline, root, identity, branch, head, supported, enabled]);
  return enabled && comparison?.identity === identity ? comparison : undefined;
}
