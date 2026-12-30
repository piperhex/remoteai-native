import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GitChange, GitChanges, GitClient, GitCommit, GitDiff, GitHistory, GitRepository,
  GitFileActionPrompt, GitStrategy } from './gitTypes';
import { toggleFiles } from './gitFiles';
import { gitDeleteEffects } from './gitMenu';
import { useGitSync } from './useGitSync';
import { useGitFileList } from './useGitFileList';
import { gitErrorText, useGitRequests } from './useGitRequests';
import { readGitSnapshot, refreshGitHistory } from './gitSnapshot';
import { useToolSnapshot } from './useToolSnapshot';
import { useGitRevisionActions } from './useGitRevisionActions';
import { useGitCommit } from './useGitCommit';
import { parentLinkGuard } from './gitWorkspaceModel';
import { useGitConflicts } from './useGitConflicts';
import { useTimelineSearch } from './gitExtras/useTimelineSearch';

type AmendRevision = Pick<GitCommit, 'repository' | 'hash'> & { files?: readonly { path: string }[] };

export type GitDetail = { kind: 'files'; commit: GitCommit }
  | { kind: 'diff'; path: string; commit?: GitCommit; amend?: AmendRevision; title: string };

interface FileTool {
  page: 'saves' | 'groups' | 'patches' | 'ignore';
  path: string;
  version: string;
}

export function parentGitDetail(detail: GitDetail | null): GitDetail | null {
  return detail?.kind === 'diff' && detail.commit ? { kind: 'files', commit: detail.commit } : null;
}

export type GitTab = 'changes' | 'history' | 'shelf' | 'stash';

