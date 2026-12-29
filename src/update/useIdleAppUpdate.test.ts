import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useIdleAppUpdate } from './useIdleAppUpdate';

const state = vi.hoisted(() => ({ effect: null as (() => (() => void) | undefined) | null,
  app: { currentState: 'active', addEventListener: vi.fn(() => ({ remove: vi.fn() })) },
  wifi: vi.fn(), refresh: vi.fn(), checked: vi.fn(), start: vi.fn(), ignored: vi.fn() }));
vi.mock('react', () => ({ useRef: (current: unknown) => ({ current }),
  useEffect: (effect: typeof state.effect) => { state.effect = effect; } }));
vi.mock('react-native', () => ({ Platform: { OS: 'android' }, AppState: state.app }));
vi.mock('./androidSharedDownload', () => ({ canAutoDownload: state.wifi }));
vi.mock('./appUpdate', () => ({ refreshAndroidUpdateDownloadState: state.refresh,
  startAndroidUpdateDownload: state.start }));
vi.mock('./startupUpdate', () => ({ onCheckedRelease: state.checked,
  startupUpdateOptions: { readIgnoredVersion: state.ignored } }));
const release = { version: '2.0.0', androidAsset: { name: 'android.apk' } };
let cleanup: (() => void) | undefined;
beforeEach(() => {
  vi.useFakeTimers(); vi.resetAllMocks(); state.app.currentState = 'active';
  state.wifi.mockResolvedValue(true); state.refresh.mockResolvedValue({ status: 'idle' });
  state.checked.mockReturnValue(() => {}); state.ignored.mockResolvedValue(null);
});
afterEach(() => { cleanup?.(); vi.useRealTimers(); });
function mount(available = true) {
  const touch = useIdleAppUpdate();
  cleanup = state.effect?.();
  if (available) state.checked.mock.calls[0][0](release);
  return touch;
}

it('only prepares a checked package once, after an idle minute on Wi-Fi', async () => {
  mount(false);
  await vi.advanceTimersByTimeAsync(12 * 60 * 60_000);
  expect(state.refresh).not.toHaveBeenCalled();
  state.checked.mock.calls[0][0](release);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(state.start).toHaveBeenCalledExactlyOnceWith(release, { wifiOnly: true });
  await vi.advanceTimersByTimeAsync(12 * 60 * 60_000);
  expect(state.start).toHaveBeenCalledOnce();
  const next = { ...release, version: '2.1.0' };
  state.checked.mock.calls[0][0](next);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(state.start).toHaveBeenLastCalledWith(next, { wifiOnly: true });
  expect(state.start).toHaveBeenCalledTimes(2);
});

it.each(['cellular', 'background', 'ignored', 'downloaded', 'cancelled'])('does not start when %s', async reason => {
  if (reason === 'cellular') state.wifi.mockResolvedValue(false);
  if (reason === 'background') state.app.currentState = 'background';
  if (reason === 'ignored') state.ignored.mockResolvedValue(release.version);
  if (reason === 'downloaded') state.refresh.mockResolvedValue({ status: 'downloaded' });
  if (reason === 'cancelled') state.refresh.mockResolvedValue({ status: 'cancelled', version: release.version });
  mount(); await vi.advanceTimersByTimeAsync(60_000);
  expect(state.start).not.toHaveBeenCalled();
});

it('rechecks user activity and Wi-Fi after a slow local download state check', async () => {
  let resolve!: (value: unknown) => void;
  state.refresh.mockReturnValue(new Promise(done => { resolve = done; }));
  const touch = mount();
  await vi.advanceTimersByTimeAsync(60_000);
  touch(); state.wifi.mockResolvedValue(false);
  resolve({ status: 'idle' });
  await vi.advanceTimersByTimeAsync(1);
  expect(state.start).not.toHaveBeenCalled();
});
