import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { patchActivityResults } = require('./patch-activity-results.cjs') as {
  patchActivityResults: (source: string) => string;
};
const expo = createRequire(require.resolve('expo/package.json'));
const registry = join(dirname(expo.resolve('expo-modules-core/package.json')),
  'android/src/main/java/expo/modules/kotlin/activityresult/AppContextActivityResultRegistry.kt');
const source = readFileSync(registry, 'utf8').replace(/\r\n/g, '\n');

it('does not enqueue results for completed requests or overwrite a waiting result', () => {
  const dispatch = source.slice(source.indexOf('fun dispatchResult('));
  const guard = 'if (key !in launchedKeys || pendingResults.containsKey(key)) return true';
  expect(dispatch).toContain('val key = requestCodeToKey[requestCode] ?: return false');
  expect(dispatch).toContain(guard);
  expect(dispatch.indexOf('doDispatch(')).toBeGreaterThan(dispatch.indexOf(guard));
});

it('consumes each launch before invoking the immediate or restored callbacks', () => {
  for (const callback of ['mainCallback', 'fallbackCallback']) {
    expect(source).toContain('launchedKeys.remove(key)\n      callbacksAndContract.' + callback + '.onActivityResult(');
  }
  expect(source).toMatch(/pendingResults.remove\(key\)\s+if \(!launchedKeys.remove\(key\)\) return@let/);
});

it('allows both install and prebuild to apply the fix, and requires review if dispatch changes', () => {
  expect(patchActivityResults(source)).toBe(source);
  const windows = source.replace(/\r?\n/g, '\r\n');
  expect(patchActivityResults(windows)).toBe(windows);
  expect(() => patchActivityResults(source.replace('val key = requestCodeToKey', 'val key = newKeys')))
    .toThrow('source changed');
});
