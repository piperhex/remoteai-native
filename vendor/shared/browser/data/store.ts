import { isBrowserRecord, MAX_DATA_BYTES, MAX_PASSWORDS, mergeBrowserData, readBrowserDocument,
  type BrowserDocument, type BrowserEdits, type BrowserRecord, type Visit } from './model';
import type { BrowserDataChannel } from './channel';
import { syncableRecord, withLocalHistory } from './retention';

const RETRY_MS = 5_000;
const MAX_VISIT_RETRY_MS = 5 * 60_000;

export type BrowserStorage = Pick<Storage, 'getItem' | 'setItem'>;
export type DataStatus = 'local' | 'syncing' | 'synced' | 'offline' | 'storage-error' | 'conflict' | 'capacity';
interface Snapshot { entries: BrowserRecord[]; status: DataStatus; hydrated: boolean }

/** Compare-and-swap plus durable pending edits prevents offline devices resurrecting deleted records. */
export class BrowserDataStore {
  private remote: BrowserDocument = { revision: 0, entries: [] };
  private pending: BrowserEdits = {};
  private conflict?: BrowserDocument;
  private state: Snapshot = { entries: [], status: 'local', hydrated: false };
  private listeners = new Set<() => void>();
  private running = false;
  private busy = false;
  private again = false;
  private generation = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private visitRetryMs = RETRY_MS;
  private key: string;
  constructor(scope: string, private storage?: BrowserStorage, private channel?: BrowserDataChannel) {
    this.key = `remoteai:browser-data:${scope}`;
    try {
      const saved = JSON.parse(storage?.getItem(this.key) ?? 'null');
      this.remote = readBrowserDocument(saved?.document) ?? this.remote;
      this.conflict = readBrowserDocument(saved?.conflict);
      if (saved?.pending && typeof saved.pending === 'object') {
        for (const [id, entry] of Object.entries(saved.pending)) {
          if (/^[\w-]{1,80}$/.test(id) && (entry === null || isBrowserRecord(entry) && entry.id === id)) {
            this.pending[id] = entry;
          }
        }
      }
      this.state = { entries: mergeBrowserData(this.remote.entries, this.pending),
        status: this.conflict ? 'conflict' : channel ? 'offline' : 'local', hydrated: !channel };
    } catch { this.state.status = 'storage-error'; }
  }
  snapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  start = () => {
    this.running = true;
    const generation = ++this.generation;
    const stop = this.channel?.subscribe(document => {
      // A peer's save already carries the full document. Keep our own retry schedule so
      // two devices waiting for the server clock cannot trigger uploads on each other.
      if (document) {
        const bootstrap = !this.state.hydrated;
        this.accept(document);
        if (bootstrap && this.state.status !== 'conflict') {
          this.state = { ...this.state, hydrated: true };
          this.refresh();
        }
        return;
      }
      this.state = { ...this.state, hydrated: false };
      this.refresh();
    });
    this.refresh();
    return () => {
      if (generation !== this.generation) return;
      this.running = false; this.generation++; clearTimeout(this.timer); stop?.();
    };
  };
  edit = (edits: BrowserEdits) => {
    if (Object.entries(edits).some(([id, entry]) => entry !== null && (!isBrowserRecord(entry) || entry.id !== id))) {
      throw new Error('browser-data-invalid');
    }
    const pending = { ...this.pending, ...edits }, entries = mergeBrowserData(this.remote.entries, pending);
    if (entries.filter(entry => entry.kind === 'password').length > MAX_PASSWORDS
      || new TextEncoder().encode(JSON.stringify(entries)).length > MAX_DATA_BYTES) {
      this.status('capacity'); throw new Error('browser-data-capacity');
    }
    this.pending = pending;
    this.state = { ...this.state, entries, status: this.conflict ? 'conflict' : this.channel ? 'syncing' : 'local' };
    if (!this.channel) { this.remote = { revision: 0, entries }; this.pending = {}; }
    if (!this.publish()) throw new Error('browser-data-storage');
    this.refresh();
  };
  visit = (entry: Visit) => this.edit({ [entry.id]: entry });
  remove = (ids: string[]) => this.edit(Object.fromEntries(ids.map(id => [id, null])));
  conflictingVault = () => this.conflict;
  resolveVaultConflict = (document: BrowserDocument, encrypted: BrowserEdits) => {
    if (this.conflict !== document) throw new Error('vault-changed');
    const pending = { ...this.pending, ...encrypted }; delete pending.vault;
    this.remote = withLocalHistory(document, this.state.entries); this.conflict = undefined; this.pending = pending;
    this.state = { entries: mergeBrowserData(this.remote.entries, pending), status: 'syncing', hydrated: true };
    if (!this.publish()) throw new Error('browser-data-storage');
    this.refresh();
  };
  private accept(document: BrowserDocument) {
    if (document.revision < this.remote.revision) return;
    const localVault = this.pending.vault, remoteVault = document.entries.find(entry => entry.kind === 'vault');
    if (localVault?.kind === 'vault' && remoteVault?.kind === 'vault' && localVault.salt !== remoteVault.salt) {
      // Preserve the local encrypted edits; never silently overwrite another device's newly created vault.
      this.conflict = withLocalHistory(document, this.state.entries); this.status('conflict'); return;
    }
    this.remote = withLocalHistory(document, this.state.entries);
    this.state = { ...this.state, entries: mergeBrowserData(this.remote.entries, this.pending) };
    this.publish();
  }
  refresh = () => {
    if (!this.running || !this.channel || this.state.status === 'conflict') return;
    if (this.busy) { this.again = true; return; }
    clearTimeout(this.timer);
    if (!this.channel.available) { this.status('offline'); return; }
    void this.synchronize();
  };
  private async synchronize() {
    const channel = this.channel!, generation = this.generation;
    const current = () => this.running && generation === this.generation && this.state.status !== 'conflict';
    let filteredVisits = false;
    this.busy = true; this.again = false; this.status('syncing');
    try {
      if (!this.state.hydrated) {
        const reply = await channel.exchange();
        if (!current()) return;
        this.accept(reply.document);
        this.state = { ...this.state, hydrated: true };
      }
      if (!current()) return;
      const document = this.pendingDocument();
      if (document) {
        const sent = this.pending;
        const reply = await channel.exchange(document);
        if (!current()) return;
        if (reply.accepted) filteredVisits = this.acknowledge(sent, document, reply.document);
        else this.again = true;
        this.accept(reply.document);
      }
      if (current()) this.status(Object.keys(this.pending).length ? 'syncing' : 'synced');
    } catch { if (current()) this.status('offline'); }
    finally {
      this.busy = false;
      const delay = filteredVisits ? this.visitRetryMs : RETRY_MS;
      this.visitRetryMs = filteredVisits ? Math.min(delay * 2, MAX_VISIT_RETRY_MS) : RETRY_MS;
      // Retry pending writes only. A failed read resumes on channel readiness or a pushed document.
      if (current() && (this.again || (this.state.hydrated && Object.keys(this.pending).length))) {
        this.timer = setTimeout(this.refresh, this.again ? 0 : delay);
      }
    }
  }
  private acknowledge(sent: BrowserEdits, submitted: BrowserDocument, saved: BrowserDocument) {
    // A server clock just behind ours can filter a new visit even when it accepts the revision.
    // Only retry submitted additions. Older local history, evicted entries and deletions stay out.
    const missing = new Set(submitted.entries.filter(entry => entry.kind === 'visit').map(entry => entry.id));
    for (const entry of saved.entries) missing.delete(entry.id);
    const remaining = { ...this.pending };
    let filtered = false;
    for (const [id, entry] of Object.entries(sent)) {
      if (remaining[id] !== entry) continue;
      if (missing.has(id)) filtered = true;
      else delete remaining[id];
    }
    this.pending = remaining;
    return filtered;
  }
  private pendingDocument(): BrowserDocument | undefined {
    if (!Object.keys(this.pending).length) return;
    const now = Date.now();
    const entries = this.state.entries.filter(entry => syncableRecord(entry, now));
    const previous = new Set(this.remote.entries.filter(entry => syncableRecord(entry, now)));
    if (entries.length === previous.size && entries.every(entry => previous.has(entry))) {
      this.remote = { ...this.remote, entries: this.state.entries };
      this.pending = {};
      return;
    }
    return { revision: this.remote.revision, entries };
  }
  private status(status: DataStatus) { this.state = { ...this.state, status }; this.publish(); }
  private publish() {
    let saved = true;
    try { this.storage?.setItem(this.key, JSON.stringify({ document: this.remote, pending: this.pending,
      ...(this.conflict ? { conflict: this.conflict } : {}) })); }
    catch { saved = false; this.state = { ...this.state, status: 'storage-error' }; }
    this.listeners.forEach(listener => listener());
    return saved;
  }
}
