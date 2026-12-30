import { expect, it, vi } from 'vitest';
import { TABLET_RECEIVER } from '../../../vendor/shared/remote-desktop/tablet';
import { TabletInvitations } from './tabletInvitations';

const mode = { width: 3200, height: 2136, fps: 144 };
const deviceId = 'tablet';
const deadline = Date.now() + 120_000;
const offer = {
  version: 1, expiresAt: deadline - 60_000, policy: 'usb', token: 'a'.repeat(43),
  certSha256: 'b'.repeat(43), usbPort: 41030, lan: [],
};
const stream = { id: 'session', offer };
const info = { model: 'Android', modes: [mode] };
const inspect = { action: 'inspect' };
const display = { action: 'display', mode, stream };
const end = { action: 'end', id: stream.id };

function setup() {
  const view = vi.fn();
  const available = vi.fn(() => true);
  const capabilities = vi.fn(async () => info);
  const host = new TabletInvitations({ deviceId, available, capabilities, display: view });
  const request = (body: object, peer = 'pc', until = () => deadline) => host.request(peer, {
    kind: 'request', id: 'rpc', method: 'request', body: { operation: TABLET_RECEIVER, deviceId, ...body },
  }, until);
  return { host, view, available, capabilities, request };
}

it('does not expose commands, another installation, background probes or expired sessions', async () => {
  const { view, request, available, capabilities } = setup();
  for (const extra of [{ operation: 'remoteDesktop' }, { operation: 'guiAndroidDisplayV1' }, { deviceId: 'other' }]) {
    await expect(request({ ...inspect, ...extra })).rejects.toThrow('denied');
  }
  await expect(request(inspect, 'pc', () => Date.now() - 1)).rejects.toThrow('denied');
  await expect(request({ action: 'connect' })).rejects.toThrow('invalid');
  available.mockReturnValue(false);
  await expect(request(inspect)).rejects.toThrow('notReady');
  expect(capabilities).not.toHaveBeenCalled();
  expect(view).not.toHaveBeenCalled();
});

it('only lets the probing PC open a supported mode with a short-lived private offer', async () => {
  const { view, request } = setup();
  await expect(request(display)).rejects.toThrow('invalid');
  await expect(request(inspect)).resolves.toEqual(info);
  await expect(request(display, 'other')).rejects.toThrow('invalid');
  await expect(request({ ...display, mode: { ...mode, fps: 120 } })).rejects.toThrow('modeError');
  for (const invalid of [{ version: 2 }, { policy: 'relay' }, { expiresAt: deadline + 1 }, { expiresAt: 0 },
    { certSha256: 'invalid' }, { token: '' }, { cursorShape: 'true' }]) {
    await expect(request({ ...display, stream: { ...stream, offer: { ...offer, ...invalid } } }))
      .rejects.toThrow('invalid');
  }
  expect(view).not.toHaveBeenCalled();
  await expect(request(display)).resolves.toEqual({ id: 'session', toolsVisible: true });
  expect(view).toHaveBeenCalledWith({ mode, stream });
});

it('accepts a Mac keyboard layout and rejects unrecognized platform identifiers', async () => {
  const { request, view } = setup();
  const withPlatform = (platform: unknown) => ({ ...stream, offer: { ...offer, platform } });
  await request(inspect);
  await expect(request({ ...display, stream: withPlatform('other') })).rejects.toThrow('invalid');
  const mac = withPlatform('macos');
  await expect(request({ ...display, stream: mac })).resolves.toEqual({ id: stream.id, toolsVisible: true });
  expect(view).toHaveBeenCalledWith({ mode, stream: mac });
});

it('passes the optional Windows cursor capability through to the native receiver', async () => {
  const { request, view } = setup();
  const current = { ...stream, offer: { ...offer, cursorShape: true } };
  await request(inspect);
  await expect(request({ ...display, stream: current })).resolves.toEqual({ id: stream.id, toolsVisible: true });
  expect(view).toHaveBeenCalledWith({ mode, stream: current });
});

it('only lets the current owner change its floating controls without replacing the stream', async () => {
  const { host, request, view } = setup();
  const hide = { action: 'tools', id: stream.id, visible: false };
  await expect(request(hide)).rejects.toThrow('ended');
  await request(inspect);
  await request(display);
  await expect(request(hide, 'other')).rejects.toThrow('ended');
  await expect(request({ ...hide, id: 'previous' })).rejects.toThrow('ended');
  await expect(request({ ...hide, visible: 'false' })).rejects.toThrow('invalid');
  await expect(request(hide, 'pc', Date.now)).rejects.toThrow('denied');
  expect(view).toHaveBeenCalledOnce();
  for (const visible of [false, true]) {
    await expect(request({ ...hide, visible })).resolves.toEqual({ id: stream.id, toolsVisible: visible });
    expect(view).toHaveBeenLastCalledWith({ mode, stream, toolsVisible: visible });
    expect(view.mock.calls.at(-1)?.[0].stream).toBe(stream);
    expect(host.occupied).toBe(true);
  }
  await request(end);
  await expect(request(hide)).rejects.toThrow('ended');
});

it('keeps a single owner through backgrounding, shutdown and stale peer callbacks', async () => {
  const { host, request, available, view } = setup();
  await request(inspect);
  await request(display);
  await expect(request(inspect, 'second')).rejects.toThrow('busy');
  await expect(request(end, 'second')).rejects.toThrow('ended');
  await expect(request({ ...end, id: 'other' })).rejects.toThrow('ended');
  host.release('second');
  expect(host.occupied).toBe(true);
  available.mockReturnValue(false);
  await request(end);
  expect(host.occupied).toBe(false);
  expect(view).toHaveBeenLastCalledWith();
  available.mockReturnValue(true);
  await expect(request(display)).rejects.toThrow('invalid');
  await request(inspect);
  await request(display);
  expect(host.close()).toEqual({ peer: 'pc', mode, stream });
  expect(host.close()).toBeUndefined();
});

it('invalidates pending work when the app leaves the foreground or loses its grant', async () => {
  const { request, available, view } = setup();
  const pending = request(inspect);
  available.mockReturnValue(false);
  await expect(pending).rejects.toThrow('ended');
  available.mockReturnValue(true);
  let expiry = deadline;
  const next = request(inspect, 'pc', () => expiry);
  expiry = 0;
  await expect(next).rejects.toThrow('ended');
  await expect(request(display)).rejects.toThrow('invalid');
  expect(view).not.toHaveBeenCalled();
});
