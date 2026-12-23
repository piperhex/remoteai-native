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

interface OperatorState {
  connected: boolean;
  phones: Set<string>;
}

/** A workspace owns one connection per computer. Several computers may operate the same phone. */
export class DeviceConnections {
  readonly drafts = new Map<string, Map<string, DraftScopes>>();
  private readonly sessions = new Map<Connection, OperatorState>();
  private readonly listeners = new Set<() => void>();
  private hosts?: Map<string, boolean>;
  private ids = new Set<string>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  snapshot = (): ReadonlySet<string> => this.ids;

  updateDevices(devices: readonly ChatComputer[]) {
    this.hosts = new Map(devices.map(device => [device.deviceId, device.online]));
    for (const id of this.drafts.keys()) {
      if (!this.hosts.has(id)) this.drafts.delete(id);
    }
    this.publish();
  }

  register(connection: Connection, operator: OperatorState = { connected: true, phones: new Set() }) {
    if (operator.connected && connection.phoneId) operator.phones.add(connection.phoneId);
    this.sessions.set(connection, operator);
    this.publish();
    return () => {
      if (this.sessions.delete(connection)) this.publish();
    };
  }

  disconnect = (id: string) => {
    let detached = false;
    for (const [session, operator] of [...this.sessions]) {
      if (session.hostId === id && operator.connected) session.disconnect?.();
      if (!operator.phones.delete(id)) continue;
      detached = true;
      // Detaching a background phone must not navigate away from the current chat.
      if (session.phoneId === id) session.detachPhone();
    }
    if (detached) this.publish();
  };

  private publish() {
    const ids = new Set<string>();
    for (const [{ hostId }, { connected, phones }] of this.sessions) {
      // Presence can report a host going offline before its transport notices the loss.
      if (!connected || (hostId && this.hosts && !this.hosts.get(hostId))) continue;
      if (hostId) ids.add(hostId);
      for (const id of phones) ids.add(id);
    }
    if (ids.size === this.ids.size && [...ids].every(id => this.ids.has(id))) return;
    this.ids = ids;
    for (const listener of this.listeners) listener();
  }
}

export const ChatConnections = createContext<DeviceConnections | null>(null);

/** Dropping the transport keeps unsent edits until the device leaves the directory or the account changes. */
export function useDeviceConnections(scope: string, devices: readonly ChatComputer[]) {
  const links = useMemo(() => new DeviceConnections(), [scope]);
  useLayoutEffect(() => links.updateDevices(devices), [links, devices]);
  return links;
}

/** Only the mounted AgentHub clients report links. Cloud presence alone never opens a session. */
export function useDeviceConnection({ connected, hostId, phoneId, disconnect, detachPhone }: Connection & {
  connected: boolean;
}) {
  const links = useContext(ChatConnections);
  // Changing chat targets can restart the transport. Bindings belong to the mounted operator and account.
  const phones = useMemo(() => new Set<string>(), [links, hostId]);
  const actions = useRef({ disconnect, detachPhone });
  useLayoutEffect(() => { actions.current = { disconnect, detachPhone }; });
  useLayoutEffect(() => {
    if (!links || (!hostId && !phoneId && !phones.size)) return;
    return links.register({
      hostId, phoneId, disconnect: () => actions.current.disconnect?.(),
      detachPhone: () => actions.current.detachPhone(),
    }, { connected, phones });
  }, [links, connected, hostId, phoneId, phones]);
}

export function useRemoteDeviceConnection(options: {
  hostId: string; mode: ConnectionMode; target: ReturnType<typeof useChatTarget>;
  disconnect?: () => void; chooseHost: () => void;
}) {
  const { hostId, mode, target, disconnect, chooseHost } = options;
  useDeviceConnection({
    hostId, phoneId: target.phone?.online ? target.phone.deviceId : undefined, disconnect,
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
