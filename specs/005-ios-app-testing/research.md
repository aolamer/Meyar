# Research: iOS app testing

**Date**: 2026-12-07 | **Spec**: [spec.md](spec.md) | **Builds on**: `specs/003-android-app-testing/research.md`

## How to read this page

This server is Linux, so **nothing here was run on a Mac**. Every fact about Apple's tools comes from Apple's
documentation or from the projects named, read on 2026-12-07 by two research agents that cite their pages. The
constitution asks for the date checked; it is the date above. A fact that rests on absence from a list (for example
"simctl has no tap command") or on a third-party source is marked **documented, not executed**, and each one that
the design leans on is a numbered fact in section 16 that the first task confirms on a real Simulator before any
code depends on it. The repository's own code facts (the `Surface` seam, the `Adb` sink, the report code) were read
in this repository on the same day.

Each section gives: **Decision**, **Rationale**, **Alternatives rejected**.

## 1. What Apple's tools can and cannot do

**State of the tools (read 2026-12-07)**: Xcode 27.2 is the latest release (build 27B52, 2026-10-29); Xcode 27.3 is
in beta. Xcode 27 needs macOS Tahoe 26.6 or later. Xcode 27 **replaced Simulator.app with Device Hub**; `xcrun simctl`
remains and gained `reboot`. (xcodereleases.com; developer.apple.com/support/xcode; the Xcode 27 release notes.)

**Decision**: use `xcrun simctl` for what it does, and put everything it cannot do into the helper (section 2).

| What | `simctl` | Source |
|---|---|---|
| List, boot state | `list devices -j`, `bootstatus` | Appium's simctl wrapper (appium-ios, Apache-2.0) |
| Launch, terminate, install, uninstall | `launch`, `terminate`, `install`, `uninstall` | same |
| Open a link | `openurl <udid> <url>` (the system routes by scheme; it takes **no bundle identifier**) | same |
| Picture | `io <udid> screenshot` (`--type png`) | sarunw.com (2019, Xcode version not stated) |
| Read the text size | `ui <udid> content_size` with no value prints the current name | appium-ios `ui.ts`; confirmed on Xcode 27 / iOS 27.1 by agent-device PR 2723 (2026-09-21) |
| Read the appearance | `ui <udid> appearance` with no value prints `light` or `dark` | appium-ios `ui.ts` |
| Read the language | `spawn <udid> defaults read NSGlobalDomain AppleLanguages` (and `AppleLocale`) | third-party page; Apple calls `AppleLanguages` "an implementation detail" |
| Installed app facts | `appinfo`, `listapps`, `get_app_container` | the Xcode 13 subcommand list; output format not read |
| Tap, swipe, type, dump the accessibility tree, name the foreground app | **none found** | absence from the Xcode 13 list, the wrapped 36 subcommands and the Xcode 27 release notes |

Two cautions recorded: `simctl ui … content_size <bad value>` **exits 0**, so Meyar validates every value itself
(it only ever reads); and the iOS 26.1 Simulator had a wrong `Locale.preferredLanguages` order, fixed in 26.2, so
the language reading is by `AppleLanguages`, first entry, and the report states the runtime.

