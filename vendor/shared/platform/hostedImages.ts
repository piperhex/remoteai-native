import { invoke, isHostedWebApp } from './localBackend';

const UNAVAILABLE = 'client.workspaceActions.thisImageCannotBeDisplayedRightNow';
const MAX_URL_LENGTH = 8_192;
const MAX_IMAGE_CHARACTERS = Math.ceil(10 * 1024 * 1024 / 3) * 4 + 64;
const MAX_CACHE_CHARACTERS = 16 * 1024 * 1024;
const MAX_ENTRIES = 64;
const MAX_ACTIVE = 4;
const CACHE_LIFETIME_MS = 5 * 60_000;
const FAILURE_LIFETIME_MS = 30_000;
interface CachedImage { image?: string; expires: number }
const cache = new Map<string, CachedImage>();
const pending = new Map<string, Promise<string>>();
const queue: Array<() => void> = [];
let active = 0;
let cacheCharacters = 0;

function imageUrl(source: string): URL {
  if (source.length > MAX_URL_LENGTH) throw new Error(UNAVAILABLE);
  const url = new URL(source, window.location.href);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error(UNAVAILABLE);
  url.hash = '';
  return url;
}

/** Never expose an external URL while the hosted image request is still pending. */
export function immediateImageSource(source?: string | null): string | undefined {
  if (!source || !isHostedWebApp) return source || undefined;
  if (/^(blob:|data:image\/(?:png|jpeg|webp|gif);base64,)/i.test(source)) return source;
  try {
    const url = imageUrl(source);
    return url.origin === window.location.origin ? url.href : undefined;
  } catch { return undefined; }
}

function remember(url: string, image?: string) {
  cacheCharacters -= cache.get(url)?.image?.length ?? 0;
  cache.delete(url);
  cache.set(url, { image, expires: Date.now() + (image ? CACHE_LIFETIME_MS : FAILURE_LIFETIME_MS) });
  cacheCharacters += image?.length ?? 0;
  while (cache.size > MAX_ENTRIES || cacheCharacters > MAX_CACHE_CHARACTERS) {
    const oldest = cache.keys().next().value!;
    cacheCharacters -= cache.get(oldest)?.image?.length ?? 0; cache.delete(oldest);
  }
}

async function fetchImage(url: string): Promise<string> {
  try {
    const value = await invoke<unknown>('hosted_image_load', { url });
    if (typeof value !== 'string' || value.length > MAX_IMAGE_CHARACTERS
      || !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error(UNAVAILABLE);
    remember(url, value); return value;
  } catch { remember(url); throw new Error(UNAVAILABLE); }
}

function enqueue(url: string): Promise<string> {
  if (pending.size >= MAX_ENTRIES) return Promise.reject(new Error(UNAVAILABLE));
  const result = new Promise<string>((resolve, reject) => {
    const run = () => {
      active++;
      void fetchImage(url).then(resolve, reject).finally(() => { active--; queue.shift()?.(); });
    };
    if (active < MAX_ACTIVE) run(); else queue.push(run);
  }).finally(() => pending.delete(url));
  pending.set(url, result);
  return result;
}

/** The current client fetches and decodes external images; the browser receives raster bytes only. */
export function loadHostedImage(source: string, refresh = false): Promise<string> {
  if (!isHostedWebApp) return Promise.resolve(source);
  const immediate = immediateImageSource(source);
  if (immediate) return Promise.resolve(immediate);
  let url: string;
  try { url = imageUrl(source).href; } catch { return Promise.reject(new Error(UNAVAILABLE)); }
  const existing = pending.get(url);
  if (existing) return existing;
  if (refresh) {
    cacheCharacters -= cache.get(url)?.image?.length ?? 0; cache.delete(url);
  }
  const saved = cache.get(url);
  if (saved && saved.expires > Date.now()) {
    return saved.image ? Promise.resolve(saved.image) : Promise.reject(new Error(UNAVAILABLE));
  }
  return enqueue(url);
}
