import { useEffect, useMemo, useState } from 'react';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import type { useGitHistoryScroll } from '../views/useGitHistoryScroll';

type Pagination = ReturnType<typeof useGitHistoryScroll>;
interface Destination { scope: object; hash: string }

/** Follow a graph edge without replacing the log with a single-commit search result. */
export function useHistoryNavigation(panel: RemoteGit, pagination: Pagination, connected: boolean) {
  const { client, historyRepository, commits, busy, detail, setDetail, hasMore } = panel;
  const { list, loadingMore, failed, retry } = pagination;
  const [pending, setPending] = useState<Destination>();
  const [selected, setSelected] = useState<Destination>();
  const tip = commits[0]?.hash;
  const scope = useMemo(() => ({}), [client, historyRepository, tip, connected]);
  const indices = useMemo(() => new Map(commits.map((entry, index) => [entry.hash, index])), [commits]);
  const jump = (hash: string) => {
    if (!connected) return;
    if (!indices.has(hash) && failed) retry();
    setPending({ scope, hash });
  };

  useEffect(() => {
    if (!pending || pending.scope !== scope || busy || loadingMore) return;
    const index = indices.get(pending.hash);
    if (index === undefined) {
      if (hasMore && !failed) retry();
      else setPending(undefined);
      return;
    }
    const button = list.current?.querySelectorAll<HTMLButtonElement>('.git-history-row')[index];
    setPending(undefined);
    if (!button) return;
    setSelected(pending);
    if (detail?.kind === 'files') setDetail({ kind: 'files', commit: commits[index] });
    button.scrollIntoView({ block: 'center', inline: 'nearest' });
    button.focus({ preventScroll: true });
  }, [pending, scope, busy, loadingMore, indices, hasMore, failed, retry, list, commits, detail, setDetail]);

  const selectedHash = selected?.scope === scope ? selected.hash : undefined;
  const find = (hash: string) => commits[indices.get(hash) ?? -1];
  return { jump, find, selectedHash, enabled: connected && !busy,
    clear: () => { setSelected(undefined); setPending(undefined); } };
}

export type HistoryNavigation = ReturnType<typeof useHistoryNavigation>;
