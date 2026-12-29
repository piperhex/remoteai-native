// @vitest-environment jsdom
import React, { act, type PropsWithChildren } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BottomSheetAction } from '../components/BottomSheet';
import { approvalPolicy, checkAccess, setApprovalChoice, setPresence } from './bridge';
import { DeviceSettingsRows } from './DeviceSettingsRows';
import { DeviceSettingsSheet } from './DeviceSettingsSheet';

const api = vi.hoisted(() => ({
  status: vi.fn(), dismissNotification: vi.fn(), execute: vi.fn(), setCommandBackground: vi.fn(),
  configureCommandBackground: vi.fn(), settings: vi.fn(), request: vi.fn(), confirmAdbRoot: vi.fn(),
}));
interface Control extends PropsWithChildren {
  accessibilityState?: { checked: boolean };
  onPress: () => void;
  disabled?: boolean;
}
vi.mock('react-native', () => ({
  NativeModules: { AndroidDevice: api }, Platform: { OS: 'android', Version: 35 },
  Text: ({ children, numberOfLines }: PropsWithChildren<{ numberOfLines?: number }>) =>
    <span data-lines={numberOfLines}>{children}</span>,
  View: 'div', TextInput: 'input', Keyboard: { dismiss: vi.fn() },
  PermissionsAndroid: {
    PERMISSIONS: { POST_NOTIFICATIONS: 'notifications' }, check: async () => true, request: api.request,
  },
  Pressable: ({ accessibilityState, children, onPress, disabled }: Control) =>
    <button role="radio" aria-checked={accessibilityState?.checked} disabled={disabled}
      onClick={onPress}>{children}</button>,
}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
vi.mock('../i18n', () => ({ t: (key: string) => key, useLanguage: () => undefined }));
vi.mock('../settings/styles', () => ({ useStyles: () => ({}), settingsColors: {} }));
vi.mock('../theme/store', () => ({ useThemeColor: () => () => undefined }));
vi.mock('./styles', () => ({ useDeviceStyles: () => ({}) }));
vi.mock('../components/SheetScrollView', () => ({ SheetInset: 'div', SHEET_READABLE_WIDTH: 440 }));
vi.mock('../components/IndicatorScrollView', () => ({
  IndicatorScrollView: ({ children }: PropsWithChildren) => children,
}));
vi.mock('../components/BottomSheet', () => ({
  BottomSheet: ({ title, actions, children }: PropsWithChildren<{ title: string; actions: BottomSheetAction[] }>) => <>
    <h2>{title}</h2>
    {children}
    {actions.map(item => <button key={item.label} disabled={item.disabled} onClick={item.onPress}>
      {item.label}
    </button>)}
  </>,
}));

let root: Root;
let container: HTMLDivElement;
const button = (label: string) =>
  Array.from(container.querySelectorAll('button')).find(item => item.textContent === label)!;
const click = (label: string) => act(() => button(label).click());
const manual = 'client.wifiDebug.askEach';
const automatic = 'client.wifiDebug.allowAll';
const always = 'client.wifiDebug.allowAlways';

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('React', React);
  vi.useFakeTimers();
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  setPresence('', false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function open(mode: 'root' | 'adb') {
  api.status.mockResolvedValue({ mode, port: mode === 'adb' ? 37001 : 0, paired: true, pairing: false });
  await checkAccess();
  setPresence('phone', true);
  act(() => root.render(<DeviceSettingsSheet panel={mode === 'root' ? 'root' : 'wifi'} onClose={vi.fn()} />));
}

it('keeps both Wi-Fi Root and Allow all statuses readable when the settings rows need to wrap', async () => {
  api.status.mockResolvedValue({ mode: 'root', port: 37123, paired: true, pairing: false });
  await checkAccess();
  setPresence('phone', true);
  setApprovalChoice(approvalPolicy()!, 'always');
  act(() => root.render(<DeviceSettingsRows />));
  const rows = container.querySelectorAll('button');
  expect(rows[0].textContent).toContain('client.wifiDebug.adbRootStatus');
  expect(rows[1].textContent).toContain(always);
  expect(container.querySelector('[data-lines="1"]')).toBeNull();
});

it('requires a local decision after notification pairing and a separate Root review for Allow all', async () => {
  const pending = { mode: 'basic', port: 0, paired: true, pairing: false, adbRootRequest: 'first' };
  api.status.mockResolvedValue(pending);
  await checkAccess();
  setPresence('phone', true);
  act(() => root.render(<DeviceSettingsSheet panel="wifi" onClose={vi.fn()} />));
  expect(container.textContent).toContain('client.wifiDebug.adbRootTitle');
  expect(container.textContent).toContain('client.wifiDebug.adbRootDetails');
  const confirm = 'client.wifiDebug.adbRootConfirm';
  expect(button(confirm).disabled).toBe(true);
  expect(button(always)).toBeUndefined();
  click('client.accounts.cancel');
  expect(button(confirm)).toBeUndefined();
  expect(button('client.wifiDebug.connect')).toBeDefined();
  expect(api.confirmAdbRoot).not.toHaveBeenCalled();
  expect(api.execute).not.toHaveBeenCalled();
  api.status.mockResolvedValue({ ...pending, adbRootRequest: 'second' });
  await act(async () => { await checkAccess(); });
  act(() => { vi.advanceTimersByTime(1000); });
  const accepted = { ...pending, mode: 'root', port: 37123, adbRootRequest: null };
  api.confirmAdbRoot.mockResolvedValue(accepted);
  api.status.mockResolvedValue(accepted);
  await act(async () => button(confirm).click());
  expect(api.confirmAdbRoot).toHaveBeenCalledExactlyOnceWith('second');
  expect(container.textContent).toContain('client.wifiDebug.adbRootConnected');
  expect(button('client.wifiDebug.disconnect')).toBeDefined();
  expect(approvalPolicy()).toEqual({ mode: 'root', choice: 'ask' });
  click(always);
  expect(container.textContent).toContain('client.wifiDebug.allowAlwaysTitle');
  expect(container.textContent).toContain('client.wifiDebug.rootHint');
  expect(button(always).disabled).toBe(true);
  expect(api.setCommandBackground).not.toHaveBeenCalled();
  act(() => { vi.advanceTimersByTime(1000); });
  click(always);
  expect(approvalPolicy()).toEqual({ mode: 'root', choice: 'always' });
  expect(api.setCommandBackground).toHaveBeenCalledExactlyOnceWith('root');
  expect(button(always).getAttribute('aria-checked')).toBe('true');
  click(manual);
  expect(api.setCommandBackground).toHaveBeenLastCalledWith(null);
  expect(approvalPolicy()?.choice).toBe('ask');
});

it.each(['root', 'adb'] as const)('guards %s session consent and immediately restores manual approval', async mode => {
  await open(mode);
  expect(button(always).disabled).toBe(false);
  expect(button(manual).getAttribute('aria-checked')).toBe('true');
  click(automatic);
  expect(container.textContent).toContain('client.wifiDebug.allowAllDetails');
  expect(button(automatic).disabled).toBe(true);
  click(automatic);
  expect(approvalPolicy()?.choice).toBe('ask');
  click('client.accounts.cancel');
  expect(button(manual).getAttribute('aria-checked')).toBe('true');
  click(automatic);
  act(() => { vi.advanceTimersByTime(1000); });
  click(automatic);
  expect(button(automatic).getAttribute('aria-checked')).toBe('true');
  expect(approvalPolicy()).toEqual({ mode, choice: 'session' });
  click(manual);
  expect(approvalPolicy()?.choice).toBe('ask');
  expect(api.execute).not.toHaveBeenCalled();
  expect(api.setCommandBackground).not.toHaveBeenCalled();
});

it.each([automatic, always])('rejects offline or stale %s reviews', async label => {
  await open('root');
  click(label);
  act(() => { vi.advanceTimersByTime(1000); });
  const stale = button(label);
  act(() => setPresence('phone', false));
  expect(button(label).disabled).toBe(true);
  expect(container.textContent).not.toContain('client.wifiDebug.allowAllDetails');
  act(() => setPresence('phone', true));
  act(() => stale.click());
  expect(approvalPolicy()?.choice).toBe('ask');
  expect(button(manual).getAttribute('aria-checked')).toBe('true');
});

it('requires a local review for background ADB and offers immediate revocation', async () => {
  await open('adb');
  click(always);
  expect(container.textContent).toContain('client.wifiDebug.allowAdbBackgroundTitle');
  expect(container.textContent).toContain('client.wifiDebug.consent');
  expect(container.textContent).not.toContain('client.wifiDebug.rootHint');
  expect(button(always).disabled).toBe(true);
  expect(api.setCommandBackground).not.toHaveBeenCalled();
  act(() => { vi.advanceTimersByTime(1000); });
  click(always);
  expect(api.setCommandBackground).toHaveBeenCalledExactlyOnceWith('adb');
  expect(approvalPolicy()).toEqual({ mode: 'adb', choice: 'always' });
  click(manual);
  expect(api.setCommandBackground).toHaveBeenLastCalledWith(null);
  expect(approvalPolicy()?.choice).toBe('ask');
});

it('requires a separate review for lasting Root consent and lets the user revoke it offline', async () => {
  await open('root');
  click(always);
  expect(container.textContent).toContain('client.wifiDebug.allowAllDetails');
  expect(container.textContent).toContain('client.wifiDebug.rootHint');
  expect(container.textContent).toContain('client.wifiDebug.allowAlwaysHint');
  expect(container.textContent).not.toContain('client.wifiDebug.allowAllReset');
  expect(button(always).disabled).toBe(true);
  click('client.accounts.cancel');
  expect(approvalPolicy()?.choice).toBe('ask');
  click(always);
  act(() => { vi.advanceTimersByTime(1000); });
  click(always);
  expect(api.setCommandBackground).toHaveBeenCalledExactlyOnceWith('root');
  expect(container.textContent).not.toContain('client.wifiDebug.rootSession');
  act(() => setPresence('phone', false));
  expect(approvalPolicy()).toBeUndefined();
  expect(button(always).getAttribute('aria-checked')).toBe('true');
  expect(button(automatic).disabled).toBe(true);
  expect(container.textContent).toContain('client.wifiDebug.offline');
  expect(container.textContent).not.toContain('client.wifiDebug.ready');
  act(() => setPresence('phone', true));
  expect(approvalPolicy()).toEqual({ mode: 'root', choice: 'always' });
  expect(button(always).getAttribute('aria-checked')).toBe('true');
  expect(container.textContent).toContain('client.wifiDebug.selectDevice');
  expect(container.textContent).not.toContain('client.wifiDebug.offline');
  act(() => setPresence('phone', false));
  click(manual);
  expect(api.setCommandBackground).toHaveBeenLastCalledWith(null);
  act(() => setPresence('phone', true));
  expect(approvalPolicy()?.choice).toBe('ask');
  expect(container.textContent).toContain('client.wifiDebug.rootSession');
});

it('shows service availability, a notification settings action and a retry after startup failure', async () => {
  await open('root');
  click(always);
  act(() => { vi.advanceTimersByTime(1000); });
  click(always);
  expect(container.textContent).toContain('client.wifiDebug.rootBackgroundStarting');
  const background = async (commandBackground: string) => {
    api.status.mockResolvedValue({ mode: 'root', port: 0, paired: true, pairing: false, commandBackground });
    await act(async () => { await checkAccess(); });
  };
  await background('notifications');
  expect(container.textContent).toContain('client.wifiDebug.rootBackgroundNotifications');
  await act(async () => { button('client.wifiDebug.openNotifications').click(); });
  expect(api.settings).toHaveBeenCalledExactlyOnceWith('rootNotifications');
  await background('unavailable');
  expect(container.textContent).toContain('client.wifiDebug.rootBackgroundUnavailable');
  expect(button('client.wifiDebug.openNotifications')).toBeUndefined();
  click(always);
  expect(api.configureCommandBackground).toHaveBeenCalledTimes(2);
  await background('active');
  expect(container.textContent).toContain('client.wifiDebug.rootBackgroundReady');
  expect(api.request).not.toHaveBeenCalled();
  click(manual);
  expect(container.textContent).not.toContain('client.wifiDebug.rootBackgroundReady');
});

it('distinguishes session-only and lasting grants when changing the selection', async () => {
  await open('root');
  for (const label of [automatic, always, automatic]) {
    click(label);
    expect(button(label).disabled).toBe(true);
    act(() => { vi.advanceTimersByTime(1000); });
    click(label);
    expect(button(label).getAttribute('aria-checked')).toBe('true');
  }
  expect(api.setCommandBackground.mock.calls).toEqual([['root'], [null]]);
  act(() => setPresence('phone', false));
  act(() => setPresence('phone', true));
  expect(approvalPolicy()?.choice).toBe('ask');
});
