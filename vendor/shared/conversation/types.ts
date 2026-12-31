import type { ThreadGoal } from "./goalTypes";
import type { ComputerUseSetup } from "./computerUseSetup";
import type { AttachmentReference } from "./attachmentTypes";
import type { PendingRequest, ProcessingState } from "./processing";

export type AccessMode = "read-only" | "workspace-write" | "danger-full-access";
export interface SkillReference { name: string; path: string }
export interface Skill extends SkillReference {
  description: string;
  shortDescription?: string;
  iconUrl?: string;
  interface?: { displayName?: string; shortDescription?: string;
    iconSmallUrl?: string | null; iconLargeUrl?: string | null };
  enabled: boolean;
}
export interface SkillMention { start: number; end: number; skill: Skill }
export interface ComposerText { text: string; mentions: SkillMention[] }
export interface SkillsResponse { data: { skills: Skill[]; errors: { message: string }[] }[] }
export interface Model {
  id: string;
  model: string;
  displayName: string;
  inputModalities?: string[];
  isDefault: boolean;
  antigravity?: boolean;
  /** This catalog groups earlier model IDs of the form <model>-<effort>. */
  effortSuffix?: boolean;
  defaultReasoningEffort: string;
  supportedReasoningEfforts: { reasoningEffort: string; description: string }[];
}
export interface Content { type: string; text?: string; name?: string; path?: string; url?: string }
export interface FileChange { path: string; diff: string; kind: { type: string; movePath?: string | null } }
export interface PlanStep { step: string; status: string }
export interface SearchResult { title?: string; url?: string; snippet?: string }
export interface Item {
  /** Original message for quoting a displayed segment split by a stream error. */
  sourceMessageId?: string;
  deferredBody?: boolean;
  id: string;
  type: string;
  /** Frontend-only echo of an acknowledged message awaiting its server item. */
  localEcho?: boolean;
  text?: string;
  content?: Content[] | string[];
  summary?: string[];
  command?: string;
  commandPreview?: string;
  detailsRef?: { threadId: string; turnId: string; itemId: string };
  /** CLI history pushes identify the next immutable chunked result by its cursor. */
  cliDetailRevision?: string;
  processRef?: { threadId: string; turnId: string; itemId: string; endItemId: string };
  activityCount?: number;
  processCommandMetrics?: import('../remote-chat/commandMetrics').CommandMetrics;
  /** Results displayed outside the collapsed process keep their existing presentation. */
  processOutputs?: Item[];
  commandActions?: { type: string; name?: string; path?: string | null; query?: string | null }[];
  cwd?: string;
  status?: string;
  aggregatedOutput?: string;
  exitCode?: number | null;
  changes?: FileChange[];
  phase?: "commentary" | "final_answer" | null;
  delivery?: "async" | null;
  questions?: AsyncQuestion[] | null;
  durationMs?: number | null;
  path?: string;
  imageUrl?: string;
  revisedPrompt?: string;
  savedPath?: string;
  failure?: { message?: string } | null;
  imageFailure?: string;
  contentItems?: unknown[];
  success?: boolean;
  progress?: string[];
  action?: { type: string; query?: string; queries?: string[]; url?: string; pattern?: string };
  results?: SearchResult[];
  prompt?: string;
  receiverThreadIds?: string[];
  kind?: string;
  agentThreadId?: string;
  agentPath?: string;
  agentsStates?: Record<string, { status?: string; message?: string | null }>;
  agentStatus?: unknown;
  review?: string;
  name?: string;
  output?: unknown;
  tool?: string;
  server?: string;
  query?: string;
  arguments?: unknown;
  result?: unknown;
  error?: unknown;
}
export interface AsyncQuestion { title: string; options?: string[] | null }
export interface Turn {
  reviewDeferred?: import('./savedReview').ReviewResult;
  savedReviewResult?: import('./savedReview').ReviewResult;
  reviewHasEdits?: boolean;
  reviewCwd?: string;
  reviewIncomplete?: boolean;
  reviewEdits?: Item[];
  workspaceObservation?: { paths: string[]; complete: boolean;
    previews?: { path: string; kind: string; diff: string }[] };
  historyStartsMidTurn?: boolean;
  historyEndsMidTurn?: boolean;
  id: string; status: string; items: Item[]; startedAt?: number | null;
  error?: import("./requestError").RequestError | null;
  retryError?: import("./requestError").RequestError;
  /** Live host timer for the latest failed turn. Reading history never starts a retry. */
  connectionRetry?: { errorId: string; retryAtMs: number; attempt: number };
  requestErrors?: import("./turnRequestErrors").TurnRequestError[];
  completedAt?: number | null;
  durationMs?: number | null;
  diff?: string;
  plan?: PlanStep[];
  planExplanation?: string | null;
}
export interface Thread {
  /** Activity from the CLI currently handling this sidebar entry. */
  agentActivity?: { running: boolean; needsInput: boolean };
  tokenUsage?: ThreadTokenUsage;
  id: string;
  name?: string | null;
  preview: string;
  cwd: string;
  updatedAt: number;
  status?: { type: string };
  turns?: Turn[];
}
export interface Question {
  id: string;
  header: string;
  question: string;
  isSecret?: boolean;
  options?: { label: string; description: string }[];
}
export interface ThreadTokenUsage {
  /** Codex's active-context estimate used by its compaction check, separate from billed usage. */
  contextTokens?: number | null;
  total: { totalTokens: number };
  last: { totalTokens: number };
  modelContextWindow?: number | null;
}
export interface EventParams extends ComputerUseSetup {
  sideChat?: GuiEvent;
  review?: { turnId: string; fields: import('./savedReview').ReviewFields };
  notificationEventId?: string;
  threadName?: string | null;
  serverName?: string;
  _meta?: { tool_name?: string; tool_params?: Record<string, unknown> };
  userMessageIndex?: number;
  /** Neighbours locate acknowledged messages when history is ahead of the acknowledgement. */
  afterItemId?: string;
  beforeItemId?: string;
  afterTurnId?: string;
  beforeTurnId?: string;
  unattendedSetup?: AutomaticSetupStatus;
  goal?: ThreadGoal;
  threadId?: string;
  thread?: Thread;
  turnId?: string;
  turn?: Turn;
  itemId?: string;
  item?: Item;
  delta?: string;
  message?: string;
  explanation?: string | null;
  summaryIndex?: number;
  contentIndex?: number;
  requestId?: string | number;
  reason?: string;
  command?: string;
  cwd?: string;
  grantRoot?: string;
  permissions?: {
    network?: { enabled?: boolean };
    fileSystem?: { read?: string[]; write?: string[]; entries?: unknown[] };
  };
  availableDecisions?: unknown[];
  questions?: Question[];
  diff?: string;
  plan?: PlanStep[];
  tokenUsage?: ThreadTokenUsage;
  error?: import("./requestError").RequestError;
  errorId?: string;
  willRetry?: boolean;
}
export type AutomaticSetupStatus = "installing" | "ready" | "failed";
export interface GuiEvent { method: string; params: EventParams; id?: string | number | null }
export interface Conversation {
  historyPage?: import('../remote-chat/historyPage').HistoryPage;
  processing?: ProcessingState;
  thread: Thread;
  turns: Turn[];
  activeTurn: string | null;
  tokens: number;
  tokenUsage?: ThreadTokenUsage;
  error: string;
}
export interface ListResponse<T> { data: T[]; nextCursor: string | null }
export interface Settings { cwd: string; model: string; effort: string; access: AccessMode }
export interface ThreadReadState { turnId: string; unread: boolean; failed?: boolean }
export interface GuiState extends ComputerUseSetup {
  phone?: import('../remote-chat/devices').ChatComputer;
    groupCursors?: Record<string, string | null>;
    groupLoading?: Record<string, boolean>;
  capacityRetry?: import("./capacityRetry").CapacityRetryState;
  modelSettingsLoading?: boolean;
  modelCatalogLoading?: boolean;
  modelCatalogError?: string;
  unattendedSetup?: AutomaticSetupStatus;
  workspaceBusy?: boolean;
  pendingRequest?: PendingRequest;
  goals?: Record<string, ThreadGoal | null>;
  goalErrors?: Record<string, string>;
  goalBusy?: boolean;
  queued: Record<string, QueuedMessage[]>;
  connection: "offline" | "connecting" | "ready";
  threads: Thread[];
  conversations: Record<string, Conversation>;
  selected: string | null;
  models: Model[];
  approvals: GuiEvent[];
  settings: Settings;
  loading: boolean;
  sending: boolean;
  deleting?: string;
  forking?: string;
  compacting?: string;
  archived: boolean;
  search: string;
  cursor: string | null;
  error: string;
  pins: string[];
  projects: string[];
  pinnedProjects: string[];
  grouping: import('../chat/groups/model').Grouping;
  threadReadState: Record<string, ThreadReadState>;
  removingProject?: string;
  projectOverrides: Record<string, string>;
}
export type ApprovalReply = {
  id: string | number;
  decision?: "accept" | "decline" | "cancel";
  answers?: Record<string, { answers: string[] }>;
};
export type Request =
  | import('./sideChat/protocol').SideChatRequest
  | import('./discoveryDocument').DiscoveryRequest
  | import('./recovery/types').RecoveryRequest
  | { operation: 'runningAgents'; threadIds: string[] }
  | ({ operation: 'toolDetails' } & NonNullable<Item['detailsRef']>)
  | ({ operation: 'savedTurnReview' } & import('./savedReview').SavedReviewTarget)
  | ({ operation: 'processDetails' } & NonNullable<Item['processRef']>)
  | Exclude<import('../project-browser/protocol').ProjectBrowserRequest, { operation: 'projectFiles' }>
  | { operation: 'suggestNextPrompt'; threadId: string; sourceTurnId: string; model: string;
      effort: 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultra' }
  | { operation: 'fileManifest'; threadId: string; id: string; page?: number; maxBytes: number }
  | import("../remote-chat/video").VideoRequest
  | import("../remote-chat/fileDownload").FileRequest
  | { operation: "textPreview"; threadId: string; path: string; maxBytes?: number }
  | ({ operation: "projectFiles" } & import('../remote-chat/projectFiles').ProjectFilesRequest)
  | { operation: "projectDirectories"; directory: string; includeFiles?: boolean }
    | ({ operation: 'downloadOpen'; maxBytes?: number }
      & import('../remote-chat/downloads').DownloadOpen)
    | ({ operation: 'previewOpen' } & import('../remote-chat/downloads').PreviewOpen)
  | ({ operation: 'downloadBrowse' } & import('../remote-chat/downloads').DownloadBrowse)
  | { operation: "deleteMessage"; threadId: string; turnId: string; itemId: string; access: AccessMode }
  | { operation: "editMessage"; threadId: string; turnId: string; itemId: string; text: string; interruptTurnId?: string;
      removedImageIndexes?: number[]; images?: string[]; skills?: SkillReference[];
      model?: string; effort?: string; access: AccessMode; cwd?: string }
  | { operation: "imagePreview"; threadId: string; source: string; variant?: "thumbnail" | "original"; maxBytes?: number }
  | { operation: "goalGet" | "goalClear"; threadId: string }
  | { operation: "goalSet"; threadId: string; objective?: string; status: "active" | "paused" }
  | { operation: "plugins"; cwd?: string }
  | { operation: "cozeCatalog" }
  | { operation: "remoteComputers" }
  | { operation: "sendBatch"; threadId: string; messages: MessageInput[]; planMode?: boolean;
      model?: string; effort?: string; access: AccessMode; cwd?: string }
  | { operation: "steer"; threadId: string; turnId: string; text: string; images: string[];
      skills: SkillReference[]; attachments?: AttachmentReference[]; transferMode?: 'direct' | 'relay' }
  | { operation: "skills"; cwd?: string }
  | { operation: "models"; cursor?: string; cacheOnly?: boolean;
    discovery?: { refreshId: string; accountId: string; source: 'official' | 'admin' | 'provider' | 'cancel' } }
  | { operation: "list"; cursor?: string; archived: boolean; search?: string; limit?: number; force?: boolean }
  | { operation: "projectThreadIndex"; archived: boolean }
  | { operation: "groupThreadSummaries"; threadIds: string[]; archived: boolean }
  | ({ operation: "groupMembersPage"; projects: { path: string; name: string }[];
      projectOverrides: Record<string, string> } & import('../chat/groups/model').GroupMembersQuery)
  | { operation: "start"; cwd?: string; model?: string; access: AccessMode;
      phone?: import('../remote-chat/devices').PhoneTarget }
  | { operation: "fork"; threadId: string; turnId: string; access: AccessMode; cwd?: string }
  | { operation: "resume"; threadId: string; access: AccessMode; cwd?: string; summaryOnly?: boolean; pagedTurnReviews?: boolean }
  | { operation: "send"; threadId: string; text: string; images: string[]; access: AccessMode;
      planMode?: boolean;
      continueTurnId?: string;
      transferMode?: 'direct' | 'relay';
      model?: string; effort?: string; cwd?: string; skills?: SkillReference[]; attachments?: AttachmentReference[] }
  | { operation: "read"; threadId: string; includeToolDetails?: boolean; pagedTurnReviews?: boolean;
      window?: import('../remote-chat/historyPage').HistoryWindow & { pageSize?: number } }
  | { operation: "archive" | "unarchive" | "compact"; threadId: string }
  | { operation: "rename"; threadId: string; name: string }
  | { operation: "generateTitle"; threadId: string; prompt: string;
      settings: import('../chat/titleSettings').TitleSettings }
  | { operation: "retryStream"; threadId: string; turnId: string; errorId: string; cancel?: boolean }
  | { operation: "retryCapacity"; threadId: string; turnId: string; retryAtMs: number }
  | { operation: "interrupt"; threadId: string; turnId: string };

export interface MessageInput {
  planMode?: boolean;
  continueTurnId?: string;
  /** Correlates the originating client's optimistic queue preview with the accepted message. */
  clientId?: string;
  /** Assigned by the desktop host when it accepts a remote message. */
  transferMode?: 'direct' | 'relay';
  text: string; images: string[]; skills: SkillReference[]; attachments?: AttachmentReference[];
}
export interface QueuedMessage extends MessageInput {
  id: string;
  needsReview?: boolean;
  busy?: boolean;
  error?: string;
  model: string;
  effort: string;
  access: AccessMode;
}