export function useRemoteGit({ client, cwd, active, connected, grouping }: {
  client: GitClient; cwd: string; active: boolean; connected: boolean;
  grouping?: 'status' | 'commit';
}) {
  const scope = useMemo(() => ({}), [client, cwd]);
  const current = useRef(scope);
  current.current = scope;
  const [repository, setRepository] = useToolSnapshot<GitRepository | null>(null);
  const [strategy, setStrategy] = useState<GitStrategy>('merge');
  const [changes, setChanges] = useToolSnapshot<GitChanges | null>(null);
  const fileList = useGitFileList(changes?.files ?? [], changes?.repositories, grouping);
  const historyTarget = useMemo(() => ({ root: cwd, revision: 0, pages: new Map<string, GitHistory>() }), [scope, cwd]);
  const [historyRepository, setHistoryRepository] = useState(cwd);
  const [{ commits, hasMore }, setHistory] = useToolSnapshot<GitHistory>({ commits: [], hasMore: false }, Object.is);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<GitTab>('changes');
  const timeline = useTimelineSearch({ client, changes, repository, root: historyRepository,
    enabled: active && connected });
  const [detail, setDetail] = useState<GitDetail | null>(null);
  const [fileAction, setFileAction] = useState<GitFileActionPrompt | null>(null);
  const [fileTool, setFileTool] = useState<FileTool>();
  const updateHistory = useCallback((root: string, next: GitHistory) => {
    const page = refreshGitHistory(historyTarget.pages.get(root) ?? { commits: [], hasMore: false }, next);
    historyTarget.pages.set(root, page); setHistory(page);
  }, [historyTarget, setHistory]);
  const applyChanges = useCallback((next: GitChanges) => {
    if (!setChanges(next)) return;
    setSelected(previous => Object.fromEntries(next.files.filter(file =>
      !file.conflict && (previous[file.path] === file.version
        || next.pendingSelection?.some(pending => pending.path === file.path && pending.version === file.version))).map(file => [file.path, file.version])));
  }, [setChanges]);
  const load = useCallback(async () => {
    const { root, revision } = historyTarget;
    const { changes: next, history, repository } = await readGitSnapshot(client, cwd, root);
    if (current.current !== scope) return;
    if (historyTarget.revision === revision) {
      const entries = repository.repositories;
      historyTarget.root = entries?.find(entry => entry.available && entry.root === root)?.root
        ?? entries?.[0]?.root ?? cwd;
      setHistoryRepository(historyTarget.root); updateHistory(historyTarget.root, history);
    }
    applyChanges(next);
    setRepository(repository);
  }, [client, cwd, scope, historyTarget, updateHistory, applyChanges, setRepository]);
  const subscribe = useCallback((apply: (update: () => void) => void, fallback: () => void) => {
    const watch = client.watch!;
    const watchedRoot = historyTarget.root;
    const stops = [
      watch<GitChanges>({ operation: 'guiGitChanges', cwd }, next => apply(() => applyChanges(next)), fallback),
      watch<GitRepository>({ operation: 'guiGitRepository', cwd }, next => apply(() => {
        setRepository(next);
        const entries = next.repositories;
        if (entries?.length && !entries.some(item => item.available && item.root === historyTarget.root)) {
          historyTarget.root = entries[0].root;
          setHistoryRepository(historyTarget.root);
        }
      }), fallback),
      watch<GitHistory>({ operation: 'guiGitHistory', cwd: watchedRoot, skip: 0 }, page => apply(() => {
        if (historyTarget.root === watchedRoot) updateHistory(watchedRoot, page);
      }), fallback),
    ];
    return () => stops.forEach(stop => stop());
  }, [client, cwd, historyRepository, historyTarget, updateHistory, applyChanges, setRepository]);
  useEffect(() => {
    current.current = scope;
    setChanges(null); setHistory({ commits: [], hasMore: false }); setSelected({}); setDetail(null);
    setRepository(null); setFileAction(null); setFileTool(undefined);
    setHistoryRepository(cwd); setTab('changes');
    return () => { current.current = {}; };
  }, [scope, cwd, setChanges, setHistory, setRepository]);
  const { busy, error, notice, setNotice, run, refresh, clearActionError } = useGitRequests({
    scope, enabled: active && connected && !!cwd, load, subscribe: client.watch && subscribe,
  });
  const submission = useGitCommit({ client, cwd, scope, changes, repository, selected,
    enabled: active && connected, busy, run, load, setNotice, isCurrent: () => current.current === scope,
    onCommitted: () => { setSelected({}); setDetail(null); } });
  const conflicts = useGitConflicts({ client, cwd, scope, changes, busy, run, load, setNotice,
    enabled: active && connected, wholeFile: timeline.available, isCurrent: () => current.current === scope });
  const sync = useGitSync({ client, cwd, scope, changes, strategy, run, load, setNotice,
    isCurrent: () => current.current === scope, onDone: () => { setDetail(null); setTab('changes'); } });
  const revisions = useGitRevisionActions({ client, cwd, scope, changes, connected, busy, run, load, setNotice,
    isCurrent: () => current.current === scope, onDone: () => {
      historyTarget.pages.clear(); historyTarget.revision++;
      setDetail(null); setSelected({}); setHistory({ commits: [], hasMore: false });
    } });
  const selectHistoryRepository = (root: string) => run(async () => {
    const available = repository?.repositories?.some(entry => entry.available && entry.root === root);
    if (root === historyTarget.root || !available) return;
    historyTarget.root = root;
    const revision = ++historyTarget.revision;
    setHistoryRepository(root); setHistory(historyTarget.pages.get(root) ?? { commits: [], hasMore: false });
    setDetail(null);
    const page = await client.history(root, 0);
    if (current.current === scope && historyTarget.revision === revision) updateHistory(root, page);
  }, { waitForBackground: false });
  const selectFiles = (files: GitChange[]) => {
    if (busy) return;
    setSelected(previous => toggleFiles(previous, files));
  };
  const toggle = (file: GitChange) => selectFiles([file]);
  const replaceSelection = (files: GitChange[]) => {
    if (!busy) setSelected(Object.fromEntries(files.filter(file => !file.conflict)
      .map(file => [file.path, file.version])));
  };
  const selectAll = () => selectFiles(changes?.files ?? []);
  const requestFileAction = (action: GitFileActionPrompt['action'], target?: GitChange | GitChange[]) => {
    if (!changes || busy || !connected || changes.files.some(item => item.conflict)) return;
    if (action !== 'commit' && changes.files.some(file => file.submodule && selected[file.path]) && !target) return;
    const targets = target ?? Object.entries(selected).map(([path, version]) => ({ path, version }));
    const files = (Array.isArray(targets) ? targets : [targets]).map(({ path, version }) => ({ path, version }));
    if (!files.length) return;
    clearActionError();
    const deleteEffects = action === 'delete' ? gitDeleteEffects(changes.files, files) : undefined;
    setFileAction({ action, head: changes.head, files, deleteEffects, ...(action === 'commit' && {
      ...parentLinkGuard(changes, files),
      ...(submission.stagingAvailable && { selection: submission.fileSelection(files) }),
    }) });
  };
  const confirmFileAction = (commitMessage = '') => run(async () => {
    if (!fileAction || (fileAction.action === 'commit' && !commitMessage.trim())) return;
    const { action, deleteEffects, ...snapshot } = fileAction;
    let notice: string;
    try {
      if (action === 'commit') {
        const result = await client.commit({ ...snapshot, cwd, message: commitMessage.trim() });
        notice = `已提交 ${result.hash.slice(0, 8)}`;
      } else {
        const unstage = action === 'delete' && deleteEffects && [...deleteEffects.values()].includes('unstage');
        await client.fileAction({ ...snapshot, cwd, action: unstage ? 'deleteAndUnstageAdded' : action });
        notice = action === 'rollback' ? '已回退所选文件' : '文件已删除';
      }
    } catch (error) {
      // A failed file operation can still change some files; show the actual state before retrying.
      await load();
      throw error;
    }
    if (current.current !== scope) return;
    setFileAction(null); setDetail(null); setNotice(notice);
    await load();
  });
  const more = () => run(async () => {
    const root = historyTarget.root;
    const revision = ++historyTarget.revision;
    const page = await client.history(root, commits.length);
    if (current.current !== scope || historyTarget.revision !== revision) return;
    const next = { commits: [...commits, ...page.commits.filter(commit =>
      !commits.some(row => row.hash === commit.hash && row.repository === commit.repository))], hasMore: page.hasMore };
    historyTarget.pages.set(root, next); setHistory(next);
  }, { waitForBackground: false });
  const runGitTask = (task: () => Promise<void>, message?: string) => run(async () => {
    let failure: unknown;
    try {
      await task();
      if (current.current === scope && message) setNotice(message);
    } catch (error) { failure = error; }
    if (current.current !== scope) return;
    try { await load(); } catch (error) { failure ??= error; }
    if (failure) throw failure;
  });
  const loading = active && connected && !!cwd && !changes && !error;
  return { client, cwd, runGitTask, fileTool, setFileTool, ...conflicts, ...revisions, ...submission, busy, loading,
    error: error || submission.settingsError,
    notice, changes, commits, hasMore, historyRepository, selectHistoryRepository, timeline, selected, tab, setTab,
    detail, setDetail, backDetail: () => setDetail(parentGitDetail), refresh, toggle, selectAll, selectFiles, more,
    repository, ...sync, strategy, setStrategy, fileList, replaceSelection, fileAction, requestFileAction, confirmFileAction,
    cancelFileAction: () => { if (!busy) { setFileAction(null); clearActionError(); } },
  };
}

