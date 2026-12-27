import { useEffect, useMemo, useRef, useState } from 'react';
import type { GitChanges, GitClient, GitCommit, GitHistory, GitRepository } from '../gitTypes';
import { gitErrorText } from '../useGitRequests';
import type { TimelineFilters, TimelineRequest } from './timeline';

type Query = Extract<TimelineRequest, { action: 'search' | 'resolve' }>;
interface Result extends GitHistory {
  request: Query;
  owner: object;
  loading: boolean;
  error?: string;
}

interface Options {
  client: GitClient;
  repository: GitRepository | null;
  changes: GitChanges | null;
  root: string;
  enabled: boolean;
}

export function hasFilters(filters: TimelineFilters) {
  return Object.values(filters).some(value => typeof value === 'string' ? !!value.trim() : value);
}

/** Queries outlive the commit details view but are discarded on a repository or connection change. */
export function useTimelineSearch({ client, repository, changes, root, enabled }: Options) {
  const available = repository?.syncVersion === 1 && !!client.timeline;
  const entry = repository?.repositories?.find(repo => repo.root === root);
  const owner = useMemo(() => ({}), [client, root, available]);
  const token = useRef(0);
  const [current, setCurrent] = useState<Result>();
  const [filters, setFilters] = useState<TimelineFilters>({});
  const [base, setBase] = useState<GitCommit>();
  const [generation, advance] = useState(0);
  const result = current?.owner === owner ? current : undefined;
  const head = changes?.workspaces?.find(state => state.root === root)?.head ?? changes?.head;
  const lastHead = useRef(head);
  const clear = () => {
    token.current++; setCurrent(undefined); setFilters({}); advance(value => value + 1);
  };
  useEffect(() => {
    setCurrent(undefined); setFilters({}); setBase(undefined);
    return () => { token.current++; };
  }, [owner]);

  const load = async (request: Query, append = false) => {
    if (!client.timeline || !available || !enabled) return;
    const previous = append ? result?.commits ?? [] : [];
    const id = ++token.current;
    const pending = { request, commits: previous, hasMore: append, loading: true, owner };
    setCurrent(pending);
    if (!append) advance(value => value + 1);
    try {
      const reply = await client.timeline(root, request);
      if (id !== token.current) return;
      const page = reply.kind === 'history' ? reply.history
        : reply.kind === 'resolved' ? { commits: [reply.commit], hasMore: false } : undefined;
      if (!page) throw new Error('client.gitTimeline.unavailable');
      const seen = new Set(previous.map(row => row.hash));
      const next = page.commits.filter(row => !seen.has(row.hash))
        .map(row => ({ ...row, repository: root, repositoryPath: entry?.path }));
      setCurrent({ request, owner, commits: [...previous, ...next], hasMore: page.hasMore, loading: false });
    } catch (error) {
      if (id === token.current) setCurrent({ ...pending, loading: false, error: gitErrorText(error) });
    }
  };
  const search = (next: TimelineFilters = filters) => {
    if (!hasFilters(next)) { clear(); return; }
    setFilters(next);
    return load({ action: 'search', filters: next, skip: 0 });
  };
  const jump = (target: string) => {
    if (!target.trim()) return;
    setFilters({ text: target.trim() });
    return load({ action: 'resolve', target: target.trim() });
  };
  const more = async () => {
    if (!result?.hasMore || result.loading || result.request.action !== 'search') return;
    await load({ ...result.request, skip: result.commits.length }, true);
  };
  useEffect(() => {
    if (!enabled || head === lastHead.current) return;
    lastHead.current = head;
    if (result?.request.action === 'search') void load({ ...result.request, skip: 0 });
  }, [head, enabled, result?.request]);
  return { available, enabled, result, filters, setFilters, search, jump, clear, more, generation,
    base, setBase, retry: () => result && load(result.request, !!result.commits.length) };
}
