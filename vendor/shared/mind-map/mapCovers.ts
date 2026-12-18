import { utf8ToBytes } from '@noble/hashes/utils';
import { validMapThumbnail } from '../lounge/attachmentExchange';
import type { MapController } from './controller';
import type { MapTopic } from './model';
import { digest } from './transfer';

const hashText = (text: string) => digest(utf8ToBytes(text));
const cacheKey = (file: MapController) => hashText('mind-map-cover:' + file.file.id);
const stamp = (file: MapController) => hashText(JSON.stringify([file.file.active, file.tree]));

interface CachedCover { tree: MapTopic; active?: string; url?: string }

/** Rendered covers are local, replaceable thumbnails. They never consume workbook or sync quotas. */
export class MapCovers {
  private recent = new WeakMap<MapController, CachedCover>();

  store(file: MapController, url: unknown) {
    const storage = file.options.assets.thumbnails;
    if (!validMapThumbnail(url)) return;
    this.recent.set(file, { tree: file.tree, active: file.file.active, url });
    if (storage) void storage.write(cacheKey(file), JSON.stringify({ stamp: stamp(file), url })).catch(() => {});
  }

  async read(file: MapController) {
    const { tree } = file, { active } = file.file;
    const cached = this.recent.get(file);
    if (cached?.tree === tree && cached.active === active) return cached.url;
    const raw = await file.options.assets.thumbnails?.read(cacheKey(file)).catch(() => undefined);
    if (tree !== file.tree || active !== file.file.active) return;
    const item: CachedCover = { tree, active };
    if (raw) {
      try {
        const value = JSON.parse(raw);
        if (validMapThumbnail(value.url) && value.stamp === stamp(file)) item.url = value.url;
      } catch { /* A broken preview must never hide the underlying file. */ }
    }
    this.recent.set(file, item);
    return item.url;
  }
}
