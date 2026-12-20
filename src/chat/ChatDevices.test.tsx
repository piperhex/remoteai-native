import React, { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatDevices } from './ChatDevices';
import type { RemoteDevice } from '../types';

const hooks = vi.hoisted(() => ({ cursor: 0, values: [] as unknown[] }));
vi.mock('react', async original => ({ ...await original<typeof React>(),
  useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
  useState: (initial: unknown) => {
    const index = hooks.cursor++;
    if (!(index in hooks.values)) hooks.values[index] = initial;
    return [hooks.values[index], (value: unknown) => { hooks.values[index] = value; }];
  },
  useRef: (initial: unknown) => {
    const index = hooks.cursor++;
    if (!(index in hooks.values)) hooks.values[index] = { current: initial };
    return hooks.values[index];
  },
}));
vi.mock('react-native', () => ({ Pressable: 'Pressable', Text: 'Text', View: 'View',
  Platform: { OS: 'android' }, StyleSheet: { create: <T,>(value: T) => value } }));
vi.mock('@expo/vector-icons/Feather', () => ({ default: 'Icon' }));
vi.mock('../components/BottomSheet', () => ({ BottomSheet: 'BottomSheet' }));
vi.mock('../components/IndicatorScrollView', () => ({ IndicatorScrollView: 'IndicatorScrollView' }));

interface Props { children?: ReactNode; onPress?: () => void; disabled?: boolean }
function buttons(tree: ReactNode): ReactElement<Props>[] {
  return Children.toArray(tree).flatMap(child => isValidElement<Props>(child)
    ? child.props.onPress ? [child] : buttons(child.props.children) : []);
}
const phone = { deviceId: 'phone', name: 'Pixel 9', platform: 'android', online: false };
const host: RemoteDevice = { deviceId: 'pc', name: 'PC', platform: 'Windows', online: true,
  localProxyRunning: false, capabilities: [], lastSeenAt: '2026-11-05T00:00:00Z' };
const choose = vi.fn();
const onClose = vi.fn();
function render() {
  hooks.cursor = 0;
  const sheet = ChatDevices({ devices: [host, { ...host, deviceId: 'offline', online: false }],
    phones: [phone], choose, onClose });
  return { back: sheet.props.onBack, rows: buttons(sheet) };
}

beforeEach(() => {
  hooks.values = [];
  vi.stubGlobal('React', React);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('opens offline phone history via an online host and leaves ordinary host selection unchanged', () => {
  const first = render();
  first.rows[0].props.onPress!();
  expect(choose).not.toHaveBeenCalled();
  const hosts = render();
  expect(hosts.rows[2].props.disabled).toBe(true);
  hosts.rows[1].props.onPress!();
  expect(choose).toHaveBeenCalledWith(host.deviceId, phone);
  hosts.rows[0].props.onPress!();
  render().rows[1].props.onPress!();
  expect(choose).toHaveBeenLastCalledWith(host.deviceId);
});

it('handles the two Android callbacks for one Back press without skipping the device list', () => {
  render().rows[0].props.onPress!();
  render().back();
  vi.advanceTimersByTime(1);
  render().back();
  expect(onClose).not.toHaveBeenCalled();
  vi.advanceTimersByTime(250);
  render().back();
  expect(onClose).toHaveBeenCalledOnce();
});
