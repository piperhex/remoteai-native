import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppRegistry, AppState } from 'react-native';
import { useLanguage } from '../i18n';
import type { AuthSession } from '../types';
import { checkAccess, isAndroid, isWirelessDebugging, refreshCommandNotification, useDeviceAccess } from './bridge';
import { registerDevice } from './deviceConnection';
import { TabletReceiver } from '../chat/desktop/TabletReceiver';
import { DevicePanelContext, type DevicePanel } from './panels';
import type { DeviceApproval } from './protocol';
import { ApprovalSheet } from './ApprovalSheet';
import { DeviceSettingsSheet } from './DeviceSettingsSheet';

type Props = { children: ReactNode; session: AuthSession };

if (isAndroid) {
  // Native owns the task ID and finishes it with the visible command service, including on React teardown.
  AppRegistry.registerHeadlessTask('RemoteAIBackgroundCommands', () => () => new Promise<void>(() => {}));
}

export function AndroidDeviceProvider(props: Props) {
  return isAndroid ? <DeviceHost {...props} /> : props.children;
}

function DeviceHost({ children, session }: Props) {
  const [panel, setPanel] = useState<DevicePanel>();
  const [registered, setRegistered] = useState<{ session: AuthSession; id: string }>();
  const [request, setRequest] = useState<DeviceApproval>();
  const connection = useRef<ReturnType<typeof registerDevice> | undefined>(undefined);
  const access = useDeviceAccess();
  const { pairing, approval } = access;
  const wireless = isWirelessDebugging(access);
  const monitorAdb = wireless && approval?.choice === 'always';
  const language = useLanguage();
  useEffect(() => { refreshCommandNotification(); }, [language]);

  useEffect(() => {
    const device = registerDevice(session, {
      confirm: setRequest,
      needsDebugging: () => setPanel(current => current ?? 'required'),
    }, id => setRegistered({ session, id }));
    connection.current = device;
    return () => {
      connection.current = undefined;
      device.stop();
    };
  }, [session]);

  useEffect(() => {
    if (!pairing && !wireless && !panel) return;
    const refresh = () => {
      if (monitorAdb || AppState.currentState === 'active') void checkAccess().catch(() => undefined);
    };
    refresh();
    const timer = setInterval(refresh, pairing ? 750 : 3000);
    return () => clearInterval(timer);
  }, [wireless, pairing, panel, monitorAdb]);

  return <DevicePanelContext.Provider value={setPanel}>
    {children}
    {access.secure && registered?.session === session && registered.id === access.deviceId &&
      <TabletReceiver session={session} deviceId={registered.id} />}
    {panel && <DeviceSettingsSheet key={panel} panel={panel} onClose={() => setPanel(undefined)} />}
    {request && <ApprovalSheet key={request.id} request={request}
      decide={allow => { void connection.current?.decide(request, allow); }} />}
  </DevicePanelContext.Provider>;
}
