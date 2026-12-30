// @vitest-environment jsdom
import React, { act, type ReactNode, type Ref } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TabletStream } from '../../../vendor/shared/remote-desktop/tablet';
import { TabletViewer } from './TabletViewer';

type Layout = (event: { nativeEvent: { layout: { width: number; height: number } } }) => void;
const runtime = vi.hoisted(() => ({
  layout: vi.fn<Layout>() as Layout, attach: vi.fn(async () => {}), toggle: vi.fn() as () => void,
}));
vi.mock('react-native', () => {
  const container = ({ children, onLayout }: { children: ReactNode; onLayout?: Layout }) => {
    if (onLayout) runtime.layout = onLayout;
    return <div>{children}</div>;
  };
  return {
    View: container, KeyboardAvoidingView: container, Text: container, Pressable: container,
    Platform: { OS: 'android' }, ActivityIndicator: () => null, StyleSheet: { create: (s: unknown) => s },
    DeviceEventEmitter: { addListener: () => ({ remove: vi.fn() }) },
    NativeModules: { DesktopWindow: { tabletAttach: runtime.attach } },
    findNodeHandle: () => 7,
    requireNativeComponent: () => ({ ref }: { ref: Ref<HTMLCanvasElement> }) => <canvas ref={ref} />,
  };
});
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('../../components/Modal', () => ({ Modal: ({ children }: { children: ReactNode }) => children }));
vi.mock('../../i18n', () => ({ t: (key: string) => key, useLanguage: vi.fn() }));
vi.mock('../../theme/text', () => ({ textMetrics: () => ({}) }));
vi.mock('./useDesktopWindow', () => ({ useDesktopWindow: () => ({ update: vi.fn() }) }));
vi.mock('../terminal/useTerminalOrientation', () => ({ useTerminalOrientation: () => ({}) }));
vi.mock('./TabletMouse', () => ({ useTabletMouse: (_on: boolean, viewport: unknown) => ({ viewport }) }));
vi.mock('./TabletTools', () => ({
  TabletTools: ({ toggleKeyboard }: { toggleKeyboard: () => void }) => { runtime.toggle = toggleKeyboard; return null; },
}));
vi.mock('./DesktopKeyboard', () => ({
  DesktopKeyboard: ({ platform }: { platform: string }) => <span>{platform}</span>,
}));

beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  runtime.attach.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

it.each([undefined, 'macos'] as const)('keeps the same receiver during keyboard relayout on %s', platform => {
  const view = document.createElement('div');
  const root = createRoot(view);
  const mode = { width: 2400, height: 1080, fps: 60 };
  const stream: TabletStream = { id: 'session', offer: {
    version: 1, platform, policy: 'usb', lan: [], usbPort: 47000,
    expiresAt: Date.now() + 30_000, token: 'a'.repeat(43), certSha256: 'b'.repeat(43),
  } };
  const size = (width: number, height: number) =>
    act(() => runtime.layout({ nativeEvent: { layout: { width, height } } }));
  try {
    act(() => root.render(<TabletViewer stream={stream} mode={mode} close={vi.fn()} fail={vi.fn()} />));
    size(800, 360);
    const surface = view.querySelector('canvas');
    expect(surface).not.toBeNull();
    act(() => runtime.toggle());
    expect(view.querySelector('span')?.textContent).toBe(platform ?? 'windows');
    for (const height of [96, 0, 168, 360]) {
      size(800, height);
      expect(view.querySelector('canvas')).toBe(surface);
    }
    expect(runtime.attach).toHaveBeenCalledTimes(1);
    act(() => runtime.toggle());
    size(360, 800);
    expect(runtime.attach).toHaveBeenLastCalledWith(7, JSON.stringify(stream.offer), 1080, 2400, 60);
    expect(view.querySelector('canvas')).toBe(surface);
  } finally { act(() => root.unmount()); }
});
