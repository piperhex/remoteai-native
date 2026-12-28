import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Checkbox, Input, Segmented, Select, Tag, Typography } from 'antd';
import { GitIcon } from '../views/GitIcon';
import type { GitPr, GitPrLine, GitPrSummary, MergeStyle, PrDecision, PrStatus }
  from '../../remote-chat/gitExtras/workspace';
import { Confirm, Feedback, Refresh, togglePath } from './Controls';
import { label, useQuery, type SectionProps } from './model';
import { creationSource, lineKey, reviewKey, reviewRows, stateLabel, targetOf } from './prModel';

export function PullRequests(props: SectionProps) {
  const [selected, setSelected] = useState<number>();
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState<PrStatus>('open');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(30);
  const [seen, setSeen] = useState<Record<string, string[]>>({});
  // Preserve unsent comments across tab changes, refreshes and submission of a different line.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const setDraft = (key: string, text: string) => setDrafts(previous => {
    const next = { ...previous };
    if (text) next[key] = text;
    else delete next[key];
    return next;
  });
  const list = useQuery(props.read, !creating && !selected
    ? { action: 'pullRequests', state: filter, query, limit } : undefined, 'pullRequests');
  const item = useQuery(props.read, selected ? { action: 'pullRequest', number: selected } : undefined, 'pullRequest');
  const version = item.data ? reviewKey(item.data.pr) : '';
  if (selected || creating) return <>
    <div className="git-tools-row">
      <Button icon={<GitIcon name="left" size={14} />} onClick={() => { setCreating(false); setSelected(undefined); }}
        disabled={props.disabled}>{label('back')}</Button>
      {selected && <Refresh {...item} />}
    </div>
    <Feedback {...item} retry={item.refresh} />
    {item.data && <Detail key={version} {...props} pr={item.data.pr} refresh={item.refresh}
      drafts={drafts} setDraft={setDraft} seen={seen[version] ?? []}
      setSeen={paths => setSeen(previous => ({ ...previous, [version]: paths }))} />}
    {creating && <Create {...props} close={() => {
      setFilter('open'); setQuery(''); setSearch(''); setCreating(false);
    }} />}
  </>;
  return <>
    <div className="git-tools-row">
      <Input.Search className="git-extra-flex" maxLength={200} allowClear aria-label={label('prSearch')}
        placeholder={label('prSearch')} value={search} onChange={event => setSearch(event.target.value)}
        onSearch={value => { setQuery(value.trim()); setLimit(30); }} />
      <Button icon={<GitIcon name="add" size={15} />} disabled={props.disabled}
        onClick={() => setCreating(true)}>{label('newPr')}</Button>
    </div>
    <div className="git-tools-row">
      <Segmented value={filter} onChange={value => { setFilter(value); setLimit(30); }}
        options={(['open', 'closed', 'merged', 'all'] as const)
          .map(value => ({ value, label: label(value === 'open' ? 'opened' : value) }))} />
      <Refresh {...list} />
    </div>
    <Feedback {...list} retry={list.refresh} />
    {list.data && !list.data.prs.length && <Typography.Text>{label('empty')}</Typography.Text>}
    <div className="git-tools-scroll git-extra-list">{list.data?.prs.map(pr =>
      <button className="git-extra-button git-extra-item" key={pr.number} onClick={() => setSelected(pr.number)}>
        <GitIcon name="request" /><PrHeading pr={pr} />
        <Tag>{label(pr.isDraft ? 'draft' : stateLabel(pr.state))}</Tag>
      </button>)}</div>
    {list.data?.prs.length === limit && limit < 200 &&
      <Button type="link" onClick={() => setLimit(Math.min(200, limit + 30))}>{label('moreResults')}</Button>}
  </>;
}

function PrHeading({ pr }: { pr: GitPrSummary }) {
  return <span className="git-extra-column">
    <strong>#{pr.number} {pr.title}</strong>
    <small>{pr.author?.login}　{pr.headRefName} → {pr.baseRefName}</small>
  </span>;
}

