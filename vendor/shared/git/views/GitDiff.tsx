import { Spin } from 'antd';
import { displayError, t } from '../../localization/browserClient';
import type { GitClient } from '../../remote-chat/gitTypes';
import { useGitDiff, type GitDetail } from '../../remote-chat/useRemoteGit';
import { DiffDialog, type FileChoice } from '../diff/DiffDialog';
import { DiffViewer } from '../diff/DiffViewer';
import { contextReader } from '../diff/context';
import { blameReader } from '../diff/useDiffBlame';
import { useViewOptions } from '../diff/DiffToolbar';

type DiffDetail = Extract<GitDetail, { kind: 'diff' }>;
interface Props {
  client: GitClient; cwd: string; detail: DiffDetail; enabled: boolean; onBack: () => void;
  version?: string;
  files?: readonly FileChoice[];
  choose?: (path: string) => void;
}

function RevisionDiff({ client, cwd, detail, enabled, version, ...view }: Props & ReturnType<typeof useViewOptions>) {
  const diff = useGitDiff(client, cwd, detail, { enabled, version });
  const revision = detail.commit ?? detail.amend;
  const before = detail.commit?.parents[0]?.slice(0, 8) ?? t('client.chat.before');
  const after = revision?.hash.slice(0, 8) ?? t('client.gitTimeline.workspace');
  if (!enabled) return <p role="alert" className="git-diff-note">{t('client.git.connectToYourComputerToUseGit')}</p>;
  if (diff.error) return <p role="alert" className="git-diff-note">{displayError(diff.error)}</p>;
  if (!diff.value) return <div className="git-diff-loading"><Spin /></div>;
  const path = detail.path;
  const target = revision ? { kind: 'revision' as const, path, commit: revision.hash }
    : version ? { kind: 'working' as const, path, version } : undefined;
  return <DiffViewer {...view} value={diff.value} path={path} labels={[before, after]}
    readBlame={target && blameReader(client.workspace, cwd, target)}
    readSource={target && contextReader(client, cwd, target)} />;
}

/** Keep the originating tree mounted, including when an older host only supplies a read-only patch. */
export function GitDiff(props: Props) {
  const { cwd, detail, onBack, files, choose } = props;
  const options = useViewOptions();
  const hash = (detail.commit ?? detail.amend)?.hash;
  return <DiffDialog path={detail.path} title={t('client.chat.fileChangeDetails')} revision={hash?.slice(0, 8)}
    files={files ?? []} choose={files?.length && props.enabled ? choose : undefined} close={onBack}>
    <RevisionDiff key={JSON.stringify([cwd, detail.path, hash, props.version])} {...props} {...options} />
  </DiffDialog>;
}
