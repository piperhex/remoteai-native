import type { DownloadClient, DownloadLocation } from '../remote-chat/downloads';
import type { FileClient } from '../remote-chat/fileDownload';
import type { ConnectionMode } from '../remote-chat/protocol';

export type DownloadOperation = 'action' | 'remove' | 'open' | 'reveal' | 'share' | 'retry';

export interface DownloadSource extends DownloadLocation {
  attachment?: import('../lounge/attachments').LoungeAttachment;
  owner: string; deviceId: string; deviceName: string; path: string;
  preview?: import('../remote-chat/downloads').PreviewKind;
  gitCommit?: string;
  sshSessionId?: string;
}
export interface DownloadTask {
  id: string; source: DownloadSource; name: string;
  status: 'queued' | 'preparing' | 'downloading' | 'verifying' | 'ready' | 'saving'
    | 'paused' | 'completed' | 'failed';
  received: number; size: number; createdAt: number; completedAt?: number; message: string;
  revision?: string; mimeType?: string; bytesPerSecond?: number;
  icon?: string;
  protocol?: 'bulk' | 'legacy';
  manifest?: import('../remote-chat/downloadManifest').DownloadManifest;
  checkpoint?: import('../remote-chat/downloadManifest').DownloadCheckpoint;
  verified?: boolean;
  exported?: boolean;
  preparation?: import('../remote-chat/archiveDownload').ArchiveProgress;
  sync?: import('../conversation/sync/taskTypes').SyncDownload;
  browser?: import('./browserTasks').BrowserDownload;
  website?: string;
  mailAttachment?: { identity: string; accountId: string; folderId: string; id: string; partId: string };
}
export interface DownloadConnection {
  owner: string; deviceId: string; deviceName: string; ready: boolean; mode: ConnectionMode;
  threadId?: string; cwd?: string; client: DownloadClient; files: FileClient;
  git?: import('../remote-chat/gitTypes').GitClient;
  projectBrowser?: import('../project-browser/protocol').ProjectBrowserClient;
  ssh?: import('../terminal/ssh').SshApi;
}
