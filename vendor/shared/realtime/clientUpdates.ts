import { requireSecureMailServer } from '../mailbox/client';
import { DeviceStatusConnection } from './deviceStatusConnection';

export type MailCursors = Record<string, string>;
interface Credentials {
  accessToken?: string;
  deviceId?: string;
  after?: MailCursors;
  sessionId?: string;
  embedded?: boolean;
  usageRefreshSeconds?: number;
  usageDeviceId?: string;
}
interface Options {
  baseUrl: string;
  topics: readonly string[];
  /** Return undefined when the owner has signed out or switched servers. */
  credentials: () => Credentials | undefined;
  snapshot: (topic: string, data: unknown, acknowledge: (after: MailCursors) => void) => void;
  recoverAuthentication?: (accessToken?: string) => Promise<void>;
  /** At most once per startup, never on subsequent disconnects. */
  fallback?: () => void;
  error?: (topic?: string, code?: string) => void;
}

export function clientUpdatesUrl(baseUrl: string) {
  const url = new URL(baseUrl);
  if (url.username || url.password || !['http:', 'https:'].includes(url.protocol)) throw new Error('Invalid server');
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = url.pathname.replace(/\/+$/, '') + '/api/v1/client-updates';
  url.search = url.hash = '';
  return url.toString();
}

/** One connection per session. Only transport keepalives and reconnects are scheduled locally. */
export class ClientUpdatesConnection {
  private readonly connection: DeviceStatusConnection;
  private readonly topics: string[];
  private subscribed = new Set<string>();
  private generation = 0;
  private ready = false;
  private everReady = false;
  private usedFallback = false;
  private token?: string;
  private keepalive?: ReturnType<typeof setTimeout>;

  constructor(private readonly options: Options) {
    this.topics = [...new Set(options.topics)].filter(topic => {
      if (topic !== 'mailbox') return true;
      try { requireSecureMailServer(options.baseUrl); return true; } catch { return false; }
    });
    this.connection = new DeviceStatusConnection({
      url: () => clientUpdatesUrl(options.baseUrl),
      subscribe: () => {
        const credentials = options.credentials();
        if (!credentials) { this.stop(); throw new Error('Inactive session'); }
        this.token = credentials.accessToken;
        return JSON.stringify({ type: 'subscribe', topics: this.topics,
          accessToken: credentials.accessToken, deviceId: credentials.deviceId,
          sessionId: credentials.sessionId, embedded: credentials.embedded,
          usageRefreshSeconds: credentials.usageRefreshSeconds, usageDeviceId: credentials.usageDeviceId,
          after: this.topics.includes('mailbox') ? credentials.after : undefined });
      },
      message: data => this.receive(data),
      disconnected: () => {
        clearTimeout(this.keepalive);
        this.generation++;
        this.ready = false;
        this.subscribed.clear();
      },
      failed: code => {
        // A protocol or policy rejection proves a server is present. Do not try legacy reads.
        if (code === 1008 || (code !== undefined && code >= 4000 && code < 5000)) this.usedFallback = true;
        if (!this.everReady && !this.usedFallback) {
          this.usedFallback = true;
          options.fallback?.();
        }
      },
      recoverAuthentication: async () => { await options.recoverAuthentication?.(this.token); },
    });
  }

  start() { if (this.topics.length) this.connection.start(); }
  stop() { this.connection.stop(); }
  setForeground(value: boolean) { this.connection.setForeground(value); }
  retryNow = () => this.connection.retryNow();

  private schedulePing() {
    clearTimeout(this.keepalive);
    this.keepalive = setTimeout(() => {
      if (!this.connection.send('{"type":"ping"}')) return;
      this.keepalive = setTimeout(() => this.connection.reconnect(), 15_000);
    }, 25_000);
  }

  private receive(value: unknown) {
    if (typeof value !== 'string') return false;
    let message: Record<string, unknown>;
    try { message = JSON.parse(value); } catch { return false; }
    if (!message || typeof message !== 'object') return false;
    if (message.type === 'ready' && !this.ready && Array.isArray(message.topics)) {
      for (const topic of message.topics) if (this.topics.includes(topic)) this.subscribed.add(topic);
      this.ready = true;
      this.schedulePing();
      this.everReady = true;
      return true;
    }
    const topic = typeof message.topic === 'string' ? message.topic : undefined;
    if (message.type === 'error' && (!topic || this.topics.includes(topic))) {
      if (message.code === 'unknown_topic' && (!this.ready || !topic || this.subscribed.has(topic))) return false;
      this.options.error?.(topic, typeof message.code === 'string' ? message.code : undefined);
    }
    if (!this.ready) return false;
    if (message.type === 'pong') this.schedulePing();
    if (message.type === 'snapshot' && topic && this.subscribed.has(topic) && 'data' in message) {
      const generation = this.generation;
      this.options.snapshot(topic, message.data, after => {
        if (topic === 'mailbox' && this.ready && generation === this.generation) {
          this.connection.send(JSON.stringify({ type: 'mailbox-ack', after }));
        }
      });
    }
    return false;
  }
}
