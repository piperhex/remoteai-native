import { useCallback, useEffect, useMemo, useState } from 'react';
import type { GitRequest, GitStatus, GitWorkspaceClient } from '../remote-chat/gitWorkspace';
import { getGuiToolWatch } from '../remote-chat/toolUpdates';

type Read = 'summary' | 'branches' | 'worktrees';
interface Scope {
  mounted: boolean;
  reading?: Read;
  pending?: Read;
  writing: boolean;
  fallback: boolean;
}

export interface WorkspaceOptions {
  cwd: string;
  request: GitWorkspaceClient;
  enabled: boolean;
  live?: boolean;
  onChange?: (cwd: string) => void;
  onBusyChange?: (busy: boolean) => void;
}

const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

/** Live summaries and explicit reads share one gate. Only opening the picker requests remote refs. */
export function useConversationWorkspace({ cwd, request, enabled, live = true, onChange, onBusyChange }:
  WorkspaceOptions) {
  const scope = useMemo<Scope>(() => ({ mounted: false, writing: false, fallback: false }), [cwd, request]);
  const [snapshot, setSnapshot] = useState<{ scope: Scope; status?: GitStatus }>();
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const summary = useCallback((status: GitStatus) => {
    if (scope.writing || !scope.mounted) return;
    // A lightweight watch event must not remove the remote rows from an open menu.
    setSnapshot(last => ({ scope, status: last?.scope === scope && last.status?.remoteBranches
      ? { ...status, remoteBranches: last.status.remoteBranches } : status }));
  }, [scope]);

  const refresh = useCallback(async (detail: Read = 'summary') => {
    if (!cwd || !enabled || scope.writing || !scope.mounted) return;
    if (scope.reading) {
      if (detail !== 'summary') scope.pending = detail === scope.reading ? undefined : detail;
      return;
    }
    setLoading(true);
    try {
      scope.reading = detail;
      do {
        const kind = scope.reading;
        scope.pending = undefined;
        const result = await request({ operation: 'status', cwd,
          ...(kind === 'worktrees' && { includeWorktrees: true }),
          ...(kind === 'branches' && { includeRemoteBranches: true }) });
        if (!scope.mounted) return;
        if (kind === 'summary') {
          if (!live || scope.fallback) summary(result);
        } else setSnapshot({ scope, status: result });
        setError('');
        scope.reading = scope.pending;
      } while (scope.reading);
    } catch (cause) {
      if (!scope.mounted) return;
      if (scope.reading === 'summary' && (!live || scope.fallback)) setSnapshot({ scope });
      setError(errorText(cause));
    } finally {
      scope.reading = undefined;
      if (scope.mounted) setLoading(false);
    }
  }, [cwd, enabled, live, request, scope, summary]);

  useEffect(() => {
    scope.mounted = true;
    setLoading(false); setBusy(false); setError('');
    return () => { scope.mounted = false; };
  }, [scope]);

  useEffect(() => {
    if (!enabled || !cwd) return;
    if (!live) { void refresh(); return; }
    let active = true;
    const watch = getGuiToolWatch(request);
    scope.fallback = !watch;
    const resume = () => {
      if (active && scope.fallback && (typeof document === 'undefined' || document.visibilityState !== 'hidden')) {
        void refresh();
      }
    };
    const stop = watch?.<GitStatus>({ operation: 'guiGitWorkspace', request: { operation: 'status', cwd } },
      status => { if (active) { scope.fallback = false; summary(status); } },
      () => { if (active) { scope.fallback = true; resume(); } });
    if (!watch) resume();
    if (typeof document !== 'undefined') {
      window.addEventListener('focus', resume);
      document.addEventListener('visibilitychange', resume);
    }
    return () => {
      active = false;
      stop?.();
      if (typeof document !== 'undefined') {
        window.removeEventListener('focus', resume);
        document.removeEventListener('visibilitychange', resume);
      }
    };
  }, [cwd, enabled, live, request, refresh, scope, summary]);

  const run = async (input: Exclude<GitRequest, { operation: 'status' }>) => {
    if (!onBusyChange || !enabled || !scope.mounted || scope.reading || scope.writing || input.cwd !== cwd) return false;
    scope.writing = true;
    setBusy(true); setError(''); onBusyChange(true);
    try {
      const result = await request(input);
      if (!scope.mounted) return false;
      setSnapshot({ scope, status: result });
      if (input.operation === 'createWorktree') onChange?.(result.cwd);
      return true;
    } catch (cause) {
      if (scope.mounted) setError(errorText(cause));
      return false;
    } finally {
      scope.writing = false;
      onBusyChange(false);
      if (scope.mounted) setBusy(false);
    }
  };
  const current = snapshot?.scope === scope ? snapshot : undefined;
  return { status: current?.status, loading: loading || Boolean(enabled && cwd && !current), busy, error, refresh, run };
}
