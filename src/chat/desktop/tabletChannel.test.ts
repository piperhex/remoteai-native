import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TABLET_RECEIVER } from '../../../vendor/shared/remote-desktop/tablet';
import type { RpcMessage } from '../../../vendor/shared/remote-chat/protocol';
import { TabletChannel } from './tabletChannel';

const links = vi.hoisted(() => new Map<string, {
  message: (frame: RpcMessage) => void; send: ReturnType<typeof vi.fn>;
  available: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn>;
}>());
vi.mock('../../../vendor/shared/remote-chat/link', () => ({
  ChatLink: class {
    send = vi.fn(async () => {});
    close = vi.fn();
    setRelayAvailable = vi.fn();
    renew = vi.fn();
    enableRelay = vi.fn();
    constructor({ sessionId, message }: { sessionId: string; message: (frame: RpcMessage) => void }) {
      links.set(sessionId, { message, send: this.send, close: this.close, available: this.setRelayAvailable });
    }
  },
}));

const sockets: Socket[] = [];
class Socket {
  send = vi.fn<(frame: string) => void>();
  close = vi.fn();
  onopen?: () => void;
  onclose?: (event: { code: number }) => void;
  onmessage?: (event: { data: string }) => void;
  constructor() { sockets.push(this); }
  message(value: object) { this.onmessage?.({ data: JSON.stringify(value) }); }
  frames() { return this.send.mock.calls.map(([value]) => JSON.parse(value)); }
  authenticate() {
    this.onopen?.();
    this.message({ type: 'registered' });
    return this.frames()[0];
  }
  offer(sessionId = 'pc', extra = {}) {
    this.message({ type: 'peer-open', sessionId, publicKey: '2'.repeat(64),
      transportVersion: 2, resumeToken: 'resume', expiresAt: Date.now() + 120_000, ...extra });
  }
}

const deviceId = 'tablet';
const mode = { width: 3200, height: 2136, fps: 144 };
const info = { model: 'Pad', modes: [mode] };
function setup(foreground = true) {
  const display = vi.fn();
  const refresh = vi.fn(async () => {});
  const identity = new Uint8Array(32).fill(5);
  const channel = new TabletChannel({ url: 'wss://example.test/device-chat', deviceId,
    token: () => 'token', refresh, identity, random: n => new Uint8Array(n).fill(3),
    createPeer: vi.fn(), display, capabilities: async () => info });
  channel.start(foreground);
  return { channel, refresh, display, identity };
}

async function accept(socket: Socket) {
  socket.offer();
  const link = links.get('pc')!;
  const request = async (action: string, extra = {}) => {
    link.message({ kind: 'request', method: 'request', id: action,
      body: { operation: TABLET_RECEIVER, action, deviceId, ...extra } });
    await vi.advanceTimersByTimeAsync(0);
  };
  await request('inspect');
  expect(link.send).toHaveBeenCalledWith({ kind: 'response', id: 'inspect', data: info });
  const stream = { id: 'stream', offer: { version: 1, policy: 'usb', usbPort: 41031, lan: [],
    certSha256: 'a'.repeat(43), token: 'b'.repeat(43), expiresAt: Date.now() + 30_000 } };
  await request('display', { mode, stream });
  return link;
}

beforeEach(() => {
  vi.useFakeTimers();
  sockets.length = 0;
  links.clear();
  vi.stubGlobal('WebSocket', Socket);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('registers only in the foreground and refuses assistance, legacy and expired callers', () => {
  const { channel, display, identity } = setup(false);
  expect(sockets).toHaveLength(0);
  channel.setForeground(true);
  const [socket] = sockets;
  socket.offer('unregistered');
  socket.authenticate();
  expect(socket.frames()).toContainEqual({ type: 'authenticate', role: 'desktop',
    transportVersion: 2, deviceId, accessToken: 'token', sessions: [] });
  socket.offer('guest', { assistanceId: 'visitor' });
  socket.offer('v1', { transportVersion: 1 });
  socket.offer('expired', { expiresAt: Date.now() - 1 });
  expect(socket.frames().filter(frame => frame.type === 'peer-close').map(frame => frame.sessionId))
    .toEqual(['unregistered', 'guest', 'v1', 'expired']);
  expect(links.size).toBe(0);
  expect(display).not.toHaveBeenCalled();
  channel.setForeground(false);
  expect(socket.close).toHaveBeenCalledOnce();
  channel.stop();
  expect(identity.every(byte => !byte)).toBe(true);
});

it('preserves a paused display across a transient disconnect, then closes it on authorization failure', async () => {
  const { channel, display, refresh } = setup();
  const [socket] = sockets;
  socket.authenticate();
  const link = await accept(socket);
  expect(display).toHaveBeenCalledOnce();
  channel.setForeground(false);
  expect(socket.close).not.toHaveBeenCalled();
  socket.onclose?.({ code: 1006 });
  expect(link.available).toHaveBeenCalledWith(false);
  await vi.advanceTimersToNextTimerAsync();
  const second = sockets[1];
  expect(second.authenticate().sessions).toEqual([{ sessionId: 'pc', resumeToken: 'resume' }]);
  second.message({ type: 'resumed', sessionId: 'pc', expiresAt: Date.now() + 90_000 });
  expect(link.available).toHaveBeenLastCalledWith(true);
  expect(link.close).not.toHaveBeenCalled();
  second.onclose?.({ code: 4001 });
  expect(display).toHaveBeenLastCalledWith(undefined);
  expect(link.close).toHaveBeenCalledOnce();
  expect(refresh).toHaveBeenCalledOnce();
  channel.stop();
});

it('does not extend an invitation just because token renewal was attempted', async () => {
  const { channel, display, refresh } = setup();
  const [socket] = sockets;
  socket.authenticate();
  socket.message({ type: 'chat-policy', authRenewal: true });
  const link = await accept(socket);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(refresh).toHaveBeenCalledOnce();
  expect(socket.frames()).toContainEqual({ type: 'renew-auth', accessToken: 'token' });
  expect(link.close).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(link.close).toHaveBeenCalledOnce();
  expect(display).toHaveBeenLastCalledWith(undefined);
  channel.stop();
});
