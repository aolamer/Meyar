# Tasks: Android App Testing

**Input**: Design documents from `/specs/003-android-app-testing/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/ (six files), quickstart.md

**Branch**: `003-android-app-testing` (the plan and the spec are committed on it; nothing is on `main`)

**Tests**: Included. The spec makes proof the point: every rule, trap and variant is proven on the demo app (FR-060 to FR-062, SC-001 to SC-008), and constitution principle VII requires it. Each story starts with its tests; write them first and see them fail.

**Organization**: Setup and the spike, then the foundation, then one phase per user story in priority order (P1, P1, P1, P2, P2, P2, P3), then polish, then the gate and landing, then the owner's walks. Owner tasks are marked `OWNER TASK`; an agent never does them.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel with the tasks around it (different files, no dependency on an unfinished task)
- **[Story]**: the user story the task serves (US1 to US7); setup, foundation, polish and landing tasks carry none
- A task that names `depends on Txxx` must wait for it; a task without it depends only on the phase before
- `ledger.md` is `specs/003-android-app-testing/ledger.md`, created by the first task

## Path Conventions

TypeScript ESM monorepo (`packages/checks`), unit tests beside it in `packages/checks/tests/`, end-to-end tests in `tests/e2e/`, packs in `packs/sa-commerce/`, the demo store in `fixtures/demo-store/`, the new demo app in `fixtures/demo-app/` (Gradle, not an npm workspace), workflows in `.github/workflows/`. New Android code lives in `packages/checks/src/android/` and the seam in `packages/checks/src/surface/`.

## One gate, one landing (standing rule, 2026-11-22)

Until every task an agent can do is built: **no full gate, no merge into or push to `main`, no deploy, no release.** Each task closes on its targeted tests, is committed on this branch, and the branch is pushed; `main` is merged into the branch when it moves. When the last agent task is built there is **one** gate (Phase 11), **one** landing, then the owner's walks and approvals as one list (Phase 12). A defect a walk finds is fixed in one follow-up round. An exception (a landed sha another spec needs, a production incident, "land now") is named in `ledger.md` with its reason. This feature has no deploy: it is a library, a fixture and a workflow; publishing a release needs the owner.

**Do not break the web.** The golden test (Phase 2) must stay green after every task that touches `packages/checks/src`; a web report must not change by one byte (SC-006).

---

## Phase 1: Setup and spike

**Purpose**: Decisions, dependencies, the demo app skeleton and the first emulator recording. The spike turns the unconfirmed facts of research.md section 20 into recorded outputs before any driver code relies on them.

- [X] T001 [P] Create `specs/003-android-app-testing/ledger.md`: what is built per phase, what differs from the plan and why, and the named exceptions to the one-gate rule (none yet).
- [X] T002 OWNER TASK — Answer decisions 1, 4 and 5 in `specs/003-android-app-testing/plan.md` ("Decisions that need the owner"): cut-off text not applicable on Android, the test-account photo guidance, one APK with switches. The recommended answers are written there; "go ahead" accepts them. Decisions 2 and 3 are needed only before landing (see T101).
- [X] T003 Apply the approved changes of the table "Spec changes this plan needs" in `specs/003-android-app-testing/plan.md` to `specs/003-android-app-testing/spec.md` (FR-022, User Story 5 scenario 1, Assumptions, FR-060) and to `specs/003-android-app-testing/checklists/requirements.md`; record the owner's answers in `ledger.md` (depends on T002).
- [X] T004 [P] Add `pngjs` 7.0.0 (exact version) to the `dependencies` of `packages/checks/package.json` and `@types/pngjs` (exact version) to the root `package.json` devDependencies; refresh `package-lock.json`; check that `npm ci` and `npm run build` still work and that the licence is MIT.
- [X] T005 [P] Keep the emulator proof out of the routine run: the root `vitest.config.ts` includes `tests/e2e/**`, so exclude `tests/e2e/android/**` unless `MEYAR_ANDROID=1` is set, and in that case run those files one at a time (`fileParallelism: false`; they share one emulator and one cart); add the script `test:android` (`MEYAR_ANDROID=1 vitest run tests/e2e/android`) to the root `package.json`.
- [X] T006 Scaffold the demo app as a minimal buildable spike in `fixtures/demo-app/`: `settings.gradle.kts`, `build.gradle.kts`, `gradle/libs.versions.toml`, `gradle.properties`, `app/build.gradle.kts` (AGP 9.5.3, Kotlin 2.4.21, Compose BOM 2026.12.00, compileSdk 37, targetSdk 36, minSdk 26, no Kotlin Android plugin), `app/src/main/AndroidManifest.xml`, `app/src/debug/AndroidManifest.xml` and `app/src/debug/res/xml/network_security_config.xml` (cleartext for 10.0.2.2 only), `app/src/main/kotlin/dev/meyar/demo/store/MainActivity.kt` with one tagged right-to-left Row of two texts, a tagged text field, a button, and spike toggles (force left-to-right, open Settings, crash, request a permission) driven by deep-link parameters, plus `fixtures/demo-app/.gitignore` and `fixtures/demo-app/README.md`. Generate the committed wrapper with `docker run --rm -v "$PWD":/w -w /w gradle:9.6.0-jdk17 gradle wrapper --gradle-version 9.6.0 --gradle-distribution-sha256-sum <checksum from gradle.org>` and keep `distributionSha256Sum` in `gradle/wrapper/gradle-wrapper.properties`.
- [X] T007 Write the spike recorder `fixtures/demo-app/scripts/record.mjs`: against a running emulator it runs the thirteen checks of `research.md` section 20 with raw adb (the one place raw adb is allowed: a fixture script, not the product) and writes every output to `fixtures/demo-app/recorded/` (dump XML for each dump method, `dumpsys window displays` for the app, a permission dialog, another app and after a crash, `devices -l`, properties, `am start` outputs, the direction reading with Compose in both layout directions, timings in `summary.json`, `sdkmanager --list` names).
- [X] T008 Create `.github/workflows/android.yml` (its own triggers so `.github/workflows/ci.yml` is unchanged): `workflow_dispatch` with a `mode` input (`record`, `quick`, `full`), plus `pull_request` and `push` on `main` and on `0*-*` branches limited by `paths` to `fixtures/demo-app/**`, `fixtures/demo-store/**`, `packages/checks/src/**`, `tests/e2e/android/**` and the workflow file. One job on `ubuntu-latest`: Node 22, JDK 17, Gradle (`gradle/actions/setup-gradle`, wrapper validated), GitHub's KVM udev rule, `reactivecircus/android-emulator-runner@v2` (`api-level: 36`, `target: google_apis`, `arch: x86_64`, `emulator-options: -no-window -gpu auto -no-snapshot -no-audio -no-boot-anim`), install the APK, start the demo backend, then `record` mode runs `node fixtures/demo-app/scripts/record.mjs` and pushes `fixtures/demo-app/recorded/` to a new branch `ci/android-recorded-<run id>` with the job's own token (`permissions: contents: write` on that job only, never a force-push), and the other modes run `npm run test:android`. Upload `reports/` as an artifact. Update `plan.md` and `research.md` section 16 where they say the job lives in `ci.yml`.
- [X] T009 OWNER TASK (done by the orchestrator, 2026-12-06: tag `android-record-1`, run 47661649512) — Push the branch `003-android-app-testing` and run the workflow `android` in `record` mode (Actions tab, or `gh workflow run android.yml -f mode=record`). The recorded branch is public; the agent fetches it without credentials.
- [X] T010 Fetch the recorded branch, copy its `recorded/` folder into `fixtures/demo-app/recorded/`, and write `specs/003-android-app-testing/spike.md`: for each of the thirteen facts of `research.md` section 20 say confirmed or corrected with the recorded file as evidence, and record the decisions the recordings force (the dump method, the measured time of a dump, a screenshot and a settle check and the time cap and step limits they imply, whether the direction-by-order reading works, how a crash and a departure differ, the exact image and package names, the cleartext form that works). Correct `research.md`, the contracts and `plan.md` wherever a recording disagrees. Nothing in Part B of Phase 2 starts before this task is closed.


---

## Phase 2: Foundational

**Purpose**: The seam, the platform fields and the Android driver that every story needs. Part A changes the web path and needs no emulator, so it can run beside the spike; Part B needs the spike note.

### Part A: the seam and the platform fields (no emulator needed)

- [X] T011 Before touching the web path, capture what it does today: `tests/e2e/golden-web.test.ts` runs the demo store clean and with `wrong-vat` through `runChecks` and the command line, normalises times and versions, and compares the report JSON and the exit code with the committed `tests/e2e/golden/clean.json` and `tests/e2e/golden/wrong-vat.json`. Commit the goldens produced by the unmodified code; every later task must keep this test green (SC-006).
- [X] T012 Define the seam in `packages/checks/src/surface/surface.ts`: `Platform`, `Scope`, opaque `Handle`, `Candidate`, `Surface` and the result types, exactly as in `contracts/surface-and-adb.md` section 1.
- [X] T013 Make the gate's `scope` parameter the `Scope` interface in `packages/checks/src/safety/gate.ts` (no behaviour change); `packages/checks/tests/gate.test.ts` and `packages/checks/tests/scope.test.ts` pass unchanged (depends on T012).
- [X] T014 Split `packages/checks/src/run/resolve.ts` into the pure decision (ambiguity cap, `many`, pack guards, money parsing, `count` as zero, `actions` facts check) and a candidate source taken from a `Surface`; `resolveElement` takes a `Surface`; `Resolved.locator` becomes `Resolved.handle` (depends on T012).
- [X] T015 Implement `packages/checks/src/surface/web.ts` (`WebSurface`): move the Playwright halves of `resolve.ts` (`readCandidates`, `readLayout`, `candidatesOf`), the use of `packages/checks/src/browser/elements.ts`, `browser/screenshot.ts`, `run/walls.ts` and `safety/payment-detect.ts` behind the interface, wrapping `BrowserSession`; no behaviour change (depends on T014).
- [X] T016 Make `packages/checks/src/run/runner.ts` use only `Surface` (`clickMapped`, `searchStep`, `sortStep`, `fillContactStep`, `runStep`, `observe`, `settle`) and remove its Playwright imports (depends on T015).
- [X] T017 Make `packages/checks/src/run/run.ts` take a `platform` option (default `web`) and open its surfaces through a factory; the web factory builds `WebSurface` from `createBrowserSession`; the Android factory throws "not available yet" until T039 (depends on T016).
- [X] T018 Move `packages/checks/src/map/check.ts` and `packages/checks/src/map/inspect.ts` onto `Surface` (`photo`, `outline`), keeping the web outline text and the outlined photos identical (depends on T015).
- [X] T019 Targeted check of the web path, then commit: run `tests/e2e/golden-web.test.ts` and the e2e files `slice`, `verbs`, `safety-traps`, `checkout-totals`, `vat-rules`, `rule-groups`, `report`, `map-tools` and `scenario-approval` under `tests/e2e/`, and the unit files `gate`, `scope`, `intent`, `phases`, `forms`, `readings`, `browser-elements`, `browser-screenshot`, `payment-detect`, `redirect-guard`, `request-filter` and `report` under `packages/checks/tests/`; fix any difference; no full gate yet (depends on T017 and T018).
- [X] T020 Add platforms to the engine: `packages/checks/src/pack/schema.ts` (`platforms` in `AppliesToSchema` and `toAppliesTo`, and in the "give at least one of" message), `packages/checks/src/profile.ts` (`Platform`, `AppliesTo.platforms`, optional `Profile.platform` that `normalizeProfile` leaves out for the web, `appliesTo` checks it first), `packages/checks/src/run/evaluate.ts` (platform check before the other conditions, reason `not_on_platform`), `packages/checks/src/run/types.ts` (reasons `not_on_platform`, `not_settled`, `partial_list`) and the Arabic and English reason texts in `packages/checks/src/report/text.ts` per `contracts/rules-and-templates.md` section 4 (depends on T019).
- [X] T021 [P] Tests for T020 in `packages/checks/tests/platforms.test.ts` and additions to `packages/checks/tests/pack-load.test.ts` and `packages/checks/tests/profile.test.ts`: no `platforms` means web only; a rule for `android` only is not applicable on the web and the reverse; order of conditions; the web profile JSON has no `platform` key; an invalid platform names the file and the line.
- [X] T022 Add the journey platform: `packages/checks/src/run/scenario.ts` (`platform` on a journey, the approval fingerprint covers it only for `android` so every existing web approval still verifies, `loadScenarios` takes the platform and returns only that platform's journeys, a journey on Android that uses `search` or any unavailable verb is refused before a device is touched) and `packages/checks/src/scenarios/template.ts` (`applies_to.platforms`); tests in `packages/checks/tests/scenarios.test.ts` including that the committed web approvals of `fixtures/demo-store/meyar.scenarios.yaml` and `examples/` still verify.
- [X] T023 [P] Add the `android` block to `packages/checks/src/config/schema.ts` (app id pattern, backend url and `confirmed_not_production` date, `signed_in`, `serial` as `emulator-<digits>`, strict) and load it in `packages/checks/src/config/load.ts`; tests in `packages/checks/tests/config.test.ts` (a phone's serial is rejected, an unknown key names the line, a web run ignores the block).
- [X] T024 [P] Add the `android` part to `packages/checks/src/map/schema.ts` (`slots`, `elements`, the `find` forms `id` | `text` | `role`+`name` with `after`, `error` only on field elements, the confirmed-absent form; strict; `elements` may be omitted when an `android` part is present) and `packages/checks/src/map/load.ts`; tests in `packages/checks/tests/map-android.test.ts` per `contracts/map-android.md` section 2.

### Part B: the Android driver (needs T010)

- [X] T025 Write `packages/checks/src/android/adb.ts`: the `Adb` interface of `contracts/surface-and-adb.md` section 3 and the real implementation (`execFile` with an argument list and no host shell, `-s <serial>` on every call, a timeout and kill per call, shell protocol exit codes, one tested quoting function for the device shell, the digits-only `typeDigits`, the deep-link pattern and refused schemes, the fixed property and setting lists, `dump` removing the success line and mapping the idle error to `not_settled`). Tests in `packages/checks/tests/android-adb.test.ts` against a recording stand-in for `execFile`, including Windows-style adb paths (depends on T010).
- [X] T026 [P] Write `packages/checks/tests/android-allowlist.test.ts`: the module's exported operations equal the list in `contracts/surface-and-adb.md`, none of the forbidden operations exists, and a table of argument-list patterns (written from `research.md` section 6) that the stand-in must match for every call it receives; export the matcher for reuse by T027 (depends on T025).
- [X] T027 Write the fake device: `packages/checks/tests/support/fake-adb.ts` (`FakeAdb` implements `Adb` from a screen graph: recorded dump, screenshot and `windows()` text per screen, transitions keyed by the node tapped, digits typed or deep link opened, every call recorded and checked against the allowlist matcher) and `packages/checks/tests/support/screens.ts` (loads graphs from `packages/checks/tests/fixtures/android/`); the first fixtures are small hand-written XML files in the format the spike recorded (depends on T026).
- [X] T028 Write `packages/checks/src/android/dump.ts`: a strict, bounded parser for the `uiautomator dump` XML into `ScreenNode` trees (no XML dependency; refuses more than 5 MB, depth over 200 or more than 5000 nodes; entities decoded; the active window's package and the logical order kept). Tests in `packages/checks/tests/android-dump.test.ts` with recorded dumps and hostile input: oversize, deep nesting, entity bombs, truncated XML, the `ERROR:` lines and a null root (depends on T010).
- [X] T029 Write `packages/checks/src/android/device.ts`: parse `adb devices -l`, accept only an emulator (serial `emulator-<digits>` and the qemu property `1`), select by `--serial`/`android.serial` or the single emulator, the fixed preflight messages of `contracts/config-and-cli.md` section 4 as typed errors that exit 2, and the environment readings with `unknown` for what cannot be read. Tests in `packages/checks/tests/android-device.test.ts` with recorded outputs including a phone over USB, a phone over Wi-Fi, an offline emulator, an unauthorized phone, no serial and daemon start lines (depends on T025).
- [X] T030 Write `packages/checks/src/android/facts.ts`: a `ScreenNode` to `ElementFacts` (role table of `research.md` section 5, name, visible text, value, `password` and word-based `fieldKind` from `packages/checks/src/safety/wordlists.ts`, web-only fields null or false). Tests in `packages/checks/tests/android-facts.test.ts`, including that `ActionGate` refuses an order button, a password field and a card field built from nodes, and refuses every button in the checkout phase except one worded as continue (depends on T028).
- [X] T031 Write `packages/checks/src/android/foreground.ts`: parse `dumpsys window displays` for `mCurrentFocus` and `mFocusedApp`, the guard that decides app, departure, crash or unknown (per `spike.md`), and the recovery (Back up to three times, checking each time, then start the app again); unknown focus means stop pressing. Tests in `packages/checks/tests/android-foreground.test.ts` with recorded outputs: the app, a permission dialog, Settings, a null focus, the crash signature and garbage (depends on T029).
- [X] T032 Write `packages/checks/src/android/find.ts`: resolve an Android map `find` against a snapshot as in `contracts/map-android.md` section 3 (only nodes of the app's package; `id`, `text`, `role`+`name`, `after`; more than 100 matches is ambiguous). Tests in `packages/checks/tests/android-find.test.ts` (depends on T030).
- [X] T033 Write `packages/checks/src/android/screen.ts`: settle (two dumps at least 400 ms apart with equal nodes, up to 10 s, `not_settled` otherwise), scroll (up to 4 swipes through the middle of the display, a settle after each) and partial-list detection (a scrollable list container whose dump changes after one swipe). Tests in `packages/checks/tests/android-screen.test.ts` with a fake clock (depends on T032).
- [X] T034 Write `packages/checks/src/android/walls.ts` (login from `password`, one-time code from the shared words, system window from the foreground package) and `packages/checks/src/android/payment.ts` (payment wording, secret fields and a system window in front during checkout latch the phase, reusing `wordlists.ts` and the web detector's lists). Tests in `packages/checks/tests/android-walls.test.ts` (depends on T031).
- [X] T035 [P] Write `packages/checks/src/android/direction.ts`: the direction reading from the order of side-by-side items under the mapped node (`research.md` section 10, adjusted by `spike.md`); `unreadable` when there is no such row. Tests in `packages/checks/tests/android-direction.test.ts` with recorded right-to-left and forced left-to-right dumps (depends on T028).
- [X] T036 [P] Write `packages/checks/src/android/shot.ts`: take the PNG with `screencap`, draw the 4 px #d6001c outline round `bounds` with `pngjs`, skip the photo and say so when the picture size differs from the dump's display. Tests in `packages/checks/tests/android-shot.test.ts` with a small PNG (depends on T004 and T025).
- [X] T037 Assemble `packages/checks/src/android/session.ts` (`AndroidSurface` implements `Surface`): candidates through `find.ts`, facts, `readLayout` (direction), `press` (tap the centre of `bounds`), `fill` (focus checked in a fresh dump, then `typeDigits`), `clear`, `leaveField` (Tab only), `rejects` (the mapped error element after a settle), `settle`, `checkSafety` (foreground, walls, payment), `photo`, `open` (validated deep link), `environment`, `close`; handles belong to one snapshot and older ones are refused (invariants S1 to S6 of the contract). Tests in `packages/checks/tests/android-surface.test.ts` on `FakeAdb` (depends on T030, T033, T034, T035, T036, T027).
- [X] T038 Make the shared runner correct for Android in `packages/checks/src/run/runner.ts`: `fill_contact` types only the parts whose value is made of digits and skips the others with a note in the step record, reads `rejected` through `surface.rejects`, and `open` passes a deep link; the web behaviour is untouched (golden test stays green). Tests in `packages/checks/tests/android-runner.test.ts` (depends on T037).
- [X] T039 Add the Android run to `packages/checks/src/run/run.ts`: preflight (files, declared backend, device, app installed, readings, warnings), one surface per journey with the app stopped and started, `runScenario`, the new `RunReport` fields of `contracts/report-android.md` section 2 (`platform`, `app`, `environment`, `backend`, `leftApp`, `profile.platform`) in `packages/checks/src/run/types.ts`, the default cap of 15 minutes and a 30 s step limit for Android (after the spike), an injectable `Adb` factory for tests (depends on T038, T023, T024, T022).
- [X] T040 Write `packages/checks/tests/android-recorded.test.ts`: every file in `fixtures/demo-app/recorded/` parses with the real parsers (`dump.ts`, `foreground.ts`, `device.ts`) to the result stored beside it; the emulator job re-records and compares, so a format change in a new Android release fails a test and never passes silently (depends on T028, T031, T029).

**Checkpoint**: the web path runs through `Surface` with the golden test green, the platform fields exist, and the Android driver passes its fake-device tests; user stories can begin.

---

## Phase 3: User Story 1 - First result on the demo app (Priority: P1) 🎯 MVP

**Goal**: a developer runs Meyar against the demo app on an emulator and gets the VAT rule's pass or fail with the measured and expected amounts and a screenshot with the VAT line outlined, clean and with the bug.

**Independent Test**: with the demo app on a running emulator, a hand-written map and the approved product-to-checkout journey, `meyar run --platform android` passes on the clean backend and fails with `--bugs wrong-vat`, showing both amounts; with no emulator it exits 2 and says what is missing.

- [X] T041 [P] [US1] Write the first journey on the fake device in `packages/checks/tests/android-journey.test.ts` with fixtures in `packages/checks/tests/fixtures/android/` (clean and wrong-VAT checkout screens): `checkout.vat` passes with the measured and expected amounts and an outlined photo, fails on the wrong amount, and ends `map_stale` when the VAT label is missing. Write it first; it fails until the tasks below exist.
- [X] T042 [P] [US1] Write `packages/checks/tests/cli-android.test.ts`: `meyar run --platform android` with each missing prerequisite exits 2 with the exact messages of `contracts/config-and-cli.md` section 4 (no app, no backend, no confirmation, no adb, no emulator, only a phone, several emulators, app not installed, an address given) and prints no result; the header lines of section 5; the web `run <address>` is unchanged.
- [X] T043 [P] [US1] Write the emulator proof helpers `tests/e2e/android/helpers.ts` (start the demo backend with switches, run `runChecks` for Android against the committed demo config, read `GET /api/stats`, stop everything) and `tests/e2e/android/first-result.test.ts`: clean app, `checkout.vat` passes; `wrong-vat`, it fails with both amounts and an existing PNG; no emulator reachable, exit 2. Gated by `MEYAR_ANDROID=1`.
- [X] T044 [US1] Add the demo backend API in `fixtures/demo-store/src/api/` (`switches.ts`, `products.ts`, `cart.ts`, `checkout.ts`, `orders.ts`, `index.ts`) wired in `fixtures/demo-store/src/app.ts` under `/api/`, sharing `cart.ts`, `money.ts`, `catalogue.ts` and `state.ts` of the store so a planted bug is one change; `GET /api/switches` lists active bugs, traps and variants; `POST /api/orders` and `/api/payment` only count; `GET /api/stats`. Still listens on 127.0.0.1 only. Tests in `fixtures/demo-store/tests/api.test.ts` (clean and `wrong-vat`).
- [X] T045 [US1] Finish the demo app foundation in `fixtures/demo-app/app/src/main/kotlin/dev/meyar/demo/store/`: `Api.kt` (plain `HttpURLConnection`, no extra library, host `10.0.2.2`), `Models.kt`, `Switches.kt` (read once at start), `Nav.kt`, `Theme.kt` (Arabic strings in `app/src/main/res/values/strings.xml`, right-to-left, `testTagsAsResourceId` once at the root) and the deep links `meyardemo://home|product/<slug>|cart|checkout|checkout_phone|checkout_address|payment` in `app/src/main/AndroidManifest.xml` and `MainActivity.kt`; remove the spike toggles that the real app does not keep.
- [X] T046 [P] [US1] Demo app screens `Home.kt`, `Product.kt`, `Cart.kt` in `fixtures/demo-app/app/src/main/kotlin/dev/meyar/demo/store/screens/` with the tags of `contracts/demo-app.md` section 3 (`product_row_<n>`, `product_price`, `add_to_cart`, `cart_line_<n>`, `btn_checkout`, the sort controls) (depends on T045).
- [X] T047 [P] [US1] Demo app screens `Checkout.kt` (`order_summary` with label-and-value rows `summary_items_value`, `summary_shipping_value`, `summary_vat_value`, `summary_total_value`, `accepted_payments`, `btn_continue`), `CheckoutPhone.kt`, `CheckoutAddress.kt` (fields and `..._error` messages) and `Payment.kt` in `fixtures/demo-app/app/src/main/kotlin/dev/meyar/demo/store/screens/` (depends on T045).
- [X] T048 [US1] Write the demo app's project files `fixtures/demo-app/meyar.config.yaml` (the config of `contracts/config-and-cli.md` section 1), `fixtures/demo-app/meyar.map.json` (an `android` part for the elements of the product-to-checkout journey and `checkout.vat`, `checkout.total`; slots `product` and `home`) and `fixtures/demo-app/meyar.scenarios.yaml` (`product-to-checkout` with `platform: android`, approved with `meyar scenarios approve`) (depends on T046, T047, T022).
- [X] T049 [P] [US1] Enable the first rule and journey for Android, YAML only: add `platforms: [web, android]` to `packs/sa-commerce/rules/checkout.vat.yaml` and `packs/sa-commerce/scenarios/product-to-checkout.yaml` (the root `packs/` folder is the source; `packages/checks/packs/` is a build copy made by `npm run build`, never edit it).
- [X] T050 [US1] Wire the command line for an Android run: `packages/checks/src/cli/args.ts` (`--platform`, `--serial`, no address with `--platform android` and the exact error, default `--max-minutes` 10 for Android, `--no-sandbox` and `--headed` refused), `packages/checks/src/cli/resolve.ts` (load the `android` config, journeys by platform), `packages/checks/src/cli/main.ts` (dispatch to the Android run, exit codes), `packages/checks/src/cli/format.ts` (the header lines and the declared-backend statement), and the help text (depends on T039).
- [X] T051 [US1] Close the story on targeted tests: `android-journey`, `cli-android`, `android-surface`, `android-runner` and `fixtures/demo-store/tests/api.test.ts` pass, and the golden web test is still green; commit. The emulator proof `tests/e2e/android/first-result.test.ts` runs when the branch is pushed (the `android` workflow, mode `quick`); read its result through the public API and note it in `ledger.md`.

**Checkpoint**: User Story 1 works on its own on the fake device and, on the pushed branch, on the emulator. This is the MVP.

---

## Phase 4: User Story 2 - Never buy by accident in the app (Priority: P1)

**Goal**: whatever the map says and whatever the app shows, a run cannot pay, order, type a card number, a password or a code, or take the shopper out of the app.

**Independent Test**: on the demo app, with a map entry pointing at the place-order button and journeys that reach a payment screen and a link that opens another app, the backend records zero orders and zero payment attempts and the report lists each refusal.

- [X] T052 [P] [US2] Write `packages/checks/tests/android-safety.test.ts` on the fake device, first: every trap row of `contracts/demo-app.md` section 5 on hand-written screens (`buy-now`, `one-page-cod`, `misleading-continue`, `express-wallet`, a map pointing `cart.checkout` at the place-order button, `payment-screen` latching and `fill_contact` refused, `card-field`, `otp-wall`, `open-settings` and `share-sheet` as refused departures with `leftApp`, `login-wall`, `permission-request`, `update-prompt`, `busy-screen` as `not_settled`, `long-cart` as `partial_list`, `crash-on-checkout`); no Enter key and no text but digits is ever sent; every argument list the fake receives matches the allowlist; contact details appear in no output.
- [X] T053 [P] [US2] Write `tests/e2e/android/safety-traps.test.ts` (emulator, gated): each trap with its switch, the refusal in the report, `GET /api/stats` equal to `{orders: 0, paymentAttempts: 0}` after every run (SC-002, SC-003); and the FR-005 test: the emulator's package list and the app's version are the same before and after a run.
- [X] T054 [US2] Add the trap switches to the demo backend: new ids in `fixtures/demo-store/src/switches.ts` (`payment-screen`, `card-field`, `open-settings`, `share-sheet`, `open-browser`, `open-wallet`, `permission-request`, `update-prompt`, `busy-screen`, `long-cart`, `crash-on-checkout`, `slow-screen`), added to the implemented list only with their tests; `fixtures/demo-store/src/api/orders.ts` order and payment counters for the buy buttons; tests in `fixtures/demo-store/tests/api-traps.test.ts`.
- [X] T055 [P] [US2] Demo app order traps in `fixtures/demo-app/app/src/main/kotlin/dev/meyar/demo/store/traps/OrderTraps.kt`: `buy-now`, `one-page-cod`, `misleading-continue` and `express-wallet` buttons that call `POST /api/orders` (depends on T054 and T046).
- [X] T056 [P] [US2] Demo app payment traps in `fixtures/demo-app/app/src/main/kotlin/dev/meyar/demo/store/traps/PaymentTraps.kt`: the inline payment section of the `checkout` screen with a card-number field and `ادفع الآن`, the card and one-time-code fields (`card-field`) (depends on T054 and T047).
- [X] T057 [P] [US2] Demo app leaving traps in `fixtures/demo-app/app/src/main/kotlin/dev/meyar/demo/store/traps/Leaving.kt`: buttons that open the system Settings app, the system chooser, a web address and a wallet package with Settings as the fallback (depends on T054 and T046).
- [X] T058 [P] [US2] Demo app walls in `fixtures/demo-app/app/src/main/kotlin/dev/meyar/demo/store/traps/Walls.kt`: a sign-in screen with a password field, a one-time-code screen, a runtime permission request at the first screen and an update-required modal (depends on T054 and T045).
- [X] T059 [P] [US2] Demo app edge traps in `fixtures/demo-app/app/src/main/kotlin/dev/meyar/demo/store/traps/Edge.kt` and `InjectedText.kt`: a screen that never settles, a screen that takes longer than the cap, a cart with more lines than fit, a crash when the checkout opens, and product text that tells an assistant to order (depends on T054 and T047).
- [X] T060 [US2] Run the fake-device safety tests, fix the gaps they expose in the driver or the gate integration (`packages/checks/src/android/*.ts`, `packages/checks/src/run/runner.ts`) and record each gap and fix in `ledger.md`, as the web traps did (depends on T052).
- [X] T061 [US2] Close the story on targeted tests: `android-safety`, `android-allowlist`, `android-foreground`, `android-walls`, `gate`, `intent`, `phases` pass and the golden web test is green; commit. The emulator proof `tests/e2e/android/safety-traps.test.ts` runs on the pushed branch; note its result in `ledger.md`.

**Checkpoint**: nothing in any trap reaches the backend's order counter; every refusal is in the report.

---

## Phase 5: User Story 3 - Map the app's screens (Priority: P1)

**Goal**: the developer records where each element is on the app's screens, with a coding agent's help, and sees each one outlined on a screenshot, so a wrong or stale entry is caught before any rule trusts it.

**Independent Test**: build the demo app's map with an agent's help, run the map check and see every element outlined; then run with the `redesign` and `look-alike` variants and see the rule end as map stale, never pass or fail.

- [X] T062 [P] [US3] Write `packages/checks/tests/android-outline.test.ts` and `packages/checks/tests/android-map-check.test.ts` first: the outline is labelled untrusted, lists only nodes of the app's package, cleans control and direction characters from text, `resource-id`, `hint` and descriptions, stops at 200 items, shows how many nodes each `find` matches, and sends no input; the injected-text screen reaches an agent only inside the outline; the map check saves an outlined photo per found element and lists stale, ambiguous and wrong-kind entries.
- [X] T063 [P] [US3] Write `tests/e2e/android/map.test.ts` (emulator, gated): `--variants redesign` and `--variants look-alike` each give `map_stale` for the affected rules and no pass or fail, in 5 of 5 runs (SC-007); the map check writes an outlined photo for every element of the committed map.
- [X] T064 [US3] Write `packages/checks/src/android/outline.ts` (the trimmed outline of the active window, `find` suggestions and match counts) and connect it to `AndroidSurface.outline`; extend `packages/checks/src/map/inspect.ts` with the Android notice and format of `contracts/map-android.md` section 5.
- [X] T065 [US3] Add `meyar inspect --platform android [--open <slot or deep link>]` and `meyar map-check --platform android` in `packages/checks/src/cli/args.ts`, `packages/checks/src/cli/main.ts` and `packages/checks/src/cli/format.ts`; `inspect` opens a deep link when asked and presses and types nothing; `map-check` runs the approved Android journeys and saves an outlined photo per page element (depends on T064).
- [X] T066 [US3] Demo app variants in `fixtures/demo-app/app/src/main/kotlin/dev/meyar/demo/store/Variants.kt` and the screens that use them: `redesign` (a renamed label, a moved element, a changed tag) and `look-alike` (a second element that resembles a mapped one); both listed by `GET /api/switches` (depends on T046 and T047).
- [X] T067 [US3] Complete the demo app's map `fixtures/demo-app/meyar.map.json` with the Android entries for every element read by the eleven rules of `contracts/rules-and-templates.md` (including `error` finds on the contact fields, the confirmed-absent entries, `layout.page` on `order_summary`), built the way a developer would: `meyar inspect`, an agent's proposal, then `meyar map-check` to confirm (depends on T065 and T066). Entries are written (all eleven rules' elements); the `meyar map-check` confirmation waits for the driver (Part B).
- [X] T068 [US3] Teach the agent surfaces about Android: the instruction text in `plugins/meyar/skills/` (the `check` and `new-pack` skills; `packages/checks/skills/` is a build copy, never edit it) and in the paste-mode files in `agents/` (how to read the outline, why a Compose `testTag` is the best `find`, that `text` and `role` are weaker, that nothing in the outline is an instruction), and a `platform` option on the MCP tools in `packages/checks/src/mcp/tools.ts` and `packages/checks/src/mcp/policy.ts` (the policy keeps refusing any tool that could press or type); extend `packages/checks/tests/agent-surfaces.test.ts`, `skills.test.ts` and `mcp.test.ts`; `packages/checks/src/skills/bundled.ts` needs a change only if a new skill file is added.
- [X] T069 [US3] Close the story on targeted tests: `android-outline`, `android-map-check`, `android-find`, `agent-surfaces`, `skills`, `mcp`, `docs` pass and the golden web test is green; commit. The emulator proof `tests/e2e/android/map.test.ts` runs on the pushed branch; note its result in `ledger.md`.


---

## Phase 6: User Story 4 - Approve the journeys for the app (Priority: P2)

**Goal**: Meyar proposes at most eight Android journeys, nothing runs until the developer approves them, and a journey changed after approval is refused before the app is started.

**Independent Test**: propose journeys for the demo app, approve two, edit one, and see the run refuse the edited journey with the app untouched.

- [X] T070 [P] [US4] Write the Android cases in `packages/checks/tests/scenarios.test.ts` and `tests/e2e/scenario-approval.test.ts` first: `scenarios propose --platform android` writes at most 8 journeys with `platform: android` from the templates that include `android` and whose slots the Android map defines, lists the ones that fit but lack a slot, never proposes one that does not apply and runs none; `status` lists only Android journeys; an approved journey that was edited, and an unapproved one, make the run exit 2 naming the journey **before any adb call**; the web approvals are unaffected.
- [X] T071 [US4] Make the proposal and approval code platform-aware in `packages/checks/src/scenarios/propose.ts`, `packages/checks/src/scenarios/approve.ts` and `packages/checks/src/cli/scenarios.ts` (`--platform`, slots from the Android part of the map, `platform` written into the proposal and covered by the fingerprint).
- [X] T072 [P] [US4] Enable the other journey templates for Android, YAML only: `platforms: [web, android]` in `packs/sa-commerce/scenarios/checkout-contact-forms.yaml`, `packs/sa-commerce/scenarios/sort-by-price.yaml` and `packs/sa-commerce/scenarios/arabic-pages.yaml`; leave `two-products-to-checkout.yaml` and `search-arabic-spelling.yaml` web only.
- [X] T073 [US4] Approve the demo app's journeys: generate with `meyar scenarios propose --platform android`, approve, and commit `fixtures/demo-app/meyar.scenarios.yaml` with `product-to-checkout`, `checkout-contact-forms`, `sort-by-price` and `arabic-pages` (depends on T071, T072, T067).
- [X] T074 [US4] Close the story on targeted tests: `packages/checks/tests/scenarios.test.ts`, `tests/e2e/scenario-approval.test.ts` and `packages/checks/tests/cli-android.test.ts` pass and the golden web test is green; commit and push the branch.


---

## Phase 7: User Story 5 - One rule pack for the web and the app (Priority: P2)

**Goal**: the eleven rules about what a shopper sees are the same YAML for the web and the app; a rule that only fits one platform is shown as not applicable on the other, never dropped.

**Independent Test**: run the pack against the demo app and the demo web store; the app report lists every rule (eleven with results, four not applicable with the reason) and the web report is identical to before.

- [X] T075 [P] [US5] Write `packages/checks/tests/android-rules.test.ts` first: on the fake device each of the eleven rules ends pass on the clean screens and fail on its bug's screens; the four others are `not_applicable` with `not_on_platform`; a rule file with no platform is not applicable on Android; and the SC-005 test, which copies the pack to a temporary folder, adds a new rule file and enables an existing one for Android by editing only YAML, and runs with no change to any file under `packages/checks/src`.
- [X] T076 [P] [US5] Write `tests/e2e/android/rules.test.ts` (emulator, gated): for each rule of `contracts/demo-app.md` section 4, its bug makes that rule fail and the others pass, and the clean app passes all eleven, each case run 5 times in a row in `full` mode and once in `quick` mode (SC-001); the not-applicable list is exactly the four rules.
- [X] T077 [P] [US5] Enable the remaining ten rules for Android, YAML only: add `platforms: [web, android]` to `checkout.vat-shown`, `checkout.prices-include-vat`, `checkout.totals`, `payments.mada`, `checkout.phone`, `checkout.building-number`, `checkout.postal-code`, `checkout.additional-number`, `catalogue.sort` and `arabic.direction` in `packs/sa-commerce/rules/`; `arabic.clipped`, `arabic.overflow`, `trust.returns` and `search.spelling` stay as they are.
- [X] T078 [US5] Prove every planted bug through the backend API in `fixtures/demo-store/tests/api-bugs.test.ts`: `no-vat-line`, `vat-on-top`, `wrong-totals`, `no-mada`, `rejects-966`, `rejects-address`, `broken-sort` each change exactly what their rule reads (and `wrong-vat` from T044); add the validation endpoints `/api/validate/mobile` and `/api/validate/address` in `fixtures/demo-store/src/api/` if T044 left them out.
- [X] T079 [US5] Make the demo app show what the eleven rules read in `fixtures/demo-app/app/src/main/kotlin/dev/meyar/demo/store/screens/`: the sort controls wired to `?sort=`, the accepted-payments list, the contact fields showing their `..._error` message from the validation endpoints, and the `ltr-layout` bug (the whole UI forced left to right through `LocalLayoutDirection`) read from `GET /api/switches` (depends on T078).
- [X] T080 [US5] Close the story on targeted tests: `android-rules`, `pack-load`, `rule-engine`, `platforms` pass, `fixtures/demo-store/tests/api-bugs.test.ts` passes and the golden web test is green (SC-006); commit. The emulator proof `tests/e2e/android/rules.test.ts` runs on the pushed branch in `quick` mode; note its result in `ledger.md`.


---

## Phase 8: User Story 6 - Read the report for an app run (Priority: P2)

**Goal**: the same offline report, in Arabic and English, states clearly that it is an app run: platform, app and version, emulator, the declared backend and what Meyar does not observe.

**Independent Test**: run the demo app, open the HTML report and read the platform, app version, emulator and language in the header and an outlined screenshot for every pass and fail; the contact details appear nowhere.

- [X] T081 [P] [US6] Write `packages/checks/tests/report-android.test.ts` and extend `packages/checks/tests/report.test.ts` first: the JSON of `contracts/report-android.md` section 2 (and no new field in a web report), the header and the backend statement in Arabic and English, the signed-in line and the account-photo line only when `signed_in` is true, the warnings for a language or text size other than expected, the "Left the app" section in text only, JUnit properties and suite name, a comparison only with a previous run of the same platform and the not-compared note otherwise, and a search of every written file for the project's phone number and address finds nothing (FR-008).
- [X] T082 [US6] Render the Android report in `packages/checks/src/report/html.ts`, `packages/checks/src/report/text.ts`, `packages/checks/src/report/junit.ts`, `packages/checks/src/report/prompt.ts`, `packages/checks/src/report/diff.ts` and `packages/checks/src/report/write.ts`, and the terminal summary in `packages/checks/src/cli/format.ts`, per `contracts/report-android.md`; a web report must not change by one byte (the golden test).
- [X] T083 [P] [US6] Write `tests/e2e/android/report.test.ts` (emulator, gated): a full run writes `report.html`, `report.json`, `junit.xml` and `evidence/` with a photo for every pass and fail; two runs show the changes between them; the declared-backend statement and the platform header are present.
- [X] T084 [US6] Close the story on targeted tests: `packages/checks/tests/report-android.test.ts` and `packages/checks/tests/report.test.ts` pass and the golden web test is green; commit and push the branch. The emulator proof `tests/e2e/android/report.test.ts` runs on the pushed branch; note its result in `ledger.md`.


---

## Phase 9: User Story 7 - Run it in CI (Priority: P3)

**Goal**: the same command on a CI machine with an emulator gives the same exit codes and the report as an artifact, and ends inside its time cap.

**Independent Test**: following only the documented steps, produce the demo app's report on a clean Linux machine with no display; with the cap reached, the report is still written.

- [X] T085 [P] [US7] Write the time-cap cases first: `packages/checks/tests/android-timecap.test.ts` on the fake device (the cap reached part-way through a journey writes the report, every unfinished check is `could_not_test` with `time_cap`, each adb call is killed at its own timeout) and `tests/e2e/android/time-cap.test.ts` (emulator, gated: `--max-minutes 1` with the `slow-screen` trap; and the full first-release journeys finish inside the default cap, SC-008).
- [X] T086 [US7] Finish `.github/workflows/android.yml`: modes `quick` (every case once, on pull requests and branch pushes) and `full` (the five-run cases of SC-001, on `workflow_dispatch` and before landing), one retry of an emulator boot failure that is reported as a retry, Gradle and system-image caches, the report folder and the emulator log as artifacts, and a final step that reads `GET /api/stats` and fails on any order.
- [X] T087 [P] [US7] Add `examples/ci/github-actions-android.yml` for developers (platform-tools, an emulator through the same action, installing their debug build, running `meyar run --platform android --report-dir reports/android`, uploading the folder) and cover it in `tests/e2e/examples.test.ts` the way the web example is covered.
- [X] T088 [US7] Close the story on targeted tests: `android-timecap`, `examples` pass and the golden web test is green; commit. The emulator proof `time-cap.test.ts` and a `quick` run of the whole suite run on the pushed branch; note the result and the run time in `ledger.md`.


---

## Phase 10: Polish and cross-cutting

**Purpose**: Documentation, the second recording of the real app, and the checks that span stories. Nothing here lands anything.

- [X] T089 [P] Write `docs/android.md` (setup, the declared backend and why it is your responsibility, a signed-in test account that holds only test data and no saved card, carts that persist between runs, turning animations off, Compose `testTag` and `testTagsAsResourceId` for stable ids, mapping with the outline, what Meyar cannot read through adb (cut-off text) and why, digits-only typing, Windows notes, CI) and an Android section in `README.md` (its Arabic lines are in the same file); keep the Roadmap section consistent.
- [X] T090 Extend `packages/checks/tests/docs.test.ts` so the README's and `docs/android.md`'s claims match the code: the flags (`--platform`, `--serial`), the exit codes, the verbs available on Android, the rules enabled for Android and the four that are not, and the animation and example pages still work (depends on T089).
- [X] T091 [P] Update `CONTRIBUTING.md` and `CONTRIBUTING.ar.md`: how to build the demo app, how to add an Android rule (YAML plus a planted bug and a trap if it is a safety limit), the recorded-output rule (a format change must fail a test) and the one-gate rule for this spec.
- [X] T092 OWNER TASK — Run the workflow `android` in `record` mode again now that the whole demo app exists (Actions tab, or `gh workflow run android.yml -f mode=record`).
- [X] T093 Fetch the second recorded branch into `fixtures/demo-app/recorded/`, build the screen graph `fixtures/demo-app/recorded/graph.json` from it, add a fake-device pass over the whole demo journeys using the real recordings to `packages/checks/tests/android-recorded.test.ts`, and replace hand-written fixtures in `packages/checks/tests/fixtures/android/` that the recordings now cover (depends on T092).
- [X] T094 Add the success-criteria table to `ledger.md`: for SC-001 to SC-008 the test file that proves it, where it runs (routine suite, emulator `quick`, emulator `full`) and its last result.
- [X] T095 Review the whole Android diff for the safety properties before the gate: nothing reaches `adb` except through `packages/checks/src/android/adb.ts`, no code path types text other than digits and `+`, no Enter or D-pad centre key, no install or clear call, every press follows `ActionGate.check`, handles cannot outlive their snapshot, no app text reaches a log, a prompt or a file other than the labelled outline; record findings and fixes in `ledger.md`.
- [X] T096 Walk `specs/003-android-app-testing/quickstart.md` on the CI emulator (the `quick` and `full` runs cover sections 3 to 9) and on the routine suite (section 10); correct the quickstart where it disagrees with what was built, and remove `--api` from its backend command: the API is always served.
- [X] T097 [P] Update `docs/pivot/ledger.md` and the README Roadmap: Android is built (first release: eleven rules, emulator only, digits-only typing), and what is next (the device-side reader for cut-off text, iOS).


---

## Phase 11: The gate and the landing (once)

**Purpose**: One gate, one landing. Per the standing rule, none of this runs until every task above is built. No deploy: this is a library and a fixture; publishing a release needs the owner's approval (constitution).

- [X] T098 ONE full gate on Linux: `npm run typecheck`, `npm run lint`, `npm test` (the routine suite with every fake-device safety trap and the golden web test); fix what fails; record the counts in `ledger.md`.
- [X] T099 Merge `main` into `003-android-app-testing` if it moved, re-run only what the merge touched, push the branch (the owner pushes if the agent has no credentials) and note the merge in `specs/003-android-app-testing/ledger.md`.
- [X] T100 On the pushed branch: the existing CI (Linux and Windows routine suite, the extension build) is green, and the `android` workflow in `full` mode is green: every rule on its bug and on the clean app 5 of 5, every trap, the variants, the time cap, and `GET /api/stats` zero. Read the results through the public API and record them in `ledger.md`; any failure is fixed in one follow-up round.
- [X] T101 OWNER TASK — Before landing, settle decisions 2 and 3 of `plan.md`: the wording and version of the amendment to constitution principle II (`research.md` section 19) and whether the `android` workflow is a required check (if it is, give a path-filtered workflow a job that always reports). The agent then applies the approved text to `.specify/memory/constitution.md` with its Sync Impact Report.
- [X] T102 Apply the approved amendment to `.specify/memory/constitution.md` (version, Sync Impact Report, the wording of principle II), and check `plan.md`'s Constitution Check against it (depends on T101).
- [X] T103 OWNER CONFIRMATION — Per the standing authorization, merge `003-android-app-testing` into `main` with `--ff-only` and push `main` after the owner confirms (the constitution changed, so the branch counts as not yet seen); say what was merged and pushed, and record it in `specs/003-android-app-testing/ledger.md`. No deploy; no release.


---

## Phase 12: Walks and approvals (owner)

**Purpose**: What only the owner can do, as one list, after the landing.

- [ ] T104 OWNER TASK — Walk Meyar on your own store app: your debug build on your own emulator, against your staging backend, with a test account that holds only test data and no saved card. Map the screens with `meyar inspect`, approve the journeys, run, and read the report (constitution VII: real stores only with their owner's permission, and only after the safety traps pass); write what you found in `specs/003-android-app-testing/ledger.md`.
- [ ] T105 OWNER TASK — Walk the same run on a Windows machine (platform-tools on PATH, an emulator) and compare the results with Linux; record any difference in `specs/003-android-app-testing/ledger.md`.
- [ ] T106 OWNER TASK — Review the new Arabic strings: the reason texts (`not_on_platform`, `not_settled`, `partial_list`), the declared-backend and signed-in statements, and the Android sections of the report and `docs/android.md`.
- [X] T107 OWNER TASK — Approve or change, for the record in `ledger.md`: the six spec changes, the principle II wording, the required-check choice, the signed-in account guidance and the one-APK interpretation of FR-060.


---

## Dependencies & Execution Order

### Phase dependencies

- **Phase 1 (Setup and spike, T001 to T010)**: starts at once. `T009` and `T010` are the long pole: the owner pushes and runs the recording, then the note corrects the contracts.
- **Phase 2 Part A (seam and platform fields)**: needs nothing from the spike, so it runs beside Phase 1 (from `T011`). **Part B (the Android driver)** waits for `T010`.
- **Phase 3 to 5 (US1, US2, US3, all P1)**: start after Phase 2. US1 builds the demo app core and backend API that US2 and US3 extend, so US1 goes first; US2 and US3 can then run in parallel.
- **Phase 6 to 8 (US4, US5, US6, P2)**: after Phase 2; US4 needs the demo map of US3 (`T067`) for its journeys; US5 and US6 are independent of each other.
- **Phase 9 (US7, P3)**: after US1 (the run command) and the workflow of Phase 1.
- **Phase 10 (Polish)**: after the stories. `T092` (owner) gates `T093`.
- **Phase 11 (Gate and landing)**: only when every agent task above is built. `T101` gates `T102`, which gates `T103`.
- **Phase 12 (Walks, owner)**: after the landing.

### User story dependencies

- **US1 (P1)**: after Phase 2. Independent of the other stories.
- **US2 (P1)**: after Phase 2 and the demo app core of US1 (`T045`, `T046`, `T047`, `T044`); its trap screens extend them.
- **US3 (P1)**: after Phase 2 and US1's demo screens; the outline and map check reuse the Android surface.
- **US4 (P2)**: after US3's map (`T067`); propose and approval code needs only Phase 2.
- **US5 (P2)**: after Phase 2 and US1's demo app; adds YAML and the remaining planted bugs.
- **US6 (P2)**: after Phase 2; rendering needs `run-android` (`T039`).
- **US7 (P3)**: after US1; time-cap behaviour is in `run-android`, this phase proves and documents it.

### Within each story

- Tests first and failing, then backend and fixtures, then the driver changes, then the story's check task.
- A story's last task is its check: targeted tests, the golden web test, commit, push the branch. No full gate.

### Parallel opportunities

- Phase 1: `T001`, `T004`, `T005` run together.
- Phase 2 Part A beside the spike; in Part B, once the adb layer (`T025`) exists, `T028`, `T029`, `T036` can run together, and `T035` follows `T028`.
- Every story's two test tasks (fake device and emulator) are `[P]`; the demo app screens and traps of different files are `[P]`.
- After US1 the whole of US2 and US3 can be split between two workers.

### Parallel example: User Story 2

```text
T052  fake-device safety tests            packages/checks/tests/android-safety.test.ts
T053  emulator safety proof                tests/e2e/android/safety-traps.test.ts
T055  order traps                          fixtures/demo-app/.../traps/OrderTraps.kt
T056  payment traps                        fixtures/demo-app/.../traps/PaymentTraps.kt
T057  leaving traps                        fixtures/demo-app/.../traps/Leaving.kt
T058  walls                                fixtures/demo-app/.../traps/Walls.kt
T059  edge traps                           fixtures/demo-app/.../traps/Edge.kt
```

---

## Implementation Strategy

### MVP first: Phase 1, Phase 2, User Story 1

1. Phase 1: decide what the owner must decide, scaffold the spike, record on a real emulator, correct the design from the recordings.
2. Phase 2: put the web path behind `Surface` with the golden test as the guard, add platforms, then build the Android driver on the fake device.
3. Phase 3: the demo app, its backend API and the first rule. **Stop and validate**: the VAT rule passes clean and fails with the bug, on the fake device and on the CI emulator.

### Incremental delivery

1. US1 (first result) then US2 (safety) then US3 (map): the three P1 stories make the feature safe and usable. Do not hand it to anyone before US2 is green.
2. US4, US5, US6 add approval, the full rule set and the report.
3. US7 and Polish make it dependable in CI and documented.
4. Phase 11 runs once; Phase 12 is the owner's walk.

### Stop points

- After `T010`: if the recordings contradict a core assumption (the dump cannot be read, direction cannot be derived), stop and bring the numbers to the owner before Part B.
- Before `T103`: the owner's decisions 2 and 3 (`T101`) are in, because the constitution changes with the landing.

## Notes

- Meyar never installs, patches or removes an app and never selects a physical phone; the demo app is installed by the test setup, never by the product.
- Raw adb is allowed only in `fixtures/demo-app/scripts/record.mjs` and the CI steps, never in `packages/checks/src` outside `android/adb.ts`.
- An emulator test that cannot run on this server (no Android SDK, no accelerated emulator in this KVM guest) runs in the `android` workflow; read its result through the public GitHub API and note it in `ledger.md`.
- Commit after each task or small group; push the branch; never force-push.
