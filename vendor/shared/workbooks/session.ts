import type { WorkbookData, WorkbookInfo, WorkbookIssue, WorkbookStore } from './model';
import { isPackage, maxWorkbookBytes } from './model';
import type { EditorCommand, EditorEvent, EditorSnapshot, WorkbookInput } from './protocol';
import { isRecent } from './recent';

export interface SessionHost {
  store: WorkbookStore;
  send(command: EditorCommand): void;
  changed(info: WorkbookInfo): void;
  issue(issue?: WorkbookIssue): void;
  copy(name: string): WorkbookInfo;
}

type Completion = { id: number; done: (success: boolean) => void };
const flushTimeout = 45_000;

/** Owns the acknowledgement boundary for one file. Writes are serialized even if the store is slow. */
export class FileSession {
  private sequence = 0;
  private completion?: Completion;
  private pending?: Promise<boolean>;
  private writes = Promise.resolve();
  private persisted: number;
  private revision = 0;
  private backupRevision = 0;
  private bytes?: Uint8Array;
  ready = false;
  saving = false;
  editing = false;
  info: WorkbookInfo;

  constructor(readonly key: string, data: Partial<WorkbookData> & { info: WorkbookInfo }, private host: SessionHost) {
    this.info = data.info;
    this.bytes = data.bytes;
    this.persisted = this.info.version ? 0 : -1;
  }

  get input(): WorkbookInput {
    const { name, sheet } = this.info;
    return { type: 'open', key: this.key, bytes: this.bytes, name: name + '.xlsx',
      sheet: this.info.version ? sheet : undefined, preview: isRecent(this.info.id) ? 'recent' : undefined };
  }

  // A failed disk write can still be exported. Never present an earlier revision as the latest edit.
  get backup() { return this.backupRevision === this.revision && !this.editing ? this.bytes : undefined; }

  rename(info: WorkbookInfo) {
    this.info = info;
    this.host.send({ type: 'rename', key: this.key, name: info.name + '.xlsx' });
  }

  receive(event: Exclude<EditorEvent, { type: 'ready' | 'action' }>) {
    if (event.key !== this.key) return;
    if (isRecent(this.info.id)) {
      if (event.type === 'opened') this.ready = true;
      return;
    }
    if (event.type === 'opened') {
      this.ready = true;
      this.info.sheet = event.sheet;
      if (this.bytes && !this.info.version) {
        this.enqueue({ ...event, type: 'snapshot', bytes: this.bytes, revision: 0 });
      } else if (this.bytes && this.info.version) {
        // Opening a verified local package (including one fetched from a peer) needs no new write.
        this.host.send({ type: 'saved', key: this.key, revision: 0 });
      }
    }
    if (event.type === 'draft') this.editing = event.editing;
    if (event.type === 'dirty') {
      this.revision++;
      this.saving = true;
    }
    if (event.type === 'snapshot') this.enqueue(event);
    if (event.type === 'failed') {
      if (event.reason === 'saveFailed') this.saving = true;
      this.host.issue(event.reason);
      this.finish(event.request, false);
    }
  }

  private enqueue(snapshot: EditorSnapshot) {
    this.saving = true;
    this.writes = this.writes.then(() => this.persist(snapshot)).catch(() => {
      this.saving = true;
      this.host.issue('saveFailed');
      this.finish(snapshot.request, false);
    });
  }

  private async persist(snapshot: EditorSnapshot) {
    const { revision, request, sheet } = snapshot;
    // An untouched import is already serialized. Reuse that exact payload when retrying
    // an initial failed insert, even though the editor has no dirty revision to send.
    const bytes = snapshot.bytes ?? (this.backupRevision === revision ? this.bytes : undefined);
    const changed = revision > this.persisted;
    if (changed && bytes) {
      if (!isPackage(bytes)) throw new Error('invalid');
      this.bytes = bytes;
      this.backupRevision = revision;
      if (bytes.length > maxWorkbookBytes) throw new Error('tooLarge');
      const info = { ...this.info, sheet, updated: Date.now(), version: this.info.version + 1 };
      await this.write(info, bytes);
      this.persisted = revision;
    }
    if (this.persisted < revision) throw new Error('missing');
    this.host.send({ type: 'saved', key: this.key, revision });
    this.saving = this.persisted < this.revision;
    if (changed) this.host.changed(this.info);
    if (request !== undefined && this.completion?.id === request && (this.saving || this.editing)) {
      // A final input may have landed during an asynchronous write. Drain it before switching.
      this.host.send({ type: 'flush', key: this.key, request });
      return;
    }
    this.finish(request, true);
  }

  private async write(info: WorkbookInfo, bytes: Uint8Array) {
    if (await this.host.store.write(info, bytes)) {
      this.info = info;
      this.host.issue();
      return;
    }
    const copy = { ...this.host.copy(info.name), sheet: info.sheet, version: 1 };
    if (!await this.host.store.write(copy, bytes)) throw new Error('conflict');
    this.rename(copy);
    this.host.issue('conflict');
  }

  private finish(request: number | undefined, ok: boolean) {
    if (!this.completion || this.completion.id !== request) return;
    this.completion.done(ok);
    this.completion = undefined;
  }

  /** An explicit request commits the current draft, then waits for the exact snapshot to reach disk. */
  flush() {
    if (!this.ready) return Promise.resolve(false);
    if (isRecent(this.info.id)) return Promise.resolve(true);
    if (this.pending) return this.pending;
    const id = ++this.sequence;
    this.pending = new Promise<boolean>(resolve => {
      const timer = setTimeout(() => {
        this.host.issue('saveFailed');
        this.finish(id, false);
      }, flushTimeout);
      this.completion = { id, done: ok => { clearTimeout(timer); resolve(ok); } };
      this.host.send({ type: 'flush', key: this.key, request: id });
    }).finally(() => { this.pending = undefined; });
    return this.pending;
  }
}
