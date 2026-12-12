import type { LoungeAttachmentManager } from '../lounge/attachmentManager';
import { cleanTree, fileLimit, fitsMapRequest, mapFiles, topics, type MapAssets, type MapFile, type MapReply,
  type MapTopic, type MapUpdate } from './model';
import { digest, receiveMapFile } from './transfer';
import { decodeBook, encodeBook, type MapBook } from './workbook';

interface Saved {
  revision: number; tree: MapTopic; dirty: boolean; replicas?: MapReply['replicas']; active?: string;
}
interface Options {
  scope: string; device: string; root: string; assets: MapAssets; peers: LoungeAttachmentManager;
  read: (key: string) => string | null; write: (key: string, text: string) => void;
  exchange?: (input: MapUpdate) => Promise<MapReply>;
}
export class MapController {
  private saved: Saved;
  private readonly key: string;
  private timer?: ReturnType<typeof setTimeout>;
  private flight?: Promise<void>;
  private queued = false;
  private transfers?: AbortController;
  private conflict?: MapReply;
  private unsaved = false;
  private attached?: MapTopic;
  private book?: MapBook;
  private listeners = new Set<() => void>();
  private view = { status: 'local', conflict: false, have: [] as string[], replicas: {} as MapReply['replicas'] };
  constructor(readonly options: Options) {
    this.key = 'remoteai.mind-map.v1:' + options.scope;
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
  async attach(id: string, file: Omit<MapFile,'hash'>, bytes: Uint8Array) {
    if (this.unsaved || !this.topic(id)) throw new Error('client.mindMap.invalid');
    if (bytes.length > fileLimit) throw new Error('client.mindMap.limit');
    const hash = digest(bytes);
    await this.options.assets.write(hash, bytes);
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
    const status = key === 'client.mindMap.limit' ? 'limit' : key === 'client.mindMap.invalid' ? 'invalid' : 'storage';
    this.notify({ status });
  }
  resolve(local: boolean) {
    const latest = this.conflict;
    if (!latest?.document || local && this.unsaved) return;
    this.persist({ revision: latest.revision, tree: local ? this.tree : cleanTree(latest.document),
      dirty: local, replicas: latest.replicas, active: this.saved.active });
    this.unsaved = false;
    this.conflict = undefined; this.notify({ conflict: false }); void this.open();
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
    if (!this.options.exchange || this.conflict || this.unsaved) return;
    const sent = this.saved;
    const files = mapFiles(sent.tree);
    const input = { revision: sent.revision, device: this.options.device,
      ...(sent.dirty && { document: sent.tree }), have: this.view.have.filter(hash => files.has(hash)) };
    if (!fitsMapRequest(input)) return this.notify({ status: 'tooLarge' });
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
      if (this.view.have.includes(file.hash)) continue;
      try {
        await receiveMapFile(file, this.options.assets, this.options.peers, signal);
        await this.inventory();
      } catch { if (!signal.aborted && !this.view.have.includes(file.hash)) this.notify({ status: 'missing' }); }
    }
    if (!signal.aborted && !['pending', 'tooLarge'].includes(this.view.status)) {
      await this.sync();
      if ([...mapFiles(this.tree).keys()].some(hash => !this.view.have.includes(hash))) {
        this.notify({ status: 'missing' });
      }
    }
  }
  async open() {
    if (this.transfers) return;
    const controller = new AbortController(); this.transfers = controller;
    try {
      await this.inventory(); await this.sync();
      if (!controller.signal.aborted) await this.recover(controller.signal);
    } catch (error) { this.report(error); }
    finally { if (this.transfers === controller) this.transfers = undefined; }
  }
  close() { this.transfers?.abort(); this.transfers = undefined; }
}
