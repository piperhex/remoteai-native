import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

type Entry = { $: Record<string, string> };
type ManifestMod = { modResults: { manifest: {
  'uses-permission'?: Entry[];
  application: { service?: Entry[] }[];
} } };
const { addPairingService } = createRequire(import.meta.url)('./withAndroidDevice.cjs') as {
  addPairingService: (result: ManifestMod) => ManifestMod;
};
const permission = { $: { 'android:name': 'android.permission.FOREGROUND_SERVICE' } };
const pairing = { $: {
  'android:name': 'com.codexswitch.device.PairingService',
  'android:exported': 'false',
  'android:foregroundServiceType': 'shortService',
  'android:stopWithTask': 'true',
} };

it('keeps the pairing service private, time limited and bound to the task across Android prebuilds', () => {
  const config = addPairingService({ modResults: { manifest: { application: [{}] } } });
  const { manifest } = addPairingService(config).modResults;
  expect(manifest['uses-permission']).toEqual([permission]);
  expect(manifest.application[0].service).toEqual([pairing]);
});

it('reuses the chat foreground permission and preserves unrelated service declarations', () => {
  const chat = { $: { 'android:name': 'com.codexswitch.chat.ChatConnectionService' } };
  const earlier = { $: { 'android:name': pairing.$['android:name'], 'android:exported': 'true' } };
  const { manifest } = addPairingService({ modResults: { manifest: {
    'uses-permission': [permission], application: [{ service: [chat, earlier] }],
  } } }).modResults;
  expect(manifest['uses-permission']).toEqual([permission]);
  expect(manifest.application[0].service).toEqual([chat, pairing]);
});
