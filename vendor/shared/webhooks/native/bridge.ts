import { INBOX_PAGE_SIZE, INBOX_QUERY_LIMIT } from '../inboxStore';
import { pageUrl } from '../../provider-market/pageLink';
import { failure, WebhookError, type Edit, type WebhookApi } from '../protocol';
import type { PrepareDraft, ReferenceRequest } from '../reference';
import type { Actions, DocumentMessage, Reply, Request } from './protocol';

const MAX_PACKET = 512 * 1024;
const edits: readonly Edit[] = ['enable', 'disable', 'delete', 'remove', 'resolve', 'reopen'];
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const identifier = (id: unknown): id is string => typeof id === 'string' && uuid.test(id);

export function parseMessage(raw: string): DocumentMessage | undefined {
  if (raw.length > MAX_PACKET) return;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return; }
  if (!value || typeof value !== 'object' || !('type' in value)) return;
  if (value.type === 'ready' || value.type === 'mounted' || value.type === 'close') return { type: value.type };
  if (value.type === 'visit' && 'url' in value && typeof value.url === 'string' && pageUrl(value.url)) {
    return { type: 'visit', url: value.url };
  }
  if (value.type === 'thread' && 'deviceId' in value && identifier(value.deviceId) && 'threadId' in value
    && typeof value.threadId === 'string' && /^[\w-]{1,128}$/.test(value.threadId)) {
    return { type: 'thread', deviceId: value.deviceId, threadId: value.threadId };
  }
  if (value.type === 'request' && 'id' in value && Number.isSafeInteger(value.id) && Number(value.id) > 0
    && 'method' in value && typeof value.method === 'string' && 'args' in value && Array.isArray(value.args)
    && value.args.length <= 4) return value as Request;
}

const invalid = () => { throw new WebhookError('client.webhooks.invalid'); };
const optionalText = (value: unknown) => value === undefined || typeof value === 'string';

function forward(client: WebhookApi, [draft]: Parameters<WebhookApi['forward']>) {
  const { id, deviceId, cwd, threadId, message } = draft;
  if (!identifier(id) || typeof message !== 'string' || !optionalText(cwd) || !optionalText(threadId)) return invalid();
  if (deviceId === undefined) return client.forward({ id, cwd, threadId, message });
  if (typeof cwd !== 'string') return invalid();
  return client.forward({ id, deviceId, cwd, threadId, message });
}

function composeDraft(compose: PrepareDraft, request: ReferenceRequest, progress?: () => void) {
  const { deviceId, cwd, threadId, entries } = request;
  if (!identifier(deviceId) || typeof cwd !== 'string' || cwd.length > 16384 || /[\x00-\x1f]/.test(cwd)
    || (threadId !== undefined && (typeof threadId !== 'string' || !/^[\w-]{1,128}$/.test(threadId)))
    || !Array.isArray(entries) || !entries.length
    || entries.some(item => !identifier(item.id) || typeof item.handled !== 'boolean')) return invalid();
  return compose({ deviceId, cwd, threadId, entries: entries.map(({ id, handled }) => ({ id, handled })) }, progress);
}

/** Only named Webhook operations can reach the account client. No URLs, tokens or raw HTTP options cross the bridge. */
async function dispatch(client: WebhookApi, copy: Actions['copy'], call: Exclude<Request, { method: 'compose' }>) {
  if (call.method === 'snapshot') return client.snapshot();
  if (call.method === 'headers') {
    const [ids] = call.args;
    return Array.isArray(ids) && ids.length > 0 && ids.length <= INBOX_PAGE_SIZE && ids.every(identifier)
      ? client.headers(ids) : invalid();
  }
  if (call.method === 'search') {
    const [term] = call.args;
    return typeof term === 'string' && term.length <= INBOX_QUERY_LIMIT ? client.search(term) : invalid();
  }
  if (call.method === 'copy') {
    const [text] = call.args;
    return typeof text === 'string' ? copy(text) : invalid();
  }
  if (call.method === 'forward') return forward(client, call.args);
  if (call.method === 'create') {
    const [{ name, deviceId, cwd }] = call.args;
    return typeof name === 'string' && optionalText(cwd) ? client.create({ name, deviceId, cwd }) : invalid();
  }
  if (call.method === 'edit') {
    const [action, id] = call.args;
    return edits.includes(action) && identifier(id) ? client.edit(action, id) : invalid();
  }
  if (!identifier(call.args[0])) return invalid();
  switch (call.method) {
    case 'open': return client.open(...call.args);
    case 'rotate': return client.rotate(...call.args);
    case 'setProject': return typeof call.args[1] === 'string' ? client.setProject(...call.args) : invalid();
    case 'setTarget': return optionalText(call.args[1].cwd) ? client.setTarget(...call.args) : invalid();
    case 'projects': {
      const [id, search, cursor] = call.args;
      if (typeof search !== 'string' || !optionalText(cursor ?? undefined)) return invalid();
      return client.projects(id, search, cursor ?? undefined);
    }
    case 'conversations': {
      const [id, search, cursor, target] = call.args;
      if (typeof search !== 'string' || !optionalText(cursor ?? undefined)) return invalid();
      const destination = target ? { deviceId: target.deviceId, cwd: target.cwd } : undefined;
      return client.conversations(id, search, cursor ?? undefined, destination);
    }
    default: return invalid();
  }
}

export function createWebhookBridge(client: WebhookApi, copy: Actions['copy'], compose: PrepareDraft) {
  let lastId = 0;
  return async (call: Request, active: boolean, progress?: () => void): Promise<Reply> => {
    const { id } = call;
    try {
      if (id <= lastId) return invalid();
      lastId = id;
      if (!active) return invalid();
      const data = call.method === 'compose' ? await composeDraft(compose, call.args[0], progress)
        : await dispatch(client, copy, call);
      return { type: 'reply', id, data };
    } catch (error) {
      return { type: 'reply', id, error: failure(error) };
    }
  };
}
