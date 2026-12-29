import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { adminRequest } from '../api/client';
import { isCurrentSession } from '../api/sessionStore';
import { chatAccountKey } from '../chat/notificationTarget';
import { t } from '../i18n';
import type { AuthSession } from '../types';
import type { InboxStatus } from '../../vendor/shared/mailbox/inboxUnread';
import { requireSecureMailServer } from '../../vendor/shared/mailbox/client';
import { fetchMailResponse } from './transport';

const channelId = 'mail-arrivals';
interface Arrival { id: string; from: string; subject: string; preview: string }
interface Update { cursor: string; messages?: Arrival[] }
interface Result extends InboxStatus { updates?: Record<string, Update> }

export async function prepareMailChannel() {
  await Notifications.setNotificationChannelAsync(channelId, {
    name: t('client.mail.title'), importance: Notifications.AndroidImportance.HIGH,
    sound: 'default', showBadge: false, lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
  });
}

async function post(account: string, mailbox: string, item: Arrival) {
  await Notifications.scheduleNotificationAsync({
    identifier: ['mail', account, mailbox, item.id].join('-'),
    content: { title: item.from || t('client.mail.title'),
      body: [item.subject || t('client.mail.noSubject'), item.preview].filter(Boolean).join('\n'),
      data: { kind: 'mail-arrival', account, mailbox, id: item.id }, sound: 'default', autoDismiss: true },
    trigger: { channelId },
  });
}

function before(cursor: string | undefined, other: string | undefined) {
  if (!cursor || !other) return false;
  const [validity, uid] = cursor.split('.');
  const [otherValidity, otherUid] = other.split('.');
  return validity === otherValidity && Number(uid) < Number(otherUid);
}

async function deliverUpdate(account: string, mailbox: string, update: Update, session: AuthSession, prior?: string) {
  let cursor = prior;
  for (const item of update.messages ?? []) {
    if (!isCurrentSession(session)) return cursor;
    if (before(item.id, cursor)) continue;
    try {
      await post(account, mailbox, item);
      const [validity, uid] = item.id.split('.');
      cursor = validity + '.' + (Number(uid) + 1);
    } catch { return cursor; }
  }
  return update.cursor;
}

export function androidMailAlerts(session: AuthSession, connected: (value: boolean) => void) {
  const account = chatAccountKey(session);
  const key = 'mail-cursors.' + account;
  let cursors: Record<string, string> | undefined;
  let pending = Promise.resolve();
  const prepare = async () => {
    requireSecureMailServer(session.baseUrl);
    if (cursors) return;
    const raw = await SecureStore.getItemAsync(key);
    cursors ??= JSON.parse(raw || '{}') as Record<string, string>;
  };
  async function process(result: Result) {
    await prepare();
    if (!isCurrentSession(session) || !cursors) return;
    connected(Object.keys(result.counts).length > 0);
    const next = Object.fromEntries(Object.entries(cursors).filter(([id]) => id in result.counts));
    const updates = Object.entries(result.updates ?? {}).filter(([id, update]) =>
      id in result.counts && !before(update.cursor, next[id]) && update.cursor !== next[id]);
    const hasMail = updates.some(([, update]) => update.messages?.length);
    const granted = hasMail && (await Notifications.getPermissionsAsync()).granted;
    if (granted) await prepareMailChannel();
    for (const [mailbox, update] of updates) {
      const cursor = granted ? await deliverUpdate(account, mailbox, update, session, next[mailbox]) : update.cursor;
      if (cursor) next[mailbox] = cursor;
    }
    if (!isCurrentSession(session)) return;
    if (JSON.stringify(next) !== JSON.stringify(cursors)) {
      await SecureStore.setItemAsync(key, JSON.stringify(next));
    }
    cursors = next;
    return isCurrentSession(session) ? next : undefined;
  }

  // Serialize replayed batches across reconnects. Acknowledge only what reached durable storage.
  function receive(result: Result) {
    const task = pending.then(() => process(result));
    pending = task.then(() => undefined, () => undefined);
    return task;
  }
  async function refresh() {
    await prepare();
    const path = '/api/mailbox/unread?after=' + encodeURIComponent(JSON.stringify(cursors));
    const result = await adminRequest<Result>(session, path, { method: 'GET', timeoutMs: 60_000 }, fetchMailResponse);
    await receive(result);
    return result;
  }
  return { prepare, after: () => cursors, receive, refresh };
}

export type AndroidMailAlerts = ReturnType<typeof androidMailAlerts>;
