import { Button, Checkbox, Input } from 'antd';
import { ChevronDown, ChevronRight, GitBranch, Network, Plus, Tag } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { t } from '../../localization/browserClient';
import { snapshotOf, type SyncMethod, type SyncRef, type SyncRequest } from '../../remote-chat/gitExtras/sync';
import { MethodPicker } from './common';
import { Comparison, RefPicker, resolveRef } from './Comparison';
import type { SettingsProps } from './Settings';

type Operation = 'create' | 'rename' | 'switch' | 'delete' | 'integrate' | 'compare' | 'push';
interface RefProps extends SettingsProps {
  tags: boolean; createFrom?: string; onBack: () => void; onRemove: (ref: SyncRef) => void;
}

export function ReferenceManager(props: RefProps) {
  const { repo, writer, tags, createFrom } = props;
  const [query, setQuery] = useState('');
  const [active, setActive] = useState<SyncRef>();
  const [operation, setOperation] = useState<Operation | null>(createFrom ? 'create' : null);
  const filtered = repo.refs.filter(ref => tags === (ref.kind === 'tag')
    && ref.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const manage = (operation: Operation) => { writer.clear(); setOperation(operation); };
  const back = () => { writer.clear(); setOperation(null); props.onBack(); };
  if (operation) return <div className="git-tools-stack">
    <div className="git-tools-row">
      <Button type="text" onClick={back} disabled={writer.disabled}>{t('client.gitSync.back')}</Button>
      {active && <strong>{active.name} · {active.id.slice(0, 10)}</strong>}
    </div>
    {operation === 'create' ? <CreateRef {...props} active={active} />
      : operation === 'compare' && active ? <Comparison host={props.host} repo={repo} initial={active.ref} />
      : active && <EditRef {...props} operation={operation} active={active} />}
  </div>;
  return <>
    <div className="git-tools-row git-sync-tools">
      <Input className="git-sync-grow" value={query}
        onChange={event => { setQuery(event.target.value); setActive(undefined); }}
        aria-label={t('client.gitSync.filter')} placeholder={t('client.gitSync.filter')} allowClear />
      <Button icon={<Plus size={15} />} disabled={writer.disabled || !repo.head}
        onClick={() => { setActive(undefined); manage('create'); }}>
        {t(tags ? 'client.gitSync.createTag' : 'client.gitSync.createBranch')}</Button>
    </div>
    {!repo.head && <p className="git-tools-message">{t('client.gitSync.noCommits')}</p>}
    <div className="git-sync-list" role="group"
      aria-label={t(tags ? 'client.gitSync.tags' : 'client.gitSync.branches')}>
      {filtered.map(ref => {
        const Icon = ref.kind === 'tag' ? Tag : ref.kind === 'remote' ? Network : GitBranch;
        const selected = active?.ref === ref.ref;
        return <button className="git-sync-row" key={ref.ref} type="button" aria-pressed={selected}
          disabled={writer.disabled} onClick={() => { writer.clear(); setActive(selected ? undefined : ref); }}>
          {selected ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <Icon size={16} /><span className="git-sync-label">{ref.name}</span>
          {ref.kind === 'branch' && ref.name === repo.branch && <small>{t('client.gitSync.current')}</small>}
          {ref.occupied && <small>{t('client.git.usedByAnotherWorktree')}</small>}
          <code>{ref.id.slice(0, 8)}</code>
        </button>;
      })}
      {!filtered.length && <p className="git-tools-muted">{t('client.gitSync.noRefs')}</p>}
    </div>
    {active && <RefActions {...props} active={active} manage={manage} />}
  </>;
}

type Active = RefProps & { active: SyncRef };
function RefActions({ host, repo, active, manage }: Active & { manage: (action: Operation) => void }) {
  const current = active.kind === 'branch' && active.name === repo.branch;
  const occupied = active.occupied;
  const branch = active.kind === 'branch';
  const actions = useRef<HTMLDivElement>(null);
  useEffect(() => { actions.current?.scrollIntoView?.({ block: 'nearest' }); }, [active]);
  return <div ref={actions} className="git-sync-box git-tools-stack">
    <strong>{active.name} · {active.id.slice(0, 10)}</strong>
    <div className="git-tools-row git-sync-actions">
      {!current && <Button disabled={occupied || !active.commit} onClick={() => manage('switch')}>
        {t(active.kind === 'tag' ? 'client.gitSync.checkoutTag' : 'client.git.switchBranch')}</Button>}
      <Button disabled={!active.commit} onClick={() => manage('compare')}>{t('client.gitSync.compare')}</Button>
      {!current && <Button disabled={!active.commit || !repo.branch} onClick={() => manage('integrate')}>
        {t('client.gitSync.integrate')}</Button>}
      <Button disabled={!active.commit} onClick={() => manage('create')}>
        {t(active.kind === 'tag' ? 'client.gitSync.createTag' : 'client.gitSync.createBranch')}</Button>
      {branch && <Button disabled={occupied} onClick={() => manage('rename')}>{t('client.gitSync.rename')}</Button>}
      {branch && <Button onClick={() => host.panel.requestSync('push', { root: repo.root, source: active.name })}>
        {t('client.git.push')}</Button>}
      {active.kind === 'tag' && <Button onClick={() => manage('push')}>{t('client.gitSync.pushTag')}</Button>}
      {!current && active.kind !== 'remote' && <Button danger disabled={occupied} onClick={() => manage('delete')}>
        {t('client.gitSync.remove')}</Button>}
    </div>
  </div>;
}

function CreateRef({ repo, tags, createFrom, active, writer, refresh, onBack }: RefProps & { active?: SyncRef }) {
  const [from, choose] = useState(createFrom ?? active?.ref ?? repo.head ?? '');
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [checkout, setCheckout] = useState(true);
  const args = { from: resolveRef(repo, from), snapshot: snapshotOf(repo) };
  const save = () => writer.run(repo.root, tags
    ? { ...args, action: 'createTag', tag: name.trim(), message: message.trim() }
    : { ...args, action: 'createBranch', branch: name.trim(), checkout }, () => { onBack(); refresh(); });
  return <div className="git-tools-stack">
    <RefPicker repo={repo} label={t('client.gitSync.fromRevision')} value={from} choose={choose}
      exact={createFrom} />
    <label className="git-sync-field"><span>{t(tags ? 'client.gitSync.tagName' : 'client.gitSync.branchName')}</span>
      <Input value={name} maxLength={200} onChange={e => setName(e.target.value)} autoFocus /></label>
    {tags ? <label className="git-sync-field"><span>{t('client.gitSync.tagMessage')}</span>
      <Input.TextArea rows={3} maxLength={1000} value={message} onChange={event => setMessage(event.target.value)} />
    </label> : <Checkbox checked={checkout} onChange={e => setCheckout(e.target.checked)}>
      {t('client.gitSync.checkoutNew')}</Checkbox>}
    <div><Button type="primary" disabled={writer.disabled || !name.trim() || !args.from} onClick={save}>
      {t(tags ? 'client.gitSync.createTag' : 'client.gitSync.createBranch')}</Button></div>
  </div>;
}

function EditRef(props: Active & { operation: Operation }) {
  const { repo, tags, active, writer, operation, refresh, onRemove, host } = props;
  const [name, setName] = useState(active.name);
  const [method, setMethod] = useState<SyncMethod>(host.panel.strategy);
  const [remote, setRemote] = useState(repo.remotes[0]?.name ?? '');
  const selected = repo.remotes.find(item => item.name === remote);
  const metadata = { snapshot: snapshotOf(repo), id: active.id };
  const submit = () => {
    let request: SyncRequest;
    if (operation === 'switch') request = { ...metadata, action: 'switchBranch', reference: active.ref };
    else if (operation === 'rename') request = { ...metadata, action: 'renameBranch',
      branch: active.name, name: name.trim() };
    else if (operation === 'delete') request = tags
      ? { ...metadata, action: 'deleteTag', tag: active.name }
      : { ...metadata, action: 'deleteBranch', branch: active.name };
    else if (operation === 'integrate') request = { ...metadata, action: 'integrate', reference: active.ref, method };
    else if (operation === 'push' && selected) request = {
      ...metadata, action: 'pushTag', tag: active.name, remote, version: selected.version,
    };
    else return;
    writer.run(repo.root, request, () => {
      if (operation === 'delete') onRemove(active);
      if (operation === 'integrate' || operation === 'switch') {
        host.panel.setDetail(null); host.panel.setTab('changes'); host.panel.closeSync();
      } else refresh();
    });
  };
  const hints = { merge: 'client.gitSync.mergeHint', rebase: 'client.gitSync.rebaseHint',
    ffOnly: 'client.gitSync.ffHint' } as const;
  const labels = { switch: tags ? 'client.gitSync.checkoutTag' : 'client.git.switchBranch',
    rename: 'client.gitSync.rename', delete: 'client.gitSync.remove', integrate: 'client.gitSync.start',
    push: 'client.gitSync.pushTag', compare: 'client.gitSync.compare', create: 'client.gitSync.createBranch' } as const;
  return <div className="git-tools-stack">
    {operation === 'rename' && <label className="git-sync-field"><span>{t('client.gitSync.newName')}</span>
      <Input value={name} maxLength={200} onChange={e => setName(e.target.value)} autoFocus /></label>}
    {operation === 'delete' && <p className="git-tools-message">
      {t(tags ? 'client.gitSync.deleteTagHint' : 'client.gitSync.deleteBranchHint')}</p>}
    {operation === 'integrate' && <>
      <MethodPicker method={method} setMethod={setMethod} />
      <p className="git-tools-message">{t(hints[method], { source: active.name, branch: repo.branch ?? '' })}</p>
      {repo.dirty && <p className="git-tools-message">{t('client.gitUpdate.autoSave')}</p>}
    </>}
    {operation === 'switch' && <p>{repo.branch ?? 'HEAD'} → {active.name}</p>}
    {operation === 'switch' && tags && <p className="git-tools-message">{t('client.gitSync.checkoutTagHint')}</p>}
    {operation === 'push' && (selected ? <label className="git-sync-field"><span>{t('client.gitSync.remotes')}</span>
      <select value={remote} onChange={e => setRemote(e.target.value)}>
        {repo.remotes.map(item => <option key={item.name} value={item.name}>{item.name} · {item.pushUrl}</option>)}
      </select>
    </label> : <Button onClick={() => host.panel.requestSync('remotes', { root: repo.root })}>
      {t('client.gitSync.addRemote')}</Button>)}
    <div><Button type="primary" danger={operation === 'delete'} onClick={submit}
      disabled={writer.disabled || (operation === 'push' && (!selected || selected.multiple))
        || (operation === 'rename' && (!name.trim() || name.trim() === active.name))}>
      {t(labels[operation])}</Button></div>
  </div>;
}
