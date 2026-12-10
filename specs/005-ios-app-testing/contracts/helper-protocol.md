# Contract: the helper (what it is, what it accepts, what it never does)

**Spec**: FR-005, FR-075 | **Constitution**: I, II | **Research**: 2, 4, 6 | **Owner approval**: required before the helper is built (plan.md, decision 2)

This page is what the owner is asked to approve. It lists everything the helper is and can do, so that approval is an
informed one. Nothing here is code to copy.

## 1. What it is

| | |
|---|---|
| Name | `MeyarHelper` |
| Where | `helper-ios/` at the repository root: Swift source, `project.yml`, the generated `MeyarHelper.xcodeproj`, a short README. Copied into the npm package as `helper-ios/` by the existing asset-copy step. **Source only**: no built binary is committed, published or uploaded |
| What kind | an XCUITest bundle (a UI-test runner app plus a test bundle) with one never-ending test that serves HTTP |
| Licence | MIT, like the package. No code is copied from WebDriverAgent, agent-device or idb; they were read for the pattern |
| Built | on the developer's Mac by Meyar (`xcodebuild build-for-testing … CODE_SIGNING_ALLOWED=NO`), cached by helper version and Xcode version. No Apple account or signing identity |
| Runs | inside the Simulator the developer booted, started by `xcodebuild test-without-building -xctestrun` |
| Bundle identifier | `dev.meyar.helper` (runner: `dev.meyar.helper.xctrunner`), removed from the Simulator at the end of a run |
| Deployment target | iOS 17.0; Swift of the pinned Xcode |
| Size goal | under 650 lines of Swift in the four source files (server, routes, snapshot, state), plus the one test file that starts the server (under 40 lines, not counted), so that one person can read all of it |

## 2. What it is given at start

By environment variables of the one `xcodebuild test-without-building` process Meyar starts, which Xcode hands to the runner
with the `TEST_RUNNER_` prefix removed: `MEYAR_PORT` (a free port chosen by Meyar), `MEYAR_TOKEN` (128 random bits, new for
each run), `MEYAR_APP` (the bundle identifier of the app under test), `MEYAR_SCHEMES` (the URL schemes the developer declared for it, separated by commas; it may be empty). **These are fixed for the life of the process.** No
request can change them. The token is in no argument and in no file: the `.xctestrun` Meyar passes is the one Xcode wrote when
it built the helper, unchanged (spike F5).

## 3. The network

- Binds to `127.0.0.1` only, on `MEYAR_PORT`. Not to `0.0.0.0`, not to IPv6 any-address.
- Every request must carry `X-Meyar-Token: <MEYAR_TOKEN>` (constant-time comparison). Without it: `401` and nothing else.
- Bodies are at most 4 KB; a request line or header over 8 KB is refused; one request is served at a time.
- **It never hangs.** A departed or suspended app blocks the Simulator's accessibility calls for as long as it is away (spike F21: after the app opened Safari or Settings, `/state` and `/snapshot` got no answer until the app was brought back). Every route that needs the app waits for its answer for a fixed time (state 3 s, snapshot 18 s, a tap or swipe 8 s, opening a link 25 s, typing and clearing 175 s); when an earlier call is still unfinished, the helper answers at once `503` with `{ ok: false, reason: "busy" }` (this call did not start, so asking again is safe); when this call started and the answer is late, it answers `503` with `{ ok: false, reason: "late" }` (the work goes on and ends later, so a press or a link is never asked again). The Mac waits longer than each deadline (10 s for a tap, a leave and an activate, 7 s and the swipe's duration for a swipe, 20 s for a snapshot, 5 s for a state, 30 s for a link, the helper's deadline and 5 s for typing), so a call it reports as failed is one the helper has already answered. Only `GET /health` and `POST /shutdown` never wait for the app.
- Anything not in the table of §4 is `404`. There is no directory listing, no file route, no eval, no shell.

## 4. Routes: the whole list

