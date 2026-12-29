import type { ChatConnection, ConnectionEvents } from './connection';
import { chatHandshake } from '../handshake';

const RETRY_DELAY_MS = 5_000;

export type DeviceConnectionFactory = (events: ConnectionEvents) => ChatConnection;

/** Negotiate a shared device connection without selecting a thread or loading chat history. */
export function createDeviceConnection(
  create: DeviceConnectionFactory, retryError: string, onEvent?: ConnectionEvents['event'],
) {
  let state = { ready: false, error: '' };
  let active = false;
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let negotiating: number | undefined;
  const listeners = new Set<() => void>();
  const update = (patch: Partial<typeof state>) => {
    state = { ...state, ...patch };
    listeners.forEach(listener => listener());
  };
  const negotiate = async () => {
    if (!active || state.ready || negotiating === generation) return;
    const version = generation;
    negotiating = version;
    try {
      // Repeating connect on an established chat would reset its directory subscriptions on older hosts.
      if (!connection.capabilitiesKnown) {
        const capabilities = await connection.request<unknown>('connect', chatHandshake);
        if (!active || version !== generation) return;
        connection.setBulkSupport(capabilities);
      }
      update({ ready: true, error: '' });
    } catch {
      if (!active || version !== generation) return;
      update({ ready: false, error: retryError });
      timer = setTimeout(() => { void negotiate(); }, RETRY_DELAY_MS);
    } finally { if (negotiating === version) negotiating = undefined; }
  };
  const connection = create({ ready: () => { clearTimeout(timer); void negotiate(); }, event: onEvent ?? (() => {}),
    mode: mode => {
      if (mode === 'direct' || mode === 'relay') { void negotiate(); return; }
      generation += 1; clearTimeout(timer); update({ ready: false });
    }, error: error => update({ error }) });
  return {
    connection,
    snapshot: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    start: () => { active = true; connection.start(); connection.retryNow(); },
    stop: () => { active = false; generation += 1; clearTimeout(timer); connection.stop(); update({ ready: false }); },
  };
}
