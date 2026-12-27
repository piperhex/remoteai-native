import { Button } from 'antd';
import { GitPullRequestArrow, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { displayError, t } from '../../localization/browserClient';
import { destinationOf, type SyncMethod } from '../../remote-chat/gitExtras/sync';
import type { PushFailure } from '../../remote-chat/gitExtras/pushCommit';
import { entriesFor, Feedback, initialRoot, MethodPicker, Progress, SyncFrame, type SyncProps } from './common';
import { confirmedTargets, destination, executeTransfers, isPull, isPush, prepareTargets, pushTarget,
  ready, type Target, type TransferMode } from './transfer';
import { TransferRow } from './TransferRow';

const TITLES = {
  push: 'client.gitSync.pushTitle', pull: 'client.gitSync.pullTitle', fetch: 'client.gitSync.fetchTitle',
  update: 'client.git.updateProject', commitPush: 'client.git.commitAndPush',
} as const;
const ACTIONS = {
  push: 'client.git.push', pull: 'client.git.pull', fetch: 'client.git.fetch',
  update: 'client.git.updateProject', commitPush: 'client.git.commitAndPush',
} as const;

type Props = SyncProps & { mode: TransferMode };

function useTargets(host: Props) {
  const { panel, source, sync, dialog, mode } = host;
  const [input] = useState(() => ({
    source, sync, dialog, focused: initialRoot(host), entries: entriesFor(panel), autoMessage: panel.autoMessage,
    request: mode === 'commitPush' ? { ...panel.commitSnapshot(), message: panel.message } : undefined,
  }));
  const [rows, setRows] = useState<Target[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [version, reload] = useState(0);
  const active = useRef(true);
  const available = useRef(host.connected);
  available.current = host.connected;
  useEffect(() => {
    active.current = true;
    let current = true;
    setLoading(true); setError('');
    prepareTargets({ ...input, active: () => current && available.current }).then(result => {
      if (current) setRows(previous => result.map(next => {
        const last = previous.find(row => row.entry.root === next.entry.root);
        if (!last || !ready(next)) return next;
        if (!next.repo.remotes.some(remote => remote.name === last.remote)) {
          return { ...next, selected: last.selected };
        }
        return { ...next, selected: last.selected, source: last.source, target: last.target,
          remote: last.remote, setUpstream: last.setUpstream, full: last.full && next.repo.shallow,
          allRemotes: last.allRemotes && next.repo.remotes.length > 1 };
      }));
    }).catch(error => { if (current) setError(displayError(error)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; active.current = false; };
  }, [input, version]);
  const selected = confirmedTargets(rows, mode);
  const changed = input.request && (input.autoMessage !== panel.autoMessage
    || JSON.stringify(input.request) !== JSON.stringify({ ...panel.commitSnapshot(), message: panel.message }));
  const update = (root: string, fields: Partial<Target>) => setRows(previous => previous.map(item =>
    item.entry.root === root ? { ...item, ...fields } : item));
  return { rows, selected, loading, error, setError, changed, update, refresh: () => reload(value => value + 1),
    active: () => active.current && available.current };
}

function useTransfer(host: Props) {
  const plan = useTargets(host);
  const { mode, panel, sync, connected, onRefresh } = host;
  const [finished, finish] = useState(false);
  const [failure, setFailure] = useState<PushFailure>();
  const [method, setMethod] = useState<SyncMethod>(panel.strategy);
  const submit = async () => {
    if (panel.busy || !connected || plan.loading || !plan.selected.length || plan.changed || finished) return;
    plan.setError('');
    if (mode === 'commitPush') {
      await panel.commit({ push: true, pushTargets: plan.selected.map(pushTarget),
        onSuccess: panel.closeSync, onFailure: (message, failedPush) => {
          plan.setError(message); setFailure(failedPush);
        } });
      return;
    }
    await panel.runGitTask(async () => {
      try {
        if (method !== 'ffOnly' && isPull(mode)) panel.setStrategy(method);
        await executeTransfers({ sync, mode, rows: plan.selected, method, active: plan.active,
          report: (root, state, error) => plan.update(root, { state, error }) });
      } finally {
        finish(true); onRefresh?.();
        if (isPull(mode)) { panel.setTab('changes'); panel.setDetail(null); }
      }
    }, 'client.gitSync.completed');
  };
  return { ...plan, method, setMethod, finished, submit, failure };
}

function CommitRecovery({ host, failure }: { host: Props; failure?: PushFailure }) {
  const { panel } = host;
  const target = failure?.target;
  const location = target && {
    root: target.root, destination: destinationOf(target), setUpstream: target.setUpstream,
  };
  return <div className="git-tools-row">
    <Button disabled={panel.busy} onClick={panel.closeSync}>{t('client.gitSync.resumeCommit')}</Button>
    {location && <Button disabled={panel.busy} onClick={() => panel.requestSync('pull', location)}>
      {t('client.gitSync.pullChanges')}</Button>}
    {location && failure?.afterCommit && <Button disabled={panel.busy}
      onClick={() => panel.requestSync('push', { ...location, source: target?.branch ?? undefined })}>
      {t('client.gitSync.reviewPush')}</Button>}
  </div>;
}

export function TransferDialog(host: Props) {
  const model = useTransfer(host);
  const { panel, connected, mode } = host;
  const { rows, selected, loading, changed, finished, error, submit } = model;
  const publishing = mode === 'push' && selected.length > 0 && selected.every(row => !destination(row).expected);
  const blocked = !connected || panel.busy || loading || !selected.length || changed
    || (mode === 'commitPush' && (!panel.canCommitAndPush || !!error));
  const readyToPush = isPull(mode) && finished && selected.length === 1
    && selected[0].state === 'done' && host.dialog.destination;
  const transfer = () => void submit();
  const footer = <>
    {readyToPush && <Button disabled={panel.busy || !connected}
      onClick={() => panel.requestSync('push', { root: selected[0].entry.root,
        destination: readyToPush, setUpstream: host.dialog.setUpstream })}>
      {t('client.gitSync.reviewPush')}</Button>}
    {!finished && <Button type="primary" disabled={blocked} loading={panel.busy} onClick={transfer}
      icon={isPush(mode) ? <Upload size={14} /> : <GitPullRequestArrow size={14} />}>
      {t(publishing ? 'client.gitSync.publish' : ACTIONS[mode])}
    </Button>}
  </>;
  return <SyncFrame host={host} title={t(TITLES[mode])} footer={footer}>
    {loading && <Progress />}
    <Feedback error={error} />
    {error && !loading && !rows.length &&
      <div><Button onClick={model.refresh}>{t('client.terminal.retry')}</Button></div>}
    {changed && <Feedback error="client.git.filesOrBranchesHaveChangedRefreshAndSelectTheFiles" />}
    {mode === 'commitPush' && error && <CommitRecovery host={host} failure={model.failure} />}
    {!loading && !!rows.length && <>
      <div className="git-tools-row">
        <strong>{t('client.gitSync.selectedCount', { count: rows.filter(row => row.selected).length })}</strong>
        <span className="git-tools-muted git-tools-message">
          {t(mode === 'commitPush' ? 'client.gitSync.commitScope' : 'client.gitSync.syncScope')}</span>
      </div>
      {!finished && mode !== 'fetch' && <small>{t('client.gitSync.previewHint')}</small>}
      {!finished && mode === 'update' && <small>{t('client.gitSync.updateHint')}</small>}
      {!finished && isPull(mode) && <MethodPicker method={model.method} setMethod={model.setMethod} />}
      {rows.map(row => <TransferRow key={row.entry.root} row={row} host={host} mode={mode}
        update={fields => model.update(row.entry.root, fields)} refresh={model.refresh} finished={finished} />)}
    </>}
  </SyncFrame>;
}
