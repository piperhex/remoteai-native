/** Public identity and presence used by computer pickers. */
export interface ComputerSystem { platform: string; ipAddress?: string | null }
export interface ChatComputer extends ComputerSystem {
  deviceId: string;
  name: string;
  online: boolean;
  capabilities?: readonly string[];
}

export function onlineComputersFirst(devices: readonly ChatComputer[]) {
  return [...devices.filter(device => device.online), ...devices.filter(device => !device.online)];
}

const platformNames: ReadonlyMap<string, string> = new Map([
  ['windows', 'Windows'], ['win32', 'Windows'], ['darwin', 'macOS'], ['macos', 'macOS'], ['linux', 'Linux'],
  ['android', 'Android'],
]);

/** Android command targets cannot host a desktop, AgentHub workspace or desktop update. */
export function isAndroidDevice(device: ComputerSystem) {
  return typeof device?.platform === 'string' && device.platform.trim().toLowerCase() === 'android';
}

/** A phone is always a command target. Only a computer can own the chat connection and its history. */
export type PhoneTarget = Pick<ChatComputer, 'deviceId' | 'name'>;

export function isPhoneId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/u.test(value);
}

export function chatPhones(devices: readonly ChatComputer[]) {
  return onlineComputersFirst(devices.filter(device => isAndroidDevice(device) && isPhoneId(device.deviceId)));
}

/** A lost presence event must never silently turn a phone chat back into a computer chat. */
export function currentPhone(phones: readonly ChatComputer[], selected?: ChatComputer) {
  if (!selected) return;
  return phones.find(phone => phone.deviceId === selected.deviceId) ?? { ...selected, online: false };
}

export function chatStorageId(host: string, phone?: PhoneTarget) {
  return phone ? JSON.stringify(['phone', host, phone.deviceId]) : host;
}

export function computerDetails(device?: ComputerSystem, unknownPlatform = '') {
  if (!device) return '';
  const platform = device.platform.trim();
  const key = platform.toLowerCase();
  const system = platformNames.get(key) ?? (key === 'unknown' ? '' : platform);
  return [system || unknownPlatform, device.ipAddress?.trim()].filter(Boolean).join(' · ');
}
