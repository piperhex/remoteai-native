import type { TerminalRead, TerminalInfo, TerminalSize, TerminalLaunchOptions, TerminalViewport } from '../terminal/types';
import type { SshApi, SshConnect, SshEndpoint, SshFileAction, SshFileReply, SshX11 } from '../terminal/ssh';
import type { SshProfileStore } from '../terminal/sshProfiles';
import { withGuiToolWatch, type WatchGuiTool } from './toolUpdates';
import { createProjectBrowserClient, type ProjectBrowserClient } from '../project-browser/protocol';
import { createProjectDirectoryLoader } from './projectDirectories';
import { projectDownloads } from '../project-browser/downloads';
import { createGuiFilesClient } from './files';
import { END_PORT_PROCESS, LIST_PORTS, remotePortClient } from '../port-manager/protocol';
import { ANDROID_DISPLAY, androidClient } from '../android-display/protocol';
import type { TerminalLinkRequest, TerminalLinkReply } from '../terminal/links';
import { desktopClient } from '../remote-desktop/protocol';
import { createReviewClient } from './taskReview';
import { GIT_WORKFLOW, gitExtensions, type GitExtensions } from './gitExtras/protocol';
import type { GitRequest, GitStatus } from './gitWorkspace';
import { PROJECT_LIST_OPERATION, PROJECT_SELECT_OPERATION, type ProjectSelection } from './projects';
import type { ChatProject } from './client/types';
import { CODEX_STATUS_OPERATION, type CodexServiceStatus } from '../codex-status/status';
import { createGuiSettingsClient, GUI_SETTINGS_OPERATIONS } from './guiSettings';
import type { GitClient, GitActionRequest, GitChanges, GitCommitFile, GitCommitRequest, GitDiff, GitHistory,
  GitFileActionRequest, GitRepository, GitRevisionRequest, GitMessageRequest, GitSettings,
  GitConflict, GitResolution, GitReviewScope } from './gitTypes';

import type { CliRelease, CliUpdatePolicy, CliVersionPage } from '../cli/installerState';
export type { CliRelease } from '../cli/installerState';
const unavailableProfiles: SshProfileStore = {
  list: async () => { throw new Error('client.ssh.updateRequired'); },
  save: async () => { throw new Error('client.ssh.updateRequired'); },
  remove: async () => { throw new Error('client.ssh.updateRequired'); },
};
export interface CliProgress { downloaded: number; total: number; phase: 'downloading' | 'installing' }
export interface RemoteCliStatus {
  version: string | null;
  release?: CliRelease | null;
  policy?: CliUpdatePolicy;
  targetVersion?: string;
  installing: boolean;
  progress: CliProgress | null;
  error: string;
}
export const GUI_TOOL_OPERATIONS = new Set([
  GIT_WORKFLOW,
  ...GUI_SETTINGS_OPERATIONS,
  LIST_PORTS, END_PORT_PROCESS,
  ANDROID_DISPLAY,
  CODEX_STATUS_OPERATION,
  'guiBrowser',
  PROJECT_LIST_OPERATION, PROJECT_SELECT_OPERATION,
  'guiCliStatus', 'guiCliRelease', 'guiCliInstall', 'guiReconnect',
  'guiCliVersions', 'guiCliSetPolicy',
  'guiTerminalList', 'guiTerminalOpen', 'guiTerminalRead', 'guiTerminalWrite', 'guiTerminalResize', 'guiTerminalClose',
  'guiTerminalLink', 'guiTerminalWriteBinary', 'guiTerminalBinaryMode',
  'guiTerminalSshProbe', 'guiTerminalSshOpen', 'guiTerminalSshFiles',
  'guiTerminalSshEnsureX11', 'guiTerminalSshMonitor',
  'guiTerminalSshProfiles', 'guiTerminalSshProfileSave', 'guiTerminalSshProfileRemove',
  'guiGitChanges', 'guiGitDiff', 'guiGitWorkspaceDiff', 'guiGitHistory', 'guiGitCommit', 'guiGitCommitFiles',
  'guiGitRepository', 'guiGitAction', 'guiGitFileAction', 'guiGitWorkspace', 'guiGitRevision',
  'guiGitGenerateMessage',
  'guiGitSettings',
  'guiGitConflict', 'guiGitResolveConflict', 'guiGitContinueIntegration',
  'guiTaskReview', 'guiTaskRestore',
]);

