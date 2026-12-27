import { useSyncExternalStore } from 'react';
import type { DeviceMappingEntry } from '../../vendor/shared/port-mapping/deviceRegistry';
import { localMappingUrl } from '../../vendor/shared/port-mapping/target';
import { t } from '../i18n';
import type { RemoteDevice } from '../types';

export type BrowserDevice = Pick<RemoteDevice, 'deviceId' | 'name'>;
type MappingAddress = Pick<DeviceMappingEntry, 'deviceId' | 'entry' | 'connected'>;

export function runningBrowserMappings<T extends MappingAddress>(entries: T[], devices: readonly BrowserDevice[]): T[] {
  return entries.filter(({ deviceId, entry, connected }) => connected && entry.status === 'running'
    && entry.protocol !== 'udp' && devices.some(device => device.deviceId === deviceId));
}

export function useMappingAddress({ runtime, entry }: DeviceMappingEntry, deviceName?: string) {
  const alias = useSyncExternalStore(runtime.aliases.subscribe, () => runtime.aliases.get(entry.id));
  return {
    title: alias || deviceName || t('client.mappingHub.device'),
    device: alias ? deviceName : undefined,
    address: localMappingUrl(entry),
  };
}
