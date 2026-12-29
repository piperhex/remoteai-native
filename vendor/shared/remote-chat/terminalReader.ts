import type { GuiToolsClient } from './guiTools';
import type { TerminalEvent, TerminalRead, TerminalViewport } from '../terminal/types';

/** Each attachment owns one cursor. Reconnecting a subscription resumes at the last delivered event. */
export function readTerminal(options: {
  client: Pick<GuiToolsClient['terminal'], 'read' | 'watch'>; id: string; onEvent: (event: TerminalEvent) => void;
  viewport?: TerminalViewport; token?: () => string | undefined;
}) {
  let stopped = false;
  let connected = true;
  let legacy = false;
  let generation = 0;
  let cancel: (() => void) | undefined;
  let reading = false;
  let queued = false;
  const body = { operation: 'guiTerminalRead', id: options.id, cursor: 0, viewport: options.viewport,
    token: options.token?.() };
  const stop = () => { stopped = true; generation++; cancel?.(); };
  const disconnected = () => {
    if (!stopped && connected) options.onEvent({ type: 'connection', connected: false });
    connected = false;
  };
  const receive = (result: TerminalRead) => {
    if (stopped) return;
    if (!result.found) { options.onEvent({ type: 'exit', code: null }); stop(); return; }
    if (!connected) options.onEvent({ type: 'connection', connected: true });
    connected = true;
    body.cursor = result.cursor;
    if (result.truncated) options.onEvent({ type: 'reset' });
    for (const event of result.events) {
      if (stopped) break;
      options.onEvent(event);
      if (event.type === 'exit') stop();
    }
  };
  // Legacy hosts only supply a snapshot on attachment or explicit terminal interaction.
  const legacySnapshot = async () => {
    if (stopped || !legacy) return;
    if (reading) { queued = true; return; }
    reading = true;
    try {
      const data = options.viewport
        ? await options.client.read(options.id, body.cursor, options.token?.(), options.viewport)
        : await options.client.read(options.id, body.cursor, options.token?.());
      receive(data);
    }
    catch { disconnected(); }
    finally {
      reading = false;
      if (queued) { queued = false; void legacySnapshot(); }
    }
  };
  const refresh = () => {
    if (stopped) return;
    if (legacy) { void legacySnapshot(); return; }
    const current = ++generation;
    cancel?.();
    cancel = undefined;
    body.token = options.token?.();
    const fallback = () => {
      if (stopped || legacy || generation !== current) return;
      legacy = true;
      generation++;
      cancel?.();
      cancel = undefined;
      void legacySnapshot();
    };
    if (!options.client.watch) { fallback(); return; }
    const unsubscribe = options.client.watch<TerminalRead>(body,
      data => { if (current === generation) receive(data); },
      reason => { if (reason === 'legacy') fallback(); else if (current === generation) disconnected(); },
      () => { if (current === generation) disconnected(); });
    if (stopped || generation !== current) unsubscribe();
    else cancel = unsubscribe;
  };
  refresh();
  return Object.assign(stop, { refresh, legacySnapshot });
}
