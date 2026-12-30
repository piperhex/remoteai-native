import { useState } from 'react';
import { copyText } from '../../clipboardFeedback';
import { getLocale, t } from '../../localization/browserClient';
import type { GitCommit } from '../../remote-chat/gitTypes';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { GitIcon } from '../views/GitIcon';
import { CommitPreview, ReadStatus } from './CommitPreview';
import { historyTarget } from './historyActions';
import { useTimelineRead } from './useTimelineRead';

function Revision({ hash, parent }: { hash: string; parent?: boolean }) {
  const label = t('client.git.copyRevisionNumber');
  return <button type="button" className="gt-tool gt-revision" title={hash}
    aria-label={parent ? `${label} ${hash}` : label}
    onClick={() => void copyText(t('client.git.revisionNumber'), hash)}>
    <code>{parent ? hash.slice(0, 8) : hash}</code><GitIcon name="copy" />
  </button>;
}

function CommitMessage({ commit, message }: { commit: GitCommit; message?: string }) {
  const [subject, ...lines] = (message?.trimEnd() || commit.subject).split(/\r?\n/);
  const body = lines.join('\n').replace(/^\n/, '');
  const copy = t('client.gitTimeline.copyMessage');
  return <>
    <div className="gt-subject">
      <strong>{subject}</strong>
      {message && <button type="button" className="git-icon" title={copy} aria-label={copy}
        onClick={() => void copyText(t('client.gitTimeline.message'), message)}>
        <GitIcon name="copy" />
      </button>}
    </div>
    {body && <div className="gt-message">{body}</div>}
  </>;
}

export function CommitDetails({ panel, commit }: { panel: RemoteGit; commit: GitCommit }) {
  const [compare, setCompare] = useState(false);
  const { available, enabled } = panel.timeline;
  const result = useTimelineRead(panel.client.timeline, commit.repository ?? panel.historyRepository,
    available && enabled ? { action: 'details', commit: commit.hash } : undefined, 'details');
  const details = result.data?.details;
  const containing = t('client.gitTimeline.containing');
  return <section className="git-commit-heading git-tools-scroll" aria-label={t('client.gitTimeline.details')}
    tabIndex={0}>
    <CommitMessage commit={commit} message={details?.message} />
    <div className="gt-metadata">
      <Revision hash={commit.hash} />
      <span>{commit.author} · <time dateTime={commit.date}>
        {new Date(commit.date).toLocaleString(getLocale())}
      </time></span>
      <ReadStatus {...result} />
    </div>
    <div className="gt-metadata gt-relations">
      {!!commit.parents.length && <div>
        <span>{t('client.gitTimeline.parents')}</span>
        {commit.parents.map(hash => <Revision key={hash} hash={hash} parent />)}
      </div>}
      {!!details?.branches.length && <div title={containing}>
        <GitIcon name="branch" label={containing} />
        {details.branches.map(branch => <code key={branch}>{branch}</code>)}
      </div>}
    </div>
    <div className="git-tools-row gt-footer">
      {commit.parents.length > 1 && <small>{t('client.git.changesComparedWithTheFirstParent')}</small>}
      {available && <button type="button" className="gt-tool gt-compare" disabled={!enabled || panel.busy}
        onClick={() => setCompare(true)}>
        <GitIcon name="diff" />{t('client.gitTimeline.compareLocal')}
      </button>}
    </div>
    {compare && enabled && <CommitPreview target={historyTarget(panel, commit, 'compareLocal')}
      client={panel.client.timeline} close={() => setCompare(false)} />}
  </section>;
}
