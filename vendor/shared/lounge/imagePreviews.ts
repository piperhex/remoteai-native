import { keyPair } from '../remote-chat/cipher';
import type { LoungeAttachment } from './attachments';
import type { LoungeMessage, LoungeSession } from './types';
import { boundedJpeg, copyKey, GroupImageKeys, IMAGE_TARGETS, openPreview, sealPreview,
  type ImageBinding, type ImageCopyKey, type LoungeThumbnail } from './imagePreviewCipher';

const PREPARE_MS = 750;
const MAX_ENTRIES = 128;
const COPY_TTL_MS = 10 * 60_000;
const MAX_PENDING = 8;
interface Entry {
  sender: string; message: string; device: string; size: number; mime: string;
  thumbnail?: LoungeThumbnail; copy?: ImageCopyKey;
  timer: ReturnType<typeof setTimeout>;
}

function images(files?: LoungeAttachment[]) { return files?.filter(file => file.kind === 'image') ?? []; }

/** Preview pixels and short-lived copy keys are deliberately outside archived or synchronized messages. */
export class ImagePreviews {
  private keys?: ReturnType<typeof keyPair>;
  private groupKeys?: ReturnType<typeof keyPair>;
  private readonly groupBoxes = new GroupImageKeys();
  private self?: string;
  private owner?: string;
  private cache = false;
  private pending = new Map<string, (keys: string[]) => void>();
  private entries = new Map<string, Entry>();

  constructor(private readonly host: {
    session?: LoungeSession;
    randomId: () => string;
    send: (frame: Record<string, unknown>) => boolean;
  }) {}

  publicKey(group = false) {
    const sync = this.host.session?.sync;
    if (!sync) return;
    try {
      const slot = group ? 'groupKeys' : 'keys';
      this[slot] ??= keyPair(sync.randomBytes);
      return this[slot].publicKey;
    } catch { return; } // Preview capability is optional even on a platform without secure random bytes.
  }

  ready(user: string, frame: Record<string, unknown>) {
    if (this.owner !== user) {
      for (const id of this.entries.keys()) this.remove(id);
      this.owner = user;
    }
    this.self = frame.attachments === true && frame.imagePreviewV1 === true ? user : undefined;
    this.cache = !!this.self && frame.imageCacheV1 === true;
  }

  receive(frame: Record<string, unknown>) {
    if (frame.type !== 'image-targets') return false;
    const keys = frame.keys;
    const valid = Array.isArray(keys) && keys.length <= IMAGE_TARGETS && keys.every(key => typeof key === 'string');
    this.pending.get(String(frame.id))?.(valid ? keys : []);
    return true;
  }

  private targets(to?: string) {
    const id = this.host.randomId();
    return new Promise<string[]>(resolve => {
      const finish = (keys: string[]) => {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve(keys);
      };
      const timer = setTimeout(() => finish([]), PREPARE_MS);
      this.pending.set(id, finish);
      if (!this.host.send({ type: 'image-targets', id, to })) finish([]);
    });
  }

  private async thumbnails(files: LoungeAttachment[], data: string[]) {
    const result = new Map<string, Uint8Array>();
    const thumbnail = this.host.session?.sync?.thumbnail;
    if (!thumbnail) return result;
    await Promise.all(files.map(async (file, i) => {
      try {
        const source = data[i] ?? await this.host.session?.attachmentImages?.get(file.id);
        const bytes = source && await thumbnail(source);
        if (bytes && boundedJpeg(bytes)) result.set(file.id, bytes);
      } catch { /* The full image remains available without a preview. */ }
    }));
    return result;
  }

