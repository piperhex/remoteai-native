import type { MessageEdit, EditMessage, MessageTarget } from '../conversation/editMessage';
import type { MessageInput } from '../conversation/types';
import { validateChatImages } from '../remote-chat/attachments';
import { validateUploadedFiles } from '../remote-chat/composerAttachments';
import { MAX_ATTACHMENTS } from '../conversation/attachmentTypes';
import type { CliState } from './controller';
import { activeClaudeSession, hubLink, hubRoot } from './hubSession';
import { cliMessageSelection } from './modelSelection';
import { sessionKey } from './threadLinks';
import { readCliEntry } from './readDetail';
import type { CliEntry, CliRequest, CliTransport } from './types';

export interface CliMessageEditor {
  target: MessageTarget;
  disabled: boolean;
  submit: EditMessage;
  cwd: string;
}

export function lastClaudeMessage(state: CliState) {
  const root = hubRoot(state);
  const selected = activeClaudeSession(state);
  const { history } = state;
  if (!root || !selected || !history || !state.runtime.claude?.editLastMessageV1) return;
  const entry = history.entries.filter(item => item.role === 'user').at(-1);
  if (!entry?.messageId) return;
  const target = { threadId: sessionKey(root), turnId: 'claude:' + entry.id,
    itemId: sessionKey(selected) + ':' + entry.messageId };
  const disabled = Boolean(state.busy || state.loading || state.locked || history.queue?.length
    || selected.permissions.length || selected.permissionCount || state.catalog?.status !== 'ready');
  return { target, disabled, entry, id: selected.id, messageId: entry.messageId };
}

async function editDraft(transport: CliTransport, id: string, entry: CliEntry, edit: MessageEdit) {
  const removed = new Set(edit.removedImageIndexes);
  const kept = (entry.images ?? []).filter((_, index) => !removed.has(index));
  const images = await Promise.all(kept.map(source => source.startsWith('data:') ? source
    : transport.request<string>({ engine: 'claude', action: 'image', id, source })));
  images.push(...(edit.images ?? []));
  validateChatImages(images, 'relay');
  const attachments = [...(entry.attachments ?? []), ...(edit.skills ?? []).map(({ name, path }) =>
    ({ kind: 'file' as const, name, path }))];
  if (attachments.length > MAX_ATTACHMENTS) throw new Error('client.cliGui.unsupportedContent');
  validateUploadedFiles(attachments);
  return { text: edit.text, images, skills: [], attachments } satisfies MessageInput;
}

export interface EditContext {
  context?: string;
  recovered: Map<string, MessageInput>;
}

export async function editClaudeMessage(options: {
  state: CliState; transport: CliTransport; edit: MessageEdit; current: () => boolean;
  messageId: string; recovery: EditContext;
}) {
  const { state, edit, transport, recovery } = options;
  const last = lastClaudeMessage(state);
  if (!last || last.disabled || !edit.text.trim() || last.target.threadId !== edit.threadId
    || last.target.turnId !== edit.turnId || last.target.itemId !== edit.itemId) return false;
  const entry = last.entry;
  if (!state.history) return false;
  const selection = cliMessageSelection(state);
  const full = entry.detailCursor ? await readCliEntry(transport, {
    engine: 'claude', action: 'read', id: last.id, detailId: entry.id,
    ...(entry.detailCursor.epoch && { cursor: entry.detailCursor }),
  }, state.history) : entry;
  if (full.messageId !== last.messageId) throw new Error('client.cliGui.historyFailed');
  const draft = await editDraft(transport, last.id, full, edit);
  if (!options.current()) return false;
  const link = hubLink(state);
  const request: CliRequest = { action: 'editMessage', engine: 'claude', id: last.id, text: edit.text,
    targetMessageId: last.messageId, messageId: options.messageId, ...selection,
    ...(recovery.context && { context: recovery.context }), ...(link && { revision: link.segments.length }),
    ...(draft.attachments.length && { attachments: draft.attachments }),
    ...(draft.images.length && { images: draft.images }) };
  try {
    const result = await transport.request<{ ok: boolean }>(request);
    if (result?.ok) return true;
  } catch (error) {
    // Validation errors leave the original editable item intact. Lost replies may follow a completed rewind.
    if (error instanceof Error && /^client\.(?:phoneChat|cliGui)\./.test(error.message)
      && !['client.cliGui.connectionFailed', 'client.cliGui.projectInterrupted',
        'client.cliGui.requestFailed'].includes(error.message)) throw error;
  }
  recovery.recovered.set(edit.threadId, draft);
  throw new Error('client.composer.couldNotConfirmWhetherTheMessageWasSentYourEdits');
}
