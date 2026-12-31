import { currentRunningTurn } from '../../chat/runningTurn';
import type { ChatConnection, ConnectionEvents } from './connection';
import { computerUseSetupState } from '../../conversation/computerUseSetup';
import { createRecoveryClient } from '../../conversation/recovery/types';
import { modelSelectionError } from '../../conversation/modelSelection';
import { openPreparedDownload } from '../archiveDownload';
import { filePreviewKind } from '../../file-preview/kinds';
import { canCacheHtmlPreview, readHtmlDocument } from '../htmlDocument';
import { mergeTaskDelivery } from '../taskDelivery';
import type { RemoteComposerCatalog } from '../composerCatalog';
import type { ProjectFilesRequest, ProjectFilesResponse } from '../projectFiles';
import { applyChatEvent } from './events';
import { visibleConversationEvent } from '../../conversation/eventVisibility';
import { pagedReviewEvent } from '../../conversation/savedReview';
import { isTextDelta, StreamFrame } from '../../chat/streamFrame';
import { syncChatProcessing } from './processing';
import { mergeHistory } from './history';
import { historyLoadResult } from './historyLoad';
import { HISTORY_CHANGED } from '../historySync';
import { contentStringHash } from '../stringHash';
import { historyEndId, type HistoryPage } from '../historyPage';
import { ThreadScrollPositions, type ThreadReadingPosition } from '../../chat/threadScrollPosition';
import { HistoryReader } from './historyReader';
import { residentHistory, residentPage } from './residentHistory';
import { readNewerHistory } from './newerHistory';
import { newerPage, readingWindow } from './readingWindow';
import type { HistoryVersionSource } from './historyPreparation';
import { HistoryCache } from './historyCache';
import { ImageCache } from './imageCache';
import { ThreadActions, threadMutationPatch, type ThreadMutation } from './threadActions';
import { ProjectActions } from './projectActions';
import { createRemoteGroups } from './groups';
import { ThreadListRequests } from './threadListRequests';
import { ThreadListCache } from './threadListCache';
import { mergeThreadList } from './threadListSnapshot';
import { RemoteDirectory } from './directory';
import { DIRECTORY_EVENT, type DirectoryEvent } from '../../chat/directory/protocol';
import type { ChatDirectoryEntry, DirectoryQuery } from '../../chat/directory/documents';
import type { ProjectPage } from '../../chat/directory/projects';
import type { DirectoryStorage } from '../../chat/directory/storage';
import { forkConversation } from './forkConversation';
import { RemoteMessageEditor } from './messageEdit';
import { OfflineWriter, type OfflineHistoryStore } from './offline';
import { offlineImage } from './offlineImages';
import { validateChatImages } from '../attachments';
import { hasUpload } from '../uploadProgress';
import { compactUnavailableReason } from './composerCommands';
import type { ConnectionMode } from '../protocol';
import { chatApprovals, chatHandshake } from '../handshake';
import { CONNECTION_ERRORS, guiConnectionError, UNSUPPORTED_OPERATION } from '../connectionErrors';
import { COMPOSER_EVENT, type ComposerSettings, type ComposerSnapshot } from '../composer';
import { RemoteComposerSettings } from './composerSettings';
import { RemoteGoals } from './goals';
import { emptySidebar, SIDEBAR_EVENT, type SidebarSnapshot } from '../sidebar';
import { emptyQueue, QUEUE_EVENT, type QueueAction, type QueueSnapshot } from '../queue';
import { QueueConnection } from './queueConnection';
import { LocalOutbox, type OutboxMessage } from './localOutbox';
import { uiText } from '../../localization/uiText';
import type { ChatComputer } from '../devices';
import { AsyncAnswers } from './asyncAnswers';
import { createAccountTransports, createGuiAccountsClient } from './guiAccounts';
import { createRemoteDictationClient } from '../dictation';
import { GUI_ACCOUNT_SELECTION_EVENT } from '../guiAccounts';
import { createContextSettingsClient } from './contextSettings';
import { createGuiToolsClient } from '../guiTools';
import { GuiToolUpdates, TOOL_EVENT, withGuiToolWatch } from '../toolUpdates';
import { ProjectClients } from './projectClients';
import { createProjectDirectoryLoader } from '../projectDirectories';
import { projectLocation, projectMessage, PROJECT_PREFIX, PROJECT_UNAVAILABLE } from '../projectComputer';
import type { SshProfileStore } from '../../terminal/sshProfiles';
import type { MappingSocket } from '../../port-mapping/socket';
import { MAPPING_UPDATE_REQUIRED } from '../../port-mapping/errors';
import { canSelectProject, canMoveThreadToProject } from '../projects';
import { CONVERSATION_METRICS_OPERATION, type ReadConversationMetrics } from '../conversationMetrics';
import type { ReadRunningAgents } from '../../conversation/runningAgents/model';
import { SIDE_CHAT_EVENT, type SideChatClient } from '../../conversation/sideChat/protocol';
import { TOKEN_SUMMARY_OPERATION, type ReadTokenSummary } from '../tokenSummary';
import type { PetUsageSource } from '../../companionPet/usage';
import { decodeTokenSummary, QUOTA_HISTORY_FORMAT, type TokenSummaryResponse } from '../tokenSummaryCodec';
import { DraftScopes } from './draftScopes';
import { initialChatState, type ApprovalReply, type ChatProject, type ChatState, type GuiEvent,
  type ListResponse, type Request, type SendInput, type SkillsResponse, type Thread } from './types';

const SYNCHRONIZATION_RETRY_MS = 3000;
type ReadErrorSource = 'list' | 'history';

export class ChatController {
  private target?: ChatComputer;
  get phone() { return this.target; }
  /** A controller, its pending sends and offline stores belong to exactly one host/phone combination. */
  setPhone(phone?: ChatComputer) {
    if ((this.active || this.stopped || this.target) && this.target?.deviceId !== phone?.deviceId) {
      throw new Error(uiText('client.phoneChat.changed'));
    }
    this.target = phone;
    this.directory.phoneId = phone?.deviceId;
  }
  readonly taskRecovery = createRecoveryClient(body => this.connection.request('request', body),
    listener => this.subscribeEvents(listener));
  openRecoveryThread = async (threadId: string) => {
    let selection = ++this.selectionGeneration;
    const connection = this.synchronization;
    const current = () => selection === this.selectionGeneration && connection === this.synchronization;
    try {
      const result = await this.request<{ thread: Thread }>({ operation: 'read', threadId });
      if (!current()) return;
      const loading = this.select(result.thread);
      // select marks the new selection synchronously before loading its history.
      selection = this.selectionGeneration;
      await loading;
    } catch (error) { if (current()) this.failure(error); }
  };
  /** Enable before start only when the host UI supports loading individual tool details. */
  deferToolDetails = false;
  /** An embedded conversation has no directory and must not read the account's cached selection. */
  documentChat = false;
  pagedTurnReviews = false;
  deferProcessDetails = false;
  readonly groups = createRemoteGroups({ ready: () => this.state.ready, generation: () => this.synchronization,
    request: body => this.connection.request('request', body), apply: sidebar => this.applySidebar(sidebar) });
  readonly projectActions = new ProjectActions({ snapshot: () => this.state, update: patch => this.update(patch),
    generation: () => this.synchronization,
    request: body => this.connection.request('request', body), complete: sidebar => this.applySidebar(sidebar) });
  readonly messageEditor = new RemoteMessageEditor({ snapshot: () => this.state,
    update: patch => this.update(patch), request: body => this.request(body),
    image: (threadId, source) => this.imagePreview(threadId, source, true), invalidate: threadId => {
      this.histories.remove(threadId);
      if (this.state.selected?.id !== threadId) return;
      this.readGeneration += 1;
      this.refreshThreadId = null;
      this.update({ historyLoading: false, historyLoadingMore: false });
    } });
  readonly threadActions = new ThreadActions({ snapshot: () => this.state, update: patch => this.update(patch),
    request: body => this.connection.request('request', body),
    complete: (body, result) => body.operation === 'threadPin'
      ? this.applySidebar(result as SidebarSnapshot) : this.completeThreadMutation(body),
    refresh: () => this.list({ background: true }) });
  readonly goals = new RemoteGoals({ snapshot: () => this.state, update: (patch) => this.update(patch),
    request: (body) => this.request(body), created: (id, settings) => {
      this.draftScopes.created(this.state.draftScope ?? '', id);
      return this.composer.created(id, settings);
    },
    generation: () => this.synchronization });
  private state = initialChatState();
  readonly draftScopes: DraftScopes;
  readonly directory = new RemoteDirectory({ request: body => this.connection.request('request', body),
    apply: (query, projection) => this.applyDirectory(query, projection), failed: () => this.cacheFailure() });
  subscribeDirectory = this.directory.subscribe;
  set compactDirectory(value: boolean) {
    this.directory.compact = value;
    this.cliGui.compactDirectory = value;
  }
  private directoryViews = new Map<string, { threads: Thread[]; sidebar: SidebarSnapshot; cursor: string | null }>();
  private directoryNegotiated = false;
  set directoryStorage(store: DirectoryStorage | undefined) {
    this.directory.storage = store; this.cliGui.directoryStorage = store;
  }
  private readErrorSource?: ReadErrorSource;
  private readonly listeners = new Set<() => void>();
  private readonly eventListeners = new Set<(event: GuiEvent) => void>();
  private readonly stream = new StreamFrame(events => {
    this.state = events.reduce(applyChatEvent, this.state);
    this.emit();
    this.markViewed();
  });
  private readonly connection: Pick<ChatConnection, 'request' | 'start' | 'stop'>
    & Partial<Pick<ChatConnection, 'confirmHostIdentity' | 'reportDiagnostic' | 'retryNow' | 'openNativeMedia'
      | 'downloadsBulk' | 'setBulkSupport' | 'mappingStreams' | 'attempts'>>;
  private readonly queueConnection = new QueueConnection((body) => this.connection.request('request', body));
  private readonly localOutbox = new LocalOutbox({ deliver: message => this.deliverLocalMessage(message),
    changed: localQueue => this.update({ localQueue }) });
  private readonly asyncAnswers = new AsyncAnswers({ snapshot: () => this.state,
    request: (body) => this.connection.request('request', body), update: (patch) => this.update(patch),
    applyQueue: (queue) => this.applyQueue(queue), refresh: () => this.refreshSelected() });
  readonly guiAccounts = createGuiAccountsClient({
    request: (body) => this.connection.request('request', body), subscribe: (listener) => this.subscribeEvents(listener),
  });
  readonly dictation = createRemoteDictationClient({
    request: body => this.connection.request('request', body),
    subscribeAccountChange: changed => this.subscribeEvents(event => {
      if (event.method === GUI_ACCOUNT_SELECTION_EVENT) changed();
    }),
  });
  private readonly toolUpdates = new GuiToolUpdates(body => this.connection.request('request', body));
  readonly watchGuiTool = this.toolUpdates.watch;
  readonly guiTools = createGuiToolsClient(<T>(body: object) => this.connection.request<T>('request', body),
    (event, fields) => this.connection.reportDiagnostic?.(event, fields),
    viewId => this.connection.openNativeMedia?.(viewId) ?? Promise.resolve(undefined),
    (resource, url, options): Promise<MappingSocket> => this.connection.mappingStreams
      ? this.connection.mappingStreams.open(resource, url, options)
      : Promise.reject(new Error(MAPPING_UPDATE_REQUIRED)), this.watchGuiTool);
  readonly projectClients = new ProjectClients(this.guiTools, body => this.connection.request('request', body),
    () => this.state.ready && !!this.state.agentProjectsSupported && !this.target);
  private readonly listRequests = new ThreadListRequests(async () => {
    if (this.active && this.transportConnected) await this.list({ background: true, force: true });
  });
  private readonly threadList = new ThreadListCache(async (query, force) => {
    const result = await this.request<ListResponse<Thread> & { sidebar?: SidebarSnapshot }>({
      operation: 'list', ...query, ...(force ? { force: true } : {}),
    });
    this.applySidebar(result.sidebar);
    return result;
  });
  private manualList?: Promise<void>;
  private readGeneration = 0;
  private selectionGeneration = 0;
  private refreshThreadId: string | null = null;
  private synchronization = 0;
  private synchronizing?: number;
  private skillGeneration = 0;
  private active = false;
  private stopped = false;
  private transportConnected = false;
  private syncTimer?: ReturnType<typeof setTimeout>;
  private readonly images = new ImageCache(<T>(body: Parameters<ConstructorParameters<typeof ImageCache>[0]>[0]) =>
    this.connection.request<T>('request', body));
  private readonly histories = new HistoryCache();
  readonly scrollPositions = new ThreadScrollPositions();
  private uncachedReading?: ThreadReadingPosition;
  private readonly historyReader: HistoryReader;
  private readonly historyPages = new Map<string, HistoryPage>();
  private expandedHistory = false;
  private readonly resident = new WeakSet<Thread>();
  private historyTimer?: ReturnType<typeof setTimeout>;
  private historyDirty = false;
  private olderQueued = false;
  private historyDirection?: 'older' | 'newer';
  private olderStartedAt?: number;
  private readonly composer = new RemoteComposerSettings({ snapshot: () => this.state,
    update: (patch) => this.update(patch), ready: () => this.active && this.state.ready,
    request: (body) => this.connection.request('request', body) });
  private viewing = true;
  private historyActive = true;
  private conversationViewsSupported = false;
  private viewSync: Promise<unknown> = Promise.resolve();
  private viewGeneration = 0;
  private loadedThreadId: string | null = null;
  private readonly reading = new Set<string>();

