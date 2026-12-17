import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import zh from '@remoteai/i18n/catalogs/client/zh';
import { replicaDriver } from './replica-android.mjs';

const { ANDROID_SERIAL: serial, WORKBOOKS_OUTPUT: output, WORKBOOKS_PORT: port, WORKBOOKS_TITLE: title } = process.env;
const { adb, label, screen, find, input, tap, capture, state, launch, dismissKeyboard, verify } =
  replicaDriver('workbooks', { serial, output, port, title });

async function openEditor() {
  await tap(title);
  await find(label('back'), false, 24);
  await delay(1200);
  const view = (await screen()).find(row => row.type === 'android.webkit.WebView');
  assert.ok(view);
  const density = Number((await adb('shell', 'wm', 'density')).match(/\d+/g)?.at(-1)) / 160;
  assert.ok(density);
  return (x, y) => input('tap', Math.round(view.bounds[0] + density * x), Math.round(view.bounds[1] + density * y));
}

async function holdTitle() {
  const [l, t, r, b] = (await find(title)).bounds;
  const x = (l + r) >> 1, y = (t + b) >> 1;
  await input('swipe', x, y, x, y, 740);
}

await verify(async () => {
  await launch('light', '1.0');
  await capture('light-1.0-remote');
  const select = await openEditor();
  await select(54, 174);
  await find('=SUM(120,34)');
  await capture('light-1.0-from-web');
  await state('offline');
  await select(120, 174);
  await select(260, 114);
  await delay(600);
  await input('text', "'=SUM(31,11)'");
  await input('keyevent', 'KEYCODE_ENTER');
  await dismissKeyboard();
  await delay(700);
  await select(120, 174);
  await find('=SUM(31,11)');
  await capture('light-1.0-edit');
  await tap(label('back'));
  await find(label('search'));
  await tap(label('refresh'));
  await delay(800);
  await capture('light-1.0-offline');
  await input('keyevent', '4');
  await find(zh['client.discovery.ssh']);
  await launch('dark', '1.3');
  await capture('dark-1.3-offline');
  const restored = await openEditor();
  await restored(120, 174);
  await find('=SUM(31,11)');
  await capture('dark-1.3-restored');
  await tap(label('back'));
  await state('online');
  await tap(label('refresh'));
  await delay(1500);
  await capture('dark-1.3-synced');
  await state('readback');
  await holdTitle();
  await find(label('delete'));
  await capture('dark-1.3-menu');
  await tap(label('delete'));
  await find(label('confirmSyncedDelete').replace('{name}', title));
  await capture('dark-1.3-confirm');
  await tap(label('cancel'));
  await tap(zh['client.discovery.back']);
  await find(zh['client.discovery.ssh']);
});
