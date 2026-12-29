// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { approvalPolicy, checkAccess, disconnect, setApprovalChoice, setPresence,
  type AccessStatus } from './bridge';
import type { DevicePanel } from './panels';
import { useDeviceSetup, type DeviceSetup } from './useDeviceSetup';

const api = vi.hoisted(() => ({
  status: vi.fn(), pair: vi.fn(), connect: vi.fn(), confirmAdbRoot: vi.fn(), enableRoot: vi.fn(), disconnect: vi.fn(),
  execute: vi.fn(), info: vi.fn(), settings: vi.fn(), prepareNotification: vi.fn(),
  dismissNotification: vi.fn(), permission: vi.fn(), setCommandBackground: vi.fn(),
  configureCommandBackground: vi.fn(), check: vi.fn(),
}));
vi.mock('react-native', () => ({
  NativeModules: { AndroidDevice: api }, Keyboard: { dismiss: vi.fn() }, Platform: { OS: 'android', Version: 35 },
  PermissionsAndroid: {
    PERMISSIONS: { POST_NOTIFICATIONS: 'notifications' }, RESULTS: { GRANTED: 'granted' },
    request: api.permission, check: api.check,
  },
}));
vi.mock('../i18n', () => ({ t: (key: string) => key }));

const basic: AccessStatus = { mode: 'basic', paired: false, port: 0, pairing: false, pairingError: null };
const root: AccessStatus = { ...basic, mode: 'root' };
const adb: AccessStatus = { ...basic, mode: 'adb', paired: true, port: 45000 };
const pendingRoot: AccessStatus = { ...basic, paired: true, adbRootRequest: 'connection-1' };
const adbRoot: AccessStatus = { ...adb, mode: 'root', adbRootRequest: null };
let view: Root;
let state: DeviceSetup;
function Setup({ panel }: { panel: DevicePanel }) {
  state = useDeviceSetup(panel);
  return null;
}
const mount = (panel: DevicePanel) => act(() => { view.render(createElement(Setup, { panel, key: panel })); });

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.resetAllMocks();
  api.status.mockResolvedValue(basic);
  api.disconnect.mockResolvedValue(basic);
  setPresence('', false);
  await disconnect();
  view = createRoot(document.createElement('div'));
});
afterEach(() => {
  act(() => view.unmount());
  vi.unstubAllGlobals();
});

it('requires a fresh decision for root ADB and preserves the manual port after cancellation', async () => {
  await mount('wifi');
  await act(async () => { await checkAccess(); });
  expect(state.step).toBe('start');
  act(() => state.navigate('connect'));
  act(() => { state.showPort(); state.setConnectionPort('45000'); });
  api.connect.mockResolvedValue(pendingRoot);
  api.status.mockResolvedValue(pendingRoot);
  await act(async () => { state.connect(); });
  expect(api.connect).toHaveBeenCalledWith(45000);
  expect(state.adbRootRequest).toBe('connection-1');
  expect(state.message).toBeUndefined();
  expect(state.connected).toBe(false);
  expect(approvalPolicy()).toBeUndefined();
  act(() => state.cancelAdbRoot());
  expect(state.adbRootRequest).toBeNull();
  expect(state.mode).toBe('basic');
  expect(state.number).toBe('45000');
  expect(state.paired).toBe(true);
  expect(api.confirmAdbRoot).not.toHaveBeenCalled();
  expect(api.enableRoot).not.toHaveBeenCalled();
  expect(api.execute).not.toHaveBeenCalled();
});

