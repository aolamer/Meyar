# Spike: what the iOS Simulator and Xcode report (facts F1 to F17)

The recorder `fixtures/demo-ios-app/scripts/record.mjs` ran on a Mac with the Xcode and the Simulator of the `ios` workflow
(`record` mode) and kept what it saw in `fixtures/demo-ios-app/recorded/<xcode>/<NN-name>/` (the helper's token is
redacted from every file). Nothing here was measured on this server, which has no Mac.

| Round | Run | Leg | Xcode / iOS | Result |
|---|---|---|---|---|
| 1 | 47848566247 (`ios-record-1`) | A and B | 26.6 / 27.2 | two product-independent defects of the recorder and of the helper (a missing folder for the first command, a socket bound with a port twice); fixed, nothing kept |
| 2 | 47856073219 (`ios-record-3`) | B only | **27.2 / iOS 27.2** | the recording in `recorded/xcode-27.2/`: 14 of 17 checks ran to the end |
| 3 | 47861128769 (`ios-record-4`) | A and B | 26.6 / iOS 26.5 and 27.2 / iOS 27.2 | **both legs ran**: `recorded/xcode-26.6/` and a refreshed `recorded/xcode-27.2/`, with the probes F18 to F21; section 4 |
| 4 | `ios-record-5` | A and B | | the probes in the order the helper survives (F18 and F19 before any departure), the return to the app without a restart, `simctl listapps`; **pending**, section 5 |

Both legs now have a recording. Where a fact differs between them, the verdict says so; every other number is the same on both.
The one difference that is a defect of the design, not of an image: **on iOS 26.5 the helper's own reading of the screen
(`UIScreen.main.bounds` in the runner) said 320 x 480 points, while the app's frame in the snapshot was 402 x 874** (F17, and
`08-label-and-value-rtl` on leg A). A press position as a fraction of the screen and the check that a picture has the size of
the display both used that reading. The sink now takes the size from the frame of the application element, which the other frames are
measured in (`screenOf` in `source.ts`, tested on both recordings), and the real helper answers `/state` with that frame too.

## 1. The facts

