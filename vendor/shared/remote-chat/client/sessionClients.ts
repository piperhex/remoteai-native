import type { ConnectionEndpoints } from '../connectionEndpoints';
import type { ConnectionPublicEndpoints } from '../publicEndpoints';
import type { ConnectionStage } from '../connectionHealth';
import type { ConnectionMode, RpcMessage } from '../protocol';
import type { RelayIssue } from '../relayUsage';
import type { TaskDelivery } from '../taskDelivery';
import type { TransferProgress, UploadProgress } from '../uploadProgress';
import { ChatRpc } from '../rpc';
import { chatHandshake, validateChatHandshake } from '../handshake';
import { CONNECTION_ERRORS } from '../connectionErrors';
import { ClientRequests, type InterruptBulk } from './clientRequests';

export interface ConnectionEvents {
  relayIssue?: (issue: RelayIssue | null) => void;
  directEndpoints?: (value?: ConnectionEndpoints) => void;
  publicEndpoints?: (value: ConnectionPublicEndpoints) => void;
  stage?: (stage: ConnectionStage) => void;
  delivery?: (value: TaskDelivery) => void;
  upload?: (progress: UploadProgress) => void;
  mode: (mode: ConnectionMode) => void;
  ready: () => void;
  event: (event: unknown) => void;
  error: (message: string) => void;
  retryAt?: (timestamp: number | null) => void;
}

export interface SessionClient {
  events: ConnectionEvents;
  ready: boolean;
  requests?: ClientRequests;
}

type Send = (message: RpcMessage, progress?: TransferProgress) => Promise<void>;

/** Only connection state is replayable. Never replay an event, approval, upload or task receipt. */
export class SessionClients {
  private readonly members = new Set<SessionClient>();
  private readonly routes = new Map<string, ChatRpc>();
  private currentMode?: ConnectionMode;
  private currentStage?: ConnectionStage;
  private currentIssue: RelayIssue | null = null;
  private direct?: ConnectionEndpoints;
  private addresses?: ConnectionPublicEndpoints;
  private retry: number | null = null;
  private failure?: string;
  private nextId = 0;
  private transport?: { prefix: string; send: Send; control: ChatRpc; streams?: ChatRpc };
  private handshake?: Promise<unknown>;
  private capabilities?: { portStreams: boolean; fileBulk: boolean; guiToolWatch: boolean };

  constructor(private readonly interruptBulk?: InterruptBulk) {}

  get empty() { return this.members.size === 0; }
  get portStreams() { return this.capabilities?.portStreams === true; }
  get fileBulk() { return this.capabilities?.fileBulk === true; }
  get guiToolWatch() { return this.capabilities?.guiToolWatch === true; }
  get negotiated() { return !!this.capabilities; }

  add(client: SessionClient) {
    this.members.add(client);
    this.bind(client);
    const { events } = client;
    if (this.currentStage) events.stage?.(this.currentStage);
    if (this.currentMode) events.mode(this.currentMode);
    if (this.direct) events.directEndpoints?.(this.direct);
    if (this.addresses) events.publicEndpoints?.(this.addresses);
    if (this.currentIssue) events.relayIssue?.(this.currentIssue);
    if (this.failure) events.error(this.failure);
    if (this.retry) events.retryAt?.(this.retry);
    if (this.currentMode === 'relay' || this.currentMode === 'direct') this.notifyReady(client);
  }

  remove(client: SessionClient) {
    this.members.delete(client);
    if (client.requests) this.routes.delete(client.requests.rpc.prefix);
    client.requests?.close(!this.empty, this.interruptBulk);
    client.requests = undefined;
  }

  paired(publicKey: string, send: Send) {
    const prefix = publicKey.slice(0, 24);
    const control = new ChatRpc({ prefix, send, event: () => {} });
    this.routes.set(prefix, control);
    this.transport = { prefix, send, control };
    for (const client of this.members) this.bind(client);
  }