  private readonly offlineWriter?: OfflineWriter;
  private cacheStarted = false;
  private cacheFailure = () => {
    if (!this.state.cacheError) this.update({ cacheError: '部分内容未能缓存，连接电脑后可继续查看。' });
  };

  constructor(createConnection: (events: ConnectionEvents) => Pick<ChatConnection, 'request' | 'start' | 'stop'>
    & Partial<Pick<ChatConnection, 'confirmHostIdentity' | 'reportDiagnostic' | 'retryNow'
      | 'downloadsBulk' | 'setBulkSupport' | 'attempts'>>,
    private readonly offline?: OfflineHistoryStore, versions?: HistoryVersionSource,
    { sshProfiles, drafts }: { sshProfiles?: SshProfileStore; drafts?: DraftScopes } = {}) {
    this.draftScopes = drafts ?? new DraftScopes();
    withGuiToolWatch(this.readUsage, this.watchGuiTool);
    withGuiToolWatch(this.toolDetails, this.watchGuiTool);
    withGuiToolWatch(this.readTokenSummary, this.watchGuiTool);
    withGuiToolWatch(this.readRunningAgents, this.watchGuiTool);
    withGuiToolWatch(this.readConversationMetrics, this.watchGuiTool);
    withGuiToolWatch(this.readPetUsage, this.watchGuiTool);
    this.state.draftScope = this.draftScopes.project();
    if (sshProfiles) this.guiTools.terminal.ssh.profiles = sshProfiles;
    this.historyReader = new HistoryReader((body) => this.connection.request('request', {
      ...body, ...(this.deferToolDetails ? { deferToolDetails: true } : {}),
      ...(this.pagedTurnReviews ? { pagedTurnReviews: true } : {}),
      ...(this.deferProcessDetails ? { window: { deferProcesses: true, ...body.window } } : {}),
    }), versions);
    if (offline) this.offlineWriter = new OfflineWriter(offline, this.cacheFailure);
    this.connection = createConnection({
      relayIssue: (relayIssue) => this.update({ relayIssue }),
      mode: (mode) => this.changeMode(mode), error: (error) => {
        this.stream.flush();
        this.update({ error, connectionIssue: error });
      },
      stage: (connectionStage) => this.update({ connectionStage }),
      publicEndpoints: (publicEndpoints) => this.update({ publicEndpoints }),
      directEndpoints: (directEndpoints) => this.update({ directEndpoints }),
      delivery: (value) => {
        const turn = this.state.selected?.id === value.threadId ? this.state.selected.turns?.at(-1) : undefined;
        const receipt = value.phase === 'sending' ? { ...value, afterTurnId: turn?.id,
          afterUserCount: turn?.items.filter(item => item.type === 'userMessage').length ?? 0 } : value;
        this.update({ deliveries: { ...this.state.deliveries,
          [value.threadId]: mergeTaskDelivery(this.state.deliveries?.[value.threadId], receipt) } });
      },
      ready: () => { void this.synchronize(); },
      // Resuming the coordinator socket must not replace a pending GUI initialization deadline.
      retryAt: (retryAt) => { if (!this.transportConnected) this.update({ retryAt }); },
      event: (event) => this.receive(event as GuiEvent),
      upload: (upload) => { if (this.state.sending) this.update({ upload }); },
    });
    this.downloads.bulk = this.connection.downloadsBulk;
  }

