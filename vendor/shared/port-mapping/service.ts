import type { GuiToolsClient } from '../remote-chat/guiTools';
import type { MappingConsumer } from '../remote-chat/files';
import type { MappingTunnel, TunnelFactory } from './types';
import { MAX_PORT_MAPPINGS, MAPPING_PROTOCOLS, mappingConflicts, validPort,
  type MappingMode, type MappingProtocol, type PortMapping } from './settings';
import { mappingOrigin, normalizeMappingDomain, normalizeMappingHost } from './target';
import { StreamBudget } from './streamBudget';
import { getChatPolicy, subscribeChatPolicy } from '../remote-chat/policy';
import { MAPPING_RECONNECT_REQUIRED, MAPPING_UPDATE_REQUIRED } from './errors';

export type ForwardingClient = Pick<GuiToolsClient['files'], 'openResource' | 'closeResource' | 'link'> & {
  waitForConnection?: (signal: AbortSignal) => Promise<void>;
  mappingActive?: GuiToolsClient['files']['mappingActive'];
  stream?: import('./socket').MappingSocketFactory;
};
export interface ForwardingEntry extends PortMapping {
  /** Local intent is never uploaded with the shared mapping configuration. */
  enabled?: boolean;
  status: 'stopped' | 'starting' | 'running' | 'stopping' | 'error';
  error?: string;
}
interface RunningMapping {
  tunnels: MappingTunnel;
  waiting?: AbortController;
  resource?: string;
  closing?: Promise<void>;
}
const START_ERROR = '映射未能启动，请确认远程服务已启动后重试。';
const RETRY_DELAY_MS = 5_000;
const LISTENER_ERRORS = new Set(['本地端口已被占用，请换一个端口。', '无法监听本地端口，请换一个端口重试。']);
const LOCAL_ERRORS = new Set([...LISTENER_ERRORS,
  '请更新应用后使用端口映射。', '请返回应用后重新启动映射。',
  'UDP 映射未能启动，请确认两端应用均已更新。', MAPPING_UPDATE_REQUIRED, MAPPING_RECONNECT_REQUIRED]);
type MappingTarget = Omit<PortMapping, 'id' | 'updatedAt'>;

/** One manager per authenticated computer; switching chat threads never releases its mappings. */
export class PortForwardingService {
  private connected = false;
  private entries: ForwardingEntry[];
  private readonly listeners = new Set<() => void>();
  private readonly running = new Map<string, RunningMapping>();
  private readonly stopping = new Map<string, Promise<void>>();
  private readonly changes = new Set<(id: string, value: PortMapping | null) => void>();
  private readonly revisions = new Map<string, number>();
  private readonly restarting = new Set<string>();
  private readonly retries = new Map<string, ReturnType<typeof setTimeout>>();
  private disposed = false;
  // Bound active TCP work per computer so mappings leave capacity for chat and cleanup.
  private readonly bridgeBudget = new StreamBudget(getChatPolicy().portMappingConnectionLimit);
  private unsubscribePolicy?: () => void;
  private updateBudget = () => {
    const { portMappingConnectionLimit, portMappingStreamLimit } = getChatPolicy();
    this.bridgeBudget.setLimit(Math.min(portMappingConnectionLimit, portMappingStreamLimit));
  };

  constructor(private readonly client: ForwardingClient | null, saved: PortMapping[],
    private readonly platform: { createTunnel: TunnelFactory; createId: () => string; mode?: MappingMode;
      consumer?: () => MappingConsumer | undefined;
      /** Session-only clients opt in after the first successful bind. Switch-driven clients supply enabledIds. */
      resumeOnDisconnect?: boolean;
      enabledIds?: readonly string[]; validateTarget?: (target: MappingTarget, id?: string) => void }) {
    this.entries = saved.map(entry => ({ ...entry, status: 'stopped',
      enabled: platform.enabledIds?.includes(entry.id) ?? this.initialIntent() }));
  }

