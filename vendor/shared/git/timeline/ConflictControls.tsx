import { useState } from 'react';
import { Button, Modal } from 'antd';
import { ChevronRight, RotateCcw } from 'lucide-react';
import { displayError, t } from '../../localization/browserClient';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import type { TimelineChanges, TimelineRequest } from '../../remote-chat/gitExtras/timeline';
import { useGitTheme } from '../views/gitTheme';
import { ReadStatus } from './CommitPreview';
import { useTimelineRead } from './useTimelineRead';
import '../views/gitTools.less';
import './timeline.less';

type Decision = 'abort' | 'skip' | 'reopen' | 'ours' | 'theirs';

const options = {
  abort: { label: 'client.gitTimeline.abort', hint: 'client.gitTimeline.abortHint' },
  skip: { label: 'client.gitTimeline.skip', hint: 'client.gitTimeline.skipHint' },
  reopen: { label: 'client.gitTimeline.reopen', hint: 'client.gitTimeline.reopenHint' },
  ours: { label: 'client.gitTimeline.ours', hint: 'client.gitTimeline.sideHint' },
  theirs: { label: 'client.gitTimeline.theirs', hint: 'client.gitTimeline.sideHint' },
} as const;

function confirmation(state: TimelineChanges, decision: Decision): TimelineRequest | undefined {
  if (decision === 'abort' || decision === 'skip') {
    return { action: 'integration', mode: decision, version: state.version };
  }
  if (!state.selected) return;
  const { path, version } = state.selected;
  if (decision === 'reopen') return { action: 'reopen', path, version };
  return { action: 'acceptSide', path, version, side: decision };
}

function ConflictFiles({ state, pick, disabled }: {
  state: TimelineChanges; pick: (path: string) => void; disabled: boolean;
}) {
  return <div className="git-tools-scroll gt-conflict-files">
    {(['unresolved', 'resolved'] as const).map(kind => state[kind].length > 0 && <section key={kind}>
      <strong>{t(kind === 'unresolved' ? 'client.gitTimeline.unresolved' : 'client.gitTimeline.resolved')}
        {' · '}{state[kind].length}</strong>
      {state[kind].map(path => <button type="button" key={path} disabled={disabled} onClick={() => pick(path)}>
        <code>{path}</code>{kind === 'resolved' ? <RotateCcw size={14} /> : <ChevronRight size={14} />}
      </button>)}
    </section>)}
  </div>;
}

function FileActions({ state, decide, disabled }: {
  state: TimelineChanges; decide: (value: Decision) => void; disabled: boolean;
}) {
  const { selected, integration } = state;
  if (!selected) return null;
  if (state.resolved.includes(selected.path)) return <Button disabled={disabled} onClick={() => decide('reopen')}>
    {t(options.reopen.label)}</Button>;
  const rebasing = integration === 'rebase';
  const stash = integration === 'stash';
  const left = stash ? 'client.gitUpdate.updatedVersion'
    : rebasing ? 'client.gitConflict.rebaseLeft' : 'client.gitConflict.left';
  const right = stash ? 'client.gitUpdate.savedChanges'
    : rebasing ? 'client.gitConflict.rebaseRight' : 'client.gitConflict.right';
  return <div className="gt-conflict-sides" role="group" aria-label={t('client.gitTimeline.control')}>
    {(['ours', 'theirs'] as const).map(side => <Button key={side} disabled={disabled}
      onClick={() => decide(side)} className="gt-side">
      <strong>{t(options[side].label)}</strong>
      <span className="git-tools-muted">{t(side === 'ours' ? left : right)}</span>
      {!selected[side] && <span className="git-tools-danger">{t('client.gitTimeline.deleted')}</span>}
    </Button>)}
  </div>;
}

function ConfirmDetails({ state, decision }: { state: TimelineChanges; decision: Decision }) {
  const control = decision === 'abort' || decision === 'skip';
  const deleting = (decision === 'ours' || decision === 'theirs') && !state.selected?.[decision];
  return <>
    <div className="git-tools-danger git-tools-message">{t(options[decision].hint)}</div>
    {deleting && <strong className="git-tools-danger">{t('client.gitTimeline.deleted')}</strong>}
    {control && <div className="git-tools-scroll gt-affected">
      {state.affected.map(path => <code key={path}>{path}</code>)}
    </div>}
  </>;
}

export function ConflictControls({ panel, initial, close }: {
  panel: RemoteGit; initial: { root: string; path?: string }; close: () => void;
}) {
  const [target, setTarget] = useState(initial);
  const [decision, setDecision] = useState<Decision>();
  const [error, setError] = useState('');
  const client = panel.client.timeline;
  const { root, path } = target;
  const result = useTimelineRead(client, root, { action: 'conflicts', path }, 'conflicts');
  const state = result.data?.state;
  const entries = panel.changes?.workspaces?.filter(repo => repo.integration ||
    repo.files.some(file => file.conflict)) ?? [];
  const disabled = !panel.timeline.enabled || panel.busy;
  const request = state && decision && confirmation(state, decision);
  const submit = () => {
    if (!request || !client || disabled) return;
    setError('');
    void panel.runGitTask(async () => {
      try {
        await client(root, request);
        close();
      } catch (cause) { setError(displayError(cause)); throw cause; }
    }, 'client.gitTimeline.conflictsUpdated');
  };
  const back = () => {
    setError('');
    if (decision) setDecision(undefined);
    else if (path) setTarget({ root });
    else close();
  };
  const theme = useGitTheme();
  const control = !path && state?.integration && state.integration !== 'stash';
  return <Modal open centered width={520} className="git-tools-modal gt-edit" styles={{ body: theme }}
    title={t('client.gitTimeline.conflicts')} onCancel={() => { if (!panel.busy) close(); }}
    closable={!panel.busy} keyboard={!panel.busy} maskClosable={false} footer={<>
      <Button disabled={panel.busy} onClick={back}>
        {t(decision ? 'client.accounts.cancel' : path ? 'client.mobile.back' : 'client.projectBrowser.close')}
      </Button>
      {control && !decision && <>
        {state.integration !== 'merge' && <Button disabled={disabled} onClick={() => setDecision('skip')}>
          {t(options.skip.label)}</Button>}
        <Button danger disabled={disabled} onClick={() => setDecision('abort')}>{t(options.abort.label)}</Button>
      </>}
      {decision && <Button type="primary" danger loading={panel.busy} disabled={!request || disabled || !!error}
        onClick={submit}>{t(options[decision].label)}</Button>}
    </>}>
    <div className="git-tools-stack">
      {entries.length > 1 && <select aria-label={t('client.git.gitRepository')} value={root}
        disabled={disabled || !!decision} onChange={event => { setTarget({ root: event.target.value }); setError(''); }}>
        {entries.map(repo => <option key={repo.root} value={repo.root}>{repo.root}</option>)}
      </select>}
      {entries.length <= 1 && <span className="git-tools-muted">{root}</span>}
      {path && <code>{path}</code>}
      <ReadStatus {...result} />
      {state && !decision && (path
        ? <FileActions state={state} disabled={disabled} decide={setDecision} />
        : <ConflictFiles state={state} pick={path => setTarget({ root, path })} disabled={disabled} />)}
      {state && decision && <ConfirmDetails state={state} decision={decision} />}
      {error && <div role="alert" className="git-tools-danger git-tools-message">
        {error} <Button type="link" disabled={disabled} onClick={() => {
          setError(''); setDecision(undefined); result.retry();
        }}>{t('client.gitConflict.reload')}</Button>
      </div>}
    </div>
  </Modal>;
}
