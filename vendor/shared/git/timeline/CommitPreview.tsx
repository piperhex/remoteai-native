import { useMemo, useState } from 'react';
import { Button, Checkbox, Modal, Spin } from 'antd';
import { GitIcon } from '../views/GitIcon';
import { copyText } from '../../clipboardFeedback';
import { parseDiff } from '../../chat/diff';
import { DiffDocument } from '../../conversation/DiffDocument';
import { displayError, getLocale, t } from '../../localization/browserClient';
import type { TimelineClient } from '../../remote-chat/gitExtras/timeline';
import { useGitTheme } from '../views/gitTheme';
import { actionLabels, type HistoryTarget } from './historyActions';
import { useTimelineRead } from './useTimelineRead';

interface Props {
  target: HistoryTarget;
  client?: TimelineClient;
  close: () => void;
}

export function ReadStatus({ loading, error, retry }: {
  loading: boolean; error?: string; retry: () => void;
}) {
  return <>
    {loading && <Spin size="small" />}
    {error && <div role="alert" className="git-tools-danger git-tools-message">
      {displayError(error)} <Button type="link" onClick={retry}>{t('client.terminal.retry')}</Button>
    </div>}
  </>;
}

function Details({ target, client }: Props) {
  const result = useTimelineRead(client, target.root, { action: 'details', commit: target.commit.hash }, 'details');
  const details = result.data?.details;
  const { commit } = target;
  const copy = (key: string, value: string) => void copyText(key, value);
  return <div className="git-tools-stack">
    <div className="git-tools-row"><code>{commit.hash}</code>
      <Button type="text" icon={<GitIcon name="copy" size={14} />} aria-label={t('client.git.copyRevisionNumber')}
        onClick={() => copy(t('client.git.revisionNumber'), commit.hash)} /></div>
    <span className="git-tools-muted">{commit.author} · {new Date(commit.date).toLocaleString(getLocale())}</span>
    <ReadStatus {...result} />
    {details && <>
      <pre className="git-tools-code gt-commit-body">{details.message}</pre>
      <div className="git-tools-row">
        <Button onClick={() => copy(t('client.gitTimeline.message'), details.message)}
          icon={<GitIcon name="copy" size={14} />}>
          {t('client.gitTimeline.copyMessage')}</Button>
      </div>
      {!!details.branches.length && <div className="git-tools-stack">
        <strong>{t('client.gitTimeline.containing')}</strong>
        <div className="git-tools-row">{details.branches.map(branch =>
          <code className="gt-ref" key={branch}>{branch}</code>)}</div>
      </div>}
      {!!commit.parents.length && <div className="git-tools-row">
        <strong>{t('client.gitTimeline.parents')}</strong>
        {commit.parents.map(hash => <Button type="text" key={hash} title={hash} icon={<GitIcon name="copy" size={12} />}
          onClick={() => copy(t('client.git.revisionNumber'), hash)}>{hash.slice(0, 10)}</Button>)}
      </div>}
    </>}
  </div>;
}

function Compare({ target, client }: Props) {
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(false);
  const from = target.command === 'compareBase' && target.base ? target.base.hash : target.commit.hash;
  const to = target.command === 'compareBase' ? target.commit.hash : undefined;
  const result = useTimelineRead(client, target.root, { action: 'compare', from, to, ignoreWhitespace }, 'diff');
  const diff = result.data?.diff;
  const files = useMemo(() => parseDiff(diff?.text ?? ''), [diff]);
  return <div className="git-tools-stack">
    <div className="git-tools-row">
      <code>{from.slice(0, 10)} → {to?.slice(0, 10) ?? t('client.gitTimeline.workspace')}</code>
      <Checkbox checked={ignoreWhitespace} onChange={event => setIgnoreWhitespace(event.target.checked)}>
        {t('client.gitTimeline.ignoreWhitespace')}</Checkbox>
    </div>
    <ReadStatus {...result} />
    {diff?.truncated && <div className="git-tools-message">
      {t('client.git.thisDiffIsLargeOnlyPartOfItIsShown')}</div>}
    {diff && (files.length ? <DiffDocument files={files} title="client.gitTimeline.compare" initialOpen continuous />
      : <pre className="git-tools-code">{diff.text || t('client.git.noTextDiffToDisplay')}</pre>)}
  </div>;
}

export function CommitPreview(props: Props) {
  const { target, close } = props;
  const details = target.command === 'details';
  return <Modal open centered className="git-tools-modal gt-preview" width={details ? 540 : 960}
    title={t(actionLabels[target.command])} footer={null} onCancel={close}
    styles={{ body: useGitTheme() }}>
    {details ? <Details {...props} /> : <Compare {...props} />}
  </Modal>;
}
