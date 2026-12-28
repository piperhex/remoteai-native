# Git tool regression

The isolated fixture uses `com.codexswitch.mobile.gittest` and in-memory Git data.
It never modifies a real repository or replaces the installed Remote AI app.

From `apps/native/android`, with Java and the Android SDK configured:

```powershell
$env:NODE_ENV = 'production'
$env:NODE_PATH = (Resolve-Path ../node_modules).Path
.\gradlew.bat assembleRelease -I ../e2e/git.init.gradle -PreactNativeArchitectures=x86_64
node ../e2e/git-tools.mjs
```

The script requires `emulator-5580` (or set `ANDROID_SERIAL` to another emulator).
Set `ANDROID_GIT_APK` to a saved fixture APK when another build shares the Android output directory.
It checks the tools menu, folder selection, flat/tree views, diff navigation, committing,
merge history, branch switching, Fetch/Pull/Push and Update Project with automatic merge.
Opening a commit must show its file list first; selecting a file opens only that diff.
Both back steps are checked, with screenshots of the list and selected file diff.
Screenshots, including the open keyboard, are saved in
`.codex-tmp/git-tools-android/`. Inspect them for clipping and readable graph edges.

The shared hook tests cover stale project requests, conflict/offline states,
failed commits and graph continuity. Rust tests use temporary repositories to
verify selected commits, unrelated staging, hooks, renames, deletions and history.
Remote-action Rust tests use local repositories to check dirty-worktree protection,
merge/rebase, conflict retention, branch tracking, and refusal to force-push.
Web coverage is `apps/web/e2e/chat-git.pw.ts` at phone and desktop widths.

The older fixture exercises the fallback panel. Use the offline Git workflows fixture below
for the current repository selector, incoming and outgoing previews, and conflict editor.
On a compatible host, Pull supports a selected remote and branch, with merge, rebase or
fast-forward only. Pull and Update preserve local changes. A conflict can interrupt the
integration or the restoration of saved changes. Verify that the panel identifies the phase
and retains the recovery copy until the user has reviewed the result.

Selected-file rollback and deletion protect files reported by active tasks, including both sides of a rename.
Unrelated running tasks do not block them. File versions are rechecked before writing, and errors identify the
conflicting tasks and files. Shell edits without file-change records still use version checks; they are not
attributed to a task by guessing from command text. Branch changes retain whole-worktree protection.

For named file-conflict prompts on a physical Android device, build the isolated fixture from `apps/native/android`:
`./gradlew.bat assembleDebug -I ../e2e/git-file-conflicts.init.gradle -PreactNativeArchitectures=arm64-v8a`.
Set `ANDROID_SERIAL` and run `node apps/native/e2e/git-file-conflicts-test.mjs` from the repository root.
It installs a separate test package, checks font scales 1.0 and 1.3, verifies unrelated rollback and back navigation,
and restores the original font scale. Inspect `.codex-tmp/git-file-conflicts-android/` screenshots for glyph clipping.

For submodule management, build `assembleDebug -I ../e2e/git-repositories.init.gradle
-PreactNativeArchitectures=arm64-v8a` with the same environment, then set `ANDROID_SERIAL` and run
`node apps/native/e2e/git-repositories-test.mjs` from the parent root. The isolated package
`com.codexswitch.mobile.gitrepositoriesspec` uses generated shared fixtures and its own build directory.
It verifies mixed repository selection, child-before-parent commit/push, repository-specific history and diff
routing, long-press actions, empty-tree filtering and back navigation at font scales 1.0 and 1.3.
Inspect `apps/native/.codex-tmp/git-repositories-android/` screenshots; the script restores the original font scale.
Desktop and mobile Web parity lives in the parent's `git-repositories*.pw.ts` tests.

## Offline Git workflows

The advanced Git document uses the shared React panel and a scoped native bridge. Regenerate
`assets/git.html` with `npm run generate:assets` after exporting the shared snapshot. The `npm run check`
command verifies the document against its inputs.

From `apps/native/android`, run
`./gradlew.bat assembleDebug -I ../scripts/git-workflows.init.gradle -PreactNativeArchitectures=arm64-v8a`.
The fixture has application ID `com.codexswitch.mobile.gitworkflows` and writes its APK under
`app/build-git-workflows/outputs/apk/debug`. Its in-memory host shares the desktop workflow scenarios.
Use Git for staging, history, worktrees and PRs, Multi for parent and child repositories, Unpublished
for first push, Setup for a new project, Conflict for integration recovery and Long list for scrolling.
Files opens the actual project editor with the same in-memory history and Blame fixtures.
Verify back navigation retains the commit draft and the close button releases it. Use Light and Dark
at device font scales 1.0 and 1.3, then restore the original scale.

For the Diff scenario, set `ANDROID_SERIAL` to a physical test device and run
`node scripts/test-git-diff-android.mjs` from this checkout. It exercises tap, line selection,
unified and side-by-side comparison, the file picker, stash, system Back and the AI draft at
both font scales and themes. It restores the system font scale and removes its test package.
Inspect screenshots in `.codex-tmp/git-diff-android/` or the directory set in `GIT_DIFF_ARTIFACTS`.

For deletion checks, set `ANDROID_SERIAL` to the physical device and run
`node scripts/test-git-deletion-android.mjs` from this checkout after building the isolated APK.
The Delete and Legacy delete scenarios use in-memory files. Check long-press menus, cancellation,
automatic unstaging of unchanged additions and preservation of edits in the screenshots under
`.codex-tmp/git-delete-android/`. The test restores the original font scale on exit.