function Create({ changes, read, write, disabled, close }: SectionProps & { close: () => void }) {
  const [title, setTitle] = useState('');
  const [base, setBase] = useState('');
  const [body, setBody] = useState('');
  const [draft, setDraft] = useState(true);
  const preview = useQuery(read, { action: 'prCreateTarget' }, 'prCreateTarget');
  const target = preview.data?.target;
  const stale = !!target && (changes.head !== target.head || changes.branch !== target.branch);
  const ready = target && !stale && !changes.files.length && !changes.integration && title.trim();
  const publication = target && <div className="git-tools-code git-tools-message">
    <div>{target.url}</div>
    <span>{creationSource(target)} → {base.trim() || target.base} · {target.head.slice(0, 10)}</span>
  </div>;
  return <div className="git-tools-stack">
    <Typography.Text type="secondary">{label('prCreateHint')}</Typography.Text>
    <Feedback error={stale ? label('stale') : preview.error} loading={preview.loading} retry={preview.refresh} />
    {publication}
    <Input aria-label={label('prTitle')} placeholder={label('prTitle')} maxLength={200}
      value={title} onChange={e => setTitle(e.target.value)} />
    <div className="git-tools-row">
      <strong>{target?.source || changes.branch}</strong> →
      <Input className="git-extra-flex" aria-label={label('prBase')} placeholder={label('prBase')}
        maxLength={200} value={base} onChange={e => setBase(e.target.value)} />
    </div>
    <Input.TextArea rows={5} aria-label={label('prDescription')} placeholder={label('prDescription')}
      maxLength={16_000} value={body} onChange={e => setBody(e.target.value)} />
    <div className="git-tools-row">
      <Checkbox checked={draft} onChange={event => setDraft(event.target.checked)}>{label('draft')}</Checkbox>
      <Confirm primary prompt={<>{label('prConfirm')}{publication}</>}
        disabled={disabled || !ready} onConfirm={async () => {
        if (target && ready && await write({ action: 'newPr', target, head: target.head, title: title.trim(),
          base: base.trim(), body, draft })) close();
      }}>{label('newPr')}</Confirm>
    </div>
  </div>;
}

type DetailProps = SectionProps & {
  pr: GitPr; refresh: () => void; seen: string[]; setSeen: (paths: string[]) => void;
  drafts: Record<string, string>; setDraft: (key: string, text: string) => void;
};

function Detail(props: DetailProps) {
  const { pr, disabled, write, changes, refresh } = props;
  const [section, setSection] = useState<'files' | 'checks' | 'discussion'>('files');
  const [line, setLine] = useState<GitPrLine>();
  const [method, setMethod] = useState<MergeStyle>('merge');
  const open = pr.state === 'OPEN';
  return <>
    <div className="git-tools-row">
      <PrHeading pr={pr} />
      <Tag>{label(pr.isDraft ? 'draft' : stateLabel(pr.state))}</Tag>
      {open && <Confirm prompt={label('checkoutConfirm')}
        disabled={disabled || !changes.head || !!changes.files.length || !!changes.integration}
        onConfirm={() => changes.head ? write({ action: 'prCheckout', pr: targetOf(pr), head: changes.head,
          branch: changes.branch }) : undefined}>
        {label('checkout')}</Confirm>}
    </div>
    <small className="git-tools-code">{pr.url} · {pr.headRefOid.slice(0, 10)}</small>
    {pr.body && <Typography.Paragraph ellipsis={{ rows: 3, expandable: true }}>{pr.body}</Typography.Paragraph>}
    <div><Segmented value={section} onChange={next => { setSection(next); setLine(undefined); }}
      options={(['files', 'checks', 'discussion'] as const).map(value => ({ value, label: label(value) }))} /></div>
    {section === 'files' && <PrFiles {...props} line={line} selectLine={setLine} />}
    {section === 'checks' && <Checks pr={pr} />}
    {section === 'discussion' && <Discussion pr={pr} />}
    {open && <ReviewForm {...props} line={line} reset={() => setLine(undefined)} />}
    {open && !pr.isDraft && <div className="git-tools-row">
      <Select aria-label={label('merge')} value={method} onChange={setMethod} className="git-extra-flex"
        options={(['merge', 'squash', 'rebase'] as const).map(value => ({ value, label: label(value) }))} />
      <Confirm primary disabled={disabled || pr.mergeable === 'CONFLICTING'}
        prompt={label('mergeConfirm', { branch: pr.baseRefName })}
        onConfirm={async () => { if (await write({ action: 'prMerge', method, pr: targetOf(pr) })) refresh(); }}>
        {label('merge')}</Confirm>
    </div>}
  </>;
}

