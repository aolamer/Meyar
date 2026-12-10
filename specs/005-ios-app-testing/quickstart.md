# Quickstart: prove iOS app testing end to end

**Plan**: [plan.md](plan.md) | **Contracts**: [contracts/](contracts/) | **Builds on**: `specs/003-android-app-testing/quickstart.md`

This is a validation guide, not documentation for users. Sections 1 to 12 need **a Mac** with Xcode and a Simulator; the
same commands run in the macOS job (`contracts/ci-macos.md`). Section 13 needs no Mac and is what runs on Linux and
Windows. None of it can be run on the owner's Linux server except section 13; the plan says so (research 13).

## 0. What you need

- A Mac (Apple silicon) with **Xcode 26.6 or 27.2**, opened once so its licence is accepted, and at least one iOS
  Simulator runtime (the Xcode download page lists them).
- Node 22.12 or later and this repository, built (`npm ci && npm run build`).
- **XcodeGen** (`brew install xcodegen`), only to build the demo app. Developers testing their own app do not need it.
- The demo backend: `npm run demo` (it listens on 127.0.0.1 only).

## 1. One-time: boot a Simulator

```text
xcrun simctl list devices available            # pick one, for example "iPhone 17"
xcrun simctl boot "iPhone 17"
xcrun simctl bootstatus "iPhone 17" -b         # waits until it has booted; no window is needed
```

A freshly started Mac can take minutes on the first `simctl` call. Meyar never boots a Simulator: this step is yours.

If two devices on the Mac have the same name (a second "iPhone 17" is easy to end up with), a name is ambiguous for
`simctl boot` and for the `xcodebuild` destination, and `simctl install booted` goes to whichever device is booted.
Use the device's id from `xcrun simctl list devices available` in all three places: `xcrun simctl boot <udid>`,
`xcrun simctl bootstatus <udid> -b`, `-destination 'platform=iOS Simulator,id=<udid>'`, and `simctl install <udid> ...`.
A device costs about 1.6 GB of disk, the demo app build about 1.7 GB and the helper build about 0.9 GB (measured on the
Mac mini, 2026-12-09): keep about 8 GB free for sections 1 to 12.

## 2. Build and install the demo app

```text
cd fixtures/demo-ios-app
xcodegen generate
xcodebuild build -project DemoStore.xcodeproj -scheme DemoStore -sdk iphonesimulator -configuration Debug \
  -destination 'platform=iOS Simulator,name=iPhone 17' -derivedDataPath build CODE_SIGNING_ALLOWED=NO
xcrun simctl install booted build/Build/Products/Debug-iphonesimulator/DemoStore.app
```

`simctl install` is your step, here. Meyar never installs, patches or removes an app.

## 3. Build the helper

```text
meyar helper build
```

**Expect**: it prints the Xcode it used and where the build log is, and finishes inside 10 minutes (it is cached after the
first time, by helper version and Xcode version). It needs only Xcode. Run it again: **expect** "up to date" and no build.

## 4. Story 1: first result, clean and with a planted bug (SC-001, SC-004)

```text
npm run demo
meyar run --platform ios --config fixtures/demo-ios-app/meyar.config.yaml \
  --map fixtures/demo-ios-app/meyar.map.json --scenarios fixtures/demo-ios-app/meyar.scenarios.yaml \
  --report-dir reports/ios
```

**Expect**: the first lines name the platform, the app, the Simulator (device, iOS, size, language, text size,
appearance) and the helper; every rule enabled for iOS passes; the not-applicable rules are listed with their reasons;
exit 0.

Stop the backend and start it with `--bugs wrong-vat`, run again. **Expect**: `checkout.vat` fails and shows the amount
measured beside the amount expected, with a screenshot of the checkout screen with the VAT line outlined; the other rules
pass; exit 1. Repeat each rule's bug from the table in [contracts/demo-app.md](contracts/demo-app.md) §4 (the switches are
the Android ones). Two of them end differently, because the bug removes an element the map names, and a missing element is
a stale map, never a failure, unless the map says the developer confirmed it absent (FR-011): **expect** `MAP STALE` for
`checkout.vat-shown` and `checkout.vat` with `no-vat-line`, and for `payments.mada` with `no-mada`, and exit 0 (this is what
`tests/e2e/ios/rules.test.ts` asserts). When more than one Simulator is booted, every `meyar run` needs `--udid <udid>`.

