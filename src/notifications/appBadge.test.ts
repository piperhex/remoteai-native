import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ platform: { OS: 'android' }, android: vi.fn(), ios: vi.fn() }));
vi.mock('react-native', () => ({ Platform: mocks.platform, NativeModules: { AppBadge: { setCount: mocks.android } } }));
vi.mock('expo-notifications', () => ({ setBadgeCountAsync: mocks.ios }));
beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks(); mocks.platform.OS = 'android';
  mocks.android.mockResolvedValue(true); mocks.ios.mockResolvedValue(true);
});

it('sets and clears only the owned Android badge without using Expo cancel-all behavior', async () => {
  const { updateAppBadge } = await import('./appBadge');
  await updateAppBadge(5); await updateAppBadge(0);
  expect(mocks.android.mock.calls).toEqual([[5, '未读回复'], [0, '未读回复']]);
  expect(mocks.ios).not.toHaveBeenCalled();
});

it('serializes rapid counts so sign-out wins over a slow update', async () => {
  let finish!: (result: boolean) => void;
  mocks.android.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { updateAppBadge } = await import('./appBadge');
  const pending = updateAppBadge(8);
  const clear = updateAppBadge(0);
  await vi.waitFor(() => expect(mocks.android).toHaveBeenCalledTimes(1));
  finish(true); await Promise.all([pending, clear]);
  expect(mocks.android.mock.calls.map(([count]) => count)).toEqual([8, 0]);
});

it('uses the iOS system badge API and tolerates missing badge permission', async () => {
  mocks.platform.OS = 'ios'; mocks.ios.mockResolvedValue(false);
  const { updateAppBadge } = await import('./appBadge');
  await updateAppBadge(5); await updateAppBadge(0);
  expect(mocks.ios.mock.calls).toEqual([[5], [0]]);
  expect(mocks.android).not.toHaveBeenCalled();
});

it('recovers from a platform error on the next count', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  mocks.android.mockRejectedValueOnce(new Error('unavailable'));
  const { updateAppBadge } = await import('./appBadge');
  await updateAppBadge(5); await updateAppBadge(0);
  expect(mocks.android).toHaveBeenCalledTimes(2);
  expect(warn).toHaveBeenCalledOnce();
  warn.mockRestore();
});
