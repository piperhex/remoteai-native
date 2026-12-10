import { beforeEach, expect, it, vi } from 'vitest';
import { androidMailPoller } from './androidMailAlerts';

const state = vi.hoisted(() => ({ stored: '', request: vi.fn(), schedule: vi.fn(), granted: true, current: true }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: () => Promise.resolve(state.stored),
  setItemAsync: (_key: string, value: string) => { state.stored = value; },
}));
vi.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4 }, AndroidNotificationVisibility: { PRIVATE: 0 },
  setNotificationChannelAsync: vi.fn(), scheduleNotificationAsync: state.schedule,
  getPermissionsAsync: () => Promise.resolve({ granted: state.granted }),
}));
vi.mock('./transport', () => ({ fetchMailResponse: vi.fn() }));
vi.mock('../api/client', () => ({ adminRequest: state.request }));
vi.mock('../api/sessionStore', () => ({ isCurrentSession: () => state.current }));
const session = { baseUrl: 'https://local.test', email: 'user@test.test', accessToken: 'fixture', refreshToken: 'fixture' };
const arrival = { id: '2.3', from: 'Sender', subject: 'Meeting', preview: 'Friday' };
const reply = { counts: { team: 1 }, updates: { team: { cursor: '2.4', messages: [arrival] } } };
beforeEach(() => { vi.resetAllMocks(); Object.assign(state, { stored: '', current: true, granted: true }); });

it('posts the preview even at an unchanged total and resumes after the delivered UID', async () => {
  const poll = androidMailPoller(session, vi.fn());
  state.request.mockResolvedValueOnce({ counts: { team: 1 }, updates: { team: { cursor: '2.3' } } })
    .mockResolvedValueOnce(reply);
  await poll();
  await poll();
  expect(state.schedule).toHaveBeenCalledTimes(1);
  expect(state.schedule.mock.calls[0][0].content).toMatchObject({ title: 'Sender', body: 'Meeting\nFriday' });
  expect(state.stored).toBe('{"team":"2.4"}');
  expect(state.request.mock.calls[1][2]).toMatchObject({ method: 'GET' });
  expect(decodeURIComponent(state.request.mock.calls[1][1])).toContain('after={"team":"2.3"}');
});

it('keeps badges usable when posting fails, retries and respects revoked permission', async () => {
  state.stored = '{"team":"2.3"}';
  const poll = androidMailPoller(session, vi.fn());
  state.request.mockResolvedValue(reply);
  state.schedule.mockRejectedValueOnce(new Error('temporarily unavailable'));
  expect((await poll()).counts.team).toBe(1);
  expect(state.stored).toBe('{"team":"2.3"}');
  state.granted = false;
  await poll();
  expect(state.schedule).toHaveBeenCalledTimes(1);
  expect(state.stored).toBe('{"team":"2.4"}');
  state.current = false; state.granted = true;
  await poll();
  expect(state.schedule).toHaveBeenCalledTimes(1);
});
