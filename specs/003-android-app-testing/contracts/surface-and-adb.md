# Contract: the Surface seam and the one device sink

**Spec**: FR-001 to FR-005, FR-030, FR-033, FR-040, FR-073 | **Constitution**: I, II, V | **Research**: 2, 6, 7, 8, 9

This is the interface shape and the guarantees it must keep. It is not code to copy: types are shown to fix names and
meaning.

## 1. Surface

The run logic (`run/runner.ts`, `run/resolve.ts`, map check, inspect, walls) depends on `Surface` and on nothing
from Playwright or adb.

```ts
type Platform = "web" | "android";
interface Scope { allows(url: URL): boolean }          // the web's SiteScope; Android's allows nothing, and the gate never asks it
type Handle = unknown;                                  // opaque to everything outside the surface

interface Surface {
  readonly platform: Platform;
  readonly phaseController: PhaseController;          // the web's, unchanged
  readonly scope: Scope;

  begin(): Promise<void>;                              // the surface's own timeouts; called once before the first step
  open(target: string): Promise<"opened" | "refused" | "failed">;
  candidates(mapped: FoundMapElement): Promise<
    | { state: "ok"; items: Candidate[]; handleOf(index: number): Handle }
    | { state: "too_many" | "unreadable" | "not_found" }>;
  facts(handle: Handle): Promise<ElementFacts | null>;
  readLayout(handle: Handle): Promise<{ direction?: 0 | 1; overflow?: number; clipped?: number } | null>;
  press(handle: Handle): Promise<void>;
  fill(handle: Handle, text: string): Promise<void>;
  enter(handle: Handle): Promise<void>;                // the web's search submit; AndroidSurface refuses it: Enter is never sent
  clear(handle: Handle): Promise<void>;
  leaveField(handle: Handle): Promise<void>;
  rejects(handle: Handle, error: FoundMapElement | undefined): Promise<boolean | null>;   // null: cannot be read
  settle(): Promise<"settled" | "not_settled">;
  checkSafety(): Promise<{ payment: DetectionResult; wall: Wall | null; departure: Departure | null }>;
  photo(handle: Handle | null, saver: ScreenshotSaver): Promise<string | null>;           // saved, outlined
  outline(): Promise<OutlineItem[]>;
  environment(): Promise<Environment | null>;           // web: null
  close(): Promise<void>;
}
```

`WebSurface` is built from today's `BrowserSession`, `resolveElement`'s Playwright half, `locatorFacts`,
`detectPayment`, `detectWall`, the request filter and the redirect guard. It changes no behaviour.

### Invariants (each has a test)

| # | Invariant |
|---|---|
| S1 | The runner presses, types, clears and leaves a field only through a `Handle` it got from `candidates`, after `ActionGate.check` allowed that exact element. There is no other way to act. |
| S2 | On Android a `Handle` belongs to one snapshot. `press`, `fill`, `clear`, `leaveField` and `photo` refuse a handle from a snapshot older than the last input. A moved screen needs a new decision. |
| S3 | On Android `candidates` returns only nodes whose `package` is the app's. |
| S4 | `checkSafety` runs after every step that did something, before the next step. A departure or a payment latch stops further action in the scenario. |
| S5 | `settle` is called before every read that becomes a result. A value read while the screen was changing is never used: a value is used only if every node it was read from was identical in each of the dumps the settle check took. A part of the screen that never holds still (a banner that turns over, a ticker) is set aside (`moving` on the snapshot, `android/moving.ts`) when most of the screen holds still; nothing is read from it, an element that is on it or holds it is `not_settled`, and so is an absence, because the thing may be on that part. A reading of the page's layout direction (`layout`) leaves the moving leaves out and reads the rows that hold still. |
| S6 | `close` is safe to call again, and the surface releases everything it holds, as the web's does. |
| S7 | The web results for the demo store are byte-for-byte unchanged by the existence of the seam (SC-006). |
| S8 | `enter` exists for the web's search step only. `AndroidSurface.enter` throws and no code path calls it: no Enter and no D-pad centre key is ever sent to a device (research 6). |

## 2. The action gate on Android facts

`ActionGate`, `decide`, `intentAllows`, `PhaseController` and the word lists are not edited except for one thing: the
`scope` parameter takes the `Scope` interface. They receive `ElementFacts` built from the node (research 5). Because
`linkTarget` and `formAction` are `null` on Android, the only gate paths that matter are role, wording, field kind,
phase and the intent.

Consequences that must hold, whichever map is used:

- A button whose wording is a refused wording (order, pay, buy now, place order, and the Arabic equivalents of the
  word list) is refused in every phase.
- In the checkout phase, only a button with "continue" wording is pressable; any other button is refused.
- Typing is allowed only into a text box, with a contact placeholder, in the checkout phase, and never into a card or
  password field; the actual text that is sent is the project's own digits, never what the gate saw.
- After `payment-latched` everything is refused.

