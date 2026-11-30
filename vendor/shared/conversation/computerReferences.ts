import type { AttachmentReference } from './attachmentTypes';
import { computerDetails } from '../remote-chat/devices';

export const COMPUTER_REFERENCE_PREFIX = 'remote-computer://';
export const COMPUTER_REFERENCE_PATTERN = /^remote-computer:\/\/[A-Za-z0-9_-]{1,128}$/u;
export interface RemoteComputer {
  deviceId: string; name: string; platform: string; online: boolean; available: boolean;
}
export type LoadRemoteComputers = () => Promise<RemoteComputer[]>;

export function computerReference(computer: RemoteComputer): AttachmentReference {
  const name = (computer.name.trim() || computer.deviceId).replace(/[\x00-\x1f\x7f]/gu, ' ').slice(0, 160);
  return { kind: 'computer', name, path: `${COMPUTER_REFERENCE_PREFIX}${computer.deviceId}` };
}

export function computerCandidates(computers: RemoteComputer[], query: string) {
  const search = query.trim().toLocaleLowerCase();
  return computers.filter(computer => COMPUTER_REFERENCE_PATTERN.test(`${COMPUTER_REFERENCE_PREFIX}${computer.deviceId}`)
    && `${computer.name} ${computer.deviceId} ${computerDetails(computer)}`.toLocaleLowerCase().includes(search))
    .sort((left, right) => Number(right.available) - Number(left.available)
      || Number(right.online) - Number(left.online) || left.name.localeCompare(right.name));
}

export function computerStatus(computer: RemoteComputer) {
  if (!computer.online) return 'client.chat.offline';
  return computer.available ? 'client.chat.online' : 'client.desktopRemoteSettings.notEnabled';
}
