import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { historyPosition } from './archive';
import type { LoungeController } from './controller';
import { quoteMessage } from './reply';
import { MAX_TEXT, type LoungeAccount, type LoungeMessage } from './types';

export const LOUNGE_CONTEXT_LIMIT = 10;

type Host = Pick<LoungeController, 'snapshot' | 'lookupMessage' | 'searchHistory' | 'retainsHistory' | 'send'>;
interface Selection {
  self: string;
  conversation: string;
  senderId: string;
  id: string;
  sentAt: string;
  generation: number;
}

type Operation = { action: 'read'; before: number; after: number }
  | { action: 'send'; text: string; replyToReference: boolean };

type PublicMessage = ReturnType<typeof describe>;
export type LoungeResult =
  | { status: 'context'; message: PublicMessage; before: PublicMessage[]; after: PublicMessage[] }
  | { status: 'sent' | 'queued' | 'unconfirmed' | 'unavailable' | 'invalid' | 'readOnly' | 'muted' | 'awaitingReply' };

export interface LoungeSource {
  id: string;
  allowSend: boolean;
  perform(operation: Operation, signal: AbortSignal): Promise<LoungeResult>;
}

const publicName = (user: LoungeAccount) => user.nickname || user.account;

/** Whitelist display data. Never share delivery tokens, private remarks, account IDs or attachment bytes. */
function describe(message: LoungeMessage, self: string) {
  const { text, sentAt, sender, reply, attachments = [] } = message;
  const imageCount = message.images.length + attachments.filter(file => file.kind === 'image').length;
  const files = attachments.filter(file => file.kind === 'file').map(file => file.name);
  return { sender: publicName(sender), mine: sender.id === self, sentAt, text, imageCount, files,
    ...(reply && { reply: { sender: reply.account, text: reply.text, imageCount: reply.imageCount } }) };
}

function inConversation(message: LoungeMessage, target: Selection) {
  const { conversation, self, generation } = target;
  if ((message.conversation ?? '') !== conversation) return false;
  if (!conversation) return !message.recipient;
  if ((message.generation ?? 0) !== generation || !message.recipient) return false;
  return message.sender.id === self ? message.recipient.id === conversation
    : message.sender.id === conversation && message.recipient.id === self;
}

function current(host: Host, target: Selection, message: LoungeMessage, signal: AbortSignal) {
  const state = host.snapshot();
  return !signal.aborted && state.user?.id === target.self && host.retainsHistory(message)
    && inConversation(message, target) && message.sender.id === target.senderId && message.id === target.id
    && message.sentAt === target.sentAt;
}

async function original(host: Host, target: Selection, signal: AbortSignal) {
  if (signal.aborted || host.snapshot().user?.id !== target.self) return;
  const message = await host.lookupMessage(target, target.conversation);
  return message && current(host, target, message, signal) ? message : undefined;
}

const validCount = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= LOUNGE_CONTEXT_LIMIT;

/** History pages are newest-first for both cursor directions. Return each side in reading order. */
async function context(host: Host, target: Selection, message: LoungeMessage, request: {
  before: number; after: number; signal: AbortSignal;
}): Promise<LoungeResult> {
  if (!validCount(request.before) || !validCount(request.after)) return { status: 'invalid' };
  const cursor = historyPosition(message);
  const page = async (direction: 'before' | 'after', limit: number) => {
    if (!limit) return [];
    const result = await host.searchHistory({
      query: '', conversation: target.conversation, [direction]: cursor, limit,
    });
    return result.messages.slice(0, limit).reverse();
  };
  const [before, after] = await Promise.all([page('before', request.before), page('after', request.after)]);
  if (!current(host, target, message, request.signal)) return { status: 'unavailable' };
  const visible = (messages: LoungeMessage[]) => messages.filter(row =>
    inConversation(row, target) && host.retainsHistory(row)).map(row => describe(row, target.self));
  return { status: 'context', message: describe(message, target.self), before: visible(before), after: visible(after) };
}

async function send(host: Host, target: Selection, message: LoungeMessage,
  request: Extract<Operation, { action: 'send' }>): Promise<LoungeResult> {
  const { text, replyToReference } = request;
  if (typeof text !== 'string' || !text.trim() || text.includes('\0') || [...text].length > MAX_TEXT
    || typeof replyToReference !== 'boolean') return { status: 'invalid' };
  const state = host.snapshot();
  const to = target.conversation || undefined;
  if (state.status !== 'connected' || (to && (!state.directAvailable || state.blocked.includes(to)))) {
    return { status: 'unavailable' };
  }
  try {
    await host.send({ text, images: [], to, reply: replyToReference ? quoteMessage(message) : undefined });
    // Direct delivery is queued locally. Only group sends await a server acknowledgement.
    return { status: to ? 'queued' : 'sent' };
  } catch (error) {
    if (error instanceof Error && error.message === 'client.lounge.muted') return { status: 'muted' };
    if (error instanceof Error && error.message === 'client.lounge.awaitingReply') return { status: 'awaitingReply' };
    if (error instanceof Error && error.message === 'client.lounge.directUnavailable') return { status: 'unavailable' };
    return { status: 'unconfirmed' };
  }
}

function source(host: Host, target: Selection, allowSend: boolean): LoungeSource {
  const id = bytesToHex(sha256(utf8ToBytes(JSON.stringify(target))));
  return { id, allowSend, async perform(operation, signal) {
    if (operation.action === 'send' && !allowSend) return { status: 'readOnly' };
    const message = await original(host, target, signal);
    if (!message || signal.aborted) return { status: 'unavailable' };
    if (operation.action === 'read') return context(host, target, message, { ...operation, signal });
    if (operation.action === 'send') return send(host, target, message, operation);
    return { status: 'invalid' };
  } };
}

/** Keep only the immutable selection on this client, independent of navigation and the active chat. */
export async function loungeReference(host: Host, selected: LoungeMessage, allowSend: boolean, signal: AbortSignal) {
  const self = host.snapshot().user?.id;
  if (!self) return;
  const target = { self, conversation: selected.conversation ?? '', senderId: selected.sender.id,
    id: selected.id, sentAt: selected.sentAt, generation: selected.generation ?? 0 };
  const message = await original(host, target, signal);
  if (!message) return;
  const peer = message.sender.id === self ? message.recipient : message.sender;
  const chat = message.recipient && peer ? { chat: 'direct', peer: publicName(peer) } : { chat: 'group' };
  const bytes = JSON.stringify({ ...chat, message: describe(message, self) }, null, 2);
  return { bytes, lounge: source(host, target, allowSend) };
}