  private initialIntent() {
    return this.platform.enabledIds || this.platform.resumeOnDisconnect ? false : undefined;
  }

  snapshot = () => this.entries;
  activate = () => { this.disposed = false; };
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  subscribeChanges = (listener: (id: string, value: PortMapping | null) => void) => {
    this.changes.add(listener);
    return () => { this.changes.delete(listener); };
  };

  setConnected = (connected: boolean) => {
    if (this.connected === connected) return;
    this.connected = connected;
    if (!connected) {
      this.restarting.clear();
      for (const id of this.retries.keys()) this.cancelRetry(id);
      for (const id of this.running.keys()) void this.suspend(id);
    } else this.resumeEnabled();
  };

  add = (remotePort: number, localPort: number, remoteHost = '', protocol?: MappingProtocol) => {
    const id = this.save({ remoteHost, remotePort, localPort, ...(protocol === undefined ? {} : { protocol }) });
    void this.start(id);
    return id;
  };

  /** Save configuration without requesting a connection or starting a listener. */
  save = (input: MappingTarget) => {
    const target = this.validate(input);
    if (this.entries.length >= MAX_PORT_MAPPINGS) throw new Error('最多添加 8 条映射，请先删除一条。');
    const entry: ForwardingEntry = { id: this.platform.createId(), ...target, updatedAt: Date.now(), status: 'stopped',
      enabled: this.initialIntent() };
    this.publish([...this.entries, entry]);
    this.changed(entry.id, entry);
    return entry.id;
  };

  edit = async (id: string, target: MappingTarget) => {
    const previous = this.entries.find(entry => entry.id === id);
    if (!previous) throw new Error('该映射已被删除，请重新添加。');
    const normalized = this.validate(target, id);
    // Keep an explicit clear queued until the server has acknowledged it.
    const localDomain = normalized.localDomain ?? (previous.localDomain === undefined ? undefined : '');
    const linkProtocol = normalized.linkProtocol ?? previous.linkProtocol;
    const entry = { id, ...normalized, localDomain, linkProtocol, updatedAt: Date.now() };
    const applied = this.applyConfig(entry, previous);
    this.changed(id, entry);
    await applied;
  };

  /** Cloud configuration never imports another device's listener state. */
  applySaved = (saved: PortMapping[]) => {
    for (const entry of this.entries) {
      if (!saved.some(value => value.id === entry.id)) this.erase(entry.id);
    }
    for (const entry of saved) {
      const previous = this.entries.find(value => value.id === entry.id);
      void this.applyConfig(entry, previous);
    }
  };

  private applyConfig(config: PortMapping, previous?: ForwardingEntry) {
    if (!previous || !sameTarget(previous, config)) return this.replace(config);
    const { id, localDomain, linkProtocol, updatedAt } = config;
    if (previous.localDomain !== localDomain || previous.linkProtocol !== linkProtocol || previous.updatedAt !== updatedAt) {
      const job = this.running.get(id);
      const applied = job && previous.status === 'running' && previous.localDomain !== localDomain
        ? job.tunnels.setBrowserDomain?.(localDomain) : undefined;
      this.update(id, { localDomain, linkProtocol, updatedAt });
      if (applied && job) return applied.then(() => {
        if (this.running.get(id) === job) this.publish(this.entries);
      }, () => this.fail(id, job, START_ERROR));
    }
  }

  private validate(target: MappingTarget, id?: string) {
    if (!MAPPING_PROTOCOLS.includes(target.protocol ?? 'tcp')) throw new Error('请选择 TCP、UDP 或全部。');
    if (!validPort(target.remotePort) || !validPort(target.localPort)) {
      throw new Error('请输入 1–65535 之间的端口号。');
    }
    const normalized = { ...target, remoteHost: normalizeMappingHost(target.remoteHost),
      localDomain: normalizeMappingDomain(target.localDomain) };
    this.platform.validateTarget?.(normalized, id);
    if (this.entries.some(entry => entry.id !== id && mappingConflicts(entry, normalized, this.platform.mode))) {
      throw new Error(this.platform.mode === 'preview' ? '这个目标地址已有映射。' : '这个本地端口已有映射。');
    }
    return normalized;
  }

