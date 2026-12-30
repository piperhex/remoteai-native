import * as React from 'react';
import { beforeEach, vi } from 'vitest';

const runtime = vi.hoisted(() => ({ platform: 'android', recordScript: '', cursor: 0, states: [] as unknown[],
  refs: [] as { current: unknown }[], refCursor: 0,
  openURL: vi.fn(async (_url: string) => {}),
  webview: { reload: vi.fn(), goBack: vi.fn(), goForward: vi.fn(), injectJavaScript: vi.fn() } }));
vi.mock('react', async original => ({ ...await original<typeof React>(),
  useEffect: vi.fn(), useLayoutEffect: vi.fn(), useMemo: <T,>(factory: () => T) => factory(),
  useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
  useRef: (initial: unknown) => {
    const index = runtime.refCursor++;
    return runtime.refs[index] ??= { current: initial === null ? runtime.webview : initial };
  },
  useState: (initial: unknown) => {
    const index = runtime.cursor++;
    if (!(index in runtime.states)) runtime.states[index] = initial;
    return [runtime.states[index], (value: unknown) => {
      runtime.states[index] = typeof value === 'function' ? value(runtime.states[index]) : value;
    }];
  },
}));
vi.mock('react-native', () => ({ Linking: { openURL: runtime.openURL }, Keyboard: { dismiss: vi.fn() },
  StyleSheet: { absoluteFill: {} }, NativeModules: {},
  useWindowDimensions: () => ({ width: 393, height: 852, scale: 1, fontScale: 1 }),
  Modal: 'Modal', Platform: { get OS() { return runtime.platform; } },
  Pressable: 'Pressable', TextInput: 'TextInput', Text: 'Text', View: 'View' }));

beforeEach(() => {
  vi.stubGlobal('React', React); vi.clearAllMocks(); runtime.states = []; runtime.refs = []; runtime.platform = 'android';
  runtime.recordScript = '';
});

export { runtime };
