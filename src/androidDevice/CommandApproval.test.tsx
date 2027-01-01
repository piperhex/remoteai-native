// @vitest-environment jsdom
import React, { act, type PropsWithChildren } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BottomSheetAction } from '../components/BottomSheet';
import { ApprovalSheet } from './ApprovalSheet';
import { approvalPolicy, checkAccess, setApprovalChoice, setPresence } from './bridge';
import { DeviceSettingsRows } from './DeviceSettingsRows';
import { DeviceSettingsSheet } from './DeviceSettingsSheet';

const api = vi.hoisted(() => ({
  status: vi.fn(), dismissNotification: vi.fn(), execute: vi.fn(), setCommandBackground: vi.fn(),
  configureCommandBackground: vi.fn(), settings: vi.fn(), request: vi.fn(), confirmAdbRoot: vi.fn(),
  enableRoot: vi.fn(), disconnect: vi.fn(),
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
type Sheet = PropsWithChildren<{ title: string; actions: BottomSheetAction[]; hideCloseButton?: boolean }>;
vi.mock('../components/BottomSheet', () => ({
  BottomSheet: ({ title, actions, children, hideCloseButton }: Sheet) => <>
    <h2>{title}</h2>
    {!hideCloseButton && <button>×</button>}
    {children}
    <footer>{actions.map(item =>
      <button key={item.label} data-seconds={item.countdownSeconds}
        disabled={item.disabled || item.loading} onClick={item.onPress}>
        {item.label}
      </button>)}</footer>
  </>,
}));

let root: Root;
let container: HTMLDivElement;
const button = (label: string) =>
  Array.from(container.querySelectorAll('button')).find(item => item.textContent === label)!;
const click = (label: string) => act(() => button(label).click());
const advance = (milliseconds: number) => act(() => { vi.advanceTimersByTime(milliseconds); });
const manual = 'client.wifiDebug.askEach';
const automatic = 'client.wifiDebug.allowAll';
const always = 'client.wifiDebug.allowAlways';
const enable = 'client.wifiDebug.rootOn';
const disable = 'client.wifiDebug.rootOff';
const done = 'client.shared.done';
const basic = { mode: 'basic', port: 0, paired: false, pairing: false, adbRootRequest: null };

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

async function open(mode: 'basic' | 'root' | 'adb') {
  const onClose = vi.fn();
  api.status.mockResolvedValue({ ...basic, mode, port: mode === 'adb' ? 37001 : 0, paired: mode !== 'basic' });
  await checkAccess();
  setPresence('phone', true);
  act(() => root.render(<DeviceSettingsSheet panel={mode === 'adb' ? 'wifi' : 'root'} onClose={onClose} />));
  return onClose;
}

it('waits five full seconds for an explicit Root tap and keeps Done separate from turning it off', async () => {
  const close = await open('basic');
  expect(button('×')).toBeUndefined();
  const action = button(enable);
  for (let seconds = 5; seconds > 0; seconds--) {
    expect(button(enable)).toBe(action);
    expect(action.dataset.seconds).toBe(String(seconds));
    expect(action.disabled).toBe(true);
    click(enable);
    advance(seconds === 1 ? 999 : 1000);
  }
  expect(action.disabled).toBe(true);
  advance(1);
  expect(action.disabled).toBe(false);
  expect(action.dataset.seconds).toBe('0');
  expect(api.enableRoot).not.toHaveBeenCalled();
  const enabled = { ...basic, mode: 'root' };
  api.status.mockResolvedValue(enabled);
  api.enableRoot.mockResolvedValue(enabled);
  await act(async () => { action.click(); action.click(); });
  expect(api.enableRoot).toHaveBeenCalledTimes(1);
  expect(button('×')).toBeUndefined();
  expect(container.querySelector('footer')?.textContent).toBe(done);
  expect(button(disable).closest('footer')).toBeNull();
  click(done);
  expect(close).toHaveBeenCalledOnce();
  expect(api.disconnect).not.toHaveBeenCalled();
  expect(approvalPolicy()).toEqual({ mode: 'root', choice: 'ask' });
  api.status.mockResolvedValue(basic);
  api.disconnect.mockResolvedValue(basic);
  await act(async () => button(disable).click());
  expect(api.disconnect).toHaveBeenCalledOnce();
  expect(button(enable).disabled).toBe(true);
  expect(button(enable).dataset.seconds).toBe('5');
});

it('can dismiss a blocked Root panel without disconnecting ordinary Wi-Fi debugging', async () => {
  const close = await open('basic');
  api.status.mockResolvedValue({ ...basic, mode: 'adb', port: 37001 });
  await act(async () => { await checkAccess(); });
  expect(button('×')).toBeUndefined();
  expect(button(enable)).toBeUndefined();
  expect(button(disable)).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
  click(done);
  expect(close).toHaveBeenCalledOnce();
  expect(api.disconnect).not.toHaveBeenCalled();
});

it('starts a new countdown after dismissing a Root prompt, even if the first one was ready', async () => {
  await open('basic');
  advance(5000);
  act(() => root.render(null));
  await open('basic');
  expect(button(enable).disabled).toBe(true);
  expect(button(enable).dataset.seconds).toBe('5');
  advance(2000);
  act(() => root.render(null));
  expect(vi.getTimerCount()).toBe(0);
  expect(api.enableRoot).not.toHaveBeenCalled();
});

it('retains the short tap guard for individual Root commands', () => {
  const decide = vi.fn();
  const request = {
    mode: 'root', id: 'single', action: 'shell', command: 'pwd', cwd: null, timeoutSeconds: 10,
  } as const;
  act(() => root.render(<ApprovalSheet request={request} decide={decide} />));
  const allow = button('client.wifiDebug.approve');
  expect(allow.dataset.seconds).toBeUndefined();
  advance(899);
  act(() => allow.click());
  expect(decide).not.toHaveBeenCalled();
  advance(1);
  act(() => allow.click());
  expect(decide).toHaveBeenCalledExactlyOnceWith(true);
});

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

it('requires a fresh local decision after notification pairing and on every replacement request', async () => {
  const pending = { mode: 'basic', port: 0, paired: true, pairing: false, adbRootRequest: 'first' };
  api.status.mockResolvedValue(pending);
  await checkAccess();
  setPresence('phone', true);
  act(() => root.render(<DeviceSettingsSheet panel="wifi" onClose={vi.fn()} />));
  expect(container.textContent).toContain('client.wifiDebug.adbRootTitle');
  expect(container.textContent).toContain('client.wifiDebug.adbRootDetails');
  expect(button('×')).toBeUndefined();
  const confirm = 'client.wifiDebug.adbRootConfirm';
  expect(button(confirm).disabled).toBe(true);
  expect(button(always)).toBeUndefined();
  click('client.accounts.cancel');
  expect(button(confirm)).toBeUndefined();
  expect(button('×')).toBeDefined();
  expect(button('client.wifiDebug.connect')).toBeDefined();
  expect(api.confirmAdbRoot).not.toHaveBeenCalled();
  expect(api.execute).not.toHaveBeenCalled();
  api.status.mockResolvedValue({ ...pending, adbRootRequest: 'second' });
  await act(async () => { await checkAccess(); });
  advance(5000);
  expect(button(confirm).disabled).toBe(false);
  api.status.mockResolvedValue({ ...pending, adbRootRequest: 'third' });
  await act(async () => { await checkAccess(); });
  expect(button(confirm).dataset.seconds).toBe('5');
  advance(4999);
  click(confirm);
  expect(api.confirmAdbRoot).not.toHaveBeenCalled();
  advance(1);
  const accepted = { ...pending, mode: 'root', port: 37123, adbRootRequest: null };
  api.confirmAdbRoot.mockResolvedValue(accepted);
  api.status.mockResolvedValue(accepted);
  await act(async () => button(confirm).click());
  expect(api.confirmAdbRoot).toHaveBeenCalledExactlyOnceWith('third');
  expect(container.textContent).toContain('client.wifiDebug.adbRootConnected');
  expect(button('×')).toBeUndefined();
  expect(button('client.wifiDebug.disconnect').closest('footer')).toBeNull();
  expect(container.querySelector('footer')?.textContent).toBe(done);
  expect(approvalPolicy()).toEqual({ mode: 'root', choice: 'ask' });
});

it('requires a separate Root review for Allow all on a wireless Root connection', async () => {
  api.status.mockResolvedValue({ ...basic, mode: 'root', port: 37123, paired: true });
  await checkAccess();
  setPresence('phone', true);
  act(() => root.render(<DeviceSettingsSheet panel="wifi" onClose={vi.fn()} />));
  click(always);
  expect(container.textContent).toContain('client.wifiDebug.allowAlwaysTitle');
  expect(container.textContent).toContain('client.wifiDebug.rootHint');
  expect(button(always).disabled).toBe(true);
  expect(api.setCommandBackground).not.toHaveBeenCalled();
  advance(5000);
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
  expect(Boolean(button('×'))).toBe(mode === 'adb');
  expect(button(automatic).disabled).toBe(true);
  click(automatic);
  expect(approvalPolicy()?.choice).toBe('ask');
  click('client.accounts.cancel');
  expect(button(manual).getAttribute('aria-checked')).toBe('true');
  click(automatic);
  advance(mode === 'root' ? 4999 : 899);
  expect(button(automatic).disabled).toBe(true);
  expect(button(automatic).dataset.seconds).toBe(mode === 'root' ? '1' : undefined);
  advance(1);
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
  advance(5000);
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
  expect(button('×')).toBeDefined();
  expect(container.querySelector('footer')?.textContent).toBe('client.wifiDebug.disconnect');
  click(always);
  expect(container.textContent).toContain('client.wifiDebug.allowAdbBackgroundTitle');
  expect(container.textContent).toContain('client.wifiDebug.consent');
  expect(container.textContent).not.toContain('client.wifiDebug.rootHint');
  expect(button(always).disabled).toBe(true);
  expect(api.setCommandBackground).not.toHaveBeenCalled();
  advance(900);
  click(always);
  expect(api.setCommandBackground).toHaveBeenCalledExactlyOnceWith('adb');
  expect(approvalPolicy()).toEqual({ mode: 'adb', choice: 'always' });
  click(manual);
  expect(api.setCommandBackground).toHaveBeenLastCalledWith(null);
  expect(approvalPolicy()?.choice).toBe('ask');
});

it('requires a separate review for lasting Root consent and lets the user revoke it offline', async () => {
  const close = await open('root');
  click(always);
  expect(button('×')).toBeUndefined();
  expect(container.textContent).toContain('client.wifiDebug.allowAllDetails');
  expect(container.textContent).toContain('client.wifiDebug.rootHint');
  expect(container.textContent).toContain('client.wifiDebug.allowAlwaysHint');
  expect(container.textContent).not.toContain('client.wifiDebug.allowAllReset');
  expect(button(always).disabled).toBe(true);
  advance(4000);
  click('client.accounts.cancel');
  expect(approvalPolicy()?.choice).toBe('ask');
  click(always);
  expect(button(always).dataset.seconds).toBe('5');
  advance(4999);
  click(always);
  expect(api.setCommandBackground).not.toHaveBeenCalled();
  advance(1);
  expect(button(always).dataset.seconds).toBe('0');
  expect(approvalPolicy()?.choice).toBe('ask');
  click(always);
  expect(api.setCommandBackground).toHaveBeenCalledExactlyOnceWith('root');
  expect(container.querySelector('footer')?.textContent).toBe(done);
  click(done);
  expect(close).toHaveBeenCalledOnce();
  expect(api.disconnect).not.toHaveBeenCalled();
  expect(approvalPolicy()?.choice).toBe('always');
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
  advance(5000);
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
    advance(5000);
    click(label);
    expect(button(label).getAttribute('aria-checked')).toBe('true');
  }
  expect(api.setCommandBackground.mock.calls).toEqual([['root'], [null]]);
  act(() => setPresence('phone', false));
  act(() => setPresence('phone', true));
  expect(approvalPolicy()?.choice).toBe('ask');
});
