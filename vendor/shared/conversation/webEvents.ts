import { listen } from "@tauri-apps/api/event";
import { invoke, isDesktopApp } from "../platform/localBackend";
import { viewedThreadIds } from './viewedThreads';

const POLL_INTERVAL_MS = 250;
const RETRY_INTERVAL_MS = 1500;
const LONG_POLL_WAIT_MS = 25_000;
interface Cursor { streamId: string; sequence: number }
interface WebEvent { name: string; payload: unknown }
interface Batch { cursor: Cursor; reset: boolean; events: WebEvent[]; waitSupported?: boolean }
type Subscriber = (payload: unknown) => void;
const subscribers = new Map<string, Set<Subscriber>>();
let cursor: Cursor | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let pending: Promise<void> | undefined;
let interrupted = false;
let waitSupported = false;
let generation = 0;
let controller: AbortController | undefined;

function deliver(name: string, payload: unknown) {
  subscribers.get(name)?.forEach((callback) => callback(payload));
}

function connection(method: string) {
  deliver("codex-gui-event", { method, params: {} });
}

function schedule(delay = POLL_INTERVAL_MS) {
  clearTimeout(timer);
  if (subscribers.size) timer = setTimeout(() => void poll(), delay);
}

async function poll() {
  if (pending) return pending;
  const current = generation;
  const abort = new AbortController();
  controller = abort;
  let delay = POLL_INTERVAL_MS;
  pending = (async () => {
    try {
      const args = { cursor, viewedThreads: viewedThreadIds() };
      const batch = waitSupported
        ? await invoke<Batch>("codex_gui_events", { ...args, waitMs: LONG_POLL_WAIT_MS }, { signal: abort.signal })
        : await invoke<Batch>("codex_gui_events", args);
      if (!subscribers.size || current !== generation) return;
      waitSupported = batch.waitSupported === true;
      delay = waitSupported ? 0 : POLL_INTERVAL_MS;
      cursor = batch.cursor;
      if (batch.reset || interrupted) {
        // Re-read authoritative thread state before accepting more deltas after a gap.
        connection("connection/closed");
        connection("connection/restored");
        // Completion has no authoritative unread snapshot. A continuous replay still owns these
        // edge events, while a reset may contain obsolete notifications and must discard them.
        if (!batch.reset) batch.events.filter(event => event.name === 'codex-gui-completion')
          .forEach(event => deliver(event.name, event.payload));
      } else {
        batch.events.forEach((event) => deliver(event.name, event.payload));
      }
      interrupted = false;
    } catch (error) {
      if (!subscribers.size || current !== generation) return;
      if (!cursor) throw error;
      if (!interrupted) connection("connection/closed");
      interrupted = true;
      delay = RETRY_INTERVAL_MS;
    }
  })().finally(() => {
    if (current !== generation) return;
    pending = undefined;
    controller = undefined;
    schedule(delay);
  });
  return pending;
}

export async function subscribeGuiEvent<T>(name: string, callback: (payload: T) => void) {
  if (isDesktopApp) return listen<T>(name, ({ payload }) => callback(payload));
  const receive: Subscriber = (payload) => callback(payload as T);
  const listeners = subscribers.get(name) ?? new Set<Subscriber>();
  listeners.add(receive);
  subscribers.set(name, listeners);
  const stop = () => {
    listeners.delete(receive);
    if (!listeners.size && subscribers.get(name) === listeners) subscribers.delete(name);
    if (!subscribers.size) {
      clearTimeout(timer);
      generation += 1;
      controller?.abort();
      controller = undefined;
      pending = undefined;
      cursor = undefined;
      interrupted = false;
      waitSupported = false;
    }
  };
  try {
    // Establish the replay cursor before starting Codex so early notifications cannot be lost.
    if (!cursor) await poll();
  } catch (error) { stop(); throw error; }
  return stop;
}
