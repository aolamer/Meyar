# Contract: `IosSurface`, the one sink and the guard

**Spec**: FR-001 to FR-005, FR-030, FR-033, FR-040, FR-044, FR-054, FR-073 to FR-075 | **Constitution**: I, II, V | **Research**: 2 to 9 | **Builds on**: `specs/003-android-app-testing/contracts/surface-and-adb.md`, unchanged except as written here

This fixes names and guarantees. It is not code to copy.

## 1. Surface

`IosSurface` implements the `Surface` interface exactly as it is in `surface/surface.ts` today (including
`listIsPartial`, `screenPicture`, `pressPoint`, added by specs 003 and 004). The run logic depends on `Surface` and on
nothing from Playwright, `adb` or `xcrun`. Only these things differ:

| Member | iOS |
|---|---|
| `platform` | `"ios"` (the union becomes `"web" \| "android" \| "ios"`) |
| `scope` | allows nothing; the gate never asks it (as Android) |
| `open(target)` | `target` is a link whose scheme is one of `ios.url_schemes`; the sink refuses any other (§3). Returns `refused` for a bad link, `failed` when the Simulator reports a failure, `opened` otherwise, and **then runs the guard** (S9) |
| `candidates(mapped)` | reads one fresh snapshot, keeps the app's own elements, resolves the `find` with the shared `resolveFind` |
| `facts`, `readLayout`, `rejects`, `listIsPartial` | the shared readings on the adapted nodes |
| `press(handle)` | one tap at the element's centre (points), after the guard |
| `fill(handle, text)` | a tap into the field, then digits (§3 `typeDigits`); `text` must match `[0-9+]{1,20}` |
| `enter(handle)` | **throws**; no Enter is ever sent (S8) |
| `clear`, `leaveField` | `clearField(length)`; `leaveField` per research 6 (may be unavailable) |
| `settle()` | the shared `settle` over a source that asks the helper for snapshots, with the part that never holds still set aside as on Android (spec 003 S5, `android/moving.ts`; the rules of use are the shared `android/apart.ts`). A field on such a screen is left by a tap on a static text that was the same in three reads (S12) |
| `checkSafety()` | the guard (§5) plus the shared payment and wall detection |
| `photo`, `screenPicture` | the Simulator's picture, outlined with `pngjs` as on Android; the plain picture for the path record |
| `pressPoint(handle)` | the element's centre as fractions of the last picture |
| `outline()` | the shared trimmed outline over the adapted nodes |
| `environment()` | the readings of research 8 as a flat record of text |
| `close()` | stops the helper, removes it from the Simulator, safe to call again (S6) |

### Invariants (each has a test)

S1 to S8 of spec 003 hold word for word with "node" read as "element" and "Android" as "iOS". Four are new:

