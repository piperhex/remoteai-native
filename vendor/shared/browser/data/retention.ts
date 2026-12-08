import { mergeBrowserData, type BrowserDocument, type BrowserRecord } from './model';

const HISTORY_SYNC_WINDOW_MS = 72 * 60 * 60 * 1000;

export function syncableRecord(entry: BrowserRecord, now: number) {
  return entry.kind !== 'visit' || (entry.at >= now - HISTORY_SYNC_WINDOW_MS && entry.at <= now);
}

/** Only visits already on this device can survive the end of their sync window. */
export function withLocalHistory(document: BrowserDocument, local: BrowserRecord[], now = Date.now()): BrowserDocument {
  const localOnly = local.filter(entry => !syncableRecord(entry, now));
  const synced = document.entries.filter(entry => syncableRecord(entry, now));
  return { revision: document.revision, entries: mergeBrowserData([...localOnly, ...synced], {}) };
}
