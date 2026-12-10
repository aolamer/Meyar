# MeyarHelper

A small XCUITest runner that Meyar starts inside the iOS Simulator. It serves HTTP on the loopback
address and reads, and presses within, the one app under test. It is source only: no built binary is
committed or published. The developer's Mac builds it.

## Build

On a Mac with Xcode 26 (no Apple account or signing identity is needed):

```sh
cd helper-ios
xcodegen generate
xcodebuild build-for-testing -project MeyarHelper.xcodeproj -scheme MeyarHelper \
  -destination 'platform=iOS Simulator,name=iPhone 17' CODE_SIGNING_ALLOWED=NO
```

`xcodegen generate` is needed only when `project.yml` changes; the committed project is the same output.
Meyar runs `xcodebuild test-without-building -xctestrun` with the `.xctestrun` Xcode wrote at build time, unchanged, and
passes the port, the token, the app's bundle identifier and its declared URL schemes as `TEST_RUNNER_MEYAR_PORT`,
`TEST_RUNNER_MEYAR_TOKEN`, `TEST_RUNNER_MEYAR_APP` and `TEST_RUNNER_MEYAR_SCHEMES` in the environment of that one process (Xcode hands them to the runner without the prefix).
Every value is fixed for the life of the run.

## Environment

| Variable        | Meaning                                                                                |
| --------------- | -------------------------------------------------------------------------------------- |
| `MEYAR_PORT`    | the loopback port, chosen by Meyar                                                     |
| `MEYAR_TOKEN`   | 128 random bits, new for each run; every request must send it as `X-Meyar-Token`       |
| `MEYAR_APP`     | the bundle identifier of the app under test                                            |
| `MEYAR_SCHEMES` | the URL schemes the developer declared for the app, separated by commas (may be empty) |

## Routes

`GET /health`, `GET /state`, `GET /snapshot`, `POST /tap`, `POST /type`, `POST /clear`, `POST /swipe`,
`POST /leave-field`, `POST /activate`, `POST /open` and `POST /shutdown`. The full contract, with the refusal reasons, is
`specs/005-ios-app-testing/contracts/helper-protocol.md`.

Every press reads the app once, refuses when the app is not in front, when a system alert or sheet shows, or when the
target is not the element Meyar named, and presses nothing when it refuses. The helper sends no key but digits, `+`
and delete. If the app under test disappears while a read is running, the runner can end; Meyar then reports the helper
as unavailable and tests nothing further.

A departed or suspended app can block the Simulator's accessibility calls. The helper then answers `503` rather than
hang: `busy` when an earlier call is still unfinished (this one did not start), `late` when this one started and ran past
its deadline (it goes on and ends later; the Mac asks a read again, never a press or a link).

## What the helper never does

- It never names, launches, terminates, installs, uninstalls or reads any app other than the one in `MEYAR_APP`.
- It opens a link only of a scheme in `MEYAR_SCHEMES` that is not on its refused list (the web, the stores, the dialler,
  messages, Settings and the system's media apps: the list of `scheme.ts`, which a test compares), for the app under test
  (`POST /open`), so it never opens a link of another app that the list names. A scheme the app registers itself is the
  developer's statement. It opens it with `XCUIDevice.shared.system.open`, which raises no «Open in ...?» question:
  `simctl openurl` of a custom scheme does, and nothing may answer it.
- It never presses anything inside a system alert or sheet. It reads only the number and kind of alerts and sheets in
  SpringBoard and in the app, and refuses a press while a modal shows.
- It never sends Return, Tab or any key but digits, `+` and delete.
- It never writes a log line with a request body, a snapshot, a token, a label, a value or a typed digit.
  Its only log lines name a route and a status code. Xcode's own test record does name typed digits: Meyar keeps it in
  a private temp folder (`-resultBundlePath`) and removes it when the helper stops.
- It never reads or writes files, the pasteboard, the keychain, contacts, photos, the location or any setting.
- It never makes a network request. It answers only on `127.0.0.1`, never on any-address.
- It never decides to act. Every request must carry the token; a missing or wrong token gets `401` and nothing else.
- Bodies are at most 4 KB; a request line and headers over 8 KB are refused; one request is served at a time.
