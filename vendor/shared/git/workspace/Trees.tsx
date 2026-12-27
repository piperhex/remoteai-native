import { useEffect, useState } from 'react';
import { Button, Checkbox, Input, Segmented, Select, Typography } from 'antd';
import { ArrowRightLeft, GitFork, LockKeyhole } from 'lucide-react';
import type { GitWorktree, WorkspaceRequest } from '../../remote-chat/gitExtras/workspace';
import { inspectSync, type SyncRepository } from '../../remote-chat/gitExtras/sync';
import { Confirm, Feedback, FilePicker, PatchView, Refresh } from './Controls';
import { label, useQuery, type SectionProps } from './model';

const treeName = (tree: GitWorktree) => tree.branch || tree.head.slice(0, 10);
type TreeProps = SectionProps & { trees: GitWorktree[]; refresh: () => void };

export function Trees(props: SectionProps) {
  const [mode, setMode] = useState<'treeList' | 'newTree' | 'compare'>('treeList');
  const list = useQuery(props.read, { action: 'trees' }, 'trees');
  const trees = list.data?.trees ?? [];
  const input = { ...props, trees, refresh: list.refresh };
  return <div className="git-tools-stack">
    <div className="git-tools-row git-tree-modes">
      <Segmented value={mode} onChange={setMode} options={(['treeList', 'newTree', 'compare'] as const)
        .map(value => ({ value, label: label(value) }))} />
      <Refresh {...list} />
    </div>
    <Feedback {...list} retry={list.refresh} />
    {mode === 'treeList' && list.data && <TreeList {...input} />}
    {mode === 'newTree' && <CreateTree {...input} complete={() => setMode('treeList')} />}
    {mode === 'compare' && list.data && <CompareTrees {...input} />}
  </div>;
}

function TreeList({ trees, disabled, write, refresh, switchTree }: TreeProps) {
  const [moving, setMoving] = useState('');
  const [name, setName] = useState('');
  const missing = trees.filter(tree => tree.prunable && !tree.locked).map(tree => tree.path);
  const manage = async (tree: GitWorktree, operation: Extract<WorkspaceRequest, { action: 'manageTree' }>['operation']) => {
    if (await write({ action: 'manageTree', head: tree.head, path: tree.path, operation,
      ...(operation === 'move' && { name: name.trim() }) })) {
      setMoving(''); setName(''); refresh();
    }
  };
  const prune = async () => {
    if (await write({ action: 'pruneTrees', paths: missing })) refresh();
  };
  return <>
    <Typography.Text type="secondary">{label('workingHere')}</Typography.Text>
    <div className="git-tools-scroll git-extra-list">{trees.map(tree => <section key={tree.path}
      className="git-extra-group git-tools-stack" data-active={tree.current}>
      <div className="git-tools-row"><GitFork size={15} /><strong>{treeName(tree)}</strong>
        {tree.current && <span className="git-extra-badge">{label('current')}</span>}
        {tree.primary && <small>{label('primary')}</small>}
        {tree.locked && <LockKeyhole size={14} aria-label={label('locked')} />}
        {tree.prunable ? <span>{label('missing')}</span> : tree.dirty !== null &&
          <Typography.Text type={tree.dirty ? 'warning' : 'secondary'}>{label(tree.dirty ? 'dirty' : 'clean')}</Typography.Text>}
      </div>
      <span className="git-tools-code">{tree.path}</span>
      {!tree.current && !tree.prunable && <div className="git-tools-row">
        <Button size="small" disabled={disabled} onClick={() => switchTree(tree.path)}>{label('open')}</Button>
        {!tree.primary && <>
          <Button size="small" disabled={disabled} onClick={() => void manage(tree, tree.locked ? 'unlock' : 'lock')}>
            {label(tree.locked ? 'unlock' : 'lock')}</Button>
          <Button size="small" disabled={disabled || tree.locked}
            onClick={() => { setMoving(tree.path); setName(''); }}>{label('move')}</Button>
          <Confirm danger disabled={disabled || tree.locked || !!tree.dirty || tree.removable === false} prompt={label('removeTree')}
            onConfirm={() => manage(tree, 'remove')}>{label('remove')}</Confirm>
        </>}
      </div>}
      {moving === tree.path && <div className="git-tools-row">
        <Input style={{ flex: 1 }} aria-label={label('folderName')} placeholder={label('folderName')}
          value={name} maxLength={80} onChange={e => setName(e.target.value)} />
        <Button disabled={disabled || !name.trim()} onClick={() => void manage(tree, 'move')}>{label('confirm')}</Button>
        <Button onClick={() => setMoving('')}>{label('cancel')}</Button>
      </div>}
    </section>)}</div>
    {missing.length > 0 && <div><Confirm prompt={label('pruneConfirm')} disabled={disabled}
      onConfirm={prune}>{label('prune')}</Confirm></div>}
  </>;
}

