import { displayError, t, useLanguage } from '../../localization/browserClient';
import { Button, Spin } from 'antd';
import { useContext, useEffect, useMemo, useState } from 'react';
import { GitIcon } from './GitIcon';
import type { GitClient, GitCommit } from '../../remote-chat/gitTypes';
import { parentGitDetail, useRemoteGit } from '../../remote-chat/useRemoteGit';
import { useGitCommitFiles } from '../../remote-chat/useGitCommitFiles';
import { GitHistory } from './GitHistory';
import { GitChanges } from './GitChanges';
import { GitCommitFiles } from './GitCommitFiles';
import { GitToolbar, showGitSetup } from './GitToolbar';
import { createGitWorkspaceClient } from '../../remote-chat/gitWorkspaceClient';
import { GitFileActionDialog } from './GitFileActionDialog';
import { GitRevisionDialog } from './GitRevisionDialog';
import { GitDiff } from './GitDiff';
import { WorkspaceDrawerContext, workspaceTabId } from '../../chat/workspaceDrawer';
import { GitTabs } from './GitTabs';
import { useGitTheme } from './gitTheme';
import { GitSaveTab, GitWorkspaceTools } from '../workspace/GitWorkspaceTools';
import { useGitJournal } from '../workspace/activity';
import { label, type Page } from '../workspace/model';
import './git.css';
import './gitTools.less';
import './gitPanel.less';

interface PanelProps {
  client: GitClient; cwd: string; connected: boolean; active: boolean;
  desktopDiffs?: boolean;
  onHide?: () => void;
  onPatch: (commit: GitCommit) => Promise<void>;
}

export function useGitPanelModel({ client, cwd, active, connected }: Omit<PanelProps, 'onPatch'>) {
  const [linked, setLinked] = useState<{ owner: string; host: GitClient; path: string }>();
  useEffect(() => setLinked(undefined), [client, cwd]);
  const root = linked && linked.owner === cwd && linked.host === client ? linked.path : cwd;
  const log = useGitJournal(client, root);
  const workspace = useMemo(() => createGitWorkspaceClient(log.client, root), [log, root]);
  const panel = useRemoteGit({ client: workspace.client, cwd: root, active, connected,
    grouping: 'commit' });
  const switchTree = (path: string) => setLinked(path === cwd ? undefined : { owner: cwd, host: client, path });
  return { client: workspace.client, source: log.client, panel, onRefresh: workspace.refreshRepositories,
    linked: root !== cwd, switchTree, log, cwd: root, original: cwd };
}

/** Compact entry for the offline mobile document, independent of desktop drawer and download services. */
export function GitPanel(props: PanelProps) {
  const theme = useGitTheme();
  const model = useGitPanelModel(props);
  return <div className="chat-git-drawer git-panel-embedded" style={theme}>
    <GitPanelContent {...props} {...model} />
  </div>;
}

