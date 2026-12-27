import { useEffect, useState } from 'react';
import { Input, Modal } from 'antd';
import { displayError, t } from '../../localization/browserClient';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import type { ReplayStep, TimelineMode, TimelineRequest } from '../../remote-chat/gitExtras/timeline';
import { useGitTheme } from '../views/gitTheme';
import { actionHints, actionLabels, commitRepository, type HistoryTarget } from './historyActions';
import { validReplayPlan, ReplayEditor } from './ReplayEditor';
import { CommitPreview, ReadStatus } from './CommitPreview';
import { useTimelineRead } from './useTimelineRead';

interface Props {
  target: HistoryTarget;
  panel: RemoteGit;
  close: () => void;
  completed: (backup?: string | null) => void;
}

function EditDialog({ target, panel, close, completed, mode }: Props & { mode: TimelineMode }) {
  const { root, commit, head, branch } = target;
  const client = panel.client.timeline;
  const [message, setMessage] = useState<string>();
  const [steps, setSteps] = useState<ReplayStep[]>();
  const [error, setError] = useState('');
  const [mainline, setMainline] = useState(1);
  const repo = commitRepository(panel, commit);
  const stale = !repo || repo.head !== head || repo.branch !== branch;
  const rewriting = mode === 'reword' || mode === 'rebase';
  const details = useTimelineRead(client, root, mode === 'reword'
    ? { action: 'details', commit: commit.hash } : undefined, 'details');
  const plan = useTimelineRead(client, root, rewriting
    ? { action: 'plan', commit: commit.hash } : undefined, 'plan');
  const replay = steps ?? plan.data?.commits.map(row => ({ commit: row.hash, operation: 'pick' as const }));
  const text = message ?? details.data?.details.message ?? '';
  const needsParent = commit.parents.length > 1 && (mode === 'cherryPick' || mode === 'revert');
  const blocked = stale || !!repo?.files.length || !head || !branch || panel.busy || !client
    || (rewriting && !plan.data) || (mode === 'reword' && (!details.data || !text.trim()))
    || (mode === 'rebase' && (!replay || !validReplayPlan(replay)));
  const title = t(actionLabels[mode]);
  const hint = t(actionHints[mode], { branch: branch ?? 'HEAD' });
  useEffect(() => {
    if (repo?.integration) { close(); panel.setTab('changes'); }
  }, [repo?.integration, close, panel.setTab]);
  const submit = () => {
    if (blocked || !branch || !head || !client) return;
    setError('');
    const request: TimelineRequest = { action: 'apply', mode, commit: commit.hash, head, branch,
      ...(needsParent && { mainline }), ...(mode === 'reword' && { message: text.trim() }),
      ...(mode === 'rebase' && { steps: replay }) };
    void panel.runGitTask(async () => {
      try {
        const reply = await client(root, request);
        if (reply.kind !== 'done') throw new Error('client.gitTimeline.unavailable');
        panel.timeline.clear(); panel.timeline.setBase(undefined);
        completed(reply.backup);
      } catch (cause) {
        setError(displayError(cause)); throw cause;
      }
    }, 'client.gitTimeline.done');
  };
  const theme = useGitTheme();
  return <Modal open centered width={mode === 'rebase' ? 720 : 460} className="git-tools-modal gt-edit"
    title={title} onCancel={() => { if (!panel.busy) close(); }} closable={!panel.busy}
    keyboard={!panel.busy} maskClosable={false} confirmLoading={panel.busy} styles={{ body: theme }}
    okText={title} onOk={submit} okButtonProps={{ disabled: blocked, danger: mode === 'undo' || rewriting }}
    cancelText={t('client.accounts.cancel')} cancelButtonProps={{ disabled: panel.busy }}>
    <div className="git-tools-stack">
      <div className="git-tools-message">{hint}</div>
      <div className="gt-commit-body"><code>{commit.hash.slice(0, 10)}</code> · {commit.subject}</div>
      {needsParent && <label className="gt-filter-label">
        {t('client.gitTimeline.mainline')}
        <select value={mainline} disabled={panel.busy} onChange={event => setMainline(Number(event.target.value))}>
          {commit.parents.map((hash, index) =>
            <option key={hash} value={index + 1}>{index + 1} · {hash.slice(0, 10)}</option>)}
        </select>
      </label>}
      <ReadStatus {...plan} />
      <ReadStatus {...details} />
      {mode === 'reword' && details.data && <Input.TextArea autoFocus rows={5} disabled={panel.busy}
        aria-label={t('client.gitTimeline.message')} maxLength={4000} value={text}
        onChange={event => setMessage(event.target.value)} />}
      {mode === 'rebase' && plan.data && replay &&
        <ReplayEditor commits={plan.data.commits} steps={replay} disabled={panel.busy} change={setSteps} />}
      {(stale || !!repo?.files.length || error) &&
        <div className="git-tools-danger git-tools-message" role="alert">
          {error || (stale ? t('client.git.filesOrBranchesHaveChangedRefreshAndSelectTheFiles')
            : t('client.gitTimeline.cleanRequired'))}</div>}
    </div>
  </Modal>;
}

export function HistoryDialog(props: Props) {
  const { command } = props.target;
  if (!props.panel.timeline.enabled) return null;
  if (command === 'details' || command === 'compareLocal' || command === 'compareBase') {
    return <CommitPreview target={props.target} close={props.close} client={props.panel.client.timeline} />;
  }
  return <EditDialog {...props} mode={command} />;
}
