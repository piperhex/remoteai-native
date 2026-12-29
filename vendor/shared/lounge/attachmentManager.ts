import { AttachmentConnection } from './attachmentConnection';
import { authorize } from './authorize';
import { ATTACHMENT_CHUNK_BYTES, AttachmentInterrupted, MAX_ATTACHMENTS,
  checkAttachmentSize, isMapAttachment, noteAttachmentPattern,
  boardAttachmentPattern, workbookAttachmentPattern, parseAttachments,
  type AttachmentSource,
  type AttachmentSink, type LoungeAttachment } from './attachments';
import type { LoungeDraft, LoungeMessage, LoungeSession } from './types';
import { imageAttachmentSource } from './imageAttachmentSource';
import type { ImageGrantRenewal } from './imageGrantRenewal';
import { ImageTransfer } from './imageTransfer';
import { ImagePreviews } from './imagePreviews';
import type { GroupAttempt } from './groupAttempts';

export class LoungeAttachmentManager {
  private readonly pendingImages = new Map<string, ImageTransfer>();
  private readonly imageListeners = new Set<(id: string) => void>();
  private readonly sources = new Map<string, { source: AttachmentSource; peer?: string; sentAt?: number }>();
  private readonly connection?: AttachmentConnection;
  private available = false;
  readonly previews: ImagePreviews;
  constructor(private readonly options: {
    session?: LoungeSession; randomId: () => string; renewal?: ImageGrantRenewal;
    send?: (frame: Record<string, unknown>) => boolean;
  }) {
    const { session, randomId } = options;
    this.previews = new ImagePreviews({ session, randomId, send: options.send ?? (() => false) });
    this.device = randomId();
    if (session?.sync) this.connection = new AttachmentConnection({ baseUrl: session.baseUrl,
      deviceId: this.device, randomId, transport: session.sync, authorize: () => authorize(session),
      source: id => this.source(id) });
  }
  readonly device: string;
  retryNow() { this.connection?.retryNow(); }
  private mapSource?: (id: string) => Promise<AttachmentSource | undefined>;
  private boardSource?: (id: string) => Promise<AttachmentSource | undefined>;
  private workbookSource?: (id: string) => Promise<AttachmentSource | undefined>;
  private noteSource?: (id: string) => Promise<AttachmentSource | undefined>;
  bindWorkbookSource(source: NonNullable<typeof this.workbookSource>) {
    this.workbookSource = source;
    return () => { if (this.workbookSource === source) this.workbookSource = undefined; };
  }
  bindBoardSource(source: NonNullable<typeof this.boardSource>) {
    this.boardSource = source;
    return () => { if (this.boardSource === source) this.boardSource = undefined; };
  }
  bindNoteSource(source: NonNullable<typeof this.noteSource>) {
    this.noteSource = source;
    return () => { if (this.noteSource === source) this.noteSource = undefined; };
  }
  bindMapSource(source: NonNullable<typeof this.mapSource>) {
    this.mapSource = source;
    return () => { if (this.mapSource === source) this.mapSource = undefined; };
  }
  private async source(id: string) {
    if (workbookAttachmentPattern.test(id)) return this.workbookSource?.(id);
    if (boardAttachmentPattern.test(id)) return this.boardSource?.(id);
    if (noteAttachmentPattern.test(id)) return this.noteSource?.(id);
    if (id.startsWith('mind-map-')) return this.mapSource?.(id);
    return this.sources.get(id)?.source ?? await this.options.session?.attachmentImages?.source?.(id);
  }
  /** The app binds its persistent download manager for the lifetime of the signed-in lounge. */
  enqueue?: (file: LoungeAttachment) => Promise<string>;
  async mapThumbnail(file: LoungeAttachment, signal: AbortSignal) {
    const connection = this.connection;
    if (!connection || !isMapAttachment(file.id) || signal.aborted) throw new Error('client.lounge.fileUnavailable');
    const peer = await connection.open(file, signal);
    const close = () => peer.exchange.close();
    signal.addEventListener('abort', close, { once: true });
    try {
      if (signal.aborted) throw new Error('client.lounge.fileUnavailable');
      return await peer.exchange.mapThumbnail();
    } finally {
      signal.removeEventListener('abort', close);
      connection.release(peer);
    }
  }
  async openReader(file: LoungeAttachment, signal?: AbortSignal) {
    const source = await this.source(file.id);
    if (signal?.aborted) throw new Error('client.lounge.fileUnavailable');
    if (source) return { read: source.read, close: () => {} };
    const connection = this.connection;
    if (!connection) throw new Error('client.lounge.fileUnavailable');
    const peer = await connection.open(file, signal);
    const close = () => { signal?.removeEventListener('abort', close); connection.release(peer); };
    signal?.addEventListener('abort', close, { once: true });
    if (signal?.aborted) { close(); throw new Error('client.lounge.fileUnavailable'); }
    return { read: (offset: number, length: number) => peer.exchange.read(offset, length), close };
  }
  /** Browsing adjacent pictures must never restart an unavailable or cancelled transfer. */
  storedImage(id: string) { return this.options.session?.attachmentImages?.get(id); }
  onImageStored(listener: (id: string) => void) {
    this.imageListeners.add(listener);
    return () => { this.imageListeners.delete(listener); };
  }
  private imageStored(id: string) {
    for (const listener of this.imageListeners) listener(id);
  }
  image(file: LoungeAttachment, message?: LoungeMessage): Promise<string> {
    const previous = this.pendingImages.get(file.id);
    if (previous) return previous.result;
    const store = this.options.session?.attachmentImages;
    if (!store) return Promise.reject(new Error('client.lounge.fileUnavailable'));
    const pending = new ImageTransfer({ store, file, message, renewal: this.options.renewal,
      recover: async image => {
        if (!this.previews.copy(image, message)) return;
        const client = await this.connection?.imageCopies();
        if (client) return async (sink, options) => {
          const copy = this.previews.copy(image, message);
          if (!copy) { await sink.abort(); throw new AttachmentInterrupted(); }
          return client.download(image, copy, sink, options);
        };
      },
      download: (image, sink, options) => this.download(image, sink, options) });
    const release = () => {
      // The durable store owns completed images. Browser stores can return a full data URL here.
      if (this.pendingImages.get(file.id) === pending) this.pendingImages.delete(file.id);
    };
    this.pendingImages.set(file.id, pending);
    void pending.result.then(() => { release(); this.imageStored(file.id); }, release);
    return pending.result;
  }
  watchImage(file: LoungeAttachment, message: LoungeMessage | undefined, progress: (fraction: number) => void) {
    const result = this.image(file, message);
    const pending = this.pendingImages.get(file.id);
    const release = pending?.watch(progress);
    return { result, release, cancel: () => {
      release?.();
      if (!pending || pending.watched || this.pendingImages.get(file.id) !== pending) return;
      this.pendingImages.delete(file.id);
      pending.cancel();
    } };
  }
  watchStoredImage(id: string, stored: (uri: string) => void) {
    const store = this.options.session?.attachmentImages;
    if (!store?.subscribe) return;
    let active = true;
    const receive = (uri?: string) => {
      if (!active || !uri) return;
      active = false; stored(uri); this.imageStored(id);
    };
    const release = store.subscribe(id, receive);
    // Cover a commit between the failed transfer releasing its listener and the card rendering the error.
    void store.get(id).then(receive, () => {});
    return () => { active = false; release(); };
  }
  prefetch(files?: LoungeAttachment[], message?: LoungeMessage) {
    for (const file of files ?? []) if (file.kind === 'image') {
      // The image card exposes retry when a sender goes offline or local storage is unavailable.
      void this.image(file, message).catch(() => {});
    }
  }
  ready(available: boolean) {
    this.available = available && !!this.connection;
    if (this.available) this.connection?.start();
    else this.connection?.stop();
  }
  groupImageIds(count: number) {
    return this.available ? Array.from({ length: count }, () => this.options.randomId()) : [];
  }
  prepare(draft: LoungeDraft, attempt?: GroupAttempt): LoungeDraft {
    const { files = [], ...rest } = draft;
    if (!files.length && !draft.images.length) return rest;
    if (attempt?.imageIds.length && !this.available) throw new Error('client.lounge.fileUnavailable');
    if (!this.available || attempt && !attempt.imageIds.length) {
      if (files.length) throw new Error('client.lounge.fileUnavailable');
      return rest;
    }
    const images = draft.images.map(imageAttachmentSource);
    if (images.length + files.length + (rest.attachments?.length ?? 0) > MAX_ATTACHMENTS) {
      throw new Error('client.lounge.attachmentLimit');
    }
    const prepared: { file: LoungeAttachment; source: AttachmentSource }[] = [];
    for (const [source, kind] of [...images.map(source => [source, 'image'] as const),
      ...files.map(source => [source, 'file'] as const)]) {
      checkAttachmentSize(source, kind, draft.to);
      const id = attempt?.imageIds[prepared.length] ?? this.options.randomId();
      const file: LoungeAttachment = { id, device: attempt?.device ?? this.device, name: source.name,
        mime: source.mime, size: source.size, kind };
      if (!parseAttachments([file])) throw new Error('client.lounge.fileUnavailable');
      prepared.push({ file, source });
    }
    for (const { file, source } of prepared) this.sources.set(file.id, { source });
    return { ...rest, attachments: [...(rest.attachments ?? []), ...prepared.map(({ file }) => file)], images: [] };
  }
  async persistImages(files: LoungeAttachment[], created: LoungeAttachment[] = []) {
    // Persist outgoing images before publication, including when the sender leaves the conversation immediately.
    const store = this.options.session?.attachmentImages;
    if (!store) return;
    const results = await Promise.allSettled(files.filter(file => file.kind === 'image').map(async file => {
      await this.image(file);
      if (store.source) this.sources.delete(file.id);
    }));
    const failure = results.find(result => result.status === 'rejected');
    if (failure?.status === 'rejected') {
      await Promise.all(created.filter(file => file.kind === 'image').map(file => store.remove?.(file.id)));
      throw failure.reason;
    }
  }
  async publishImages(input: LoungeDraft, draft: LoungeDraft, id: string, created?: LoungeAttachment[]) {
    if (!draft.attachments?.some(file => file.kind === 'image')) return;
    const data = Array<string>(input.attachments?.filter(file => file.kind === 'image').length ?? 0)
      .concat(input.images);
    const [preview] = await Promise.all([this.previews.prepare(id, draft.to, draft.attachments, data),
      this.persistImages(draft.attachments, created)]);
    return preview;
  }
  discardUnpublished(files: LoungeAttachment[]) {
    for (const file of files) if (this.sources.get(file.id)?.sentAt === undefined) this.sources.delete(file.id);
  }
  confirmed(message: LoungeMessage) {
    if (!this.connection) return;
    for (const file of message.attachments ?? []) {
      const copy = this.previews.claimUpload(file, message);
      if (!copy) continue;
      void this.connection.imageCopies().then(client => client?.upload(file, copy, () => this.source(file.id)))
        .catch(() => { /* A missing optional copy never fails an already accepted chat message. */ })
        .finally(() => copy.key.fill(0));
    }
  }
  published(message: Pick<LoungeMessage, 'attachments' | 'conversation' | 'sentAt'>) {
    for (const file of message.attachments ?? []) {
      const entry = this.sources.get(file.id);
      if (entry && entry.sentAt === undefined && file.device === this.device) {
        entry.peer = message.conversation; entry.sentAt = Date.parse(message.sentAt);
      }
    }
  }
  removeBefore(peer: string, deletedAt: number) {
    for (const [id, entry] of this.sources) {
      if (entry.peer === peer && entry.sentAt !== undefined && entry.sentAt <= deletedAt) this.sources.delete(id);
    }
  }
  async download(file: LoungeAttachment, sink: AttachmentSink, options: {
    signal?: AbortSignal; progress?: (fraction: number) => void; legacy?: boolean;
  } = {}) {
    const source = await this.source(file.id).catch(async error => { await sink.abort(); throw error; });
    if (source) {
      try {
        if (options.signal?.aborted) throw new Error('client.lounge.fileUnavailable');
        for (let offset = 0; offset < source.size; offset += ATTACHMENT_CHUNK_BYTES) {
          if (options.signal?.aborted) throw new Error('client.lounge.fileUnavailable');
          const size = Math.min(ATTACHMENT_CHUNK_BYTES, source.size - offset);
          await sink.write(await source.read(offset, size)); options.progress?.((offset + size) / source.size);
        }
        if (options.signal?.aborted) throw new Error('client.lounge.fileUnavailable');
        return await sink.finish();
      } catch (error) { await sink.abort(); throw error; }
    }
    if (!this.connection) { await sink.abort(); throw new Error('client.lounge.fileUnavailable'); }
    return this.connection.download(file, sink, options);
  }
  stop() {
    this.previews.stop();
    for (const transfer of this.pendingImages.values()) transfer.cancel();
    this.pendingImages.clear();
    this.connection?.stop(); this.available = false; this.sources.clear();
  }
}
