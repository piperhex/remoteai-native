import { Button, Popconfirm, Spin } from 'antd';
import { useEffect, useState } from 'react';
import { displayError, t } from '../../localization/browserClient';
import { hasStaged, hasUnstaged, isMixed, type StagingDiff } from '../../remote-chat/gitExtras/staging';
import type { GitChange, GitReviewScope } from '../../remote-chat/gitTypes';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { DiffDialog } from '../diff/DiffDialog';
import { DiffViewer } from '../diff/DiffViewer';
import { useViewOptions } from '../diff/DiffToolbar';
import { GitIcon } from '../views/GitIcon';
import { openingScope, stagingRequest, targetFile } from './model';
import { SourceEditor, type Jump } from './SourceEditor';

interface PanelProps { panel: RemoteGit; connected: boolean }
interface DiffProps extends PanelProps, ReturnType<typeof useViewOptions> {
  file: GitChange; scope: GitReviewScope; jump: (target: Jump) => void;
  getDraft: ReturnType<typeof useLineDrafts>;
}
interface LineActionsProps extends DiffProps {
  patch: StagingDiff; picked: Set<number>; interactive: boolean;
}

function LineActions({ panel, file, scope, patch, picked, interactive }: LineActionsProps) {
  const disabled = panel.busy || !interactive || !picked.size;
  const staged = scope === 'staged';
  const mixed = isMixed(file) && !staged;
  const stageLabel = t(staged ? 'client.gitStaging.unstageLines' : 'client.gitStaging.stageLines');
  const discardLabel = t('client.gitStaging.discardLines');
  const includeLabel = t('client.gitStaging.include');
  const part = { lines: [...picked].sort((a, b) => a - b), digest: patch.digest };
  const include = () => {
    if (!panel.selected[file.path]) panel.toggle(file);
    panel.setPart(file, { ...part, scope, path: file.path });
    panel.setStagingReview(null);
  };
  const change = (action: 'stage' | 'unstage' | 'discard') => panel.runGitTask(async () => {
    const { root, snapshot } = targetFile(panel, file);
    const result = await stagingRequest(panel, root, action === 'discard' ? { action, ...snapshot, part }
      : { action, files: [snapshot.file], head: snapshot.head, part });
    if (result.kind !== 'done') throw new Error('client.gitStaging.unavailable');
    panel.setStagingReview(null);
  }, action === 'discard' ? 'client.gitStaging.discarded'
    : action === 'stage' ? 'client.gitStaging.staged' : 'client.gitStaging.unstaged');
  return <div className="git-diff-actions">
    {mixed && <div className="git-tools-message git-tools-muted">{t('client.gitStaging.stageFirst')}</div>}
    <div className="git-tools-row git-stage-footer">
      <span>{t('client.gitStaging.partCount', { n: picked.size })}</span>
      {!staged && file.status !== '??' && (patch.canEdit || file.status.endsWith('D'))
        && <Popconfirm title={t('client.gitStaging.discardConfirm')}
        overlayStyle={{ maxWidth: 400 }} okText={t('client.git.rollBack')} cancelText={t('client.accounts.cancel')}
        disabled={disabled} onConfirm={() => change('discard')}>
        <Button danger type="text" disabled={disabled} title={discardLabel} aria-label={discardLabel}>
          <GitIcon name="rollback" /><span>{discardLabel}</span>
        </Button>
      </Popconfirm>}
      <Button disabled={disabled} type={mixed ? 'primary' : 'default'} title={stageLabel} aria-label={stageLabel}
        onClick={() => void change(staged ? 'unstage' : 'stage')}>
        <GitIcon name={staged ? 'remove' : 'add'} /><span>{stageLabel}</span>
      </Button>
      {!mixed && <Button type="primary" disabled={disabled} onClick={include} title={includeLabel}
        aria-label={includeLabel}><GitIcon name="check" /><span>{includeLabel}</span></Button>}
    </div>
  </div>;
}

/** Preserve local selections between files, never across a different patch or a new dialog. */
function useLineDrafts() {
  const [drafts, update] = useState(() => new Map<string, Set<number>>());
  return (props: Pick<DiffProps, 'panel' | 'file' | 'scope'>, patch: StagingDiff) => {
    const { panel, file, scope } = props;
    const saved = panel.activePart(file);
    const key = JSON.stringify([file.path, file.version, scope, patch.digest]);
    const matches = saved?.digest === patch.digest && saved.scope === scope;
    const picked = drafts.get(key) ?? new Set(matches ? saved.lines : []);
    const toggle = (offsets: number[]) => update(current => {
      const next = new Set(current.get(key) ?? picked);
      const remove = offsets.every(offset => next.has(offset));
      for (const offset of offsets) {
        if (remove) next.delete(offset);
        else next.add(offset);
      }
      return new Map(current).set(key, next);
    });
    return { picked, toggle };
  };
}

