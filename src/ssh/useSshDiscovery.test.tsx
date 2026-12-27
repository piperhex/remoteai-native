// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SshProfile } from '../../vendor/shared/terminal/sshProfiles';
import type { TerminalInfo } from '../../vendor/shared/terminal/types';
import { useSavedSshConnection } from '../../vendor/shared/terminal/useSavedSshConnection';
import { useSshHostRegistry } from '../../vendor/shared/terminal/useSshHostRegistry';
import { useSshDiscovery, useSshDiscoveryTerminal, type MobileSshHost, type SshTerminalHost }
  from '../../vendor/shared/terminal/useSshDiscovery';
import { createDirectSshClient } from './directClient';

const profile: SshProfile = { id: 'dev', name: 'Dev', username: 'dev', host: 'dev.test', port: 22,
  auth: 'password', fingerprint: 'SHA256:fixture', revision: 1 };
const laptop = { deviceId: 'pc', online: true, name: 'Laptop', platform: 'darwin', ipAddress: '192.0.2.24' };
const offline = { deviceId: 'offline', name: 'Offline', platform: 'linux', online: false };
const phone = { name: 'Phone', platform: 'Android' };
const credentials = vi.fn(async () => ({ password: 'fixture-password' }));
function transport(scope: string) {
  const { client } = createDirectSshClient({ scope, profiles: { credentials, list: async () => [profile],
    save: vi.fn(), remove: vi.fn() } });
  const sessions = new Map<string, TerminalInfo>();
  // Hosts can legitimately assign the same terminal ID.
  client.list = vi.fn(async () => [...sessions.values()]);
  client.open = vi.fn();
  client.close = vi.fn(async id => { sessions.delete(id); });
  client.ssh.probe = vi.fn(async () => 'SHA256:fixture');
  client.ssh.open = vi.fn(async (_request, projectCwd) => {
    const info = { id: '1', cwd: '', projectCwd, shell: 'SSH', ssh: profile };
    sessions.set(info.id, info);
    return info;
  });
  return client;
}

type Panel = ReturnType<typeof useSshDiscoveryTerminal>;
const panels = new Map<string, Panel>();
let local: ReturnType<typeof transport>;
let root: Root;
let directory: ReturnType<typeof useSshHostRegistry<MobileSshHost>>;
let page: ReturnType<typeof useSshDiscovery>;
function Login(props: Parameters<typeof useSavedSshConnection>[0]) {
  useSavedSshConnection(props);
  return null;
}
function Terminal({ host }: { host: SshTerminalHost }) {
  const panel = useSshDiscoveryTerminal(host);
  panels.set(host.device.name, panel);
  return panel.profile ? <Login profile={panel.profile} api={host.client.ssh} projectCwd={host.cwd}
    connected={panel.adopt} dispose={host.client.close} close={page.close} /> : null;
}
function Harness({ online = true, web = false }) {
  directory = useSshHostRegistry<MobileSshHost>('account');
  page = useSshDiscovery(local, { ...directory, devices: [offline, { ...laptop, online }],
    refresh: { loading: false, refresh: vi.fn() } }, web ? undefined : phone);
  return <>{page.terminals.map(host => <Terminal key={host.device.deviceId} host={host} />)}</>;
}
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  credentials.mockClear();
  panels.clear();
  local = transport('phone');
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Harness />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it('waits for an explicit selection, ignores offline devices and cancels late replies', async () => {
  const client = transport('pc');
  await act(async () => page.choose(profile));
  expect(page.picker?.matches.map(item => item.name)).toEqual(['Phone', 'Laptop', 'Offline']);
  await act(async () => page.picker!.select(offline));
  expect(directory.requestedId).toBeUndefined();
  await act(async () => page.picker!.search('MACOS'));
  expect(page.picker?.matches).toEqual([laptop]);
  await act(async () => page.picker!.select(laptop));
  expect(directory.requestedId).toBe('pc');
  await act(async () => page.close());
  await act(async () => directory.report('pc', { client, ready: true }));
  expect(page.picker).toBeUndefined();
  expect(client.ssh.probe).not.toHaveBeenCalled();
  expect(local.ssh.probe).not.toHaveBeenCalled();
  expect(credentials).not.toHaveBeenCalled();
});

