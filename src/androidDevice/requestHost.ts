import type { AccessStatus, ApprovalPolicy } from './bridge';
import {
  ACCESS_QUERY, deviceAction, parseMessage, parseRequest, successfulResult,
  type AndroidAccess, type DeviceApproval, type DeviceRequest, type DeviceResult,
} from './protocol';

const APPROVAL_MS = 30_000;
const RESULT_BUDGET_MS = 67_000;
const RECENT_LIMIT = 128;

type Failure = 'invalidCommand' | 'denied' | 'required' | 'rootDenied' | 'adbRoot'
  | 'interrupted' | 'settingsError' | 'foregroundSettings' | 'busy';
export interface RequestHandler {
  foreground: () => boolean;
  mode: () => Promise<AndroidAccess>;
  approvalPolicy: () => ApprovalPolicy | undefined;
  confirm: (request?: DeviceApproval) => void;
  execute: (request: DeviceApproval) => Promise<DeviceResult>;
  revoke: () => void;
  cancel: (id: string) => void;
  send: (message: string) => void;
  error: (reason: Failure) => string;
  needsDebugging: () => void;
}

interface Pending {
  id: string;
  deadline: number;
  timer: ReturnType<typeof setTimeout>;
  approval?: DeviceApproval;
  held?: { operation: DeviceApproval; grant: Extract<ApprovalPolicy, { choice: 'always' }>; expires: number };
  executing?: boolean;
}

/** A single request. A reconnect always gets a new host and drops pending decisions. */
export class AndroidRequestHost {
  private active = true;
  private pending?: Pending;
  private background: AccessStatus['commandBackground'];
  private readonly recent = new Set<string>();

  constructor(private readonly handler: RequestHandler) {}

  receive(raw: unknown) {
    const message = parseMessage(raw);
    const id = message?.commandId;
    if (!this.active || !message || typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(id)) return;
    if (message.type === 'remote-command-cancel') {
      if (this.pending?.id === id) this.clear();
      return;
    }
    if (message.type !== 'remote-command' || this.recent.has(id)) return;
    this.recent.add(id);
    if (this.recent.size > RECENT_LIMIT) this.recent.delete(this.recent.values().next().value!);
    const request = parseRequest(message.request);
    if (!request) return this.reply(id, 'invalidCommand');
    if (!request.cwd && request.command === ACCESS_QUERY) {
      void this.handler.mode().then(mode => this.reply(id, successfulResult(mode)),
        () => this.reply(id, 'interrupted'));
      return;
    }
    if (this.pending) return this.reply(id, 'busy');
    const now = Date.now();
    const pending = { id, deadline: now + RESULT_BUDGET_MS,
      timer: setTimeout(() => this.finish(pending, 'denied'), APPROVAL_MS) };
    this.pending = pending;
    if (this.background === 'locked') return this.receiveLocked(pending, request, now);
    void this.ask(pending, request);
  }

  private receiveLocked(task: Pending, request: DeviceRequest, now: number) {
    const grant = this.handler.approvalPolicy();
    if (grant?.choice !== 'always') return this.finish(task, 'denied');
    const action = deviceAction(request);
    const operation = { ...request, id: task.id, action, mode: grant.mode };
    // Only the exact built-in device summary uses the non-shell native info API.
    if (action === 'info') {
      void this.execute(task, operation, grant);
      return;
    }
    if (action !== 'shell') return this.finish(task, 'foregroundSettings');
    task.held = { operation, grant, expires: now + APPROVAL_MS };
  }

  // The service stays connected while locked. Only work received during this lock can wait.
  syncBackground(status: AccessStatus['commandBackground']) {
    const changed = this.background !== status;
    this.background = status;
    const task = this.pending;
    if (!task) return;
    const held = task.held;
    if (!held) {
      if (changed && status === 'locked') this.interrupt(task);
      return;
    }
    if (this.handler.approvalPolicy() !== held.grant) return this.interrupt(task);
    if (status === 'locked' && !task.executing) return;
    if (status !== 'active') return this.interrupt(task);
    if (!task.executing) void this.execute(task, held.operation, held.grant);
  }

  private interrupt(task: Pending) {
    this.clear();
    this.reply(task.id, 'interrupted');
  }

