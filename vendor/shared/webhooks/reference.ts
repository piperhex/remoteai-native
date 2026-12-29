import { utf8ToBytes } from '@noble/hashes/utils';
import { fromByteArray } from 'base64-js';
import type { AttachmentReference } from '../conversation/attachmentTypes';
import { portableFilename } from '../downloads/portableFilename';
import { displayText as t } from '../localization/messages';
import { checkFileUploadSize } from '../remote-chat/policy';
import { WebhookError, type InboxEntry, type WebhookApi } from './protocol';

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

export interface StatusChange {
  action: 'setStatus';
  messageIds: string[];
  handled: boolean;
}
export type StatusResult = { status: 'updated'; messageIds: string[] } | { status: 'invalid' | 'unavailable' };
export interface WebhookSource {
  perform: (change: StatusChange, signal: AbortSignal) => Promise<StatusResult>;
}

// Leave room for the last response before the host's 90-second acknowledgement deadline.
const STATUS_BUDGET_MS = 60_000;
const MAX_UPDATES = 50;

// The tool can address only IDs included in this exact selection. Do not infer scope from the uploaded JSON.
export function webhookSource(client: Pick<WebhookApi, 'edit'>, selected: Set<string>): WebhookSource {
  return {
    async perform({ action, messageIds, handled }, signal) {
      if (action !== 'setStatus' || typeof handled !== 'boolean' || !Array.isArray(messageIds)
        || !messageIds.length || messageIds.length > MAX_UPDATES || new Set(messageIds).size !== messageIds.length
        || !messageIds.every(id => selected.has(id))) return { status: 'invalid' };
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