export function GitPanelContent(props: PanelProps & ReturnType<typeof useGitPanelModel>) {
  useLanguage();
  const { panel } = props;
  const setup = showGitSetup(panel, props.connected);
  const workspace = useContext(WorkspaceDrawerContext);
  const closed = workspace?.tabs.closed.has(workspaceTabId.git(props.original));
  useEffect(() => {
    // A closed workspace tab can retain its portal. Release its worker on
    // explicit dismissal only, not on minimization or a tab switch.
    if (closed && panel.syncDialog) panel.closeSync();
  }, [closed, panel.syncDialog, panel.closeSync]);
  const [page, setPage] = useState<Page>();
  const openTool = panel.client.workspace && panel.repository?.syncVersion === 1 ? setPage : undefined;
  const { active, connected, switchTree, log } = props;
  const tools = { panel, active, connected, switchTree, log };
  const saveTab = panel.tab === 'stash' || panel.tab === 'shelf' ? panel.tab : undefined;
  const diff = panel.detail?.kind === 'diff' ? panel.detail : null;
  const revision = diff?.commit ?? diff?.amend;
  const detail = panel.detail?.kind === 'diff' ? parentGitDetail(panel.detail) : panel.detail;
  const commitFiles = useGitCommitFiles(props.client, detail?.commit?.repository ?? props.cwd,
    detail?.commit?.hash, props.active && props.connected);
  const showHistory = !setup && !panel.loading && panel.tab === 'history'
    && (!detail || (detail.kind === 'files' && props.desktopDiffs));
  const files = detail?.kind === 'files' && <GitCommitFiles key={detail.commit.hash} panel={panel}
    commit={detail.commit} state={commitFiles} connected={connected} onBack={() => panel.setDetail(null)}
    onSelect={file => panel.setDetail({ kind: 'diff', path: file.path, commit: detail.commit,
      title: `${file.path} · ${detail.commit.hash.slice(0, 8)}` })} />;
  return <div className="chat-git git-panel" data-desktop={Boolean(props.desktopDiffs)}>
      {props.linked && <div className="git-view-tree">
        <Button type="text" icon={<GitIcon name="back" />} disabled={panel.busy} aria-label={label('returnProject')}
          title={label('returnProject')} onClick={() => props.switchTree(props.original)} />
        <span className="git-tools-code">{props.cwd}</span>
      </div>}
      <GitToolbar source={props.source} panel={panel} active={props.active}
        connected={props.connected} onRefresh={props.onRefresh} openTool={openTool} />
      {!setup && <GitTabs panel={panel} onHide={props.desktopDiffs ? workspace?.tabs.hide : props.onHide}>
        <GitWorkspaceTools key={props.cwd} {...tools} page={page} setPage={setPage} />
      </GitTabs>}
      {props.active && panel.fileAction && <GitFileActionDialog panel={panel} connected={props.connected} />}
      {props.active && panel.revisionAction && <GitRevisionDialog panel={panel} connected={props.connected} />}
      {!props.cwd && <p className="git-notice">{t("client.git.chooseAProjectFirst")}</p>}
      {!props.connected && <p className="git-notice">{t("client.git.connectToYourComputerToUseGit")}</p>}
      {panel.error && !setup && <p role="alert" className="git-error">{displayError(panel.error)}</p>}
      {panel.notice && <p role="status" className="git-notice">{panel.notice.startsWith('已提交 ')
        ? t("client.git.committed", { hash: panel.notice.slice(4) }) : displayError(panel.notice)}</p>}
      {panel.busy && !panel.loading && !panel.updating
        && <div className="git-loading"><Spin size="small" />{t("client.threadActions.working")}</div>}
      {props.active && diff && <GitDiff
        client={props.client} cwd={revision?.repository ?? props.cwd} detail={diff}
        enabled={props.connected} version={revision ? undefined
          : panel.changes?.files.find(file => file.path === diff.path)?.version}
        files={revision ? diff.amend?.files ?? commitFiles.files : panel.changes?.files.filter(file => !file.conflict)}
        choose={path => panel.setDetail({ ...diff, path, title: path })} onBack={panel.backDetail} />}
      {showHistory ? <div className="git-log">
        <div className="git-log-list">
          <GitHistory panel={panel} connected={props.active && props.connected} onPatch={props.onPatch} />
        </div>
        {files && <div className="git-log-details">{files}</div>}
      </div> : files}
      {!setup && !detail && panel.loading && <div className="git-initial-loading" role="status" aria-live="polite">
        <Spin />
        <span>{t(panel.tab === 'history' ? 'client.git.loadingCommitHistory' : 'client.git.loadingChanges')}</span>
      </div>}
      {!setup && !detail && !panel.loading && panel.tab === 'changes' && <GitChanges
        key={props.cwd} panel={panel} connected={props.connected} active={props.active}
        desktop={props.desktopDiffs} openTool={openTool} onRefresh={props.onRefresh} />}
      {!setup && !detail && !panel.loading && saveTab && <GitSaveTab key={props.cwd + saveTab}
        {...tools} page={saveTab} />}
    </div>;
}
