import { useEffect, useState } from 'react';
import { ConfigProvider, Dropdown, Modal, Select, Typography } from 'antd';
import { GitIcon } from '../views/GitIcon';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import type { GitRepositoryEntry } from '../../remote-chat/gitTypes';
import { localSelection } from '../../remote-chat/gitExtras/staging';
import { fileOwner, workspacePath } from '../../remote-chat/gitWorkspaceModel';
import { useGitTheme } from '../views/gitTheme';
import { Activity, type GitJournal } from './activity';
import { Feedback } from './Controls';
import { Groups, Ignore } from './Groups';
import { label, useWorkspaceRequests, type Page } from './model';
import { Patches } from './Patches';
import { PullRequests } from './PullRequests';
import { Saves, type SaveKind } from './Saves';
import { SavedChanges } from './SavedChanges';
import { Trees } from './Trees';
import './tools.less';

interface Props {
  panel: RemoteGit; connected: boolean; active: boolean; log: GitJournal;
  switchTree: (path: string) => void;
}

const sections = { groups: Groups, ignore: Ignore, patches: Patches, saves: Saves, prs: PullRequests, trees: Trees };
const extra = [['groups', 'move'], ['saves', 'shelve'], ['patches', 'patch'],
  ['ignore', 'ignore'], ['activity', 'recent']] as const;

export function GitWorkspaceTools(props: Props & { page?: Page; setPage: (page?: Page) => void }) {
  const { panel, active, connected } = props;
  const { setPage } = props;
  const page = panel.fileTool?.page ?? props.page;
  const clearFileTool = panel.setFileTool;
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    if (!active) { setPage(undefined); setMenu(false); clearFileTool(undefined); }
  }, [active, clearFileTool, setPage]);
  if (!panel.changes || !panel.client.workspace || panel.repository?.syncVersion !== 1) return null;
  const disabled = !connected || panel.busy;
  return <>
    <Dropdown trigger={['click']} open={menu && active} onOpenChange={setMenu}
        overlayStyle={{ maxWidth: 'min(400px, calc(100vw - 24px))' }}
        menu={{ items: extra.map(([key, icon]) => ({ key, icon: <GitIcon name={icon} />, label: label(key),
          disabled: disabled && key !== 'activity', onClick: () => { setPage(key); setMenu(false); } })) }}>
        <button className="git-icon" type="button" title={label('more')} aria-label={label('more')} aria-haspopup="menu"
          aria-expanded={menu}><GitIcon name="more" /></button>
    </Dropdown>
    {page && active && <WorkspaceDialog key={page} {...props} page={page}
      close={() => { setPage(undefined); clearFileTool(undefined); }} />}
  </>;
}

export function GitSaveTab(props: Props & { page: SaveKind }) {
  const { panel, active, connected, page } = props;
  const entries = panel.repository?.repositories?.filter(item => item.available) ?? [];
  const path = Object.keys(panel.selected)[0];
  const preferred = entries.length && path ? fileOwner(entries, path).root : panel.changes?.root;
  const [selected, setSelected] = useState(preferred);
  if (!panel.changes || !active) return null;
  if (!panel.client.workspace || panel.repository?.syncVersion !== 1) {
    return <p className="git-notice">{label('unsupported')}</p>;
  }
  const repo = entries.find(entry => entry.root === selected) ?? entries[0]
    ?? { root: panel.changes.root, path: '', available: true };
  return <ConfigProvider button={{ autoInsertSpace: false }}><div className="git-workspace-dialog git-saved-tab">
    {entries.length > 1 && <Select value={repo.root} onChange={setSelected} aria-label={label('chooseRepo')}
      disabled={panel.busy || !connected} options={entries.map(item => ({ value: item.root,
        label: item.path || item.root }))} />}
    <RepositoryPanel key={repo.root} {...props} page={page} repo={repo} close={() => panel.setTab('changes')} />
  </div></ConfigProvider>;
}

function WorkspaceDialog(props: Props & { page: Page; close: () => void }) {
  const { panel, page, close, log } = props;
  const theme = useGitTheme();
  const entries = panel.repository?.repositories?.filter(item => item.available) ?? [];
  const path = panel.fileTool?.path ?? Object.keys(panel.selected)[0];
  const preferred = panel.tab === 'history' ? panel.historyRepository
    : entries.length && path ? fileOwner(entries, path).root : panel.changes?.root;
  const [selected, setSelected] = useState(preferred);
  const entry = entries.find(item => item.root === selected);
  const repo = entry ?? entries[0] ?? { root: panel.changes!.root, path: '', available: true };
  const isLog = page === 'activity';
  return <ConfigProvider button={{ autoInsertSpace: false }}><Modal open centered title={label(page)} footer={null} width={page === 'prs' ? 860 : 720}
    className="git-tools-modal git-workspace-dialog" styles={{ body: theme }}
    onCancel={close} keyboard={!panel.busy} maskClosable={!panel.busy} closable={!panel.busy}>
    <div className="git-tools-stack">
      {!isLog && (entries.length > 1 && !panel.fileTool
        ? <Select value={repo.root} onChange={setSelected} aria-label={label('chooseRepo')} disabled={panel.busy}
            options={entries.map(item => ({ value: item.root, label: item.path || item.root }))} />
        : <Typography.Text type="secondary" className="git-tools-code">{repo.root}</Typography.Text>)}
      {isLog ? <Activity log={log} /> : <RepositoryPanel key={repo.root} {...props} page={page} repo={repo} />}
    </div>
  </Modal></ConfigProvider>;
}

function RepositoryPanel({ panel, repo, page, close, connected, switchTree }: Props & {
  page: Exclude<Page, 'activity'> | SaveKind; close: () => void; repo: GitRepositoryEntry;
}) {
  const ops = useWorkspaceRequests(panel, repo.root, connected);
  const changes = panel.changes?.workspaces?.find(state => state.root === repo.root)
    ?? (panel.changes?.root === repo.root ? panel.changes : undefined);
  if (!changes) return <Feedback error={label('stale')} />;
  const files = changes.files.filter(file => !file.submodule && !file.conflict);
  const inline = page === 'shelf' || page === 'stash';
  const selected = files.filter(file => {
    const path = workspacePath(repo, file.path);
    return !inline && panel.fileTool
      ? path === panel.fileTool.path && file.version === panel.fileTool.version
      : panel.selected[path] === file.version;
  });
  if (!inline && panel.fileTool && !selected.length && !ops.done) return <Feedback error={label('stale')} />;
  const selection = localSelection(panel.fileSelection(selected.map(file =>
    ({ path: workspacePath(repo, file.path), version: file.version }))), repo, selected);
  const disabled = ops.loading || !connected || panel.busy;
  if (inline) return <>
    <Feedback error={ops.error} />
    <SavedChanges kind={page} changes={changes} selected={selected} disabled={disabled}
      read={ops.read} write={ops.write} back={close} />
  </>;
  const View = sections[page];
  return <>
    <Feedback error={ops.error} loading={ops.loading} />
    {ops.done && <Typography.Text role="status" type="success">{label('completed')}</Typography.Text>}
    <View repo={repo} changes={changes} files={files} selected={selected}
      disabled={disabled} read={ops.read} write={ops.write}
      syncClient={panel.client.sync} selection={selection}
      select={items => {
        panel.replaceSelection(items.map(file => ({ ...file, path: workspacePath(repo, file.path) })));
        panel.setDetail(null); panel.setTab('changes'); close();
      }}
      switchTree={root => { close(); switchTree(root); }} />
  </>;
}
