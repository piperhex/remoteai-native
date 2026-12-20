import type { AttachmentReference } from './attachmentTypes';
import { computerDetails, isAndroidDevice } from '../remote-chat/devices';

export const COMPUTER_REFERENCE_PREFIX = 'remote-computer://';
export const COMPUTER_REFERENCE_PATTERN = /^remote-computer:\/\/[A-Za-z0-9_-]{1,128}$/u;
export type AndroidAccess = 'basic' | 'adb' | 'root';
export interface RemoteComputer {
  deviceId: string; name: string; platform: string; online: boolean; available: boolean;
  androidAccess?: AndroidAccess;
}
export type LoadRemoteComputers = () => Promise<RemoteComputer[]>;

export function computerReference(computer: RemoteComputer): AttachmentReference {
  const name = (computer.name.trim() || computer.deviceId).replace(/[\x00-\x1f\x7f]/gu, ' ').slice(0, 160);
  return { kind: 'computer', name, path: `${COMPUTER_REFERENCE_PREFIX}${computer.deviceId}`,
    ...(isAndroidDevice(computer) && { devicePlatform: 'android' as const }) };
}

export function computerCandidates(computers: RemoteComputer[], query: string) {
  const search = query.trim().toLocaleLowerCase();
  return computers.filter(computer => COMPUTER_REFERENCE_PATTERN.test(`${COMPUTER_REFERENCE_PREFIX}${computer.deviceId}`)
    && matchesDevice(computer, search))
    .sort((left, right) => Number(right.available) - Number(left.available)
      || Number(right.online) - Number(left.online) || left.name.localeCompare(right.name));
}

function matchesDevice(computer: RemoteComputer, search: string) {
  const terms = [computer.name, computer.deviceId, computerDetails(computer)];
  if (isAndroidDevice(computer)) terms.push(computer.androidAccess ?? '', '安卓', '手机');
  return terms.join(' ').toLocaleLowerCase().includes(search);
}

export function canReferenceDevice(computer: RemoteComputer) {
  return computer.online && computer.available;
}

export function computerStatus(computer: RemoteComputer) {
  if (!computer.online) return 'client.chat.offline';
  if (isAndroidDevice(computer)) {
    if (!computer.available) return 'client.wifiDebug.statusUnknown';
    if (computer.androidAccess === 'root') return 'client.wifiDebug.root';
    if (computer.androidAccess === 'adb') return 'client.wifiDebug.adb';
    return 'client.wifiDebug.basicHint';
  }
  return computer.available ? 'client.chat.online' : 'client.desktopRemoteSettings.notEnabled';
}