it('keeps the chosen host for login and closes only its own shell, even with identical tab IDs', async () => {
  const client = transport('pc');
  await act(async () => directory.report('pc', { client, ready: true }));
  expect(client.list).not.toHaveBeenCalled();
  await act(async () => page.choose(profile));
  await act(async () => page.picker!.select(laptop));
  expect(client.ssh.open).toHaveBeenCalledWith(expect.objectContaining({ password: 'fixture-password' }),
    'remoteai:mobile-ssh');
  expect(local.ssh.open).not.toHaveBeenCalled();
  await act(async () => page.menuAction(profile));
  await act(async () => page.picker!.select(page.picker!.matches[0]));
  expect(local.ssh.open).toHaveBeenCalledOnce();
  expect(credentials).toHaveBeenCalledTimes(2);
  await act(async () => panels.get('Laptop')!.remove('1'));
  expect(client.close).toHaveBeenCalledWith('1');
  expect(local.close).not.toHaveBeenCalled();
  expect(panels.get('Phone')!.tabs).toHaveLength(1);
  await act(async () => panels.get('Laptop')!.toggle());
  await act(async () => panels.get('Laptop')!.add());
  expect(client.open).not.toHaveBeenCalled();
});

it('only opens the last selected device if an earlier connection arrives late', async () => {
  const delayed = transport('pc');
  await act(async () => page.choose(profile));
  await act(async () => page.picker!.select(laptop));
  expect(page.picker?.pending).toEqual(laptop);
  await act(async () => page.picker!.select(page.picker!.matches[0]));
  await act(async () => directory.report('pc', { client: delayed, ready: true }));
  expect(local.ssh.open).toHaveBeenCalledOnce();
  expect(delayed.ssh.probe).not.toHaveBeenCalled();
  expect(delayed.ssh.open).not.toHaveBeenCalled();
  expect(credentials).toHaveBeenCalledOnce();
});

it('offers another device after an unavailable transport without retrying on reconnect', async () => {
  const client = transport('pc');
  await act(async () => page.choose(profile));
  await act(async () => page.picker!.select(laptop));
  await act(async () => directory.report('pc', { client, ready: false, error: 'client.chat.offline' }));
  expect(page.picker?.error).toBe('client.chat.offline');
  expect(page.picker?.pending).toBeUndefined();
  await act(async () => directory.report('pc', { client, ready: true }));
  expect(client.ssh.probe).not.toHaveBeenCalled();
  expect(credentials).not.toHaveBeenCalled();
  await act(async () => page.picker!.select(laptop));
  expect(client.ssh.open).toHaveBeenCalledOnce();
});

it('never retries or falls back to the phone when the chosen computer goes offline', async () => {
  const client = transport('pc');
  await act(async () => page.choose(profile));
  await act(async () => page.picker!.select(laptop));
  await act(async () => root.render(<Harness online={false} />));
  expect(page.picker?.error).toBe('client.chat.offline');
  await act(async () => directory.report('pc', { client, ready: true }));
  await act(async () => root.render(<Harness />));
  expect(client.ssh.open).not.toHaveBeenCalled();
  expect(local.ssh.open).not.toHaveBeenCalled();
  expect(credentials).not.toHaveBeenCalled();
});

it('does not present the account profile client as a browser SSH transport', async () => {
  await act(async () => root.render(<Harness web />));
  await act(async () => page.choose(profile));
  expect(page.picker?.matches.map(item => item.name)).toEqual(['Laptop', 'Offline']);
  expect(page.terminals).toHaveLength(0);
});

it('discards an interrupted login instead of sending credentials to a replacement client', async () => {
  const original = transport('first');
  const replacement = transport('second');
  let resolveProbe!: (fingerprint: string) => void;
  original.ssh.probe = vi.fn(() => new Promise<string>(resolve => { resolveProbe = resolve; }));
  await act(async () => directory.report('pc', { client: original, ready: true }));
  await act(async () => page.choose(profile));
  await act(async () => page.picker!.select(laptop));
  expect(original.ssh.probe).toHaveBeenCalledOnce();
  await act(async () => directory.report('pc', { client: replacement, ready: true }));
  await act(async () => resolveProbe('SHA256:fixture'));
  expect(page.picker?.error).toBeTruthy();
  expect(credentials).not.toHaveBeenCalled();
  expect(original.ssh.open).not.toHaveBeenCalled();
  expect(replacement.ssh.probe).not.toHaveBeenCalled();
});
