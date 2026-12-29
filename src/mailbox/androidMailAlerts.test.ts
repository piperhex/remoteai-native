import { beforeEach, expect, it, vi } from 'vitest';
import { androidMailAlerts } from './androidMailAlerts';

const state = vi.hoisted(() => ({ stored: '', persist: vi.fn(), request: vi.fn(), schedule: vi.fn(), granted: true, current: true }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: () => Promise.resolve(state.stored),
  setItemAsync: async (key: string, value: string) => {
    await state.persist(key, value);
    state.stored = value;
  },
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

it('serializes pushed previews, acknowledges durable cursors, and suppresses duplicate reconnects', async () => {
  const alerts = androidMailAlerts(session, vi.fn());
  await alerts.prepare();
  expect(alerts.after()).toEqual({});
  await alerts.receive({ counts: { team: 1 }, updates: { team: { cursor: '2.3' } } });
  const [first, replay] = await Promise.all([alerts.receive(reply), alerts.receive(reply)]);
  expect(first).toEqual({ team: '2.4' });
  expect(replay).toEqual(first);
  expect(state.schedule).toHaveBeenCalledTimes(1);
  expect(state.schedule.mock.calls[0][0].content).toMatchObject({ title: 'Sender', body: 'Meeting\nFriday' });
  expect(state.stored).toBe('{"team":"2.4"}');
  expect(state.request).not.toHaveBeenCalled();
  const restored = androidMailAlerts(session, vi.fn());
  await restored.prepare();
  expect(restored.after()).toEqual(first);
});

it('acknowledges partial delivery, retries only the missed preview, and never advances on failed persistence', async () => {
  state.stored = '{"team":"2.3"}';
  const alerts = androidMailAlerts(session, vi.fn());
  const result = { counts: { team: 2 }, updates: { team: { cursor: '2.5', messages: [
    arrival, { ...arrival, id: '2.4' },
  ] } } };
  state.schedule.mockResolvedValueOnce('posted').mockRejectedValueOnce(new Error('temporarily unavailable'));
  expect(await alerts.receive(result)).toEqual({ team: '2.4' });
  expect(state.stored).toBe('{"team":"2.4"}');
  expect(await alerts.receive(result)).toEqual({ team: '2.5' });
  expect(state.schedule).toHaveBeenCalledTimes(3);
  expect(state.schedule.mock.calls[2][0].content.data.id).toBe('2.4');
  state.persist.mockRejectedValueOnce(new Error('storage'));
  await expect(alerts.receive({ counts: {} })).rejects.toThrow('storage');
  expect(alerts.after()).toEqual({ team: '2.5' });
  expect(await alerts.receive({ counts: {} })).toEqual({});
});

it('respects revoked permissions, switched accounts and secure-mail transport policy', async () => {
  const alerts = androidMailAlerts(session, vi.fn());
  state.granted = false;
  expect(await alerts.receive(reply)).toEqual({ team: '2.4' });
  state.current = false;
  state.granted = true;
  expect(await alerts.receive(reply)).toBeUndefined();
  expect(state.schedule).not.toHaveBeenCalled();
  const unsafe = androidMailAlerts({ ...session, baseUrl: 'http://remote.test' }, vi.fn());
  await expect(unsafe.prepare()).rejects.toThrow();
  expect(unsafe.after()).toBeUndefined();
});

it('retains a manual or single legacy refresh with the saved cursor', async () => {
  state.stored = '{"team":"2.3"}';
  const alerts = androidMailAlerts(session, vi.fn());
  state.request.mockResolvedValue(reply);
  await alerts.refresh();
  expect(state.request).toHaveBeenCalledOnce();
  expect(decodeURIComponent(state.request.mock.calls[0][1])).toContain('after={"team":"2.3"}');
  expect(alerts.after()).toEqual({ team: '2.4' });
});
