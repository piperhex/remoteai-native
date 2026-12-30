import { AGENT_RESULT, REQUEST_TIMEOUT_MS, type RpcMessage, type RpcRequest } from './protocol';
import { CONNECTION_ERRORS } from './connectionErrors';
import { chatMessageCharLimit } from './framing';
import type { TransferProgress } from './uploadProgress';
import { taskRequest, type TaskDelivery } from './taskDelivery';
import { BULK_LIMITS } from './bulkLimits';
import { recordDownloadRpcLatency } from './downloadMetrics';
import { DICTATION_OPERATION, DICTATION_TIMEOUT_MS } from './dictation';
import { GIT_WORKFLOW } from './gitExtras/protocol';
import { ANDROID_DISPLAY, type Binding, type DisplayRequest, type Reader } from '../android-display/protocol';

const MAX_PENDING_REQUESTS = 128;
const TRANSFER_CHARS_PER_SECOND = 128 * 1024;
const SMALL_REQUEST_CHARS = 1024 * 1024;
const MAX_TIMER_MS = 2_147_483_647;
const GIT_ACTION_TIMEOUT_MS = 5 * 60_000;
// The phone may prompt for confirmation and the host waits up to three minutes for Package Manager.
const ANDROID_PACKAGE_TIMEOUT_MS = 5 * 60_000;
// The host returns even an idle batch in 850 ms. Recover a lost reply before the
// eight-second viewer lease expires, without waiting for the general RPC timeout.
const ANDROID_READ_RETRY_MS = 2_500;
const ANDROID_READ_TIMEOUT_MS = 7_000;
const GIT_MESSAGE_TIMEOUT_MS = 120_000;
// The host allows 90 seconds for the platform-specific release list on slow connections.
const CLI_VERSIONS_TIMEOUT_MS = 105_000;
// Source switches also await the host's 140-second catalog recovery before replying.
const MODEL_CATALOG_TIMEOUT_MS = 150_000;
function projectRequest(body: unknown) {
  const request = body as { operation?: unknown; agentOperation?: unknown } | null;
  const operation = request?.operation === AGENT_RESULT ? request.agentOperation : request?.operation;
  return operation === 'agentProjectForward' || operation === 'agentProjectUi' || operation === 'agentProjectTool';
}
function requestTimeout(body: unknown) {
  const input = body as { operation?: unknown; agentOperation?: unknown } | null;
  // The result of a command can take just as long as the original operation (e.g. a Git pull).
  const operation = input?.operation === AGENT_RESULT ? input.agentOperation : input?.operation;
  if (operation === 'agentProjectForward' || operation === 'agentProjectUi') return GIT_ACTION_TIMEOUT_MS;
  if (operation === 'agentProjectTool') return 150_000;
  if (operation === 'conversationSync') return GIT_ACTION_TIMEOUT_MS;
  if (operation === DICTATION_OPERATION) return DICTATION_TIMEOUT_MS;
  if (operation === ANDROID_DISPLAY) {
    const action = (body as { request?: { action?: string } }).request?.action;
    if (action === 'finishInstall' || action === 'uninstall') return ANDROID_PACKAGE_TIMEOUT_MS;
  }
  if (operation === 'guiGitGenerateMessage') return GIT_MESSAGE_TIMEOUT_MS;
  if (operation === 'guiCliVersions') return CLI_VERSIONS_TIMEOUT_MS;
  if (operation === GIT_WORKFLOW || operation === 'guiGitAction' || operation === 'guiGitWorkspace'
    || operation === 'guiGitRevision' || operation === 'guiGitContinueIntegration'
    || operation === 'guiGitResolveConflict') return GIT_ACTION_TIMEOUT_MS;
  if (operation === 'models' || operation === 'modelsRefresh'
    || operation === 'composerSet' || operation === 'guiAccountSelect') {
    return MODEL_CATALOG_TIMEOUT_MS;
  }
  if (operation === 'fileBulk' && (body as { action?: string }).action === 'open') return BULK_LIMITS.prepareMs;
  // The direct size allowance is not a transfer estimate and must not turn a timeout into a multi-day wait.
  const chars = operation === 'queueEdit' ? chatMessageCharLimit('relay') : (JSON.stringify(body)?.length ?? 0);
  const transferMs = Math.ceil(Math.max(0, chars - SMALL_REQUEST_CHARS) / TRANSFER_CHARS_PER_SECOND) * 1000;
  return Math.min(MAX_TIMER_MS, REQUEST_TIMEOUT_MS + transferMs);
}

interface Pending {
  started: number;
  progress?: TransferProgress;
  request: RpcRequest;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  media?: { reader: Reader; phase: 'sending' | 'sent' | 'retried' };
}