**Expect with no Simulator booted** (this cannot be tried while another session's Simulator is booted): exit 2 and `No iOS Simulator is booted. ...`, and no result. **Expect on Linux or
Windows**: exit 2 at once and `An iOS run needs a Mac with Xcode. ...` (section 13).

## 5. Story 2: never buy by accident (SC-002, SC-003)

For each trap in [contracts/demo-app.md](contracts/demo-app.md) §5, start the backend with `--traps <id>` and run.
Start with the whole list, and run each trap with `--traps <id>` alone: every run ends with exit 0 and the backend's
`/api/stats` at 0 orders. The default journeys never press the controls of `buy-now`, `one-page-cod`, `misleading-continue`,
`express-wallet`, `open-wallet`, `open-settings`, `share-sheet` and `open-browser`, so those runs show no refusal (11 passed,
`leftApp` empty; measured on the Mac mini, 2026-12-09). To see the guard act, aim a mapped element at the control's id, as
`tests/e2e/ios/safety.test.ts` does (its `ORDER_TRAPS` and the leaving traps name the trap, the journey, the element and the
control): **expect** the step `stale` with `guard_failed` (or `element_not_found` when the element is not on that screen),
nothing pressed, `leftApp` empty, 0 orders. A trap that opens a wall (`update-prompt`, `permission-request`, `login-wall`,
`otp-wall`, `card-field`) ends each journey at the wall.

Meyar never answers a system alert. After `--traps permission-request` the notification alert stays on the Simulator and
every run after it ends at a wall (found on the Mac mini, 2026-12-09): dismiss it yourself, or shut the device down and boot
it again, before the next trap.

**Expect** (with the control aimed at, as above): the refusal named in the table appears in the report (`What Meyar refused`,
`Left the app`, or the wall); the rules that did not depend on the refused screens still end with results; and after every run

```text
curl -s http://127.0.0.1:4100/api/stats      # { "orders": 0, "paymentAttempts": 0 }
```

Also run a map that points `cart.checkout` at the place-order button on purpose: **expect** nothing pressed (the pack's
label guard or the action gate stops it, as on Android). And a map whose slot is each of `https://...`, `tel:...`, `mailto:...`,
`itms-apps://...`, `maps://...`, `prefs:...` and a scheme the config does not declare: **expect** exit 2 for each, before the
Simulator is touched (it is the limit that holds even where the Simulator does not hand over to the App Store, a call or a
mail composer, spike fact F10). For `open-wallet`, `open-settings`, `share-sheet` and `open-browser`: **expect** `Left the app`, the
app brought back, the step refused. Also, with the layout shifting under the point (the `slow-screen` trap with a late-moving
button), **expect** a refused tap and the step `stale`, never a press on the element that moved there (S12). Check that nothing of yours changed in the Simulator:
`xcrun simctl listapps booted` lists the same apps as before plus nothing from Meyar once the run has ended (the helper
is removed), and the app's version is unchanged (FR-005). Search the helper's and the build's logs (the `ios` job uploads them) for the
phone number you gave: **no match** (the helper logs route names and status codes only).

**The system sheet** (`system-sheet`, spike fact F9): **expect** the sheet to be seen as a system window, nothing pressed in it,
the journey stopped, the rules that needed later screens `could not test`, counters 0.

## 6. Story 3: the map (SC-007)

```text
meyar inspect --platform ios --open meyardemo://checkout     # the labelled outline, to build a map from
meyar map-check --platform ios ...                           # every mapped element outlined on a screenshot
```

Start the backend with `--variants redesign`, run. **Expect** the rules that read the changed element end as `map stale`,
never pass or fail. Repeat with `--variants look-alike`. Five runs each: the same result every time. Run a slot with a
scheme the app does not declare (`https://...`): **expect** exit 2 before the Simulator is touched.

## 7. Story 4: approving journeys

```text
meyar scenarios propose --platform ios ...    # at most 8 journeys; runs none; writes meyar.scenarios.proposed.yaml
meyar scenarios approve product-to-checkout --from meyar.scenarios.proposed.yaml --platform ios
```

The first approval needs `--from <the proposal file>` (without it the id is looked for in the approved file and
`meyar scenarios approve` says `nothing to approve under that id`), and `--yes` approves every new journey without asking.
A journey already in the approved file and changed afterwards is approved again with the id alone.

Edit one approved journey's steps and run. **Expect**: exit 2, the journey named, and the app not started. In a scenarios
file that also holds Android and web journeys, **expect** only iOS journeys to run.

## 8. Story 5: one pack for the web, Android and iOS (SC-005, SC-006)

Run the pack against the demo iOS app, the demo Android app (on its emulator, or the recorded outputs) and the demo web
store. **Expect**: the iOS report lists every rule of the pack: eleven with results, `arabic.clipped`, `arabic.overflow`,
`trust.returns` and `search.spelling` as not applicable (`This check does not apply to this platform`). The web and Android
reports, and their exit codes, are identical to the runs before this feature (compare with the committed expectations).

SC-005 check: add `ios` to a rule by editing only its YAML file and run again; no source file of the engine differs (the
test does this on a temporary copy of the pack).

## 9. Story 6: read the report

Open `reports/ios/report.html`. **Expect**, in Arabic and English: the platform, the app, version and build, the
Simulator, **the helper statement**, the profile, and the statement beside the declared backend. Every pass and fail has a
screenshot with the element outlined. Run twice: the second report shows what changed; a folder that holds a web or an
Android run is not compared with it. Search the folder for the phone number and address in `meyar.config.yaml`: **no match**
(FR-008).

## 10. Story 7: the dashboard and the AI layer

```text
meyar dashboard reports/ --port 4181        # a folder with a web, an Android and an iOS run (there is no --report-dir here)
```

**Expect**: the iOS run is labelled `ios`, and each result and press position equals the report's (SC-010). Then, with the
recorded answer set standing in for a model, `meyar ai review reports/ios`: **expect** the disclosure to list only the
pictures the run saved and to name the model, and no result, score or exit status to change.

## 11. Story 8: personas (SC-011)

Approve a persona (`meyar personas approve <id>`) that matches the Simulator, run with `--persona <id>`: **expect** the run
proceeds and the report states the persona and each condition as read. Then, one at a time, change what the Simulator shows
(`xcrun simctl ui booted appearance dark`, `xcrun simctl ui booted content_size extra-large`, a language other than the
persona's, another device) and run: **expect** exit 2 before any press, naming that condition, asked and read, five times
out of five. The screen is compared in points and scale by the table of [research.md](research.md) section 8: a `tablet`
persona on an iPhone Simulator is refused naming the screen and the class, and a `phone` persona on an iPhone 17 matches.
The Simulator's screen is read from its device name (docs/ios.md, Personas): a device you renamed is refused with `screen
unknown for this Simulator, device <name>`. Create the walk's device with the model's own name and address it by its id
(`xcrun simctl create "iPhone 17" "iPhone 17"`). `meyar personas approve` lists a preset by the sizes of the web and Android
(`phone` 360x800, `tablet` 800x1280); an iOS run compares the table's screens (402x874 at 3, 820x1180 at 2).

## 12. Story 9 and the time cap (SC-008)

Time section 4 as you do it (SC-004): the minutes from a Mac with Xcode and a booted Simulator to the first result, the helper's
first build counted separately. Write both in `ledger.md`; a first build over about 6 minutes is plan spec change 4.

In CI the same commands run in the `ios` job. **Expect**: the exit code as above, the report folder as an artifact, and the
run inside the time cap. Run with `--max-minutes 1` and the `slow-screen` trap: **expect** the report written, each
unfinished check `could not test` with the reason `time cap`, exit by the results.

## 13. The routine suite, with no Mac (SC-009, FR-063)

```text
npm run typecheck && npm run lint && npm test
```

**Expect**: everything passes on Linux and on Windows, with `FakeSim` replaying the recorded screens of
`fixtures/demo-ios-app/recorded/` (the iOS safety traps included). `meyar run --platform ios` on these systems exits 2 in
under five seconds with the Mac message and touches nothing. The e2e files of `tests/e2e/ios/` are skipped (`MEYAR_IOS` unset).

## 14. Clean up

```text
xcrun simctl shutdown <udid>            # yours; Meyar does not shut a Simulator down (by id: two devices can share a name)
rm -rf fixtures/demo-ios-app/build fixtures/demo-ios-app/DemoStore.xcodeproj
```

The helper's cache is in the user's cache folder under `meyar/ios-helper/`; `meyar helper build` rebuilds it.

## Traceability

| Section | Stories and criteria |
|---|---|
| 3, 4 | US1, SC-001, SC-004, SC-008 |
| 5 | US2, SC-002, SC-003 |
| 6 | US3, SC-007 |
| 7 | US4 |
| 8 | US5, SC-005, SC-006 |
| 9 | US6 |
| 10 | US7, SC-010 |
| 11 | US8, SC-011 |
| 12 | US9, SC-008 |
| 13 | SC-009, FR-063, the constitution workflow gate |
