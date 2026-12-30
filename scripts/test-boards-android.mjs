import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import zh from '@remoteai/i18n/catalogs/client/zh';
import { replicaDriver } from './replica-android.mjs';

const { ANDROID_SERIAL: serial, BOARDS_OUTPUT: output, BOARDS_PORT: port, BOARDS_TITLE: title } = process.env;
const { app, adb, label, find, input, tap, capture, state, launch, verify } =
  replicaDriver('boards', { serial, output, port, title });

// Recreating WebViews in the same process used to exhaust a 256 MiB Java heap.
async function reopenOffline() {
  const pid = await adb('shell', 'pidof', app);
  assert.ok(pid);
  for (let attempt = 0; attempt < 3; attempt++) {
    await tap(title);
    await find('矩形', true, 25);
    assert.equal(await adb('shell', 'pidof', app), pid);
    await tap(label('back'));
    await find(label('search'));
  }
}

async function scroll(name) {
  const [, width, height] = [...(await adb('shell', 'wm', 'size')).matchAll(/(\d+)x(\d+)/g)].at(-1);
  await find('设计草图 1', true);
  await capture(name + '-overflow');
  for (let i = 0; i < 6; i++) {
    await input('swipe', width >> 1, Math.round(height * .70), width >> 1, Math.round(height * .25), 200);
  }
  await find('设计草图 28', true);
  await capture(name + '-end');
}

await verify(async () => {
  await launch('light', '1.0');
  await capture('light-1.0-remote');
  await tap(title, true);
  await find('矩形', true, 25);
  await capture('light-1.0-canvas');
  await state('offline');
  await tap(label('refresh'));
  await find(label('offline'));
  await tap('椭圆', true);
  const [, width, height] = [...(await adb('shell', 'wm', 'size')).matchAll(/(\d+)x(\d+)/g)].at(-1);
  await input('swipe', Math.round(width * .35), Math.round(height * .66),
    Math.round(width * .64), Math.round(height * .75), 560);
  await find(label('pending'));
  await capture('light-1.0-offline');
  await input('keyevent', '4');
  await find(label('search'));
  await reopenOffline();
  await input('keyevent', '4');
  await find(zh['client.discovery.ssh']);
  await launch('dark', '1.3');
  await find(label('offline'));
  await capture('dark-1.3-list');
  await tap(title, true);
  await find('矩形', true, 25);
  await delay(400);
  await capture('dark-1.3-restored');
  await tap(label('back'));
  const result = await state('seed');
  assert.ok(result.count >= 29);
  await tap(label('refresh'));
  await scroll('dark-1.3');
  await state('readback');
  for (const [theme, scale] of [['light', '1.0'], ['light', '1.3'], ['dark', '1.0']]) {
    await launch(theme, scale);
    await scroll(theme + '-' + scale);
  }
  await tap(zh['client.discovery.back']);
  await find(zh['client.discovery.ssh']);
});