  get connectionAttempts() { return this.connection.attempts; }
  snapshot = () => this.state;
  setWorkspaceBusy = (workspaceBusy: boolean) => this.update({ workspaceBusy });
  suggestNextPrompt: import('../../chat/nextPromptSuggestion').RequestPromptSuggestion = target =>
    this.request({ operation: 'suggestNextPrompt', ...target });
  readPetReply = (target: import('../../companionPet/reply').PetReplyTarget) =>
    this.connection.request<import('../../companionPet/reply').PetReplyOffer | null>('request',
      { operation: 'petReplyRead', ...target });
  sendPetReply = (target: import('../../companionPet/reply').PetReplyTarget, text: string) =>
    this.connection.request<boolean>('request', { operation: 'petReplySend', ...target, text });
  readUsage = (threadId?: string) => this.connection.request<unknown>('request',
    { operation: 'usageSummary', ...(threadId && { threadId }) });
  private petUsage?: Promise<PetUsageSource>;
  private loadPetUsage() {
    return this.petUsage ??= import('./petUsage').then(({ createRemotePetUsageClient }) =>
      createRemotePetUsageClient(operation => this.connection.request<unknown>('request', { operation }),
        this.readUsage, () => this.synchronization)).catch(error => {
      this.petUsage = undefined;
      throw error;
    });
  }
  readPetUsage = async () => (await this.loadPetUsage()).read();
  refreshPetUsage = async () => (await this.loadPetUsage()).refresh();
  readConversationMetrics: ReadConversationMetrics = (threadId) =>
    this.connection.request('request', { operation: CONVERSATION_METRICS_OPERATION, threadId });
  readRunningAgents: ReadRunningAgents = threadIds => this.request({ operation: 'runningAgents', threadIds });
  readonly sideChat: SideChatClient = {
    request: body => this.request(body), subscribe: listener => this.subscribeEvents(listener),
  };
  readonly contextSettings = createContextSettingsClient(<T>(body: unknown) =>
    this.connection.request<T>('request', body));
  readTokenSummary: ReadTokenSummary = (weeks) =>
    this.connection.request<TokenSummaryResponse>('request', {
      operation: TOKEN_SUMMARY_OPERATION, weeks, quotaHistoryFormat: QUOTA_HISTORY_FORMAT,
    }).then(decodeTokenSummary);
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => this.listeners.delete(listener); };
  subscribeEvents = (listener: (event: GuiEvent) => void) => {
    this.eventListeners.add(listener);
    return () => { this.eventListeners.delete(listener); };
  };
  readonly discovery: import('../../conversation/discoveryDocument').DiscoveryTransport = {
    request: body => this.connection.request('request', body),
    subscribe: this.subscribeEvents,
  };
  readonly cliGui: import('../../cli-gui/types').CliTransport = {
    supportsGeminiProjects: () => !!this.state.agentProjectsSupported && !!this.state.geminiProjectsSupported
      && !this.target,
    subscribeAccountChange: listener => this.subscribeEvents(event => {
      if (event.method === 'guiAccounts/selectionChanged' || event.method === 'claudeAccounts/changed') listener();
    }),
    request: request => this.connection.request('request', { operation: 'cliGui', request }),
    subscribe: listener => this.subscribeEvents(event => {
      if (event.method === 'cliGui/changed') listener(event.params as import('../../cli-gui/types').CliChange);
    }),
  };
  private readonly accountTransports = createAccountTransports(
    body => this.connection.request('request', body), this.watchGuiTool);
  readonly claudeAccounts = this.accountTransports.claudeAccounts;
  readonly antigravityAccounts = this.accountTransports.antigravityAccounts;
  private emit() {
    const current = this.state.selected;
    if (current && !this.resident.has(current)) {
      const bounded = residentHistory(current);
      if (bounded.cut) {
        if (this.expandedHistory && !this.state.olderView) {
          const reading = residentHistory(current, true).thread;
          this.state = { ...this.state, olderView: { thread: reading,
            page: residentPage(reading, this.state.historyHasMore) } };
        }
        this.historyPages.set(current.id, residentPage(bounded.thread, true));
      }
      if (bounded.thread !== current) this.state = { ...this.state, selected: bounded.thread,
        historyHasMore: bounded.cut || this.state.historyHasMore };
      this.resident.add(bounded.thread);
    }
    const { selected, ready, historyOffline, selectedArchived } = this.state;
    if (ready && selected && !historyOffline && this.loadedThreadId === selected.id) {
      this.offlineWriter?.remember({ thread: selected, archived: selectedArchived,
        page: this.historyPages.get(selected.id) ?? { hasMore: false } });
    }
    for (const listener of this.listeners) listener();
  }
  private update(patch: Partial<ChatState>, readErrorSource?: ReadErrorSource) {
    if (!this.historyActive && patch.selected?.turns) patch = { ...patch, selected: { ...patch.selected, turns: undefined } };
    if ('error' in patch) this.readErrorSource = readErrorSource;
    const previous = this.state;
    if (patch.selected !== undefined && patch.selected?.id !== previous.selected?.id && !patch.settings) {
      patch = { ...patch, settings: this.composer.withThreadSpeed(patch.selected?.id ?? null, previous.settings) };
    }
    if (patch.selected !== undefined && (previous.selected?.id !== patch.selected?.id || !patch.selected?.turns)) {
      this.expandedHistory = false;
      patch = { ...patch, olderView: patch.selected?.turns ? patch.olderView : undefined };
    }
    // Project pickers and worktree creation also switch the unsent conversation's owner.
    if (!previous.selected && patch.selected === undefined && patch.draftScope === undefined
      && patch.draftProject !== undefined && patch.draftProject?.cwd !== previous.draftProject?.cwd) {
      this.selectionGeneration += 1;
      patch = { ...patch, draftScope: this.draftScopes.project(patch.draftProject?.cwd) };
    }
    this.state = syncChatProcessing({ ...this.state, ...patch }, this.state);
    this.toolUpdates.setConnected(this.state.ready);
    if (previous.selected?.id !== this.state.selected?.id) {
      void this.syncConversationView().catch(error => this.failure(error));
    }
    if (previous.search === this.state.search && previous.archived === this.state.archived) {
      this.threadList.observe(previous.threads, this.state.threads, this.state.archived);
    }
    this.emit();
  }
  private request<T>(body: Request) {
    return this.connection.request<T>('request', { ...body,
      ...(body.operation === 'start' && this.target
        ? { phone: { deviceId: this.target.deviceId, name: this.target.name } } : {}),
      ...((body.operation === 'read' || body.operation === 'resume') && this.pagedTurnReviews
        ? { pagedTurnReviews: true } : {}),
      ...(body.operation === 'read' && this.deferToolDetails ? { deferToolDetails: true } : {}) });
  }
  toolDetails = async (target: NonNullable<import('./types').Item['detailsRef']>) => {
    const thread = this.state.olderView?.display ?? this.state.olderView?.thread ?? this.state.selected;
    const turn = thread?.turns?.find(turn => turn.id === target.turnId);
    const preview = turn?.items.find(item => item.id === target.itemId);
    try {
      return await this.connection.request<{ item: import('./types').Item }>('request',
        { operation: preview?.deferredBody ? 'historyItem' : 'toolDetails', ...target });
    } catch (error) {
      if ((error instanceof Error ? error.message : error) !== UNSUPPORTED_OPERATION) throw error;
      const result = await this.connection.request<{ thread: Thread }>('request', { operation: 'read',
        threadId: target.threadId, includeToolDetails: true,
        window: { start: { turnId: target.turnId, itemId: target.itemId } } });
      const item = result.thread?.id === target.threadId && result.thread.turns?.find(turn => turn.id === target.turnId)
        ?.items.find(entry => entry.id === target.itemId);
      if (!item || item.detailsRef) throw error;
      return { item };
    }
  };
  processDetails = (target: NonNullable<import('./types').Item['processRef']>) =>
    this.request<{ items: import('./types').Item[] }>({ operation: 'processDetails', ...target });
  private syncConversationView() {
    if (!this.conversationViewsSupported || !this.transportConnected) return Promise.resolve();
    const threadId = this.historyActive ? this.state.selected?.id ?? null : null;
    const generation = this.viewGeneration;
    // Serialize changes so a slow request for A cannot replace the newer view of B.
    this.viewSync = this.viewSync.catch(() => undefined).then(() => {
      if (generation !== this.viewGeneration) return;
      return this.connection.request('request', { operation: 'viewThread', threadId,
        ...(this.deferToolDetails ? { deferToolDetails: true } : {}) });
    });
    return this.viewSync;
  }
  private failure(error: unknown, source?: ReadErrorSource) {
    this.stream.flush();
    this.update({ error: error instanceof Error ? error.message : '操作未完成，请稍后重试。' }, source);
  }

  private recoveredRead(source: ReadErrorSource): Partial<ChatState> {
    return this.readErrorSource === source ? { error: '' } : {};
  }

  private changeMode(mode: ConnectionMode) {
    this.stream.flush();
    // A path outage keeps the logical session, pending requests and loaded history intact.
    if (mode !== 'offline' && this.transportConnected) {
      this.update({ mode });
      // A failed initialization cannot schedule a retry while all paths are down.
      // Resuming transport v2 preserves the session and does not emit ready again.
      if (!this.state.ready && this.synchronizing !== this.synchronization) this.scheduleSynchronization();
      return;
    }
    this.transportConnected = mode === 'direct' || mode === 'relay';
    if (this.target) this.directory.enabled = false;
    this.viewGeneration++;
    this.viewSync = Promise.resolve();
    this.conversationViewsSupported = false;
    this.historyReader.reset();
    this.queueConnection.reset();
    if (mode === 'offline') {
      this.directory.disconnect();
      this.update({ groupLoading: {} });
      this.threadList.invalidate();
      this.skillGeneration += 1;
      this.composer.reset();
      this.update({ sidebar: { ...this.state.sidebar, revision: -1 } });
      this.update({ queue: { ...this.state.queue, revision: -1 } });
    }
    this.synchronization += 1;
    this.listRequests.reset();
    this.readGeneration += 1;
    this.refreshThreadId = null;
    this.olderQueued = false;
    this.olderStartedAt = undefined;
    clearTimeout(this.syncTimer);
    clearTimeout(this.historyTimer);
    this.historyTimer = undefined;
    this.update({ mode, ready: false, connecting: mode !== 'offline', retryAt: null,
      ...computerUseSetupState(),
      historyOffline: this.offline && this.state.selected ? true : this.state.historyOffline,
      loading: false, listRefreshing: false, historyLoading: false, historyLoadingMore: false, compacting: undefined });
    if (this.offline) void this.flushCache().then(() => this.listOffline());
  }

  private receive(event: GuiEvent) {
    if (this.stopped || !event?.params || typeof event.method !== 'string') return;
    if (event.method === TOOL_EVENT) { this.toolUpdates.receive(event.params); return; }
    // A legacy host can broadcast its ordinary sidebar before answering the handshake.
    if (this.target && !this.directory.enabled) return;
    if (event.method === SIDE_CHAT_EVENT) {
      if (this.historyActive && event.params.threadId === this.state.selected?.id) {
        for (const listener of this.eventListeners) listener(event);
      }
      return;
    }
    if (this.pagedTurnReviews) event = pagedReviewEvent(event);
    this.historyReader.retries.receive(event);
    if (!this.historyActive && isTextDelta(event)) return;
    if (!isTextDelta(event)) this.stream.flush();
    for (const listener of this.eventListeners) listener(event);
    if (!this.historyActive && event.id == null && (event.method.startsWith('item/')
      || event.method === 'turn/diff/updated' || event.method === 'turn/plan/updated')) return;
    if (!this.historyActive) {
      const summary = visibleConversationEvent(event, null);
      if (!summary) return;
      event = summary;
    }
    if (event.method === DIRECTORY_EVENT) {
      this.directory.receive(event.params as unknown as DirectoryEvent<ChatDirectoryEntry>); return;
    }
    if (isTextDelta(event)) { this.stream.push(event); return; }
    if (event.method === 'thread/deleted' && event.params.threadId) {
      this.completeThreadMutation({ operation: 'delete', threadId: event.params.threadId });
    }
    if (event?.method === HISTORY_CHANGED) {
      if (event.params.threadId === this.state.selected?.id) this.scheduleHistory();
      if (this.directory.enabled) return;
      if (event.params.thread) {
        this.threadList.receive({ ...event, method: event.params.reason ?? 'thread/started' });
        const cached = this.threadList.peek(this.state);
        if (cached) this.update({ threads: cached.data });
        return;
      }
      if (event.params.reason?.startsWith('thread/')
        || !this.state.threads.some((thread) => thread.id === event.params.threadId)) {
        this.threadList.invalidate();
        this.listRequests.changed();
      }
      return;
    }
    if (event?.method === COMPOSER_EVENT) { this.composer.receive(event.params as unknown as ComposerSnapshot); return; }
    if (event?.method === SIDEBAR_EVENT) {
      if (!this.directory.enabled) this.applySidebar(event.params as unknown as SidebarSnapshot);
      return;
    }
    if (event?.method === QUEUE_EVENT) { this.applyQueue(event.params as unknown as QueueSnapshot); return; }
    const missingSummary = !this.directory.enabled && this.threadList.receive(event);
    const cached = this.threadList.peek(this.state);
    const directoryThreads = this.state.threads;
    if (this.historyActive) this.state = applyChatEvent(this.state, event);
    else {
      // Legacy hosts can deliver full turn payloads after a device has gone into the background.
      const selected = this.state.selected;
      this.state = { ...applyChatEvent({ ...this.state, selected: null }, event), selected };
    }
    if (this.directory.enabled) this.state = { ...this.state, threads: directoryThreads };
    else if (cached) this.state = { ...this.state, threads: cached.data };
    this.emit();
    this.markViewed();
    if (event?.method === 'turn/completed' && event.params.threadId === this.state.selected?.id) {
      this.scheduleHistory();
    }
    if (missingSummary) this.listRequests.changed();
    if (['thread/name/updated', 'thread/archived', 'thread/unarchived', 'thread/deleted'].includes(event.method)) {
      if (event.params.threadId === this.state.selected?.id) this.scheduleHistory();
    }
    if (event?.method === 'connection/closed' || event?.method === 'codex/disconnected') {
      this.threadList.invalidate();
      this.skillGeneration += 1;
      this.synchronization += 1;
      this.listRequests.reset();
      this.update({ ready: false, connecting: false, loading: false, listRefreshing: false,
        error: CONNECTION_ERRORS.guiDisconnected,
        connectionIssue: CONNECTION_ERRORS.guiDisconnected });
      this.scheduleSynchronization();
    }
  }

  private scheduleSynchronization() {
    clearTimeout(this.syncTimer);
    if (!this.active || !['direct', 'relay'].includes(this.state.mode)) return;
    this.update({ retryAt: Date.now() + SYNCHRONIZATION_RETRY_MS });
    this.syncTimer = setTimeout(() => { void this.synchronize(); }, SYNCHRONIZATION_RETRY_MS);
  }

  private scheduleHistory() {
    if (!this.historyActive) return;
    this.historyDirty = true;
    if (this.historyTimer || this.refreshThreadId || !this.active) return;
    this.historyTimer = setTimeout(() => {
      this.historyTimer = undefined;
      void this.refreshSelected();
    }, 100);
  }

  start() {
    this.stopped = false;
    this.active = true;
    if (!this.documentChat && !this.cacheStarted) {
      void this.directory.cached(this.state.archived).catch(this.cacheFailure);
    }
    if (this.offline && !this.cacheStarted) { this.cacheStarted = true; void this.listOffline(); }
    this.connection.start();
  }

  flushCache = async () => { await Promise.all([this.offlineWriter?.flush(), this.directory.flush()]); };

  private async listOffline() {
    if (!this.offline) return;
    const memory = this.threadList.peek(this.state);
    if (memory) { this.update({ threads: memory.data, cursor: memory.nextCursor }); return; }
    const generation = this.listRequests.generation;
    try {
      const cached = await this.offline.list();
      if (!this.active || generation !== this.listRequests.generation || this.state.ready) return;
      const { archived, search } = this.state;
      const threads = cached.filter((value) => value.archived === archived
        && `${value.thread.name ?? ''} ${value.thread.preview}`.toLowerCase().includes(search.toLowerCase()))
        .map((value) => value.thread);
      this.update({ ...(!this.state.sidebar.projects ? { threads, cursor: null } : {}),
        cachedThreadIds: cached.map((value) => value.thread.id) });
    } catch { this.cacheFailure(); }
  }

  confirmHostIdentity = async (fingerprint: string) => {
    if (!this.connection.confirmHostIdentity) throw new Error('当前连接无法更新电脑身份。');
    await this.connection.confirmHostIdentity(fingerprint);
    this.connectNow();
  };

  connectNow = () => {
    this.stopped = false;
    this.active = true;
    this.connection.retryNow?.();
    if (this.state.ready || this.state.connecting) return;
    if (this.transportConnected) { void this.synchronize(); return; }
    this.connection.stop();
    this.update({ connecting: true, retryAt: null, error: '' });
    this.connection.start();
  };

  stop() {
    this.directory.disconnect();
    this.viewGeneration++;
    this.viewSync = Promise.resolve();
    this.stream.flush();
    this.stopped = true;
    this.threadList.invalidate();
    this.previewDownloads?.dispose();
    void this.flushCache();
    this.active = false;
    this.composer.reset();
    this.skillGeneration += 1;
    this.historyReader.reset();
    this.queueConnection.reset();
    this.olderQueued = false;
    this.olderStartedAt = undefined;
    clearTimeout(this.syncTimer);
    clearTimeout(this.historyTimer);
    this.historyTimer = undefined;
    this.synchronization += 1;
    this.listRequests.reset();
    this.readGeneration += 1;
    this.refreshThreadId = null;
    this.update({ ready: false, connecting: false, retryAt: null, loading: false, listRefreshing: false,
      ...computerUseSetupState(),
      historyLoading: false, historyLoadingMore: false, compacting: undefined });
    this.connection.stop();
  }

  private async synchronize() {
    if (!this.active || this.synchronizing === this.synchronization) return;
    clearTimeout(this.syncTimer);
    const generation = ++this.synchronization;
    this.synchronizing = generation;
    this.composer.reset();
    this.update({ connecting: true, retryAt: null, connectionStage: 'chat' });
    try {
      const response = await this.connection.request<unknown>('connect', chatHandshake);
      if (!this.active || generation !== this.synchronization) return;
      const approvals = chatApprovals(response);
      this.toolUpdates.supported = !!response && typeof response === 'object'
        && 'guiToolWatchV1' in response && response.guiToolWatchV1 === true;
      this.directory.enabled = !!response && typeof response === 'object'
        && 'directorySyncV1' in response && response.directorySyncV1 === true;
      if (this.target && (!this.directory.enabled || !response || typeof response !== 'object'
        || !('phoneChatsV1' in response) || response.phoneChatsV1 !== true)) {
        this.directory.enabled = false;
        const error = uiText('client.phoneChat.upgrade');
        this.update({ ready: false, connecting: false, retryAt: null, error, connectionIssue: error });
        return;
      }
      this.directory.projects = this.directory.enabled && !!response && typeof response === 'object'
        && 'projectDirectoryV1' in response && response.projectDirectoryV1 === true;
      this.directoryNegotiated = true;
      if (!this.directory.projects && this.state.projectDirectory) {
        this.directoryViews.clear();
        this.threadList.invalidate();
        this.update({ projectDirectory: false, directorySync: this.directory.enabled, sidebar: emptySidebar(),
          groupCursors: {}, groupLoading: {}, cursor: null });
      }
      this.update({
        taskRecoverySupported: !!response && typeof response === 'object'
          && 'taskRecoveryV1' in response && response.taskRecoveryV1 === true,
        planModeSupported: !!response && typeof response === 'object'
          && 'planModeV1' in response && response.planModeV1 === true,
        sideChatSupported: !!response && typeof response === 'object'
          && 'sideChatV1' in response && response.sideChatV1 === true,
        sideChatInputs: !!response && typeof response === 'object'
          && 'sideChatInputsV1' in response && response.sideChatInputsV1 === true,
        sideChatAccess: !!response && typeof response === 'object'
          && 'sideChatAccessV1' in response && response.sideChatAccessV1 === true,
        runningAgentsSupported: !!response && typeof response === 'object'
          && 'runningAgentsV1' in response && response.runningAgentsV1 === true,
        agentProjectsSupported: !!response && typeof response === 'object'
          && 'agentProjectsV1' in response && response.agentProjectsV1 === true,
        codexProjectsSupported: !!response && typeof response === 'object'
          && 'codexProjectsV1' in response && response.codexProjectsV1 === true,
        geminiProjectsSupported: !!response && typeof response === 'object'
          && 'geminiProjectsV1' in response && response.geminiProjectsV1 === true,
        portManagerSupported: !!response && typeof response === 'object'
          && 'portManagerV1' in response && response.portManagerV1 === true,
        androidDisplaySupported: !!response && typeof response === 'object'
          && 'androidDisplayV1' in response && response.androidDisplayV1 === true,
      });
      this.conversationViewsSupported = !!response && typeof response === 'object'
        && 'conversationViewsV1' in response && response.conversationViewsV1 === true;
      await this.syncConversationView();
      this.previewDownloadSupported = !!response && typeof response === 'object'
        && 'filePreviewsV1' in response && response.filePreviewsV1 === true;
      this.htmlStreamsSupported = !!response && typeof response === 'object'
        && 'htmlFileStreamsV1' in response && response.htmlFileStreamsV1 === true;
      this.connection.setBulkSupport?.(response);
      if (response && typeof response === 'object' && 'desktopOnly' in response && response.desktopOnly === true) {
        this.update({ desktopOnly: true, approvals: [], selected: null, threads: [], queue: emptyQueue(),
          ready: true, connecting: false, retryAt: null, error: '', connectionStage: 'ready', connectionIssue: '' });
        return;
      }
      this.update({ desktopOnly: false });
      this.update({ approvals, error: '' });
      // A disk read begun during connection must not delay or replace the authoritative refresh.
      if (this.offline && this.state.historyLoading) {
        this.readGeneration += 1;
        this.refreshThreadId = null;
      }
      void this.composer.load().catch(() => undefined);
      await Promise.all([this.list({ background: true }),
        this.refreshSelected(), this.loadQueue(generation)]);
      if (this.active && generation === this.synchronization) {
        this.update({ ready: true, connecting: false, retryAt: null, connectionStage: 'ready', connectionIssue: '' });
        this.composer.retry();
      }
    } catch (error) {
      if (!this.active || generation !== this.synchronization) return;
      this.update({ connecting: false, error: guiConnectionError(error), connectionIssue: guiConnectionError(error) });
      this.scheduleSynchronization();
    } finally { if (this.synchronizing === generation) this.synchronizing = undefined; }
  }

  private applySidebar(sidebar?: SidebarSnapshot) {
    if (!sidebar || !Number.isSafeInteger(sidebar.revision) || sidebar.revision < this.state.sidebar.revision
      || !sidebar.threads || !sidebar.readState) return;
    const selected = this.state.selected;
    const entry = selected && sidebar.threads[selected.id];
    this.update({
      sidebar: this.state.projectDirectory ? { ...sidebar, projects: this.state.sidebar.projects } : sidebar,
      ...(selected && entry && entry.cwd !== selected.cwd
      ? { selected: { ...selected, cwd: entry.cwd } } : {}) });
    this.markViewed();
  }

  private applyDirectory(query: DirectoryQuery, projection: {
    threads: Thread[]; sidebar: SidebarSnapshot; cursor: string | null; listFallback?: boolean;
  }) {
    if (query.phoneId !== this.target?.deviceId
      || query.archived !== this.state.archived || query.search !== this.state.search) return;
    if (query.projects && this.directoryNegotiated && !this.directory.projects) return;
    if (this.directory.projects && !query.search && !query.projects && !query.groupId) return;
    if (this.directoryViews.get(query.groupId ?? '') === projection) return;
    this.directoryViews.set(query.groupId ?? '', projection);
    const indexed = Boolean(query.projects) && !projection.listFallback;
    if (!query.groupId) this.threadList.replace(query,
      { data: projection.threads, nextCursor: indexed ? null : projection.cursor });
    const main = this.threadList.peek(query);
    const views = [...this.directoryViews.values()].sort((a, b) => a.sidebar.revision - b.sidebar.revision);
    const threads = [...new Map(views.flatMap(view => view.threads).map(thread => [thread.id, thread])).values()];
    const latest = views.at(-1)!.sidebar;
    const sidebar = { ...latest, threads: Object.assign({}, ...views.map(view => view.sidebar.threads)),
      readState: Object.assign({}, ...views.map(view => view.sidebar.readState)),
      grouping: latest.grouping ? { ...latest.grouping,
        threads: Object.assign({}, ...views.map(view => view.sidebar.grouping?.threads)) } : undefined };
    this.update({ threads, sidebar, cursor: main?.nextCursor ?? null, projectDirectory: indexed,
      directorySync: true, ...(query.groupId ? { groupCursors: { ...this.state.groupCursors,
        [query.groupId]: projection.cursor } } : {}) });
    this.markViewed();
  }

  loadProjects = async (page: ProjectPage) => {
    const { archived, search, ready } = this.state;
    if (!this.directory.projects || !ready || search) return;
    try { await this.directory.read({ archived, search, projects: true }, true, false, page); }
    catch (error) {
      if (this.active && archived === this.state.archived) this.failure(error, 'list');
      return false;
    }
  };

  loadGroup = async (groupId: string, more = false) => {
    if (!this.directory.enabled) return;
    const generation = this.synchronization;
    this.update({ groupLoading: { ...this.state.groupLoading, [groupId]: true } });
    try { await this.directory.read({ archived: this.state.archived, search: this.state.search, groupId }, more); }
    catch (error) { this.failure(error, 'list'); }
    finally {
      if (generation === this.synchronization) this.update({ groupLoading: { ...this.state.groupLoading, [groupId]: false } });
    }
  };

  private applyQueue(queue: QueueSnapshot) {
    if (!queue || !Number.isSafeInteger(queue.revision) || queue.revision < this.state.queue.revision
      || !queue.threads) return;
    this.localOutbox.observe(queue);
    this.update({ queue });
  }

  private async loadQueue(generation: number) {
    const queue = await this.queueConnection.read();
    if (generation === this.synchronization) this.applyQueue(queue);
  }

  async queueAction(operation: QueueAction, id?: string) {
    if (this.target && !this.target.online && (operation === 'queueSendNow' || operation === 'queueFlush')) {
      this.update({ error: uiText('client.phoneChat.offline') });
      return;
    }
    if (id && this.localOutbox.has(id)) {
      if (operation === 'queueRemove') this.localOutbox.remove(id);
      return;
    }
    const threadId = this.state.selected?.id;
    if (!threadId || !this.state.ready || this.state.queueBusy) return;
    const generation = this.synchronization;
    this.update({ queueBusy: true, error: '' });
    try {
      const queue = await this.connection.request<QueueSnapshot>('request', { operation, threadId, id });
      if (generation === this.synchronization) this.applyQueue(queue);
      void this.refreshSelected();
    } catch (error) { this.failure(error); }
    finally { this.update({ queueBusy: false }); }
  }

  async takeQueuedMessage(id: string) {
    if (this.localOutbox.has(id)) return this.localOutbox.remove(id);
    const threadId = this.state.selected?.id;
    if (!threadId || !this.state.ready || this.state.queueBusy || this.state.sending) return;
    const generation = this.synchronization;
    this.update({ queueBusy: true, error: '' });
    try {
      const result = await this.connection.request<import('../queue').QueueEditResult>('request', {
        operation: 'queueEdit', threadId, id,
      });
      const { draft, ...queue } = result;
      if (generation === this.synchronization) this.applyQueue(queue);
      return draft;
    } catch (error) { this.failure(error); }
    finally { this.update({ queueBusy: false }); }
  }

  setViewing(viewing: boolean) { this.viewing = viewing; this.markViewed(); }

  /** Keep the notification connection and unsent draft while releasing a hidden chat's history. */
  setHistoryActive(active: boolean) {
    if (this.historyActive === active) return;
    this.stream.flush();
    this.historyActive = active;
    void this.syncConversationView().catch(error => this.failure(error));
    if (active) {
      if (this.offline && !this.transportConnected) void this.readOffline(false);
      return;
    }
    this.readGeneration++;
    this.refreshThreadId = null;
    this.loadedThreadId = null;
    this.olderQueued = false;
    this.olderStartedAt = undefined;
    this.historyDirty = false;
    clearTimeout(this.historyTimer);
    this.historyTimer = undefined;
    this.histories.clear();
    this.uncachedReading = this.scrollPositions.get(this.state.selected?.id);
    this.historyPages.clear();
    this.images.clear();
    this.previewDownloads?.dispose();
    this.offlineWriter?.releaseSnapshot();
    void this.flushCache();
    const selected = this.state.selected;
    this.update({ selected: selected && { ...selected, turns: undefined }, historyLoad: undefined,
      historyLoading: false, historyLoadingMore: false, historyHasMore: false });
  }

  private markViewed() {
    const thread = this.state.selected;
    if (!this.active || !this.viewing || !this.transportConnected || this.state.historyOffline || this.state.olderView
      || !thread || this.loadedThreadId !== thread.id) return;
    const receipt = this.state.sidebar.readState[thread.id];
    if (!receipt?.unread) return;
    const seen = thread.turns?.some((turn) => turn.id === receipt.turnId && turn.status !== 'inProgress')
      || (receipt.turnId.startsWith('refresh:') && thread.updatedAt >= Number(receipt.turnId.slice(8)));
    const key = JSON.stringify([thread.id, receipt.turnId]);
    if (!seen || this.reading.has(key)) return;
    this.reading.add(key);
    const generation = this.synchronization;
    void this.connection.request<SidebarSnapshot>('request', {
      operation: 'threadRead', threadId: thread.id, turnId: receipt.turnId,
    }).then((sidebar) => {
      if (generation === this.synchronization) this.applySidebar(sidebar);
    }).catch(() => { /* Reconnection or the next history refresh retries this read receipt. */ })
      .finally(() => { this.reading.delete(key); });
  }

  async setSettings(settings: Partial<ComposerSettings>) { this.composer.set(settings); }
  selectAgentRoute = this.composer.selectAgentRoute;
  setAgentSpeed = this.composer.setAgentSpeed;
  refreshModels = () => this.composer.refreshModels().catch(() => {
    // The settings panel displays discovery failures and keeps sending blocked until recovery.
  });

  /** Search without replacing the sidebar list or its pagination. */
  searchThreads = Object.assign(async (options: { search: string; archived: boolean; cursor?: string }) => {
    if (this.target && !this.directory.enabled) return { data: [], nextCursor: null };
    if (!this.directory.enabled) return this.threadList.read(options);
    const result = await this.directory.read(options, !!options.cursor);
    return { data: result.threads, nextCursor: result.cursor };
  }, { subscribe: (notify: () => void) => this.subscribeEvents(({ method }) => {
    if (method === DIRECTORY_EVENT || method === HISTORY_CHANGED || method === 'thread/started'
      || method === 'thread/name/updated' || method === 'thread/deleted' || method === 'thread/archived'
      || method === 'thread/unarchived') notify();
  }) });

  list(options: { search?: string; archived?: boolean; more?: boolean; background?: boolean; force?: boolean } = {}) {
    if (this.documentChat && options.background) return Promise.resolve();
    const search = options.search ?? this.state.search;
    const archived = options.archived ?? this.state.archived;
    const cursor = options.more ? this.state.cursor ?? undefined : undefined;
    const manual = !options.background && !options.more && options.search === undefined && options.archived === undefined;
    const changedScope = search !== this.state.search || archived !== this.state.archived;
    if (changedScope) {
      this.directoryViews.clear();
      this.update({ groupCursors: {}, groupLoading: {}, projectDirectory: false,
        sidebar: { ...this.state.sidebar, projects: undefined } });
      const cached = this.threadList.peek({ search, archived });
      this.update({ search, archived, threads: cached?.data ?? [], cursor: cached?.nextCursor ?? null });
    }
    const key = JSON.stringify([search, archived, cursor, Boolean(options.more)]);
    const scope = JSON.stringify([search, archived]);
    const promise = this.listRequests.run({ key, scope, more: options.more, fresh: manual },
      async (generation, revision) => {
        const cached = !options.more && !manual && !options.force ? this.threadList.get({ search, archived }) : undefined;
        this.update({ search, archived, loading: !cached });
        await this.loadList({ search, archived, cursor, more: options.more, force: manual || options.force },
          generation, revision);
      });
    if (manual && this.manualList !== promise) {
      this.manualList = promise;
      this.update({ listRefreshing: true });
      void promise.finally(() => {
        if (this.manualList !== promise) return;
        this.manualList = undefined;
        this.update({ listRefreshing: false });
      });
    }
    return promise;
  }

  private async loadList(options: { search: string; archived: boolean; cursor?: string; more?: boolean; force?: boolean },
    generation: number, revision: number) {
    const { search, archived, cursor, more } = options;
    const before = this.state.threads;
    if (this.offline && !this.state.ready && this.synchronizing !== this.synchronization) {
      await this.listOffline();
      if (generation === this.listRequests.generation) this.update({ loading: false });
      return;
    }
    try {
      if (this.directory.enabled) {
        await this.directory.read({ search, archived,
          ...(this.directory.projects && !search ? { projects: true } : {}) }, more, options.force);
        return;
      }
      if (this.target) return;
      const result = await this.threadList.read({ search, archived, cursor }, options.force);
      if (!this.listRequests.accepts(generation, revision)) return;
      const { threads, summaries } = mergeThreadList({ before, current: this.state.threads,
        incoming: result.data, more });
      void this.offline?.updateSummaries?.(summaries, archived).catch(this.cacheFailure);
      this.update({ threads, cursor: result.nextCursor, ...this.recoveredRead('list') });
    } catch (error) {
      if (this.listRequests.accepts(generation, revision)) this.failure(error, 'list');
      if (this.directory.enabled && this.synchronizing === this.synchronization) throw error;
    }
    finally {
      if (generation === this.listRequests.generation) this.update({ loading: false });
    }
  }

  async select(thread: Thread) {
    this.stream.flush();
    this.selectionGeneration += 1;
    const generation = this.selectionGeneration;
    this.rememberHistory();
    void this.flushCache();
    this.readGeneration += 1;
    this.refreshThreadId = null;
    this.olderQueued = false;
    this.loadedThreadId = null;
    this.olderStartedAt = undefined;
    const cached = this.histories.get(thread.id);
    const reading = this.scrollPositions.get(thread.id);
    this.uncachedReading = cached ? undefined : reading;
    if (cached) this.historyPages.set(thread.id, cached.page);
    else this.historyPages.delete(thread.id);
    this.update({ selected: cached?.thread ?? thread, olderView: reading && cached?.olderView,
      draftProject: null, draftScope: this.draftScopes.thread(thread.id),
      selectedArchived: this.state.archived, error: '', historyOffline: Boolean(this.offline),
      historyHasMore: this.historyPages.get(thread.id)?.hasMore ?? false, historyLoad: undefined });
    this.expandedHistory = Boolean(reading && cached?.expanded);
    if (this.offline && !this.state.ready) await this.readOffline(false);
    if (this.selectionGeneration !== generation || (this.offline && !this.transportConnected)) return;
    await Promise.all([this.refreshSelected(), this.composer.select()]);
  }

  /** A bounded response can evict the part of the page the reader has since returned to. */
  onHistoryScroll = (movement: number) => {
    if (this.refreshThreadId && movement) this.historyDirection = movement > 0 ? 'newer' : 'older';
  };

  async loadOlder() {
    // A manual pull retries even after the PC previously reported the beginning of history.
    if (!this.state.selected || this.state.historyLoadingMore || (!this.offline && !this.state.ready)) return;
    this.historyDirection = 'older';
    if (this.offline && !this.state.ready) { await this.readOffline(true); return; }
    if (!this.state.ready) return;
    if (this.refreshThreadId === this.state.selected?.id) {
      this.olderQueued = true;
      this.olderStartedAt ??= Date.now();
      this.update({ historyLoadingMore: true, historyLoad: undefined });
      return;
    }
    await this.refreshSelected(true);
  }

  loadNewer = async (firstVisibleId?: string, atBottom = true) => {
    this.stream.flush();
    const { selected, olderView, ready } = this.state;
    if (!this.historyActive || !selected || !olderView || this.refreshThreadId || (!ready && !this.offline)) return;
    // Rejoin only at the physical bottom. This clears the reading anchor before the next streamed reply.
    if (olderView.display && historyEndId(olderView.display.turns) === historyEndId(selected.turns)) {
      if (atBottom) this.showLatest();
      return;
    }
    const generation = ++this.readGeneration;
    this.historyDirection = 'newer';
    const current = () => generation === this.readGeneration && this.state.olderView === olderView
      && this.historyDirection === 'newer';
    this.refreshThreadId = selected.id;
    this.update({ historyLoading: true, historyLoad: undefined });
    try {
      if (ready) await this.viewSync;
      else await this.flushCache();
      if (!current()) return;
      const page = this.historyPages.get(selected.id) ?? residentPage(selected, this.state.historyHasMore);
      const visibleId = firstVisibleId ?? this.scrollPositions.get(selected.id)?.messageId;
      const previous = newerPage(olderView);
      const result = await readNewerHistory(previous, { thread: selected, page }, window => ready
        ? this.historyReader.read(previous, window, current) : this.offline!.read(selected.id, window), visibleId);
      this.stream.flush();
      if (!current() || !result || !this.state.selected) return;
      const recovered = this.recoveredRead('history');
      const view = readingWindow(olderView, result, 'newer');
      if (view.display || result.page.hasNewer) {
        this.update({ olderView: view, ...recovered });
        return;
      }
      const live = this.state.selected;
      const thread = result.thread === selected ? live : mergeHistory(result.thread, live, selected, !ready);
      this.expandedHistory = true;
      this.historyPages.set(selected.id, residentPage(thread, result.page.hasMore));
      this.update({ olderView: undefined, selected: thread, historyHasMore: result.page.hasMore, ...recovered });
      this.rememberHistory();
      this.markViewed();
    } catch (error) {
      if (current()) {
        if (ready) this.failure(error, 'history');
        else this.cacheFailure();
      }
    } finally {
      if (generation === this.readGeneration) this.finishHistoryRead();
    }
  };

  private finishHistoryRead() {
    this.refreshThreadId = null;
    const olderQueued = this.olderQueued && this.historyDirection === 'older';
    this.olderQueued = false;
    if (!olderQueued) this.olderStartedAt = undefined;
    this.update({ historyLoading: false, historyLoadingMore: false });
    if (olderQueued) void this.loadOlder();
    else if (this.historyDirty) this.scheduleHistory();
  }

  showLatest = () => {
    this.scrollPositions.forget(this.state.selected?.id);
    this.expandedHistory = false;
    if (!this.state.olderView && !this.state.historyLoadingMore) return;
    if (!this.state.olderView && this.olderQueued) {
      this.olderQueued = false;
      this.olderStartedAt = undefined;
      this.update({ historyLoadingMore: false });
      return;
    }
    this.readGeneration++;
    this.refreshThreadId = null;
    this.olderQueued = false;
    this.olderStartedAt = undefined;
    this.update({ olderView: undefined, historyLoad: undefined, historyLoading: false, historyLoadingMore: false });
    this.markViewed();
  };

  private applyOlderView(result: { thread: Thread; page: HistoryPage }, before: Thread, startedAt: number) {
    const historyLoad = historyLoadResult(before, result.thread, startedAt);
    const bounded = residentHistory(result.thread, true);
    if (bounded.cut || this.state.olderView || result.page.hasNewer) {
      const previous = this.state.olderView ?? { thread: before, page: residentPage(before, true) };
      const olderView = readingWindow({ thread: bounded.thread, page: result.page }, previous, 'older');
      this.update({ olderView, historyLoad });
      return true;
    }
    this.expandedHistory = true;
    return false;
  }

  async refreshSelected(older = false) {
    if (!this.historyActive) return;
    this.stream.flush();
    if (this.messageEditor.busy) { this.historyDirty = true; return; }
    if (this.offline && !this.transportConnected) return;
    const selected = this.state.selected;
    if (!selected || this.refreshThreadId === selected.id) return;
    this.refreshThreadId = selected.id;
    this.historyDirty = false;
    const generation = ++this.readGeneration;
    const current = () => generation === this.readGeneration && (!older || this.historyDirection === 'older');
    const startedAt = this.olderStartedAt ?? Date.now();
    if (older) this.olderStartedAt = undefined;
    this.update({ historyLoading: true, historyLoadingMore: older, ...(older && { historyLoad: undefined }) });
    try {
      await this.viewSync;
      const browsing = older ? this.state.olderView : undefined;
      const start = browsing?.page.start ?? (older || this.expandedHistory
        ? this.historyPages.get(selected.id)?.start : undefined);
      const result = await this.historyReader.read(browsing?.thread ?? selected,
        { start, older, bounded: true }, current);
      // The response may already contain buffered deltas; reconcile them before installing the snapshot.
      this.stream.flush();
      if (current() && this.state.selected?.id === selected.id) {
        this.loadedThreadId = selected.id;
        if (!older) this.checkUncachedReading(result.thread);
        if (older && this.applyOlderView(result, browsing?.thread ?? selected, startedAt)) return;
        if (result.page.trimmedOlder && this.expandedHistory && !this.state.olderView) {
          this.update({ olderView: { thread: selected, page: residentPage(selected, this.state.historyHasMore) } });
        }
        this.historyPages.set(selected.id, result.page);
        const live = this.state.selected;
        // Records omitted by the wire budget must not reappear after a disjoint live tail in the same turn.
        const authoritative = this.state.historyOffline || result.page.trimmedOlder;
        this.update({ selected: result.thread === live && !this.state.historyOffline
          ? live : mergeHistory(result.thread, live, selected, authoritative),
          ...this.recoveredRead('history'), historyOffline: false,
          historyHasMore: result.page.hasMore,
          ...(older && { historyLoad: historyLoadResult(selected, result.thread, startedAt) }) });
        this.rememberHistory();
        this.markViewed();
      }
    } catch (error) { if (current()) this.failure(error, 'history'); }
    finally {
      if (generation === this.readGeneration) this.finishHistoryRead();
    }
  }

  private async readOffline(older: boolean) {
    if (!this.historyActive) return;
    const selected = this.state.selected;
    if (!this.offline || !selected || this.refreshThreadId === selected.id) return;
    const generation = ++this.readGeneration;
    this.refreshThreadId = selected.id;
    const startedAt = this.olderStartedAt ?? Date.now();
    if (older) this.olderStartedAt = undefined;
    this.update({ historyLoading: true, historyLoadingMore: older, ...(older && { historyLoad: undefined }) });
    try {
      await this.flushCache();
      const browsing = older ? this.state.olderView : undefined;
      const result = await this.offline.read(selected.id,
        { start: browsing?.page.start ?? (older || this.expandedHistory
          ? this.historyPages.get(selected.id)?.start : undefined), older });
      if (older && this.historyDirection !== 'older') return;
      if (generation !== this.readGeneration || this.state.selected?.id !== selected.id) return;
      if (result) {
        if (!older) this.checkUncachedReading(result.thread);
        if (older && this.applyOlderView(result, browsing?.thread ?? selected, startedAt)) return;
        this.historyPages.set(selected.id, result.page);
        this.update({ selected: result.thread, selectedArchived: result.archived,
          historyOffline: true, historyHasMore: result.page.hasMore,
          ...(older && { historyLoad: historyLoadResult(selected, result.thread, startedAt) }) });
      }
    } catch { this.cacheFailure(); }
    finally {
      if (generation === this.readGeneration) {
        this.refreshThreadId = null;
        this.update({ historyLoading: false, historyLoadingMore: false });
      }
    }
  }

  /** An evicted reading window can still be restored if its row is on the fresh latest page. */
  private checkUncachedReading(thread: Thread) {
    const pending = this.uncachedReading;
    this.uncachedReading = undefined;
    if (!pending || this.scrollPositions.get(thread.id) !== pending) return;
    const found = thread.turns?.some(turn => pending.messageId?.startsWith(turn.id + ':')
      || turn.items.some(item => item.id === pending.messageId));
    if (!found) this.scrollPositions.forget(thread.id);
  }

  private rememberHistory() {
    const thread = this.state.selected;
    if (!thread?.turns) return;
    const reading = this.scrollPositions.get(thread.id);
    if (reading && reading === this.uncachedReading) return;
    const page = this.historyPages.get(thread.id);
    const olderView = reading ? this.state.olderView : undefined;
    this.histories.remember(thread, page, { deferProcesses: this.deferProcessDetails,
      expanded: Boolean(reading && this.expandedHistory && !olderView), olderView });
    for (const id of this.historyPages.keys()) {
      if (id !== thread.id && !this.histories.has(id)) this.historyPages.delete(id);
    }
  }

  back(project: ChatProject | null = null) {
    if (this.state.sending) return;
    this.stream.flush();
    this.selectionGeneration += 1;
    const inherit = this.state.selected && this.state.ready && !this.state.settingsBusy
      ? { model: this.state.settings.model, effort: this.state.settings.effort, access: this.state.settings.access }
      : undefined;
    this.rememberHistory();
    this.olderQueued = false;
    this.olderStartedAt = undefined;
    this.readGeneration += 1;
    this.refreshThreadId = null;
    this.loadedThreadId = null;
    this.update({ selected: null, draftProject: project ? { cwd: project.cwd, label: project.label } : null,
      draftScope: this.draftScopes.project(project?.cwd),
      selectedArchived: false, error: '', historyHasMore: false, historyLoading: false, historyLoadingMore: false });
    void this.flushCache();
    if (!this.offline || this.transportConnected) void this.composer.select(inherit);
    void this.list({ background: true });
  }

  // A CLI's first send claims the same draft as Codex, including images, quotes and pending uploads.
  hubDraftScope = (id: string) => this.draftScopes.thread(id);
  claimHubDraft = (id: string) => {
    this.draftScopes.created(this.state.draftScope ?? '', id);
    this.update({ draftScope: this.draftScopes.project(this.state.draftProject?.cwd) });
  };

  /** Start a Codex backing thread only after the user submits the first Codex turn in a linked chat. */
  createHubThread = async (cwd: string, draftScope: string) => {
    if (this.target && !this.target.online) throw new Error('client.phoneChat.offline');
    return this.createMessageThread({ selection: this.state.settings, cwd: cwd || undefined,
      draftScope, selectionGeneration: this.selectionGeneration, synchronization: this.synchronization });
  };

  /** Do not put the private handoff into a visible queue entry or retry an ambiguous send. */
  async sendHandoff(input: SendInput, context: string) {
    const prepared = this.prepareMessage(input);
    const threadId = this.state.selected?.id;
    if (!threadId || !prepared || currentRunningTurn(this.state.selected?.turns)) return false;
    const generation = this.synchronization;
    this.update({ sending: true, error: '',
      upload: hasUpload(input) ? { phase: 'preparing', percent: 0 } : undefined });
    try {
      await this.request({ operation: 'resume', threadId, access: input.access });
      this.ensureCurrent(generation);
      if (this.state.selected?.id !== threadId) return false;
      const { message } = prepared;
      await this.request({ ...message, operation: 'send', threadId, images: input.images ?? [],
        text: message.text + '\n' + context });
      await this.refreshSelected();
      return true;
    } catch (error) { this.failure(error); return false; }
    finally { this.update({ sending: false, upload: undefined }); }
  }

  async send(input: SendInput, onQueued?: (id: string) => void) {
    if (this.target && !this.target.online) {
      this.update({ error: uiText('client.phoneChat.offline') }); return false;
    }
    if (this.state.desktopOnly) { this.update({ error: '请先登录电脑并打开聊天，再发送消息。' }); return false; }
    if (this.state.threadActionBusy || this.state.workspaceBusy) return false;
    if (input.goalMode) return this.goals.start(input);
    const prepared = this.prepareMessage(input);
    if (!prepared) return false;
    const { message, selection } = prepared;
    const images = input.images ?? [];
    const generation = this.synchronization;
    this.update({ sending: true, error: '',
      upload: hasUpload(input) ? { phase: 'preparing', percent: 0 } : undefined });
    try {
      let thread = this.state.selected;
      const created = !thread;
      if (!thread) {
        thread = await this.createMessageThread({ selection, cwd: this.state.draftProject?.cwd,
          draftScope: this.state.draftScope ?? '',
          selectionGeneration: this.selectionGeneration, synchronization: generation });
      }
      this.ensureCurrent(generation);
      if (!created) {
        const queue = await this.queueConnection.enqueue(thread, { ...message, images });
        if (queue?.enqueuedId) onQueued?.(queue.enqueuedId);
        if (queue && generation === this.synchronization) this.applyQueue(queue);
      } else {
        await this.request({ operation: 'send', threadId: thread.id, ...message, images });
      }
      void this.refreshSelected();
      return true;
    } catch (error) { this.failure(error); return false; }
    finally { this.update({ sending: false, upload: undefined }); }
  }

  /** Composer acceptance is local; network completion must not hold its input or send button. */
  async enqueueMessage(input: SendInput) {
    if (input.goalMode) return this.send(input);
    const prepared = this.prepareMessage(input);
    if (!prepared) return false;
    this.update({ error: '' });
    const accepted = this.localOutbox.enqueue({ scope: this.state.draftScope ?? this.state.selected?.id ?? '',
      thread: this.state.selected, cwd: this.state.draftProject?.cwd,
      selectionGeneration: this.selectionGeneration, synchronization: this.synchronization },
    prepared.message, prepared.selection);
    if (!accepted) this.failure(new Error(uiText('client.conversation.theMessageQueueIsFullWaitForMessagesToSend')));
    return accepted;
  }

  private async deliverLocalMessage({ target, input, settings, id }: OutboxMessage) {
    this.ensureCurrent(target.synchronization);
    if (input.planMode && !this.state.planModeSupported) throw new Error('client.composer.planUnavailable');
    const created = !target.thread;
    if (!target.thread) {
      target.thread = await this.createMessageThread({ selection: settings, cwd: target.cwd, draftScope: target.scope,
        selectionGeneration: target.selectionGeneration, synchronization: target.synchronization,
        created: thread => { target.thread = thread; } });
    }
    this.ensureCurrent(target.synchronization);
    const thread = this.state.selected?.id === target.thread.id ? this.state.selected : target.thread;
    const message = { ...input, images: input.images ?? [], clientId: id };
    if (created) await this.request({ operation: 'send', threadId: thread.id, ...message });
    else {
      const queue = await this.queueConnection.enqueue(thread, message);
      if (queue && target.synchronization === this.synchronization) this.applyQueue(queue);
    }
    if (target.synchronization === this.synchronization && this.state.selected?.id === thread.id) {
      void this.refreshSelected();
    }
  }

  private async createMessageThread({ selection, cwd, draftScope, selectionGeneration, synchronization, created }: {
    selection: ComposerSettings; cwd?: string; draftScope: string; selectionGeneration: number; synchronization: number;
    created?: (thread: Thread) => void;
  }) {
    const { thread } = await this.request<{ thread: Thread }>({ operation: 'start',
      model: selection.model || undefined, access: selection.access, cwd });
    if (cwd?.startsWith(PROJECT_PREFIX) && thread.cwd !== cwd) throw new Error(PROJECT_UNAVAILABLE);
    created?.(thread);
    this.ensureCurrent(synchronization);
    this.draftScopes.created(draftScope, thread.id);
    this.threadList.upsert(thread, false);
    if (this.selectionGeneration === selectionGeneration) {
      this.listRequests.reset();
      const cached = this.threadList.peek({ archived: false, search: '' });
      const threads = cached?.data ?? (this.state.archived || this.state.search ? [] : this.state.threads);
      this.update({ selected: thread, draftProject: null, selectedArchived: false,
        draftScope: this.state.draftScope ?? '',
        threads: [thread, ...threads.filter(entry => entry.id !== thread.id)],
        archived: false, search: '', cursor: cached?.nextCursor ?? null, loading: false, listRefreshing: false });
    }
    await this.composer.created(thread.id, selection);
    return thread;
  }

  private prepareMessage(input: SendInput) {
    if (input.planMode && !this.state.planModeSupported) {
      this.failure(new Error(uiText('client.composer.planUnavailable'))); return false;
    }
    const cwd = this.state.selected?.cwd ?? this.state.draftProject?.cwd ?? '';
    if (cwd.startsWith(PROJECT_PREFIX)) {
      if (!this.state.codexProjectsSupported || this.target) {
        this.failure(new Error(PROJECT_UNAVAILABLE)); return false;
      }
      try { input = projectMessage(input, cwd); }
      catch (error) { this.failure(error); return false; }
    }
    if (this.target && !this.target.online) { this.update({ error: uiText('client.phoneChat.offline') }); return; }
    if (this.state.desktopOnly) { this.update({ error: '请先登录电脑并打开聊天，再发送消息。' }); return false; }
    if (this.state.threadActionBusy || this.state.workspaceBusy) return false;
    const images = input.images ?? [];
    if (this.state.selectedArchived) { this.update({ error: '请先恢复聊天，再发送消息。' }); return false; }
    if (this.state.sending || this.state.settingsBusy || (this.state.compacting
      && this.state.compacting === this.state.selected?.id)
      || (!input.text.trim() && !images.length && !input.skills?.length && !input.attachments?.length)) return false;
    try { validateChatImages(images); }
    catch (error) { this.failure(error); return false; }
    if (!this.state.ready) { this.update({ error: '正在连接电脑，请稍候再发送。' }); return false; }
    const selection = { ...this.state.settings, model: input.model ?? this.state.settings.model,
      effort: input.effort ?? this.state.settings.effort, access: input.access };
    if (modelSelectionError(this.state.models, selection)) return false;
    const { continueInterrupted, ...draft } = input;
    const stopped = this.state.selected?.turns?.at(-1);
    if (continueInterrupted && stopped?.status !== 'interrupted') return false;
    const message = { ...draft, ...(continueInterrupted && stopped && { continueTurnId: stopped.id }),
      ...(selection.model ? { model: selection.model } : {}),
      ...(selection.effort ? { effort: selection.effort } : {}) };
    return { message, selection };
  }

  answerAsyncQuestion = (item: import('./types').Item, answers: string[]) => this.asyncAnswers.submit(item, answers);

  private ensureCurrent(generation: number) {
    if (generation !== this.synchronization || !this.state.ready) throw new Error('连接已中断，请连接后再发送。');
  }

  imagePreview = async (threadId: string, source: string, original = false,
    options?: import('../previewProgress').PreviewLoadOptions) => {
    if (this.managedPreviews) return this.previewDownloads!.image(threadId, source, original, options);
    const key = JSON.stringify([threadId, await contentStringHash(source), original]);
    return offlineImage({ store: this.offline, online: this.state.ready, key,
      load: () => this.images.load(threadId, source, original), failed: this.cacheFailure });
  };

  previewDownloads?: import('../previewDownloads').PreviewAdapter;
  private previewDownloadSupported = true;
  private htmlStreamsSupported = false;
  get managedPreviews() { return Boolean(this.previewDownloads && this.previewDownloadSupported); }
  savePreviewImage = (url: string) => {
    if (!this.previewDownloads) return Promise.reject(new Error('请更新应用后保存图片。'));
    return this.previewDownloads.saveImage(url);
  };

  videos: import('../video').VideoClient = {
    open: (threadId, path) => this.connection.request('request', { operation: 'videoOpen', threadId, path }),
    read: (request) => this.connection.request('request', { operation: 'videoRead', ...request }),
    close: (threadId, id) => this.connection.request('request', { operation: 'videoClose', threadId, id }),
  };

  files: import('../fileDownload').FileClient = {
    open: (threadId, path, options) => this.connection.request('request', { operation: 'fileOpen', threadId, path,
      ...(options?.preview ? { preview: options.preview } : {}) }),
    read: (request) => this.connection.request('request', { operation: 'fileRead', ...request }),
    close: (threadId, id) => this.connection.request('request', { operation: 'fileClose', threadId, id }),
  };

  downloads: import('../downloads').DownloadClient = {
    open: (options, controls) => options.preview
      ? this.connection.request('request', { operation: 'previewOpen', transferId: options.transferId,
        threadId: options.threadId, path: options.path, preview: options.preview })
      : openPreparedDownload({
        watch: this.watchGuiTool,
        open: body => this.connection.request('request', { operation: 'downloadOpen', ...body }),
        close: (threadId, id) => this.files.close(threadId, id),
      }, options, controls),
    browse: (options) => this.connection.request('request', { operation: 'downloadBrowse', ...options }),
    read: (request) => this.files.read(request),
    close: (transferId, id) => this.files.close(transferId, id),
  };

  textPreview = async (threadId: string, path: string, options?: import('../previewProgress').PreviewLoadOptions) => {
    if (this.state.ready && this.htmlStreamsSupported && filePreviewKind(path) === 'html') {
      const file = await this.guiTools.files.perform({ threadId, path }, { type: 'metadata' });
      if (!this.managedPreviews || !canCacheHtmlPreview(file.metadata?.size, this.state.mode)) {
        return readHtmlDocument(this.files, threadId, file.path, options);
      }
    }
    return this.managedPreviews ? this.previewDownloads!.text(threadId, path, options)
      : this.connection.request<import('../textPreview').TextPreview>('request', {
        operation: 'textPreview', threadId, path,
      });
  };

  loadSkills = async (cwd: string) => {
    const generation = this.skillGeneration;
    const result = await this.request<SkillsResponse>({ operation: 'skills',
      cwd: cwd.startsWith(PROJECT_PREFIX) ? undefined : cwd || undefined });
    // Switching between relay and direct transport still returns the same computer's catalog.
    if (!this.active || generation !== this.skillGeneration) throw new Error('连接已中断，请重新打开技能菜单。');
    return result;
  };

  loadComposerCatalog = async (cwd: string) => {
    const generation = this.skillGeneration;
    const result = await this.connection.request<RemoteComposerCatalog>('request', {
      operation: 'skills', cwd: cwd.startsWith(PROJECT_PREFIX) ? undefined : cwd || undefined, includePlugins: true,
    });
    if (!this.active || generation !== this.skillGeneration) throw new Error('请连接电脑后重新打开插件。');
    return result;
  };

  loadRemoteComputers = () =>
    this.request<import('../../conversation/computerReferences').RemoteComputer[]>({ operation: 'remoteComputers' });

  loadProjectFiles = (options: ProjectFilesRequest) => {
    const project = projectLocation(options.cwd);
    if (project) return this.projectClients.forDevice(project.deviceId).files({ ...options, cwd: project.cwd });
    if (options.cwd?.startsWith(PROJECT_PREFIX)) return Promise.reject(new Error(PROJECT_UNAVAILABLE));
    return this.connection.request<ProjectFilesResponse>('request', { operation: 'projectFiles', ...options });
  };

  loadProjectDirectories = createProjectDirectoryLoader(body => this.connection.request('request', body));

  chooseDraftProject = (project: ChatProject) => {
    // A completed worktree request can arrive before chat synchronization finishes after reconnecting.
    if ((!this.state.ready && !this.state.workspaceBusy)
      || this.state.selected || this.state.sending || !project.cwd.trim()) return;
    this.update({ draftProject: { cwd: project.cwd, label: project.label }, error: '' });
  };

  selectProject = async (project: ChatProject | null) => {
    if (!canSelectProject(this.state) || (!project && this.state.selected)) return false;
    if (!project) { this.update({ draftProject: null, error: '' }); return true; }
    const threadId = this.state.selected?.id;
    const before = this.state.draftProject;
    this.update({ workspaceBusy: true, error: '' });
    try {
      const selected = await this.guiTools.projects.select({ cwd: project.cwd, threadId });
      this.listRequests.reset();
      this.update({ loading: false, listRefreshing: false });
      // Invalidate reads started before this choice; they can still contain the previous directory.
      if (this.state.selected?.id === threadId) {
        this.readGeneration += 1; this.refreshThreadId = null;
        if (this.state.selected) this.update({ selected: { ...this.state.selected, cwd: selected.cwd } });
        else if (this.state.draftProject === before) this.update({ draftProject: selected });
        this.update({ historyLoading: false, historyLoadingMore: false });
        this.rememberHistory();
      }
      if (threadId) this.update({ threads: this.state.threads.map(thread =>
        thread.id === threadId ? { ...thread, cwd: selected.cwd } : thread) });
      return true;
    } catch (error) { this.failure(error); return false; }
    finally { this.update({ workspaceBusy: false }); }
  };

  moveThreadToProject = async (threadId: string, cwd: string) => {
    if (!canMoveThreadToProject(this.state, threadId)) {
      throw new Error('client.workspaceActions.waitForTheCurrentTaskAndQueuedMessagesToFinish');
    }
    const generation = this.synchronization;
    this.update({ workspaceBusy: true });
    try {
      const moved = await this.guiTools.projects.moveThread(threadId, cwd);
      if (generation !== this.synchronization || !this.state.ready) {
        throw new Error('client.errors.connectToYourComputerFirst');
      }
      if (moved.sidebar) this.applySidebar(moved.sidebar);
      // A newer sidebar event may already contain a subsequent move from another client.
      const destination = this.state.sidebar.threads[threadId]?.cwd ?? moved.cwd;
      this.listRequests.reset();
      this.histories.remove(threadId);
      this.update({ loading: false, listRefreshing: false,
        threads: this.state.threads.map(thread => thread.id === threadId ? { ...thread, cwd: destination } : thread) });
      if (this.state.selected?.id === threadId) {
        this.readGeneration += 1; this.refreshThreadId = null;
        this.update({ selected: { ...this.state.selected, cwd: destination },
          historyLoading: false, historyLoadingMore: false });
        this.rememberHistory();
      }
    } finally { if (generation === this.synchronization) this.update({ workspaceBusy: false }); }
  };

  compact = async () => {
    const selected = this.state.selected;
    if (!selected || compactUnavailableReason(this.state)) return false;
    const threadId = selected.id;
    const generation = this.synchronization;
    this.update({ compacting: threadId, error: '' });
    try {
      await this.request({ operation: 'resume', threadId,
        access: this.state.settings.access });
      this.ensureCurrent(generation);
      const { thread } = await this.historyReader.read(selected, {});
      this.ensureCurrent(generation);
      if (this.state.selected?.id !== threadId || thread.turns?.some((turn) => turn.status === 'inProgress')
        || this.state.selected.turns?.some((turn) => turn.status === 'inProgress')
        || this.state.approvals.some((event) => event.params.threadId === threadId)) {
        this.update({ compacting: undefined });
        return false;
      }
      await this.request({ operation: 'compact', threadId });
      // The acknowledgement precedes completion; lifecycle events release the guard.
      return true;
    } catch (error) {
      if (generation === this.synchronization) {
        this.update({ compacting: undefined });
        this.failure(error);
      }
      return false;
    }
  };

  async retryStream(threadId: string, turnId: string, errorId: string, cancel = false) {
    try { return await this.request<boolean>({ operation: 'retryStream', threadId, turnId, errorId,
      ...(cancel && { cancel }) }); }
    catch (error) { this.failure(error); return false; }
  }

  async retryCapacity(threadId: string, turnId: string, retryAtMs: number) {
    try { return await this.request<boolean>({ operation: 'retryCapacity', threadId, turnId, retryAtMs }); }
    catch (error) { this.failure(error); return false; }
  }

  async interrupt() {
    this.stream.flush();
    const thread = this.state.selected;
    const turn = thread?.turns?.find((entry) => entry.status === 'inProgress');
    if (!thread || !turn) return;
    try {
      await this.goals.pause(thread.id);
      await this.request({ operation: 'interrupt', threadId: thread.id, turnId: turn.id });
    }
    catch (error) { this.failure(error); }
  }

  async respond(reply: ApprovalReply) {
    try {
      await this.connection.request('respond', reply);
      this.update({ approvals: this.state.approvals.filter((event) => event.id !== reply.id) });
    } catch (error) { this.failure(error); }
  }

  private completeThreadMutation(body: ThreadMutation) {
    const { threadId, operation } = body;
    if (operation !== 'threadPin') this.threadList.receive({ method: operation === 'rename' ? 'thread/name/updated'
      : operation === 'delete' ? 'thread/deleted' : operation === 'archive' ? 'thread/archived' : 'thread/unarchived',
    params: { threadId, ...(operation === 'rename' ? { threadName: body.name } : {}) } });
    this.listRequests.reset();
    if (operation !== 'rename' && this.state.selected?.id === threadId) {
      this.readGeneration += 1; this.refreshThreadId = null; this.loadedThreadId = null;
      this.olderQueued = false;
      this.olderStartedAt = undefined;
      this.update({ selected: null, selectedArchived: false, historyLoading: false,
        historyLoadingMore: false, historyHasMore: false });
    }
    this.histories.remove(threadId);
    if (operation === 'delete') {
      this.scrollPositions.forget(threadId);
      this.historyPages.delete(threadId);
      this.offlineWriter?.forget(threadId);
    } else {
      const thread = this.state.threads.find(entry => entry.id === threadId);
      const archived = operation === 'rename' ? this.state.archived : operation === 'archive';
      if (thread) void this.flushCache().then(() => this.offline?.updateSummaries?.([
        operation === 'rename' ? { ...thread, name: body.name } : thread,
      ], archived)).catch(this.cacheFailure);
    }
    this.update({ ...threadMutationPatch(this.state, body), loading: false, listRefreshing: false });
  }

  forkConversation = (thread: Thread) => {
    const generation = this.synchronization;
    const selection = this.selectionGeneration;
    const selectedId = this.state.selected?.id;
    return forkConversation({ snapshot: this.snapshot, update: patch => this.update(patch),
      request: async () => {
        const result = await this.connection.request<{ thread: Thread }>('request', {
          operation: 'forkLatest', threadId: thread.id,
        });
        if (generation === this.synchronization) this.threadList.upsert(result.thread, false);
        return result;
      },
      isCurrent: () => generation === this.synchronization && this.state.ready,
      canOpen: () => selection === this.selectionGeneration && selectedId === this.state.selected?.id
        && !this.state.sending,
      select: fork => this.select(fork), refresh: () => this.list({ background: true }) }, thread);
  };

  async archive() {
    const thread = this.state.selected;
    if (!thread) return;
    try {
      await this.threadActions.run(thread, this.state.selectedArchived ? 'unarchive' : 'archive');
    } catch (error) { this.failure(error); }
  }
}