  private async replace(config: PortMapping) {
    const previous = this.entries.find(entry => entry.id === config.id);
    const restart = this.restarting.has(config.id) || !!previous && ['running', 'starting'].includes(previous.status);
    const revision = (this.revisions.get(config.id) ?? 0) + 1;
    this.revisions.set(config.id, revision);
    const stopped = this.suspend(config.id);
    if (restart) this.restarting.add(config.id);
    const entry: ForwardingEntry = { ...config, enabled: previous?.enabled ?? this.initialIntent(),
      status: previous ? 'stopping' : 'stopped' };
    this.publish(previous ? this.entries.map(value => value.id === config.id ? entry : value) : [...this.entries, entry]);
    await stopped;
    if (this.revisions.get(config.id) !== revision) return;
    this.update(config.id, { status: 'stopped', error: undefined });
    if (this.restarting.delete(config.id) || this.entries.find(value => value.id === config.id)?.enabled) {
      await this.start(config.id);
    }
  }

  start = async (id: string) => {
    if (this.disposed || !this.client) return;
    if (this.platform.enabledIds && this.entries.some(entry => entry.id === id && !entry.enabled)) {
      this.update(id, { enabled: true });
    }
    const entry = this.entries.find(value => value.id === id);
    if (!entry || !this.connected || this.running.has(id) || this.stopping.has(id) || entry.status === 'stopping') return;
    this.cancelRetry(id);
    this.unsubscribePolicy ??= subscribeChatPolicy(this.updateBudget);
    this.updateBudget();
    const job: RunningMapping = { tunnels: this.platform.createTunnel(this.client, {
      mappingId: entry.id, localPort: entry.localPort, bridgeBudget: this.bridgeBudget,
      protocol: entry.protocol,
      onClosed: () => { void this.fail(id, job, '映射已中断，请重新启动。'); },
    }) };
    this.running.set(id, job);
    this.update(id, { status: 'starting', error: entry.enabled && this.platform.resumeOnDisconnect
      ? entry.error : undefined });
    try {
      if (this.client.waitForConnection) {
        job.waiting = new AbortController();
        await this.client.waitForConnection(job.waiting.signal);
        if (this.running.get(id) !== job) return;
        job.waiting = undefined;
      }
      // The resource URL identifies the authorized destination for both TCP streams and UDP datagrams.
      const url = mappingOrigin(entry);
      job.resource = await this.client.openResource(url);
      if (this.running.get(id) !== job) { await this.release(job); return; }
      await job.tunnels.resolve(job.resource, url);
      if (this.running.get(id) !== job) { await this.release(job); return; }
      await this.applyDomain(id, job);
      if (this.running.get(id) !== job) return;
      this.update(id, { status: 'running', error: undefined,
        ...(this.platform.resumeOnDisconnect ? { enabled: true } : {}) });
      const consumer = this.platform.consumer?.();
      // Older hosts can still forward traffic without supporting usage reporting.
      if (consumer) void this.client.mappingActive?.(job.resource, id, consumer).catch(() => {});
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      await this.fail(id, job, LOCAL_ERRORS.has(message) ? message : START_ERROR);
    }
  };

  private async applyDomain(id: string, job: RunningMapping) {
    if (!job.tunnels.setBrowserDomain) return;
    // Settings can change while the listener is binding or while a browser route is being applied.
    const current = () => this.entries.find(entry => entry.id === id)?.localDomain;
    let domain: string | undefined;
    do {
      domain = current();
      await job.tunnels.setBrowserDomain(domain);
    } while (this.running.get(id) === job && domain !== current());
  }

  stop = async (id: string) => {
    this.cancelRetry(id);
    const entry = this.entries.find(value => value.id === id);
    if (entry?.enabled) this.update(id, { enabled: false, error: undefined,
      ...(entry.status === 'error' ? { status: 'stopped' } : {}) });
    await this.suspend(id);
  };