it('retains pairing after a root probe and never resends the PIN or switches to su', async () => {
  await mount('required');
  act(() => state.navigate('manual'));
  act(() => state.setCode('000321'));
  api.pair.mockResolvedValue(pendingRoot);
  api.status.mockResolvedValue(pendingRoot);
  await act(async () => { state.pair(); });
  expect(state.adbRootRequest).toBe('connection-1');
  expect(state.code).toBe('');
  expect(state.mode).toBe('basic');
  expect(api.confirmAdbRoot).not.toHaveBeenCalled();
  api.confirmAdbRoot.mockResolvedValue(adbRoot);
  api.status.mockResolvedValue(adbRoot);
  await act(async () => {
    await Promise.all([state.confirmAdbRoot('connection-1'), state.confirmAdbRoot('connection-1')]);
  });
  expect(api.confirmAdbRoot).toHaveBeenCalledExactlyOnceWith('connection-1');
  expect(api.pair).toHaveBeenCalledExactlyOnceWith(0, '000321');
  expect(api.connect).not.toHaveBeenCalled();
  expect(api.enableRoot).not.toHaveBeenCalled();
  expect(state).toMatchObject({ mode: 'root', connected: true, wireless: true, port: 45000 });
  await mount('root');
  expect(state.connected).toBe(true);
  expect(state.wireless).toBe(true);
});

it('clears a cancelled prompt even if a poll started before the decision', async () => {
  api.status.mockResolvedValue(pendingRoot);
  await checkAccess();
  await mount('wifi');
  let resolve!: (status: AccessStatus) => void;
  api.status.mockReturnValueOnce(new Promise<AccessStatus>(done => { resolve = done; }));
  await act(async () => {
    const reading = checkAccess();
    await Promise.resolve();
    state.cancelAdbRoot();
    api.status.mockResolvedValue({ ...pendingRoot, adbRootRequest: null });
    resolve(pendingRoot);
    await reading;
  });
  expect(state.adbRootRequest).toBeNull();
  expect(state.step).toBe('connect');
  expect(api.confirmAdbRoot).not.toHaveBeenCalled();
});

it('does not carry Allow all through a new Wi-Fi root prompt on the same port', async () => {
  setPresence('phone', true);
  api.status.mockResolvedValue(adbRoot);
  await checkAccess();
  await mount('wifi');
  await act(async () => setApprovalChoice(approvalPolicy()!, 'always'));
  const prior = approvalPolicy()!;
  api.status.mockResolvedValue(pendingRoot);
  await act(async () => { await checkAccess(); });
  expect(approvalPolicy()).toBeUndefined();
  expect(api.setCommandBackground).toHaveBeenLastCalledWith(null);
  api.confirmAdbRoot.mockResolvedValue(adbRoot);
  api.status.mockResolvedValue(adbRoot);
  await act(async () => state.confirmAdbRoot('connection-1'));
  act(() => setApprovalChoice(prior, 'always'));
  expect(approvalPolicy()).toEqual({ mode: 'root', choice: 'ask' });
  expect(api.setCommandBackground.mock.calls).toEqual([['root'], [null]]);
});

it('keeps notification pairing optional, validates the port and clears the one-time code on failure', async () => {
  await mount('required');
  api.permission.mockResolvedValueOnce('denied');
  await act(async () => { await state.begin(); });
  expect(api.prepareNotification).not.toHaveBeenCalled();
  expect(state.step).toBe('manual');
  expect(state.message).toBe('client.wifiDebug.noNotifications');
  act(() => { state.setPairPort('65536'); state.setCode('123456'); });
  act(() => state.pair());
  expect(api.pair).not.toHaveBeenCalled();
  act(() => state.setPairPort('12345'));
  api.pair.mockRejectedValueOnce({ code: 'PAIR' });
  await act(async () => { state.pair(); });
  expect(api.pair).toHaveBeenCalledExactlyOnceWith(12345, '123456');
  expect(state.code).toBe('');
  expect(state.message).toBe('client.wifiDebug.pairFailed');
});