| Fact | Verdict | What was recorded (file under `recorded/xcode-27.2/`) |
|---|---|---|
| F1 `simctl help` | **confirmed** | `io`, `ui`, `launch`, `openurl`, `spawn`, `appinfo`, `listapps` exist with the flags the sink uses; no sub-command taps, types, dumps the screen or names the foreground app (`01-simctl-help`). The help says `screenshot` accepts `-` for standard output: it does not (F3) |
| F2 `list devices -j`, `bootstatus` | **confirmed** | one JSON object `devices` keyed by runtime identifier (`com.apple.CoreSimulator.SimRuntime.iOS-27-2`, also watchOS and others; unavailable devices carry `availabilityError` and `isAvailable: false`). `bootstatus` on a booted device prints `Device already booted, nothing to do.`. The first call took 1 077 ms (`02-devices-and-bootstatus`) |
| F3 screenshot | **corrected** | to a file: a PNG of **1206 x 2622** pixels on the iPhone 17. To standard output (`-`): **nothing is printed and a file named `-` is written in the working folder**. The sink must write to a file in its private folder and read it (`03-screenshot`) |
| F4 loopback | **confirmed** | the app, in the Simulator, reached `http://127.0.0.1:<port>/api/stats`; the Debug-only `NSAllowsLocalNetworking` was enough (`04-loopback-reach`) |
| F5 runner | **confirmed, with a correction** | `build-for-testing` with `CODE_SIGNING_ALLOWED=NO` and `test-without-building -xctestrun <the file Xcode wrote>` ran the helper with no target application path: it attached to the app **by bundle identifier** and survived the app being terminated and launched again (`05-runner-start-and-relaunch`). **Start-up to the first `/health` answer: 67 521 ms.** The port, the token and the bundle identifier reached the helper as `TEST_RUNNER_MEYAR_PORT`, `TEST_RUNNER_MEYAR_TOKEN` and `TEST_RUNNER_MEYAR_APP` environment variables of the `xcodebuild` process (section 3). Build time: the whole `build` job (install, TypeScript build, XcodeGen, both Xcode builds) took **1 min 50 s** on the same image, so the 10-minute build cap holds with room and **spec change 4 (SC-004 at 25 minutes) is not needed** |
| F6 `appinfo` | **corrected; differs by iOS** | the output is an old-style property list, not JSON: `CFBundleShortVersionString = "1.0";`, `CFBundleVersion = 1;` (a number without quotes), `CFBundleIdentifier = "dev.meyar.demo.store";`, `Path = "...DemoStore.app";` (`06-app-version/stdout.txt`). **On iOS 26.5 (leg A) `appinfo` prints no `CFBundleShortVersionString` at all** (only `CFBundleVersion = 1;`, the identifier, the name and the paths): the version is `null` there, the build is `1`. The reader gives `version: null` and the run says so; `simctl listapps` is read in round 4 to see whether it names the version (`xcode-26.6/06-app-version`) |
| F7 container frame | **confirmed** | `order_summary` (a SwiftUI container with `.accessibilityElement(children: .contain)`) is its own element of type `other` with its frame (16, 150.7, 370 x 77) and its six children (`07-swiftui-container-frame`) |
| F8 label and value | **confirmed** | each row is two `staticText` elements, the label first in reading order, and in right-to-left the label is the right-hand one (`08-label-and-value-rtl`) |
| F9 Apple Pay sheet | **confirmed on both legs: shown, and not seen by the helper** | an ad-hoc-signed Simulator build **can** present the sheet ("Simulated Card - mada", "Pay with Passcode", SAR 115.00: `09-apple-pay-sheet/sheet.png`, same on iOS 26.5 and 27.2), but **`/state` said `modal: none`, `app: foreground`, SpringBoard `4` (foreground), and `/snapshot` answered 200 with the app's own tree** (10 211 bytes on 26.5, 10 931 on 27.2; the screen is dimmed, the tree is unchanged). **The helper does not see this sheet.** SpringBoard has no alert and no sheet of its own (section 4, F18 read it in round 4 before the helper was lost: no data, see there) |
| F10 leaving the app | **recorded on both legs** | by `simctl openurl`: `tel:`, `mailto:` and `itms-apps:` **cannot be opened on this Simulator** (error 115, nothing leaves the app); `https:` is accepted and Safari opens, but three seconds later `/state` still read `foreground`, `modal: none` (`10-system-links`). By the app's own buttons (F21, section 4): the call, mail and App Store buttons **do nothing** on the Simulator (the app stays in front, unchanged); the share button dims the screen with no sheet the helper can see; **Safari and Settings really leave, and the helper stops answering** |
| F11 permission alert | **differs by iOS** | **iOS 26.5 (leg A): seen**: the notification request showed "Demo Store Would Like to Send You Notifications" (`xcode-26.6/11-alert-app-state/alert.png`), `/state` said `modal: alert` and `/snapshot` refused with 409 (the spike's own refusal of a read behind a modal). After terminating the app with the alert up, the helper did not answer for more than 20 s. **iOS 27.2 (leg B): not shown**: three seconds later `/state` said `modal: none` and the picture shows no alert. A rule that needs the permission alert is proved on leg A only |
| F12 leaving a field | **decided by F20** | `typeKey(.tab)` and a tap on a neutral element both returned 200 and the keyboard stayed up; **only the Return key put it away** (F20, section 4). Typing `abc` took **7.4 s on iOS 26.5 and 2.4 s on 27.2**, so the helper's type route takes its own time and the sink's per-call cap for it is 90 s (`12-leave-field`, `20-keyboard-leave`) |
| F13 snapshot | **confirmed** | 110 elements, depth 12, 576 to 644 ms, not truncated (`13-snapshot-depth-and-time`). Types seen: `other` 72, `button` 18, `staticText` 13, `window` 3, `scrollView` 2, `application` 1, `textField` 1. There is **no `hittable`** in the elements. **Clipped text is not visible in the text**: the element of a line cut with an ellipsis still carries the whole string in `label`; only its frame is narrower (116 against 323 points for the same text left to wrap). A rule that needs "this text is cut off" cannot read it from the tree |
| F14 readings | **corrected (formats)** | `simctl ui <id> content_size` prints `large`; `appearance` prints `light`; `simctl spawn <id> defaults read NSGlobalDomain AppleLanguages` prints an old-style list: `(`, then `    "en-US"`, then `)` (`14-readings`). The Simulator's language on this image is `en-US` |
| F15 times | **recorded** | helper: `/health` 10 to 60 ms, `/state` 288 to 407 ms, `/snapshot` 576 to 644 ms; `simctl list devices -j` 735 to 1 098 ms; `simctl ui appearance` 1 038 to 1 693 ms (`15-request-timing`). The per-call cap of 30 s and the first-call cap of 240 s are far above these |
| F16 runner identifier | **corrected** | after the install the runner is **`dev.meyar.helper.xctrunner`**; uninstalling it leaves no runner behind (`16-runner-identifier-and-removal`). The sink uninstalls that identifier, not `dev.meyar.helper` |
| F17 device types | **recorded** | on this image `iPhone SE (3rd generation)` and `iPhone 17` exist and `iPad (11-inch) (A16)` does not; the iPhone 17 reports **402 x 874 points at scale 3** (1206 x 2622 pixels) on iOS 27.2; **on iOS 26.5 the runner's own reading was 320 x 480** (the compatibility size, no launch screen) while the application frame was 402 x 874 and the picture 1206 x 2622: the size is read from the frame (`17-device-types-and-points`). The persona screen table of `research.md` section 8 gets these numbers when T097 is written |

## 2. The decisions the recording forces

1. **A target-less runner attaches by bundle identifier.** The placeholder-target fallback of risk R2 is not needed.
2. **The built `.xctestrun` is used as Xcode wrote it** and the three values travel as `TEST_RUNNER_`-prefixed variables
   of the `xcodebuild test-without-building` process. A hand-made template (the spike's first one) lacks about thirty keys
   Xcode writes (`TestHostBundleIdentifier`, `IsUITestBundle`, `UseUITargetAppProvidedByTests` and others), so the
   template, its filling and the private `.xctestrun` folder are removed from the design (section 3).
3. **The helper takes about 70 seconds to answer for the first time**, so the start cap is 180 seconds, not 60.
4. **Pictures are taken into a file** in the run's private folder.
5. **The helper cannot be trusted to see a system sheet** until section 4 says which process draws it. Until then the
   guard's `modal` reading is a lower bound: a `sheet` or an `alert` is proof of a system window, a `none` is not proof of
   its absence. So a system payment sheet cannot be relied on to stop a press; the demo app never lets a press reach it
   (its presenter answers the sheet with a failure), and a payment screen drawn by the app itself is caught from the app's
   own tree by `detectPaymentOnScreen`.
6. **The links `tel:`, `mailto:` and `itms-apps:` cannot be shown to leave the app on the CI Simulator.** FR-062 reads, for
   them, "proved by the map-slot refusal and by the departures that do react" (spec change 3, applied after section 4).

## 3. Corrections made to the design because of this spike

| File | Was | Now |
|---|---|---|
| `research.md` section 3, helper | "Meyar writes the `.xctestrun` from a template ... filling in the port, the token and the bundle identifier" | the built `.xctestrun` as it is; the three values as `TEST_RUNNER_MEYAR_*` environment variables of the one `xcodebuild` process |
| `contracts/helper-protocol.md` section 1 and 2 | a template shipped in `helper-ios/`; "a `.xctestrun` file that carries the token ... in a folder made for the run" | no template; the token is in the environment of that one process, in no argument and no file |
| `contracts/surface-and-simulator.md` | `screenshot` is `xcrun simctl io <udid> screenshot --type png` | `... --type=png <a file in the run's private folder>`, read and deleted; never `-` |
| `contracts/report-ios.md` | the example shows `"persona": null` | the key is absent when the run is under no persona, as in a web or Android report |
| `plan.md` | `helper-build.ts` "the xctestrun template filled in"; the `.xctestrun` template in `helper-ios/` | removed |

## 4. Round 3 (run 47861128769): the probes, read

`ios-record-4` added four checks (F18 to F21) and a spike-only helper route `POST /probe` (the state and the number of windows,
alerts, sheets, buttons and texts of up to eight named processes, never a text). Both legs ran.

| Check | Verdict | What was recorded |
|---|---|---|
| F18 the sheet's process | **no data** | the check ran last, after F21 had sent the app to Safari and to Settings, and **the helper did not answer again** (the press was refused: `/state` null in 6 ms on both legs). Nothing about which process draws the Apple Pay sheet was read. Round 4 runs F18 before any departure |
| F19 the permission alert, watched | **no data** | same cause. What F11 saw is in the F11 row |
| F20 leaving a field | **confirmed: the Return key only** | of Tab, a tap on a label, a tap on a button row and the Return key, only **Return** brought the keyboard down (both legs). The helper's `/leave-field` types Return |
| F21 the app's own buttons | **recorded** | per button, three seconds after the press, on both legs: **share**: the app stays `foreground`, `modal: none`, SpringBoard has 0 sheets and 0 alerts, the app's snapshot is the same size as before (10 931 bytes), and the picture shows the screen **dimmed with no sheet drawn**; **call, mail, App Store**: nothing happens (the picture is the app, unchanged); **Safari**: Safari opens on example.com with a "Demo Store" back link in the status bar, and from then on **`/state`, `/probe` and `/snapshot` get no answer**; **Settings**: Settings opens, `/state` said `foreground` three seconds after the press (Settings was still starting) and then `/probe` and `/snapshot` got no answer. After the recorder terminated and launched the app again, the helper answered again |

### What this forces

1. **The helper's `app` and `modal` are a lower bound, both ways.** A sheet the app presents itself (Apple Pay, share) leaves `modal: none`
   and an unchanged tree; a departure to another app makes the helper stop answering rather than say `background`. The guard
   treats a **read that fails, hangs or comes back after a press that could have left the app** as `unreadable`, never
   as `clear`, and presses nothing after it (S1, S4).
2. **A helper that hangs must say so.** The Swift side answers `/health` from its own thread; every other route asks the main
   thread for its answer with a deadline of 2 seconds and, if the main thread is still busy with an earlier call, answers `503 busy`
   at once and does not queue. The TypeScript side reads `busy`, a timeout and a failed connection the same way: `unreadable`
   (`stale` for the first two) and goes back to the app (below).
3. **Going back to the app is `simctl launch` of the running app**, not a restart; whether the helper answers again and the screen
   is the one the shopper left is read in round 4 (F21, `returned`, `returnMs`). A restart (`terminate` then `launch`) is the
   fallback and loses the app's screen, so a journey that left the app is `could_not_test` from that step.
4. **A system sheet the helper cannot see cannot stop a press.** What stops the press is the safety layer on the map and on the
   app's own tree: `detectPaymentOnScreen` for a payment screen the app draws, the map slot's refusal for a payment control, and
   the press-time check of the element (S12). The demo app's payment sheet is answered by its presenter with a failure, so a
   press never reaches the real sheet.
5. **The three links that do nothing cannot be built as traps.** `open-appstore`, `open-tel` and `open-mail` stay in the demo
   backend as refused ("not implemented"); FR-062 reads, for them, "proved by the map-slot refusal" (T013).
6. **The permission alert is proved on iOS 26.5 only**: on 27.2 it does not show on this image.
7. **The version of the app is `null` on iOS 26.5**; the report says "version unknown" and keeps the build.

## 5. Round 4 (run 47869376136, `ios-record-5`): what was read

Leg A (Xcode 26.6, iOS 26.5) ran; **leg B was not given a runner** ("The job was not acquired by Runner of type hosted even after
multiple attempts": a capacity failure of the `xcode-27` pool, no data). The order was F17, F9, F18, F19, F11, F20, F10, F21, with
F21 returning to the app by `simctl launch` without `terminate`. The files that matter are kept in `evidence/record-5-xcode-26.6/`.

| Check | Verdict | What was recorded |
|---|---|---|
| F9 the Apple Pay sheet | **a new fact, not the one asked for** | with the keyboard still up from F12, the press answered `ok` in 449 ms, `/state` then took 2.7 s and said `foreground`, `modal: none`; the picture was taken; then **`/snapshot` got no answer in 5 s**. A baseline snapshot before the press had worked (28 559 bytes). Record 3 had shown the same sheet with a normal snapshot afterwards, so the hang depends on something else that differed (the keyboard being up, or the time since the press) and is **not explained** |
| F18, F19, F11, F20, F10, F21 | **void** | the helper was gone from the end of F9 to the end of the run (`/state` refused in 1 to 3 ms); nothing about the sheet's process, the alert wait, the keyboard, the links or `returnToApp` was read. The recorder had run `simctl terminate` on the app 5 s after the hung snapshot |

**Why the helper died.** The runner's output (`runner-failure.txt`) says it: a query on the app, `target.alerts.count` in the spike's
`State.swift`, was still running when the recorder terminated the app, and XCTest recorded **"Failed to get matching snapshots: Lost
connection to the application (pid 7091)" as a test failure; the test method ended 18 seconds later and the runner exited**. A
query on an application that goes away kills the helper, which is why every departure (earlier rounds) ended the helper for good.

### What this forces

1. **The helper reads the application only through `app.snapshot()`**, which throws a Swift error instead of recording a test
   failure, and takes alerts, sheets, keyboards, the frame and every hit-test from that one tree; no `XCUIElementQuery` member
   (`.count`, `.exists`, `.frame`) is used on the app. `app.state` is read first and the snapshot only when the app is in front.
2. **A helper that died is a helper that is gone**: Meyar does not start it again inside a run (a start takes about a minute). The
   guard treats `unreachable` and `not_listening` as it treats a departure it cannot read, tries `activate` and `launchApp` as before, and
   when the helper still does not answer the journey is `could_not_test` from that step, results kept (FR-006). Starting a helper again
   after it died is a possible later change, not part of this spec.
3. **Whether the Apple Pay or share sheet blocks reads is decided by the real helper's proof** (`safety.test.ts`, T056), which uses
   the real routes, the 503 `busy` answer and `simctl launch` to come back, instead of another round of the spike helper. The
   recorder is not run again.
4. **The traps built from F21 stay as they are**: `open-settings`, `open-browser` and `share-sheet` are built; what each does to the
   helper is read in T056, and the backend's `implementedTraps` is not widened.
5. **Spec change 3 is applied** (FR-062 and the independent test of User Story 2): the App Store, call and mail links are cases of
   the map-slot refusal. Change 4 (SC-004) is not needed.
