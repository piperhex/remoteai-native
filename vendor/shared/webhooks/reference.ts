import { utf8ToBytes } from '@noble/hashes/utils';
import { fromByteArray } from 'base64-js';
import type { AttachmentReference } from '../conversation/attachmentTypes';
import { portableFilename } from '../downloads/portableFilename';
import { displayText as t } from '../localization/messages';
import { checkFileUploadSize } from '../remote-chat/policy';
import { STATUS_PAGE_SIZE, type MessageStatus } from './inboxStore';
import { WebhookError, type InboxEntry, type WebhookApi, type WebhookClient } from './protocol';

export interface ReferenceRequest {
  deviceId: string;
  cwd: string;
  threadId?: string;
  entries: Pick<InboxEntry, 'id' | 'handled'>[];
}

export type Compose = (request: ReferenceRequest) => Promise<void>;
export type PrepareDraft = (request: ReferenceRequest, progress?: () => void) => Promise<void>;

/** Navigation carries a one-use reference, never the account client or raw message data. */
export interface WebhookDraft {
  cwd: string;
  threadId?: string;
  binding: string;
  take: (owner: object) => AttachmentReference | undefined;
}
export type OpenInboxThread = (deviceId: string, threadId: string, draft?: WebhookDraft) => void;

export function draftProject(cwd: string) {
  return cwd ? { cwd, label: cwd.split(/[\\/]/).filter(Boolean).at(-1) || cwd } : null;
}

interface StatusChange {
  action: 'setStatus';
  messageIds: string[];
  handled: boolean;
}
interface StatusQuery {
  action: 'getStatus';
  messageIds?: string[];
  offset?: number;
}
export type WebhookOperation = StatusChange | StatusQuery;
export type StatusResult = { status: 'updated'; messageIds: string[] }
  | { status: 'statuses'; messages: MessageStatus[]; nextOffset?: number }
  | { status: 'invalid' | 'unavailable' };
export interface WebhookSource {
  perform: (operation: WebhookOperation, signal: AbortSignal) => Promise<StatusResult>;
}

// Leave room for the last response before the host's 90-second acknowledgement deadline.
const STATUS_BUDGET_MS = 60_000;
const MAX_UPDATES = 50;
type StatusClient = Pick<WebhookClient, 'edit' | 'statuses'>;

function validSelection(ids: string[], limit: number, selected: Set<string>) {
  return Array.isArray(ids) && ids.length > 0 && ids.length <= limit
    && new Set(ids).size === ids.length && ids.every(id => selected.has(id));
}

async function queryStatuses(client: StatusClient, selected: Set<string>, query: StatusQuery,
  signal: AbortSignal): Promise<StatusResult> {
  const { messageIds, offset = 0 } = query;
  if ('handled' in query || (messageIds !== undefined && query.offset !== undefined)
    || !Number.isSafeInteger(offset) || offset < 0 || offset >= selected.size) return { status: 'invalid' };
  const end = offset + STATUS_PAGE_SIZE;
  const ids = messageIds === undefined ? Array.from(selected).slice(offset, end) : messageIds;
  if (!validSelection(ids, STATUS_PAGE_SIZE, selected)) return { status: 'invalid' };
  if (signal.aborted) return { status: 'unavailable' };
  try {
    const messages = await client.statuses(ids);
    if (signal.aborted) return { status: 'unavailable' };
    const result = { status: 'statuses' as const, messages };
    return messageIds === undefined && end < selected.size ? { ...result, nextOffset: end } : result;
  } catch {
    return { status: 'unavailable' };
  }
}

// The tool can address only IDs included in this exact selection. Do not infer scope from the uploaded JSON.
export function webhookSource(client: StatusClient, ids: Set<string>): WebhookSource {
  const selected = new Set(ids);
  return {
    async perform(operation, signal) {
      if (operation.action === 'getStatus') return queryStatuses(client, selected, operation, signal);
      const { action, messageIds, handled } = operation;
      if (action !== 'setStatus' || 'offset' in operation || typeof handled !== 'boolean'
        || !validSelection(messageIds, MAX_UPDATES, selected)) return { status: 'invalid' };
      const updated: string[] = [];
      const deadline = Date.now() + STATUS_BUDGET_MS;
      for (const id of messageIds) {
        if (signal.aborted) return { status: 'unavailable' };
        if (Date.now() >= deadline) break;
        try {
          await client.edit(handled ? 'resolve' : 'reopen', id);
          updated.push(id);
        } catch {
          // Report only confirmed updates. A lost response must not cause an automatic retry.
          break;
        }
      }
      return { status: 'updated', messageIds: updated };
    },
  };
}

const READ_CONCURRENCY = 4;

async function readSelected(client: Pick<WebhookApi, 'open'>, item: ReferenceRequest['entries'][number]) {
  const { id, source, title, message, createdAt, handled } = await client.open(item.id);
  if (id !== item.id || handled !== item.handled) throw new WebhookError('client.webhooks.batchChanged');
  return { id, source, title, message, createdAt, handled };
}

/** Group the selection into one removable reference, independent of the ordinary attachment count limit. */
export async function webhookSnapshot(client: Pick<WebhookApi, 'open'>, request: ReferenceRequest,
  signal: AbortSignal, progress?: () => void) {
  const { entries } = request;
  const ids = new Set(entries.map(item => item.id));
  if (!ids.size || ids.size !== entries.length) throw new WebhookError('client.webhooks.invalid');
  const messages = [];
  let bodyBytes = 0;
  for (let offset = 0; offset < entries.length; offset += READ_CONCURRENCY) {
    if (signal.aborted) throw new WebhookError('client.webhooks.draftFailed');
    if (offset) progress?.();
    const chunk = entries.slice(offset, offset + READ_CONCURRENCY);
    const rows = await Promise.all(chunk.map(item => readSelected(client, item)));
    // Stop fetching as soon as the bodies alone exceed the limit. The final check includes all JSON overhead.
    for (const row of rows) bodyBytes += utf8ToBytes(row.message).length;
    checkFileUploadSize(bodyBytes);
    messages.push(...rows);
  }
  if (signal.aborted) throw new WebhookError('client.webhooks.draftFailed');
  const bytes = utf8ToBytes(JSON.stringify({ messages }, null, 2));
  checkFileUploadSize(bytes.length);
  const label = messages.length === 1 ? messages[0].title || messages[0].source
    : t('client.webhooks.referenceName', { count: messages.length });
  const name = portableFilename('[' + t('client.webhooks.title') + '] ' + portableFilename(label) + '.json');
  return { name, data: fromByteArray(bytes), ids };
}
