import { COMPOSER_FIELDS, DEFAULT_COMPOSER, MODEL_CATALOG_ERROR, MODEL_CATALOG_TIMEOUT, composerPatch,
  type ComposerModelsResponse, type ComposerSettings, type ComposerSnapshot, type RequestSpeed } from '../composer';
import { resolveModelSelection } from '../../conversation/modelSelection';
import type { ChatState } from './types';

interface Host {
  snapshot: () => ChatState;
  update: (patch: Partial<ChatState>) => void;
  ready: () => boolean;
  request: <T>(body: Record<string, unknown>) => Promise<T>;
}
interface Entry {
  remote?: ComposerSnapshot;
  pending: Partial<ComposerSettings>;
  pendingThreadSpeed?: boolean;
  saving?: Promise<void>;
  reading?: Promise<void>;
  failed: string;
  readFailed: boolean;
  catalogUnavailable: boolean;
}
const MODEL_RETRY_MS = 3000;
const SAVE_ERROR = '设置尚未保存，请重试。';
const errorMessage = (error: unknown) => error instanceof Error ? error.message : SAVE_ERROR;

/** Retains edits in their original conversation, including across navigation and reconnects. */
export class RemoteComposerSettings {
  private scoped = false;
  private speedByThread?: boolean;
  private agentRoute?: string;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private generation = 0;
  private readRevision = 0;
  private entries = new Map<string | null, Entry>();
  constructor(private readonly host: Host) {}

  private scope() { return this.scoped ? this.host.snapshot().selected?.id ?? null : null; }
  private entry(threadId: string | null) {
    let entry = this.entries.get(threadId);
    if (!entry) {
      entry = { pending: {}, failed: '', readFailed: false, catalogUnavailable: false };
      this.entries.set(threadId, entry);
    }
    return entry;
  }

  reset() {
    this.generation++;
    this.speedByThread = undefined;
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    for (const entry of this.entries.values()) {
      if (entry.remote) entry.remote = { ...entry.remote, revision: -1 };
      entry.reading = undefined;
    }
  }

  /** Navigation can finish offline, before a fresh snapshot from the host is possible. */
  withThreadSpeed(threadId: string | null, settings: ComposerSettings): ComposerSettings {
    if (!this.scoped) return settings;
    const entry = this.entries.get(threadId);
    const speed = entry?.pending.speed ?? entry?.remote?.settings.speed;
    return speed === settings.speed ? settings : { ...settings, speed };
  }

  private show() {
    const entry = this.entry(this.scope());
    const agent = this.agentRoute && (this.speedByThread || !this.host.ready()) && this.entry(this.agentRoute);
    const warning = entry.remote?.catalogTimedOut ? MODEL_CATALOG_TIMEOUT : '';
    this.host.update({ ...(entry.remote ? { models: entry.remote.models } : {}),
      agentSpeed: this.agentRoute && agent ? { threadId: this.agentRoute,
        value: agent.pending.speed ?? agent.remote?.settings.speed,
        busy: Boolean(agent.saving || agent.reading || agent.pending.speed), error: agent.failed } : undefined,
      settings: { ...(entry.remote?.settings ?? DEFAULT_COMPOSER), ...entry.pending },
      settingsBusy: Boolean(entry.remote?.syncing || entry.reading || entry.saving || entry.failed || entry.readFailed
        || entry.catalogUnavailable || Object.keys(entry.pending).length || (this.scoped && !entry.remote)),
      settingsError: entry.failed || warning || (entry.catalogUnavailable ? MODEL_CATALOG_ERROR : '') });
  }

  receive(snapshot: ComposerSnapshot) {
    if (!snapshot || !Array.isArray(snapshot.models) || !snapshot.settings
      || !Number.isSafeInteger(snapshot.revision)) return;
    if (this.scoped && snapshot.threadId === undefined) return;
    if (!this.scoped && snapshot.threadId !== undefined) return;
    const id = this.scoped ? snapshot.threadId! : null;
    const entry = this.entry(id);
    if (snapshot.revision < (entry.remote?.revision ?? -1)) return;
    const wasSyncing = entry.remote?.syncing;
    entry.catalogUnavailable = !snapshot.models.length;
    // Older hosts may publish empty results as success. Keep the display, but wait for a valid catalog before saving.
    entry.remote = entry.catalogUnavailable && entry.remote?.models.length
      ? { ...snapshot, models: entry.remote.models, settings: entry.remote.settings } : snapshot;
    if (!entry.catalogUnavailable && !snapshot.syncing && entry.readFailed) {
      entry.failed = '';
      entry.readFailed = false;
    }
    if (id === this.scope() || id === this.agentRoute) this.show();
    if (!entry.catalogUnavailable && (wasSyncing || Object.keys(entry.pending).length)) {
      queueMicrotask(() => this.flush());
    }
  }

