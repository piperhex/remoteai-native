# Android update download checks

Build the Android project to populate Gradle's cache. Set `ANDROID_HOME` and `JAVA_HOME` (JDK 17),
then select a connected test device or emulator from the Native repository root.

```powershell
$env:ANDROID_SERIAL = 'emulator-5580'
node e2e/update-download-test.mjs
```

The default suite checks ranges, cancellation, recovery, checkpoint writes and peer downloads.
It runs the Kotlin downloader directly without installing the APK.

Choose one optional mode per run.

- `--local` transfers 32 MiB through ADB port forwarding and verifies the file hash.
- `--live` downloads the latest release APK and checks its SHA-256 against the release metadata.
  This uses the full download size. The app handles APK signature validation during installation.
