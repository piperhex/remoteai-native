const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const VERSION = '2.5.0';
const dispatch = '    val key = requestCodeToKey[requestCode] ?: return false';
const pending = '          activityResult?.let {\n            pendingResults.remove(key)';
const consume = '      launchedKeys.remove(key)';
const parse = 'callbacksAndContract.contract.parseResult(input, resultCode, data)';
const edits = [
  [dispatch, dispatch + '\n    if (key !in launchedKeys || pendingResults.containsKey(key)) return true'],
  [pending, pending + '\n            if (!launchedKeys.remove(key)) return@let'],
  ...['mainCallback.onActivityResult(' + parse + ')', 'fallbackCallback.onActivityResult(input, ' + parse + ')']
    .map(call => {
      const deliver = '      callbacksAndContract.' + call;
      return [deliver + '\n' + consume, consume + '\n' + deliver];
    }),
];

// Expo keeps the request code registered across launches. A duplicate result after delivery
// would otherwise be saved for ON_START and resume the previous image picker coroutine again.
function patchActivityResults(source) {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  let result = source.replace(/\r\n/g, '\n');
  for (const [before, after] of edits) {
    if (result.includes(after)) continue;
    if (result.split(before).length !== 2) {
      throw new Error('Expo activity result source changed. Review the Android result handling patch.');
    }
    result = result.replace(before, after);
  }
  return result.replace(/\n/g, newline);
}

function applyActivityResultsPatch() {
  const expo = createRequire(require.resolve('expo/package.json'));
  const manifest = expo.resolve('expo-modules-core/package.json');
  const { version } = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  if (version !== VERSION) {
    throw new Error(`Review Android activity result handling before using expo-modules-core ${version}.`);
  }
  const file = path.join(path.dirname(manifest),
    'android/src/main/java/expo/modules/kotlin/activityresult/AppContextActivityResultRegistry.kt');
  const source = fs.readFileSync(file, 'utf8');
  const patched = patchActivityResults(source);
  if (patched !== source) fs.writeFileSync(file, patched);
}

if (require.main === module) applyActivityResultsPatch();
module.exports = { patchActivityResults, applyActivityResultsPatch };