**Per-app language** (the iOS setting that gives one app a language other than the system's) **cannot be read from
outside the app**: no source was found. See "Spec changes" in plan.md (change 1).

**Alternatives rejected**: relying on `simctl` alone for pressing and reading (cannot: no command), and on
`devicectl` (it is for physical devices, which Meyar never touches, FR-073).

## 2. The helper: how Meyar reads and presses

**Decision**: write **one small XCUITest runner of our own**, `helper-ios/` (Swift, MIT, source only), built from the
repository's source on the developer's Mac. It is the pattern used by Appium's WebDriverAgent, Maestro and
agent-device: a UI-test bundle with one never-ending test that starts an HTTP server inside the Simulator on
127.0.0.1; the host sends it small JSON requests. Public Apple API only (`XCUIApplication`, `XCUIElementSnapshot`,
`XCUICoordinate`). The owner allowed one helper on 2026-12-07 (spec FR-075).

What the runner does, and nothing else (the full allowlist is `contracts/helper-protocol.md`):

- Reads the **app under test only**: `XCUIApplication(bundleIdentifier:)`, where the identifier is fixed when the
  runner starts. No request can name another app. A request is never given a bundle identifier.
- Reports a snapshot of the app's accessibility tree, the app's state, whether a system alert or sheet is showing
  (a query of `com.apple.springboard`, which agent-device's MIT runner also does), and the screen's size and scale.
- Presses a point, types digits, clears a field, swipes, and brings the app to the front with `activate()` (which
  does not restart it; `launch()` would).
- Refuses (it can only refuse, never decide to act): any request without the run's token; any press while the app is
  not in front or a system modal is showing; any text that is not `[0-9+]{1,20}`; any point outside the app's frame.

**Why this passes FR-075** ("no judgement of its own"): every decision to press is made on the Mac by the safety
layer; the runner's own refusals only narrow what it will do.

**Delivery** (the licence reading below drives this):

- **Source only.** The Apple SDKs licence prohibits redistributing Apple Software and is unclear about publishing a
  built simulator bundle; GitHub says you "may only access and use GitHub Actions to develop and test your
  application(s)". So the repository and the npm package ship the runner's **source**, and **the developer's Mac builds
  it** (`xcodebuild build-for-testing … CODE_SIGNING_ALLOWED=NO`) the first time, caches the result by helper version
  and Xcode version under a Meyar folder in the user's cache directory, and reuses it. CI never uploads a built
  `.app` or `.xctest` as an artifact.
- **A committed project, generated by a tool, not written by hand.** A `.xcodeproj` written blind from Linux is the
  riskiest file in the feature (Xcode 27.2 refuses some structures, per XcodeGen's changelog). So `helper-ios/project.yml`
  (XcodeGen 2.49.0, MIT) describes the runner, the macOS CI job generates `helper-ios/MeyarHelper.xcodeproj` and a check
  fails if the committed copy differs from a fresh generation. Developers therefore need **Xcode only**, not XcodeGen.
  The demo app's project is generated in CI each time and not committed (section 12).
- **First-run cost**: building the runner takes minutes (not measured; spike fact F5). It has its own time cap, 10
  minutes, separate from the run's cap, stated in the message, and the build happens before anything is pressed.
- **Meyar starts the runner with the `.xctestrun` that Xcode wrote at build time, as it is**, and passes the port, the
  token and the bundle identifier as `TEST_RUNNER_MEYAR_PORT`, `TEST_RUNNER_MEYAR_TOKEN` and `TEST_RUNNER_MEYAR_APP`
  environment variables of the one `xcodebuild test-without-building` process, which Xcode hands to the runner without the
  prefix. No template and no plist library are needed (spike F5: a hand-made template lacks about thirty keys Xcode needs).
- **Removal**: at the end of a run Meyar uninstalls the runner's own bundle identifier (the sink refuses any other
  uninstall), so the Simulator is left as found.

**Alternatives rejected**:

| Option | Why not |
|---|---|
| Appium WebDriverAgent (BSD in `LICENSE`, Apache-2.0 in `package.json`, moved to `appium/appium-ios`, version 17.2.1) | Big, with routes for installing and terminating apps and arbitrary commands; a larger surface than "only what the safety layer allowed". Its licence text disagrees with itself. Appium's own flow is the model, not the code |
| Meta `idb` (MIT, active, v1.8.0 2026-11-30) | Private frameworks, which break on OS updates (Maestro dropped it for that reason); a Python and Homebrew install; open issues about empty trees after `idb ui quiet`. It reads without installing anything in the Simulator, which is why it stays **a possible read-only fallback** for a later spec, not part of this one. The owner chose a helper of our own |
| agent-device (MIT) | A whole product; its runner is a good reference for HTTP and SpringBoard detection, which we read, not depend on |
| AXe | GPL-3.0 after v2.0.4: incompatible with MIT |
| A prebuilt runner shipped as a release asset | Redistributing a built Apple-SDK bundle: unclear under the Xcode agreement |
| Asking developers to install XcodeGen | Another install for every user; the committed generated project avoids it |

## 3. The one sink

**Decision**: `ios/sim.ts` exports a typed `Sim` interface and is **the only module in `ios/` that starts a process or
opens a socket**. It starts exactly two programs (`xcrun` for `simctl`, and `xcodebuild`) with argument lists, never
through a shell, each with its own timeout, and talks to the helper over loopback with the run's token. It exposes the
operations of `contracts/surface-and-simulator.md` §3 and nothing else: no raw command, no `install`, no
`privacy`, `keychain`, `push`, `erase`, `ui … <value>` (set), `status_bar`, `location`, `addmedia`, no `boot` (the
developer starts the Simulator, as for the emulator), and no way to name a bundle identifier other than the app's or
the runner's. A test lists the operations and fails on a new one (the allowlist test, as `android-allowlist.test.ts`).

**Rationale**: it keeps the property that made Android safe to review: one file to read to know everything Meyar can do
to a device.

**Alternatives rejected**: calling `simctl` from several modules (cannot be reviewed); a general `run(args)` method
(an unreviewable door).

## 4. Safety on iOS: four layers, as on Android

(Constitution I and II. Android's equivalent is research 7 of spec 003.)

1. **At load (data)**: a map slot or `open` target is accepted only if its scheme is one the developer declared in
   `ios.url_schemes`. `http`, `https`, `tel`, `sms`, `mailto`, `itms-apps`, `maps`, `facetime`, `prefs`, `app-settings`
   and every universal link are refused before the Simulator is touched, even if declared. **Why stricter than
   Android:** `simctl openurl` names no app, so the system alone decides who handles a link; only a scheme that belongs
   to the app is known to land in it. Universal links are therefore out of scope for the first release and the
   documentation says so.
2. **The gate (decision)**: the unchanged `ActionGate`, `intentAllows`, `PhaseController` and word lists run on
   `ElementFacts` built from the iOS elements. Default is refuse. No verb pays or orders.
3. **The guard (state)**, `ios/guard.ts`: before every press and after every step that did something, the surface asks the
   helper for `state`. It stops a press, and records a departure or a wall, unless **all** of these hold: the app's
   state is `runningForeground`; no system modal is reported; the reading is fresh. A reading that cannot be had
   **refuses** (Principle I: when unclear, do not act). Mapping: app not running = crash (a `Departure` with
   `crashed`), app not in front = departure, a system modal = wall (`system_window`), as Android's windows are. The
   guard needs **no name for the app in front**: it is enough that ours is not.
4. **The sink (capability)**: the allowlist of section 3 and the helper's own refusals.

**S12 (new invariant)**: a tap carries the element the gate approved, as `expect: { type, identifier, label }` taken from the
snapshot the decision was made on, and the helper refuses it when the element at the point is another one. The gate
decides on one snapshot; if an animation or a late load moved a different element (in the worst case the place-order
button) under that point before the tap, the tap is refused and the step ends as `stale`. Android has the same shape and no
such check (it taps a coordinate); iOS adds it because it costs one comparison in the helper and Principle I is
non-negotiable.

**S9 (new invariant, after S1 to S8 of spec 003)**: after any `open`, the surface verifies, by the guard, that the app
is in front; if not, it records a departure and brings the app back with `activate` (or `launch` of the app's own
identifier if the helper is gone), and the journey ends with the step refused. This covers a scheme that lands in
another app.

**What the guard cannot see** (documented, not executed): iOS 27 changed so that a permission alert **no longer
deactivates the app** (`scenePhase` stays `.active`; Apple forum thread 855678, November 2026, no Apple reply), so
`state` alone is not enough, which is why the SpringBoard query for alerts and sheets is part of the guard. Which
process owns the Apple Pay sheet, the share sheet and the Face ID prompt is **not confirmed** (facts F9, F10, F11). The
demo app's traps are what prove each one is seen. A system-drawn window that neither the app's state nor SpringBoard
reports would let a coordinate press land on it; the mitigation is the helper's own hittability check before a press
and the trap tests, and it is the largest open risk (section 17, R1).

**Payment** and **walls** use the shared detection on iOS facts (Android's `payment.ts` and `walls.ts`), with the
system-window source replaced by the guard's modal flag.

## 5. Reading the screen: an adapter into the existing node model

**Decision**: `ios/tree.ts` translates the helper's snapshot into the **existing** `ScreenNode` and `Snapshot`
types and Android's pure modules (facts, find, outline, payment, walls, direction, scroll, settle, the word lists)
are reused unchanged. iOS adds files and edits **no behaviour** of any Android or web file; the only Android edit
is one behaviour-preserving change, in `android/screen.ts`, listed in plan.md (structure of the project).

Translation (every field is plain text or a number; nothing the app wrote is interpreted):

| `ScreenNode` | From the helper's element |
|---|---|
| `resourceId` | the accessibility identifier |
| `text` | the value for a text field that is not secure; else the label |
| `contentDesc` | the label |
| `hint` | the placeholder value |
| `className` | a fixed Android-style name chosen from the element type (table below), because `roleOf` reads it |
| `package` | the app's bundle identifier for the app's elements |
| `bounds` | the frame in points times the screen's scale, rounded: **pixels**, so highlighting on a picture lines up |
| `clickable` | true for button, link, cell, switch, toggle, checkbox, radio, segmented control element types, and for any element reported hittable with a button trait |
| `checkable`, `checked` | switch, toggle, checkbox, radio; `checked` when the value is `1` or `on` |
| `enabled`, `focused`, `selected` | the element's own |
| `password` | a secure text field |
| `scrollable` | scroll view, table, collection view |
| `order`, `depth`, `parent`, `children`, `drawingOrder` | from the tree, in reading order |

| iOS element type | `className` given |
|---|---|
| text field, search field, text view | `android.widget.EditText` |
| secure text field | `android.widget.EditText` with `password` true |
| button, link | `android.widget.Button` |
| switch, toggle | `android.widget.Switch` |
| check box | `android.widget.CheckBox` |
| radio button | `android.widget.RadioButton` |
| static text | `android.widget.TextView` |
| image | `android.widget.ImageView` |
| scroll view, table, collection view | `android.widget.ScrollView` |
| everything else | `android.view.View` |

**Rationale**: SC-006 (web and Android unchanged) holds by construction, because no Android behaviour is touched; the
about a dozen Android modules that carry the safety and the readings are used, not copied (Principle V: one engine, safety
exists once); and the work is the adapter and its table. The table is one place, with one test.

**Cost, recorded in Complexity Tracking**: iOS borrows Android's class vocabulary, so the code reads oddly. Moving the
shared modules into a neutral `native/` directory would edit about a dozen Android files while the only emulator proof
runs in CI; it is a separate, mechanical change that a later spec can make with the iOS proof behind it.

**Facts the demo app has to confirm** (F7, F8 in section 16): that a SwiftUI container with an identifier and
`.accessibilityElement(children: .contain)` is an element with its own frame; that a label and its value in one row
come out as two elements in reading order for right-to-left; that depth stays under the cap (Appium notes XCTest cannot
return elements at depth 63 or more and caps at 50 by default). The helper reports `truncated: true` when it hit a cap,
and a truncated tree is `unreadable` (could not test), never a smaller tree that passes.

**Web views** inside an app are exposed by XCTest only through limited ARIA; whatever is missing ends as could not
test (spec edge case). **Settle** is reused after a one-line widening: `settle` takes any `{ take(): Promise<Snapshot> }`
and treats an error flagged `retryable` as "the screen is changing".

## 6. Pressing, typing, leaving a field

**Decision**: `press` is a tap at a point in the snapshot (points = pixels / scale); `fill` is a tap into the field
followed by typing digits; `clear` types delete keys (`length + 2`); `scroll` is a swipe from 70% to 30% of the largest
scrolling element's height, inside the app's frame, never over the keyboard (as Android). The helper refuses a point
outside the app's frame and any press while the guard's conditions fail. A `Handle` belongs to one snapshot (S2): a
press with an older snapshot id is refused.

**`enter` is never sent** (S8): `IosSurface.enter` throws.

**Leaving a field** has no Tab on a software keyboard. The options, in the order the spike (fact F12) tries them:
`typeKey(.tab)` if the Simulator takes it; else a tap on a non-interactive part of the app (a static text that is not
inside anything pressable, chosen by the helper and still checked by the guard). If neither works, `rejected` is
**unavailable** and the rules that need it end as could not test (never a failure). The demo app validates on change,
so its proof does not depend on this.

**Digits only.** `typeText` carries `[0-9+]` only (the helper refuses anything else), so Arabic street, district and
city are not typed on iOS in the first release, as on Android (spec Assumptions).

## 7. Device selection: the Simulator only

**Decision**: the developer boots a Simulator (it can be headless: `simctl boot`; no Device Hub or window is needed).
Meyar reads `simctl list devices -j`, keeps devices that are booted, and:

- one booted and none named: use it; several and none named: refuse and list them (FR-074); `ios.udid` or `--udid`
  names one, and the name must **match the form of a Simulator's identifier** (a UUID, `8-4-4-4-12` hexadecimal; a
  physical device's identifier has another form) **and appear in `simctl`'s list**; anything else is refused with the
  physical-device message (FR-073). Because `simctl` lists only Simulators and Meyar calls neither `devicectl` nor any
  tool for physical devices, a phone cannot be driven even if one is connected.
- `xcrun` or Xcode missing, the licence not accepted, or macOS not the host: refuse before anything else, naming
  what to do (`contracts/config-and-cli.md` §4).

**The first `simctl` call can be slow** on a fresh macOS runner (the runner-images issue 15247 measured up to 153 s on
`macos-15` and 66 s on `macos-26`, medians 34 s and 7 s). So the first call has a 240-second timeout, the CI job warms it
before the run, and the message on a timeout says so.

## 8. Environment readings and personas

**Readings** for the report and the persona check (all read-only, all on the Mac, none by the helper):

| Reading | How | If it cannot be read |
|---|---|---|
| Device model, iOS version | `list devices -j` (device name, runtime identifier) | refuse to start |
| Screen size (pixels and points), scale | the PNG's size in pixels; the helper's screen size in points, whose ratio is the scale | the report says unknown; a persona refuses |
| Language | `defaults read NSGlobalDomain AppleLanguages`, first entry (`AppleLocale` as a second reading) | `unknown`; a persona refuses |
| Text size | `ui <udid> content_size` (validated against the 12 names) | `unknown`; a persona refuses |
| Appearance | `ui <udid> appearance` (`light` or `dark`) | `unknown`; a persona refuses |
| App version | `appinfo` or `listapps` for the app's bundle identifier (format to be confirmed, fact F6) | `unknown`, never a refusal |
| Per-app language | **not readable** | the report says so |

**Text-size table (FR-045)**, chosen so that the iOS size ratio matches the Android factor the persona already uses
(small 0.85, normal 1.0, large 1.15, largest 1.3), using Apple's body point sizes (default `large` = 17 pt):

| Persona | iOS category (the value `simctl` prints) | Body pt | Ratio to default | Android factor it matches |
|---|---|---|---|---|
| small | `small` | 15 | 0.88 | 0.85 |
| normal | `large` (the default) | 17 | 1.00 | 1.00 |
| large | `extra-large` | 19 | 1.12 | 1.15 |
| largest | `extra-extra-extra-large` | 23 | 1.35 | 1.30 |

The five accessibility categories (28 pt and above) are **outside the table**: a Simulator set to one is a
difference, never matched by approximation. (A research agent suggested mapping *largest* to the biggest accessibility
size, 53 pt, a ratio of 3.1; that tests something other than what the persona means, so it is rejected.) An app that
uses fixed point sizes does not follow the setting; the report says so, as the web run does for fixed pixel sizes.

**Persona screens (table, to be confirmed by F17)**. The persona presets (`phone-small` 720×1280, `phone` 1080×2400, `tablet`
1600×2560 physical pixels) are the Android emulator's sizes, and **no iPhone or iPad Simulator has any of them** (an iPhone 17 is
1206×2622), so comparing pixels would refuse every preset persona on every Simulator. On iOS the screen is compared **in
points and scale**, by one fixed table as the text size is (FR-045), and the documentation prints it:

| Persona `screen` | Points (width × height) and scale | The Simulator it is | Device class |
|---|---|---|---|
| `phone-small` | 375 × 667 @2 | iPhone SE (3rd generation) | phone |
| `phone` | 402 × 874 @3 | iPhone 17 (the proof device) | phone |
| `tablet` | 820 × 1180 @2 | iPad (11-inch, A16) | tablet |

A persona with an explicit screen `{ width, height, scale }` is compared with the Simulator's points and scale as they are (the
persona's CSS pixels are read as points), portrait only, equal in all three. The device class is derived from the screen (tablet
when the shorter side is 600 points or more, else phone); the persona's class and the Simulator's must be equal. A Simulator
whose screen is in no row and equals no explicit screen is a difference, never approximated. A tablet persona on an iPhone
Simulator is therefore refused naming the screen and the class.

**Persona check** (`ios/persona.ts`, mirroring `androidPersonaMismatches`): compares the screen in points and scale by the table above, the language
(first `AppleLanguages` entry starts with the persona's language), the text-size category, and the appearance; any
difference or unreadable reading stops the run before a press with `prerequisite_missing` ("could not start", exit 2),
naming each condition, what was asked, what was read. The `PersonaRecord` is the same shape; its `verified` list is
the same four conditions.

## 9. Direction and cut-off text

**Direction**: the accessibility attributes the helper can read (identifier, element type, value, placeholder, title,
label, frame, focus, enabled, selected, size classes) include **no layout direction**; neither do WebDriverAgent's 18
element attributes nor idb's keys (documented, by absence). So direction is inferred as on Android, from the order and
frames of side-by-side items under the element (`readDirection`, reused). The demo app's `ltr-layout` bug is what proves
the rule catches a wrong direction.

**Cut-off text**: a truncated label's frame is the label's own box and its value is the full string, so the tree does
not show that text is clipped (documented by absence; fact F13 records the demo app's clipped-text case to confirm). The
rule stays **not applicable** on iOS (spec FR-022), shared with Android as a later spec.

## 10. Platform data

**Decision**: `ios` joins `PLATFORMS`, the `Platform` union, the pack schema's `platforms`, the map (`ios` part with the
**same** `find` schema as Android, one definition), the config (`ios` block) and the scenario `platform` field. Rules
and templates gain one word (`contracts/rules-and-templates.md`). The map and the config contracts are
`contracts/map-ios.md` and `contracts/config-and-cli.md`.

**Config `ios` block**: `app` (a bundle identifier), `backend` (as Android), `signed_in`, `udid` (a Simulator UUID),
`url_schemes` (the custom schemes the app registers). The backend URL for the demo is `http://127.0.0.1:4100` because
a Simulator uses the Mac's network (fact F4).

## 11. Reports, the dashboard and the AI layer

About twenty places treat "not Android" as "web"; each needs an `ios` branch. They are listed in plan.md (structure of
the project). The ones that would **silently mislabel an iOS run as web** if missed are the important ones:
`dashboard/runs.ts` (`platformOf` returns web for anything not Android), `dashboard/api.ts`, `ai/project-view.ts`,
`ai/proposals.ts` (platform written only for Android), `report/junit.ts`, `report/prompt.ts`, `cli/format.ts`,
`run/types.ts` (`isAndroidReport`). The plan generalises `isAndroidReport` into `isAppReport(report)` plus a
`platformOf(report)` that returns the stated platform, and a test fails if a report with platform `ios` is shown as
`web` anywhere (SC-010). The path record and the plain picture of each screen (spec 004) are produced by the iOS
surface through the same two `Surface` methods (`screenPicture`, `pressPoint`). The AI layer is platform-neutral in what
it sends (the pictures a run saved) and needs only the label.

## 12. The demo app and the project file

**Decision**: a SwiftUI app, `fixtures/demo-ios-app/`, described by one **XcodeGen** `project.yml` and generated in CI.

**Why XcodeGen**: it is MIT, 2.49.0 was released 2026-11-25, `brew install xcodegen` installs it on a runner (it is not
preinstalled), it defines app and UI-test targets from one YAML file, and it supports project formats up to Xcode 27.
A hand-written `project.pbxproj` is high risk to write blind; SwiftPM's `.iOSApplication` product is only allowed in
Swift Playgrounds packages (an Apple engineer, forums thread 766123); Tuist needs Xcode to generate and has Swift
manifests with no full iOS app example found; Xcode 27.2's new JSON project format needs Xcode 27.2 or later and a
library at version 0.1.0. Whether `xcodegen generate` runs on Linux is not confirmed, so the file cannot be checked
here: its first check is the macOS job.

**Build**: `xcodebuild build … -sdk iphonesimulator -destination 'platform=iOS Simulator,name=…' -derivedDataPath build
CODE_SIGNING_ALLOWED=NO` (Codemagic and Appium document it). No Apple account, signing identity or provisioning
profile. Deployment target **iOS 17.0** for the app and the helper (Apple's support page lists 15 to 27 for Xcode 27;
the pre-installed runtimes are 18.5 and above, so any target at or below 18.5 runs); the proof claims only the iOS version
the job used, which the report states. The code is **written on this server without a compiler** and first compiled in
CI, so the build loop is a CI round trip: the plan keeps the app small, builds it first on its own, and has a
build-only job that runs on every push to iOS paths (section 13).

**The Apple Pay sheet** (spec FR-001, FR-062): it needs a merchant entitlement, which an unsigned build lacks. Fact F9
asks whether an ad-hoc-signed Simulator build carrying the in-app-payments entitlement can show it. If not, the demo
proves the "payment sheet drawn by the system" with the nearest system-drawn sheet and says so (plan.md, decision 4).

## 13. macOS CI, recorded screens and the fake

**Runner**: `macos-26` (arm64; Xcode 26.6 default; iOS 26.2, 26.4 and 26.5 runtimes; iPhone 17 devices) and, as a second
job, the `xcode-27` image (Xcode 27.1 default, 27.2 available; iOS 27.0 to 27.2). Standard runners are **free and unlimited
for public repositories** (GitHub docs, 2026-12-07); the free plan allows 5 concurrent macOS jobs; a job may run 6 hours.
Developers' Macs now run Xcode 27, so the proof should cover it; the `xcode-27` image has open runtime-unmount issues
(runner-images 15334, 15374). **Decision**: the spike runs `record` on both; the release claims the newest image whose
`quick` run is green five times in a row, and the other stays a non-blocking job until it is. The claim is whatever the report
states.

**Boot**: `xcrun simctl boot`, then `xcrun simctl bootstatus <udid> -b`, with a warm-up `simctl list` first (issues 12948
and 15247). Measured elsewhere: 86 s on `macos-26` (issue 15252). A boot that fails is retried once and reported as a
warning; a failure after the proof started is never retried (as `android.yml`).

**No hardware-acceleration limit** of the kind that blocks the Android emulator on macOS runners: the Simulator is a host
process. (GitHub's page says nested virtualization is unsupported on arm64 macOS; no text says the Simulator is
affected; documented, inferred, confirmed by the first green job.)

**Record mode**: as `android.yml`, a mode that captures what the Simulator reports (helper snapshots, pictures,
readings) and pushes them to a branch for the owner to read (this server cannot run a Simulator). They are committed
under `fixtures/demo-ios-app/recorded/` and replayed by **`FakeSim`** (`tests/support/fake-sim.ts`) in the routine suite
on Linux and Windows (FR-063). The routine suite never needs a Mac.

**Licence**: no built Apple-SDK bundle is uploaded as an artifact or release. Logs, JSON reports and recorded text
outputs are.

## 14. Windows and Linux

Nothing about the Simulator runs there (it ships only inside Xcode, which the Xcode agreement limits to macOS on Apple
hardware). The behaviour (FR-072, SC-009): `meyar run --platform ios` on a host that is not macOS exits with the "could
not start" code at the first check, before reading any file but the config, with the message `An iOS run needs a Mac with
Xcode. Run it on one, or in a macOS CI job.` Everything else runs as before. `ios/` is plain TypeScript and imports
nothing macOS-only, so it type-checks and its tests run everywhere.

## 15. Constitution amendment (draft, for the owner)

This is a **MAJOR** change under Governance (it extends the weakening of Principle II to iOS) and needs the owner's
approval before work lands, as in specs 003 and 004. Draft wording, not yet applied:

1. **Principle II, first bullet**, the italic exception becomes: *"For a run against an Android app or an iOS app, the
   store is the one app under test: the tool MUST press and read only that app's own screens, MUST refuse any step that
   leaves it, MUST return to it and record the event when something does, and MUST NOT use a physical device. It does not
   observe or limit the app's network traffic; the developer declares the test backend and confirms it is not production,
   and every report says so. For an iOS app the tool may use one helper of its own inside the iOS Simulator, which MUST
   carry out only what the tool's own checks on the Mac have allowed, and MUST be named in the documentation and in every
   report."*
2. **Technology and Platform Constraints**: "The tool MUST run on Windows and Linux and give the same results on the demo
   store on both" gains "for the web and for Android. A run against an iOS app needs macOS with Xcode and the iOS
   Simulator, and is proven there."
3. **Development Workflow**: "Before a release, the full demo store verification MUST pass on both Windows and Linux" gains
   "and, for a release that contains iOS support, the iOS demo verification MUST also pass on macOS" (FR-064).

Version 5.0.0 to **6.0.0** (drafted as 4.0.0 to 5.0.0, before spec 004 took 5.0.0); reason: spec 005; the owner's clarification answers of 2026-12-07. The plan's Constitution
Check treats this as a conditional pass, exactly as 003 did for 3.0.0.

## 16. The spike: facts to confirm first on a real Simulator

The first task (as 003's research 20) is a `record`-mode job on both macOS images that prints and saves the following.
**No later task starts until each one that it depends on is recorded as confirmed or corrected.** Output goes under
`specs/005-ios-app-testing/spike.md` and `fixtures/demo-ios-app/recorded/`.

| # | Fact | Why it matters |
|---|---|---|
| F1 | `xcrun simctl help` and the help of each sub-command we use, on Xcode 26.6 and 27.x: confirm there is no tap, type, dump or foreground command; record the exact flags of `io screenshot`, `ui`, `launch`, `openurl`, `spawn`, `appinfo` | the sink's allowlist (section 3) |
| F2 | the shape of `list devices -j` and of `bootstatus`; how long the first call takes | device selection, timeouts |
| F3 | `io screenshot` to a file and to standard output; the picture's pixel size on iPhone 17 | pictures, scale |
| F4 | a Simulator app reaches `http://127.0.0.1:<port>` and the Debug-only `NSAllowsLocalNetworking` is enough | backend URL |
| F5 | the runner: `build-for-testing` with `CODE_SIGNING_ALLOWED=NO`; `test-without-building -xctestrun` from a template; port and token as environment variables; a **target-less** runner that attaches to an installed app by bundle identifier (the 2019 man page says `UITargetAppPath` is required, WebDriverAgent has none); build time; start-up time; whether it survives the app being killed and relaunched | the whole helper |
| F6 | `appinfo` or `listapps` output: the app's version | report header |
| F7 | a SwiftUI container with an identifier and `.accessibilityElement(children: .contain)` appears with its own frame | the map for `order_summary`, `home_list` |
| F8 | a label and its value in one row appear as two elements, in reading order, in right-to-left | `ltr-layout` and the reads of amounts |
| F9 | whether an ad-hoc-signed Simulator build with the in-app-payments entitlement can present the Apple Pay sheet, and which process draws it | FR-062; plan decision 4 |
| F10 | for each of: the permission alert, the share sheet, the Face ID prompt, a `tel:` and a `mailto:` and an `itms-apps:` link, a Safari handoff: what the Simulator does, which process owns it, whether SpringBoard's alerts and sheets report it, what the app's state says | the guard (section 4) |
| F11 | on iOS 26 and 27, `XCUIApplication.state` while a permission alert is over the app | the guard |
| F12 | leaving a field: `typeKey(.tab)`, or a tap on a neutral element | `rejected` reads |
| F13 | the snapshot's depth and node count on the demo screens, the depth cap, the time per snapshot; the clipped-text case (is clipping visible in the tree?) | settle, `unreadable`, `arabic.clipped` |
| F14 | the exact output of `ui content_size`, `ui appearance` and `defaults read NSGlobalDomain AppleLanguages` | the persona readings |
| F15 | the time per helper request and per `simctl` call | per-step time cap, run cap |
| F16 | the runner's bundle identifier after install, and that `uninstall` of it leaves nothing | cleanup |
| F17 | `simctl list devicetypes` on both images: which of iPhone SE (3rd generation), iPhone 17 and iPad (11-inch, A16) exist, and the width, height and scale in points that the helper's `/state` reports for each | the persona screen table (section 8) |

## 17. Risks and what is not confirmed

| # | Risk | Likelihood | What holds it |
|---|---|---|---|
| R1 | A system-drawn window (Apple Pay sheet, share sheet, Face ID prompt) is on top and neither the app state nor SpringBoard reports it, so a coordinate press lands on it | medium | the helper's hittability check; the guard's default-refuse; the traps in the demo app prove each one (F9, F10); if one is not seen, its trap fails and the feature is not released |
| R2 | The runner cannot attach to an installed app without a target (F5) | medium | WebDriverAgent does it; the spike checks first; the fallback is a runner built with a placeholder target that is not the app under test, which does not change the design |
| R3 | The code is written without a compiler and first compiled in CI; every Swift error costs a CI round trip (about 10 minutes) | **certain** | a small helper and demo; a build-only job on every push; the helper and the demo are built before anything depends on them |
| R4 | Apple changes Xcode (27.3 is in beta; Device Hub replaced Simulator.app this year) | certain, over time | the report states the Xcode and iOS used; recorded outputs and the macOS job are the alarm; versions pinned in CI |
| R5 | `macos-latest` or the `xcode-27` image fails to boot or unmounts a runtime | medium | boot retried once and reported; two images; the claim follows evidence |
| R6 | The first `simctl` call takes minutes on a fresh runner | likely | warm-up step; a 240 s first-call timeout |
| R7 | The XcodeGen-generated helper project drifts from the committed one | low | a macOS check regenerates and compares |
| R8 | Per-app language cannot be read, so a persona's language is checked against the Simulator's only | certain | stated in the report and the documentation (plan.md, change 1) |
| R9 | The Apple SDKs licence does not clearly allow redistributing a built runner | unclear | source only, built on the developer's Mac; no built artifact published |

**Not confirmed** (from the research agents): the exact `simctl` help text on Xcode 27.2; whether `simctl` has any tap or
dump command (absence only); the process that owns the Apple Pay and share sheets; real free disk on a standard macOS
runner (docs say 14 GB); an official boot time; whether `xcodegen generate` works on Linux; `isHittable` from a snapshot;
WebDriverAgent's licence (BSD or Apache-2.0); Apple documentation for `simctl install` and `launch` (only third-party
and wrappers).

## Sources checked 2026-12-07

Apple: developer.apple.com/documentation/xcuiautomation (`XCUIApplication`, `XCUIElementAttributes`, `XCUICoordinate`),
/xcode-release-notes (27, 27.2, 27.3 beta 2), /support/xcode, /support/app-store, the Xcode and Apple SDKs Agreement
EA2002 (2026-06-08), /documentation/uikit/uicontentsizecategory, forums threads 766123, 769769, 837312, 855678.
Projects: appium/appium-ios (simctl wrapper, `packages/webdriveragent` 17.2.1), meta/idb v1.8.0, callstack/agent-device,
yonaskolb/XcodeGen 2.49.0, tuist, cameroncooke/AXe. GitHub: docs on runners and limits, actions/runner-images README
and issues 12948, 15247, 15252, 15334, 15374, GitHub's terms for additional products. Others: Codemagic simulator-build
guide, sarunw.com, maestro.dev (2022-12-27).
