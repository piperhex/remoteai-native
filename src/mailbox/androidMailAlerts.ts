import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { adminRequest } from '../api/client';
import { isCurrentSession } from '../api/sessionStore';
import { chatAccountKey } from '../chat/notificationTarget';
import { t } from '../i18n';
import type { AuthSession } from '../types';
import type { InboxCounts } from '../../vendor/shared/mailbox/inboxUnread';
import { requireSecureMailServer } from '../../vendor/shared/mailbox/client';
import { fetchMailResponse } from './transport';

const channelId = 'mail-arrivals';
interface Arrival { id: string; from: string; subject: string; preview: string }
interface Update { cursor: string; messages?: Arrival[] }
interface Result { counts: InboxCounts; updates?: Record<string, Update> }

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

async function deliverUpdate(account: string, mailbox: string, update: Update, session: AuthSession) {
  let cursor: string | undefined;
  for (const item of update.messages ?? []) {
    if (!isCurrentSession(session)) return cursor;
    try {
      await post(account, mailbox, item);
      const [validity, uid] = item.id.split('.');
      cursor = validity + '.' + (Number(uid) + 1);
    } catch { return cursor; }
  }
  return update.cursor;
}

export function androidMailPoller(session: AuthSession, connected: (value: boolean) => void) {
  const account = chatAccountKey(session);
  const key = 'mail-cursors.' + account;
  let cursors: Record<string, string> | undefined;
  return async () => {
    requireSecureMailServer(session.baseUrl);
    if (!cursors) cursors = JSON.parse(await SecureStore.getItemAsync(key) || '{}') as Record<string, string>;
    const path = '/api/mailbox/unread?after=' + encodeURIComponent(JSON.stringify(cursors));
    const result = await adminRequest<Result>(session, path, { method: 'GET', timeoutMs: 60_000 }, fetchMailResponse);
    if (!isCurrentSession(session)) return result;
    connected(Object.keys(result.counts).length > 0);
    const stored = JSON.stringify(cursors);
    const next = Object.fromEntries(Object.entries(cursors).filter(([id]) => id in result.counts));
    const updates = Object.entries(result.updates ?? {});
    const hasMail = updates.some(([, update]) => update.messages?.length);
    const granted = hasMail && (await Notifications.getPermissionsAsync()).granted;
    if (granted) await prepareMailChannel();
    for (const [mailbox, update] of updates) {
      const cursor = granted ? await deliverUpdate(account, mailbox, update, session) : update.cursor;
      if (cursor) next[mailbox] = cursor;
    }
    if (JSON.stringify(next) !== stored) {
      await SecureStore.setItemAsync(key, JSON.stringify(next));
    }
    cursors = next;
    return result;
  };
}
