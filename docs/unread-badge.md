# Application unread badge

The system launcher badge combines unread Codex conversations across retained computer connections with
unread private Lounge messages. It excludes the public room, blocked contacts and muted conversations.
Opening the relevant conversation updates its contribution; signing out clears the badge.

Shared aggregation lives in `shared/notifications` in the source repository and is exported into `vendor/`.
Directory metadata carries a global conversation total so pagination, group selection and search do not
change the badge. Older hosts without that metadata use the read receipts they provide.

Android uses one silent `unread-messages` notification with its number set to the total, plus launcher
compatibility through ShortcutBadger. Chat completion alerts use a separate channel with badging disabled.
Clearing the badge cancels only the aggregate notification and does not cancel downloads or background
services. Notification permission and the launcher's badge settings apply. Launchers choose whether to
show a number or a dot; the application cannot force numeric badges on an unsupported launcher.

iOS uses Expo's application badge API with the existing notification permission flow. Both platforms
update when synchronized unread state changes and when the application changes foreground state. This
does not introduce a new push service or execution after the operating system terminates the application.
Mobile Web uses the same total with the Badging API where available, with a no-op fallback elsewhere.

## Verification

- `npm run check`, `npm test`, `npm run check:i18n`
- `npm run export:android` and `npm run export:ios`
- Build an isolated Android fixture with `scripts/app-badge-fixture.init.gradle`, install that APK,
  grant its notification permission, then run `ANDROID_SERIAL=<device> node scripts/test-app-badge-android.mjs`.
  It checks 5 → 3 → 0, sign-out, unrelated notification retention, and launcher accessibility/screenshots
  at font scales 1.0 and 1.3. The script restores the original font setting.
- Web: `node scripts/run.mjs playwright --config scripts/playwright.app-badge.config.ts` exercises the
  actual mobile application with isolated chat/Lounge fixtures and records calls to the browser badge API.
  Those browser assertions do not substitute for installed-PWA launcher support on a real device.
