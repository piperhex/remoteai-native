import type { RemoteComputer } from '../conversation/computerReferences';

export const remoteComputerFixtures: RemoteComputer[] = [
  { deviceId: 'dev-pc-01', name: '开发电脑', platform: 'windows', online: true, available: true },
  { deviceId: 'build-mac-02', name: '构建电脑', platform: 'darwin', online: true, available: false },
  { deviceId: 'office-linux-03', name: '办公室电脑', platform: 'linux', online: false, available: false },
];