it('opens settings after preparing the notification and returns to the saved connection on failure', async () => {
  await mount('wifi');
  api.permission.mockResolvedValueOnce('granted');
  api.prepareNotification.mockResolvedValueOnce(true);
  await act(async () => { await state.begin(); });
  expect(api.settings).toHaveBeenCalledWith('wireless');
  expect(api.prepareNotification).toHaveBeenCalledBefore(api.settings);
  expect(api.prepareNotification).toHaveBeenCalledWith(expect.objectContaining({
    searching: 'client.wifiDebug.searching', ready: 'client.wifiDebug.replyHint',
    stop: 'client.wifiDebug.stopSearch', retry: 'client.wifiDebug.retryPairing',
    invalid: 'client.wifiDebug.invalidCode', expired: 'client.wifiDebug.codeTimeout',
    connecting: 'client.wifiDebug.searchConnection', paired: 'client.wifiDebug.pairedOnly',
    connected: 'client.wifiDebug.return', root: 'client.wifiDebug.adbRootNotice',
  }));
  api.status.mockResolvedValue({ ...basic, paired: true, pairingError: 'CONNECT' });
  await act(async () => { await checkAccess(); });
  expect(state.step).toBe('connect');
  expect(state.message).toBe('client.wifiDebug.connectFailed');
  act(() => state.navigate('start'));
  expect(state.message).toBeUndefined();
  api.status.mockResolvedValue(adb);
  await act(async () => { await checkAccess(); });
  expect(state.connected).toBe(true);
  await mount('root');
  expect(state.blocked).toBe(true);
  expect(api.enableRoot).not.toHaveBeenCalled();
});

it('returns from notification settings to the guide and leaves the next action to the phone user', async () => {
  api.status.mockResolvedValue({ ...basic, notificationsEnabled: false, wirelessEnabled: true });
  await checkAccess();
  await mount('wifi');
  api.permission.mockResolvedValueOnce('denied');
  await act(async () => { await state.begin(); });
  expect(state.manual).toBe(true);
  await act(async () => { await state.openNotifications(); });
  expect(api.settings).toHaveBeenCalledExactlyOnceWith('notifications');
  api.status.mockResolvedValue({ ...basic, notificationsEnabled: true, wirelessEnabled: true });
  await act(async () => { await checkAccess(); });
  expect(state.step).toBe('start');
  expect(state.message).toBeUndefined();
  expect(api.prepareNotification).not.toHaveBeenCalled();
  expect(api.connect).not.toHaveBeenCalled();
});

it('keeps explicit manual pairing selected when a previous search ends on an already paired phone', async () => {
  api.status.mockResolvedValue({ ...basic, paired: true, pairingStage: 'ready' });
  await checkAccess();
  await mount('wifi');
  expect(state.searching).toBe(true);
  api.status.mockResolvedValue({ ...basic, paired: true, pairingStage: null });
  await act(async () => { state.navigate('manual'); });
  expect(api.dismissNotification).toHaveBeenCalledOnce();
  expect(state.searching).toBe(false);
  expect(state.step).toBe('manual');
  expect(api.connect).not.toHaveBeenCalled();
});

it('requests notifications only after lasting Root consent and opens the Root channel settings', async () => {
  api.status.mockResolvedValue(root);
  api.check.mockResolvedValue(false);
  api.permission.mockResolvedValue('denied');
  await checkAccess();
  setPresence('phone', true);
  await mount('root');
  act(() => setApprovalChoice(approvalPolicy()!, 'session'));
  expect(api.permission).not.toHaveBeenCalled();
  expect(api.configureCommandBackground).not.toHaveBeenCalled();
  await act(async () => setApprovalChoice(approvalPolicy()!, 'always'));
  expect(api.permission).toHaveBeenCalledExactlyOnceWith('notifications');
  expect(api.configureCommandBackground).toHaveBeenLastCalledWith({
    title: 'client.wifiDebug.rootCommandChannel', message: 'client.wifiDebug.rootCommandNotification',
    stop: 'client.wifiDebug.rootOff',
  });
  api.status.mockResolvedValue({ ...root, commandBackground: 'notifications' });
  await act(async () => { await state.openNotifications(); });
  expect(api.settings).toHaveBeenCalledExactlyOnceWith('rootNotifications');
  expect(state.commandBackground).toBe('notifications');
  expect(state.approval?.choice).toBe('always');
  expect(api.prepareNotification).not.toHaveBeenCalled();
});

