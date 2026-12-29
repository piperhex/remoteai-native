import { createDeviceConnection, type DeviceConnectionFactory } from '../remote-chat/client/deviceConnection';
import { createGuiFilesClient } from '../remote-chat/files';
import type { MappingConnection } from './deviceRuntime';

export function createMappingConnection(create: DeviceConnectionFactory): MappingConnection {
  const { connection, ...session } = createDeviceConnection(create, 'client.mappingHub.retrying');
  return {
    ...session,
    files: createGuiFilesClient(<T,>(body: object) => connection.request<T>('request', body),
      connection.mappingStreams.open),
  };
}
