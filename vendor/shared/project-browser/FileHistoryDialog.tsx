import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Clock, Copy, X } from 'lucide-react';
import { interpolate } from '@remoteai/i18n';
import { copyText } from '../clipboard';
import { remoteErrorText } from '../localization/errors';
import type { GitCommit } from '../remote-chat/gitTypes';
import type { FileTimeline, FileTimelineTarget } from './fileHistory';
import type { BrowserTranslate } from './ProjectTree';
import { useTimelineRead } from '../git/timeline/useTimelineRead';
import './fileHistory.css';

interface Props {
  target: FileTimelineTarget;
  history: FileTimeline;
  t: BrowserTranslate;
  close: () => void;
}

function Status({ result, t }: {
  result: { error?: string; loading: boolean; retry: () => void }; t: BrowserTranslate;
}) {
  return <>
    {result.loading && <p className="pf-notice" role="status">{t('client.projectBrowser.loading')}</p>}
    {result.error && <p className="pf-feedback" role="alert">
      {remoteErrorText(result.error)}
      <button type="button" onClick={result.retry}>{t('client.terminal.retry')}</button></p>}
  </>;
}

function Version({ source, path, commit, head, t }: {
  source: FileTimeline; path: string; commit: string; head: string; t: BrowserTranslate;
}) {
  const [previous, setPrevious] = useState(false);
  const [diff, setDiff] = useState(true);
  const result = useTimelineRead(source.client, source.cwd,
    { action: 'revisionFile', path, head, commit, previous }, 'revisionFile');
  const file = result.data;
  const truncated = diff ? file?.diff.truncated : file?.truncated;
  return <>
    <div className="pf-history-tools">
      <button type="button" aria-pressed={diff} onClick={() => setDiff(true)}>
        {t('client.gitTimeline.diff')}</button>
      <button type="button" aria-pressed={!diff} onClick={() => setDiff(false)}>
        {t('client.gitTimeline.revision')}</button>
      <button type="button" onClick={() => { setPrevious(!previous); setDiff(false); }}>
        <Clock size={14} />{t(previous ? 'client.gitTimeline.currentVersion' : 'client.gitTimeline.previous')}</button>
    </div>
    <Status result={result} t={t} />
    {file && <>
      <div className="pf-history-meta">
        <strong>{file.commit.subject}</strong>
        <span>{file.commit.hash.slice(0, 10)} · {file.commit.author} · {file.commit.date.slice(0, 10)}</span>
        <code>{file.path}</code>
      </div>
      {truncated && <p className="pf-notice">{t('client.git.thisDiffIsLargeOnlyPartOfItIsShown')}</p>}
      <pre className="pf-history-scroll pf-history-content" tabIndex={0}>
        {diff ? (file.diff.text ? file.diff.text.split('\n').map((line, index) =>
          <span key={index} data-kind={line[0]}>{line}{'\n'}</span>) : t('client.git.noTextDiffToDisplay'))
          : file.text}
      </pre>
    </>}
  </>;
}

function historyRows(previous: GitCommit[], page?: GitCommit[]) {
  const old = new Set(previous.map(row => row.hash));
  return [...previous, ...(page ?? []).filter(row => !old.has(row.hash))];
}

export function FileHistoryDialog({ target, history, t, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { path, range, revision, pageOffset } = target;
  const [commit, setCommit] = useState(target.commit);
  const [notice, setNotice] = useState('');
  const [older, setOlder] = useState<{ rows: GitCommit[]; head?: string }>({ rows: [] });
  const result = useTimelineRead(history.client, history.cwd, target.invalidLines ? undefined
    : { action: 'fileHistory', path, range, skip: older.rows.length, revision, head: older.head, pageOffset },
  'fileHistory');
  const page = result.data;
  const rows = historyRows(older.rows, page?.history.commits);
  const title = t(range || target.invalidLines ? 'client.gitTimeline.lineHistory' : 'client.gitTimeline.fileHistory');
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => { element.close(); };
  }, []);
  useEffect(() => { setNotice(''); }, [commit]);
  const link = page?.link;
  const copy = async () => {
    if (!link) return;
    try { await copyText(link); setNotice(t('client.gitTimeline.copied')); }
    catch { setNotice(t('client.gitTimeline.copyFailed')); }
  };
  return <dialog ref={dialog} className="pf-history" aria-label={title}
    onCancel={event => { event.preventDefault(); close(); }}
    onKeyDown={event => {
      if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); close(); }
    }}>
    <div className="pf-history-heading">
      {commit && <button type="button" aria-label={t('client.mobile.back')} onClick={() => setCommit(undefined)}>
        <ArrowLeft size={16} /></button>}
      <strong>{title}</strong>
      <button type="button" aria-label={t('client.projectBrowser.close')} onClick={close}><X size={16} /></button>
    </div>
    <div className="pf-history-tools"><strong title={path}>{path.split(/[\\/]/).at(-1)}</strong>
      {range && <span>{interpolate(t('client.gitTimeline.lineRange'), { start: range.start, end: range.end })}</span>}
      {!commit && link && <button type="button" onClick={() => void copy()}><Copy size={14} />
        {t('client.gitTimeline.copyLink')}</button>}
      {notice && <span role="status">{notice}</span>}
    </div>
    {target.invalidLines && <p className="pf-feedback" role="alert">{t('client.gitTimeline.newLines')}</p>}
    <Status result={result} t={t} />
    {commit && page && <Version source={history} path={path} commit={commit} head={page.head} t={t} />}
    {!commit && !target.invalidLines && <div className="pf-history-scroll">
      {page && !rows.length && <p className="pf-notice">{t('client.gitTimeline.noRevision')}</p>}
      {rows.map(row => <button key={row.hash} type="button" className="pf-history-row"
        onClick={() => setCommit(row.hash)}>
        <span><strong>{row.subject}</strong>
          <small>{row.hash.slice(0, 10)} · {row.author} · {row.date.slice(0, 10)}</small></span>
        <ChevronRight size={14} /></button>)}
      {page?.history.hasMore && <button type="button" className="pf-history-row"
        onClick={() => setOlder({ rows, head: page.head })}>{t('client.gitTimeline.more')}</button>}
    </div>}
  </dialog>;
}
