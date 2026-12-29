import { useEffect, useRef } from 'react';
import { inspectSync, snapshotOf, type SyncClient, type SyncRemote, type SyncRepository }
  from '../../remote-chat/gitExtras/sync';
import { gitErrorText } from '../../remote-chat/useGitRequests';
import type { SyncProps } from './common';
import { queuePreview } from './previewQueue';
import { autoFetch, executeOne, type Ready, type Target, type TransferMode } from './transfer';

/** Re-read remote-tracking refs after fetch so the preview and confirmation pin the same tip. */
export function fetchForPreview(
  sync: SyncClient, repo: SyncRepository, remote: SyncRemote, active: () => boolean,
) {
  return queuePreview(sync, active, async () => {
    await executeOne(sync, repo.root, {
      action: 'fetch', remote: remote.name, version: remote.version, snapshot: snapshotOf(repo),
    });
    if (!active()) return;
    const latest = await inspectSync(sync, repo.root);
    const endpoint = latest.remotes.find(item => item.name === remote.name);
    if (latest.root !== repo.root || latest.head !== repo.head || latest.branch !== repo.branch
      || endpoint?.version !== remote.version) {
      throw new Error('client.git.filesOrBranchesHaveChangedRefreshAndSelectTheFiles');
    }
    return latest;
  });
}

interface FetchProps {
  host: SyncProps;
  mode: TransferMode;
  row: Ready;
  finished: boolean;
  update: (changes: Partial<Target>) => void;
}

export function usePreviewFetch({ host, mode, row, update, finished }: FetchProps) {
  const { sync, connected } = host;
  const { repo } = row;
  const remote = repo.remotes.find(item => item.name === row.remote);
  const result = row.fetched?.remote === row.remote ? row.fetched : undefined;
  const pending = autoFetch(mode) && !finished && !row.editing && !!remote && !remote.multiple && !result;
  const apply = useRef(update);
  apply.current = update;
  useEffect(() => {
    if (!pending || !connected || !remote) return;
    let current = true;
    const fetched = { remote: remote.name };
    // Allow a discarded mount to clean up before dispatching a network operation.
    queueMicrotask(() => {
      fetchForPreview(sync, repo, remote, () => current).then(latest => {
        if (current && latest) apply.current({ repo: latest, fetched, previewKey: '' });
      }).catch(error => {
        if (!current) return;
        const message = gitErrorText(error) || 'client.git.theRemoteOperationFailedCheckTheComputerSConnectionAnd';
        apply.current({ fetched: { ...fetched, error: message }, previewKey: '' });
      });
    });
    return () => { current = false; };
  }, [sync, connected, pending, repo, remote]);
  return { remote, pending, error: result?.error, refresh: () => update({ fetched: undefined, previewKey: '' }) };
}
