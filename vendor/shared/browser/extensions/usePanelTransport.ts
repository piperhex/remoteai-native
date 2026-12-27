import { randomUUID } from '../../crypto/randomUUID';
import { useContext, useEffect, useRef, useState } from 'react';
import { BrowserClientContext } from '../../file-preview/workspace/browserClient';
import type { PanelCommand, PanelOpen } from './model';
import type { BrowserEvent } from '../automation';
import { command } from './transfer';

type PanelTarget = Omit<PanelOpen, 'action' | 'extension'>;
type PanelSession = { session: string; open: Promise<unknown>; closed: boolean; url?: string };

export function usePanelTransport(extension: string | undefined, target: PanelTarget = {},
  onEvent?: (event: BrowserEvent) => void) {
  const client = useContext(BrowserClientContext);
  const [state, setState] = useState({ session: '', ready: false, panelActivity: false, failed: false });
  const current = useRef<PanelSession>();
  const latest = useRef({ target, onEvent }); latest.current = { target, onEvent };
  const { popupUrl, tabId, viewerSession } = target;
  const options = target.optionsUrl !== undefined;
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    const session = randomUUID();
    setState({ session, ready: false, panelActivity: false, failed: false });
    const start = { ...latest.current.target, action: 'open' as const, extension };
    const subscription = latest.current.onEvent && client.subscribe(event => {
      if (!('session' in event) || event.session !== session || current.current !== instance || instance.closed) return;
      if (event.type === 'extensionOptionsLocation') instance.url = event.url;
      latest.current.onEvent?.(event);
    });
    const open = Promise.resolve(subscription).then(() => command(client, { action: 'panel', session, command: start }));
    const instance: PanelSession = { session, open, closed: false, url: start.optionsUrl }; current.current = instance;
    void open.then(reply => {
      if (!instance.closed) setState({ session, ready: true, panelActivity: reply.panelActivity === true, failed: false });
    }).catch(() => { if (!instance.closed) setState({ session, ready: false, panelActivity: false, failed: true }); });
    return () => {
      instance.closed = true;
      void subscription?.then(stop => stop()).catch(() => {});
      // Close even after an uncertain open response; the session ID is unique to this panel.
      void open.catch(() => {}).then(() => command(client, { action: 'panel', session, command: { action: 'close' } }))
        .catch(() => command(client, { action: 'panel', session, command: { action: 'close' } }))
        .catch(error => console.warn('Browser panel cleanup failed', error));
    };
  }, [client, extension, options, popupUrl, tabId, viewerSession]);
  const request = async (input: PanelCommand) => {
    const instance = current.current;
    if (!instance || instance.closed) throw new Error('Browser panel unavailable');
    await instance.open;
    if (instance.closed) throw new Error('Browser panel closed');
    return command(client, { action: 'panel', session: instance.session, command: input });
  };
  const send = (input: PanelCommand) => {
    const instance = current.current;
    queue.current = queue.current.then(() => {
      if (current.current !== instance || instance?.closed) return;
      return request(input);
    }).then(() => {}).catch(() => {
      if (current.current === instance && !instance?.closed) setState(value => ({ ...value, failed: true }));
    });
  };
  useEffect(() => {
    const url = target.optionsUrl, instance = current.current;
    if (!url || !state.ready || !instance || instance.session !== state.session || instance.url === url) return;
    instance.url = url;
    send({ action: 'open', extension, optionsUrl: url });
  }, [target.optionsUrl, state.ready, state.session, extension]);
  return { ...state, native: client.native, request, send };
}
