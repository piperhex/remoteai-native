# Android history preparation

Android uses `ChatHistoryWorker`, a single background Kotlin executor, for canonical JSON traversal,
per-field SHA-256 fingerprints and offline-record signatures. A shared weak cache lets sync and SQLite
reuse the same immutable message preparation. SQLite remains asynchronous through Expo.

The bridge receives JSON in batches of at most 16 objects, normally about 128 KiB. JS yields between
batches, with a 4 ms serialization budget. Large messages may exceed this budget during
serialization with `JSON.stringify`. Message rendering and transport assembly also remain in JS.

The worker preserves JS number lexemes, UTF-16 key ordering, string lengths, control characters and
unpaired surrogates. It hashes canonical values directly into a digest stream. Native failures reject
the current operation instead of silently running the expensive fallback. Older builds and other
platforms retain the portable implementation. A connection reset prevents a prepared stale request
from being sent.

## Device checks

Build the isolated diagnostic package without accessing the normal app's accounts or chat database.

```powershell
# From apps/native; set JAVA_HOME to your JDK 17 directory.
$env:NODE_ENV = 'production'
$env:NODE_PATH = Join-Path (Get-Location) 'node_modules'
node scripts/expo.cjs prebuild --platform android --no-install
Set-Location android
.\gradlew.bat assembleRelease -I ../e2e/history-worker.init.gradle --no-daemon --max-workers=2
adb install -r app/build/outputs/apk/release/app-release.apk
adb shell am start -n com.codexswitch.mobile.historybench/com.codexswitch.mobile.MainActivity
adb logcat -d -s ReactNativeJS:I
```

Look for `HISTORY_BENCHMARK` and `done: true`. Compatibility cases include Unicode, NUL, lone
surrogates, nested objects, arrays, floating-point extremes and failed-job recovery. Each workload
compares complete manifests and cache records against the JS implementation, in both execution orders.
