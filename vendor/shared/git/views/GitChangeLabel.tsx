import { t } from '../../localization/browserClient';
import type { GitFileRow } from '../../remote-chat/useGitFileList';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { GitFileIcon } from './GitFileIcon';

function tone(row: GitFileRow) {
  const code = row.file?.status ?? '';
  if (row.file?.conflict) return 'conflict';
  if (code === '??') return 'untracked';
  if (code.includes('D')) return 'deleted';
  if (code.includes('A')) return 'added';
  if (code.includes('R')) return 'renamed';
  return 'modified';
}

export function GitChangeLabel({ row, panel, heading }: {
  row: GitFileRow; panel: RemoteGit; heading: string;
}) {
  const count = row.files.length;
  if (row.kind === 'area') return <>
    <span className="git-file-name">{heading}</span>
    <small>{t('client.gitStaging.fileCount', { count })}</small>
  </>;
  const folder = row.kind === 'folder';
  const part = row.file && panel.activePart(row.file);
  const status = row.file?.status.trim();
  const flat = !folder && panel.fileList.mode === 'flat';
  const directory = flat && row.path.includes('/') ? row.path.slice(0, row.path.lastIndexOf('/')) : '';
  const showStatus = status && status !== '??' && status !== 'M';
  const windows = panel.cwd.includes('\\') || /^[A-Za-z]:/.test(panel.cwd);
  const display = folder && windows ? row.name.replaceAll('/', '\\') : row.name;
  return <>
    <GitFileIcon path={row.path} folder={folder} repository={Boolean(row.repository)} />
    <span className="git-file-name" data-tone={folder ? undefined : tone(row)}>{display}
      {part && <small>{t('client.gitStaging.partCount', { n: part.lines.length })}</small>}
    </span>
    {folder && <small>{t('client.gitStaging.fileCount', { count })}</small>}
    {directory && <small>{directory}</small>}
    {row.repository && !row.repository.available && <small>{t('client.git.thisFolderIsNotAGitRepository')}</small>}
    {row.file?.originalPath && <small>{row.file.originalPath} → {row.path}</small>}
    {!folder && row.area.id === 'staged' && <small className="git-index-label">{t(row.area.label)}</small>}
    {!folder && showStatus && <small className="git-status" title={t(row.area.label)}>{status}</small>}
  </>;
}
