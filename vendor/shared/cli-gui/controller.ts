import { randomUUID } from '../crypto/randomUUID';
import { PROJECT_PREFIX } from '../remote-chat/projectComputer';
import type { CliCatalog, CliChange, CliHistory, CliRequest, CliRuntimeStatus, CliSession,
  CliTransport, ExternalEngine, GuiEngine, ThreadLink } from './types';
import { resolveModelSelection } from '../conversation/modelSelection';
import { cliPickerModels, proxyCliModels } from './modelSelection';
import { activeSession, externalEngines, replaceLink, rootSession, sessionKey, validThreadLinks } from './threadLinks';
import { externalSession, hubLink, hubRoot, hubSource, hubTarget, selectLinkedHistory,
  sessionHistory, switchBlocked } from './hubSession';
import { dispatchMessage, type CodexDispatch } from './hubDispatch';
import type { SendInput } from '../remote-chat/client/types';
import { CliListDirectory } from './directory';
import { canChangeMode, modeOptions } from './sessionModes';
import { editClaudeMessage, type EditContext } from './sessionActions';
import type { MessageEdit } from '../conversation/editMessage';
import type { ProjectEntry, ProjectPage } from '../chat/directory/projects';
import { boundedCliHistory, mergeEntries, refreshCliHistory, sameHistory } from './historyWindow';
import { advanceCliHistory, nextCliPage } from './newerHistory';
import { readCliDetail } from './readDetail';
import type { Item, Model } from '../conversation/types';
export { mergeEntries } from './historyWindow';

const LIVE_REFRESH_DELAY_MS = 80;
const METADATA_REFRESH_INTERVAL_MS = 60_000;

export interface CliState {
  /** The visible conversation is independent of the next provider selected in its composer. */
  origin?: CliSession;
  codexId?: string;
  links?: ThreadLink[];
  companion?: CliHistory;
  locked?: boolean;
  olderView?: CliHistory;
  search?: string;
  listMore?: Partial<Record<ExternalEngine, boolean>>;
  projects?: Partial<Record<ExternalEngine, ProjectEntry[]>>;
  listLoading?: boolean;
  engine: GuiEngine; selected: CliSession | null; sessions: CliSession[]; history: CliHistory | null;
  runtime: Partial<Record<ExternalEngine, CliRuntimeStatus>>; catalog: CliCatalog | null;
  cwd: string; model: string; effort: string; mode: string;
  busy: boolean; loading: boolean; error: string; archived: boolean;
}
export class CliController {
  private state: CliState = { engine: 'codex', selected: null, sessions: [], history: null, runtime: {},
    catalog: null, cwd: '', model: '', effort: '', mode: '',
    busy: false, loading: false, error: '', archived: false };
  private listeners = new Set<() => void>();
  private readonly choices = new Map<ExternalEngine, Pick<CliState, 'model' | 'effort' | 'mode'>>();
  private revision = 0;
  private catalogRevision = 0;
  private linkRevision = 0;
  private reloadLinks = false;
  private refreshPromise?: Promise<void>;
  private active = false;
  private expandedHistory = false;
  private generation = 0;
  private refreshAgain?: 'history' | 'full';
  private timer?: ReturnType<typeof setTimeout>;
  private pendingRuntime = false;
  private metadataRevision = 0;
  private metadataRefreshedAt = -Infinity;
  private unsubscribe?: () => void;
  private unsubscribeAccount?: () => void;
  private older?: { revision: number; generation: number; history: CliHistory };
  private listVisible = false;
  private readonly directory: CliListDirectory;
  constructor(private readonly transport: CliTransport,
    private readonly createMessageId: () => string = () => randomUUID()) {
    this.directory = new CliListDirectory({ transport, failed: error => this.report(error),
      apply: (query, sessions, more, projects) => {
        if (query.archived !== this.state.archived || query.search !== (this.state.search ?? '')) return;
        const previous = new Set(this.state.sessions.filter(session => session.engine === query.engine));
        if (previous.size === sessions.length && sessions.every(session => previous.has(session))
          && this.state.listMore?.[query.engine] === more && this.state.projects?.[query.engine] === projects) return;
        this.patch({ sessions: [...this.state.sessions.filter(session => session.engine !== query.engine), ...sessions]
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
        projects: { ...this.state.projects, [query.engine]: projects },
        listMore: { ...this.state.listMore, [query.engine]: more } });
      } });
  }
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  patch = (patch: Partial<CliState>) => {
    if (patch.history === null || (patch.history && this.state.history
      && !sameHistory(patch.history, this.state.history))) {
      this.expandedHistory = false;
      patch = { ...patch, olderView: undefined };
    }
    this.state = { ...this.state, ...patch };
    if (patch.busy === false && this.reloadLinks) {
      this.reloadLinks = false;
      void this.loadLinks().catch(this.report);
    }
    if (this.older && !this.isOlderCurrent(this.older)) {
      this.older = undefined;
      this.state.loading = patch.loading ?? false;
    } else if (this.older) this.state.loading = true;
    this.listeners.forEach(fn => fn());
  };
  imageOwner = (source: string) => [this.state.olderView, this.state.history, this.state.companion]
    .find(page => page?.entries.some(entry => entry.images?.includes(source)))?.session;
  loadImage = async (id: string, source: string) => {
    const owner = this.imageOwner(source);
    if (!owner) throw new Error('client.cliGui.invalidRequest');
    return this.read<string>({ engine: owner.engine, action: 'image', id: owner.id, source });
  };
  report = (error: unknown) => this.patch({ error: typeof error === 'string' ? error
    : error instanceof Error ? error.message : 'client.cliGui.requestFailed' });

