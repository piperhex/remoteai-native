import { DirectoryReplica } from '../../chat/directory/replica';
import { DirectoryIcons, DIRECTORY_ICON_PREFIX } from '../../chat/directory/icons';
import { DirectoryWriter, readDirectoryValue, type DirectoryStorage } from '../../chat/directory/storage';
import { directoryScope, projectDirectory, validChatDirectoryEntry,
  type ChatDirectoryEntry, type DirectoryQuery } from '../../chat/directory/documents';
import { DIRECTORY_OPERATION, sameDirectory, type DirectoryBatch, type DirectoryEvent,
  type DirectoryReply, type DirectorySnapshot } from '../../chat/directory/protocol';
import { CONNECTION_ERRORS } from '../connectionErrors';
import { continueProjectIndex, type ProjectPage } from '../../chat/directory/projects';

type Projection = ReturnType<typeof projectDirectory>;
interface Context {
  request: <T>(body: object) => Promise<T>;
  apply: (query: DirectoryQuery, projection: Projection) => void;
  failed: () => void;
}
interface View {
  replica: DirectoryReplica<ChatDirectoryEntry>;
  query: DirectoryQuery;
  pending?: Promise<Projection>;
  cancelContinuation?: () => void;
  invalidated?: boolean;
  buffered: DirectoryBatch<ChatDirectoryEntry>[];
  projected?: { snapshot: DirectorySnapshot<ChatDirectoryEntry>; icons: number; value: Projection };
}
const MAX_CACHED_VIEWS = 8;

export class RemoteDirectory {
  phoneId?: string;
  private listeners = new Set<(query: DirectoryQuery, projection: Projection) => void>();
  subscribe = (listener: (query: DirectoryQuery, projection: Projection) => void) => {
    this.listeners.add(listener); return () => { this.listeners.delete(listener); };
  };
  enabled = false;
  projects = false;
  compact = false;
  private views = new Map<string, View>();
  private icons = new DirectoryIcons();
  private iconRequests = new Map<string, Promise<void>>();
  private iconSlots = [Promise.resolve(), Promise.resolve()];
  private store?: DirectoryStorage;
  private writer?: DirectoryWriter;
  private generation = 0;
  private restored?: Promise<void>;
  constructor(private readonly context: Context) {}

  set storage(store: DirectoryStorage | undefined) {
    this.disconnect(); this.views.clear(); this.icons = new DirectoryIcons(); this.restored = undefined;
    this.store = store;
    this.writer = store ? new DirectoryWriter(store, this.context.failed) : undefined;
  }
  flush = () => this.writer?.flush() ?? Promise.resolve();
  disconnect() {
    this.generation++;
    this.iconRequests.clear();
    this.iconSlots = [Promise.resolve(), Promise.resolve()];
    for (const view of this.views.values()) {
      view.cancelContinuation?.();
      view.pending = undefined;
      view.buffered.length = 0;
      view.invalidated = false;
    }
  }

  async cached(archived: boolean) {
    const generation = this.generation;
    this.restored ??= this.restore();
    await this.restored;
    const view = this.views.get(directoryScope({ archived, search: '', projects: true, phoneId: this.phoneId }));
    if (generation === this.generation && view?.replica.snapshot) this.publish(view, false);
  }

