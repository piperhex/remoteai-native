import type { ApprovalPolicy } from './bridge';
import {
  ACCESS_QUERY, deviceAction, parseMessage, parseRequest, successfulResult,
  type AndroidAccess, type DeviceApproval, type DeviceRequest, type DeviceResult,
} from './protocol';

const APPROVAL_MS = 30_000;
const RESULT_BUDGET_MS = 67_000;
const RECENT_LIMIT = 128;

type Failure = 'invalidCommand' | 'denied' | 'required' | 'rootDenied' | 'adbRoot'
  | 'interrupted' | 'settingsError' | 'busy';
export interface RequestHandler {
  mode: () => Promise<AndroidAccess>;
  approvalPolicy: () => ApprovalPolicy | undefined;
  confirm: (request?: DeviceApproval) => void;
  execute: (request: DeviceApproval) => Promise<DeviceResult>;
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
  executing?: boolean;
}

/** A single foreground request. A reconnect always gets a new host and drops pending decisions. */
export class AndroidRequestHost {
  private active = true;
  private pending?: Pending;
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
    const pending = { id, deadline: Date.now() + RESULT_BUDGET_MS,
      timer: setTimeout(() => this.finish(pending, 'denied'), APPROVAL_MS) };
    this.pending = pending;
    void this.ask(pending, request);
  }

  private async ask(task: Pending, request: DeviceRequest) {
    try {
      const policy = this.handler.approvalPolicy();
      const mode = await this.handler.mode();
      if (this.pending !== task) return;
      const action = deviceAction(request);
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

  private async execute(task: Pending, approval: DeviceApproval, grant?: ApprovalPolicy) {
    task.executing = true;
    clearTimeout(task.timer);
    try {
      const mode = await this.handler.mode();
      if (this.pending !== task) return;
      if (grant && this.handler.approvalPolicy() !== grant) return this.finish(task, 'denied');
      const remaining = Math.floor((task.deadline - Date.now()) / 1000);
      if (mode !== approval.mode || remaining < 1) return this.finish(task, 'denied');
      const result = await this.handler.execute({ ...approval,
        timeoutSeconds: Math.min(remaining, approval.timeoutSeconds) });
      this.finish(task, result);
    } catch (error) {
      const code = (error as { code?: string } | undefined)?.code;
      if (code === 'ROOT') this.finish(task, 'rootDenied');
      else if (code === 'ADB_ROOT') this.finish(task, 'adbRoot');
      else this.finish(task, code === 'SETTINGS' ? 'settingsError' : 'interrupted');
    }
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
