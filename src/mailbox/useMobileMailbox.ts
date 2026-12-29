import { useEffect, useMemo, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { isCurrentSession, onSessionChange } from '../api/sessionStore';
import { prepareChatNotifications } from '../chat/chatNotifications';
import { keepMailConnected } from '../chat/backgroundConnection';
import { chatAccountKey } from '../chat/notificationTarget';
import type { AuthSession } from '../types';
import { createNativeMailbox } from './transport';
import { useMailPush } from './useMailPush';
import { androidMailAlerts, prepareMailChannel } from './androidMailAlerts';
import { useMailboxSession } from '../../vendor/shared/mailbox/useMailboxSession';
import { nativeLoungeRuntime } from '../lounge/useNativeLounge';
import { useNativeMailCache } from './useNativeMailCache';

export function useMobileMailbox(session: AuthSession | null, open: () => void) {
  useMailPush(session);
  const [linked, setLinked] = useState<AuthSession | null>(null);
  const alerts = useMemo(() => session && Platform.OS === 'android'
    ? androidMailAlerts(session, value => setLinked(value ? session : null)) : undefined, [session]);
  const mailbox = useMemo(() => session ? createNativeMailbox(session, alerts?.refresh) : undefined, [session, alerts]);
  const cache = useNativeMailCache(session);
  const inbox = useMailboxSession(mailbox, cache, nativeLoungeRuntime);
  useEffect(() => {
    if (!session || session !== linked || Platform.OS !== 'android') return;
    let active = true;
    const start = async () => {
      if (AppState.currentState !== 'active') return;
      await prepareMailChannel();
      if (await prepareChatNotifications() && active) await keepMailConnected(true);
    };
    const resume = () => { void start().catch(() => undefined); };
    resume();
    const state = AppState.addEventListener('change', value => { if (value === 'active') resume(); });
    return () => { active = false; state.remove(); void keepMailConnected(false).catch(() => undefined); };
  }, [linked, session]);
  useEffect(() => {
    if (!session) return;
    const account = chatAccountKey(session);
    let active = true;
    let last: string | undefined;
    const receive = (response: Notifications.NotificationResponse | null) => {
      const request = response?.notification.request;
      const data = request?.content.data;
      if (!active || !request || response?.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER
        || data?.kind !== 'mail-arrival' || data.account !== account || last === request.identifier) return;
      last = request.identifier;
      open();
      void mailbox?.inboxUnread.refresh();
      void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
    };
    const stop = onSessionChange(() => {
      if (isCurrentSession(session)) return;
      active = false;
      void Notifications.getPresentedNotificationsAsync().then(items => Promise.all(items.filter(item =>
        item.request.content.data.kind === 'mail-arrival' && item.request.content.data.account === account)
        .map(item => Notifications.dismissNotificationAsync(item.request.identifier)))).catch(() => undefined);
    });
    const listener = Notifications.addNotificationResponseReceivedListener(receive);
    void Notifications.getLastNotificationResponseAsync().then(response => { if (!last) receive(response); })
      .catch(() => undefined);
    return () => { active = false; stop(); listener.remove(); };
  }, [session, mailbox, open]);
  return { mailbox: inbox, alerts, linked: !!session && linked === session };
}