it('clears a rejected notification code when stopping the search and reopening the panel', async () => {
  api.status.mockResolvedValue({ ...basic, pairingStage: 'searching', pairingError: 'PAIR' });
  await checkAccess();
  await mount('wifi');
  expect(state.message).toBe('client.wifiDebug.pairFailed');
  api.status.mockResolvedValue({ ...basic, pairingStage: null });
  await act(async () => { state.stopSearch(); });
  expect(state.searching).toBe(false);
  expect(state.message).toBeUndefined();
  await mount('required');
  expect(state.pairingError).toBeNull();
  expect(state.message).toBeUndefined();
  expect(api.pair).not.toHaveBeenCalled();
  expect(api.prepareNotification).not.toHaveBeenCalled();
});

it('offers settings without blocking a local connection when the Wi-Fi hint is negative', async () => {
  api.status.mockResolvedValue({ ...basic, wifiActive: false, wirelessEnabled: false });
  await checkAccess();
  await mount('wifi');
  expect(state.needsWireless).toBe(true);
  expect(api.permission).not.toHaveBeenCalled();
  await act(async () => { await state.openWifi(); await state.openSettings(); });
  expect(api.settings.mock.calls).toEqual([['wifi'], ['wireless']]);
  act(() => state.confirmWireless());
  expect(state.needsWireless).toBe(false);
  act(() => state.navigate('connect'));
  api.connect.mockResolvedValueOnce(adb);
  api.status.mockResolvedValue(adb);
  await act(async () => { state.connect(); });
  expect(api.connect).toHaveBeenCalledExactlyOnceWith(0);
  expect(state.connected).toBe(true);
  expect(api.enableRoot).not.toHaveBeenCalled();
});

it('does not request notification permission twice and dismisses a search if settings fail', async () => {
  api.status.mockResolvedValue({ ...basic, notificationsEnabled: true, wirelessEnabled: true });
  await checkAccess();
  await mount('wifi');
  api.prepareNotification.mockResolvedValue(true);
  api.settings.mockRejectedValueOnce({ code: 'SETTINGS' });
  await act(async () => { await Promise.all([state.begin(), state.begin()]); });
  expect(api.permission).not.toHaveBeenCalled();
  expect(api.prepareNotification).toHaveBeenCalledTimes(1);
  expect(api.dismissNotification).toHaveBeenCalledTimes(1);
  expect(state.message).toBe('client.wifiDebug.settingsError');
});

it('uses discovery for a blank manual pairing port and clears the code on navigation', async () => {
  await mount('wifi');
  act(() => state.navigate('manual'));
  act(() => state.setCode('000321'));
  act(() => state.navigate('start'));
  expect(state.code).toBe('');
  act(() => state.navigate('manual'));
  act(() => state.setCode('000321'));
  api.pair.mockResolvedValue(adb);
  api.status.mockResolvedValue(adb);
  await act(async () => { state.pair(); });
  expect(api.pair).toHaveBeenCalledExactlyOnceWith(0, '000321');
  expect(state.code).toBe('');
  expect(state.connected).toBe(true);
});

it('shows the manual connection port after discovery fails and asks to pair after revocation', async () => {
  api.status.mockResolvedValue({ ...basic, paired: true });
  await checkAccess();
  await mount('wifi');
  expect(state.customPort).toBe(false);
  api.connect.mockRejectedValueOnce({ code: 'CONNECT' });
  await act(async () => { state.connect(); });
  expect(state.customPort).toBe(true);
  act(() => state.setConnectionPort('43532'));
  api.connect.mockRejectedValueOnce({ code: 'PAIR_REQUIRED' });
  api.status.mockResolvedValue(basic);
  await act(async () => { state.connect(); });
  expect(api.connect).toHaveBeenLastCalledWith(43532);
  expect(state.step).toBe('start');
  expect(state.message).toBe('client.wifiDebug.pairRequired');
  expect(api.permission).not.toHaveBeenCalled();
});

