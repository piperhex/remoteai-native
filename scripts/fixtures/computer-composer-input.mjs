import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
export async function prepareComposerInput({ adb, output }) {
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
  assert.ok(sdk, 'Set ANDROID_HOME to the Android SDK directory.');
  const build = path.join(output, 'input');
  await mkdir(build, { recursive: true });
  const binaries = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin') : '';
  const java = name => path.join(binaries, `${name}${process.platform === 'win32' ? '.exe' : ''}`);
  const libraries = ['android.jar', 'uiautomator.jar', 'optional/android.test.base.jar']
    .map(name => path.join(sdk, 'platforms/android-35', name));
  await exec(java('javac'), ['--release', '8', '-encoding', 'UTF-8', '-cp', libraries.join(path.delimiter),
    '-d', build, fileURLToPath(new URL('./ComputerComposerInput.java', import.meta.url))], { windowsHide: true });
  const jar = path.join(build, 'computer-input.jar');
  const args = ['-cp', path.join(sdk, 'build-tools/35.0.0/lib/d8.jar'), 'com.android.tools.r8.D8'];
  for (const library of libraries) args.push('--lib', library);
  await exec(java('java'), [...args, '--output', jar,
    path.join(build, 'dev/codexswitch/testing/ComputerComposerInput.class')], { windowsHide: true });
  await adb('push', jar, '/data/local/tmp/computer-input.jar');
}

export async function setComposerInput(adb, text) {
  assert.match(text, /^[A-Za-z0-9#@＃＠]+$/u);
  const result = await adb('shell', 'uiautomator', 'runtest', '/system/framework/android.test.base.jar',
    '/data/local/tmp/computer-input.jar', '-c', 'dev.codexswitch.testing.ComputerComposerInput', '-e', 'text', `'${text}'`);
  assert.ok(result.includes('OK (1 test)') && !result.includes('shortMsg='), result);
}
