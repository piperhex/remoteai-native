import type { LoungeAttachmentManager } from '../lounge/attachmentManager';
import { validMapThumbnail } from '../lounge/attachmentExchange';
import { PreviewProgressEmitter, type PreviewLoadOptions } from '../remote-chat/previewProgress';
import { mapImageMime } from './editorFiles';
import type { MapAssets, MapFile } from './model';
import { previewMime } from './thumbnail';
import { createMapThumbnail, peerFile, receiveMapFile } from './transfer';

const RECENT_THUMBNAILS = 24;

interface Options {
  assets: MapAssets;
  peers: LoungeAttachmentManager;
  limit(): Promise<number>;
  received(hash: string): void;
}

interface Original { bytes: Uint8Array; mime: string }
interface Transfer {
  abort: AbortController;
  progress: PreviewProgressEmitter;
  result: Promise<Original>;
}

/** Only verified originals are advertised to other devices. A thumbnail has its own cache and lifetime. */
export class MapImages {
  private readonly originals = new Map<string, Transfer>();
  private readonly previews = new Map<string, AbortController>();
  private readonly recent = new Map<string, string>();

  constructor(private readonly options: Options) {}

  cached(hash: string) { return this.recent.get(hash); }

  async thumbnail(file: MapFile) {
    if (!previewMime(file)) return null;
    const { hash } = file;
    const abort = new AbortController();
    this.previews.get(hash)?.abort();
    this.previews.set(hash, abort);
    try {
      const url = await this.loadThumbnail(file, abort.signal);
      if (abort.signal.aborted || !url) return null;
      this.recent.set(hash, url);
      if (this.recent.size > RECENT_THUMBNAILS) this.recent.delete(this.recent.keys().next().value!);
      return url;
    } finally {
      if (this.previews.get(hash) === abort) this.previews.delete(hash);
    }
  }

  private async loadThumbnail(file: MapFile, signal: AbortSignal) {
    const { assets, peers } = this.options;
    const { hash } = file;
    const cached = this.cached(hash) ?? await assets.thumbnails?.read(hash).catch(() => undefined);
    if (validMapThumbnail(cached)) return cached;
    if (signal.aborted) return null;
    const bytes = await assets.read(hash);
    if (bytes) return createMapThumbnail(assets, hash, bytes);
    if (signal.aborted || this.originals.has(hash)) return null;
    const url = await peers.mapThumbnail(peerFile(file), signal);
    if (signal.aborted || !validMapThumbnail(url)) return null;
    await assets.thumbnails?.write(hash, url).catch(() => {});
    return url;
  }

  async original(file: MapFile, options: PreviewLoadOptions = {}) {
    if (!previewMime(file) || options.signal?.aborted) throw new Error('client.mindMap.invalid');
    const { hash } = file;
    let current = this.originals.get(hash);
    if (!current) {
      // The relay pairs one request per hash. A user action takes precedence over a pending thumbnail.
      this.previews.get(hash)?.abort();
      const abort = new AbortController();
      const progress = new PreviewProgressEmitter();
      const result = this.loadOriginal(file, abort.signal, progress).finally(() => {
        if (this.originals.get(hash)?.abort === abort) this.originals.delete(hash);
      });
      current = { abort, progress, result };
      this.originals.set(hash, current);
    }
    const unsubscribe = current.progress.subscribe(options);
    try { return await current.result; }
    finally { unsubscribe(); }
  }

  private async loadOriginal(file: MapFile, signal: AbortSignal, progress: PreviewProgressEmitter) {
    const { assets, peers } = this.options;
    let bytes = await assets.read(file.hash);
    if (!bytes) {
      if (file.size > await this.options.limit()) throw new Error('client.mindMap.limit');
      bytes = await receiveMapFile(file, assets, peers, {
        signal, progress: fraction => progress.update({
          received: Math.round(file.size * fraction), size: file.size, status: 'downloading',
        }),
      });
      if (!signal.aborted) this.options.received(file.hash);
    }
    if (signal.aborted || bytes.length !== file.size) throw new Error('client.mindMap.invalid');
    return { bytes, mime: mapImageMime(bytes) };
  }

  close() {
    for (const transfer of this.originals.values()) transfer.abort.abort();
    for (const preview of this.previews.values()) preview.abort();
    this.originals.clear();
    this.previews.clear();
    this.recent.clear();
  }
}
