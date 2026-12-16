import type { DownloadTask } from './types';
import { bulkAssert } from '../remote-chat/bulkLimits';

const DATABASE_NAME = 'codex-switch.web.downloads.v1';
const TASKS = 'tasks';
const CHUNKS = 'chunks';
const MANIFESTS = 'manifests';
type StoredChunk = { offset: number; blob: Blob | ArrayBuffer };
let database: Promise<IDBDatabase> | undefined;

export function openDownloadDatabase() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(TASKS)) request.result.createObjectStore(TASKS, { keyPath: 'id' });
      if (!request.result.objectStoreNames.contains(CHUNKS)) {
        request.result.createObjectStore(CHUNKS, { keyPath: ['id', 'offset'] });
      }
      request.result.createObjectStore(MANIFESTS, { keyPath: ['id', 'page'] });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { database = undefined; reject(request.error); };
  });
}

export function complete(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    // A request error bubbles before the transaction has its error. Wait for the rollback so
    // callers receive the real DOMException and can safely start a replacement transaction.
    transaction.onabort = () => reject(transaction.error ?? new Error('Download storage aborted'));
  });
}

export function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
const chunkRange = (id: string) => IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]);

export async function listDownloads(): Promise<DownloadTask[]> {
  const db = await openDownloadDatabase();
  return result(db.transaction(TASKS).objectStore(TASKS).getAll());
}
export async function storeDownload(task: DownloadTask) {
  const db = await openDownloadDatabase();
  const transaction = db.transaction(TASKS, 'readwrite');
  transaction.objectStore(TASKS).put(task);
  await complete(transaction);
}

/** Commit bytes and their resume offset atomically, including when the tab is closed mid-write. */
export async function storeChunk(task: DownloadTask, offset: number, data: string | Blob) {
  const blob = typeof data === 'string'
    ? new Blob([Uint8Array.from(atob(data), character => character.charCodeAt(0))]) : data;
  try { await writeChunk(task, offset, blob); }
  catch (error) {
    // Some WebKit stores support IndexedDB but reject Blob values, including in private sessions.
    // Retry the whole atomic write as structured binary data, never just the task record.
    if (!(error instanceof DOMException) || !['UnknownError', 'DataCloneError'].includes(error.name)) throw error;
    await writeChunk(task, offset, await blob.arrayBuffer());
  }
}

async function writeChunk(task: DownloadTask, offset: number, blob: Blob | ArrayBuffer) {
  const db = await openDownloadDatabase();
  const transaction = db.transaction([TASKS, CHUNKS], 'readwrite');
  try {
    transaction.objectStore(CHUNKS).put({ id: task.id, offset, blob });
    transaction.objectStore(TASKS).put(task);
  } catch (error) {
    // A synchronous failure on the second put would commit an orphaned file without an explicit abort.
    transaction.abort();
    throw error;
  }
  await complete(transaction);
}

export async function resetDownload(task: DownloadTask) {
  const db = await openDownloadDatabase();
  const transaction = db.transaction([TASKS, CHUNKS], 'readwrite');
  transaction.objectStore(CHUNKS).delete(chunkRange(task.id));
  transaction.objectStore(TASKS).put(task);
  await complete(transaction);
}

export async function deleteDownload(id: string) {
  const db = await openDownloadDatabase();
  const transaction = db.transaction([TASKS, CHUNKS, MANIFESTS], 'readwrite');
  transaction.objectStore(CHUNKS).delete(chunkRange(id));
  transaction.objectStore(TASKS).delete(id);
  transaction.objectStore(MANIFESTS).delete(chunkRange(id));
  await complete(transaction);
}

export async function readStoredBlock(id: string, offset: number): Promise<Blob | undefined> {
  const db = await openDownloadDatabase();
  const chunk = await result<StoredChunk | undefined>(db.transaction(CHUNKS).objectStore(CHUNKS).get([id, offset]));
  return chunk?.blob instanceof ArrayBuffer ? new Blob([chunk.blob]) : chunk?.blob;
}

export async function downloadContent(task: DownloadTask) {
  const db = await openDownloadDatabase();
  const chunks: StoredChunk[] = await result(
    db.transaction(CHUNKS).objectStore(CHUNKS).getAll(chunkRange(task.id)));
  let offset = 0;
  for (const chunk of chunks) {
    bulkAssert(chunk.offset === offset, 'INTEGRITY_FAILED');
    offset += chunk.blob instanceof ArrayBuffer ? chunk.blob.byteLength : chunk.blob.size;
  }
  bulkAssert(offset === task.size, 'INTEGRITY_FAILED');
  return new Blob(chunks.map(chunk => chunk.blob), { type: task.mimeType });
}
