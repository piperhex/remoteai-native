import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const exec = promisify(execFile);
const defaultJar = '/data/local/tmp/browser-test-input.jar';

export async function prepareBrowserInput({ adb, output, deviceJar = defaultJar }) {
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
  assert.ok(sdk, 'Set ANDROID_HOME to the Android SDK directory.');
  const build = path.join(output, 'input');
  await mkdir(build, { recursive: true });
  const libraries = ['android.jar', 'uiautomator.jar', 'optional/android.test.base.jar']
    .map(file => path.join(sdk, 'platforms/android-35', file));
  const binary = name => process.env.JAVA_HOME
    ? path.join(process.env.JAVA_HOME, 'bin', name + (process.platform === 'win32' ? '.exe' : '')) : name;
  const source = fileURLToPath(new URL('./fixtures/BrowserTestInput.java', import.meta.url));
  await exec(binary('javac'), ['--release', '8', '-encoding', 'UTF-8', '-cp', libraries.join(path.delimiter),
    '-d', build, source], { windowsHide: true });
  const jar = path.join(build, 'browser-test-input.jar');
  await exec(binary('java'), ['-cp', path.join(sdk, 'build-tools/35.0.0/lib/d8.jar'), 'com.android.tools.r8.D8',
    ...libraries.flatMap(file => ['--lib', file]), '--output', jar,
    ...['BrowserTestInput', 'BrowserTestInput$Editor']
      .map(name => path.join(build, `dev/remoteai/testing/${name}.class`))], { windowsHide: true });
  await adb('push', jar, deviceJar);
}

export async function enterBrowserText(adb, text, packageName = 'com.codexswitch.mobile.portmappingtest',
  deviceJar = defaultJar) {
  const result = await adb('shell', 'uiautomator', 'runtest', '/system/framework/android.test.base.jar',
    deviceJar, '-c', 'dev.remoteai.testing.BrowserTestInput', '-e', 'text', text, '-e', 'package', packageName);
  assert.ok(result.includes('OK (1 test)'), result);
}