it('requires local opt-in, never falls back to ADB and drops Root when permission is lost', async () => {
  await mount('root');
  expect(api.enableRoot).not.toHaveBeenCalled();
  api.enableRoot.mockRejectedValueOnce({ code: 'ROOT' });
  await act(async () => { await state.enableRoot(); });
  expect(state.message).toBe('client.wifiDebug.rootDenied');
  expect(api.connect).not.toHaveBeenCalled();
  api.enableRoot.mockResolvedValueOnce(root);
  api.status.mockResolvedValue(root);
  await act(async () => { await state.enableRoot(); });
  expect(state.connected).toBe(true);
  await mount('wifi');
  expect(state.blocked).toBe(true);
  api.status.mockResolvedValue(basic);
  await act(async () => { await checkAccess(); });
  expect(state.mode).toBe('basic');
  expect(api.connect).not.toHaveBeenCalled();
});

it('deduplicates simultaneous polls and ignores a late response after disconnecting', async () => {
  await mount('wifi');
  let resolve!: (status: AccessStatus) => void;
  api.status.mockReturnValueOnce(new Promise<AccessStatus>(done => { resolve = done; }));
  await act(async () => {
    const read = checkAccess();
    expect(checkAccess()).toBe(read);
    await Promise.resolve();
    await disconnect();
    resolve(adb);
    expect((await read).mode).toBe('basic');
  });
  expect(state.mode).toBe('basic');
  expect(api.status).toHaveBeenCalledTimes(2);
});

it.each([root, adb, adbRoot])('scopes $mode consent on port $port to one online foreground session', async status => {
  api.status.mockResolvedValue(status);
  await checkAccess();
  expect(approvalPolicy()).toBeUndefined();
  setPresence('phone', true);
  const initial = approvalPolicy()!;
  expect(initial).toEqual({ mode: status.mode, choice: 'ask' });
  setApprovalChoice(initial, 'session');
  const grant = approvalPolicy()!;
  expect(grant.choice).toBe('session');
  await checkAccess();
  expect(approvalPolicy()).toBe(grant);
  setApprovalChoice(grant, 'ask');
  expect(approvalPolicy()?.choice).toBe('ask');
  setApprovalChoice(initial, 'session');
  expect(approvalPolicy()?.choice).toBe('ask');
  const beforeDisconnect = approvalPolicy()!;
  setApprovalChoice(beforeDisconnect, 'session');
  setPresence('phone', false);
  expect(approvalPolicy()).toBeUndefined();
  setPresence('phone', true);
  setApprovalChoice(beforeDisconnect, 'session');
  expect(approvalPolicy()).toEqual({ mode: status.mode, choice: 'ask' });
  setApprovalChoice(approvalPolicy()!, 'session');
  setPresence('phone', true);
  expect(approvalPolicy()?.choice).toBe('ask');
  setApprovalChoice(approvalPolicy()!, 'session');
  await disconnect();
  expect(approvalPolicy()).toBeUndefined();
  expect(api.enableRoot).not.toHaveBeenCalled();
  expect(api.connect).not.toHaveBeenCalled();
});

it('invalidates a grant when the port, mode or authenticated connection changes', async () => {
  setPresence('phone', true);
  expect(approvalPolicy()).toBeUndefined();
  api.status.mockResolvedValue(adb);
  await checkAccess();
  setApprovalChoice(approvalPolicy()!, 'session');
  api.status.mockResolvedValue({ ...adb, port: 45001 });
  await checkAccess();
  expect(approvalPolicy()).toEqual({ mode: 'adb', choice: 'ask' });
  setApprovalChoice(approvalPolicy()!, 'session');
  api.status.mockResolvedValue(root);
  await checkAccess();
  expect(approvalPolicy()).toEqual({ mode: 'root', choice: 'ask' });
  setApprovalChoice(approvalPolicy()!, 'session');
  api.status.mockResolvedValue(basic);
  await checkAccess();
  expect(approvalPolicy()).toBeUndefined();
  setPresence('phone', true, false);
  api.status.mockResolvedValue(root);
  await checkAccess();
  expect(approvalPolicy()).toBeUndefined();
});

