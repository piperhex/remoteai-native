import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createDeviceConnection, type DeviceConnectionFactory } from '../remote-chat/client/deviceConnection';
import { createAccountTransports } from '../remote-chat/client/guiAccounts';
import { GUI_ACCOUNTS_EVENT } from '../remote-chat/guiAccounts';
import { GuiToolUpdates, TOOL_EVENT } from '../remote-chat/toolUpdates';

/** A scoped connection to one computer. Account management never needs a conversation or its history. */
export function useAccountConnection(create: DeviceConnectionFactory, enabled: boolean) {
  const [revision, setRevision] = useState(0);
  const controller = useMemo(() => {
    function send<T>(body: unknown): Promise<T> { return connection.request<T>('request', body); }
    const tools = new GuiToolUpdates(send);
    const { connection, ...session } = createDeviceConnection(create, 'client.settings.connecting', event => {
      if (!session.snapshot().ready || !event || typeof event !== 'object' || !('method' in event)) return;
      if (event.method === GUI_ACCOUNTS_EVENT) setRevision(value => value + 1);
      if (event.method === TOOL_EVENT && 'params' in event) tools.receive(event.params);
    });
    session.subscribe(() => {
      tools.supported = connection.supportsGuiToolWatch;
      tools.setConnected(session.snapshot().ready);
    });
    return { ...session, ...createAccountTransports(send, tools.watch),
      stop: () => { tools.setConnected(false); session.stop(); } };
  }, [create]);
  const { ready } = useSyncExternalStore(controller.subscribe, controller.snapshot);
  useEffect(() => {
    if (!enabled) return;
    controller.start();
    return controller.stop;
  }, [controller, enabled]);
  return { controller, ready: enabled && ready, revision };
}
