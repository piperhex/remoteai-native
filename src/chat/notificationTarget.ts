import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import type { AuthSession } from '../types';
import type { GuiEvent } from './types';
import type { WebhookDraft } from '../../vendor/shared/webhooks/reference';

export interface ChatNotificationTarget {
  kind: 'chat-completed';
  account: string;
  deviceId: string;
  threadId: string;
  turnId: string;
}
export type ChatNavigationTarget = ChatNotificationTarget
  | { kind: 'webhook'; account: string; deviceId: string; threadId: string; draft?: WebhookDraft };
export function chatAccountKey(session: Pick<AuthSession, 'baseUrl' | 'email'>) {
  const server = new URL(session.baseUrl.trim()).toString().replace(/\/+$/, '');
  return bytesToHex(sha256(utf8ToBytes(JSON.stringify([server, session.email.trim().toLowerCase()]))));
}
export function parseChatNotification(value: unknown): ChatNotificationTarget | null {
  if (!value || typeof value !== 'object') return null;
  const entry = value as Record<string, unknown>;
  if (entry.kind !== 'chat-completed' || typeof entry.account !== 'string'
    || !/^[a-f0-9]{64}$/.test(entry.account)) return null;
  for (const key of ['deviceId', 'threadId', 'turnId']) {
    if (typeof entry[key] !== 'string' || !entry[key].trim() || entry[key].length > 200) return null;
  }
  return { kind: 'chat-completed', account: entry.account, deviceId: entry.deviceId as string,
    threadId: entry.threadId as string, turnId: entry.turnId as string };
}
export function notificationId(target: ChatNavigationTarget) {
  return 'chat-' + bytesToHex(sha256(utf8ToBytes(JSON.stringify(target))));
}
export function completedChatTarget(event: GuiEvent, context: { account: string; deviceId: string }) {
  const turn = event.params.turn;
  if (event.method !== 'turn/completed' || !turn || turn.connectionRetry) return null;
  if (turn.status !== 'completed' && turn.status !== 'failed') return null;
  return parseChatNotification({ kind: 'chat-completed', ...context,
    threadId: event.params.threadId, turnId: turn.id });
}

export function attentionChatTarget(event: GuiEvent, context: { account: string; deviceId: string }) {
  let eventId: string | undefined;
  if (event.method.endsWith('/requestApproval') || event.method === 'item/tool/requestUserInput') {
    if (event.id !== undefined && event.id !== null) eventId = event.params.notificationEventId ?? `request-${event.id}`;
  } else if (event.method === 'item/completed') {
    if (event.params.notificationEventId?.startsWith('question-')) eventId = event.params.notificationEventId;
    else if (event.params.item?.delivery === 'async' && event.params.item.questions?.length) {
      eventId = `question-${event.params.item.id}`;
    }
  }
  if (!eventId) return null;
  return parseChatNotification({ kind: 'chat-completed', ...context,
    threadId: event.params.threadId, turnId: eventId });
}
