import type { InstallationProgress } from '../cli/installProgressTypes';
import type { AttachmentReference } from '../conversation/attachmentTypes';
import type { FileChange } from '../conversation/types';

export type GuiEngine = 'codex' | 'claude' | 'gemini';
export type ExternalEngine = Exclude<GuiEngine, 'codex'>;
export const CLI_GUI_OPERATION = 'cliGui';
export const CLI_GUI_EVENT = 'cliGui/changed';
export const CLI_DETAIL_CHUNK_CHARS = 256 * 1024;
export const CLI_DETAIL_MAX_CHARS = 64 * 1024 * 1024;

export interface CliModel { id: string; label: string; isDefault?: boolean;
  antigravity?: boolean;
  effortSuffix?: boolean; defaultEffort?: string; efforts?: { id: string; label: string }[] }
export interface CliMode { id: string; label: string }
export interface CliCatalog {
  status: 'ready' | 'unavailable' | 'loading' | 'error';
  /** Only proxy-backed sessions can follow the host's active account catalog. */
  usesGuiModels?: boolean;
  models: CliModel[];
  modes: CliMode[];
  defaultMode?: string;
  currentMode?: string;
}
export interface CliRuntimeStatus {
  editLastMessageV1?: boolean;
  sessionModeV1?: boolean;
  threadSwitchV1?: boolean;
  fileAttachmentsV1?: boolean;
  conversationReferencesV1?: boolean;
  queueV1?: boolean;
  directorySyncV1?: boolean;
  projectDirectoryV1?: boolean;
  status: 'missing' | 'installing' | 'ready' | 'error';
  version: string;
  error?: string;
  cliVersion?: string;
  progress?: InstallationProgress;
}
export interface CliPermission {
  id: string; title: string; description?: string;
  actions: { id: string; label: string; behavior: 'allow' | 'deny' }[];
  questions?: { question: string; options: string[]; multiple?: boolean }[];
}
export interface CliSession {
  currentMode?: string;
  phoneId?: string;
  /** Created as a backing session of another conversation. It never owns a separate sidebar row. */
  backing?: boolean;
  fixedModel?: boolean;
  metricsSessionId?: string;
  permissionCount?: number;
  id: string; engine: ExternalEngine; title: string; cwd: string; model: string;
  status: string; updatedAt: string; archived: boolean;
  effort?: string;
  permissions: CliPermission[];
}
export interface CliEntry {
  /** The provider's rewind target. Projected sequence numbers can be reused after a replay. */
  messageId?: string;
  /** Native message order is stable across CLI replay epochs. Sequence numbers are not. */
  ordinal?: number;
  detailCursor?: CliCursor;
  id: string; first: number; last: number;
  role: 'user' | 'assistant' | 'reasoning' | 'tool' | 'error' | 'notice';
  text: string; title?: string; status?: string;
  tool?: 'shell' | 'read' | 'search' | 'plan';
  cwd?: string;
  exitCode?: number | null;
  changes?: FileChange[];
  images?: string[];
  attachments?: AttachmentReference[];
}
export interface CliCursor { epoch: string; seq: number }
export interface CliDetailChunk { token: string; offset?: number }
export interface CliDetailPart { token: string; offset: number; total: number; text: string; epoch?: string }
export type CliDetailResponse = CliHistory | { detailPart: CliDetailPart };
export interface CliHistory {
  queue?: import('../remote-chat/queue').QueueMessage[];
  session: CliSession; entries: CliEntry[]; cursor?: CliCursor; hasOlder: boolean;
}
export interface AgentSession { engine: GuiEngine; id: string }
export interface ThreadSegment {
  engine: GuiEngine;
  /** Inclusive Codex turn ID or external user-message ordinal. The active segment is open. */
  through?: string | number;
}
export interface ThreadLink {
  sessions: Partial<Record<GuiEngine, string>>;
  segments: ThreadSegment[];
}
export interface ThreadSwitch {
  source: AgentSession; target: AgentSession; revision: number; codexTurnId?: string;
}
interface CliMessage {
  id: string; text: string; messageId: string; images?: string[]; model?: string; effort?: string;
  context?: string; revision?: number; attachments?: AttachmentReference[];
}
export type CliRequest = { engine: ExternalEngine; phone?: import('../remote-chat/devices').PhoneTarget } & (
  | { action: 'status' | 'install' }
  | { action: 'threadLinks' }
  | ({ action: 'switchThread' } & ThreadSwitch)
  | { action: 'catalog'; cwd?: string; id?: string }
  | { action: 'list'; archived: boolean }
  | { action: 'syncList'; archived: boolean; search?: string; more?: boolean;
      projects?: boolean; compact?: boolean; projectPage?: import('../chat/directory/projects').ProjectPage;
      checkpoint?: import('../chat/directory/protocol').DirectoryCheckpoint }
  | { action: 'create'; cwd: string; model: string; mode?: string; effort?: string; backing?: boolean }
  | { action: 'read'; id: string; cursor?: CliCursor; previews?: boolean; detailId?: string;
      detailChunk?: CliDetailChunk }
  | ({ action: 'send'; enqueue?: boolean } & CliMessage)
  | ({ action: 'editMessage'; targetMessageId: string } & CliMessage)
  | { action: 'setMode'; id: string; mode: string; revision?: number }
  | { action: 'queue'; id: string; command: import('../remote-chat/queue').QueueAction | 'queueTake';
      messageId?: string }
  | { action: 'image'; id: string; source: string }
  | { action: 'stop' | 'archive'; id: string }
  | { action: 'approve'; id: string; permissionId: string; actionId: string;
      answers?: Record<string, string> }
);
export interface CliTransport {
  supportsGeminiProjects?(): boolean;
  phoneId?: string;
  compactDirectory?: boolean;
  request<T>(request: CliRequest): Promise<T>;
  subscribe(listener: (change?: CliChange) => void): Promise<() => void> | (() => void);
  directoryStorage?: import('../chat/directory/storage').DirectoryStorage;
  subscribeAccountChange?(listener: () => void): Promise<() => void> | (() => void);
}

export type CliDirectoryEntry = { key: string; kind: 'session'; value: CliSession }
  | import('../chat/directory/projects').ProjectEntry
  | { key: '@page'; kind: 'page'; cursor: string | null; complete: boolean };
export interface CliChange {
  linksChanged?: boolean;
  changes?: CliChange[];
  engine?: ExternalEngine;
  id?: string;
  history?: boolean;
  runtime?: boolean;
  invalidated?: boolean;
  batch?: import('../chat/directory/protocol').DirectoryBatch<CliDirectoryEntry>;
}
