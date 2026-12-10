import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { adminRequest } from '../api/client';
import { activeMailboxOwner, isCurrentSession, onSessionChange } from '../api/sessionStore';
import { prepareChatNotifications } from '../chat/chatNotifications';
import { chatAccountKey } from '../chat/notificationTarget';
import type { AuthSession } from '../types';
import { fetchMailResponse } from './transport';

const route = '/api/mailbox/notifications';

export function useMailPush(session: AuthSession | null) {
  useEffect(() => {
    const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
    if (!session || !projectId || Platform.OS !== 'ios') return;
    const binding = chatAccountKey(session);
    let active = true;
    let running = false;
    let registration: string | undefined;
    const remove = async (id: string) => {
      // Logout has already invalidated requests through the session client.
      await fetchMailResponse(session.baseUrl + route, { method: 'DELETE',
        headers: { Authorization: 'Bearer ' + session.accessToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, binding }) }).catch(() => undefined);
    };
    const revoke = () => {
      if (registration) void remove(registration);
      registration = undefined;
    };
    const register = async () => {
      if (running || !active || AppState.currentState !== 'active') return;
      running = true;
      try {
        const status = await adminRequest<{ expo: boolean }>(session, route, { method: 'GET' }, fetchMailResponse);
        if (!status.expo || !active) return;
        if (!await prepareChatNotifications()) { revoke(); return; }
        const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
        if (!active || !isCurrentSession(session)) return;
        const result = await fetchMailResponse(session.baseUrl + route, { method: 'POST',
          headers: { Authorization: 'Bearer ' + session.accessToken, 'Content-Type': 'application/json' },
          body: JSON.stringify({ binding, token }) });
        if (!result.ok) return;
        const { id } = await result.json() as { id: string };
        if (!isCurrentSession(session)) { await remove(id); return; }
        if (registration && registration !== id) await remove(registration);
        registration = id;
      } catch { /* Registration is retried on foreground and token rotation. */ }
      finally { running = false; }
    };
    void register();
    const stop = onSessionChange(() => {
      if (isCurrentSession(session)) return;
      revoke();
      if (!activeMailboxOwner()) void Notifications.unregisterForNotificationsAsync().catch(() => undefined);
    });
    const state = AppState.addEventListener('change', value => { if (value === 'active') void register(); });
    const token = Notifications.addPushTokenListener(() => { void register(); });
    return () => { active = false; stop(); state.remove(); token.remove(); if (!isCurrentSession(session)) revoke(); };
  }, [session]);
}