  async read(query: DirectoryQuery, more = false, force = false, projectPage?: ProjectPage): Promise<Projection> {
    if (this.phoneId) query = { ...query, phoneId: this.phoneId };
    const generation = this.generation;
    this.restored ??= this.restore();
    await this.restored;
    if (generation !== this.generation) throw new Error(CONNECTION_ERRORS.interrupted);
    const scope = directoryScope(query);
    let view = this.views.get(scope);
    if (!view) {
      view = { query, replica: new DirectoryReplica(), buffered: [] };
      if (this.views.size >= MAX_CACHED_VIEWS) {
        const old = [...this.views].find(([, item]) => !item.query.projects && !item.pending);
        this.views.delete(old?.[0] ?? this.views.keys().next().value!);
      }
      this.views.set(scope, view);
    }
    if (view.pending) {
      if (!query.projects || !(more || force)) return view.pending;
      await view.pending;
      if (generation !== this.generation) throw new Error(CONNECTION_ERRORS.interrupted);
      return this.read(query, more, force, projectPage);
    }
    const previous = view.replica.snapshot;
    const pending = this.synchronize(view, { more, force, generation, projectPage }).finally(() => {
      if (view!.pending === pending) view!.pending = undefined;
      if (view!.invalidated && generation === this.generation) {
        view!.invalidated = false;
        void this.read(view!.query).catch(this.context.failed);
      }
    });
    view.pending = pending;
    const projection = await pending;
    const next = projection.cursor;
    const replaced = previous?.checkpoint.stream !== view.replica.snapshot?.checkpoint.stream;
    if (query.projects && !projection.listFallback && next
      && (!more || replaced || view.replica.snapshot !== previous && !projectPage)) {
      view.cancelContinuation?.();
      view.cancelContinuation = continueProjectIndex(() => generation === this.generation
        && this.views.get(scope) === view && view.projected?.value.cursor === next,
      () => this.read(query, true), this.context.failed);
    }
    return projection;
  }

  private async synchronize(view: View, options: {
    more: boolean; force: boolean; generation: number; projectPage?: ProjectPage;
  }): Promise<Projection> {
    const { more, force, generation } = options;
    let checkpoint = view.replica.snapshot?.checkpoint;
    const base = { operation: DIRECTORY_OPERATION, query: view.query,
      ...(view.query.projects && this.compact ? { compact: true } : {}) };
    let reply = await this.context.request<DirectoryReply<ChatDirectoryEntry>>({ ...base,
      ...(options.projectPage && checkpoint ? { projectPage: options.projectPage } : {}),
      action: more && checkpoint ? 'page' : 'sync', checkpoint, ...(force ? { force: true } : {}) });
    if (generation !== this.generation) throw new Error(CONNECTION_ERRORS.interrupted);
    if (reply.kind === 'resetRequired') {
      view.replica = new DirectoryReplica(); view.buffered = []; checkpoint = undefined;
      reply = await this.context.request<DirectoryReply<ChatDirectoryEntry>>({ ...base, action: 'sync' });
    }
    if (generation !== this.generation) throw new Error(CONNECTION_ERRORS.interrupted);
    if (view.replica.apply(reply) === 'resetRequired') throw new Error(CONNECTION_ERRORS.invalid);
    if (!checkpoint || reply.kind === 'snapshot') {
      if (view.query.projects) this.publish(view);
      // Register the stream, then cover the snapshot/registration interval up to a definite high-water.
      const tail = await this.context.request<DirectoryReply<ChatDirectoryEntry>>({ operation: DIRECTORY_OPERATION,
        action: 'sync', query: view.query, checkpoint: view.replica.snapshot!.checkpoint });
      if (generation !== this.generation) throw new Error(CONNECTION_ERRORS.interrupted);
      if (view.replica.apply(tail) === 'resetRequired') throw new Error(CONNECTION_ERRORS.interrupted);
      if (options.projectPage && !view.projected?.value.listFallback) {
        const page = await this.context.request<DirectoryReply<ChatDirectoryEntry>>({ ...base, action: 'page',
          checkpoint: view.replica.snapshot!.checkpoint, projectPage: options.projectPage });
        if (generation !== this.generation || view.replica.apply(page) === 'resetRequired') {
          throw new Error(CONNECTION_ERRORS.interrupted);
        }
      }
    }
    if (!view.query.projects) await this.loadIcons(view);
    if (generation !== this.generation) throw new Error(CONNECTION_ERRORS.interrupted);
    const buffered = view.buffered.splice(0).sort((a, b) => a.checkpoint.revision - b.checkpoint.revision);
    for (const batch of buffered) {
      if (!sameDirectory(batch.checkpoint, view.replica.snapshot!.checkpoint)) continue;
      if (view.replica.apply(batch) === 'resetRequired') throw new Error(CONNECTION_ERRORS.interrupted);
    }
    const result = this.publish(view);
    if (view.query.projects) this.deferIcons(view);
    return result;
  }

