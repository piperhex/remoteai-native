import { useMemo, useState } from 'react';
import { Button, Checkbox, Modal, Spin } from 'antd';
import { parseDiff } from '../../chat/diff';
import { DiffDocument } from '../../conversation/DiffDocument';
import { displayError, t } from '../../localization/browserClient';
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
  return <Modal open centered className="git-tools-modal gt-preview" width={960}
    title={t(actionLabels[target.command])} footer={null} onCancel={close}
    styles={{ body: useGitTheme() }}>
    <Compare {...props} />
  </Modal>;
}