  async load(refresh = false, threadId = this.host.snapshot().selected?.id ?? null): Promise<void> {
    const entry = this.entry(this.scoped ? threadId : null);
    if (entry.reading) return entry.reading;
    const generation = this.generation;
    const revision = this.readRevision;
    const current = () => generation === this.generation && revision === this.readRevision;
    const reading = this.read(threadId, current, refresh).catch((error: unknown) => {
      if (!current()) return;
      entry.failed = errorMessage(error);
      entry.readFailed = true;
      if (!entry.remote?.catalogTimedOut) this.scheduleReadRetry();
      throw error;
    }).finally(() => {
      if (entry.reading === reading) entry.reading = undefined;
      if (current()) { this.show(); this.flush(); }
    });
    entry.reading = reading;
    this.show();
    return reading;
  }

  /** Supersede old reads without invalidating pending conversation settings writes. */
  refreshModels = (): Promise<void> => {
    if (!this.host.ready()) return Promise.resolve();
    this.readRevision++;
    for (const entry of this.entries.values()) entry.reading = undefined;
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    return this.load(true).finally(() => {
      if (this.agentRoute) this.selectAgentRoute(this.agentRoute);
    });
  };

  private async read(threadId: string | null, current: () => boolean, refresh: boolean) {
    const result = await this.host.request<ComposerModelsResponse>({
      operation: refresh ? 'modelsRefresh' : 'models', threadId });
    if (!current()) return;
    const wasScoped = this.scoped;
    if (result.composer) {
      if (result.composer.threadId !== undefined) {
        if (result.composer.threadId !== threadId) throw new Error('聊天设置尚未同步，请重试。');
        this.scoped = true;
        if (!this.speedByThread && result.composer.speedByThread) {
          this.speedByThread = true;
          if (this.agentRoute && threadId !== this.agentRoute) this.selectAgentRoute(this.agentRoute);
        }
      }
      this.receive(result.composer);
    } else {
      const selection = resolveModelSelection(result.data, this.host.snapshot().settings);
      this.receive({ models: result.data, revision: 0,
        settings: { ...this.host.snapshot().settings, ...selection } });
    }
    this.speedByThread ??= false;
    const entry = this.entry(this.scoped ? threadId : null);
    entry.failed = '';
    entry.readFailed = false;
    if (entry.catalogUnavailable && !entry.remote?.catalogTimedOut) this.scheduleReadRetry();
    // Navigation can finish before the initial host-capability response arrives.
    if (!wasScoped && this.scoped && threadId !== (this.host.snapshot().selected?.id ?? null)) void this.select();
  }

  select(inherit?: Pick<ComposerSettings, 'model' | 'effort' | 'access'>): Promise<void> {
    if (!this.scoped) return Promise.resolve();
    if (inherit) this.set({ model: inherit.model, effort: inherit.effort, access: inherit.access });
    this.show();
    return this.load().catch(() => { /* The settings panel displays the failed read and blocks sending. */ });
  }

  /** A proxied CLI may be visible while a different Codex thread stays attached in the background. */
  selectAgentRoute = (id?: string) => {
    this.agentRoute = id;
    if (!id) return;
    if (!this.host.ready()) return this.show();
    if (!this.speedByThread) return;
    void this.load(false, id).catch(() => { /* Never fall back to a different conversation's speed. */ });
  };

  setAgentSpeed = (id: string, speed: RequestSpeed) => {
    const entry = this.entry(id);
    if (id !== this.agentRoute || !entry.remote?.speedByThread) return;
    entry.pending.speed = speed;
    entry.pendingThreadSpeed = true;
    entry.failed = '';
    this.show();
    if (entry.readFailed || entry.catalogUnavailable) return this.selectAgentRoute(id);
    this.flush();
  };