function androidAction(request: RpcRequest) {
  const body = request.body as { operation?: string; request?: DisplayRequest } | undefined;
  return request.method === 'request' && body?.operation === ANDROID_DISPLAY ? body.request : undefined;
}

export class ChatRpc {
  private sequence = 0;
  private closed = false;
  private readonly pending = new Map<string, Pending>();
  constructor(private readonly options: {
    send: (message: RpcMessage, progress?: TransferProgress) => Promise<void>;
    event: (event: unknown) => void;
    prefix: string;
    delivery?: (value: TaskDelivery) => void;
  }) {}

  get prefix() { return this.options.prefix; }

  request<T>(method: RpcRequest['method'], body?: unknown, progress?: TransferProgress): Promise<T> {
    if (this.closed) return Promise.reject(new Error(CONNECTION_ERRORS.interrupted));
    if (this.pending.size >= MAX_PENDING_REQUESTS) return Promise.reject(new Error('请求较多，请稍后重试。'));
    const id = `${this.options.prefix}:${++this.sequence}`;
    const request: RpcRequest = { kind: 'request', id, method, body };
    const action = androidAction(request);
    if (action?.action === 'detach') this.releaseReader(action);
    const media: Pending['media'] = action?.action === 'read' && action.reader
      ? { reader: action.reader, phase: 'sending' } : undefined;
    return new Promise<T>((resolve, reject) => {
      const timer = media ? setTimeout(() => this.recoverRead(id), ANDROID_READ_RETRY_MS) : setTimeout(() => {
        this.pending.delete(id);
        this.report(request, 'unknown');
        reject(new Error(projectRequest(body) ? 'client.cliGui.projectInterrupted'
          : method === 'connect' ? CONNECTION_ERRORS.guiTimeout
          : '电脑暂未确认结果，请刷新对话后再试，避免重复发送。'));
      }, requestTimeout(body));
      const report: TransferProgress | undefined = progress
        ? (fraction, items) => {
          if (!this.pending.has(id)) return;
          if (items) progress(fraction, items);
          else progress(fraction);
        } : undefined;
      this.pending.set(id, { request, resolve: (value) => resolve(value as T), reject, timer, media, progress: report,
        started: performance.now() });
      this.report(request, 'sending');
      void this.options.send(request, report).then(() => {
        if (media?.phase === 'sending') media.phase = 'sent';
        if (this.pending.has(id)) this.report(request, 'sent');
      }).catch((error: unknown) => this.fail(id, error));
    });
  }

  private releaseReader({ id, binding }: Binding) {
    for (const item of this.pending.values()) {
      const reader = item.media?.reader;
      if (reader && reader.id === id && reader.binding === binding) {
        this.fail(item.request.id, new Error('client.androidDisplay.replaced'));
      }
    }
  }

  private recoverRead(id: string) {
    const pending = this.pending.get(id);
    if (!pending) return;
    const remaining = ANDROID_READ_TIMEOUT_MS - (performance.now() - pending.started);
    const expire = () => this.fail(id, new Error('client.androidDisplay.disconnected'));
    if (remaining <= 0) return expire();
    pending.timer = setTimeout(expire, remaining);
    // One logical read retains its request id and sequence. The host replays the
    // last batch and receive() consumes the first reply only, even across a path switch.
    if (pending.media?.phase === 'sent') this.resend(pending);
  }

  receive(message: RpcMessage) {
    if (message.kind === 'event') { this.options.event(message.event); return; }
    if (message.kind !== 'response') return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    clearTimeout(pending.timer);
    recordDownloadRpcLatency(performance.now() - pending.started);
    this.report(pending.request, message.error ? 'unknown' : 'received');
    if (message.error) pending.reject(new Error(message.error));
    else pending.resolve(message.data);
  }

  retry() {
    // Same ids survive a path switch; the PC caches completed and in-flight operations.
    for (const item of this.pending.values()) this.resend(item);
  }

  private resend({ request, progress, media }: Pending) {
    if (media) media.phase = 'retried';
    void this.options.send(request, progress).catch((error: unknown) => this.fail(request.id, error));
  }

  private fail(id: string, error: unknown) {
    const pending = this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id);
    clearTimeout(pending.timer);
    this.report(pending.request, 'unknown');
    if (projectRequest(pending.request.body)) pending.reject(new Error('client.cliGui.projectInterrupted'));
    else pending.reject(error instanceof Error ? error : new Error('连接已中断。'));
  }

  close() {
    this.closed = true;
    for (const id of this.pending.keys()) this.fail(id, new Error('连接已中断，请重新连接电脑。'));
  }

  private report(request: RpcRequest, phase: TaskDelivery['phase']) {
    const task = taskRequest(request);
    if (task) this.options.delivery?.({ ...task, phase });
  }
}
