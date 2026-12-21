import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppRegistry, AppState } from 'react-native';
import { useLanguage } from '../i18n';
import type { AuthSession } from '../types';
import { checkAccess, isAndroid, refreshRootNotification, useDeviceAccess } from './bridge';
import { registerDevice } from './deviceConnection';
import { DevicePanelContext, type DevicePanel } from './panels';
import type { DeviceApproval } from './protocol';
import { ApprovalSheet } from './ApprovalSheet';
import { DeviceSettingsSheet } from './DeviceSettingsSheet';

type Props = { children: ReactNode; session: AuthSession };

if (isAndroid) {
  // Native owns the task ID and finishes it with the visible Root service, including on React teardown.
  AppRegistry.registerHeadlessTask('RemoteAIRootCommands', () => () => new Promise<void>(() => {}));
}

export function AndroidDeviceProvider(props: Props) {
  return isAndroid ? <DeviceHost {...props} /> : props.children;
}

function DeviceHost({ children, session }: Props) {
  const [panel, setPanel] = useState<DevicePanel>();
  const [request, setRequest] = useState<DeviceApproval>();
  const connection = useRef<ReturnType<typeof registerDevice> | undefined>(undefined);
  const { mode, pairing } = useDeviceAccess();
  const language = useLanguage();
  useEffect(() => { refreshRootNotification(); }, [language]);

  useEffect(() => {
    const device = registerDevice(session, {
      confirm: setRequest,
      needsDebugging: () => setPanel(current => current ?? 'required'),
    });
    connection.current = device;
    return () => {
      connection.current = undefined;
      device.stop();
    };
  }, [session]);

  useEffect(() => {
    if (!pairing && mode !== 'adb' && !panel) return;
    const refresh = () => {
      if (AppState.currentState === 'active') void checkAccess().catch(() => undefined);
    };
    refresh();
    const timer = setInterval(refresh, pairing ? 750 : 3000);
    return () => clearInterval(timer);
  }, [mode, pairing, panel]);

  return <DevicePanelContext.Provider value={setPanel}>
    {children}
    {panel && <DeviceSettingsSheet key={panel} panel={panel} onClose={() => setPanel(undefined)} />}
    {request && <ApprovalSheet key={request.id} request={request}
      decide={allow => { void connection.current?.decide(request, allow); }} />}
  </DevicePanelContext.Provider>;
}
