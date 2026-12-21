import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

type Entry = { $: Record<string, string> };
type ManifestMod = { modResults: { manifest: {
  'uses-permission'?: Entry[];
  application: { service?: Entry[] }[];
} } };
const { addDeviceServices } = createRequire(import.meta.url)('./withAndroidDevice.cjs') as {
  addDeviceServices: (result: ManifestMod) => ManifestMod;
};
const permission = { $: { 'android:name': 'android.permission.FOREGROUND_SERVICE' } };
const pairing = { $: {
  'android:name': 'com.codexswitch.device.PairingService',
  'android:exported': 'false',
  'android:foregroundServiceType': 'shortService',
  'android:stopWithTask': 'true',
} };
const root = { $: {
  'android:name': 'com.codexswitch.device.RootCommandService',
  'android:exported': 'false',
  'android:foregroundServiceType': 'connectedDevice',
  'android:stopWithTask': 'true',
} };
const permissions = ['FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_CONNECTED_DEVICE',
  'CHANGE_NETWORK_STATE', 'POST_NOTIFICATIONS'].map(name => ({ $: { 'android:name': 'android.permission.' + name } }));

it('keeps both services private and task-bound and only pairing time limited across Android prebuilds', () => {
  const config = addDeviceServices({ modResults: { manifest: { application: [{}] } } });
  const { manifest } = addDeviceServices(config).modResults;
  expect(manifest['uses-permission']).toEqual(permissions);
  expect(manifest.application[0].service).toEqual([pairing, root]);
});

it('reuses the chat foreground permission and preserves unrelated service declarations', () => {
  const chat = { $: { 'android:name': 'com.codexswitch.chat.ChatConnectionService' } };
  const earlier = { $: { 'android:name': pairing.$['android:name'], 'android:exported': 'true' } };
  const { manifest } = addDeviceServices({ modResults: { manifest: {
    'uses-permission': [permission], application: [{ service: [chat, earlier] }],
  } } }).modResults;
  expect(manifest['uses-permission']).toEqual(permissions);
  expect(manifest.application[0].service).toEqual([chat, pairing, root]);
});
