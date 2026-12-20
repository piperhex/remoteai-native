import type { RemoteComputer } from '../conversation/computerReferences';

export const remoteComputerFixtures: RemoteComputer[] = [
  { deviceId: 'dev-pc-01', name: '开发电脑', platform: 'windows', online: true, available: true },
  { deviceId: 'build-mac-02', name: '构建电脑', platform: 'darwin', online: true, available: false },
  { deviceId: 'office-linux-03', name: '办公室电脑', platform: 'linux', online: false, available: false },
];

export const androidDeviceFixtures: RemoteComputer[] = [
  { deviceId: 'phone-basic', name: '随身手机', platform: 'android', online: true, available: true,
    androidAccess: 'basic' },
  { deviceId: 'phone-adb', name: 'Pixel 9', platform: 'android', online: true, available: true, androidAccess: 'adb' },
  { deviceId: 'phone-root', name: '测试手机', platform: 'android', online: true, available: true,
    androidAccess: 'root' },
  { deviceId: 'phone-offline', name: '备用手机', platform: 'android', online: false, available: false },
];
