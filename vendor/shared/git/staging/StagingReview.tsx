import { Button, Checkbox, Modal, Popconfirm, Spin } from 'antd';
import { GitIcon } from '../views/GitIcon';
import { useEffect, useState } from 'react';
import { CopyButton } from '../../conversation/CopyButton';
import { displayError, t } from '../../localization/browserClient';
import { hasStaged, hasUnstaged, isMixed, type StagingDiff } from '../../remote-chat/gitExtras/staging';
import type { GitChange, GitReviewScope } from '../../remote-chat/gitTypes';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { useGitTheme } from '../views/gitTheme';
import { GitVirtualList } from '../views/GitVirtualList';
import { openingScope, stagingRequest, targetFile } from './model';
import { PatchView } from './PatchView';
import { SourceEditor, type Jump } from './SourceEditor';

interface PanelProps { panel: RemoteGit; connected: boolean }
interface DiffProps extends PanelProps {
  file: GitChange; scope: GitReviewScope; jump: (target: Jump) => void;
}
interface LineActionsProps extends DiffProps {
  patch: StagingDiff; picked: Set<number>; interactive: boolean;
}

function LineActions({ panel, file, scope, patch, picked, interactive }: LineActionsProps) {
  const disabled = panel.busy || !interactive || !picked.size;
  const staged = scope === 'staged';
  const mixed = isMixed(file) && !staged;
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
  return <>
    {mixed && <div className="git-tools-message git-tools-muted">{t('client.gitStaging.stageFirst')}</div>}
    <div className="git-tools-row git-stage-footer">
      <span>{t('client.gitStaging.partCount', { n: picked.size })}</span>
      {!staged && file.status !== '??' && (patch.canEdit || file.status.endsWith('D'))
        && <Popconfirm title={t('client.gitStaging.discardConfirm')}
        overlayStyle={{ maxWidth: 400 }} okText={t('client.git.rollBack')} cancelText={t('client.accounts.cancel')}
        disabled={disabled} onConfirm={() => change('discard')}>
        <Button danger type="text" disabled={disabled}>{t('client.gitStaging.discardLines')}</Button>
      </Popconfirm>}
      <Button disabled={disabled} type={mixed ? 'primary' : 'default'}
        onClick={() => void change(staged ? 'unstage' : 'stage')}>
        {t(staged ? 'client.gitStaging.unstageLines' : 'client.gitStaging.stageLines')}
      </Button>
      {!mixed && <Button type="primary" disabled={disabled} onClick={include}>{t('client.gitStaging.include')}</Button>}
    </div>
  </>;
}

function SelectedDiff(props: DiffProps) {
  const { panel, connected, file, scope, jump } = props;
  const { root, snapshot } = targetFile(panel, file);
  const client = panel.client.staging;
  const [ignore, setIgnore] = useState(false);
  const [words, setWords] = useState(true);
  const [split, setSplit] = useState(false);
  const [patch, setPatch] = useState<StagingDiff>();
  const [error, setError] = useState('');
  const saved = panel.activePart(file);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const { head, file: { path, version } } = snapshot;
  useEffect(() => {
    let valid = true;
    setError(''); setPatch(undefined); setPicked(new Set());
    if (!client || !connected) return;
    client(root, { action: 'diff', scope, head, file: { path, version }, ignoreWhitespace: ignore })
      .then(result => {
        if (!valid) return;
        if (result.kind !== 'diff') throw new Error('client.gitStaging.unavailable');
        setPatch(result);
        if (saved?.digest === result.digest && saved.scope === scope) setPicked(new Set(saved.lines));
      }).catch(reason => { if (valid) setError(displayError(reason)); });
    return () => { valid = false; };
  }, [client, root, connected, scope, head, path, version, ignore, saved]);

  const toggle = (offsets: number[]) => setPicked(current => {
    const next = new Set(current);
    const remove = offsets.every(offset => next.has(offset));
    for (const offset of offsets) {
      if (remove) next.delete(offset); else next.add(offset);
    }
    return next;
  });
  const edit = (line: number) => jump({ root, snapshot, path: file.path, line });
  const interactive = !!patch?.canSplit && !ignore && connected && !panel.busy;
  return <div className="git-tools-stack git-stage-detail">
    <div className="git-tools-row">
      <div className="git-view-toggle">
        {(['unstaged', 'staged'] as const).map(side => <button key={side} type="button"
          aria-pressed={scope === side} disabled={side === 'staged' ? !hasStaged(file) : !hasUnstaged(file)}
          onClick={() => panel.setStagingReview({ path: file.path, scope: side })}>
          {t(side === 'staged' ? 'client.git.staged' : 'client.git.unstaged')}
        </button>)}
      </div>
      <Button size="small" type="text" onClick={() => setSplit(!split)} aria-pressed={split}>
        {t(split ? 'client.chat.unified' : 'client.chat.sideBySide')}
      </Button>
      <Checkbox checked={ignore} onChange={event => setIgnore(event.target.checked)}>
        {t('client.gitStaging.ignoreWhitespace')}</Checkbox>
      <Checkbox checked={words} onChange={event => setWords(event.target.checked)}>
        {t('client.gitStaging.wordHighlight')}</Checkbox>
      {patch?.canEdit && <Button type="text" size="small" icon={<GitIcon name="code" size={15} />}
        onClick={() => edit(1)}>
        {t('client.gitStaging.jump')}</Button>}
      {patch && <CopyButton text={patch.text} label={t('client.chat.copyDiff')} />}
    </div>
    {!patch && !error && connected && <Spin />}
    {error && <p className="git-tools-message git-tools-danger" role="alert">{error}</p>}
    {patch && <>
      {patch.truncated && <div className="git-tools-message">{t('client.git.thisDiffIsLargeOnlyPartOfItIsShown')}</div>}
      <PatchView key={patch.digest} path={file.path} text={patch.text} split={split} words={words}
        picked={picked} toggle={interactive ? toggle : undefined} jump={patch.canEdit ? edit : undefined} />
      {interactive ? <LineActions {...props} patch={patch} picked={picked} interactive={interactive} />
        : <div className="git-tools-message git-tools-muted">{t(ignore ? 'client.gitStaging.hiddenWhitespace'
          : 'client.gitStaging.cannotSplit')}</div>}
    </>}
  </div>;
}

