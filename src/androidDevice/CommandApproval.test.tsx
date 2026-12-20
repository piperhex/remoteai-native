// @vitest-environment jsdom
import React, { act, type PropsWithChildren } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BottomSheetAction } from '../components/BottomSheet';
import { approvalPolicy, checkAccess, setPresence } from './bridge';
import { DeviceSettingsSheet } from './DeviceSettingsSheet';

const api = vi.hoisted(() => ({ status: vi.fn(), dismissNotification: vi.fn(), execute: vi.fn() }));
interface Control extends PropsWithChildren {
  accessibilityState?: { checked: boolean };
  onPress: () => void;
  disabled?: boolean;
}
vi.mock('react-native', () => ({
  NativeModules: { AndroidDevice: api }, Platform: { OS: 'android', Version: 35 },
  Text: 'span', View: 'div', TextInput: 'input',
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
  BottomSheet: ({ actions, children }: PropsWithChildren<{ actions: BottomSheetAction[] }>) => <>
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

it.each(['root', 'adb'] as const)('guards %s session consent and immediately restores manual approval', async mode => {
  await open(mode);
  expect(button(manual).getAttribute('aria-checked')).toBe('true');
  click(automatic);
  expect(container.textContent).toContain('client.wifiDebug.allowAllDetails');
  expect(button(automatic).disabled).toBe(true);
  click(automatic);
  expect(approvalPolicy()?.allowAll).toBe(false);
  click('client.accounts.cancel');
  expect(button(manual).getAttribute('aria-checked')).toBe('true');
  click(automatic);
  act(() => { vi.advanceTimersByTime(1000); });
  click(automatic);
  expect(button(automatic).getAttribute('aria-checked')).toBe('true');
  expect(approvalPolicy()).toEqual({ mode, allowAll: true });
  click(manual);
  expect(approvalPolicy()?.allowAll).toBe(false);
  expect(api.execute).not.toHaveBeenCalled();
});

it('dismisses the review on disconnect and cannot opt in offline or via a stale dialog', async () => {
  await open('root');
  click(automatic);
  act(() => { vi.advanceTimersByTime(1000); });
  const stale = button(automatic);
  act(() => setPresence('phone', false));
  expect(button(automatic).disabled).toBe(true);
  expect(container.textContent).not.toContain('client.wifiDebug.allowAllDetails');
  act(() => setPresence('phone', true));
  act(() => stale.click());
  expect(approvalPolicy()?.allowAll).toBe(false);
  expect(button(manual).getAttribute('aria-checked')).toBe('true');
});
