import { useState } from 'react';
import { Button, Checkbox, Input, Segmented, Tag, Typography } from 'antd';
import { GitIcon } from '../views/GitIcon';
import type { GitSave } from '../../remote-chat/gitExtras/workspace';
import { getLocale, t } from '../../localization/browserClient';
import { DiffDialog, type FileChoice } from '../diff/DiffDialog';
import { DiffViewer } from '../diff/DiffViewer';
import { useViewOptions } from '../diff/DiffToolbar';
import { Confirm, Feedback, FilePicker, PatchActions, PatchView, Refresh } from './Controls';
import { label, selectedFiles, useQuery, type SectionProps } from './model';
import { SavedFiles } from './SavedFiles';

export const isShelf = (save: GitSave) => save.id.startsWith('shelf:');
export type SaveKind = 'shelf' | 'stash';
export type SaveProps = Pick<SectionProps, 'changes' | 'disabled' | 'write' | 'read' | 'selected'>;

export function Saves(props: SectionProps) {
  const [tab, setTab] = useState<'saved' | 'selected'>(props.selected.length ? 'selected' : 'saved');
  const [active, setActive] = useState<GitSave>();
  const list = useQuery(props.read, tab === 'saved' && !active ? { action: 'saves' } : undefined, 'saves');
  if (active) return <SavedDetail {...props} save={active} close={() => setActive(undefined)} />;
  return <div className="git-tools-stack">
    <div className="git-tools-row">
      <Segmented value={tab} onChange={value => setTab(value as typeof tab)} options={[
        { label: label('selected'), value: 'selected' }, { label: label('saved'), value: 'saved' },
      ]} />
      {tab === 'saved' && <Refresh {...list} />}
    </div>
    {tab === 'selected' ? <SaveSelection {...props} complete={() => setTab('saved')} /> : <>
      <Feedback {...list} retry={list.refresh} />
      {!list.data?.saves.length && list.data && <Typography.Text type="secondary">{label('emptySaved')}</Typography.Text>}
      <div className="git-tools-scroll git-extra-list">
        {list.data?.saves.map((save, index) => <button key={save.id + index} type="button"
          onClick={() => setActive(save)} className="git-extra-item git-extra-button">
          <GitIcon name={isShelf(save) ? 'shelve' : 'tag'} />
          <span className="git-extra-column"><strong>{save.name}</strong>
            <small>{new Date(save.date).toLocaleString(getLocale())}</small></span>
          <Tag>{label(save.pinned ? 'pinned' : isShelf(save) ? 'shelf' : 'stash')}</Tag>
        </button>)}
      </div>
    </>}
  </div>;
}

export function SaveSelection({ changes, selected, disabled, write, complete, kind }: SaveProps & {
  complete: () => void; kind?: SaveKind;
}) {
  const [name, setName] = useState('');
  const [keep, setKeep] = useState(false);
  const [include, setInclude] = useState(selected.some(file => file.status === '??'));
  if (!selected.length) return <Typography.Text type="secondary">{label('pickFirst')}</Typography.Text>;
  const save = async (shelve: boolean) => {
    if (!changes.head || !name.trim()) return;
    const input = { head: changes.head, files: selectedFiles(selected), name: name.trim(),
      keepIndex: !shelve && keep, includeUntracked: include };
    if (await write({ action: 'save', input, shelve })) complete();
  };
  const locked = disabled || !changes.head || !name.trim() || (!include && selected.some(f => f.status === '??'));
  return <div className="git-tools-stack">
    <Typography.Text>{label('selectionCount', { count: selected.length })}</Typography.Text>
    <Typography.Text type="secondary">{label('saveHint')}</Typography.Text>
    <div className="git-tools-scroll git-extra-list">{selected.map(file =>
      <div className="git-extra-item" key={file.path}>{file.path}</div>)}</div>
    <Input value={name} maxLength={80} onChange={e => setName(e.target.value)}
      aria-label={label('savedName')} placeholder={label('savedName')} />
    <div className="git-tools-row">
      <Checkbox checked={include} onChange={e => setInclude(e.target.checked)}>{label('includeUntracked')}</Checkbox>
      {kind !== 'shelf' && <Checkbox checked={keep} onChange={e => setKeep(e.target.checked)}>
        {label('keepIndex')}</Checkbox>}
    </div>
    <div className="git-tools-row">
      {kind !== 'shelf' && <Confirm primary prompt={label('saveHint')} disabled={locked}
        onConfirm={() => save(false)}>{label('stash')}</Confirm>}
      {kind !== 'stash' && <Confirm primary={kind === 'shelf'} prompt={label('saveHint')} disabled={locked || keep}
        onConfirm={() => save(true)}>{label('shelf')}</Confirm>}
    </div>
  </div>;
}