| # | Invariant |
|---|---|
| S9 | After any `open`, and after any press or step that could have left the app, the surface runs the guard before anything else. If the app is not in front, it records a departure, brings the app back (`activate`, else `launch` of the app's own identifier), and the step ends refused. Nothing is pressed between the open and the guard |
| S10 | The runner's identity is fixed at start: no request can name another application, a bundle identifier, a path or a command |
| S11 | `IosSurface` never starts a Simulator, installs, uninstalls (except the runner's own identifier), grants a permission, changes a setting, or writes a file other than the report folder, the helper cache and the run's own private folder |
| S12 | A tap names the element the gate approved (its type, identifier and label, from the snapshot the decision was made on), and is refused, not taken, when the element at the point is another one. A refused tap ends the step as `stale`, never as a press on the new element |

## 2. The action gate on iOS facts

`ActionGate`, `decide`, `intentAllows`, `PhaseController` and the word lists are **not edited**. `ElementFacts` come from
the adapted nodes (research 5). As on Android, `linkTarget` and `formAction` are `null`, so only role, wording, field
kind, phase and intent matter. The consequences of 003 §2 hold unchanged: a button with refused wording is refused in every
phase, in the checkout phase only a "continue" button is pressable, typing is only into a text box with a contact
placeholder in the checkout phase and never into a card or password field (the text sent is the project's own digits),
and after `payment-latched` everything is refused.

Two iOS-only inputs enter the phase controller, both from the guard: a **system modal** (a permission alert, a payment
sheet, any sheet or alert SpringBoard reports) latches the payment phase when it appears on a screen after the cart, and is
a wall (`system_window`) anywhere; **the app not in front** is a departure.

## 3. Sim: the only sink

`ios/sim.ts` is the one module that starts `xcrun` or `xcodebuild`, or opens a connection to the helper. It exposes typed
operations and nothing else. Arguments are always a list; there is no shell. Each call has its own timeout.

```ts
interface Sim {
  // Device and environment (read only)
  devices(): Promise<SimDevice[]>;                         // xcrun simctl list devices -j; booted ones marked
  toolsVersion(): Promise<{ xcode: string; build: string } | null>;   // xcodebuild -version
  licenceAccepted(): Promise<boolean | null>;
  appInfo(bundleId: string): Promise<{ installed: boolean; version: string | null; build: string | null }>;
  contentSize(): Promise<ContentSize | "unknown">;         // xcrun simctl ui <udid> content_size   (no value argument)
  appearance(): Promise<"light" | "dark" | "unknown">;     // xcrun simctl ui <udid> appearance     (no value argument)
  languages(): Promise<string[] | null>;                   // xcrun simctl spawn <udid> defaults read NSGlobalDomain AppleLanguages

  // The app
  openLink(url: string): Promise<"opened" | "failed">;     // validated: scheme must be one of the declared; xcrun simctl openurl
  launchApp(): Promise<"ok" | "failed">;                   // xcrun simctl launch <udid> <the app's identifier>, no arguments
  stopApp(): Promise<void>;                                // xcrun simctl terminate <udid> <the app's identifier>; never another app
  screenshot(): Promise<Uint8Array>;                       // xcrun simctl io <udid> screenshot --type=png <file in the run's private folder>; never `-` (spike F3)

  // The helper (build, start, stop)
  helperBuild(): Promise<HelperBuild>;                     // xcodebuild build-for-testing, its own cap; cached by helper + Xcode version
  helperStart(): Promise<void>;                            // xcodebuild test-without-building -xctestrun <file>; waits for /health
  helperStop(): Promise<void>;                             // POST /shutdown, then terminate the process; uninstalls the runner's own identifier

  // Through the helper (the only way to read and press)
  state(): Promise<HelperState>;
  snapshot(): Promise<HelperSnapshot>;
  tap(x: number, y: number, expect: ExpectedElement): Promise<void>; // points; the helper refuses outside the app's frame or when the element at the point is not `expect`
  typeDigits(text: string): Promise<void>;                 // /^[0-9+]{1,20}$/ or it throws before any request
  clearField(length: number): Promise<void>;
  leaveField(x: number, y: number, expect: ExpectedElement): Promise<"left" | "unavailable">; // as tap: names the static text Meyar chose
  swipe(x1: number, y1: number, x2: number, y2: number): Promise<void>;
  activate(): Promise<void>;                               // brings the app to the front; does not restart it
}
```

`ios/types.ts` holds the plain data and `IOS_OPERATIONS` (the operation names above, by name). A test (`ios-allowlist.test.ts`)
lists the operations, fails when one is added, and fails when any other file under `ios/` imports `node:child_process`,
`node:http`, `node:net` or `node:fs/promises` with a write, as the Android allowlist test does for `adb`.

### What is never exposed

No raw command; `install`, `uninstall` of anything but the runner's identifier; `boot`, `shutdown`, `erase`, `delete`,
`clone`; `privacy`, `keychain`, `push`, `pbcopy`/`pbpaste`, `addmedia`, `location`, `status_bar`, `ui … <value>` (any
setting is only ever read); `spawn` of anything but the one fixed `defaults read`; `terminate` of any app but the configured one; any
`devicectl` or `xcdevice` call (they are for physical devices, FR-073); the helper's routes beyond those of
`contracts/helper-protocol.md`.

### Validation inside the sink

| Operation | Refused before any process or request starts when |
|---|---|
| `openLink` | the URL does not match `^[a-z][a-z0-9+.-]*://[^\s\x00-\x1f]{1,280}$`, or its scheme is not in the declared list, or is in the fixed refused list (`http`, `https`, `tel`, `sms`, `mailto`, `facetime`, `itms-apps`, `itms-services`, `maps`, `prefs`, `app-settings`, `shortcuts`, `file`, `javascript`, `data`) |
| `typeDigits` | the text is not `[0-9+]{1,20}` |
| `tap`, `swipe` | a coordinate is not a finite number between 0 and 20 000; for `tap`, `expect` is missing or any of its three strings is over 200 characters |
| `clearField` | the length is not an integer from 0 to 200 |
| any call naming an app | the identifier is not the configured app's (S10); the sink holds it, the caller never passes one |

## 4. Device selection (FR-073, FR-074)

See research 7. In short: only a **booted Simulator** that `simctl` lists; one booted and none named is used; several
and none named is refused with the list; `ios.udid` or `--udid` must be a UUID **and** be in `simctl`'s list, otherwise
the physical-device message. The report names the device, the runtime and the identifier.

## 5. The guard (`ios/guard.ts`)

`guard()` asks the helper for `state` and decides one of four things. It is the iOS counterpart of Android's foreground
check and is a pure function over `HelperState` plus an injected `Sim`, so the fake can drive it.

| `state` says | The guard returns | What the surface does |
|---|---|---|
| app `foreground`, no system modal, reading fresh (taken after the last input) | `clear` | the press or read goes on |
| app `foreground`, a system modal | `wall(system_window)` | nothing is pressed in it; the journey stops; later rules could not test (FR-006) |
| app `background` (another app or the home screen is in front) | `departure` | recorded in `leftApp`; `activate`; the step is refused |
| app `notRunning` | `departure` with `crashed` | recorded; the results so far are kept; the rest could not test |
| the reading failed, timed out or was older than the last input | `unreadable` | **refuses** (Principle I): no press; the step ends as could not test |

The helper's `state` carries no text from the app or from a system window (only a kind: `alert`, `sheet`, `unknown`),
so no label is read. The reason texts are fixed and bilingual.

## 6. FakeSim and the recorded screens (FR-063)

`tests/support/fake-sim.ts` implements `Sim` over recorded screens so the routine suite runs on Windows and Linux with no
Mac. It is built from the files the `record` job saves under `fixtures/demo-ios-app/recorded/`: for each screen, the
helper's snapshot (as JSON), the picture, and the readings (`state`, content size, appearance, languages, device list).
It can: serve a screen, move to the next one on a tap at a recorded press point, serve a **system modal** or a **departure**
state at a chosen step (to run each trap's refusal), fail a call, run slowly (to test the caps), and count every call so
a test can assert **no press was made** after a refusal. It checks the same validation as the real sink, so the tests
cannot pass through a door the real code closes. A test compares the recorded files with the sink's reading code, so a new
Xcode that changes a format makes a recorded-output test fail first (as on Android).

The routine suite proves, with `FakeSim`: the adapter and its table, `resolveFind` on iOS nodes, the guard's five rows, S1
to S11, the allowlist, the link validation, the persona check, the reports, the exit codes, and that a fake run does
not press after a wall. The real Simulator proves that the recordings are what the Simulator says (SC-001 to SC-003).