| Route | Does | Reads or presses | Refuses when |
|---|---|---|---|
| `GET /health` | `{ ok: true, version, app: MEYAR_APP }` | nothing | |
| `GET /state` | the app's state (`foreground`, `background`, `notRunning`, `unknown`), whether a system alert or sheet is showing (`none`, `alert`, `sheet`, `unknown`), the screen's size in points (**the size of the application's frame**: the runner's own reading of the display said 320 x 480 on iOS 26.5, spike F17) and its scale, whether the keyboard is up | reads; asks SpringBoard only for the **number and kind** of alerts and sheets, never their text; asks the app nothing unless it is in front (`modal` is then `unknown`). A sheet the app itself presents (the Apple Pay sheet, the share sheet) is **not seen** (spike F9, F21) | |
| `GET /snapshot` | the app's tree: for each element its order, depth, parent, children, type name, identifier, label, value, placeholder, frame (points), enabled, selected, focused (the element the keyboard types into: read by the key `hasKeyboardFocus`, because `hasFocus` is the focus engine's flag and is false for a text field with the keyboard up, Mac probe 2026-12-07), secure; and `truncated` when a depth or size cap was hit. **There is no `hittable`**: asking each element is far too slow, so the Mac reads an element with none as hittable and the helper tests it at tap time. The limits are 5 000 elements and 4 MB | reads | the app is not `foreground` or a system modal shows (`409` with the state, so the Mac decides) |
| `POST /tap` `{ x, y, expect }` | taps the point (points, from the top left of the app), **only if the element at the point is the one `expect` names**: `expect` is `{ type, identifier, label }`, each at most 200 characters and cleaned the way the Mac cleans the outline, and the helper compares them with the deepest enabled element that has a frame and contains the point, in a fresh snapshot | **presses** | the app is not in front (`not_foreground`); a system modal shows (`modal`); the point is outside the app's frame (`outside`); there is no enabled element with a frame at the point (`not_hittable`); the element at the point is not the one `expect` names (`element_changed`); `expect` is missing or malformed (`bad_expect`) |
| `POST /type` `{ text }` | types the text into the focused element | **types** | the text is not `[0-9+]{1,20}`; no element has keyboard focus |
| `POST /clear` `{ length }` | types `length + 2` delete keys | **types** | `length` is not an integer 0 to 200; no focus |
| `POST /swipe` `{ x1, y1, x2, y2, ms }` | a drag from one point to another inside the app | **presses** | either point is outside the app's frame; `ms` outside 100 to 1000; the app is not in front or a modal shows |
| `POST /leave-field` | body `{x, y, expect}` as `/tap`: taps the point **only when the element there is the one named**, then waits up to a second for the keyboard to go (no key is sent: Tab never hid the keyboard and can move focus into another field, spike F20); answers `unavailable` when the keyboard is still up after a second. The helper chooses nothing: Meyar picks a static text wholly above the field whose words its guard does not refuse and that is in no button, link or cell (review of 2026-12-07, T111) | **presses** | as `/tap` (`not_foreground`, `modal`, `outside`, `not_hittable`, `element_changed`) and `400` for a missing or malformed `expect` |
| `POST /activate` | `XCUIApplication(bundleIdentifier: MEYAR_APP).activate()` | brings the app to the front; does not restart it | the app is not running (`not_running`) |
| `POST /open` `{ url }` | opens the link with `XCUIDevice.shared.system.open(url)`, and the system hands it to the app that registered the scheme. Nothing is pressed. It exists because `simctl openurl` of a custom scheme makes iOS ask «Open in "<app>"?» and nothing may answer that question (found by the first Simulator proofs, 2026-12-07; `XCUIDevice.shared.system.open` reached the screen in 0.2 s with no question, while `XCUIApplication.open` on an app the test did not launch waited for its accessibility and failed after about 90 s) | opens the app's own link | `url` is not one string of at most 300 characters with no space or control character, or its scheme is not in `MEYAR_SCHEMES` (`bad_body`); the app is not running (`not_running`); a system alert or sheet shows (`modal`) |
| `POST /shutdown` | ends the test, so the runner exits | | |