/** Requests use the selected computer's authenticated chat connection. */
export function createGuiToolsClient(request: <T>(body: object) => Promise<T>,
  diagnostic?: import('./diagnostics').ConnectionDiagnostic,
  nativeMedia?: import('../remote-desktop/nativeMedia').NativeMediaFactory,
  stream?: import('../port-mapping/socket').MappingSocketFactory, watch?: WatchGuiTool) {
  const files = createGuiFilesClient(request, stream);
  const workflows: Partial<GitExtensions> = gitExtensions(call => request({ operation: GIT_WORKFLOW, ...call }), watch);
  const review = createReviewClient(request);
  // Project checks follow the selected project computer. Conversation-level review stays on its agent.
  const checks: Pick<GitClient, 'checks'> = { checks: {
    ...(watch && { watch }),
    snapshot: cwd => request({ operation: GIT_WORKFLOW, tool: 'checks', cwd, request: { action: 'snapshot' } }),
    run: (cwd, check, revision) => request({ operation: GIT_WORKFLOW, tool: 'checks', cwd,
      request: { action: 'run', check, revision } }),
  } };
  const projectBrowser: ProjectBrowserClient = {
    ...createProjectBrowserClient(request, projectDownloads(request, undefined, watch)),
    directories: createProjectDirectoryLoader(request),
    timeline: workflows.timeline,
  };
  const terminalFiles: Pick<import('../terminal/types').TerminalApi, 'files'> = { files: {
    browser: projectBrowser,
    metadata: async path => {
      const result = await files.perform({ path, threadId: null }, { type: 'metadata' });
      if (!result.metadata) throw new Error('client.projectExplorer.loadError');
      return result.metadata;
    },
  } };
  const ssh: SshApi = {
    profiles: unavailableProfiles,
    monitor: withGuiToolWatch((id: string) => request<import('../terminal/ssh').ServerSample>(
      { operation: 'guiTerminalSshMonitor', id }), watch),
    probe: (endpoint: SshEndpoint) => request<string>({ operation: 'guiTerminalSshProbe', endpoint }),
    ensureX11: (options: SshX11) => request<void>({ operation: 'guiTerminalSshEnsureX11', options }),
    open: (input: SshConnect, cwd: string) =>
      request<TerminalInfo>({ operation: 'guiTerminalSshOpen', request: input, cwd }),
    files: (id: string, input: SshFileAction) =>
      request<SshFileReply>({ operation: 'guiTerminalSshFiles', id, request: input }),
  };
  return {
    settings: createGuiSettingsClient(request),
    ports: remotePortClient(request),
    android: androidClient(input => request({ operation: ANDROID_DISPLAY, request: input }), undefined, watch),
    serviceStatus: () => request<CodexServiceStatus>({ operation: CODEX_STATUS_OPERATION }),
    browser: (input: import('../browser/automation').BrowserRequest) =>
      request<import('../browser/automation').BrowserReply>({ operation: 'guiBrowser', request: input }),
    projectBrowser,
    files,
    projects: {
      list: () => request<ChatProject[]>({ operation: PROJECT_LIST_OPERATION }),
      select: (input: ProjectSelection) => request<ChatProject>({ ...input, operation: PROJECT_SELECT_OPERATION }),
      moveThread: (threadId: string, cwd: string) =>
        request<ChatProject & { sidebar: import('./sidebar').SidebarSnapshot }>({
          operation: PROJECT_SELECT_OPERATION, threadId, cwd, removeFromGroup: true,
        }),
    },
    ...(watch && { watch }),
    review: { ...review, ...(watch && { watch }) },
    desktop: desktopClient(request, diagnostic, nativeMedia, watch),
    status: () => request<RemoteCliStatus>({ operation: 'guiCliStatus' }),
    release: () => request<CliRelease>({ operation: 'guiCliRelease' }),
    versions: (page: number) => request<CliVersionPage>({ operation: 'guiCliVersions', page }),
    setPolicy: (policy: CliUpdatePolicy) => request<RemoteCliStatus>({ operation: 'guiCliSetPolicy', policy }),
    install: (version: string) => request<RemoteCliStatus>({ operation: 'guiCliInstall', version }),
    reconnect: () => request<void>({ operation: 'guiReconnect' }),
    workspace: withGuiToolWatch((input: GitRequest) =>
      request<GitStatus>({ operation: 'guiGitWorkspace', request: input }), watch),
    git: {
      ...(watch && { watch }),
      ...workflows,
      ...checks,
      savedReview: (target: import('../conversation/savedReview').SavedReviewTarget) =>
        request<import('../conversation/savedReview').SavedReviewPage>({ ...target, operation: 'savedTurnReview' }),
      conflict: (cwd: string, path: string) => request<GitConflict>({ operation: 'guiGitConflict', cwd, path }),
      resolveConflict: (input: GitResolution) => request<void>({ ...input, operation: 'guiGitResolveConflict' }),
      continueIntegration: (cwd: string, version: string) =>
        request<void>({ operation: 'guiGitContinueIntegration', cwd, version }),
      settings: (autoMessage?: boolean) => request<GitSettings>({ operation: 'guiGitSettings', autoMessage }),
      generateMessage: (input: GitMessageRequest) =>
        request<{ message: string }>({ ...input, operation: 'guiGitGenerateMessage' }),
      revision: (input: GitRevisionRequest) => request<void>({ ...input, operation: 'guiGitRevision' }),
      repository: (cwd: string, includeChildren?: boolean) =>
        request<GitRepository>({ operation: 'guiGitRepository', cwd, includeChildren }),
      action: (input: GitActionRequest) => request<void>({ ...input, operation: 'guiGitAction' }),
      changes: (cwd: string) => request<GitChanges>({ operation: 'guiGitChanges', cwd }),
      diff: (cwd: string, path: string, commit?: string, scope?: GitReviewScope) =>
        request<GitDiff>({ operation: scope ? 'guiGitWorkspaceDiff' : 'guiGitDiff', cwd, path, commit, scope }),
      history: (cwd: string, skip: number) => request<GitHistory>({ operation: 'guiGitHistory', cwd, skip }),
      commitFiles: (cwd: string, commit: string) =>
        request<GitCommitFile[]>({ operation: 'guiGitCommitFiles', cwd, commit }),
      commit: (input: GitCommitRequest) => request<{ hash: string }>({ ...input, operation: 'guiGitCommit' }),
      fileAction: (input: GitFileActionRequest) => request<void>({ ...input, operation: 'guiGitFileAction' }),
    },
    terminal: {
      ...(watch && { watch }),
      ...terminalFiles,
      ssh,
      link: (id: string, input: TerminalLinkRequest) =>
        request<TerminalLinkReply>({ operation: 'guiTerminalLink', id, request: input }),
      list: (cwd: string) => request<TerminalInfo[]>({ operation: 'guiTerminalList', cwd }),
      open: (cwd: string, size: TerminalSize, projectCwd?: string, options?: TerminalLaunchOptions) =>
        request<TerminalInfo>({ operation: 'guiTerminalOpen', cwd, size, ...options,
          ...(projectCwd === undefined ? {} : { projectCwd }) }),
      read: (id: string, cursor: number, token?: string, viewport?: TerminalViewport) =>
        request<TerminalRead>({ operation: 'guiTerminalRead', id, cursor, token, viewport }),
      write: (id: string, data: string) => request<void>({ operation: 'guiTerminalWrite', id, data }),
      writeBinary: (id: string, data: number[]) => request<void>({ operation: 'guiTerminalWriteBinary', id, data }),
      binaryMode: (id: string, token: string, enabled: boolean) =>
        request<void>({ operation: 'guiTerminalBinaryMode', id, token, enabled }),
      resize: (id: string, size: TerminalSize) => request<void>({ operation: 'guiTerminalResize', id, size }),
      close: (id: string) => request<void>({ operation: 'guiTerminalClose', id }),
    },
  };
}

export type GuiToolsClient = ReturnType<typeof createGuiToolsClient>;
