import { useEffect, useState } from 'react';
import { computerDetails, onlineComputersFirst, type ChatComputer } from '../remote-chat/devices';
import type { GuiToolsClient } from '../remote-chat/guiTools';
import { MAX_REMOTE_TERMINALS, useRemoteTerminalPanel } from '../remote-chat/useRemoteTerminalPanel';
import { useSshProfiles } from './useSshProfiles';
import type { SshProfile } from './sshProfiles';
import type { useSshHostRegistry } from './useSshHostRegistry';

type Client = GuiToolsClient['terminal'];
export interface MobileSshHost { client: Client; ready: boolean; error?: string }
export type MobileSshHosts = ReturnType<typeof useSshHostRegistry<MobileSshHost>>;
export interface MobileSshDirectory extends Pick<MobileSshHosts, 'get' | 'request' | 'visited'> {
  devices: ChatComputer[];
  refresh: { loading: boolean; error?: string; refresh: () => void };
}

// Keep these shells out of chat projects (including the empty project) and desktop SSH tabs.
const MOBILE_SSH_PROJECT = 'remoteai:mobile-ssh';
const PHONE = 'local:phone';
interface Launch { profile: SshProfile; device?: ChatComputer; client?: Client; error?: string }
export interface SshTerminalHost extends MobileSshHost {
  device: ChatComputer; cwd: string; profile?: SshProfile; reject: (error: string) => void;
}
export type SshMenuAction = SshProfile | 'new' | 'settings';

function useSshLaunch(devices: ChatComputer[], directory: MobileSshDirectory, client: Client) {
  const [launch, setLaunch] = useState<Launch>();
  const [query, search] = useState('');
  const pending = launch?.device;
  const selected = devices.find(device => device.deviceId === pending?.deviceId);
  const getHost = (id: string) => id === PHONE ? { client, ready: true } : directory.get(id);
  const host = selected && getHost(selected.deviceId);
  const reject = (error: string) => setLaunch(previous => previous && { profile: previous.profile, error });
  useEffect(() => {
    if (!launch || !pending) return;
    if (!selected?.online) return reject('client.chat.offline');
    // Never resubmit a saved login after the chosen transport disconnects or is replaced.
    if (launch.client && (!host?.ready || host.client !== launch.client)) {
      return reject('client.errorsCodexGui.theConnectionIsUnavailableChooseTheComputerAgain');
    }
    if (!host?.ready && host?.error) return reject(host.error);
    if (host?.ready && !launch.client) setLaunch({ ...launch, client: host.client });
  }, [launch, pending, selected?.online, host?.client, host?.ready, host?.error]);
  const choose = (profile: SshProfile) => { search(''); setLaunch({ profile }); };
  const close = () => setLaunch(undefined);
  const select = (device: ChatComputer) => {
    if (!launch || !device.online || !devices.some(item => item.deviceId === device.deviceId && item.online)) return;
    if (device.deviceId !== PHONE) directory.request(device.deviceId);
    setLaunch({ profile: launch.profile, device });
  };
  const keyword = query.trim().toLocaleLowerCase();
  const matches = devices.filter(device => [device.name, computerDetails(device)]
    .some(value => value.toLocaleLowerCase().includes(keyword)));
  const picker = launch && !launch.client ? {
    profile: launch.profile, query, search, select, close, matches, pending, error: launch.error,
    localId: PHONE, refresh: directory.refresh,
  } : undefined;
  return { picker, choose, close, launch, reject, getHost };
}

/** A saved profile belongs to the account. Only an explicit choice may start a host's SSH handshake. */
export function useSshDiscovery(client: Client, directory: MobileSshDirectory,
  phone?: { name: string; platform: string }) {
  const saved = useSshProfiles(client.ssh.profiles);
  const [editor, setEditor] = useState<{ profile?: SshProfile }>();
  const local = phone && { ...phone, deviceId: PHONE, online: true };
  const devices = onlineComputersFirst(directory.devices);
  if (local) devices.unshift(local);
  const { picker, choose, close, launch, reject, getHost } = useSshLaunch(devices, directory, client);
  const terminals = devices.flatMap<SshTerminalHost>(device => {
    const direct = device === local;
    if (!direct && !directory.visited(device.deviceId)) return [];
    const target = getHost(device.deviceId);
    if (!target) return [];
    const ready = device.online && target.ready;
    const opening = ready && launch?.client === target.client && launch.device?.deviceId === device.deviceId;
    return [{ device, client: target.client, ready, cwd: direct ? '' : MOBILE_SSH_PROJECT, reject,
      profile: opening ? launch.profile : undefined }];
  });
  const menuAction = (action: SshMenuAction) => {
    if (action === 'new') setEditor({});
    else if (action !== 'settings') choose(action);
  };
  return { saved, choose, menuAction, close, picker, terminals,
    editor, edit: (value?: SshProfile) => setEditor({ profile: value }),
    closeEditor: () => { setEditor(undefined); void saved.refresh(); },
  };
}

export type SshDevicePickerState = NonNullable<ReturnType<typeof useSshDiscovery>['picker']>;

/** Give each device its own panel so tab IDs, file actions and late closes never cross transports. */
export function useSshDiscoveryTerminal({ client, cwd, ready, profile, reject }: SshTerminalHost) {
  const panel = useRemoteTerminalPanel({ client, cwd, connected: ready, sshOnly: true,
    errorKey: 'client.ssh.connectionFailed' });
  const limit = !!profile && panel.tabs.length >= MAX_REMOTE_TERMINALS;
  useEffect(() => {
    if (limit) reject('client.terminal.closeATerminalBeforeOpeningAnotherOne');
  }, [limit, reject]);
  return { ...panel, retry: panel.toggle, profile: limit ? undefined : profile };
}