  private suspend = async (id: string) => {
    this.restarting.delete(id);
    const pending = this.stopping.get(id);
    if (pending) return pending;
    const job = this.running.get(id);
    if (!job) return;
    this.running.delete(id);
    job.waiting?.abort();
    this.update(id, { status: 'stopping' });
    const stopped = this.release(job).finally(() => {
      this.stopping.delete(id);
      this.update(id, { status: 'stopped' });
    });
    this.stopping.set(id, stopped);
    await stopped;
  };

  remove = async (id: string) => {
    const stopped = this.erase(id);
    this.changed(id, null);
    await stopped;
  };

  private erase(id: string) {
    this.revisions.set(id, (this.revisions.get(id) ?? 0) + 1);
    const stopped = this.stop(id);
    this.publish(this.entries.filter(entry => entry.id !== id));
    return stopped;
  }

  private changed(id: string, value: PortMapping | null) {
    for (const listener of this.changes) listener(id, value);
  }

  dispose = () => {
    this.disposed = true;
    this.unsubscribePolicy?.();
    this.unsubscribePolicy = undefined;
    this.setConnected(false);
    if (this.platform.resumeOnDisconnect) {
      for (const entry of this.entries) if (entry.enabled) this.update(entry.id, { enabled: false });
    }
  };

  private resumeEnabled() {
    for (const entry of this.entries) {
      if (!entry.enabled || this.running.has(entry.id)) continue;
      // A fast reconnect may arrive while the old listener still owns the port.
      const pending = this.stopping.get(entry.id);
      if (pending) void pending.then(() => this.resume(entry.id));
      else this.resume(entry.id);
    }
  }

  private resume(id: string) {
    if (this.connected && this.entries.some(entry => entry.id === id && entry.enabled)) void this.start(id);
  }

  private cancelRetry(id: string) {
    clearTimeout(this.retries.get(id));
    this.retries.delete(id);
  }

  private scheduleRetry(id: string) {
    if (this.disposed || !this.connected || this.retries.has(id)) return;
    this.retries.set(id, setTimeout(() => {
      this.retries.delete(id);
      this.resume(id);
    }, RETRY_DELAY_MS));
  }

  private async fail(id: string, job: RunningMapping, error: string) {
    if (this.running.get(id) !== job) { await this.release(job); return; }
    const revision = this.revisions.get(id);
    const enabled = this.entries.find(entry => entry.id === id)?.enabled;
    await this.suspend(id);
    const entry = this.entries.find(value => value.id === id);
    if (!entry || entry.enabled !== enabled || this.revisions.get(id) !== revision || this.running.has(id)) return;
    if (enabled) this.scheduleRetry(id);
    if (!enabled || !this.platform.resumeOnDisconnect) this.update(id, { status: 'error', error });
    else this.update(id, { error: LISTENER_ERRORS.has(error) ? error : undefined });
  }

  private async release(job: RunningMapping) {
    const resource = job.resource;
    job.resource = undefined;
    // A lost hosted channel may have already revoked the listener before cleanup reaches it.
    job.closing ??= job.tunnels.close().catch(() => console.warn('Port forwarding listener cleanup failed'));
    await job.closing;
    if (resource) await this.client?.closeResource(resource)
      .catch(() => console.warn('Port forwarding remote cleanup failed'));
  }

  private update(id: string, change: Partial<ForwardingEntry>) {
    this.publish(this.entries.map(entry => entry.id === id ? { ...entry, ...change } : entry));
  }

  private publish(entries: ForwardingEntry[]) {
    this.entries = entries;
    for (const listener of this.listeners) listener();
  }
}

function sameTarget(left: MappingTarget, right: MappingTarget) {
  return normalizeMappingHost(left.remoteHost) === normalizeMappingHost(right.remoteHost)
    && (left.protocol ?? 'tcp') === (right.protocol ?? 'tcp')
    && left.remotePort === right.remotePort && left.localPort === right.localPort;
}