  receive(batch: DirectoryEvent<ChatDirectoryEntry>) {
    if (!this.enabled || !batch?.checkpoint) return;
    const view = this.views.get(batch.checkpoint.scope);
    if (!view) return;
    if (batch.kind === 'resetRequired') {
      if (view.pending) { view.invalidated = true; return; }
      void this.read(view.query).catch(this.context.failed); return;
    }
    if (view.pending) { view.buffered.push(batch); return; }
    const result = view.replica.apply(batch);
    if (result === 'duplicate') return;
    if (result === 'resetRequired') {
      void this.read(view.query).catch(this.context.failed);
      return;
    }
    this.publish(view);
    this.deferIcons(view);
  }

  private deferIcons(view: View) {
    const generation = this.generation;
    const before = this.icons.revision;
    void this.loadIcons(view).then(() => {
      if (generation === this.generation && this.icons.revision !== before
        && this.views.get(directoryScope(view.query)) === view && view.replica.snapshot) this.publish(view);
    }).catch(this.context.failed);
  }

  private publish(view: View, persist = true) {
    const snapshot = view.replica.snapshot!;
    if (view.projected?.snapshot === snapshot && view.projected.icons === this.icons.revision) {
      this.context.apply(view.query, view.projected.value);
      return view.projected.value;
    }
    const projected = projectDirectory(snapshot.entries, this.icons.get);
    view.projected = { snapshot, icons: this.icons.revision, value: projected };
    this.context.apply(view.query, projected);
    this.listeners.forEach(listener => listener(view.query, projected));
    if (persist) this.save();
    return projected;
  }

  private async loadIcons(view: View) {
    const generation = this.generation;
    const references = view.replica.snapshot!.entries.flatMap(entry => entry.kind === 'group'
      && entry.value.icon?.startsWith(DIRECTORY_ICON_PREFIX) ? [entry.value.icon] : []);
    await Promise.all([...new Set(references)].filter(reference => !this.icons.get(reference)).map(reference => {
      let pending = this.iconRequests.get(reference);
      if (!pending) {
        const slot = this.iconSlots.shift()!;
        pending = slot.then(async () => {
          if (generation !== this.generation || this.icons.get(reference)) return;
          const result = await this.context.request<{ source?: string }>({
            operation: DIRECTORY_OPERATION, action: 'icon', reference,
          });
          if (generation === this.generation && result.source) this.icons.put(reference, result.source);
        }).finally(() => {
          if (this.iconRequests.get(reference) === pending) this.iconRequests.delete(reference);
        });
        this.iconSlots.push(pending.catch(() => undefined));
        this.iconRequests.set(reference, pending);
      }
      return pending;
    }));
  }

  private save() {
    this.writer?.write('codex', { views: [...this.views.values()].filter(view => view.replica.snapshot)
      .map(view => ({ query: view.query, snapshot: view.replica.snapshot })), icons: this.icons.export() });
  }

  private async restore() {
    if (!this.store) return;
    const generation = this.generation;
    try {
      const raw = await this.store.read('codex');
      if (generation !== this.generation) return;
      if (!raw) return;
      const saved = readDirectoryValue<{ views: { query: DirectoryQuery;
        snapshot: DirectorySnapshot<ChatDirectoryEntry> }[]; icons: Record<string, string> }>(raw);
      if (!saved || !Array.isArray(saved.views) || saved.views.length > MAX_CACHED_VIEWS) return;
      for (const { query, snapshot } of saved.views) {
        if (query.phoneId !== this.phoneId) continue;
        const replica = new DirectoryReplica<ChatDirectoryEntry>();
        if (!replica.restore(snapshot, validChatDirectoryEntry) || snapshot.checkpoint.scope !== directoryScope(query)
          || !snapshot.entries.some(entry => entry.kind === 'page')) continue;
        this.views.set(snapshot.checkpoint.scope, { query, replica, buffered: [] });
      }
      for (const [reference, source] of Object.entries(saved.icons ?? {})) {
        if (typeof source === 'string') this.icons.put(reference, source);
      }
    } catch { this.context.failed(); }
  }
}