it('binds background approval to one Wi-Fi connection and its own notification channel', async () => {
  api.status.mockResolvedValue(adb);
  setPresence('phone', true);
  await checkAccess();
  await mount('wifi');
  await act(async () => setApprovalChoice(approvalPolicy()!, 'always'));
  expect(api.setCommandBackground).toHaveBeenCalledExactlyOnceWith('adb');
  expect(api.configureCommandBackground).toHaveBeenLastCalledWith({
    title: 'client.wifiDebug.adbCommandChannel', message: 'client.wifiDebug.rootCommandNotification',
    stop: 'client.wifiDebug.disconnect',
  });
  await act(async () => state.openNotifications());
  expect(api.settings).toHaveBeenCalledExactlyOnceWith('adbNotifications');
  api.status.mockResolvedValue({ ...adb, port: adb.port + 1 });
  await act(async () => { await checkAccess(); });
  expect(approvalPolicy()).toEqual({ mode: 'adb', choice: 'ask' });
  expect(api.setCommandBackground).toHaveBeenLastCalledWith(null);
  expect(api.enableRoot).not.toHaveBeenCalled();
});

it('uses the Root warning channel but disconnects the Wi-Fi transport when stopping background access', async () => {
  api.status.mockResolvedValue(adbRoot);
  setPresence('phone', true);
  await checkAccess();
  await mount('wifi');
  expect(approvalPolicy()).toEqual({ mode: 'root', choice: 'ask' });
  await act(async () => setApprovalChoice(approvalPolicy()!, 'always'));
  expect(api.setCommandBackground).toHaveBeenCalledExactlyOnceWith('root');
  expect(api.configureCommandBackground).toHaveBeenLastCalledWith({
    title: 'client.wifiDebug.rootCommandChannel', message: 'client.wifiDebug.rootCommandNotification',
    stop: 'client.wifiDebug.disconnect',
  });
  await act(async () => state.openNotifications());
  expect(api.settings).toHaveBeenCalledExactlyOnceWith('rootNotifications');
  api.status.mockResolvedValue(root);
  await act(async () => { await checkAccess(); });
  expect(approvalPolicy()).toEqual({ mode: 'root', choice: 'ask' });
  expect(api.setCommandBackground).toHaveBeenLastCalledWith(null);
  expect(state.blocked).toBe(true);
});

it('limits lasting approval to the same secure device and active mode', async () => {
  setPresence('phone', true);
  api.status.mockResolvedValue(adb);
  await checkAccess();
  setApprovalChoice(approvalPolicy()!, 'always');
  expect(approvalPolicy()?.choice).toBe('always');
  expect(api.setCommandBackground).toHaveBeenLastCalledWith('adb');
  api.status.mockResolvedValue(root);
  await checkAccess();
  expect(approvalPolicy()).toEqual({ mode: 'root', choice: 'ask' });
  setApprovalChoice(approvalPolicy()!, 'always');
  const previous = approvalPolicy()!;
  setPresence('phone', true);
  setApprovalChoice(previous, 'ask');
  expect(approvalPolicy()?.choice).toBe('always');
  setPresence('other', true);
  expect(approvalPolicy()?.choice).toBe('ask');
  setApprovalChoice(approvalPolicy()!, 'always');
  setPresence('other', false, false);
  setPresence('other', true);
  expect(approvalPolicy()?.choice).toBe('ask');
  setApprovalChoice(approvalPolicy()!, 'always');
  api.status.mockResolvedValue(adb);
  await checkAccess();
  expect(approvalPolicy()).toEqual({ mode: 'adb', choice: 'ask' });
  api.status.mockResolvedValue(root);
  await checkAccess();
  setApprovalChoice(approvalPolicy()!, 'always');
  await disconnect();
  await checkAccess();
  expect(approvalPolicy()).toEqual({ mode: 'root', choice: 'ask' });
  expect(api.setCommandBackground).toHaveBeenLastCalledWith(null);
});
