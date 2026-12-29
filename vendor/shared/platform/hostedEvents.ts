import { HostedAccessRejected, isHostedWebApp, requestWithHostedWebApiKey } from './localBackend';

const HANDSHAKE_MS = 15_000;
const PATH = '/api/v1/hosted-events';
type Subscription = { channel: 'gui'; viewedThreads: string[]; cursor?: { streamId: string; sequence: number } }
  | { channel: 'streams'; streams: { id: string; token: string; cursor: number }[] };
interface Options {
  subscribe(): Subscription;
  ready?(connectionId?: string): void;
  batch(data: unknown): void;
  event?(name: string, payload: unknown): void;
  disconnected(retry: boolean): void;
}

/** Authenticate only after a same-origin upgrade. Never place the access key in the URL or logs. */
export function openHostedEvents(options: Options) {
  const abort = new AbortController();
  let socket: WebSocket | undefined;
  let ready = false;
  let changed = false;
  let stopped = false;
  const close = () => {
    stopped = true;
    abort.abort();
    socket?.close();
  };
  const fail = (retry: boolean) => {
    if (stopped) return;
    close();
    options.disconnected(retry);
  };
  const update = () => {
    if (!ready) { changed = true; return; }
    try { socket?.send(JSON.stringify({ type: 'subscribe', ...options.subscribe() })); }
    catch { fail(true); }
  };
  const connect = (key: string) => new Promise<{ ok: boolean; status: number }>((resolve, reject) => {
    abort.signal.throwIfAborted();
    const url = new URL(PATH, window.location.href);
    if (!isHostedWebApp || !['http:', 'https:'].includes(url.protocol)) throw new Error('Hosted access required');
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.username = url.password = '';
    const current = socket = new WebSocket(url.href);
    const timeout = setTimeout(() => { current.close(); reject(new Error('Event handshake timeout')); }, HANDSHAKE_MS);
    const cancel = () => { clearTimeout(timeout); reject(abort.signal.reason); };
    abort.signal.addEventListener('abort', cancel, { once: true });
    const cleanup = () => {
      abort.signal.removeEventListener('abort', cancel);
      clearTimeout(timeout);
    };
    current.onopen = () => {
      if (stopped || current !== socket || current.url !== url.href) { current.close(); return; }
      changed = false;
      try { current.send(JSON.stringify({ type: 'subscribe', ...options.subscribe(), accessKey: key || undefined })); }
      catch { current.close(); }
    };
    current.onmessage = event => {
      if (stopped || current !== socket) return;
      try {
        const frame = JSON.parse(event.data) as { type: string; data?: unknown; connectionId?: string; name?: string; payload?: unknown };
        if (!ready && frame.type === 'ready') {
          cleanup();
          ready = true;
          resolve({ ok: true, status: 101 });
          options.ready?.(frame.connectionId);
          if (changed) update();
        } else if (ready && frame.type === 'batch') options.batch(frame.data);
        else if (ready && frame.type === 'event' && options.event && typeof frame.name === 'string') {
          options.event(frame.name, frame.payload);
        } else fail(false);
      } catch { fail(false); }
    };
    current.onclose = event => {
      cleanup();
      if (stopped || current !== socket) return;
      if (ready) fail(event.code !== 1008 && event.code !== 4001);
      else if (event.code === 1008) resolve({ ok: false, status: 403 });
      else if (event.code === 4001) resolve({ ok: false, status: 401 });
      else reject(new Error('Hosted event connection closed'));
    };
  });
  void requestWithHostedWebApiKey(connect, abort.signal)
    .then(result => { if (!result.ok) fail(false); })
    .catch(error => fail(!(error instanceof HostedAccessRejected) && !abort.signal.aborted));
  return { update, close };
}