  private async ask(task: Pending, request: DeviceRequest) {
    try {
      const policy = this.handler.approvalPolicy();
      const mode = await this.handler.mode();
      if (this.pending !== task) return;
      const action = deviceAction(request);
      if (!this.handler.foreground()) {
        if (policy?.choice !== 'always' || policy !== this.handler.approvalPolicy() || mode !== policy.mode) {
          return this.finish(task, 'denied');
        }
        if (action !== 'shell' && action !== 'info') return this.finish(task, 'foregroundSettings');
      }
      if (mode === 'basic' && action === 'shell') {
        this.finish(task, 'required');
        this.handler.needsDebugging();
        return;
      }
      const operation = { ...request, id: task.id, action, mode };
      // Only requests received after a local grant may use it. Remote fields cannot supply a grant.
      const automatic = policy?.choice === 'session' || policy?.choice === 'always';
      if (automatic && policy.mode === mode && this.handler.approvalPolicy() === policy) {
        return this.execute(task, operation, policy);
      }
      task.approval = operation;
      this.handler.confirm(operation);
    } catch {
      this.finish(task, 'interrupted');
    }
  }

  decide = async (approval: DeviceApproval, allow: boolean) => {
    const task = this.pending;
    if (!task || task.approval !== approval || task.executing) return;
    if (!allow) return this.finish(task, 'denied');
    task.approval = undefined;
    this.handler.confirm();
    return this.execute(task, approval);
  };

  private executionError(approval: DeviceApproval, grant?: ApprovalPolicy): Failure | undefined {
    if (grant && this.handler.approvalPolicy() !== grant) return 'denied';
    if (this.background === 'locked' && approval.action !== 'info') return 'denied';
    if (this.handler.foreground() && this.background !== 'locked') return;
    if (grant?.choice !== 'always' || grant.mode !== approval.mode) return 'denied';
    if (approval.action !== 'shell' && approval.action !== 'info') return 'foregroundSettings';
  }

  private async execute(task: Pending, approval: DeviceApproval, grant?: ApprovalPolicy) {
    task.executing = true;
    if (!task.held) clearTimeout(task.timer);
    try {
      const mode = await this.handler.mode();
      if (this.pending !== task) return;
      // Timers may have been suspended with the display off. Recheck after the native poll.
      if (task.held && Date.now() >= task.held.expires) return this.finish(task, 'denied');
      const error = this.executionError(approval, grant);
      if (error) return this.finish(task, error);
      const remaining = Math.floor((task.deadline - Date.now()) / 1000);
      if (mode !== approval.mode || remaining < 1) return this.finish(task, 'denied');
      if (task.held) clearTimeout(task.timer);
      const result = await this.handler.execute({ ...approval,
        timeoutSeconds: Math.min(remaining, approval.timeoutSeconds) });
      this.finish(task, result);
    } catch (error) {
      const code = (error as { code?: string } | undefined)?.code;
      if (this.pending !== task) return;
      if (code === 'ROOT' || code === 'ADB_ROOT') {
        // Revoking Root also closes a background socket. Report the denial on that socket first.
        this.finish(task, code === 'ROOT' ? 'rootDenied' : 'adbRoot');
        this.handler.revoke();
        return;
      }
      this.finish(task, code === 'SETTINGS' ? 'settingsError' : 'interrupted');
    }
  }

  dismissReview() {
    const task = this.pending;
    if (task?.approval) this.finish(task, 'denied');
  }

  stop() {
    this.active = false;
    this.clear();
  }

  private clear() {
    const task = this.pending;
    this.pending = undefined;
    if (!task) return;
    clearTimeout(task.timer);
    if (task.executing) this.handler.cancel(task.id);
    if (task.approval) this.handler.confirm();
  }

  private finish(task: Pending, result: DeviceResult | Failure) {
    if (this.pending !== task) return;
    task.executing = false;
    this.clear();
    this.reply(task.id, result);
  }

  private reply(id: string, result: DeviceResult | Failure) {
    if (!this.active) return;
    const body = typeof result === 'string' ? { error: this.handler.error(result) } : { data: result };
    this.handler.send(JSON.stringify({ type: 'remote-command-result', commandId: id, ...body }));
  }
}