## 3. Adb: the only sink

`android/adb.ts` is the one module that starts the `adb` program. It exposes typed operations and nothing else.

```ts
interface Adb {
  devices(): Promise<DeviceLine[]>;
  dump(): Promise<string>;                               // exec-out uiautomator dump
  screenshot(): Promise<Uint8Array>;                     // exec-out screencap -p
  tap(x: number, y: number): Promise<void>;
  typeDigits(text: string): Promise<void>;               // /^[0-9+]{1,20}$/ or it throws
  clearField(length: number): Promise<void>;             // MOVE_END then DEL x (length + 2)
  tab(): Promise<void>;
  back(): Promise<void>;
  swipe(x1: number, y1: number, x2: number, y2: number): Promise<void>;
  openDeepLink(uri: string, pkg: string): Promise<StartResult>;   // validated, package named
  // There is no startApp: the app is started only by openDeepLink (spike.md, fact 6: the LAUNCHER form does not resolve).
  processRunning(pkg: string): Promise<boolean | null>;  // pidof PKG: exit 1 = no process (a crash), null = unreadable
  stopApp(pkg: string): Promise<void>;                   // am force-stop
  property(name: AllowedProperty): Promise<string | null>;
  displaySize(): Promise<{ width: number; height: number } | null>;
  setting(namespace: "system" | "global", name: AllowedSetting): Promise<string | null>;   // settings get
  windows(): Promise<string>;                            // dumpsys window displays
  packageInfo(pkg: string): Promise<string>;             // dumpsys package
  installed(pkg: string): Promise<boolean>;
}
```

Rules of the implementation:

- The program is started with `execFile`-style arguments, never through a shell on the host, so there is nothing to
  escape on Windows or Linux. Arguments for the device's shell are quoted by one function that is tested on its own.
- Every call passes `-s <serial>` once a device is chosen; there is no `-e` and no `-d`.
- Every call has a timeout and is killed when it expires. The exit code of `adb shell` is the device command's
  (shell protocol v2, Android 7 and later); a non-zero code is an error, except where a command is documented to
  return one.
- The `dump` call removes the trailing success line and returns XML only, or throws `not_settled` on the "could not
  get idle state" error and `unreadable` on a null root.
- `typeDigits` rejects anything outside digits and `+` and anything over 20 characters before any process starts.
- `openDeepLink` rejects a URI that does not match `^[a-z][a-z0-9+.-]*://[^\s\u0000-\u001f]{1,280}$`, any scheme in
  `intent`, `javascript`, `file`, `content`, `data`, `tel`, `sms`, `mailto`, and a package that is not the app's.

The names `property` and `setting` accept are a fixed list, and anything else throws before a process starts:
properties `ro.build.version.release`, `ro.build.version.sdk`, `persist.sys.locale`, `ro.product.locale`,
`ro.boot.qemu`, `ro.kernel.qemu`; settings `system font_scale` and `global` `window_animation_scale`,
`transition_animation_scale`, `animator_duration_scale`. All are reads.

### What is never exposed

No operation for: `install`, `install-multiple`, `uninstall`, `sideload`, `pm clear`, `pm install`, `pm uninstall`, `settings put`,
`setprop`, `wm size` or `wm density` with a value, `cmd testharness`, `emu`, `reboot`, `root`, `remount`,
`-wipe-data`, `input keyevent` with Enter or D-pad centre, `input text` with anything but digits and `+`, or a raw
shell string. Two tests keep it that way:

1. The module's exported surface is compared with a list; adding an operation fails the test until the list and this
   contract change in the same commit.
2. Every journey of the demo app is run on the fake device, and every argument list the fake receives must match one
   pattern of an allowlist of patterns written from the table in research 6.

## 4. Device selection (FR-073)

Parsing of `adb devices -l`: one line per device, serial then state then optional key-value fields; lines starting
with `*` (daemon start messages) and blank lines are skipped; `(no serial number)` is a valid but unusable serial.
The device is accepted when its state is `device`, its serial matches `^emulator-\d+$`, and the qemu property is `1`.
Meyar never selects a device by "the only one connected": a physical phone beside an emulator is ignored, and a phone
alone is a refusal. Selection is covered by tests with recorded `devices -l` outputs including a phone over USB, a phone
over Wi-Fi (`192.168.1.9:5555`), an `offline` emulator and an `unauthorized` phone.

## 5. FakeAdb (test support)

`FakeAdb` implements `Adb` from a script: a set of screens, each with its recorded dump, screenshot and `windows()`
text, and a table of transitions keyed by the node tapped, the digits typed or the deep link opened. It records every
call. It lets the routine suite run the gate, the walls, the departure and recovery logic, scroll and partial-list
handling, settle, the sink rules and complete journeys on Linux and Windows without an emulator. Its recordings are
taken from the real demo app in the spike and re-verified by the emulator job: a recorded-format test on the emulator
fails if a real output no longer parses with the same result as its recording.