function CreateTree({ repo, changes, write, refresh, complete, syncClient, disabled }: TreeProps & { complete: () => void }) {
  const [sync, setSync] = useState<SyncRepository>();
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    if (!syncClient) return;
    let active = true;
    inspectSync(syncClient, repo.root).then(next => { if (active) setSync(next); })
      .catch(reason => { if (active) setError(reason); });
    return () => { active = false; };
  }, [syncClient, repo.root]);
  const [branch, setBranch] = useState('');
  const [existing, setExisting] = useState(false);
  const [target, setTarget] = useState('');
  const refs = sync?.refs ?? [];
  const base = refs.find(ref => ref.ref === target)?.commit ?? (existing ? undefined : changes.head);
  const options = refs.filter(ref => ref.commit && (!existing ||
    (ref.kind === 'branch' && !ref.occupied && ref.name !== changes.branch)))
    .map(ref => ({ label: ref.name, value: ref.ref }));
  const name = existing ? refs.find(ref => ref.ref === target)?.name : branch.trim();
  return <div className="git-tools-stack">
    <Feedback error={error} />
    <Typography.Text type="secondary">{label('treeHint')}</Typography.Text>
    <Checkbox checked={existing} disabled={!refs.length}
      onChange={e => { setExisting(e.target.checked); setTarget(''); }}>{label('existingBranch')}</Checkbox>
    <span>{label('base')}</span>
    <Select aria-label={label('base')} showSearch optionFilterProp="label" placeholder={label('base')}
      value={target || (existing ? undefined : '')}
      options={existing ? options : [{ value: '', label: changes.branch || changes.head?.slice(0, 8) || repo.path }, ...options]}
      onChange={setTarget} />
    {!existing && <Input aria-label={label('newBranch')} placeholder={label('newBranch')}
      value={branch} maxLength={160} onChange={e => setBranch(e.target.value)} />}
    <div><Button type="primary" disabled={disabled || !name || !base} onClick={async () => {
      if (name && base && await write({ action: 'newTree', branch: name, base, existing })) {
        refresh(); complete();
      }
    }}>{label('newTree')}</Button></div>
  </div>;
}

function CompareTrees({ trees, disabled, read, write }: TreeProps) {
  const options = trees.filter(tree => !tree.prunable && tree.head)
    .map(tree => ({ value: tree.path, label: treeName(tree) }));
  const [left, setLeft] = useState('');
  const [right, setRight] = useState(trees.find(tree => !tree.current && !tree.prunable)?.path);
  const [selected, setSelected] = useState<string[]>([]);
  const [active, setActive] = useState('');
  const pair = right && right !== left ? { left, right } : undefined;
  const list = useQuery(read, pair && { action: 'treeFiles', pair }, 'treeFiles');
  const version = list.data?.version;
  const diff = useQuery(read, active && pair && version
    ? { action: 'treeDiff', pair, path: active, version } : undefined, 'diff');
  const incoming = useQuery(read, selected.length && pair && version
    ? { action: 'acceptPreview', pair, paths: selected, version } : undefined, 'diff');
  const reset = () => { setSelected([]); setActive(''); };
  const accept = async () => {
    if (pair && version && incoming.data && await write({ action: 'acceptFiles', pair, paths: selected, version })) {
      reset(); list.refresh();
    }
  };
  return <div className="git-tools-stack">
    <div className="git-tools-row">
      <Select aria-label={label('left')} className="git-extra-flex" value={left}
        options={[{ label: label('basePair'), value: '' }, ...options.filter(option => option.value !== right)]}
        onChange={value => { reset(); setLeft(value); }} />
      <ArrowRightLeft size={16} />
      <Select aria-label={label('right')} className="git-extra-flex" value={right} placeholder={label('right')}
        options={options.filter(item => item.value !== left && !trees.find(t => t.path === item.value)?.current)}
        onChange={value => { reset(); setRight(value); }} />
    </div>
    <Typography.Text type="secondary">{label('acceptHint')}</Typography.Text>
    <Feedback {...list} retry={list.refresh} />
    {!pair || list.data?.files.length === 0 ? <span>{label('nothing')}</span> : null}
    {list.data && <FilePicker files={list.data.files} selected={selected} onChange={setSelected}
      active={active} onView={setActive} disabled={disabled} />}
    <Feedback {...diff} retry={diff.refresh} />
    {diff.data && (!selected.length || !!left) && <PatchView text={diff.data.text} />}
    <Feedback {...incoming} retry={incoming.refresh} />
    {incoming.data && <>
      <strong>{label('preview')} · {label('accept')}</strong>
      <PatchView text={incoming.data.text} />
    </>}
    <div><Confirm primary disabled={disabled || !version || !selected.length || !incoming.data}
      prompt={label('acceptConfirm')} onConfirm={accept}>{label('accept')}</Confirm></div>
  </div>;
}
