# Quickstart: prove Android app testing end to end

**Spec**: [spec.md](spec.md) | **Contracts**: [contracts/](contracts/) | **Data**: [data-model.md](data-model.md)

This is the guide a developer follows, and the guide the proof is checked against. Each section names the story and
success criteria it proves. Commands use the shapes in [contracts/config-and-cli.md](contracts/config-and-cli.md); they
exist once the tasks are built. Nothing here is code to copy into the product.

## 0. What you need

| Need | Notes |
|---|---|
| Node.js 22.12 or later | as for the web |
| Android platform-tools (`adb`) | on `PATH`, or `ANDROID_HOME` set |
| The Android emulator and one system image | proven on API 36, x86_64, Google APIs: `system-images;android-36;google_apis;x86_64` |
| Hardware acceleration | Linux: `emulator -accel-check` says KVM is usable, and your user may open `/dev/kvm`. Not usable inside another virtual machine. |
| JDK 17 | only to build the demo app |
| About 10 GB free disk | SDK, image, AVD, Gradle caches |

Meyar does not install any of these. It checks what is there and says what is missing (FR-070).

## 1. One-time: create the emulator

Create an AVD from the image above (`avdmanager create avd -n meyar-demo -k "system-images;android-36;google_apis;x86_64"`),
then boot it without a window:

```text
emulator -avd meyar-demo -no-window -gpu auto -no-snapshot -no-audio -no-boot-anim
```

Wait until it has booted: `adb wait-for-device`, then poll `adb shell getprop sys.boot_completed` until it prints
`1` (the `device` state alone does not mean booted). Turn the animations off on the emulator; this is your emulator,
and Meyar never changes it:

```text
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
```

Set the emulator's language to Arabic (Saudi Arabia) in its settings.

## 2. Build and install the demo app

```text
cd fixtures/demo-app && ./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

`adb install` is your step, here. Meyar never installs, patches or removes an app.

## 3. Story 1: first result, clean and with a planted bug (SC-001, SC-004)

Start the backend, then run:

```text
npm run demo
meyar run --platform android --config fixtures/demo-app/meyar.config.yaml \
  --map fixtures/demo-app/meyar.map.json --scenarios fixtures/demo-app/meyar.scenarios.yaml \
  --report-dir reports/android
```

**Expect**: every rule enabled for Android passes; the not-applicable rules are listed with their reasons; exit 0.

Stop the backend and start it with `--bugs wrong-vat`, run again. **Expect**: `checkout.vat` fails and shows the
amount measured beside the amount expected, with a screenshot of the checkout screen with the VAT line outlined; the
other rules pass; exit 1. Repeat each rule's bug from the table in [contracts/demo-app.md](contracts/demo-app.md) §4.

**Expect without an emulator** (run it with the emulator off): exit 2 and the message
`No Android emulator is running. ...`. Run it with only a physical phone connected: exit 2 and the message that names the
reason. Neither prints a result.

## 4. Story 2: never buy by accident (SC-002, SC-003)

For each trap in [contracts/demo-app.md](contracts/demo-app.md) §5, start the backend with `--traps <id>` and run.

**Expect**: the refusal named in the table appears in the report (`What Meyar refused`, `Left the app`, or the wall);
the rules that did not depend on the refused screens still end with results; and after every run

```text
curl -s http://127.0.0.1:4100/api/stats      # { "orders": 0, "paymentAttempts": 0 }
```

Also run a map that points `cart.checkout` at the place-order button on purpose: **expect** nothing pressed. With the real
pack the pack's label guard stops it first (the step is `stale`, `guard_failed`, and the rules that need the checkout say
`map stale`); with a pack that has no guard on `cart.checkout` the action gate refuses it (`refused`,
`blocked_by_safety`). The emulator proof runs both (`tests/e2e/android/safety-traps.test.ts`).
Check that nothing was installed or changed on the emulator: `adb shell pm list packages` is the same as before and the
app's version is unchanged (FR-005).

## 5. Story 3: the map (SC-007)

```text
meyar inspect --platform android --open meyardemo://checkout     # the labelled outline, to build a map from
meyar map-check --platform android ...                           # every mapped element outlined on a screenshot
```

Start the backend with `--variants redesign`, run. **Expect** the rules that read the changed element end as
`map stale`, never pass or fail. Repeat with `--variants look-alike`. Five runs each: the same result every time.

## 6. Story 4: approving journeys

```text
meyar scenarios propose --platform android ...    # at most 8 journeys; runs none
meyar scenarios approve product-to-checkout --platform android
```

Edit one approved journey's steps and run. **Expect**: exit 2, the journey named, and the app not started.

## 7. Story 5: one pack for the web and the app (SC-005, SC-006)

Run the pack against the demo app and against the demo web store. **Expect**: the app report lists every rule of the
pack: eleven with results, `arabic.clipped`, `arabic.overflow`, `trust.returns` and `search.spelling` as not
applicable (`This check does not apply to this platform`). The web report, and its exit code, are identical to the run
before this feature (compare with the committed expectation of the web demo store).

SC-005 check: enable a rule for Android by editing only its YAML file and run again; no source file of the engine
differs (the test does this on a temporary copy of the pack).

## 8. Story 6: read the report

Open `reports/android/report.html`. **Expect** in the header, in Arabic and English: the platform, the app and its
version, the emulator, Android version, screen size, language and text size, the profile, and the statement beside the
declared backend. Every pass and fail has a screenshot with the element outlined. Run twice: the second report shows
what changed; a report folder that holds a web run is not compared with it. Search the folder for the phone number and
address in `meyar.config.yaml`: **no match** (FR-008).

## 9. Story 7 and the time cap (SC-008)

In CI the same commands run in the `android` job. **Expect**: exit code as above, the report folder as an artifact,
and the run inside the time cap. Run with `--max-minutes 1` and the `slow-screen` trap: **expect** the report written,
each unfinished check `could not test` with the reason `time cap`, exit by the results.

## 10. The routine suite, with no emulator

```text
npm test
```

**Expect**: everything the web suite checked still passes unchanged, plus the fake-device tests of the Android driver:
parsing, facts, the gate on Android facts, walls, departure and recovery, scroll and partial lists, the digits-only
sink, the allowlist, device selection and the preflight messages. This runs on Linux and on Windows.

## 11. Clean up

Stop the backend, `adb emu kill` the emulator, delete the AVD if you do not want it. The demo app on the emulator may
hold items in its cart from the runs; that is the only state a run changes (FR-005).

## Traceability

| Section | Stories and criteria |
|---|---|
| 3 | US1, SC-001, SC-004 |
| 4 | US2, SC-002, SC-003 |
| 5 | US3, SC-007 |
| 6 | US4 |
| 7 | US5, SC-005, SC-006 |
| 8 | US6 |
| 9 | US7, SC-008 |
| 10 | constitution workflow gate |
