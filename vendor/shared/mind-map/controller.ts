import type { LoungeAttachmentManager } from '../lounge/attachmentManager';
import { cleanTree, fitsMapRequest, mapFiles, MiB, topics, type MapAssets, type MapFile, type MapReply,
  type MapSync, type MapTopic, type MapUpdate } from './model';
import { MapLimitCache } from './limits';
import { MapImages } from './images';
import { previewMime } from './thumbnail';
import { digest, receiveMapFile } from './transfer';
import { decodeBook, encodeBook, type MapBook } from './workbook';

interface Saved {
  revision: number; tree: MapTopic; dirty: boolean; replicas?: MapReply['replicas']; active?: string;
  name?: string; modified?: number; deleted?: boolean;
}
export interface MapOptions extends Partial<MapSync> {
  scope: string; device: string; root: string; assets: MapAssets; peers: LoungeAttachmentManager;
  fileId?: string;
  read: (key: string) => string | null; write: (key: string, text: string) => void;
}
export const legacyFile = 'main';
export function workbookKey(scope: string, id = legacyFile) {
  const prefix = 'remoteai.mind-map.v1:' + scope;
  return id === legacyFile ? prefix : prefix + ':file:' + id;
}
export class MapController {
  readonly images: MapImages;
  private saved: Saved;
  private readonly key: string;
  private readonly policy: MapLimitCache;
  private timer?: ReturnType<typeof setTimeout>;
  private flight?: Promise<void>;
  private queued?: { inventory: boolean };
  private transfers?: AbortController;
  private conflict?: MapReply;
  private unsaved = false;
  private stored = false;
  private attached?: MapTopic;
  private book?: MapBook;
  private listeners = new Set<() => void>();
  private view = { status: 'local', conflict: false, deletedConflict: false, have: [] as string[],
    replicas: {} as MapReply['replicas'], imageRefresh: 0 };
  constructor(readonly options: MapOptions) {
    this.key = workbookKey(options.scope, options.fileId);
    this.policy = new MapLimitCache(workbookKey(options.scope) + ':limits', options);
    this.images = new MapImages({
      assets: options.assets, peers: options.peers,
      limit: async () => { await this.policy.pending; return this.fileLimit; },
      received: hash => {
        if (this.view.have.includes(hash) || !mapFiles(this.tree).has(hash)) return;
        this.notify({ have: [...this.view.have, hash] });
        void this.sync();
      },
    });
    this.saved = { revision: 0, tree: { id: 'root', topic: options.root }, dirty: false };
    try {
      const raw = options.read(this.key);
      if (raw) {
        try {
          const cached: Saved = JSON.parse(raw);
          const tree = cleanTree(cached.tree);
          this.book = decodeBook(tree);
          this.saved = { ...cached, tree };
          this.stored = true;
        } catch {
          options.write(this.key + ':unreadable', raw);
          this.view.status = 'invalid';
        }
      }
    } catch {
      this.view.status = 'storage';
    }
    this.view.replicas = this.saved.replicas ?? {};
    if (this.saved.dirty && options.exchange) this.view.status = 'pending';
  }
  get tree() { return this.saved.tree; }
  get file() {
    const { revision, name, modified, deleted, dirty, active } = this.saved;
    return { revision, name, modified, deleted, dirty, active, stored: this.stored, id: this.options.fileId };
  }
  get coverSheet() {
    const sheets = this.book?.sheets;
    return sheets?.find(sheet => sheet.root.id === this.saved.active) ?? sheets?.[0];
  }
  get limits() { return this.policy.current; }
  get fileLimit() { return this.limits.mindMapAttachmentMaxMiB * MiB; }
  get editorDocument() {
    const data = this.book ? { book: this.book, active: this.saved.active } : { tree: this.tree };
    return this.attached === this.tree ? { ...data, attachment: true } : data;
  }
  topic(id: string) {
    if (!this.book) return topics(this.tree).find(topic => topic.id === id);
    for (const sheet of this.book.sheets) {
      const found = topics(sheet.root).find(topic => topic.id === id);
      if (found) return found;
    }
  }
  link(id: string) {
    return this.book?.sheets.flatMap(sheet => sheet.marks).find(mark => mark.id === id)?.link;
  }
  get state() { return this.view; }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private notify(patch: Partial<typeof this.view>) {
    if (this.unsaved) patch.status = 'saveError';
    this.view = { ...this.view, ...patch }; this.listeners.forEach(fn => fn());
  }
  private persist(next: Saved) {
    const book = next.tree === this.saved.tree ? this.book : decodeBook(next.tree);
    this.options.write(this.key, JSON.stringify(next));
    this.stored = true;
    this.saved = next;
    this.book = book;
  }
  activate(id: string) {
    if (id === this.saved.active || !this.book?.sheets.some(sheet => sheet.root.id === id)) return;
    this.persist({ ...this.saved, active: id });
  }
  editBook(book: unknown, active: string) {
    this.save(encodeBook(book, active), active);
  }
  edit(tree: MapTopic) {
    this.save(cleanTree(tree), this.saved.active);
  }
  createFile(name: string, tree = this.tree, publish = true, active?: string) {
    if (this.stored) throw new Error('client.mindMap.invalid');
    this.persist({ ...this.saved, name, modified: Date.now(), tree, active,
      dirty: publish && !!this.options.exchange });
  }
  private updateFile(name?: string) {
    if (!this.stored || this.saved.deleted || this.conflict || this.unsaved) throw new Error('client.mindMap.invalid');
    this.persist({ ...this.saved, name: name ?? this.saved.name, deleted: !name,
      dirty: !!this.options.exchange, modified: Date.now() });
  }
  changeFile(name?: string) {
    this.updateFile(name);
    clearTimeout(this.timer);
    this.notify({ status: this.options.exchange ? 'pending' : 'local' });
    return this.sync(false);
  }
  /** Another tab may have edited the file without changing its folder or its server revision. */
  matchesStorage() {
    const raw = this.options.read(this.key);
    if (!raw) return false;
    const stored: Saved = JSON.parse(raw);
    return stored.revision === this.saved.revision && stored.name === this.saved.name &&
      !!stored.deleted === !!this.saved.deleted && JSON.stringify(cleanTree(stored.tree)) === JSON.stringify(this.tree);
  }
  /** Persist tombstones for the whole branch before publishing any of them. */
  stageDeletion() {
    const saved = this.saved;
    this.updateFile();
    return {
      undo: () => this.persist(saved),
      publish: () => {
        clearTimeout(this.timer);
        this.notify({ status: this.options.exchange ? 'pending' : 'local' });
        void this.sync(false);
      },
    };
  }
  private save(tree: MapTopic, active?: string, attachment = false) {
    this.persist({ ...this.saved, tree, dirty: true, active, modified: Date.now() });
    this.attached = attachment ? tree : undefined;
    this.unsaved = false;
    this.notify({ status: this.options.exchange ? 'pending' : 'local' });
    clearTimeout(this.timer); this.timer = setTimeout(() => void this.sync(), 350);
  }
  private checkAttachment(hash: string, size: number) {
    if (size > this.fileLimit) throw new Error('client.mindMap.limit');
    const files = mapFiles(this.tree);
    if (!files.has(hash) && files.size >= this.limits.mindMapAttachmentLimit) {
      throw new Error('client.mindMap.attachmentLimit');
    }
  }
  async attach(id: string, file: Omit<MapFile,'hash'>, bytes: Uint8Array) {
    if (this.policy.pending) await this.policy.pending;
    if (this.unsaved || this.saved.deleted || !this.topic(id)) throw new Error('client.mindMap.invalid');
    if (bytes.length > this.fileLimit) throw new Error('client.mindMap.limit');
    const hash = digest(bytes);
    this.checkAttachment(hash, bytes.length);
    const previous = this.tree;
    await this.options.assets.write(hash, bytes);
    if (previous !== this.tree) this.checkAttachment(hash, bytes.length);
    const root = cleanTree(this.tree), node = topics(root).find(node => node.id === id);
    if (!node || this.unsaved || this.saved.deleted) throw new Error('client.mindMap.invalid');
    if (!node.files?.some(entry => entry.hash === hash && entry.name === file.name)) {
      node.files = [...node.files || [], { ...file, size: bytes.length, hash }];
      this.save(cleanTree(root), this.saved.active, true);
    }
    this.notify({ have: [...new Set([...this.view.have, hash])], status: this.options.exchange ? 'pending' : 'local' });
    clearTimeout(this.timer); void this.sync();
  }
  report(error: unknown, failedEdit = false) {
    if (failedEdit) this.unsaved = true;
    const key = error instanceof Error ? error.message : '';
    const known = ['limit', 'attachmentLimit', 'invalid', 'importFailed'];
    this.notify({ status: known.find(name => key === 'client.mindMap.' + name) ?? 'storage' });
  }
  discardFailedEdit() {
    if (!this.unsaved) return;
    this.unsaved = false;
    this.notify({ status: this.saved.dirty && this.options.exchange ? 'pending' : 'local' });
  }
  resolve(local: boolean) {
    const latest = this.conflict;
    if (!latest || local && this.unsaved) return;
    this.persist({ ...this.saved, revision: latest.revision,
      tree: !local && latest.document ? cleanTree(latest.document) : this.tree,
      name: local ? this.saved.name : latest.name || this.saved.name,
      modified: local ? Date.now() : latest.modified, deleted: !local && latest.deleted,
      dirty: local, replicas: latest.replicas });
    this.unsaved = false;
    this.conflict = undefined; this.notify({ conflict: false, deletedConflict: false });
    if (!this.saved.deleted) void this.refresh();
  }
  async inventory() {
    const files = Array.from(mapFiles(this.tree).keys());
    const have = await Promise.all(files.map(async key => await this.options.assets.has(key) ? key : null));
    this.notify({ have: have.filter((key): key is string => key !== null) });
  }
  sync(inventory = true): Promise<void> {
    if (this.flight) {
      this.queued = { inventory: inventory || !!this.queued?.inventory };
      return this.flight;
    }
    this.flight = this.exchange(inventory).catch(() => this.notify({ status: 'pending' })).finally(() => {
      this.flight = undefined;
      const queued = this.queued;
      this.queued = undefined;
      if (queued && !(this.saved.deleted && !this.saved.dirty)) return this.sync(queued.inventory);
    });
    return this.flight;
  }
  private async exchange(inventory: boolean) {
    if (this.policy.pending) await this.policy.pending;
    if (!this.options.exchange || this.conflict || this.unsaved) return;
    const sent = this.saved;
    const input: MapUpdate = { revision: sent.revision, device: this.options.device };
    if (sent.dirty && sent.deleted) input.deleted = true;
    else if (sent.dirty) {
      input.document = sent.tree;
      if (sent.name) input.name = sent.name;
    }
    if (inventory && !sent.deleted) {
      const files = mapFiles(sent.tree);
      input.have = this.view.have.filter(hash => files.has(hash));
    }
    // A reduced limit must never prevent a pull or publish a misleading partial inventory.
    if (!fitsMapRequest(input, this.limits)) {
      if (sent.dirty) return this.notify({ status: 'tooLarge' });
      delete input.have;
    }
    this.notify({ status: 'syncing' });
    const reply = await this.options.exchange(input);
    this.applyReply(sent, reply);
  }
  private applyReply(sent: Saved, reply: MapReply) {
    if (!Number.isSafeInteger(reply.revision) || reply.revision < sent.revision ||
      (!reply.document && !reply.deleted && (sent.revision > 0 || sent.dirty && !sent.deleted))) {
      throw new Error('client.mindMap.invalid');
    }
    const document = reply.document && cleanTree(reply.document);
    if (document) decodeBook(document);
    const edited = sent.tree !== this.saved.tree || sent.name !== this.saved.name
      || sent.deleted !== this.saved.deleted;
    if (reply.conflict || ((edited || this.unsaved) && !sent.dirty && reply.revision !== sent.revision)) {
      this.conflict = reply;
      this.notify({ status: 'conflict', conflict: true, deletedConflict: !!reply.deleted, replicas: reply.replicas });
      return;
    }
    if (reply.deleted && !this.stored) {
      // Another device deleted the file between our metadata listing and its first preview.
      this.saved = { ...this.saved, deleted: true, revision: reply.revision };
      this.notify({ status: 'synced' });
      return;
    }
    const same = JSON.stringify(document) === JSON.stringify(this.tree);
    const tree = document && !edited && !same && !this.unsaved ? document : this.tree;
    if (document || this.stored) this.persist({ ...this.saved, revision: reply.revision, tree, dirty: edited,
      name: edited ? this.saved.name : reply.name || this.saved.name,
      modified: edited ? this.saved.modified : reply.modified || this.saved.modified,
      deleted: edited ? this.saved.deleted : reply.deleted || sent.deleted, replicas: reply.replicas });
    this.notify({ status: edited ? 'pending' : 'synced', replicas: reply.replicas });
    if (edited) this.queued ??= { inventory: false };
  }
  private async recover(signal: AbortSignal) {
    await this.inventory();
    for (const file of mapFiles(this.tree).values()) {
      if (signal.aborted || this.conflict) return;
      if (previewMime(file) || this.view.have.includes(file.hash)) continue;
      try {
        if (file.size > this.fileLimit) throw new Error('client.mindMap.limit');
        await receiveMapFile(file, this.options.assets, this.options.peers, signal);
        await this.inventory();
      } catch { if (!signal.aborted && !this.view.have.includes(file.hash)) this.notify({ status: 'missing' }); }
    }
    if (!signal.aborted && !['pending', 'tooLarge'].includes(this.view.status)) {
      await this.sync();
      if ([...mapFiles(this.tree).values()].some(file => !previewMime(file) && !this.view.have.includes(file.hash))) {
        this.notify({ status: 'missing' });
      }
    }
  }
  open() {
    this.policy.refresh();
    return this.refresh();
  }
  async refresh() {
    if (this.transfers) return;
    this.view = { ...this.view, imageRefresh: this.view.imageRefresh + 1 };
    const controller = new AbortController(); this.transfers = controller;
    try {
      if (this.policy.pending) await this.policy.pending;
      if (controller.signal.aborted) return;
      await this.inventory(); await this.sync();
      if (!controller.signal.aborted && !this.saved.deleted) await this.recover(controller.signal);
    } catch (error) { this.report(error); }
    finally { if (this.transfers === controller) this.transfers = undefined; }
  }
  close() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
      if (this.saved.dirty) void this.sync(false);
    }
    this.images.close();
    this.policy.cancel();
    this.transfers?.abort();
    this.transfers = undefined;
  }
}