  set(input: Partial<ComposerSettings>) {
    const patch = composerPatch(input);
    if (!Object.keys(patch).length) return;
    const state = this.host.snapshot();
    if (patch.model && patch.model !== state.settings.model) {
      patch.effort = resolveModelSelection(state.models, { model: patch.model, effort: patch.effort ?? '' }).effort;
    }
    const entry = this.entry(this.scope());
    if (patch.speed && !entry.pending.speed) entry.pendingThreadSpeed = entry.remote?.speedByThread;
    entry.pending = { ...entry.pending, ...patch };
    entry.failed = '';
    this.show();
    if (entry.catalogUnavailable) {
      void this.load().catch(() => { /* The failed read is shown by the settings panel. */ });
      return;
    }
    this.flush();
  }

  flush() {
    for (const [id, entry] of this.entries) {
      if (!entry.failed && !entry.readFailed) void this.save(id);
    }
  }

  private async save(id: string | null): Promise<void> {
    const entry = this.entry(id);
    if (entry.saving) return entry.saving;
    if (!this.host.ready() || entry.reading || entry.remote?.syncing || entry.catalogUnavailable
      || !Object.keys(entry.pending).length) return;
    // A reconnected computer may still have a global speed. Never replay a thread edit as a global one.
    if (entry.pending.speed && entry.pendingThreadSpeed && !this.speedByThread) {
      if (this.speedByThread === false) {
        entry.failed = 'client.composer.updateTheDesktopAppBeforeChangingTheSpeedMode';
        if (id === this.scope() || id === this.agentRoute) this.show();
      }
      return;
    }
    const generation = this.generation;
    const patch = { ...entry.pending };
    const saving = this.write({ id, patch, generation }).catch((error: unknown) => {
      if (generation === this.generation) entry.failed = errorMessage(error);
    }).finally(() => {
      if (entry.saving === saving) entry.saving = undefined;
      if (generation === this.generation) this.show();
      if (!entry.failed) this.flush();
    });
    entry.saving = saving;
    if (id === this.scope() || id === this.agentRoute) this.show();
    return saving;
  }

  private async write({ id, patch, generation }: {
    id: string | null; patch: Partial<ComposerSettings>; generation: number;
  }) {
    const snapshot = await this.host.request<ComposerSnapshot>({ operation: 'composerSet', settings: patch,
      ...(this.scoped ? { threadId: id } : {}) });
    if (generation !== this.generation) return;
    if (!snapshot?.settings || !Array.isArray(snapshot.models) || !snapshot.models.length
      || !Number.isSafeInteger(snapshot.revision)
      || (this.scoped && snapshot.threadId !== id)) throw new Error('电脑尚未确认设置，请重试。');
    const entry = this.entry(id);
    for (const field of COMPOSER_FIELDS) {
      if (patch[field] !== undefined && entry.pending[field] === patch[field]) delete entry.pending[field];
    }
    this.receive(snapshot);
  }

  /** Save a phone-created thread before its first turn; PC navigation can then restore the same choice. */
  async created(threadId: string, settings: ComposerSettings) {
    if (!this.scoped) return;
    const entry = this.entry(threadId);
    entry.remote = { threadId, settings, models: this.host.snapshot().models, revision: -1 };
    entry.pending = { model: settings.model, effort: settings.effort, access: settings.access,
      ...(this.speedByThread && settings.speed && { speed: settings.speed }) };
    entry.pendingThreadSpeed = !!entry.pending.speed;
    await this.save(threadId);
    if (Object.keys(entry.pending).length) throw new Error(entry.failed || SAVE_ERROR);
  }

  private scheduleReadRetry() {
    if (this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      if (!this.host.ready()) return;
      for (const id of [this.scope(), this.agentRoute]) {
        if (id === undefined) continue;
        const entry = this.entry(id);
        if (entry.remote?.catalogTimedOut || (!entry.readFailed && !entry.catalogUnavailable)) continue;
        void this.load(false, id).catch(() => undefined);
      }
    }, MODEL_RETRY_MS);
  }

  retry() {
    const entry = this.entry(this.scope());
    if (entry.readFailed || entry.catalogUnavailable) {
      this.scheduleReadRetry();
      return;
    }
    for (const item of this.entries.values()) {
      if (!item.readFailed) item.failed = '';
    }
    this.flush();
  }
}
