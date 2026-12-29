# Remote AI Native

The Android and iOS clients connect to computers running Remote AI. This repository builds independently
and is also available as `apps/native` in [Remote AI](https://github.com/piperhex/remoteai).

## Development

Use Node.js 22 and npm from the repository root.

```sh
npm ci
npm run check
npm test
npm run check:i18n
npm start
```

- **Android.** Install JDK 17, Android SDK/NDK, Rust, `cargo-ndk` 4.1.2, CMake and protoc.
  Use `npm run prebuild:android` to generate the project and `npm run build:apk` to build the APK.
  See the [WebRTC patch](patches/webrtc/README.md) for VPN compatibility.
- **iOS.** Use macOS with Xcode, CocoaPods, Rust and protoc.
- **Bundle changes.** Run `npm run export:android` and `npm run export:ios`.
  See the [build workflow](.github/workflows/build.yml) for the full toolchain.

## Dependencies

`vendor/source-lock.json` records the source revisions and file hashes for the generated shared and Rust dependencies.
To refresh them, run `npm run export:native -- /path/to/remoteai-native` from a compatible desktop checkout.
Back here, run `npm install`, `npm run generate:assets` and `npm run generate:i18n`, then repeat the checks.
Commit the generated snapshot, assets and lockfile together. Never hand-edit `vendor/`.

The app pins published archives of [i18n](https://github.com/piperhex/remoteai-i18n/releases)
and [Mind Elixir](https://github.com/piperhex/remoteai-mindmap/releases).
`i18n.config.json` maps the native permission strings to `locales/`.

## Releases

Run `npm run version:native -- <version>`, verify the changes and commit the updated manifests.
Push the commit and its annotated `v<version>` tag. CI publishes the APK, unsigned iOS `.app.zip`
and `SHA256SUMS` to this repository's releases. Beta tags create prereleases.

Distribution on iOS requires Apple signing. Set `IOS_BUNDLE_IDENTIFIER` for the app ID.
Incoming shares require the `group.<bundle-id>.incoming` App Group in both the host app and
the `<bundle-id>.share` extension provisioning profiles.
