// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { recoverSubscription, useClientUpdates } from './useClientUpdates';
import { clientUpdateSnapshot, subscribeClientUpdate } from '../../vendor/shared/realtime/topicStore';
import type { AccountSummary, AuthSession, UserProfile } from '../types';

const runtime = vi.hoisted(() => ({
  current: undefined as AuthSession | undefined,
  foreground: undefined as ((value: string) => void) | undefined,
  accounts: vi.fn(), devices: vi.fn(), providers: vi.fn(), profile: vi.fn(),
  refresh: vi.fn(), clear: vi.fn(), error: vi.fn(),
}));
vi.mock('react-native', () => ({
  AppState: { currentState: 'active', addEventListener: (_: string, handler: (value: string) => void) => {
    runtime.foreground = handler;
    return { remove: () => { runtime.foreground = undefined; } };
  } },
}));
vi.mock('../components/AppToast', () => ({ Toast: { fail: runtime.error } }));
vi.mock('../i18n', () => ({ t: (key: string) => key }));
vi.mock('../api/sessionStore', () => ({ isCurrentSession: (session: AuthSession) => session === runtime.current }));
vi.mock('../api/client', () => ({
  fetchAccountSummary: runtime.accounts, fetchRemoteDevices: runtime.devices, fetchRemoteProviders: runtime.providers,
  fetchUserProfile: runtime.profile, refreshSession: runtime.refresh, clearSession: runtime.clear,
  isSessionExpiredError: (error: unknown) => error === 'expired',
  parseAccountSummary: (data: { accounts: AccountSummary[] }) => data.accounts,
  parseRemoteProviders: (data: { providers: unknown[] }) => data.providers,
  saveUserProfile: async (session: AuthSession, profile: UserProfile) => { session.profile = profile; return profile; },
}));

class Socket {
  static all: Socket[] = [];
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onclose?: (event: { code: number }) => void;
  close = vi.fn();
  frames: Record<string, unknown>[] = [];
  send = (raw: string) => { this.frames.push(JSON.parse(raw)); };
  constructor(readonly url: string) { Socket.all.push(this); }
  ready() {
    this.onopen?.();
    this.receive({ type: 'ready', topics: this.frames[0].topics });
    return this.frames[0];
  }
  receive(data: unknown) { this.onmessage?.({ data: JSON.stringify(data) }); }
  push(topic: string, data: unknown) { this.receive({ type: 'snapshot', topic, data }); }
}

const setters = { setDevices: vi.fn(), setDevicesLoaded: vi.fn(), setProviders: vi.fn(), setLoading: vi.fn() };
function Client({ session, minutes = 1 }: { session: AuthSession | null; minutes?: number }) {
  const [accounts, setAccounts] = useState<AccountSummary[]>([]);
  const [profile, setProfile] = useState<UserProfile>();
  useClientUpdates({ session, minutes, linked: false, ...setters, setAccounts, setProfile });
  return <output>{accounts[0]?.usage.primary?.remainingPercent}-{profile?.email}</output>;
}

