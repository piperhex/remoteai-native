import { useState, type RefObject } from 'react';
import { Button, Checkbox, Input, Modal, Spin, type InputRef } from 'antd';
import { GitIcon } from '../views/GitIcon';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import type { TimelineFilters } from '../../remote-chat/gitExtras/timeline';
import { hasFilters } from '../../remote-chat/gitExtras/useTimelineSearch';
import { displayError, t } from '../../localization/browserClient';
import '../views/gitTools.less';
import './timeline.less';

type SearchState = RemoteGit['timeline'];

function FilterDialog({ search, close }: { search: SearchState; close: () => void }) {
  const [draft, setDraft] = useState(search.filters);
  const invalid = !!draft.since && !!draft.until && draft.since > draft.until;
  const apply = () => { if (!invalid) { void search.search(draft); close(); } };
  const input = (key: keyof TimelineFilters, label: string, type = 'text') =>
    <label className="gt-filter-label">{label}
      <Input type={type} aria-label={label} maxLength={key === 'path' ? 4096 : 256}
        value={String(draft[key] ?? '')} onChange={event => setDraft({ ...draft, [key]: event.target.value })}
        onPressEnter={event => { if (!event.nativeEvent.isComposing) apply(); }} /></label>;
  return <Modal open centered width={480} className="git-tools-modal" title={t('client.gitTimeline.filters')}
    onCancel={close} cancelText={t('client.accounts.cancel')} onOk={apply}
    okText={t('client.gitTimeline.applyFilters')} okButtonProps={{ disabled: invalid || !search.enabled }}>
    <div className="git-tools-stack">
      {input('text', t('client.gitTimeline.query'))}
      {input('branch', t('client.gitTimeline.branch'))}
      {input('author', t('client.gitTimeline.author'))}
      {input('path', t('client.gitTimeline.path'))}
      <div className="git-tools-row gt-filter-dates">
        {input('since', t('client.gitTimeline.since'), 'date')}
        {input('until', t('client.gitTimeline.until'), 'date')}
      </div>
      {invalid && <span role="alert" className="git-tools-danger">{t('client.gitTimeline.invalidQuery')}</span>}
      <div className="git-tools-row">
        <Checkbox checked={draft.matchCase} onChange={event => setDraft({ ...draft, matchCase: event.target.checked })}>
          {t('client.gitTimeline.matchCase')}</Checkbox>
        <Checkbox checked={draft.firstParent}
          onChange={event => setDraft({ ...draft, firstParent: event.target.checked })}>
          {t('client.gitTimeline.firstParent')}</Checkbox>
        <Checkbox checked={draft.hideMerges} onChange={event => setDraft({ ...draft, hideMerges: event.target.checked })}>
          {t('client.gitTimeline.hideMerges')}</Checkbox>
      </div>
    </div>
  </Modal>;
}

function JumpDialog({ search, close }: { search: SearchState; close: () => void }) {
  const [target, setTarget] = useState(search.filters.text ?? '');
  const apply = () => { if (target.trim() && search.enabled) { void search.jump(target); close(); } };
  return <Modal open centered width={400} className="git-tools-modal" title={t('client.gitTimeline.jump')}
    onCancel={close} cancelText={t('client.accounts.cancel')} onOk={apply}
    okText={t('client.gitTimeline.jump')} okButtonProps={{ disabled: !target.trim() || !search.enabled }}>
    <Input autoFocus aria-label={t('client.gitTimeline.jumpTarget')} placeholder={t('client.gitTimeline.jumpTarget')}
      maxLength={256} value={target} onChange={event => setTarget(event.target.value)}
      onPressEnter={event => { if (!event.nativeEvent.isComposing) apply(); }} />
  </Modal>;
}

export function HistorySearch({ search, disabled, inputRef, children }: {
  search: SearchState; disabled: boolean; inputRef: RefObject<InputRef>; children?: React.ReactNode;
}) {
  const [dialog, setDialog] = useState<'filters' | 'jump'>();
  const close = () => setDialog(undefined);
  const { filters, result, base } = search;
  const { text, ...fields } = filters;
  const icon = (name: string, onClick: () => void, child: React.ReactNode, pressed?: boolean) =>
    <button type="button" className="gt-tool" title={name} aria-label={name} aria-pressed={pressed}
      disabled={disabled} onClick={onClick}>{child}</button>;
  return <div className="gt-search">
    <div className="gt-search-bar">
      <Input ref={inputRef} className="gt-search-input" value={text ?? ''} maxLength={256}
        aria-label={t('client.gitTimeline.search')} placeholder={t('client.gitTimeline.query')}
        onChange={event => search.setFilters({ ...fields, text: event.target.value })}
        onPressEnter={event => { if (!event.nativeEvent.isComposing && !disabled) void search.search(); }}
        suffix={result?.loading ? <Spin size="small" /> : <span />} />
      {icon(t('client.gitTimeline.search'), () => void search.search(), <GitIcon name="search" />)}
      {icon(t('client.gitTimeline.filters'), () => setDialog('filters'), <GitIcon name="filter" />, hasFilters(fields))}
      {children}
      {icon(t('client.gitTimeline.jump'), () => setDialog('jump'), <GitIcon name="locate" />)}
      {(result || hasFilters(filters))
        && icon(t('client.gitTimeline.clearFilters'), search.clear, <GitIcon name="close" />)}
    </div>
    {base && <div className="gt-search-base">
      <span title={base.subject}>{t('client.gitTimeline.base', { hash: base.hash.slice(0, 8) })} · {base.subject}</span>
      {icon(t('client.gitTimeline.clearBase'), () => search.setBase(undefined), <GitIcon name="close" />)}
    </div>}
    {result?.error && <div role="alert" className="git-tools-message git-tools-danger">
      {displayError(result.error)}
      {!result.commits.length && <Button type="link" disabled={disabled} onClick={() => void search.retry()}>
        {t('client.terminal.retry')}</Button>}
    </div>}
    {dialog === 'filters' && <FilterDialog search={search} close={close} />}
    {dialog === 'jump' && <JumpDialog search={search} close={close} />}
  </div>;
}