function SavedDiff({ save, active, choose, files, read, inline }: Pick<SaveProps, 'read'> & {
  save: GitSave; active: string; choose: (path: string) => void; files: FileChoice[]; inline?: boolean;
}) {
  const options = useViewOptions();
  const id = save.id;
  const target = { kind: 'saved' as const, id, path: active };
  const diff = useQuery(read, inline && !active ? undefined : { action: 'savedDiff', id, path: active }, 'diff');
  const feedback = <Feedback {...diff} retry={diff.refresh} />;
  if (!active) return <>{feedback}{diff.data && <PatchView text={diff.data.text} exportable />}</>;
  return <DiffDialog title={t('client.chat.fileChangeDetails')} path={active} close={() => choose('')}
    files={files} choose={choose}>
    {feedback}
    {diff.data && <>
      <DiffViewer key={JSON.stringify([id, active])} {...options} value={diff.data} path={active}
        labels={[t('client.chat.before'), save.name]}
        readBlame={side => read({ action: 'diffBlame', target, side }, 'diffBlame')}
        readSource={preview => read({ action: 'diffContext', target, preview }, 'diffContext')} />
      <div className="git-diff-actions"><PatchActions text={diff.data.text} downloadOnly /></div>
    </>}
  </DiffDialog>;
}

export function SavedDetail({ read, write, changes, save, close, disabled, inline }: SaveProps & {
  save: GitSave; close: () => void; inline?: boolean;
}) {
  const [active, setActive] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [index, setIndex] = useState(false);
  const [name, setName] = useState(save.name);
  const id = save.id;
  const list = useQuery(read, { action: 'savedFiles', id }, 'files');
  const edit = async (name: string | null) => {
    if (await write({ action: 'shelfEdit', id, name })) close();
  };
  const restore = async () => {
    if (changes.head && await write({ action: 'applySave', id, head: changes.head, paths: selected,
      restoreIndex: !selected.length && index })) close();
  };
  return <div className={inline ? 'git-saved-detail' : 'git-tools-stack'}>
    {!inline && <div className="git-tools-row"><Button type="text" onClick={close}>{label('back')}</Button>
      <GitIcon name="restore" /><strong>{save.name}</strong></div>}
    {isShelf(save) && <div className="git-tools-row">
      <Input value={name} aria-label={label('name')} maxLength={80} style={{ flex: 1 }}
        onChange={event => setName(event.target.value)} />
      <Button disabled={disabled || !name.trim() || name === save.name}
        onClick={() => void edit(name.trim())}>{label('rename')}</Button>
      <Confirm danger prompt={label('deleteShelf')} disabled={disabled}
        onConfirm={() => edit(null)}>{label('remove')}</Confirm>
    </div>}
    <Feedback {...list} retry={list.refresh} />
    {inline && list.data && <SavedFiles files={list.data.files} selected={selected} onSelect={setSelected}
      active={active} onView={path => setActive(active === path ? '' : path)} disabled={disabled} />}
    {!inline && list.data && <FilePicker files={list.data.files} selected={selected} onChange={setSelected}
      active={active} onView={path => setActive(active === path ? '' : path)} disabled={disabled} />}
    <SavedDiff {...{ read, inline, save, active }} choose={setActive} files={list.data?.files ?? []} />
    <Typography.Text type="secondary" className="git-saved-hint">{label('savedHint')}</Typography.Text>
    <div className="git-tools-row git-saved-actions">
      {!isShelf(save) && <Checkbox checked={!selected.length && index} disabled={!!selected.length}
        onChange={e => setIndex(e.target.checked)}>{label('restoreIndex')}</Checkbox>}
      <Confirm primary prompt={label('restoreConfirm')} disabled={disabled || !changes.head || !list.data?.files.length}
        onConfirm={restore}>{label(selected.length ? 'restoreSome' : 'restore')}</Confirm>
    </div>
  </div>;
}
