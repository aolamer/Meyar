# Spike: what a real emulator reported (T009, T010)

**Recorded**: 2026-12-06, GitHub Actions run 47661649512 (workflow `android`, mode `record`, started by the tag
`android-record-1` on commit `be5e220`), on a `reactivecircus/android-emulator-runner@v2` emulator: API 36, `google_apis`,
`x86_64`, profile `pixel_6`, serial `emulator-5554`, 1080x2400 at 420 dpi, locale `en-US`.
**Evidence**: every file under `fixtures/demo-app/recorded/` (copied unchanged from the branch
`ci/android-recorded-47661649512`; the folder is excluded from the formatter so the evidence stays as recorded).
**App**: the demo app at that commit, whose spike screen is `SpikeActivity` (`meyardemo://spike`).

Thirteen facts were asked for in `research.md` section 20. Eleven are confirmed, two are corrected (fact 6 and
fact 13), one is partly open (fact 5), and one cannot be answered from CI (fact 11). No recording contradicts a core
assumption: the screen can be read, the Arabic direction can be derived, and a crash can be told from a departure.

| # | Fact | Result | Evidence |
|---|---|---|---|
| 1 | `exec-out uiautomator dump /dev/tty` returns XML plus a success line, no file left | **Confirmed**, with the exact line: the XML is followed at once, on the same chunk, by `UI hierchary dumped to: /dev/tty` and a newline (**"hierchary" is Android's own typo**), no `\r`. The file route (`dump /sdcard/x.xml`, then `cat`, then `rm`) also works and leaves nothing. `--compressed` to the tty ended in `Killed`: never used. | `01-dump/dump-tty.txt`, `file-dump.xml`, `file-ls-after-rm.txt`, `result.json` |
| 2 | Attributes on API 36; how Compose nodes appear | **Confirmed**. Attributes on every node: `index, text, resource-id, class, package, content-desc, checkable, checked, clickable, enabled, focusable, focused, long-clickable, password, scrollable, selected, bounds, drawing-order, hint`. A Compose `Text` is `android.widget.TextView`, a text field `android.widget.EditText` (`clickable`, `focusable`), a container `android.view.View`, and the root is `androidx.compose.ui.platform.ComposeView`. **A `Button` is NOT one node with its text** (see "Button" below). | `02-attributes/attributes.json`, `03-tags/dump.txt` |
| 3 | `testTag` with `testTagsAsResourceId` is a bare `resource-id` | **Confirmed**: `row_first`, `field_mobile`, `btn_ok`, `ping_result`, each exactly once, no `package:id/` prefix. A tagged non-clickable `Row` also appears (`row`, class `View`, with the bounds of its children), so `order_summary` and `home_list` can be found. Document order follows the screen. | `03-tags/tags.json` |
| 4 | `input text` digits and `+`; Tab; clearing | **Confirmed**. Digits typed into the focused field arrive as `0123456789`; `+966` arrives appended (`0123456789+966`: typing appends, so a field must be empty first). After Tab the field is no longer `focused`. `KEYCODE_MOVE_END` then 16 times `KEYCODE_DEL` empties a 14-character field (`""`). Tapping a field focuses it (`focused="true"`). | `04-typing/*.txt`, `result.json` |
| 5 | `mCurrentFocus` and `mFocusedApp` text | **Confirmed for a permission dialog and for Settings; the app's own line was not recorded** (the launcher start failed, see 6, so the "main" capture shows the launcher). Forms: `mCurrentFocus=Window{<hex> u0 <package>/<activity class>}` and `mFocusedApp=ActivityRecord{<n> u0 <package>/<activity> t<task>}`, each on its own line indented by two spaces, in the first lines after `Display:`. Permission dialog: package `com.google.android.permissioncontroller`, activity `com.android.permissioncontroller.permission.ui.GrantPermissionsActivity`. Settings: `com.android.settings/.homepage.SettingsHomepageActivity`. The app appears elsewhere in the same output as `ActivityRecord{... u0 dev.meyar.demo.store/.SpikeActivity t11}`. The second recording adds the app's own `mCurrentFocus`. | `05-foreground/*-window-displays.txt` |
| 6 | `am start -W` forms | **Corrected for the launcher form.** `am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -p PKG` exits **1** with `Error: Activity not started, unable to resolve Intent { act=MAIN cat=[LAUNCHER] flg=0x10000000 xflg=0x4 pkg=PKG }` (a launcher filter has no `DEFAULT` category, and `am start` resolves with it). **Meyar never starts the app that way: it starts it by the deep link** (`-a android.intent.action.VIEW -d URI PKG`), which is confirmed: exit 0, lines `Starting: Intent { act=android.intent.action.VIEW dat=meyardemo://spike/... pkg=PKG }` (the data is cut after the host), `Status: ok`, `LaunchState: COLD`, `Activity: PKG/.SpikeActivity`, `TotalTime: <ms>`, `WaitTime: <ms>`, `Complete`. A cold start took 1.4 s. | `06-start/*.txt` |
| 7 | An IP literal in `<domain>` of a network security configuration | **Confirmed**: `<domain includeSubdomains="false">10.0.2.2</domain>` under `<domain-config cleartextTrafficPermitted="true">` in `app/src/debug/res/xml/network_security_config.xml`; the app showed `ok` and the host server counted 1 hit. | `07-cleartext/ping-result.json` |
| 8 | Direction by the order of side-by-side items | **Confirmed in Compose**: with the app's own RTL, the first item is at `[960,42][1038,115]` and the second at `[831,42][918,115]` (first is to the right of second: reads as 1); forced to LTR, `[42,42][120,115]` and `[162,42][249,115]` (first is to the left: reads as 0). | `08-direction/direction.json`, `rtl-dump.txt`, `ltr-dump.txt` |
| 9 | Time per dump, screenshot and settle check | **Measured, 20 runs, all settled**: dump median **2023 ms** (min 2005, max 2141); `screencap` median **276 ms** (min 266, max 325), a PNG of 1080x2400; a settle check (two dumps at least 400 ms apart) median **4466 ms** (min 4414, max 4646). | `09-timings/timings.json` |
| 10 | Toolchain names in `sdkmanager --list` | **Corrected**: the platform is listed as `platforms;android-37.0`, `android-37.1`, `android-37.2` (and betas), **not `android-37`**. `system-images;android-36;google_apis;x86_64` is listed (revision 7). The first build confirmed that Compose 1.13 needs `compileSdk` 37.1. | `10-sdk/sdk-matches.txt` |
| 11 | `emulator -accel-check` on the project's own server | **Cannot be answered from CI** (`emulator not on PATH` on the runner: the action starts it by path). What is known about the server: `/dev/kvm` exists (`root:kvm`, mode 660) and the CPU shows 16 `vmx`/`svm` flags, but the operating user `amer` is not in group `kvm` and has no SDK installed. A local emulator there is **possible but not set up**; CI stays the proof path. | `11-accel/accel-note.txt` |
| 12 | `versionName=` and `ro.boot.qemu` | **Confirmed**: `dumpsys package PKG` has `versionCode=1 minSdk=26 targetSdk=36` on one line and `versionName=1.0` on its own line; `ro.boot.qemu` is `1`, `ro.kernel.qemu` is `1`, `ro.build.version.release` is `16`, `ro.build.version.sdk` is `36`. | `12-package/*`, `00-preflight/properties.json` |
| 13 | After a crash, and the "app has stopped" dialog | **Corrected**: on this image there is **no "has stopped" dialog** (no such text on the screen). After the app's own `FATAL EXCEPTION` (`logcat -b crash`), the focused window is whatever was beneath it (here Settings, left from the previous fact), **`pidof PKG` exits 1 (no process)**, and one BACK reaches the launcher. See "Crash and departure" below. | `13-crash/*` |

## Decisions the recordings force

### The dump
- The read path is `adb -s S exec-out uiautomator dump /dev/tty`. Strip the trailing line with the pattern
  `^UI hier\w* dumped to: /dev/tty` (the spelling of the word between "UI" and "dumped" has been wrong in AOSP for
  years and may be corrected in a later release, so it is matched loosely). An XML document is the text up to and
  including the last `</hierarchy>`. Anything else (an `ERROR:` line, an empty reply, `Killed`, a null-root message)
  is a failed dump: the idle error becomes `not_settled`, the others `unreadable`.
- The dumps in the recording are 0.5 KB to 13 KB. The 5 MB, 5000-node and depth-200 limits of T028 stay.
- A dump started straight after a crash can fail with `Timeout while connecting UiAutomation` (seen in the crash
  log). The wrapper treats it as a failed dump, never as an empty screen.

### Button (corrects `research.md` section 5, "Compose merging")
A tagged `Button { Text("موافق") }` dumps as three nodes: a clickable `android.view.View` carrying the tag
(`resource-id="btn_ok"`, `text=""`), and inside it a `android.widget.TextView` with the label (`text="موافق"`, no id)
and an `android.widget.Button` with no text and no id. So:
- the **press target** is the tagged clickable node (its bounds), and an `id` find resolves to it;
- its **name for the gate** is not its own text: when a clickable node has an empty `text` and `content-desc`, its name
  is the joined text of its descendants (in dump order), and its **role is `button`** because it is clickable (a
  descendant of class `android.widget.Button` agrees);
- a tagged `Text` (`TextView`) and a tagged value in a `Row` are leaf nodes with their own `text`;
- a text field is an `EditText` whose own `text` is the typed value; its **label is a separate `TextView` before it**
  when the app draws it as a sibling (the demo app does), or a child node when the app uses a `label` parameter.
The demo app's screens already follow this (labels are siblings placed before their fields and values).

### Starting and restarting the app
Meyar starts and restarts the app only by deep link, `am start -W -a android.intent.action.VIEW -d URI PKG`, with
`am force-stop PKG` before a restart. The `MAIN`/`LAUNCHER` form is removed from the contract. A journey always begins
with `open`, so there is always a link; a run with no journey needs none.

### Time cap and step limits (corrects `research.md` section 13)
Measured costs: dump 2.0 s, a settle check 4.5 s (two dumps and a gap), a screenshot 0.3 s, an app start 1.4 s,
`dumpsys window displays` not measured separately (taken as 0.5 s as estimated). A step costs about a settle after
its input (4.5 s) plus a lookup dump (2.0 s) plus a foreground check, about 8 s; a lookup that has to scroll
adds a swipe and a settle for each of up to four swipes (about 5 s each). The estimate for the four first-release
journeys (about 8 steps each, the contact-forms journey with 7 typed values and a clear each) is **7 to 12 minutes**,
which does not fit the 10-minute default with room. Decisions:
1. **The Android default time cap is 15 minutes** (range 1 to 120 unchanged); the per-step limit is **30 seconds**
   (20 s would cut a lookup that scrolls).
2. **A settle check returns the snapshot it took last**, and the lookup that follows uses it instead of dumping again
   (saves one dump, 2 s, per step). A snapshot is still never older than the last input (S2).
3. The `full` proof does not run the four journeys for every bug five times: a bug's case runs only the journeys that
   reach its rule (see `plan.md`), and SC-001's five repeats are made of those. Measured costs make the whole
   five-repeat matrix over the 120-minute job cap otherwise.

### Direction
The reading by order works as designed: among the leaf nodes under the mapped container, take two that are side by side
(overlapping vertically), compare their `bounds` left edges in dump order. The demo app's `home_list` rows
(product name first, price second) and `order_summary` rows (label first, value second) are such rows.

### Crash and departure
- **Departure** (the foreground package is not the app): the app's process is still alive. Meyar presses Back up to
  three times, then restarts by deep link, as planned.
- **Crash**: the foreground package is not the app (a launcher or whatever was below) **and the app has no process**.
  The check is `adb shell pidof PKG` (a read-only command, **added to the allowlist** as a read fact; exit 1 and no
  output means no process). There is no dialog to read. A crash is a failed step (`step_failed`, "the app stopped"),
  the app is started again for the next journey and the report says so; a departure is a refused step.
- The second recording adds `pidof PKG` after a departure to Settings, so both sides are on record.

### Names
- Toolchain: `platforms;android-37.1` (what the demo app compiles against), `system-images;android-36;google_apis;x86_64`.
- Package of the demo app `dev.meyar.demo.store`; launcher-less spike `dev.meyar.demo.store/.SpikeActivity`.
- Cleartext: the form above, in the **debug** source set only.

## What stays open
- Fact 5, the app's own `mCurrentFocus`/`mFocusedApp` line, and the `pidof` of a surviving app: the second recording
  (T092), after the recorder starts the spike by deep link instead of the launcher.
- Fact 11 on the project's own server: install the SDK there and join the user to group `kvm`, if the owner wants local runs.
- Whether a Compose `LazyColumn` shows only its visible items (it is `scrollable="true"` by design; the demo app does
  not use one, so the first release does not depend on it).