Every `POST` answers `{ ok: true }` or `{ ok: false, reason }` with a reason from one fixed list: `busy`, `late`, `not_foreground`,
`modal`, `outside`, `not_hittable`, `element_changed`, `bad_expect`, `no_focus`, `unavailable`, `not_running`, `bad_body`
(a body that is not the route's JSON gets `400`). No text from the app is echoed back anywhere except in the snapshot's
fields, which the Mac treats as untrusted app text (FR-007).

## 5. What it never does

- It never names, launches, terminates, installs, uninstalls or reads **any other app**, including SpringBoard's content.
  It reads the **count and kind** of system alerts and sheets, and nothing inside them.
- It never presses anything inside a system alert, a sheet, the keyboard's return key or a payment sheet; it has no route
  for it and refuses a press while a modal shows. The question that `simctl openurl` raises for a custom scheme is not
  answered either: a link is opened by `POST /open`, which raises no question.
- It opens only a link whose scheme the developer declared (`MEYAR_SCHEMES`), for the app under test; it never opens `https`,
  `tel`, `mailto`, a settings link or the link of another app.
- It never sends Enter or Return, Tab or any key but digits, `+` and delete.
- It never taps an element other than the one the Mac named (invariant S12 of `surface-and-simulator.md`). The Mac decided on one snapshot; if the screen moved before the tap, the
  tap is refused and the step is read again, never taken on the new element (Principle I: when it is unclear, do not act).
- It never writes a log line that holds a request body, a snapshot, a token, a label, a value or a typed digit: a line holds a route name
  and a status code, nothing else. The run's logs, which CI may upload, therefore hold no contact detail (Principle II).
  The one record the helper does not control is Xcode's own: XCTest logs an activity such as `Type '5550100' into
  the app` in the result bundle. The sink starts `xcodebuild` with `-resultBundlePath` in a private folder of the system
  temp folder and removes it when the helper stops, so it is neither in derived data nor in a report or a CI upload
  (found by the independent review of 2026-12-07, T111; `ios-sim.test.ts` pins the folder and its removal).
- It never reads or writes files, the pasteboard, the keychain, contacts, photos, the location, or any setting.
- It never makes a network request. It only answers on the loopback address.
- It never decides to press: it acts only on a request carrying the token. Its refusals only narrow what the Mac asked.

## 6. How it is tested

| Check | Where |
|---|---|
| The route table above is exactly the routes the Swift source registers (a text check over the source) | routine suite (Linux, Windows): a test reads `helper-ios/` and fails on a new route |
| No file in `helper-ios/` imports a networking, file or pasteboard API other than those on an allowlist, and no file names a bundle identifier except `MEYAR_APP`'s value, `dev.meyar.helper`, and `com.apple.springboard` in `State.swift` only (to count the system's alerts and sheets) | routine suite, same |
| The Mac-side client refuses every call the helper would refuse, so no test can pass through a door the helper closes | routine suite with `FakeSim` |
| The helper really answers as listed, refuses a request with no token, with a bad token, with a point outside the frame, with text that is not digits, with an `expect` that does not match the element at the point, and while a system alert shows; and a run that typed contact digits leaves none of them in the helper's or the build's log | macOS job: `tests/e2e/ios/helper.test.ts` |
| No `print`, `NSLog`, `os_log` or `Logger` call in `helper-ios/` takes anything but a route name and a status code | routine suite, same text check as the route table |
| It builds from the committed project, and the committed project equals a fresh XcodeGen generation | macOS job |

## 7. What the owner approves

By approving this page the owner approves: a UI-test runner of our own (this list of routes) inside the developer's
Simulator, built from source on the developer's Mac, started and removed by Meyar, with the properties of §5. Changing a
route, or adding one, is a change to this contract and needs the same approval.
