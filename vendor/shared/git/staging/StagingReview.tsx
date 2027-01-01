import { Button, Popconfirm, Spin } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { displayError, t } from '../../localization/browserClient';
import { hasStaged, hasUnstaged, isMixed, type StagingDiff } from '../../remote-chat/gitExtras/staging';
import type { GitChange, GitReviewScope } from '../../remote-chat/gitTypes';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { DiffDialog } from '../diff/DiffDialog';
import { DiffViewer } from '../diff/DiffViewer';
import { originalText, type EditPosition } from '../diff/editPosition';
import { contextReader } from '../diff/context';
import { blameReader } from '../diff/useDiffBlame';
import { filteredReader } from '../diff/filtered';
import { useViewOptions } from '../diff/DiffToolbar';
import { GitIcon } from '../views/GitIcon';
import { openingScope, stagingRequest, targetFile } from './model';
import { SourceEditor } from './SourceEditor';
import { useSourceEdit, useWorkingSource, type Jump } from './useSourceEdit';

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
  // A filtered review needs the same snapshot's unfiltered changes, never a patch from another scope or version.
  const loader = useMemo(() => {
    let full: StagingDiff | undefined;
    const read = async (ignoreWhitespace: boolean) => {
      const result = await client?.(root, { action: 'diff', scope, head, file: { path, version }, ignoreWhitespace });
      if (result?.kind !== 'diff') throw new Error('client.gitStaging.unavailable');
      if (!ignoreWhitespace) full = result;
      return result;
    };
    return { read, original: async () => full ?? read(false), cached: () => full };
  }, [client, root, connected, scope, head, path, version]);
  useEffect(() => {
    let valid = true;
    setError(''); setPatch(undefined);
    if (!client || !connected) return;
    loader.read(view.ignore).then(result => { if (valid) setPatch(result); })
      .catch(reason => { if (valid) setError(displayError(reason)); });
    return () => { valid = false; };
  }, [client, connected, loader, view.ignore]);
  return { patch, error, root, snapshot, loader };
}

function SelectedDiff(props: DiffProps) {
  const { panel, connected, file, scope, jump, view } = props;
  const { patch, error, root, snapshot, loader } = usePatch(props);
  const staged = scope === 'staged';
  const working = !staged && !!patch?.canEdit && connected;
  const owner = panel.changes?.workspaces?.find(item => item.root === root) ?? panel.changes;
  const current = useWorkingSource(panel, { root, snapshot, branch: owner?.branch ?? null }, working);
  if (error) return <p className="git-diff-note" role="alert">{error}</p>;
  if (!patch) return connected ? <div className="git-diff-loading"><Spin /></div> : null;
  const { picked, toggle } = props.getDraft(props, patch);
  const create = !panel.busy && current.create;
  const target = { kind: 'staging' as const, ...snapshot, scope, digest: patch.digest, ignoreWhitespace: view.ignore };
  const readSource = working ? current.context
    : contextReader(panel.client, root, target, patch.canEdit && !hasUnstaged(file));
  const interactive = patch.canSplit && !view.ignore && connected && !panel.busy;
  const base = !staged && hasStaged(file) ? t('client.git.staged')
    : snapshot.head?.slice(0, 8) ?? t('client.chat.before');
  const right = t(staged ? 'client.git.staged' : 'client.gitTimeline.workspace');
  const editCurrent = (point: EditPosition, split: boolean) => {
    if (!create || !current.source || current.source.readOnly) return;
    // A clipped diff can still reference a complete editable file. Never synthesize its missing left side.
    const full = view.ignore ? loader.cached() : patch;
    const original = full && !full.truncated ? originalText(file.path, full.text, current.source.text) : undefined;
    jump({ ...point, path: file.path, draft: create(),
      inline: original === undefined ? undefined : { ...point, base, original, split } });
  };
  return <>
    <DiffViewer key={patch.digest} {...props} path={file.path} value={patch} canIgnore labels={[base, right]}
      readBlame={blameReader(panel.client.workspace, root, target)}
      selection={interactive ? { picked, toggle } : undefined}
      jump={create ? line => jump({ line, path: file.path, draft: create() }) : undefined}
      editCurrent={create && !current.source?.readOnly ? editCurrent : undefined}
      readSource={view.ignore && readSource ? filteredReader(readSource, file.path, patch.text, loader.original)
        : readSource} showShortFiles />
    {interactive ? <LineActions {...props} patch={patch} picked={picked} interactive={interactive} />
      : <div className="git-diff-note">{t(view.ignore ? 'client.gitStaging.hiddenWhitespace'
        : 'client.gitStaging.cannotSplit')}</div>}
  </>;
}

function ScopeSwitch({ panel, file, scope, change }: {
  panel: RemoteGit; file: GitChange; scope: GitReviewScope; change: (side: GitReviewScope) => void;
}) {
  return <div className="git-diff-scope">
    {(['unstaged', 'staged'] as const).map(side => <button key={side} type="button"
      aria-pressed={scope === side} disabled={panel.busy || (side === 'staged' ? !hasStaged(file) : !hasUnstaged(file))}
      onClick={() => { if (scope !== side) change(side); }}>
      {t(side === 'staged' ? 'client.git.staged' : 'client.git.unstaged')}
    </button>)}
  </div>;
}

export function StagingReview({ panel, connected }: PanelProps) {
  const { jump, setJump, leave } = useSourceEdit(panel, connected);
  const getDraft = useLineDrafts();
  const options = useViewOptions();
  const review = panel.stagingReview;
  if (!review) return null;
  const files = panel.changes?.files.filter(file => !file.conflict && !file.submodule) ?? [];
  const file = files.find(item => item.path === review.path);
  const show = (path: string) => {
    const target = files.find(item => item.path === path);
    if (target) void leave(() => panel.setStagingReview({ path, scope: openingScope(panel, target) }));
  };
  const scope = file && (review.scope === 'staged' ? !hasStaged(file) : !hasUnstaged(file))
    ? openingScope(panel, file) : review.scope;
  const close = () => panel.setStagingReview(null);
  const fullSource = jump && !jump.inline;
  const change = (scope: GitReviewScope) => void leave(() => panel.setStagingReview({ path: review.path, scope }));
  return <DiffDialog path={review.path} title={t('client.gitStaging.review')} files={files}
    choose={fullSource || !connected ? undefined : show} close={() => void leave(close)}
    locked={panel.busy || !!fullSource} header={file && !fullSource &&
      <ScopeSwitch panel={panel} file={file} scope={jump ? review.scope : scope} change={change} />}>
    {jump ? <SourceEditor connected={connected} jump={jump} {...options}
      onReturn={discard => void leave(undefined, discard)} />
      : file ? <SelectedDiff key={JSON.stringify([file.path, file.version, scope])} {...options}
        panel={panel} connected={connected} file={file} scope={scope} jump={setJump} getDraft={getDraft} />
      : <p role="alert" className="git-diff-note">{t('client.gitStaging.stalePreview')}</p>}
    {panel.error && <p role="alert" className="git-diff-note">{displayError(panel.error)}</p>}
    {!connected && <p role="alert" className="git-diff-note">{t('client.git.connectToYourComputerToUseGit')}</p>}
  </DiffDialog>;
}