  start() {
    const generation = ++this.generation;
    this.active = true;
    this.metadataRefreshedAt = -Infinity;
    if (this.transport.subscribeAccountChange) {
      void Promise.resolve(this.transport.subscribeAccountChange(() => {
        if (!this.active || generation !== this.generation) return;
        this.catalogRevision++;
        this.choices.clear();
        this.patch({ catalog: null, ...(!hubTarget(this.state) ? { model: '', effort: '', mode: '' } : {}) });
        void this.loadCatalog();
      })).then(stop => {
        if (this.active && generation === this.generation) this.unsubscribeAccount = stop; else stop();
      }).catch(this.report);
    }
    void Promise.resolve(this.transport.subscribe(change => {
      if (this.active && generation === this.generation) this.changed(change);
    })).then(unsubscribe => {
      if (this.active && generation === this.generation) this.unsubscribe = unsubscribe; else unsubscribe();
    }).catch(this.report);
    if (this.listVisible || this.state.engine !== 'codex' || hubRoot(this.state)) void this.refresh();
    return () => { if (generation !== this.generation) return;
      ++this.generation; ++this.linkRevision; ++this.catalogRevision;
      this.active = false; this.unsubscribe?.(); this.unsubscribeAccount?.();
      this.reloadLinks = false;
      this.directory.disconnect();
      this.older = undefined;
      this.refreshAgain = undefined;
      this.pendingRuntime = false;
      this.patch({ history: null, companion: undefined, loading: false });
      clearTimeout(this.timer); this.timer = undefined; };
  }
  setListVisible = (visible: boolean) => {
    this.listVisible = visible;
    if (visible && this.active) void this.refresh();
  };
  private changed = (change?: CliChange) => {
    if (change?.changes) { change.changes.forEach(this.changed); return; }
    if (!change || !Object.keys(change).length) {
      // Older hosts omit the change kind. An installation may have completed while we were offline.
      this.queueChange(Object.values(this.state.runtime).some(value => value.status === 'installing'));
      return;
    }
    if (change.batch) this.directory.receive(change);
    if (change.linksChanged) void this.loadLinks().catch(this.report);
    if (change.history && this.state.selected?.id === change.id && this.state.selected?.engine === change.engine) {
      this.queueChange();
    }
    if (change.runtime) this.queueChange(true);
    if (change.invalidated) void this.synchronizeLists(change.engine).catch(this.report);
  };
  /** Coalesce a burst of host notifications. Finishing a read must never schedule another read. */
  private queueChange(runtime = false) {
    if (!this.active) return;
    this.pendingRuntime ||= runtime;
    if (this.timer !== undefined) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (this.pendingRuntime) {
        this.pendingRuntime = false;
        this.metadataRevision++;
        this.metadataRefreshedAt = -Infinity;
      }
      void this.refresh(this.metadataRefreshedAt !== -Infinity);
    }, LIVE_REFRESH_DELAY_MS);
  }
  showCodex = () => {
    this.choices.clear(); this.revision++;
    this.patch({ engine: 'codex', origin: undefined, codexId: undefined, companion: undefined,
      selected: null, history: null, loading: false, error: '' });
  };
  chooseEngine = (engine: GuiEngine) => {
    if (switchBlocked(this.state) || this.state.engine === engine) return;
    if (this.state.cwd.startsWith(PROJECT_PREFIX)) {
      if (hubSource(this.state)) { this.report('client.cliGui.fixedEngine'); return; }
      if (engine === 'gemini' && this.transport.supportsGeminiProjects?.() === false) {
        this.report('client.cliGui.projectUnsupported'); return;
      }
    }
    this.catalogRevision++;
    const { engine: previous, model, effort, mode } = this.state;
    if (previous !== 'codex') this.choices.set(previous, { model, effort, mode });
    const choice = engine !== 'codex' ? this.choices.get(engine) : undefined;
    const session = externalSession(this.state, engine);
    this.patch({ engine, catalog: null, model: choice?.model || session?.model || '',
      effort: choice?.effort || session?.effort || '', mode: choice?.mode ?? '', error: '' });
    if (engine !== 'codex') {
      if (this.state.runtime[engine]?.status === 'ready') void this.loadCatalog();
      else void this.refresh();
    }
  };
  newConversation = (cwd = '') => {
    if (this.state.busy) return;
    this.choices.clear(); this.revision++;
    this.patch({ selected: null, origin: undefined, codexId: undefined, companion: undefined,
      cwd, history: null, catalog: null, model: '', effort: '', mode: '', loading: false, error: '' });
    if (this.state.engine !== 'codex') void this.loadCatalog();
  };
  open = (selected: CliSession) => {
    if (this.state.busy) return;
    this.choices.clear(); this.revision++;
    this.patch({ selected, origin: selected, codexId: undefined, companion: undefined, cwd: selected.cwd,
      engine: selected.engine, model: selected.model, effort: selected.effort ?? '',
      history: null, catalog: null, mode: '', loading: true, error: '' });
    if (this.restoreLink()) return;
    void this.refresh();
    void this.loadCatalog();
  };
  followCodex = (id: string | undefined, cwd: string, locked: boolean) => {
    const state = this.state;
    if (locked !== state.locked) this.patch({ locked });
    if (state.origin) return;
    if (id !== state.codexId) {
      this.choices.clear(); this.revision++;
      this.patch({ codexId: id, engine: 'codex', cwd, selected: null, history: null, companion: undefined,
        catalog: null, loading: false, error: '' });
      if (id && !this.restoreLink() && !this.state.links) void this.refresh();
    } else if (state.cwd !== cwd) {
      this.choices.clear();
      // Keep an explicit plan read-only when choosing a computer. Never carry broader grants to a new checkout.
      const plan = state.engine !== 'codex' && state.mode === 'plan'
        && (cwd.startsWith(PROJECT_PREFIX) || state.cwd.startsWith(PROJECT_PREFIX));
      this.patch({ cwd, mode: plan ? 'plan' : '' });
      void this.loadCatalog();
    }
  };

  private async loadLinks() {
    const engine = externalEngines.find(value => this.state.runtime[value]?.threadSwitchV1);
    if (this.state.busy) { this.reloadLinks = true; return; }
    const revision = ++this.linkRevision;
    if (!engine) {
      if (this.state.links) this.patch({ links: undefined });
      return;
    }
    const links = await this.read<ThreadLink[]>({ action: 'threadLinks', engine });
    if (revision !== this.linkRevision) return;
    if (!validThreadLinks(links)) throw new Error('client.cliGui.historyFailed');
    if (this.state.busy) { this.reloadLinks = true; return; }
    const before = hubLink(this.state);
    this.patch({ links });
    if (before?.segments.length !== hubLink(this.state)?.segments.length) this.restoreLink();
  }

  private restoreLink() {
    const link = hubLink(this.state);
    if (!link) return false;
    this.choices.clear(); this.revision++;
    const engine = activeSession(link).engine;
    const session = externalSession(this.state, engine);
    this.patch({ ...selectLinkedHistory(this.state, link), engine, model: session?.model ?? '',
      effort: session?.effort ?? '', mode: '', catalog: null, loading: true });
    void this.refresh().then(this.loadCatalog);
    return true;
  }
  private async read<T>(request: CliRequest) { return this.transport.request<T>(request); }

  refresh = (historyOnly = false): Promise<void> => {
    if (this.refreshPromise) {
      if (this.refreshAgain !== 'full') this.refreshAgain = historyOnly ? 'history' : 'full';
      return this.refreshPromise;
    }
    const generation = this.generation;
    this.refreshPromise = this.synchronize(historyOnly).catch(error => {
      if (generation === this.generation && (this.state.engine !== 'codex' || hubLink(this.state))) {
        this.report(error); this.patch({ loading: false });
      }
    }).finally(() => {
      this.refreshPromise = undefined;
      const again = this.refreshAgain;
      this.refreshAgain = undefined;
      if (again && (this.active || generation === this.generation)) void this.refresh(again === 'history');
    });
    return this.refreshPromise;
  };
  private async synchronize(historyOnly: boolean) {
    const revision = this.revision;
    const generation = this.generation;
    const metadataRevision = this.metadataRevision;
    if (historyOnly && (this.state.selected || hubLink(this.state))) {
      await this.synchronizeHistory(revision);
      return;
    }
    await this.synchronizeMetadata();
    if (generation !== this.generation || metadataRevision !== this.metadataRevision) return;
    if (!historyOnly || !this.state.selected) await this.synchronizeHistory(revision);
  }
  private async synchronizeMetadata() {
    const generation = this.generation;
    const revision = this.metadataRevision;
    if (Date.now() - this.metadataRefreshedAt < METADATA_REFRESH_INTERVAL_MS) {
      await this.synchronizeLists(); return;
    }
    const wasReady = this.state.engine !== 'codex' && this.state.runtime[this.state.engine]?.status === 'ready';
    const runtimes = await Promise.all((['claude', 'gemini'] as const).map(async engine =>
      [engine, await this.read<CliRuntimeStatus>({ engine, action: 'status' })] as const));
    if (generation !== this.generation || revision !== this.metadataRevision) return;
    this.patch({ runtime: Object.fromEntries(runtimes) });
    await this.loadLinks();
    if (generation !== this.generation || revision !== this.metadataRevision) return;
    if (runtimes.some(([, value]) => value.status === 'installing')) return;
    if (!runtimes.some(([, value]) => value.status === 'ready')) return;
    await this.synchronizeLists();
    if (generation !== this.generation || revision !== this.metadataRevision) return;
    this.metadataRefreshedAt = Date.now();
    if (!wasReady && this.state.engine !== 'codex') void this.loadCatalog();
  }
  private async synchronizeLists(only?: ExternalEngine, more = false) {
    const { archived, search = '' } = this.state;
    const generation = this.generation;
    await Promise.all((only ? [only] : ['claude', 'gemini'] as const).map(async engine => {
      const runtime = this.state.runtime[engine];
      if (runtime?.status !== 'ready') return;
      if (runtime.directorySyncV1) return this.directory.read({ engine, archived, search,
        ...(runtime.projectDirectoryV1 && !search && { projects: true }) }, more);
      const sessions = await this.read<CliSession[]>({ engine, action: 'list', archived });
      if (generation !== this.generation || archived !== this.state.archived || search !== (this.state.search ?? '')) return;
      this.patch({ sessions: [...this.state.sessions.filter(session => session.engine !== engine), ...sessions]
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
        projects: { ...this.state.projects, [engine]: undefined },
        listMore: { ...this.state.listMore, [engine]: false } });
    }));
  }
  loadProjects = async (engine: ExternalEngine, page: ProjectPage) => {
    if (this.state.search || !this.state.projects?.[engine]) return;
    try {
      await this.directory.read({ engine, archived: this.state.archived, search: '', projects: true }, true, page);
    } catch (error) { this.report(error); return false; }
  };
  loadMoreSessions = async (engines: readonly ExternalEngine[] = ['claude', 'gemini']) => {
    if (this.state.listLoading) return;
    this.patch({ listLoading: true });
    try {
      await Promise.all(engines.filter(engine => this.state.listMore?.[engine])
        .map(engine => this.synchronizeLists(engine, true)));
    } catch (error) { this.report(error); }
    finally { this.patch({ listLoading: false }); }
  };
  private async synchronizeHistory(revision: number) {
    if (this.state.selected && this.state.runtime[this.state.selected.engine]?.status === 'installing') return;
    const link = hubLink(this.state);
    if (link) return this.synchronizeLinked(link, revision);
    const { selected } = this.state;
    if (!selected || revision !== this.revision) return;
    const generation = this.generation;
    const history = await this.read<CliHistory>({ engine: selected.engine, action: 'read',
      id: selected.id, previews: true });
    if (revision !== this.revision || generation !== this.generation) return;
    if (history.session.engine !== selected.engine || history.session.id !== selected.id) {
      throw new Error('client.cliGui.historyFailed');
    }
    const previous = this.state.history;
    const refreshed = refreshCliHistory(previous, history, this.expandedHistory || Boolean(this.older));
    const evicted = previous && this.expandedHistory && sameHistory(previous, refreshed)
      && previous.entries[0]?.first < refreshed.entries[0]?.first;
    this.patch({ history: refreshed, ...(evicted && !this.state.olderView && { olderView: previous }),
      ...this.sessionMode(history.session), selected: history.session, loading: false,
      ...(this.state.origin && { origin: history.session }),
      sessions: this.state.sessions.map(session => session.engine === selected.engine && session.id === selected.id
        ? history.session : session) });
  }
  private async synchronizeLinked(link: ThreadLink, revision: number) {
    if (revision !== this.revision) return;
    const generation = this.generation;
    const primary = [...link.segments].reverse().find(step => step.engine !== 'codex')!.engine;
    const pages = await Promise.all(externalEngines.map(async engine => {
      const id = link.sessions[engine];
      if (!id) return;
      const previous = sessionHistory(this.state, engine);
      if (engine !== primary && previous && previous.session.id === id) return previous;
      const page = await this.read<CliHistory>({ action: 'read', id, engine, previews: true });
      if (page.session.id !== id || page.session.engine !== engine) throw new Error('client.cliGui.historyFailed');
      return refreshCliHistory(sessionHistory(this.state, engine) ?? null, page, this.expandedHistory || !!this.older);
    }));
    if (generation !== this.generation || revision !== this.revision
      || link.segments.length !== hubLink(this.state)?.segments.length) return;
    const history = pages.find(page => page?.session.engine === primary)!;
    const companion = pages.find(page => page && page !== history);
    const updated = (value: CliSession) => pages.find(page =>
      page?.session.engine === value.engine && page.session.id === value.id)?.session ?? value;
    const { sessions, history: previous } = this.state;
    const root = rootSession(link);
    const origin = pages.find(page => page?.session.engine === root.engine)?.session;
    const evicted = previous && this.expandedHistory && sameHistory(previous, history)
      && previous.entries[0]?.first < history.entries[0]?.first;
    this.patch({ history, companion, ...this.sessionMode(history.session), selected: history.session, loading: false,
      ...(evicted && !this.state.olderView && { olderView: previous }),
      origin, ...(origin && { codexId: undefined, cwd: origin.cwd }), sessions: sessions.map(updated) });
  }
  private sessionMode(session: CliSession) {
    return session.engine === this.state.engine && session.currentMode ? { mode: session.currentMode } : {};
  }
  filter = (archived: boolean, search = '') => {
    if (this.state.archived === archived && (this.state.search ?? '') === search) return;
    this.patch({ archived, search, sessions: [], listMore: {}, projects: {} });
    void this.refresh();
  };
  /** A proxy lookup may have read the empty cache before Admin or the official list arrived. */
  syncGuiModels = (accepted: Model[]) => {
    const { catalog, engine } = this.state;
    if (!catalog?.usesGuiModels || !accepted.length || externalSession(this.state, engine)?.fixedModel) return;
    const models = proxyCliModels(accepted);
    if (JSON.stringify(models) === JSON.stringify(catalog.models)) return;
    this.patch({ catalog: { ...catalog, models }, ...resolveModelSelection(accepted, this.state) });
  };
  loadCatalog = async () => {
    const { engine, cwd } = this.state;
    if (engine === 'codex' || this.state.runtime[engine]?.status !== 'ready') return;
    const revision = this.revision;
    const catalogRevision = ++this.catalogRevision;
    this.patch({ catalog: null });
    try {
      if (engine === 'gemini' && cwd.startsWith(PROJECT_PREFIX)
        && this.transport.supportsGeminiProjects?.() === false) {
        throw new Error('client.cliGui.projectUnsupported');
      }
      const catalog = await this.read<CliCatalog>({ engine, action: 'catalog', cwd: cwd || undefined,
        id: hubTarget(this.state)?.id });
      if (revision !== this.revision || catalogRevision !== this.catalogRevision || cwd !== this.state.cwd) return;
      const selection = resolveModelSelection(cliPickerModels(catalog.models), this.state);
      this.patch({ catalog, ...selection,
        mode: catalog.currentMode ?? (catalog.modes.some(mode => mode.id === this.state.mode) ? this.state.mode
          : catalog.modes.some(mode => mode.id === 'default') ? 'default' : catalog.defaultMode ?? '') });
    } catch (error) {
      if (revision === this.revision && catalogRevision === this.catalogRevision) this.report(error);
    }
  };
  install = async () => {
    const engine = this.state.engine;
    if (engine === 'codex') return;
    try {
      await this.read({ engine, action: 'install' });
      this.metadataRevision++;
      this.metadataRefreshedAt = -Infinity;
      this.patch({ error: '' });
      await this.refresh();
    }
    catch (error) { this.report(error); }
  };
  submit = async (input: SendInput, host: CodexDispatch) => {
    const state = this.state;
    const source = hubSource(state);
    if (state.busy || (host.selected && host.selected() !== host.thread?.id)) return false;
    if (state.engine === 'codex' && (!source || source.engine === 'codex' && !hubLink(state))) {
      return host.send(input);
    }
    const revision = this.revision;
    const generation = this.generation;
    const current = () => revision === this.revision && generation === this.generation;
    this.patch({ busy: true, error: '' });
    try {
      return await dispatchMessage({ state, transport: this.transport, host, current,
        createMessageId: this.createMessageId,
        attach: (link, created) => {
          if (current() && created?.fixedModel && this.state.catalog) {
            const catalog = this.state.catalog;
            this.patch({ catalog: { ...catalog, models: catalog.models.filter(model => model.id === created.model) } });
          }
          if (link) {
            this.linkRevision++;
            this.patch({ links: replaceLink(this.state.links ?? [], link),
              ...(current() && selectLinkedHistory(this.state, link, created)) });
          } else if (current() && created) {
            host.claimDraft?.(sessionKey(created));
            this.patch({ selected: created, origin: created, history: null });
          }
        },
      }, input);
    } catch (error) {
      if (current()) {
        this.report(error);
        if (source && state.links) this.reloadLinks = true;
      }
      return false;
    } finally {
      if (current()) await this.refresh();
      this.patch({ busy: false });
    }
  };

  private async updateSession(work: (current: () => boolean) => Promise<boolean>) {
    if (this.state.busy) return false;
    const revision = this.revision;
    const generation = this.generation;
    const current = () => revision === this.revision && generation === this.generation;
    this.patch({ busy: true, error: '' });
    try { return await work(current); }
    catch (error) {
      if (current()) this.report(error);
      return false;
    } finally {
      if (current()) await this.refresh(true);
      this.patch({ busy: false });
    }
  }

  changeMode = async (mode: string) => {
    const state = this.state;
    if (!canChangeMode(state) || mode === state.mode || !modeOptions(state).some(option => option.id === mode)) return;
    const target = hubTarget(state);
    if (!target) { this.patch({ mode }); return; }
    const link = hubLink(state);
    await this.updateSession(async current => {
      const result = await this.read<{ currentMode: string }>({ action: 'setMode', engine: 'claude',
        id: target.id, mode, ...(link && { revision: link.segments.length }) });
      if (result.currentMode !== mode) throw new Error('client.cliGui.requestFailed');
      if (current()) this.patch({ mode });
      return true;
    });
  };

  editMessage = (edit: MessageEdit, recovery: EditContext) => {
    const state = this.state;
    return this.updateSession(current => editClaudeMessage({ state, edit, current, recovery, transport: this.transport,
      messageId: this.createMessageId() }));
  };

  queueAction = async (request: Extract<CliRequest, { action: 'queue' }>) => {
    const selected = this.state.selected;
    if (this.state.busy || !selected || selected.engine !== request.engine || selected.id !== request.id) return;
    this.patch({ busy: true, error: '' });
    try {
      const { draft } = await this.read<{ draft?: import('../remote-chat/queue').QueueDraft }>(request);
      return draft;
    } catch (error) { this.report(error); }
    finally { await this.refresh(true); this.patch({ busy: false }); }
  };
  act = async (request: CliRequest) => {
    if (this.state.busy) return;
    this.patch({ busy: true, error: '' });
    try {
      await this.read(request);
      if (request.action === 'archive' && hubRoot(this.state)?.id === request.id) {
        this.patch({ busy: false }); this.newConversation();
      }
      await this.refresh();
    } catch (error) { this.report(error); }
    finally { this.patch({ busy: false }); }
  };
  loadOlder = async (companion = false) => {
    const history = this.state.olderView ?? (companion ? this.state.companion : this.state.history);
    if (!history?.cursor || this.state.loading) return;
    const selected = history.session;
    const request = { revision: this.revision, generation: this.generation, history };
    this.older = request;
    this.patch({ loading: true, error: '' });
    try {
      const page = await this.read<CliHistory>({ engine: selected.engine, action: 'read', id: selected.id,
        cursor: history.cursor, previews: true });
      const latest = this.state.olderView ?? sessionHistory(this.state, selected.engine);
      const pageEpoch = page.cursor?.epoch ?? (!page.hasOlder && !page.entries.length ? history.cursor.epoch : undefined);
      if (this.older !== request || !this.isOlderCurrent(request) || !latest
        || page.session.id !== selected.id || page.session.engine !== selected.engine
        || pageEpoch !== history.cursor.epoch) return;
      // Only the older boundary belongs to this response; live replies and session state remain authoritative.
      this.older = undefined;
      const bounded = boundedCliHistory({ ...latest, cursor: page.cursor ?? latest.cursor, hasOlder: page.hasOlder,
        entries: mergeEntries(page.entries, latest.entries) }, true);
      if (bounded.cut || this.state.olderView) this.patch({ olderView: bounded.history, loading: false });
      else if (companion) this.patch({ companion: bounded.history, loading: false });
      else { this.expandedHistory = true; this.patch({ history: bounded.history, loading: false }); }
    } catch (error) { if (this.older === request) this.report(error); }
    finally {
      if (this.older === request) { this.older = undefined; this.patch({ loading: false }); }
    }
  };
  private isOlderCurrent(request: NonNullable<CliController['older']>) {
    const history = this.state.olderView ?? sessionHistory(this.state, request.history.session.engine);
    return request.revision === this.revision && request.generation === this.generation
      && !!history && sameHistory(request.history, history)
      && request.history.cursor?.seq === history.cursor?.seq;
  }
  loadNewer = async () => {
    const history = this.state.olderView;
    if (!history || this.state.loading) return;
    const { engine, id } = history.session;
    const live = sessionHistory(this.state, engine);
    if (!live) return;
    const request = { revision: this.revision, generation: this.generation, history };
    this.older = request;
    this.patch({ loading: true, error: '' });
    try {
      const page = await nextCliPage(history, live, cursor => {
        if (this.older !== request) throw new Error('client.cliGui.historyFailed');
        return this.read<CliHistory>({ engine, id, action: 'read', cursor, previews: true });
      });
      const latest = sessionHistory(this.state, engine);
      if (!page || !latest || this.older !== request || !sameHistory(history, latest)) return;
      this.older = undefined;
      const next = advanceCliHistory(history, page, latest);
      if (!next.reached) this.patch({ olderView: next.history, loading: false });
      else {
        this.expandedHistory = true;
        const patch = latest === this.state.history ? { history: next.history } : { companion: next.history };
        this.patch({ ...patch, olderView: undefined, loading: false });
      }
    } catch (error) { if (this.older === request) this.report(error); }
    finally {
      if (this.older === request) { this.older = undefined; this.patch({ loading: false }); }
    }
  };
  showLatest = () => {
    this.expandedHistory = false;
    if (!this.older && !this.state.olderView) return;
    this.older = undefined;
    this.patch({ olderView: undefined, loading: false });
  };
  loadToolDetails = (target: NonNullable<Item['detailsRef']>) => {
    const history = [this.state.olderView, this.state.history, this.state.companion]
      .find(page => page?.session.id === target.threadId);
    const cursor = history?.entries.find(entry => entry.id === target.itemId)?.detailCursor;
    if (!history || history.session.id !== target.threadId || !cursor) {
      return Promise.reject(new Error('client.cliGui.historyFailed'));
    }
    return readCliDetail(this.transport, { action: 'read', engine: history.session.engine,
      id: target.threadId, detailId: target.itemId, ...(cursor.epoch && { cursor }) }, history);
  };
}