const rowKey = (file: GitChange) => file.path;

export function StagingReview({ panel, connected }: PanelProps) {
  const [jump, setJump] = useState<Jump | null>(null);
  const theme = useGitTheme();
  const review = panel.stagingReview;
  if (!review) return null;
  const files = panel.changes?.files.filter(file => !file.conflict && !file.submodule) ?? [];
  const active = files.findIndex(file => file.path === review.path);
  const file = files[active];
  const show = (target: GitChange) => panel.setStagingReview({ path: target.path, scope: openingScope(panel, target) });
  const move = (step: number) => show(files[(active + step + files.length) % files.length]);
  const canClose = !panel.busy && !jump;
  return <Modal open centered width={1140} title={t('client.gitStaging.review')} footer={null}
    className="git-tools-modal git-stage-modal" style={theme} maskClosable={canClose} keyboard={canClose}
    closable={canClose} onCancel={() => { if (canClose) panel.setStagingReview(null); }}>
    {jump ? <SourceEditor panel={panel} connected={connected} jump={jump} onReturn={() => setJump(null)} />
      : file ? <div className="git-tools-stack">
        <div className="git-tools-row">
          <Button size="small" type="text" icon={<GitIcon name="back" size={15} />}
            aria-label={t('client.gitStaging.previousFile')}
            disabled={files.length < 2} onClick={() => move(-1)} />
          <span>{active + 1} / {files.length}</span>
          <Button size="small" type="text" icon={<GitIcon name="forward" size={15} />}
            aria-label={t('client.gitStaging.nextFile')}
            disabled={files.length < 2} onClick={() => move(1)} />
          <strong>{file.path}</strong>
        </div>
        <div className="git-stage-layout">
          <GitVirtualList items={files} className="git-stage-files git-tools-scroll" itemKey={rowKey}
            label={t('client.gitStaging.showFiles')}>
            {target => <button type="button" aria-current={file.path === target.path}
              aria-label={t('client.gitStaging.reviewFile', { path: target.path })} onClick={() => show(target)}>
              {target.path}</button>}
          </GitVirtualList>
          <SelectedDiff key={JSON.stringify([file.path, file.version, review.scope])}
            panel={panel} connected={connected}
            file={file} scope={review.scope} jump={setJump} />
        </div>
      </div> : <p role="alert">{t('client.gitStaging.stalePreview')}</p>}
    {panel.error && <p role="alert" className="git-tools-message git-tools-danger">{displayError(panel.error)}</p>}
    {!connected && <p role="alert">{t('client.git.connectToYourComputerToUseGit')}</p>}
  </Modal>;
}
