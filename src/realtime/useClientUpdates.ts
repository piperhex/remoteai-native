import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { AppState } from 'react-native';
import { AccountUsageUpdates } from '../../vendor/shared/realtime/accountUsage';
import { ClientUpdatesConnection } from '../../vendor/shared/realtime/clientUpdates';
import { clearClientUpdates, publishClientUpdate } from '../../vendor/shared/realtime/topicStore';
import { registerCloudScreenPower } from '../../vendor/shared/remote-desktop/screenPowerUpdates';
import type { InboxStatus, InboxUnread } from '../../vendor/shared/mailbox/inboxUnread';
import { clearSession, fetchAccountSummary, fetchRemoteDevices, fetchRemoteProviders, fetchUserProfile,
  isSessionExpiredError, parseAccountSummary, parseRemoteProviders, refreshSession, saveUserProfile } from '../api/client';
import { isCurrentSession } from '../api/sessionStore';
import { Toast } from '../components/AppToast';
import { t } from '../i18n';
import type { AndroidMailAlerts } from '../mailbox/androidMailAlerts';
import type { AccountSummary, AuthSession, RemoteDevice, RemoteProviderSummary, UserProfile } from '../types';
import { mergeServerAccounts } from '../utils/accounts';

interface Options {
  session: AuthSession | null;
  minutes: number;
  inbox?: InboxUnread;
  alerts?: AndroidMailAlerts;
  linked: boolean;
  setAccounts: Dispatch<SetStateAction<AccountSummary[]>>;
  setDevices: Dispatch<SetStateAction<RemoteDevice[]>>;
  setDevicesLoaded: (value: boolean) => void;
  setProfile: (value: UserProfile) => void;
  setProviders: (value: RemoteProviderSummary[]) => void;
  setLoading: (value: boolean) => void;
}

export async function recoverSubscription(session: AuthSession, token?: string) {
  if (!isCurrentSession(session) || session.accessToken !== token) return;
  try { await refreshSession(session); } catch (error) {
    if (isSessionExpiredError(error) && isCurrentSession(session)) await clearSession();
  }
}

export function useClientUpdates({ session, minutes, inbox, alerts, linked, setAccounts, setDevices,
  setDevicesLoaded, setProfile, setProviders, setLoading }: Options) {
  const started = useRef<AuthSession | null>(null);
  const connectionRef = useRef<ClientUpdatesConnection | undefined>(undefined);
  const backgroundMail = useRef(linked);
  backgroundMail.current = linked;
  useEffect(() => () => { clearClientUpdates(); started.current = null; }, [session]);
  useEffect(() => {
    if (!session) return;
    return registerCloudScreenPower({
      baseUrl: session.baseUrl, accessToken: () => isCurrentSession(session) ? session.accessToken : undefined,
      recoverAuthentication: token => recoverSubscription(session, token),
    });
  }, [session]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    const current = () => active && isCurrentSession(session);
    const received = new Set<string>();
    const usage = new AccountUsageUpdates();
    const acceptAccounts = (accounts: AccountSummary[]) => {
      started.current = session;
      setAccounts(previous => mergeServerAccounts(previous, usage.apply(accounts)));
      setLoading(false);
    };
    const unavailable = () => {
      if (!current() || received.has('native-accounts')) return;
      setLoading(false);
      Toast.fail(t('client.mobile.couldNotSyncCloudDataYouRemainSignedIn'));
    };
    const connection = new ClientUpdatesConnection({
      baseUrl: session.baseUrl,
      topics: ['native-accounts', 'account-usage', 'providers', 'profile', 'mailbox',
        'directories', 'releases', 'codex-status', 'port-mappings'],
      credentials: () => current() ? { accessToken: session.accessToken,
        usageRefreshSeconds: minutes * 60, after: alerts?.after() } : undefined,
      recoverAuthentication: token => recoverSubscription(session, token),
      snapshot: (topic, data, acknowledge) => {
        if (!current() || !data || typeof data !== 'object') return;
        if (topic === 'native-accounts') {
          try { acceptAccounts(parseAccountSummary(data)); } catch { unavailable(); return; }
        } else if (topic === 'account-usage') {
          usage.receive(data);
          setAccounts(previous => usage.apply(previous));
        } else if (topic === 'providers') {
          try { setProviders(parseRemoteProviders(data)); } catch { return; }
        } else if (topic === 'profile') {
          void saveUserProfile(session, data).then(profile => {
            if (current() && session.profile === profile) setProfile(profile);
          }).catch(() => undefined);
        } else if (topic === 'mailbox' && 'counts' in data && data.counts && typeof data.counts === 'object') {
          const status = data as InboxStatus;
          inbox?.receive(status);
          void alerts?.receive(status).then(after => {
            if (after && current()) acknowledge(after);
          }).catch(() => undefined);
        } else if (['directories', 'releases', 'codex-status', 'port-mappings'].includes(topic)) publishClientUpdate(topic, data);
        received.add(topic);
      },
      error: (topic, code) => {
        if (!current()) return;
        if (topic === 'port-mappings' && code === 'unknown_topic') publishClientUpdate(topic, null);
        if (topic === 'native-accounts') unavailable();
      },
      fallback: () => {
        if (!current() || started.current === session) return;
        started.current = session;
        publishClientUpdate('unavailable', true);
        void inbox?.refresh();
        void fetchAccountSummary(session).then(accounts => {
          if (current() && !received.has('native-accounts')) acceptAccounts(accounts);
        }).catch(unavailable);
        void fetchRemoteDevices(session, true).then(devices => {
          if (!current()) return;
          setDevices(previous => previous.length ? previous : devices);
          setDevicesLoaded(true);
        }).catch(() => undefined);
        void fetchRemoteProviders(session).then(providers => {
          if (current() && !received.has('providers')) setProviders(providers);
        }).catch(() => undefined);
        void fetchUserProfile(session).then(profile => {
          if (current() && !received.has('profile')) setProfile(profile);
        }).catch(() => undefined);
      },
    });
    connectionRef.current = connection;
    const start = () => {
      if (!current()) return;
      connection.setForeground(AppState.currentState === 'active' || backgroundMail.current);
      connection.start();
    };
    if (alerts) void alerts.prepare().then(start, start);
    else start();
    return () => {
      active = false;
      connectionRef.current = undefined;
      connection.stop();
    };
  }, [session, minutes, alerts, inbox, setAccounts, setDevices, setDevicesLoaded, setProfile, setProviders, setLoading]);

  useEffect(() => {
    const foreground = (state: string) => connectionRef.current?.setForeground(state === 'active' || linked);
    foreground(AppState.currentState);
    const listener = AppState.addEventListener('change', foreground);
    return () => listener.remove();
  }, [linked]);
}
