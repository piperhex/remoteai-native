import { DirectoryReplica } from '../chat/directory/replica';
import { DirectoryWriter, readDirectoryValue } from '../chat/directory/storage';
import { sameDirectory, type DirectoryReply, type DirectorySnapshot } from '../chat/directory/protocol';
import { cliKey, cliDirectoryScope } from './summary';
import { continueProjectIndex, isProjectEntry, type ProjectPage, type ProjectEntry } from '../chat/directory/projects';
import type { CliChange, CliDirectoryEntry, CliSession, CliTransport, ExternalEngine } from './types';

interface Query { phoneId?: string; engine: ExternalEngine; archived: boolean; search: string; projects?: boolean }
interface View { query: Query; replica: DirectoryReplica<CliDirectoryEntry>;
  cancelContinuation?: () => void;
  projected?: { snapshot: DirectorySnapshot<CliDirectoryEntry>; sessions: CliSession[];
    more: boolean; projects?: ProjectEntry[] };
  pending?: Promise<void>; buffered: NonNullable<CliChange['batch']>[] }

export class CliListDirectory {
  private views = new Map<string, View>();
  private writer?: DirectoryWriter;
  private restored?: Promise<void>;
  private generation = 0;
  constructor(private readonly context: { transport: CliTransport;
    apply: (query: Query, sessions: CliSession[], more: boolean, projects?: ProjectEntry[]) => void;
    failed: (error: unknown) => void }) {
    if (context.transport.directoryStorage) this.writer = new DirectoryWriter(context.transport.directoryStorage,
      () => context.failed(new Error('client.cliGui.requestFailed')));
  }
  disconnect() {
    this.generation++;
    for (const view of this.views.values()) {
      view.cancelContinuation?.();
      view.pending = undefined;
      view.buffered.length = 0;
    }
  }

  async read(query: Query, more = false, projectPage?: ProjectPage): Promise<void> {
    if (this.context.transport.phoneId) query = { ...query, phoneId: this.context.transport.phoneId };
    const generation = this.generation;
    this.restored ??= this.restore(); await this.restored;
    if (generation !== this.generation) return;
    const scope = cliDirectoryScope(query);
    let view = this.views.get(scope);
    if (!view) {
      view = { query, replica: new DirectoryReplica(), buffered: [] };
      if (this.views.size >= 8) {
        const old = [...this.views].find(([, item]) => !item.query.projects && !item.pending);
        this.views.delete(old?.[0] ?? this.views.keys().next().value!);
      }
      this.views.set(scope, view);
    }
    if (view.pending) {
      if (!query.projects || !more) return view.pending;
      await view.pending;
      if (generation === this.generation) return this.read(query, more, projectPage);
      return;
    }
    if (query.projects && !more && view.replica.snapshot) this.publish(view, false);
    const previous = view.replica.snapshot;
    const pending = this.synchronize(view, more, projectPage).finally(() => {
      if (view!.pending === pending) view!.pending = undefined;
    });
    view.pending = pending;
    await pending;
    const page = view.replica.snapshot?.entries.find(entry => entry.kind === 'page');
    const replaced = previous?.checkpoint.stream !== view.replica.snapshot?.checkpoint.stream;
    if (query.projects && page?.kind === 'page' && page.cursor
      && (!more || replaced || !projectPage && previous !== view.replica.snapshot)) {
      view.cancelContinuation?.();
      view.cancelContinuation = continueProjectIndex(() => generation === this.generation
        && this.views.get(scope) === view && !!view.replica.snapshot?.entries.includes(page),
      () => this.read(query, true), this.context.failed);
    }
  }

