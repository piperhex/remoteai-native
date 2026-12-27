import { displayError } from '../../localization/browserClient';
import { Button, Spin } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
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
import { t } from '../../localization/browserClient';
import { useGitTheme } from './gitTheme';
import { GitWorkspaceTools } from '../workspace/GitWorkspaceTools';
import { useGitJournal } from '../workspace/activity';
import { label } from '../workspace/model';
import './git.css';
import './gitTools.less';

interface PanelProps {
  client: GitClient; cwd: string; connected: boolean; active: boolean;
  desktopDiffs?: boolean;
  onPatch: (commit: GitCommit) => Promise<void>;
}

export function useGitPanelModel({ client, cwd, active, connected }: Omit<PanelProps, 'onPatch'>) {
  const [linked, setLinked] = useState<{ owner: string; host: GitClient; path: string }>();
  useEffect(() => setLinked(undefined), [client, cwd]);
  const root = linked && linked.owner === cwd && linked.host === client ? linked.path : cwd;
  const log = useGitJournal(client, root);
  const workspace = useMemo(() => createGitWorkspaceClient(log.client, root), [log, root]);
  const panel = useRemoteGit({ client: workspace.client, cwd: root, active, connected, refreshInterval: 1000 });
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
  const { panel } = props;
  const setup = showGitSetup(panel, props.connected);
  const diffPath = panel.detail?.kind === 'diff' ? panel.detail.path : undefined;
  const detail = props.desktopDiffs && panel.detail?.kind === 'diff' ? parentGitDetail(panel.detail) : panel.detail;
  const commitFiles = useGitCommitFiles(props.client, detail?.commit?.repository ?? props.cwd, detail?.commit?.hash, props.active && props.connected);
  return <div className="chat-git">
      {props.linked && <div className="git-view-tree">
        <Button type="text" icon={<ArrowLeft size={15} />} disabled={panel.busy} aria-label={label('returnProject')}
          title={label('returnProject')} onClick={() => props.switchTree(props.original)} />
        <span className="git-tools-code">{props.cwd}</span>
      </div>}
      <GitToolbar source={props.source} panel={panel} active={props.active}
        connected={props.connected} onRefresh={props.onRefresh} />
      <GitWorkspaceTools key={props.cwd} panel={panel} active={props.active} connected={props.connected}
        switchTree={props.switchTree} log={props.log} />
      {props.active && panel.fileAction && <GitFileActionDialog panel={panel} connected={props.connected} />}
      {props.active && panel.revisionAction && <GitRevisionDialog panel={panel} connected={props.connected} />}
      {!props.cwd && <p className="git-notice">{t("client.git.chooseAProjectFirst")}</p>}
      {!props.connected && <p className="git-notice">{t("client.git.connectToYourComputerToUseGit")}</p>}
      {panel.error && !setup && <p role="alert" className="git-error">{displayError(panel.error)}</p>}
      {panel.notice && <p role="status" className="git-notice">{panel.notice.startsWith('已提交 ')
        ? t("client.git.committed", { hash: panel.notice.slice(4) }) : displayError(panel.notice)}</p>}
      {panel.busy && !panel.loading && !panel.updating
        && <div className="git-loading"><Spin size="small" />{t("client.threadActions.working")}</div>}
      {panel.detail?.kind === 'diff' && <GitDiff
        key={JSON.stringify([props.cwd, panel.detail.path, panel.detail.commit?.hash])}
        client={props.client} cwd={panel.detail.commit?.repository ?? props.cwd} detail={panel.detail} enabled={props.active && props.connected}
        version={panel.detail.commit ? undefined
          : panel.changes?.files.find(file => file.path === diffPath)?.version}
        desktop={Boolean(props.desktopDiffs)} onBack={panel.backDetail} />}
      {detail?.kind === 'files' && <GitCommitFiles panel={panel} commit={detail.commit} state={commitFiles}
        connected={props.connected} onBack={() => panel.setDetail(parentGitDetail(detail))}
        onSelect={file => panel.setDetail({ kind: 'diff', path: file.path, commit: detail.commit,
          title: `${file.path} · ${detail.commit.hash.slice(0, 8)}` })} />}
      {!setup && !detail && <>
        <div className="git-tabs" role="tablist" aria-label={t("client.git.gitView")}>
          <button type="button" role="tab" aria-selected={panel.tab === 'changes'}
            onClick={() => { panel.setDetail(null); panel.setTab('changes'); }}>
            {t("client.git.changes")}{panel.changes ? ` ${panel.changes.files.length}` : ''}</button>
          <button type="button" role="tab" aria-selected={panel.tab === 'history'}
            onClick={() => { panel.setDetail(null); panel.setTab('history'); }}>
            {t("client.git.history")}</button></div>
        {panel.loading && <div className="git-initial-loading" role="status" aria-live="polite">
          <Spin />
          <span>{t(panel.tab === 'changes' ? "client.git.loadingChanges" : "client.git.loadingCommitHistory")}</span>
        </div>}
        {!panel.loading && panel.tab === 'changes' && <GitChanges panel={panel} connected={props.connected} />}
        {!panel.loading && panel.tab === 'history' && <GitHistory panel={panel} connected={props.connected}
          onPatch={props.onPatch} />}
      </>}
    </div>;
}
