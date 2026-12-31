import type { InboxEntry, InboxFields, InboxHeader, InboxStatus, WebhookRequest } from './protocol';
import { invalid, isUuid, record, WebhookError } from './validation';

export const INBOX_PAGE_SIZE = 50;
export const INBOX_QUERY_LIMIT = 256;
export const STATUS_PAGE_SIZE = 200;
type Page = Record<string, unknown>;
type Read = (request: WebhookRequest) => Promise<Page>;

function status(value: unknown): InboxStatus {
  if (!record(value) || !isUuid(value.id) || typeof value.handled !== 'boolean'
    || (value.forwardDeviceId !== undefined && !isUuid(value.forwardDeviceId))
    || (value.threadId !== undefined && typeof value.threadId !== 'string')) return invalid();
  const { id, handled, threadId, forwardDeviceId } = value;
  return { id, handled, threadId, forwardDeviceId };
}

export interface MessageStatus {
  id: string;
  handled: boolean | null;
}

/** A status lookup never reuses a prior answer. Older servers can only list the whole inbox. */
export async function readStatuses(call: Read, ids: string[],
  fallback?: () => Promise<{ messages: InboxStatus[] }>): Promise<MessageStatus[]> {
  if (!ids.length || ids.length > STATUS_PAGE_SIZE || !ids.every(isUuid) || new Set(ids).size !== ids.length) {
    return invalid();
  }
  if (fallback) {
    const { messages } = await fallback();
    const latest = new Map(messages.map(row => [row.id, row.handled]));
    return ids.map(id => ({ id, handled: latest.get(id) ?? null }));
  }
  const { statuses } = await call({ action: 'inboxStatuses', ids });
  if (!Array.isArray(statuses) || statuses.length !== ids.length) return invalid();
  return statuses.map((row: unknown, index) => {
    if (!record(row) || row.id !== ids[index] || (row.handled !== null && typeof row.handled !== 'boolean')) {
      return invalid();
    }
    return { id: ids[index], handled: row.handled };
  });
}

function fields(value: unknown): InboxFields {
  if (!record(value) || !isUuid(value.id) || !isUuid(value.deviceId) || !isUuid(value.hookId)
    || (value.cwd !== undefined && typeof value.cwd !== 'string') || typeof value.title !== 'string'
    || typeof value.source !== 'string' || typeof value.createdAt !== 'string') return invalid();
  const { id, deviceId, hookId, cwd, title, source, createdAt } = value;
  return { id, deviceId, hookId, cwd, title, source, createdAt };
}

export function inboxHeader(header: InboxFields, current: InboxStatus): InboxHeader {
  if (header.id !== current.id) return invalid();
  const destination = current.threadId && current.forwardDeviceId
    ? { deviceId: current.forwardDeviceId, cwd: undefined } : undefined;
  return { ...header, ...current, ...destination };
}

interface Row {
  status: InboxStatus;
  fields?: InboxFields;
  preview?: string;
  reading?: Promise<void>;
  body?: Promise<string>;
}

// Only old hosts return previews. Never promote one to a full body or return it in a snapshot.
async function readIndex(call: Read, page: Page, search?: string) {
  const legacy = page.index === undefined;
  const rows = new Map<string, Row>();
  const cursors = new Set<string>();
  while (true) {
    const list = legacy ? page.messages : page.index;
    if (!Array.isArray(list)) return invalid();
    for (const item of list) {
      const current = status(item);
      if (rows.has(current.id)) return invalid();
      const row: Row = { status: current };
      if (legacy) {
        if (!record(item) || typeof item.message !== 'string') return invalid();
        row.fields = fields(item);
        row.preview = item.message;
      }
      rows.set(current.id, row);
    }
    const cursor = page.nextCursor;
    if (cursor == null) return { rows, legacy };
    if (!list.length || typeof cursor !== 'string' || !cursor || cursor.length > 128 || cursors.has(cursor)) {
      return invalid();
    }
    cursors.add(cursor);
    if (legacy && cursor !== status(list.at(-1)).id) return invalid();
    page = await call(legacy ? { action: 'older', id: cursor } : { action: 'inboxIndex', cursor, search });
  }
}

async function loadHeaders(call: Read, ids: string[], rows: Row[]) {
  const { headers } = await call({ action: 'inboxHeaders', ids });
  if (!Array.isArray(headers) || headers.length !== ids.length) return invalid();
  const items = headers.map(fields);
  const byId = new Map(items.map(item => [item.id, item]));
  if (!ids.every(id => byId.has(id))) return invalid();
  rows.forEach(row => { row.fields = byId.get(row.status.id); });
}

function requireRow(rows: Map<string, Row>, id: string) {
  const row = rows.get(id);
  if (!row) throw new WebhookError('client.webhooks.batchChanged');
  return row;
}

/** One in-memory cache per authenticated account client. A refresh replaces the complete
 * status set and retains only immutable data and in-flight reads belonging to surviving IDs. */
export function inboxStore(call: Read) {
  let rows = new Map<string, Row>();
  let legacy = false;
  const sync = async (page: Page) => {
    const next = await readIndex(call, page);
    for (const [id, row] of next.rows) {
      const prior = rows.get(id);
      if (!prior) continue;
      prior.status = row.status;
      if (next.legacy) prior.fields = row.fields;
      prior.preview = row.preview;
      next.rows.set(id, prior);
    }
    rows = next.rows;
    legacy = next.legacy;
    return Array.from(rows.values(), row => row.status);
  };
  const search = async (term: string) => {
    const search = term.trim();
    if (!search || search.length > INBOX_QUERY_LIMIT) return invalid();
    if (legacy) {
      const lower = search.toLowerCase();
      return Array.from(rows.values()).filter(row =>
        [row.fields?.title, row.fields?.source, row.preview].some(text => text?.toLowerCase().includes(lower)))
        .map(row => row.status.id);
    }
    const page = await call({ action: 'inboxIndex', search });
    const matches = await readIndex(call, page, search);
    return Array.from(matches.rows.keys());
  };
  const headers = async (ids: string[]): Promise<InboxFields[]> => {
    if (!ids.length || ids.length > INBOX_PAGE_SIZE || new Set(ids).size !== ids.length) return invalid();
    const selected = ids.map(id => requireRow(rows, id));
    const missing = selected.filter(row => !row.fields && !row.reading);
    if (missing.length) {
      const request = loadHeaders(call, missing.map(row => row.status.id), missing)
        .finally(() => { for (const row of missing) row.reading = undefined; });
      for (const row of missing) row.reading = request;
    }
    await Promise.all(selected.map(row => row.reading));
    return ids.map(id => requireRow(rows, id).fields ?? invalid());
  };
  const open = async (id: string): Promise<InboxEntry> => {
    const row = requireRow(rows, id);
    const before = row.status;
    row.body ??= call({ action: 'open', id }).then(data => {
      if (data.id !== id || typeof data.message !== 'string') return invalid();
      const header = fields(data);
      const latest = status(data);
      // A body can arrive after a newer index. Never replace that newer status.
      if (row.status === before) row.status = latest;
      row.fields ??= header;
      return data.message;
    }).catch(error => {
      row.body = undefined; // Only successful reads are reusable.
      throw error;
    });
    const message = await row.body;
    if (requireRow(rows, id) !== row || !row.fields) return invalid();
    return { ...inboxHeader(row.fields, row.status), message };
  };
  return { sync, headers, search, open, forget: (id: string) => rows.delete(id) };
}
