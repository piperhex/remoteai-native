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
}
interface Options extends Partial<MapSync> {
  scope: string; device: string; root: string; assets: MapAssets; peers: LoungeAttachmentManager;
  read: (key: string) => string | null; write: (key: string, text: string) => void;
}
export class MapController {
  readonly images: MapImages;
  private saved: Saved;
  private readonly key: string;
  private readonly policy: MapLimitCache;
  private timer?: ReturnType<typeof setTimeout>;
  private flight?: Promise<void>;
  private queued = false;
  private transfers?: AbortController;
  private conflict?: MapReply;
  private unsaved = false;
  private attached?: MapTopic;
  private book?: MapBook;
  private listeners = new Set<() => void>();
  private view = { status: 'local', conflict: false, have: [] as string[],
    replicas: {} as MapReply['replicas'], imageRefresh: 0 };
  constructor(readonly options: Options) {
    this.key = 'remoteai.mind-map.v1:' + options.scope;
    this.policy = new MapLimitCache(this.key + ':limits', options);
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
  private save(tree: MapTopic, active?: string, attachment = false) {
    this.persist({ ...this.saved, tree, dirty: true, active });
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
    if (this.unsaved || !this.topic(id)) throw new Error('client.mindMap.invalid');
    if (bytes.length > this.fileLimit) throw new Error('client.mindMap.limit');
    const hash = digest(bytes);
    this.checkAttachment(hash, bytes.length);
    const previous = this.tree;
    await this.options.assets.write(hash, bytes);
    if (previous !== this.tree) this.checkAttachment(hash, bytes.length);
    const root = cleanTree(this.tree), node = topics(root).find(node => node.id === id);
    if (!node || this.unsaved) throw new Error('client.mindMap.invalid');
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
  resolve(local: boolean) {
    const latest = this.conflict;
    if (!latest?.document || local && this.unsaved) return;
    this.persist({ revision: latest.revision, tree: local ? this.tree : cleanTree(latest.document),
      dirty: local, replicas: latest.replicas, active: this.saved.active });
    this.unsaved = false;
    this.conflict = undefined; this.notify({ conflict: false }); void this.refresh();
  }
  async inventory() {
    const files = Array.from(mapFiles(this.tree).keys());
    const have = await Promise.all(files.map(async key => await this.options.assets.has(key) ? key : null));
    this.notify({ have: have.filter((key): key is string => key !== null) });
  }
  sync(): Promise<void> {
    if (this.flight) { this.queued = true; return this.flight; }
    this.flight = this.exchange().catch(() => this.notify({ status: 'pending' })).finally(() => {
      this.flight = undefined;
      if (this.queued) { this.queued = false; void this.sync(); }
    });
    return this.flight;
  }
  private async exchange() {
    if (this.policy.pending) await this.policy.pending;
    if (!this.options.exchange || this.conflict || this.unsaved) return;
    const sent = this.saved;
    const files = mapFiles(sent.tree);
    const input: MapUpdate = { revision: sent.revision, device: this.options.device,
      ...(sent.dirty && { document: sent.tree }), have: this.view.have.filter(hash => files.has(hash)) };
    // A reduced limit must never prevent a pull or publish a misleading partial inventory.
    if (!fitsMapRequest(input, this.limits)) {
      if (sent.dirty) return this.notify({ status: 'tooLarge' });
      delete input.have;
    }
    this.notify({ status: 'syncing' });
    const reply = await this.options.exchange(input);
    const document = reply.document && cleanTree(reply.document);
    if (document) decodeBook(document);
    const edited = sent.tree !== this.saved.tree;
    if (document && (reply.conflict || ((edited || this.unsaved) && !sent.dirty && reply.revision !== sent.revision))) {
      this.conflict = reply;
      this.notify({ status: 'conflict', conflict: true, replicas: reply.replicas }); return;
    }
    const same = JSON.stringify(document) === JSON.stringify(this.tree);
    const tree = document && !edited && !same && !this.unsaved ? document : this.tree;
    this.persist({ revision: reply.revision, tree, dirty: edited,
      replicas: reply.replicas, active: this.saved.active });
    this.notify({ status: edited ? 'pending' : 'synced', replicas: reply.replicas });
    if (edited) this.queued = true;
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
      if (!controller.signal.aborted) await this.recover(controller.signal);
    } catch (error) { this.report(error); }
    finally { if (this.transfers === controller) this.transfers = undefined; }
  }
  close() {
    this.images.close();
    this.policy.cancel();
    this.transfers?.abort();
    this.transfers = undefined;
  }
}
