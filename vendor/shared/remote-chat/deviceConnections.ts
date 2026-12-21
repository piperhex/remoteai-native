import { createContext, useContext, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { DraftScopes } from './client/draftScopes';
import type { ChatComputer } from './devices';
import type { ConnectionMode } from './protocol';
import type { useChatTarget } from './useChatTarget';

interface Connection {
  hostId?: string;
  phoneId?: string;
  disconnect?: () => void;
  detachPhone: () => void;
}

/** A workspace owns one connection per computer. Several computers may operate the same phone. */
export class DeviceConnections {
  readonly drafts = new Map<string, Map<string, DraftScopes>>();
  private readonly sessions = new Set<Connection>();
  private readonly listeners = new Set<() => void>();
  private ids = new Set<string>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  snapshot = (): ReadonlySet<string> => this.ids;

  register(connection: Connection) {
    this.sessions.add(connection);
    this.publish();
    return () => {
      if (this.sessions.delete(connection)) this.publish();
    };
  }

  disconnect = (id: string) => {
    for (const session of [...this.sessions]) {
      if (session.hostId === id) session.disconnect?.();
      else if (session.phoneId === id) session.detachPhone();
    }
  };

  private publish() {
    const ids = new Set<string>();
    for (const { hostId, phoneId } of this.sessions) {
      if (hostId) ids.add(hostId);
      if (phoneId) ids.add(phoneId);
    }
    this.ids = ids;
    for (const listener of this.listeners) listener();
  }
}

export const ChatConnections = createContext<DeviceConnections | null>(null);

/** Dropping the transport keeps unsent edits until the device leaves the directory or the account changes. */
export function useDeviceConnections(scope: string, devices: readonly ChatComputer[]) {
  const links = useMemo(() => new DeviceConnections(), [scope]);
  useLayoutEffect(() => {
    const available = new Set(devices.map(device => device.deviceId));
    for (const id of links.drafts.keys()) {
      if (!available.has(id)) links.drafts.delete(id);
    }
  }, [links, devices]);
  return links;
}

/** Only the mounted AgentHub clients report links. Cloud presence alone never opens a session. */
export function useDeviceConnection({ connected, hostId, phoneId, disconnect, detachPhone }: Connection & {
  connected: boolean;
}) {
  const links = useContext(ChatConnections);
  const actions = useRef({ disconnect, detachPhone });
  useLayoutEffect(() => { actions.current = { disconnect, detachPhone }; });
  useLayoutEffect(() => {
    if (!connected || !links || (!hostId && !phoneId)) return;
    return links.register({
      hostId, phoneId, disconnect: () => actions.current.disconnect?.(),
      detachPhone: () => actions.current.detachPhone(),
    });
  }, [links, connected, hostId, phoneId]);
}

export function useRemoteDeviceConnection(options: {
  hostId: string; mode: ConnectionMode; target: ReturnType<typeof useChatTarget>;
  disconnect?: () => void; chooseHost: () => void;
}) {
  const { hostId, mode, target, disconnect, chooseHost } = options;
  useDeviceConnection({
    hostId, phoneId: target.phone?.deviceId, disconnect,
    connected: mode === 'direct' || mode === 'relay',
    detachPhone: () => {
      if (target.selected) chooseHost();
      else target.clearPhone();
    },
  });
}

const empty = new DeviceConnections();

export function useDeviceLinks() {
  const store = useContext(ChatConnections) ?? empty;
  const ids = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  return (device: ChatComputer) => {
    const connected = device.online && ids.has(device.deviceId);
    return { connected, disconnect: () => store.disconnect(device.deviceId) };
  };
}

export type DeviceLink = ReturnType<ReturnType<typeof useDeviceLinks>>;
