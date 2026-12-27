// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { fetchRemoteDevices } from '../api/client';
import type { AuthSession, RemoteDevice } from '../types';
import { useSshComputers } from './useSshComputers';

vi.mock('../api/client', () => ({ fetchRemoteDevices: vi.fn() }));

it('shares one refresh per account, ignores late replies and lets the new account retry', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const root = createRoot(document.createElement('div'));
  const first = { baseUrl: 'https://example.test', email: 'first@example.test', accessToken: '', refreshToken: '' };
  const second = { ...first, email: 'second@example.test' };
  const receive = vi.fn();
  let directory!: ReturnType<typeof useSshComputers>;
  function Page({ session }: { session: AuthSession }) {
    directory = useSshComputers(session, [], receive);
    return null;
  }
  let complete!: (devices: RemoteDevice[]) => void;
  vi.mocked(fetchRemoteDevices)
    .mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce([]);
  try {
    await act(async () => root.render(<Page session={first} />));
    await act(async () => {
      directory.request('computer');
      void directory.refresh.refresh();
      void directory.refresh.refresh();
    });
    expect(directory.refresh.loading).toBe(true);
    expect(fetchRemoteDevices).toHaveBeenCalledOnce();
    expect(fetchRemoteDevices).toHaveBeenCalledWith(first, true);
    await act(async () => root.render(<Page session={second} />));
    expect(directory.requestedId).toBeUndefined();
    expect(directory.visited('computer')).toBe(false);
    expect(directory.refresh.loading).toBe(false);
    await act(async () => directory.refresh.refresh());
    expect(directory.refresh.error).toBeTruthy();
    await act(async () => complete([]));
    expect(receive).not.toHaveBeenCalled();
    expect(directory.refresh.error).toBeTruthy();
    await act(async () => directory.refresh.refresh());
    expect(directory.refresh.error).toBe('');
    expect(fetchRemoteDevices).toHaveBeenLastCalledWith(second, true);
    expect(receive).toHaveBeenCalledOnce();
    await act(async () => root.render(<Page session={first} />));
    expect(directory.requestedId).toBeUndefined();
    expect(directory.visited('computer')).toBe(false);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