  private async synchronize(view: View, more: boolean, projectPage?: ProjectPage) {
    const generation = this.generation;
    let checkpoint = view.replica.snapshot?.checkpoint;
    const request = () => this.context.transport.request<DirectoryReply<CliDirectoryEntry>>({
      action: 'syncList', ...view.query, more: more && !!checkpoint, checkpoint,
      ...(view.query.projects && this.context.transport.compactDirectory && { compact: true }),
      ...(projectPage && checkpoint && { projectPage }) });
    let result = await request();
    if (generation !== this.generation) return;
    if (result.kind === 'resetRequired') {
      checkpoint = undefined; view.replica = new DirectoryReplica(); view.buffered = [];
      result = await request();
    }
    if (generation !== this.generation) return;
    if (view.replica.apply(result) === 'resetRequired') throw new Error('client.cliGui.requestFailed');
    if (!checkpoint) {
      if (view.query.projects) this.publish(view);
      checkpoint = view.replica.snapshot!.checkpoint;
      const tail = await this.context.transport.request<DirectoryReply<CliDirectoryEntry>>({
        action: 'syncList', ...view.query, checkpoint });
      if (generation !== this.generation) return;
      if (view.replica.apply(tail) === 'resetRequired') throw new Error('client.cliGui.requestFailed');
      if (projectPage) {
        checkpoint = view.replica.snapshot!.checkpoint;
        const retry = await request();
        if (generation !== this.generation) return;
        if (view.replica.apply(retry) === 'resetRequired') throw new Error('client.cliGui.requestFailed');
      }
    }
    for (const batch of view.buffered.splice(0).sort((a, b) => a.checkpoint.revision - b.checkpoint.revision)) {
      if (!sameDirectory(batch.checkpoint, view.replica.snapshot!.checkpoint)) continue;
      if (view.replica.apply(batch) === 'resetRequired') throw new Error('client.cliGui.requestFailed');
    }
    this.publish(view);
  }

  receive(change: CliChange) {
    if (!change.batch) return;
    const view = this.views.get(change.batch.checkpoint.scope);
    if (!view) return;
    if (view.pending) { view.buffered.push(change.batch); return; }
    const applied = view.replica.apply(change.batch);
    if (applied === 'duplicate') return;
    if (applied === 'resetRequired') { void this.read(view.query).catch(this.context.failed); return; }
    this.publish(view);
  }

  private publish(view: View, persist = true) {
    const snapshot = view.replica.snapshot!;
    if (view.projected?.snapshot === snapshot) {
      const { sessions, more, projects } = view.projected;
      this.context.apply(view.query, sessions, more, projects);
      return;
    }
    const entries = snapshot.entries;
    const sessions = entries.flatMap(entry => entry.kind === 'session' ? [entry.value] : []);
    const page = entries.find(entry => entry.kind === 'page');
    const more = !view.query.projects && page?.kind === 'page' && !page.complete;
    const projects = view.query.projects ? entries.filter(isProjectEntry) : undefined;
    view.projected = { snapshot, sessions, more, projects };
    this.context.apply(view.query, sessions, more, projects);
    if (!persist) return;
    this.writer?.write('cli', [...this.views.values()].filter(entry => entry.replica.snapshot)
      .map(entry => ({ query: entry.query, snapshot: entry.replica.snapshot })));
  }

  private async restore() {
    try {
      const raw = await this.context.transport.directoryStorage?.read('cli');
      if (!raw) return;
      const saved = readDirectoryValue<{ query: Query; snapshot: DirectorySnapshot<CliDirectoryEntry> }[]>(raw);
      if (!Array.isArray(saved) || saved.length > 8) return;
      for (const { query, snapshot } of saved) {
        if (query.phoneId !== this.context.transport.phoneId) continue;
        const replica = new DirectoryReplica<CliDirectoryEntry>();
        const scope = cliDirectoryScope(query);
        if (!replica.restore(snapshot, validEntry) || !snapshot.entries.some(entry => entry.kind === 'page')
          || snapshot.checkpoint.scope !== scope) continue;
        this.views.set(snapshot.checkpoint.scope, { query, replica, buffered: [] });
      }
    } catch (error) { this.context.failed(error); }
  }
}

function validEntry(value: unknown): value is CliDirectoryEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as CliDirectoryEntry;
  if (entry.kind === 'project') return isProjectEntry(entry);
  if (entry.kind === 'page') return entry.key === '@page' && typeof entry.complete === 'boolean'
    && (entry.cursor === null || typeof entry.cursor === 'string');
  if (entry.kind !== 'session' || !entry.value) return false;
  const session = entry.value;
  return ['claude', 'gemini'].includes(session.engine) && typeof session.id === 'string'
    && entry.key === cliKey(session) && typeof session.title === 'string' && typeof session.cwd === 'string'
    && typeof session.archived === 'boolean' && typeof session.updatedAt === 'string' && Array.isArray(session.permissions);
}
