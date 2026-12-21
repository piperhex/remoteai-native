import type { AttachmentSink, AttachmentSource, LoungeAttachment } from './attachments';
import { imageAttachmentSource } from './imageAttachmentSource';
export interface AttachmentImageStore {
  get: (id: string) => Promise<string | undefined>;
  put: (id: string, uri: string) => Promise<void>;
  remove?: (id: string) => Promise<void>;
  subscribe?: (id: string, stored: (uri: string) => void) => () => void;
  sink: (file: LoungeAttachment) => Promise<AttachmentSink>;
  source?: (id: string) => Promise<AttachmentSource | undefined>;
}

function imageChannel() {
  if (typeof BroadcastChannel === 'undefined') return;
  try { return new BroadcastChannel('remoteai-lounge-images'); }
  catch { return; } // Storage remains usable in embedded browsers without cross-window messaging.
}

/** One listener per open archive, even when a long conversation contains many unavailable images. */
function browserImageNotifications(read: AttachmentImageStore['get']) {
  const watching = new Map<string, Set<(uri: string) => void>>();
  let channel: BroadcastChannel | undefined;
  const receive = ({ data }: MessageEvent<unknown>) => {
    if (typeof data !== 'string') return;
    const listeners = watching.get(data);
    if (!listeners) return;
    // Only trust the committed copy in this account's store. Notifications carry no image data.
    void read(data).then(uri => { if (uri) for (const notify of listeners) notify(uri); },
      () => { /* A failed cache lookup must not interrupt an active download. */ });
  };
  return (id: string, stored: (uri: string) => void) => {
    channel ??= imageChannel();
    if (!channel) return () => {};
    channel.onmessage = receive;
    const listeners = watching.get(id) ?? new Set();
    watching.set(id, listeners);
    listeners.add(stored);
    return () => {
      listeners.delete(stored);
      if (!listeners.size) watching.delete(id);
      if (!watching.size) { channel?.close(); channel = undefined; }
    };
  };
}

/** Images remain available offline in the receiving account's local archive. */
export function browserAttachmentImages(scope: string, sink: AttachmentImageStore['sink']): AttachmentImageStore {
  let opening: Promise<IDBDatabase> | undefined;
  const open = () => opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('remoteai-lounge-images', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('images');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { opening = undefined; reject(request.error); };
  });
  const store: AttachmentImageStore = { sink,
    get: async id => {
      const database = await open();
      return new Promise((resolve, reject) => {
        const request = database.transaction('images').objectStore('images').get([scope, id]);
        request.onsuccess = () => resolve(typeof request.result === 'string' ? request.result : undefined);
        request.onerror = () => reject(request.error);
      });
    },
    put: async (id, uri) => {
      await change(images => images.put(uri, [scope, id]));
      const channel = imageChannel();
      try { channel?.postMessage(id); }
      catch { /* The local write has already succeeded. */ }
      finally { channel?.close(); }
    },
    remove: id => change(images => images.delete([scope, id])),
  };
  async function change(write: (images: IDBObjectStore) => void) {
    const database = await open();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('images', 'readwrite');
      write(transaction.objectStore('images'));
      transaction.oncomplete = () => resolve();
      transaction.onabort = transaction.onerror = () => reject(transaction.error);
    });
  }
  store.subscribe = browserImageNotifications(store.get);
  store.source = async id => {
    const data = await store.get(id);
    return data ? imageAttachmentSource(data) : undefined;
  };
  return store;
}
