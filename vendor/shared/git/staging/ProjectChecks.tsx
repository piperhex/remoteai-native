import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Popconfirm, Spin } from 'antd';
import { GitIcon } from '../views/GitIcon';
import { displayError, t } from '../../localization/browserClient';
import { GIT_WORKFLOW } from '../../remote-chat/gitExtras/protocol';
import type { GitClient } from '../../remote-chat/gitTypes';
import { checkStatus, type CheckKind, type ReviewSnapshot } from '../../remote-chat/taskReview';

const labels = {
  notRun: 'client.taskReview.notRun', running: 'client.taskReview.running',
  passed: 'client.taskReview.passed', failed: 'client.taskReview.failed',
  stale: 'client.taskReview.resultIsOutOfDate', interrupted: 'client.taskReview.checkInterrupted',
} as const;

type Props = {
  root: string;
  client: NonNullable<GitClient['checks']>;
  enabled: boolean;
  onBusy: (root: string, busy: boolean) => void;
};

function useProjectChecks({ client, root, enabled, onBusy }: Props) {
  const [requested, setRequested] = useState(false);
  const [snapshot, setSnapshot] = useState<ReviewSnapshot>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const running = !!snapshot?.checks.some(item => item.status === 'running');
  const pending = useRef(false);
  const generation = useRef(0);
  const visible = useRef(enabled);
  visible.current = enabled;
  const perform = useCallback(async (kind?: CheckKind, revision?: string) => {
    if (!visible.current || pending.current) return;
    const token = generation.current;
    pending.current = true;
    setBusy(true); setError('');
    try {
      if (kind && revision) {
        const receipt = await client.run(root, kind, revision);
        if (generation.current === token) {
          setSnapshot(value => value && { ...value, checks: [...value.checks.filter(c => c.kind !== kind), receipt] });
        }
      } else {
        const result = await client.snapshot(root);
        if (generation.current === token) setSnapshot(result);
      }
    } catch (reason) {
      if (generation.current === token) setError(displayError(reason));
    } finally {
      pending.current = false;
      if (generation.current === token) setBusy(false);
    }
  }, [client, root]);
  useEffect(() => () => { generation.current++; }, [client, root]);
  useEffect(() => {
    if (!requested || !enabled) return;
    if (!client.watch) { void perform(); return; }
    return client.watch<ReviewSnapshot>({ operation: GIT_WORKFLOW, tool: 'checks', cwd: root,
      request: { action: 'snapshot' } }, next => {
      if (!pending.current) { setSnapshot(next); setError(''); }
    }, () => void perform());
  }, [client, root, enabled, requested, perform]);
  useEffect(() => {
    onBusy(root, busy || running);
    return () => onBusy(root, false);
  }, [root, busy, running, onBusy]);
  return { requested, open: () => setRequested(true), perform, busy, running, snapshot, error };
}

/** A user must separately confirm a configured check. Merely opening the preview cannot run project code. */
export function ProjectChecks(props: Props) {
  const state = useProjectChecks(props);
  const { snapshot, busy, running, error } = state;
  const disabled = !props.enabled || busy || running;
  if (!state.requested) return <Button disabled={!props.enabled} onClick={state.open}>
    {t('client.taskReview.projectChecks')}</Button>;
  return <section className="git-tools-stack git-stage-checks">
    <div className="git-tools-row">
      <strong>{t('client.taskReview.projectChecks')}</strong>
      <Button type="text" size="small" icon={<GitIcon name="refresh" size={14} />}
        aria-label={t('client.taskReview.refreshReview')}
        disabled={!props.enabled || busy} onClick={() => void state.perform()} />
      {busy && <Spin size="small" />}
    </div>
    <p className="git-tools-muted git-tools-message">{t('client.gitStaging.checkHint')}</p>
    {error && <p role="alert" className="git-tools-message git-tools-danger">{error}</p>}
    {snapshot && !snapshot.commands.length && <div>{t('client.taskReview.thisCheckIsNotConfiguredForTheProject')}</div>}
    {snapshot?.commands.map(plan => {
      const check = snapshot.checks.find(item => item.kind === plan.kind);
      const status = checkStatus(check, snapshot.revision);
      return <div key={plan.kind} className="git-tools-stack">
        <div className="git-tools-row">
          <code>{plan.command}</code>
          <span role="status" data-check-status={status}>{t(labels[status])}</span>
          <Popconfirm title={t('client.taskReview.thisRunsAProjectCommandOnYourComputerAndMay')}
            description={<code>{plan.command}</code>} overlayStyle={{ maxWidth: 400 }}
            okText={t('client.taskReview.confirmCheck')} cancelText={t('client.accounts.cancel')}
            disabled={disabled} onConfirm={() => state.perform(plan.kind, snapshot.revision.id)}>
            <Button size="small" disabled={disabled}>{t('client.taskReview.runCheck')}</Button>
          </Popconfirm>
        </div>
        {check && <details>
          <summary>{t('client.taskReview.viewCheckRecord')}</summary>
          <pre className="git-tools-code git-tools-scroll">{check.output
            || t('client.taskReview.waitingForTheCheckToFinish')}</pre>
        </details>}
      </div>;
    })}
  </section>;
}