  private bind(client: SessionClient) {
    if (!this.transport) return;
    const { prefix, send, control } = this.transport;
    // Never recycle an id after detaching. Late replies must not settle a replacement client's RPC.
    const rpc = new ChatRpc({ prefix: `${prefix}-${++this.nextId}`, send,
      delivery: client.events.delivery, event: client.events.event });
    this.routes.set(rpc.prefix, rpc);
    client.requests = new ClientRequests(rpc, control, client.events.upload);
  }

  setBulkSupport(value: unknown) {
    const capabilities = value as { portStreamsV1?: unknown; fileBulkV1?: unknown; guiToolWatchV1?: unknown } | null;
    this.capabilities = { portStreams: capabilities?.portStreamsV1 === true,
      fileBulk: capabilities?.fileBulkV1 === true, guiToolWatch: capabilities?.guiToolWatchV1 === true };
  }

  /** Share the in-flight handshake only. A newly opened chat still needs a fresh approvals snapshot. */
  connect() {
    if (this.handshake) return this.handshake;
    const transport = this.transport;
    if (!transport) return Promise.reject(new Error(CONNECTION_ERRORS.interrupted));
    const pending = transport.control.request('connect', chatHandshake).then(value => {
      validateChatHandshake(value);
      if (this.transport === transport) this.setBulkSupport(value);
      return value;
    }).finally(() => { if (this.handshake === pending) this.handshake = undefined; });
    this.handshake = pending;
    return pending;
  }

  streamRequest<T>(body: object) {
    const transport = this.transport;
    if (!transport) return Promise.reject(new Error(CONNECTION_ERRORS.interrupted));
    // A burst of stream opens or closes must leave room for chat setup and resource cleanup.
    if (!transport.streams) {
      transport.streams = new ChatRpc({ prefix: `${transport.prefix}-streams`, send: transport.send, event() {} });
      this.routes.set(transport.streams.prefix, transport.streams);
    }
    return transport.streams.request<T>('request', body);
  }

  receive(message: RpcMessage) {
    if (message.kind === 'response' && typeof message.id === 'string') {
      const prefix = message.id.slice(0, message.id.lastIndexOf(':'));
      this.routes.get(prefix)?.receive(message);
    }
    if (message.kind === 'event') {
      for (const client of this.members) client.requests?.rpc.receive(message);
    }
  }

  mode(mode: ConnectionMode) {
    this.currentMode = mode;
    if (mode === 'direct' || mode === 'relay') this.failure = undefined;
    for (const client of this.members) client.events.mode(mode);
  }

  ready(legacy: boolean) {
    if (legacy) for (const rpc of this.routes.values()) rpc.retry();
    for (const client of this.members) {
      if (legacy) client.ready = false;
      this.notifyReady(client);
    }
  }

  private notifyReady(client: SessionClient) {
    if (!client.requests || client.ready) return;
    client.ready = true;
    client.events.ready();
  }

  stage(stage: ConnectionStage) {
    if (stage === 'login') this.failure = undefined;
    this.currentStage = stage;
    for (const client of this.members) client.events.stage?.(stage);
  }

  retryAt(time: number | null) {
    this.retry = time;
    for (const client of this.members) client.events.retryAt?.(time);
  }

  directEndpoints = (value?: ConnectionEndpoints) => {
    this.direct = value;
    for (const client of this.members) client.events.directEndpoints?.(value);
  };

  publicEndpoints(value: ConnectionPublicEndpoints) {
    this.addresses = value;
    for (const client of this.members) client.events.publicEndpoints?.(value);
  }

  error = (message: string) => {
    this.failure = message;
    for (const client of this.members) client.events.error(message);
  };

  relayIssue(issue: RelayIssue | null, fallback?: string) {
    this.currentIssue = issue;
    for (const { events } of this.members) {
      if (events.relayIssue) events.relayIssue(issue);
      else if (fallback && issue) events.error(fallback);
    }
  }

  disconnected() {
    this.routes.clear();
    this.transport?.control.close();
    this.transport?.streams?.close();
    this.transport = undefined;
    this.handshake = undefined;
    this.capabilities = undefined;
    this.direct = undefined;
    this.addresses = undefined;
    this.currentStage = undefined;
    for (const client of this.members) {
      client.requests?.close(false);
      client.requests = undefined;
      client.ready = false;
    }
    this.mode('offline');
  }
}