  async prepare(id: string, to: string | undefined, attachments: LoungeAttachment[] = [], data: string[] = []) {
    const { self } = this;
    const keys = to ? this.keys : this.groupKeys;
    const sync = this.host.session?.sync;
    const files = images(attachments);
    if (!self || !keys || !sync || !files.length || this.pending.size >= MAX_PENDING) return;
    const binding: ImageBinding = { id, sender: self, to, files };
    const deadline = Date.now() + PREPARE_MS;
    const current = () => (to ? this.keys : this.groupKeys) === keys && this.self === self && Date.now() < deadline;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), PREPARE_MS); });
      const work = Promise.all([this.targets(to), this.thumbnails(files, data)]);
      const ready = await Promise.race([work, timeout]);
      if (!ready || !current() ||
        !ready[0].length || !ready[1].size && !this.cache) return;
      const root = sync.randomBytes(32);
      try {
        const sealing = sealPreview(keys, binding, { root, nonce: sync.randomBytes(24),
          groupKeys: to ? undefined : this.groupBoxes, current, sealImageBoxes: sync.sealImageBoxes,
          targets: ready[0], thumbnails: ready[1] });
        const packet = await Promise.race([sealing, timeout]);
        if (!current()) return;
        if (packet && this.cache) for (const file of files) this.remember(binding, file, root);
        return packet;
      } finally { root.fill(0); }
    } catch { return; } // Never strand a message because its optional preview failed.
    finally { clearTimeout(timer); }
  }

  accept(message: LoungeMessage, packet: unknown) {
    const keys = message.recipient ? this.keys : this.groupKeys;
    if (!keys || !this.self || !packet || message.sender.id === this.self) return;
    const binding = { sender: message.sender.id, to: message.recipient?.id,
      id: message.id, files: images(message.attachments) };
    if (!binding.files.length || binding.to && binding.to !== this.self) return;
    try {
      openPreview(keys, binding, packet, (file, root, thumb) => this.remember(binding, file, root, thumb));
    } catch { /* A malformed preview cannot fail the original download. */ }
  }

  private remember(binding: ImageBinding, file: LoungeAttachment, root: Uint8Array, thumbnail?: LoungeThumbnail) {
    if (!thumbnail && !this.cache) return;
    this.remove(file.id);
    if (this.entries.size >= MAX_ENTRIES) this.remove(this.entries.keys().next().value!);
    this.entries.set(file.id, { sender: binding.sender, message: binding.id, device: file.device,
      size: file.size, mime: file.mime, thumbnail,
      copy: this.cache ? copyKey(root, file.id) : undefined,
      timer: setTimeout(() => this.remove(file.id), COPY_TTL_MS) });
  }

  thumbnail(file: LoungeAttachment, message?: LoungeMessage) {
    return this.match(file, message)?.thumbnail;
  }

  private match(file: LoungeAttachment, message?: LoungeMessage) {
    const entry = this.entries.get(file.id);
    if (!entry || entry.sender !== message?.sender.id || entry.message !== message.id || entry.device !== file.device
      || entry.size !== file.size || entry.mime !== file.mime) return;
    return entry;
  }

  copy(file: LoungeAttachment, message?: LoungeMessage) {
    if (this.cache && file.size <= 2 * 1024 * 1024) return this.match(file, message)?.copy;
  }

  claimUpload(file: LoungeAttachment, message: LoungeMessage) {
    if (!file.grant || message.sender.id !== this.self) return;
    const entry = this.match(file, message);
    if (!entry) return;
    const material = this.copy(file, message);
    // Transfer ownership exactly once. Preview eviction cannot zero an in-flight upload's key.
    if (material) entry.copy = undefined;
    return material;
  }

  private remove(id: string) {
    const entry = this.entries.get(id);
    clearTimeout(entry?.timer);
    entry?.copy?.key.fill(0);
    this.entries.delete(id);
  }

  disconnect() {
    this.groupBoxes.clear();
    this.keys?.secret.fill(0);
    this.groupKeys?.secret.fill(0);
    this.keys = undefined;
    this.groupKeys = undefined;
    this.self = undefined;
    for (const resolve of this.pending.values()) resolve([]);
  }

  stop() {
    this.disconnect();
    this.owner = undefined;
    this.cache = false;
    for (const id of this.entries.keys()) this.remove(id);
  }
}