export type RemoteGit = ReturnType<typeof useRemoteGit>;

export function useGitDiff(client: GitClient, cwd: string, detail: GitDetail | null,
  options: boolean | { enabled: boolean; version?: string }) {
  const { enabled, version } = typeof options === 'boolean' ? { enabled: options, version: undefined } : options;
  const path = detail?.kind === 'diff' ? detail.path : undefined;
  const commit = detail?.commit?.hash ?? (detail?.kind === 'diff' ? detail.amend?.hash : undefined);
  const [value, setValue] = useState<GitDiff | null>(null);
  const [error, setError] = useState('');
  const requests = useMemo(() => new Map<string, Promise<GitDiff>>(), [client]);
  useEffect(() => { setValue(null); setError(''); }, [client, cwd, path, commit]);
  useEffect(() => {
    let alive = true;
    const read = async () => {
      if (!path || !enabled) return;
      const key = JSON.stringify([cwd, path, commit]);
      // Coalesce rapid file changes while a slower diff is still in flight.
      await requests.get(key)?.catch(() => undefined);
      if (!alive) return;
      const request = client.diff(cwd, path, commit);
      requests.set(key, request);
      try {
        const next = await request;
        if (alive) { setValue(next); setError(''); }
      } catch (error) { if (alive) setError(gitErrorText(error)); }
      finally { if (requests.get(key) === request) requests.delete(key); }
    };
    void read();
    return () => { alive = false; };
  }, [client, cwd, path, commit, enabled, version, requests]);
  return { value, error };
}