let root: Root, container: HTMLDivElement;
const profile = { id: 'u', email: 'a@example.test', role: 'user' };
const account = (value: number) => ({ id: 'a', plan: 'plus', usage: {
  primary: { remainingPercent: value }, fetchedAt: new Date(value * 1000).toISOString(),
} });
beforeEach(async () => {
  vi.useFakeTimers(); vi.resetAllMocks(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('WebSocket', Socket);
  runtime.current = { baseUrl: 'https://example.test', email: profile.email, accessToken: 'token', refreshToken: 'refresh' };
  runtime.accounts.mockResolvedValue([]); runtime.devices.mockResolvedValue([]);
  runtime.providers.mockResolvedValue([]); runtime.profile.mockResolvedValue(profile);
  container = document.createElement('div'); root = createRoot(container);
  await act(() => root.render(<Client session={runtime.current!} />));
});
afterEach(async () => {
  await act(() => root.unmount());
  Socket.all = []; runtime.current = undefined; vi.unstubAllGlobals(); vi.useRealTimers();
});

it('accepts out-of-order usage and account pushes and resumes from foreground without periodic GETs', async () => {
  const first = Socket.all[0];
  expect(first.url).toBe('wss://example.test/api/v1/client-updates');
  expect(first.ready()).toMatchObject({ accessToken: 'token', usageRefreshSeconds: 60 });
  await act(async () => {
    first.push('account-usage', { accounts: [account(64)] });
    first.push('native-accounts', { accounts: [account(57)] });
    first.push('profile', profile);
    for (let i = 0; i < 12; i++) {
      await vi.advanceTimersByTimeAsync(25_000);
      first.receive({ type: 'pong' });
    }
  });
  expect(container.textContent).toBe('64-a@example.test');
  expect(first.frames.slice(1).every(frame => frame.type === 'ping')).toBe(true);
  const late = first.onmessage!;
  runtime.foreground!('background');
  expect(first.close).toHaveBeenCalledOnce();
  runtime.foreground!('active');
  expect(Socket.all).toHaveLength(2);
  Socket.all[1].ready();
  await act(async () => {
    late({ data: JSON.stringify({ type: 'snapshot', topic: 'profile', data: { ...profile, email: 'old@example.test' } }) });
    Socket.all[1].push('native-accounts', { accounts: [account(58)] });
  });
  expect(container.textContent).toBe('64-a@example.test');
  for (const fn of [runtime.accounts, runtime.devices, runtime.providers, runtime.profile]) expect(fn).not.toHaveBeenCalled();
});

it('uses at most one compatibility bootstrap per session across transport failures and interval changes', async () => {
  await act(async () => {
    Socket.all[0].onclose?.({ code: 1006 });
    await vi.advanceTimersByTimeAsync(180_000);
  });
  await act(() => root.render(<Client session={runtime.current!} minutes={2} />));
  await act(async () => { Socket.all.at(-1)!.onclose?.({ code: 1006 }); });
  for (const fn of [runtime.accounts, runtime.devices, runtime.providers, runtime.profile]) expect(fn).toHaveBeenCalledOnce();
});

it('enables just the missing port mapping topic once and keeps later pushes authoritative', () => {
  const socket = Socket.all[0];
  socket.onopen?.();
  socket.receive({ type: 'ready', topics: ['native-accounts'] });
  const topic = 'port-mappings';
  const received = vi.fn();
  const stop = subscribeClientUpdate(topic, received);
  try {
    for (const code of ['forbidden', 'unauthorized', 'unavailable']) socket.receive({ type: 'error', topic, code });
    expect(received).not.toHaveBeenCalled();
    const missing = { type: 'error', topic, code: 'unknown_topic' };
    socket.receive(missing);
    socket.receive(missing);
    expect(received).toHaveBeenCalledExactlyOnceWith(null);
    expect(clientUpdateSnapshot('unavailable')).toBeUndefined();
    runtime.foreground!('background');
    runtime.foreground!('active');
    const current = Socket.all.at(-1)!;
    current.ready();
    current.push(topic, { devices: {} });
    current.receive(missing);
    expect(clientUpdateSnapshot(topic)).toEqual({ devices: {} });
    expect(runtime.accounts).not.toHaveBeenCalled();
    expect(runtime.devices).not.toHaveBeenCalled();
  } finally { stop(); }
});

it('refreshes a rejected credential only while it belongs to the current identity', async () => {
  const session = runtime.current!;
  await recoverSubscription(session, 'older-token');
  await recoverSubscription({ ...session }, session.accessToken);
  expect(runtime.refresh).not.toHaveBeenCalled();
  runtime.refresh.mockRejectedValue('expired');
  await recoverSubscription(session, session.accessToken);
  expect(runtime.refresh).toHaveBeenCalledExactlyOnceWith(session);
  expect(runtime.clear).toHaveBeenCalledOnce();
});