function usePatch({ panel, file, scope, connected, view }: DiffProps) {
  const { root, snapshot } = targetFile(panel, file);
  const client = panel.client.staging;
  const [patch, setPatch] = useState<StagingDiff>();
  const [error, setError] = useState('');
  const { head, file: { path, version } } = snapshot;
  useEffect(() => {
    let valid = true;
    setError(''); setPatch(undefined);
    if (!client || !connected) return;
    client(root, { action: 'diff', scope, head, file: { path, version }, ignoreWhitespace: view.ignore })
      .then(result => {
        if (!valid) return;
        if (result.kind !== 'diff') throw new Error('client.gitStaging.unavailable');
        setPatch(result);
      }).catch(reason => { if (valid) setError(displayError(reason)); });
    return () => { valid = false; };
  }, [client, root, connected, scope, head, path, version, view.ignore]);
  return { patch, error, root, snapshot };
}

function SelectedDiff(props: DiffProps) {
  const { panel, connected, file, scope, jump, view } = props;
  const { patch, error, root, snapshot } = usePatch(props);
  if (error) return <p className="git-diff-note" role="alert">{error}</p>;
  if (!patch) return connected ? <div className="git-diff-loading"><Spin /></div> : null;
  const { picked, toggle } = props.getDraft(props, patch);
  const edit = (line: number) => jump({ root, snapshot, path: file.path, line });
  const readSource = async () => {
    const result = await stagingRequest(panel, root, { action: 'source', ...snapshot });
    if (result.kind !== 'source') throw new Error('client.gitStaging.sourceUnavailable');
    return result.text;
  };
  const staged = scope === 'staged';
  const working = !staged || !hasUnstaged(file);
  const interactive = patch.canSplit && !view.ignore && connected && !panel.busy;
  const base = !staged && hasStaged(file) ? t('client.git.staged')
    : snapshot.head?.slice(0, 8) ?? t('client.chat.before');
  const right = t(staged ? 'client.git.staged' : 'client.gitTimeline.workspace');
  return <>
    <DiffViewer {...props} path={file.path} value={patch} canIgnore labels={[base, right]}
      selection={interactive ? { picked, toggle } : undefined} jump={patch.canEdit && !panel.busy ? edit : undefined}
      readSource={patch.canEdit && working && !view.ignore ? readSource : undefined} />
    {interactive ? <LineActions {...props} patch={patch} picked={picked} interactive={interactive} />
      : <div className="git-diff-note">{t(view.ignore ? 'client.gitStaging.hiddenWhitespace'
        : 'client.gitStaging.cannotSplit')}</div>}
  </>;
}

function ScopeSwitch({ panel, file, scope }: { panel: RemoteGit; file: GitChange; scope: GitReviewScope }) {
  return <div className="git-diff-scope">
    {(['unstaged', 'staged'] as const).map(side => <button key={side} type="button"
      aria-pressed={scope === side} disabled={panel.busy || (side === 'staged' ? !hasStaged(file) : !hasUnstaged(file))}
      onClick={() => panel.setStagingReview({ path: file.path, scope: side })}>
      {t(side === 'staged' ? 'client.git.staged' : 'client.git.unstaged')}
    </button>)}
  </div>;
}

export function StagingReview({ panel, connected }: PanelProps) {
  const [jump, setJump] = useState<Jump | null>(null);
  const getDraft = useLineDrafts();
  const options = useViewOptions();
  const review = panel.stagingReview;
  if (!review) return null;
  const files = panel.changes?.files.filter(file => !file.conflict && !file.submodule) ?? [];
  const file = files.find(item => item.path === review.path);
  const show = (path: string) => {
    const target = files.find(item => item.path === path);
    if (target) panel.setStagingReview({ path, scope: openingScope(panel, target) });
  };
  const scope = file && (review.scope === 'staged' ? !hasStaged(file) : !hasUnstaged(file))
    ? openingScope(panel, file) : review.scope;
  return <DiffDialog path={review.path} title={t('client.gitStaging.review')} files={files}
    choose={jump || !connected ? undefined : show} close={() => panel.setStagingReview(null)}
    locked={panel.busy || !!jump} header={file && !jump && <ScopeSwitch panel={panel} file={file} scope={scope} />}>
    {jump ? <SourceEditor panel={panel} connected={connected} jump={jump} onReturn={() => setJump(null)} />
      : file ? <SelectedDiff key={JSON.stringify([file.path, file.version, scope])} {...options}
        panel={panel} connected={connected} file={file} scope={scope} jump={setJump} getDraft={getDraft} />
      : <p role="alert" className="git-diff-note">{t('client.gitStaging.stalePreview')}</p>}
    {panel.error && <p role="alert" className="git-diff-note">{displayError(panel.error)}</p>}
    {!connected && <p role="alert" className="git-diff-note">{t('client.git.connectToYourComputerToUseGit')}</p>}
  </DiffDialog>;
}