function PrFiles({ read, pr, seen, setSeen, line, selectLine, disabled }: DetailProps & {
  line?: GitPrLine; selectLine: (line?: GitPrLine) => void;
}) {
  const [path, setPath] = useState('');
  const diff = useQuery(read, path ? { action: 'pullDiff', pr: targetOf(pr), path } : undefined, 'diff');
  const rows = useMemo(() => reviewRows(diff.data?.text ?? '', path), [diff.data, path]);
  return <>
    <div className="git-tools-scroll git-extra-list">{pr.files.map(file =>
      <div className="git-extra-item" key={file.path} data-active={path === file.path}>
        <Checkbox checked={seen.includes(file.path)} onChange={() => setSeen(togglePath(seen, file.path))}
          aria-label={label('reviewed') + ' ' + file.path} />
        <button type="button" className="git-extra-name" disabled={disabled}
          onClick={() => { selectLine(); setPath(file.path === path ? '' : file.path); }}>{file.path}</button>
        <code>+{file.additions} −{file.deletions}</code>
      </div>)}</div>
    <Feedback {...diff} retry={diff.refresh} />
    {diff.data && <>
      <Typography.Text type="secondary">{label('commentTip')}</Typography.Text>
      <div className="git-tools-scroll git-tools-code git-extra-diff">{rows.map((row, i) =>
        row.line && pr.state === 'OPEN' ? <button key={i} type="button" data-kind={row.kind}
          className="git-extra-line" aria-pressed={lineKey(row.line) === lineKey(line)} disabled={disabled}
          onClick={() => selectLine(row.line)}>
          <span>{row.line.line}</span>{row.text}</button>
          : <div key={i}>{row.text}</div>)}</div>
    </>}
  </>;
}

function ReviewForm(props: DetailProps & { line?: GitPrLine; reset: () => void }) {
  const { pr, disabled, write, refresh, line, reset, drafts, setDraft } = props;
  const [decision, setDecision] = useState<PrDecision>('comment');
  const form = useRef<HTMLDivElement>(null);
  const key = reviewKey(pr) + lineKey(line);
  const body = drafts[key] ?? '';
  const setBody = (value: string) => setDraft(key, value);
  useEffect(() => {
    if (!line) return;
    setDecision('comment');
    form.current?.scrollIntoView?.({ block: 'nearest' });
  }, [line]);
  const selected = line ? 'comment' : decision;
  const submit = async () => {
    if (await write({ action: 'prReview', pr: targetOf(pr), decision: selected, body: body.trim(), line })) {
      setBody(''); reset(); refresh();
    }
  };
  return <div className="git-tools-stack" ref={form}>
    {line && <div className="git-tools-row"><strong>{line.path}</strong>
      <span>{line.side === 'LEFT' ? '−' : '+'} {label('commentLine', { line: line.line })}</span>
      <Button onClick={reset}>{label('cancel')}</Button></div>}
    <Input.TextArea rows={2} value={body} maxLength={16_000} disabled={disabled} aria-label={label('reviewBody')}
      placeholder={label('reviewBody')} onChange={e => setBody(e.target.value)} />
    <div className="git-tools-row">
      <Select value={selected} className="git-extra-flex" aria-label={label('review')} disabled={!!line || disabled}
        onChange={setDecision} options={(['comment', 'approve', 'requestChanges'] as const)
          .map(value => ({ label: label(value), value }))} />
      <Confirm disabled={disabled || (selected !== 'approve' && !body.trim())}
        prompt={label('prConfirm')} onConfirm={submit}>{label('review')}</Confirm>
    </div>
  </div>;
}

function Checks({ pr }: { pr: GitPr }) {
  return <div className="git-tools-scroll git-extra-list">
    {pr.reviewDecision && <div className="git-extra-item">{label(stateLabel(pr.reviewDecision))}</div>}
    {pr.mergeable === 'CONFLICTING' && <div className="git-extra-item git-tools-danger">{label('conflicts')}</div>}
    {pr.checks.map((check, index) => <div className="git-extra-item" key={index}>
      <span className="git-extra-flex">{check.name}</span>
      {stateLabel(check.status) === 'passed' && <GitIcon name="accept" size={15} />}
      <Tag>{label(stateLabel(check.status))}</Tag></div>)}
    {pr.reviews.map((review, index) => <div className="git-extra-item" key={index}>
      <strong>{review.author}</strong> {label(stateLabel(review.state))}</div>)}
    {!pr.reviews.length && !pr.checks.length && <span className="git-extra-item">{label('empty')}</span>}
  </div>;
}

function Discussion({ pr }: { pr: GitPr }) {
  return <div className="git-tools-scroll git-extra-list">
    {pr.notes.length ? pr.notes.map((note, index) => <div className="git-extra-group" key={index}>
      <strong>{note.author}</strong> <code>{note.path} {note.line}</code>
      <p className="git-extra-discussion">{note.body}</p>
    </div>) : <span className="git-extra-item">{label('empty')}</span>}
    {pr.moreNotes && <p>{label('moreNotes')}</p>}
  </div>;
}
