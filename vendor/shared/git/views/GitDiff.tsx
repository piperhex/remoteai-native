import { displayError } from '../../localization/browserClient';
import { useContext, useEffect, useId, useMemo, useRef } from 'react';
import { Spin } from 'antd';
import { GitIcon } from './GitIcon';
import { parseDiff, type DiffFile } from '../../chat/diff';
import type { GitClient, GitDiff as GitDiffValue } from '../../remote-chat/gitTypes';
import { useGitDiff, type GitDetail } from '../../remote-chat/useRemoteGit';
import { DetailsContext } from '../../conversation/detailsContext';
import { t } from '../../localization/browserClient';

type DiffDetail = Extract<GitDetail, { kind: 'diff' }>;
interface Props {
  client: GitClient; cwd: string; detail: DiffDetail; enabled: boolean; desktop: boolean; onBack: () => void;
  version?: string;
}

/** Use the file review workspace so Git and conversation changes share every diff interaction. */
function GitDiffPreview({ value, detail }: { value: GitDiffValue; detail: DiffDetail }) {
  const panel = useContext(DetailsContext);
  const id = useId();
  const revision = detail.commit ?? detail.amend;
  const entry = useMemo(() => {
    const parsed = parseDiff(value.text);
    const empty: DiffFile = { path: detail.path, kind: 'update', raw: value.text, lines: [], added: 0, removed: 0 };
    return { id, files: parsed.length ? parsed : [empty],
      title: revision ? `Git · ${revision.hash.slice(0, 8)}` : 'Git',
      status: value.truncated ? "client.git.thisDiffIsLargeOnlyPartOfItIsShown" : undefined };
  }, [id, detail.path, revision?.hash, value]);
  const open = panel?.open;
  const update = panel?.update;
  const latest = useRef(entry);
  latest.current = entry;
  useEffect(() => {
    open?.(latest.current);
  }, [id, detail, open]);
  useEffect(() => {
    update?.(entry);
  }, [entry, update]);
  return null;
}

export function GitDiff({ client, cwd, detail, enabled, desktop, onBack, version }: Props) {
  const diff = useGitDiff(client, cwd, detail, { enabled, version });
  return <>
    {!desktop && <button type="button" className="git-detail-title" onClick={onBack}
      aria-label={detail.commit ? t("client.projectBrowser.backToFiles") : undefined}>
      <GitIcon name="back" /><span>{detail.title}</span></button>}
    {diff.error && <p role="alert" className="git-error">{displayError(diff.error)}</p>}
    {!diff.value && !diff.error && enabled && <div className="git-loading"><Spin /></div>}
    {diff.value && (desktop ? <GitDiffPreview value={diff.value} detail={detail} />
      : <div className="git-diff-scroll">
        {diff.value.truncated && <p className="git-notice">{t("client.git.thisDiffIsLargeOnlyPartOfItIsShown")}</p>}
        <pre className="git-diff">{diff.value.text ? diff.value.text.split('\n').map((line, index) =>
          <span key={index} data-kind={line[0]}>{line}{'\n'}</span>) : t("client.git.noTextDiffToDisplay")}</pre>
      </div>)}
  </>;
}
