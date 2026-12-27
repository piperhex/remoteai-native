import { Button, Checkbox, Input, Radio, Typography } from 'antd';
import { ListPlus, PencilLine } from 'lucide-react';
import { useState } from 'react';
import type { GitGroup } from '../../remote-chat/gitExtras/workspace';
import { Confirm, Feedback, Refresh } from './Controls';
import { label, useQuery, type SectionProps } from './model';

export function Groups(props: SectionProps) {
  const list = useQuery(props.read, { action: 'groups' }, 'groups');
  const [name, setName] = useState('');
  const [editing, setEditing] = useState('');
  const groups = list.data?.groups ?? [];
  const members = new Set(props.selected.map(file => file.path));
  const canName = !!name.trim() && !groups.some(group => group.name === name.trim());
  const save = async (next: GitGroup[]) => {
    if (!list.data || !await props.write({ action: 'setGroups', groups: next, version: list.data.version })) return;
    setEditing(''); setName(''); list.refresh();
  };
  const move = (group: string, creating = false) => {
    const next = groups.map(item => ({ name: item.name, paths: item.paths.filter(path => !members.has(path)) }));
    if (creating) next.push({ name: group, paths: [] });
    next.find(item => item.name === group)?.paths.push(...members);
    return save(next);
  };
  const rename = () => save(groups.map(group =>
    group.name === editing ? { ...group, name: name.trim() } : group));
  return <div className="git-tools-stack">
    <Typography.Text type="secondary">{label('groupHint')}</Typography.Text>
    <div className="git-tools-row">
      <Input style={{ flex: 1, minWidth: '8em' }} value={name} aria-label={label('name')} maxLength={64}
        placeholder={label('name')} onChange={e => setName(e.target.value)} />
      <Button type="primary" disabled={!canName || !list.data || props.disabled}
        icon={editing ? <PencilLine size={15} /> : <ListPlus size={15} />}
        onClick={() => void (editing ? rename() : move(name.trim(), true))}>
        {label(editing ? 'rename' : 'newGroup')}</Button>
      {editing && <Button onClick={() => { setName(''); setEditing(''); }}>{label('cancel')}</Button>}
      <Refresh {...list} />
    </div>
    <Typography.Text>{label('selectionCount', { count: props.selected.length })}</Typography.Text>
    <Feedback {...list} retry={list.refresh} />
    <div className="git-tools-scroll git-extra-list">{groups.map(group => {
      const present = props.files.filter(file => group.paths.includes(file.path));
      return <div key={group.name} className="git-extra-group git-tools-stack">
        <div className="git-tools-row"><strong>{group.name}</strong>
          <span className="git-tools-muted">{present.length}</span></div>
        {present.map(file => <span className="git-tools-code" key={file.path}>{file.path}</span>)}
        <div className="git-tools-row">
          <Button size="small" disabled={!present.length || props.disabled}
            onClick={() => props.select(present)}>{label('selectGroup')}</Button>
          <Button size="small" disabled={!members.size || props.disabled}
            onClick={() => void move(group.name)}>{label('moveGroup')}</Button>
          <Button size="small" onClick={() => { setName(group.name); setEditing(group.name); }}
            disabled={props.disabled}>{label('rename')}</Button>
          <Confirm danger prompt={label('removeGroup')} disabled={props.disabled}
            onConfirm={() => save(groups.filter(item => group !== item))}>{label('remove')}</Confirm>
        </div>
      </div>;
    })}</div>
  </div>;
}

export function Ignore({ files, write, selected, disabled }: SectionProps) {
  const choices = files.filter(file => file.status === '??');
  const [path, setPath] = useState(selected.find(file => file.status === '??')?.path);
  const [local, setLocal] = useState(true);
  const file = choices.find(item => item.path === path);
  return <div className="git-tools-stack">
    <Typography.Text type="secondary">{label('ignoreHint')}</Typography.Text>
    <Radio.Group value={path} onChange={event => setPath(event.target.value)} className="git-tools-scroll git-extra-list">
      {choices.map(item => <div key={item.path} className="git-extra-item">
        <Radio value={item.path}>{item.path}</Radio></div>)}
    </Radio.Group>
    {!choices.length && <Typography.Text>{label('empty')}</Typography.Text>}
    <Checkbox checked={local} onChange={event => setLocal(event.target.checked)}>{label('ignoreLocal')}</Checkbox>
    <div><Button type="primary" disabled={disabled || !file}
      onClick={() => file && void write({ action: 'ignore', local, file: { path: file.path, version: file.version } })}>
      {label(local ? 'ignore' : 'ignoreShared')}</Button></div>
  </div>;
}
