import type { LoungeAttachmentManager } from '../lounge/attachmentManager';
import { cleanTree, fileLimit, mapFiles, topics, type MapAssets, type MapFile, type MapReply,
  type MapTopic, type MapUpdate } from './model';
import { digest, receiveMapFile } from './transfer';

interface Saved { revision: number; tree: MapTopic; dirty: boolean; replicas?: MapReply['replicas'] }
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
          this.saved = { ...cached, tree: cleanTree(cached.tree) };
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
  get state() { return this.view; }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private notify(patch: Partial<typeof this.view>) {
    this.view = { ...this.view, ...patch }; this.listeners.forEach(fn => fn());
  }
  private persist(next: Saved) {
    this.options.write(this.key, JSON.stringify(next));
    this.saved = next;
  }
  edit(tree: MapTopic) {
    this.persist({ ...this.saved, tree: cleanTree(tree), dirty: true });
    this.notify({ status: this.options.exchange ? 'pending' : 'local' });
    clearTimeout(this.timer); this.timer = setTimeout(() => void this.sync(), 350);
  }
  async attach(id: string, file: Omit<MapFile,'hash'>, bytes: Uint8Array) {
    if (bytes.length > fileLimit) throw new Error('client.mindMap.limit');
    const hash = digest(bytes);
    await this.options.assets.write(hash, bytes);
    const root = cleanTree(this.tree), node = topics(root).find(node => node.id === id);
    if (!node) throw new Error('client.mindMap.invalid');
    if (!node.files?.some(entry => entry.hash === hash && entry.name === file.name)) {
      node.files = [...node.files || [], { ...file, size: bytes.length, hash }];
      this.edit(root);
    }
    this.notify({ have: [...new Set([...this.view.have, hash])], status: this.options.exchange ? 'pending' : 'local' });
    clearTimeout(this.timer); void this.sync();
  }
  report(error: unknown) {
    const key = error instanceof Error ? error.message : '';
    this.notify({ status: key === 'client.mindMap.limit' ? 'limit' : key === 'client.mindMap.invalid' ? 'invalid' : 'storage' });
  }
  resolve(local: boolean) {
    const latest = this.conflict;
    if (!latest?.document) return;
    this.persist({ revision: latest.revision, tree: local ? this.tree : cleanTree(latest.document),
      dirty: local, replicas: latest.replicas });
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
    if (!this.options.exchange || this.conflict) return;
    const sent = this.saved;
    this.notify({ status: 'syncing' });
    const reply = await this.options.exchange({ revision: sent.revision, device: this.options.device,
      ...(sent.dirty && { document: sent.tree }), have: this.view.have });
    const document = reply.document && cleanTree(reply.document);
    const edited = sent !== this.saved;
    if (document && (reply.conflict || (edited && !sent.dirty && reply.revision !== sent.revision))) {
      this.conflict = reply;
      this.notify({ status: 'conflict', conflict: true, replicas: reply.replicas }); return;
    }
    const same = !document || JSON.stringify(document) === JSON.stringify(this.tree);
    this.persist({ revision: reply.revision, tree: edited || same ? this.tree : document!, dirty: edited,
      replicas: reply.replicas });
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
    if (!signal.aborted && this.view.status !== 'pending') {
      await this.sync();
      if ([...mapFiles(this.tree).keys()].some(hash => !this.view.have.includes(hash))) this.notify({ status: 'missing' });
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
