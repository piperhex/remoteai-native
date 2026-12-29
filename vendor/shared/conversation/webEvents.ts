import { listen } from '@tauri-apps/api/event';
import { openHostedEvents } from '../platform/hostedEvents';
import { isDesktopApp } from '../platform/localBackend';
import { onViewedThreadsChanged, viewedThreadIds } from './viewedThreads';

export class HostedEventsUnavailable extends Error {
  constructor(readonly retry: boolean) { super('Hosted events unavailable'); }
}

const RETRY_MS = 1_500;
const MAX_RETRY_MS = 30_000;
interface Cursor { streamId: string; sequence: number }
interface WebEvent { name: string; payload: unknown }
interface Batch { cursor: Cursor; reset: boolean; events: WebEvent[] }
type Subscriber = (payload: unknown) => void;
const subscribers = new Map<string, Set<Subscriber>>();
let session: ReturnType<typeof start> | undefined;
let connectionId: string | undefined;
const observers = new Set<(id?: string) => void>();

function notifyConnection(id?: string) {
  connectionId = id;
  observers.forEach(observer => observer(id));
}

/** Scope hosted subscriptions to the GUI socket so the host can release them on disconnect. */
export function observeHostedConnection(observer: (id?: string) => void) {
  observers.add(observer);
  if (connectionId) observer(connectionId);
  return () => { observers.delete(observer); };
}

function deliver(name: string, payload: unknown) {
  subscribers.get(name)?.forEach(callback => callback(payload));
}

function connection(method: string) {
  deliver('codex-gui-event', { method, params: {} });
}

function receive(batch: Batch, interrupted: boolean, restarted: boolean) {
  if (!batch.reset && !interrupted) {
    batch.events.forEach(event => deliver(event.name, event.payload));
    return;
  }
  if (!interrupted) connection('connection/closed');
  connection('connection/restored');
  // Re-read authoritative snapshots on a gap. Completion is an edge event, recoverable only
  // when the server still holds a continuous replay from the last acknowledged cursor.
  deliver('hosted-events-restored', restarted ? { restarted } : undefined);
  if (!batch.reset) batch.events.filter(event => event.name === 'codex-gui-completion')
    .forEach(event => deliver(event.name, event.payload));
}

function start() {
  let cursor: Cursor | undefined;
  let socket: ReturnType<typeof openHostedEvents> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let interrupted = false;
  let delay = RETRY_MS;
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const ready = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
  const connect = () => {
    socket = openHostedEvents({
      subscribe: () => ({ channel: 'gui', cursor, viewedThreads: viewedThreadIds() }),
      ready: notifyConnection,
      event: deliver,
      batch(data) {
        const batch = data as Batch;
        if (!batch?.cursor || !Number.isSafeInteger(batch.cursor.sequence) ||
          typeof batch.cursor.streamId !== 'string' || !Array.isArray(batch.events)) {
          throw new Error('Invalid event batch');
        }
        if (stopped) return;
        const restarted = !!cursor && cursor.streamId !== batch.cursor.streamId;
        cursor = batch.cursor;
        receive(batch, interrupted, restarted);
        interrupted = false;
        delay = RETRY_MS;
        resolve();
      },
      disconnected(reconnect) {
        if (stopped) return;
        notifyConnection();
        if (!cursor) { reject(new HostedEventsUnavailable(reconnect)); return; }
        if (!interrupted) connection('connection/closed');
        interrupted = true;
        if (reconnect) retry = setTimeout(connect, delay);
        delay = Math.min(delay * 2, MAX_RETRY_MS);
      },
    });
  };
  const unwatch = onViewedThreadsChanged(() => socket?.update());
  connect();
  return { ready, stop() {
    stopped = true;
    clearTimeout(retry);
    unwatch();
    socket?.close();
    notifyConnection();
  } };
}

function addListener(name: string, receive: Subscriber) {
  const listeners = subscribers.get(name) ?? new Set<Subscriber>();
  listeners.add(receive);
  subscribers.set(name, listeners);
  return () => {
    if (!listeners.delete(receive)) return;
    if (!listeners.size && subscribers.get(name) === listeners) subscribers.delete(name);
    if (!subscribers.size) { session?.stop(); session = undefined; }
  };
}

export async function subscribeGuiEvent<T>(name: string, callback: (payload: T) => void, restored?: () => void) {
  if (isDesktopApp) return listen<T>(name, ({ payload }) => callback(payload));
  const remove = addListener(name, payload => callback(payload as T));
  const removeRecovery = restored && addListener('hosted-events-restored', () => restored());
  const stop = () => { removeRecovery?.(); remove(); };
  try {
    // Establish the replay cursor before starting Codex so early notifications cannot be lost.
    await (session ??= start()).ready;
  } catch (error) { stop(); throw error; }
  return stop;
}
