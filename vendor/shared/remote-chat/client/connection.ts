import { downloadBulkClient } from './bulkClient';
import { ChatSession, type SessionOptions } from './session';
import type { ConnectionEvents, SessionClient } from './sessionClients';
import { CONNECTION_ERRORS } from '../connectionErrors';
import { chatHandshake } from '../handshake';
import type { RpcRequest } from '../protocol';
import type { MappingSocketFactory } from '../../port-mapping/socket';
import { MAPPING_RECONNECT_REQUIRED } from '../../port-mapping/errors';

export type { ConnectionEvents } from './sessionClients';

interface ConnectionOptions extends ConnectionEvents, SessionOptions {
  /** Explicit opt-in. The scope is stable across token rotation, never a credential or an assistance grant. */
  reuse?: { scope: object; baseUrl: string; account: string };
}

const sessions = new WeakMap<object, Map<string, ChatSession>>();

// A consumer callback runs inside the encrypted packet reader. An exception must stay with that consumer.
function observer<T extends unknown[]>(callback: (...args: T) => void): (...args: T) => void;
function observer<T extends unknown[]>(callback?: (...args: T) => void): ((...args: T) => void) | undefined;
function observer<T extends unknown[]>(callback?: (...args: T) => void) {
  if (!callback) return;
  return (...args: T) => {
    try { callback(...args); }
    catch { console.warn('Chat connection observer failed.'); }
  };
}

function acquire(options: SessionOptions, reuse: ConnectionOptions['reuse']) {
  if (!reuse?.account || !reuse.baseUrl || !options.deviceId) {
    return { session: new ChatSession(options), release() {} };
  }
  const key = JSON.stringify([reuse.baseUrl, reuse.account, options.deviceId]);
  const pool = sessions.get(reuse.scope) ?? new Map<string, ChatSession>();
  sessions.set(reuse.scope, pool);
  const session = pool.get(key) ?? new ChatSession(options);
  pool.set(key, session);
  return { session, release() { if (pool.get(key) === session) pool.delete(key); } };
}

/** A logical client. Constructing one does not acquire a socket, even during a discarded React render. */
export class ChatConnection {
  private readonly options: SessionOptions;
  private readonly events: ConnectionEvents;
  private readonly reuse?: ConnectionOptions['reuse'];
  private lease?: ReturnType<typeof acquire> & { client: SessionClient };

  constructor({ mode, ready, event, error, delivery, upload, relayIssue, retryAt, publicEndpoints,
    directEndpoints, stage, reuse, ...options }: ConnectionOptions) {
    this.options = options;
    this.reuse = reuse;
    this.events = { mode: observer(mode), ready: observer(ready), event: observer(event), error: observer(error),
      delivery: observer(delivery), upload: observer(upload), relayIssue: observer(relayIssue),
      retryAt: observer(retryAt), publicEndpoints: observer(publicEndpoints),
      directEndpoints: observer(directEndpoints), stage: observer(stage) };
  }

  start() {
    if (this.lease) return;
    const lease = this.lease = { ...acquire(this.options, this.reuse), client: { events: this.events, ready: false } };
    lease.session.clients.add(lease.client);
    if (this.lease === lease) lease.session.start();
  }

  stop() {
    const lease = this.lease;
    if (!lease) return;
    this.lease = undefined;
    const { session, client } = lease;
    session.clients.remove(client);
    if (session.clients.empty) {
      lease.release();
      session.stop();
    }
    this.events.mode('offline');
    this.events.retryAt?.(null);
  }

  retryNow() { this.lease?.session.retryNow(); }
  get authenticatedUntil() { return this.lease?.session.authenticatedUntil ?? 0; }
  get attempts(): import('../connectionAttempts').AttemptSource | undefined { return this.lease?.session.attempts; }
  get nativeSync() { return this.lease?.session.nativeSync; }
  get capabilitiesKnown() { return this.lease?.session.clients.negotiated === true; }
  get supportsGuiToolWatch() { return this.lease?.session.clients.guiToolWatch === true; }
  setBulkSupport(value: unknown) { this.lease?.session.clients.setBulkSupport(value); }

  request<T>(method: RpcRequest['method'], body?: unknown): Promise<T> {
    const current = this.lease;
    const requests = current?.client.requests;
    if (!current || !requests) return Promise.reject(new Error(CONNECTION_ERRORS.interrupted));
    if (method === 'connect' && body === chatHandshake) {
      return requests.waitFor(current.session.clients.connect() as Promise<T>);
    }
    return requests.request<T>(method, body);
  }

  readonly mappingStreams = {
    open: ((resource, url, options) => {
      const lease = this.lease;
      const requests = lease?.client.requests;
      if (!lease || !requests) return Promise.reject(new Error(MAPPING_RECONNECT_REQUIRED));
      return requests.waitFor(lease.session.mappingStreams.open(resource, url, options, requests.signal));
    }) satisfies MappingSocketFactory,
  };

  readonly downloadsBulk = downloadBulkClient({ peer: () => this.options.deviceId,
    link: () => this.lease?.session.currentLink, supported: () => this.lease?.session.clients.fileBulk === true,
    request: body => this.request('request', body) });

  reportDiagnostic: import('../diagnostics').ConnectionDiagnostic = (event, fields) => {
    this.lease?.session.reportDiagnostic(event, fields);
  };
  openNativeMedia = (viewId: string) => this.lease?.session.openNativeMedia(viewId) ?? Promise.resolve(undefined);

  async confirmHostIdentity(fingerprint: string) {
    if (!this.lease) throw new Error(CONNECTION_ERRORS.interrupted);
    await this.lease.session.confirmHostIdentity(fingerprint);
  }
}
