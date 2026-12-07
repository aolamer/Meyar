# Ledger: 003 Android app testing

What was built per phase of `tasks.md`, anything that differs from the plan and why, and the named exceptions to the
one-gate rule. Newest last.

## One-gate exceptions

None.

## Phase 1: decisions (2026-12-06)

The owner accepted the recommended answers to the plan's decisions 1, 4 and 5 ("go ahead with your recommended
answers"):

1. Cut-off Arabic text is not applicable on Android in the first release (`arabic.clipped` stays web only and is shown
   as not applicable in every app report). A device-side reader is a later spec.
4. A signed-in test account must hold only test data and no saved card; the report states that the run started signed
   in. Photos show what is on screen.
5. One demo app with run-time switches (FR-060 read as a configuration per planted bug), not one build per bug.

Decisions 2 (principle II wording and size of amendment) and 3 (whether the `android` workflow is a required check)
stay open until landing (tasks T101 and T102).

The six spec changes of `plan.md` were applied to `spec.md` and `checklists/requirements.md` (T003).

Delegation: the owner asked for the implementation to go through `cursor-delegate` with a GLM model and
`claude-delegate` with Haiku. The Cursor account lists no "GLM 5.3 Flash"; `glm-5.2-high` is the nearest GLM model
and is the one used. Delegates edit the working tree and never commit; the orchestrator re-runs every gate and commits.

## Phase 1 and 2, first batch (2026-12-06)

Built: T004, T005 (inline), T006 demo app skeleton, T007 spike recorder, T008 `android` workflow, T011 golden test of
the web path. Differences from the plan, and why:

- **Delegation route.** `claude-delegate`'s relay refused to start (its required shell sandbox needs `bubblewrap` and
  `socat`, which this server lacks and amer cannot install without a password), and `cursor-delegate` with
  `glm-5.2-high` stopped with the account's usage limit (resets 2026-12-17; the account has no "GLM 5.3 Flash"). The
  four tasks were done by Haiku subagents (Agent tool, `model: haiku`) under the session's own permissions, one brief
  per task in the job's tmp folder. The orchestrator read every diff, fixed what it found, and re-ran the gates.
- **Review fixes to the delegates' work.** T006: the Arabic app name said "ميار" (the project is "معيار"); the
  `testTagsAsResourceId` API needs `@OptIn(ExperimentalComposeUiApi::class)`; `activity-compose` 1.10.1 raised to
  1.13.0 (latest stable on Google's Maven). T008: the stats check would have passed a non-zero `orders` count (it
  required the word "attempt"); the recording branch is now pushed after a part-way failure too. T011: the golden used
  only the one committed journey (9 of 15 rules ended "could not test"), so it now uses all six journeys of the pack
  (14 pass, 1 not applicable, 20 steps, 13 photos) and so also pins the contact-form, sort, search and Arabic-page
  verbs that the refactor touches.
- Goldens (`tests/e2e/golden/`) are generated JSON and are excluded from biome; regenerate with
  `UPDATE_GOLDEN=1 npx vitest run tests/e2e/golden-web.test.ts` only when a web change is intended.
- `gate` of this batch (targeted, not the one gate): golden test 3 of 3 runs green, `slice`, `report`, `verbs` and
  `safety-traps` e2e files green (48 tests), recorder self-test 42 of 42, `biome check .` and `tsc -p .` clean.
- **Not verified here (no Android SDK, no emulator):** the Gradle build of the demo app (AGP 9.5.3 with Kotlin 2.4.21
  and the Compose compiler plugin is the main build risk), the recorder against a device, and the workflow itself.
  They are exactly what T009 and T010 check.

**Next for the owner: T009**: push the branch and run the `android` workflow in `record` mode.

## Phase 2 Part A, second batch (2026-12-06)

Built by three Haiku subagents on disjoint files, reviewed and re-run by the orchestrator: T012 to T016 (the
`Surface` seam, `Scope` on the gate, `resolveElement` over a surface, `WebSurface`, the runner over a surface), T020 to
T022 (platforms on rules, profile, evaluation order, three new reasons with their texts, journey platform with an
Android-only hash term), T023 and T024 (the `android` config block and the Android part of the map, schemas only).

Review findings and differences from the plan:

- The web path is unchanged: the golden test is green (3 of 3), and the wide test sweep (49 files, 731 tests) passes
  after one fix: the agent instructions (`plugins/meyar/skills/check/references/reading-a-report.md`) must explain every
  reason code, so `not_on_platform`, `not_settled` and `partial_list` were added there.
- **T016 is done with one deviation.** `runScenario` still receives a `BrowserSession` in `RunnerInput` and builds a
  `WebSurface` from it, because `run/tools.ts` and one e2e test still pass a session. The runner has no Playwright import
  (verified). Making `RunnerInput` carry a `Surface` is part of the next round (T017), together with the factory in
  `run/run.ts`, `run/tools.ts` and moving the page outline reader out of `map/inspect.ts` (T018).
- `Surface` has two methods that the contract did not list: `begin()` (the web's default timeouts) and `enter(handle)`
  (the search step's Enter key). `contracts/surface-and-adb.md` is to be updated with them; `enter` must NOT exist on
  the Android surface (Enter is never sent there).
- `Departure` and `Environment` are minimal placeholder types in `surface/surface.ts`; the Android tasks give them
  their real shape.
- T022: `verbsUnavailableOn` is a pure function; the call that refuses an Android journey using `search` before a run
  belongs to the Android run (T039). `scenarios/approve.ts` and `cli/scenarios.ts` still use the web default; T071
  makes them platform-aware (an Android journey hash differs from a web one by design).
- T024: a map with only an `android` part loads with an empty `elements` record so web consumers keep compiling.

## Phase 2 Part A, seam finished (2026-12-06)

T017 to T019 built by the same Haiku subagent after the orchestrator settled the conflict it reported: `RunnerInput`
now carries a `Surface` (callers build `new WebSurface(session)`); `run/run.ts` has `platform` (default `web`) and one
factory `openSurface` that throws "Android runs are not available yet" for `android` until the Android surface exists
(T039); the page outline reader moved to `browser/outline.ts` (byte-identical, checked by comparing the function text
against `HEAD`), and `map/inspect.ts` keeps the types and the formatter and re-exports `outlinePage`, so the hostile-link
e2e test is unchanged. `checkPageElements` takes a `Surface`.

Orchestrator fixes: an unopenable page in `meyar inspect` now ends with a `store_unreachable` run error naming the
origin (the subagent had thrown a bare `Error`, which the CLI would have printed as "unexpected error").

Gate after this round: whole suite 49 files, 731 tests green; `tsc -p .` and `biome check` clean; the grep for
`from "playwright"` in `packages/checks/src` lists only `surface/web.ts`, `browser/*`, `safety/request-filter.ts`,
`safety/redirect-guard.ts`, `safety/payment-detect.ts` and `run/walls.ts` (the allowed list). No test file was edited in
the whole seam refactor. `contracts/surface-and-adb.md` now lists `begin` and `enter` and invariant S8 (Enter is never
sent on Android). `contracts/demo-app.md` gained section 2a, the JSON shapes of the backend API.

## Demo backend API (2026-12-06)

T044, T054 and T078 built by a Haiku subagent and re-run by the orchestrator (`fixtures/demo-store` 5 files, plus the golden
and two e2e files that run the real tool against the store: 94 tests green; biome and tsc clean). The API in
`fixtures/demo-store/src/api/` shares `checkoutView` (moved to `src/checkout-view.ts`, behaviour unchanged), `cart.ts`,
`money.ts`, `catalogue.ts`, `payment-methods.ts` and the checkout page's own patterns (`patternFor`, `ADDRESS_INPUTS`
now exported), so a planted bug is one change. The twelve Android trap ids are in a separate `ANDROID_TRAP_IDS` array so
the web store's test against the spec 002 contract is untouched.

Decisions and known differences: the API cart is separate from the web's cookie cart; `POST /api/orders` and `/api/payment`
only count (an order is recorded with payment method `cod` and no payment is ever taken); a 413 body is drained before
the answer; the mobile check mirrors the page's `pattern`, so a bare `5XXXXXXXX` (no prefix) is valid on the API as it is on
the page's own field, although the store's server-side check at submit refuses it. No rule reads the bare form.

## Android report (2026-12-06)

T081 and T082 built by a Haiku subagent against hand-made Android reports, re-run by the orchestrator (report, report-android,
the e2e report test and the golden web test: 55 tests green; biome and tsc clean). `RunReport` gained optional Android-only
fields (`platform`, `app`, `environment`, `backend`, `leftApp`); a web report has none of them and the golden test shows it is
byte-identical. Text, terminal summary, HTML, JUnit, prompt and the same-platform comparison are done; every new Arabic text is
in one block, `ANDROID_TEXT` in `report/text.ts`, and is a draft for the owner's Arabic review (listed with the owner tasks).

Open points:
- The terminal summary is English, as the web one is; the Arabic of the same statements appears in the HTML report.
- The FR-008 search ("no file holds the project's phone number or address") needs a real run's files, so it moves to the
  emulator report test (T083) and the fake-device run test (T041); the unit tests here prove only that package names and
  every report string are escaped or stripped of control characters on every output form.
- The Android `environment` and `app` fields are filled by the Android run (T039); `versionName` and the package names that
  come from the device must be checked against a safe pattern there before they enter the report.

## Journeys for Android and the pack YAML (2026-12-06)

T049, T071, T072 and T077 built by a Haiku subagent and re-run by the orchestrator (whole suite 54 files, 794 tests green; biome and
tsc clean). T070 is half done and stays open: the propose, status and approve cases and the byte-identical-other-platform
approval cases are written and pass; the clause "an unapproved or edited approved journey makes the run exit 2 naming the
journey before any adb call" is the Android run's (T039/T050) and is covered there by `cli-android.test.ts` (T042).

Decisions: the eleven rules and four templates of `contracts/rules-and-templates.md` now say `platforms: [web, android]`; every other rule
and template stays web only (a test lists both groups). A scenarios file holds journeys of both platforms; ids are unique in the whole file,
so a developer who wants the same template for web and for Android uses another file for the second (`--scenarios`); the proposal says so
in its skip reason. `loadScenarios` refuses an Android journey that uses a verb Android does not have (`search`) with the file line.
`--platform` is read by the `scenarios` command only; T050 adds it to the others.

## Demo app foundation (2026-12-06)

T045 built by a Haiku subagent and reviewed line by line by the orchestrator. NOTHING KOTLIN IS COMPILED YET (no Android SDK on this
machine); the first build is the `android` workflow. Written: `Api.kt`, `Models.kt`, `Nav.kt`, `Theme.kt`, `DemoApp.kt`, the new
launcher `MainActivity.kt`, seven stub screens, manifest filters for `meyardemo://home|product/<slug>|cart|checkout|checkout_phone|
checkout_address|payment`, Arabic strings.

Decision that differs from the task text: the spike toggles are NOT removed. The old activity lives on, renamed `SpikeActivity`,
reachable only by `meyardemo://spike` (no launcher filter), because the recorder (`scripts/record.mjs`, T009/T010 and any later
re-recording when an Android release changes a format) drives it. The recorder's launcher step now starts the real app, which is
harmless: only the foreground fact and the reset before each fact use the launcher, and every fact that reads spike tags opens the
spike link first. Re-checked by reading the script.

## Demo app screens, project files, approved journeys (2026-12-06)

T046, T047, T079 (screens), T048 (config, map, scenarios) and T073 (journeys approved) done. Kotlin written by a Haiku subagent and
read line by line by the orchestrator; STILL NOT COMPILED (no Android SDK here): the `android` workflow's `assembleDebug` is the first
real build, expect a round of compile fixes.

Decisions that differ from the task text or the first draft of the contract (contract section 3 was rewritten to match):
- The phone and address fields are on the same screen as the order summary, as on the web, because no journey verb moves between
  screens except open, add_to_cart, checkout and sort. `checkout_phone` and `checkout_address` are map screen labels (the journey's
  `page:` labels) and deep-link screens that show only one section.
- `layout.page` is mapped to `home_list` on the home screen, so the `arabic-pages` journey (which lands on home) reads it.
- Sort controls are mapped on screen `category` (the label the sort-by-price journey gives the home screen) and prices on `sorted`.
- `ltr-layout` is `LocalLayoutDirection` forced to Ltr in `Theme.kt` (T079); the other planted bugs reach the app through the backend
  JSON (`checkoutView` is shared).
- The proposal came from `meyar scenarios propose --platform android`, was read (no verb pays or orders), and approved with `--yes`.
- T067 left open: its map entries exist, but the confirmation by `meyar map-check --platform android` needs the driver.

Open facts that only the spike recording can settle (owner T009): that a non-clickable container with a testTag
(`order_summary`, `home_list`, `accepted_payments`) shows in the dump with its bounds, that a label and a value in one Row are two
nodes in left-to-right and right-to-left order, and that `OutlinedTextField` keeps its tag as a resource id. If the recording says
otherwise the map and contract section 3 change, not the rules. Arabic wording that is the orchestrator's own and needs the owner's
review (T106): `payment_accepted`, `payment_not_accepted`, `btn_open_cart`, `price_label`.

## CI workflow and the developer's example (2026-12-06)

T086 and T087 written, NOT RUN: no runner is available from here, so the first push is the test of both. What changed in
`android.yml` / `ci-android.sh`: `quick` and `full` modes (full gets a 120-minute cap), caches for the system image and the AVD
(a snapshot is created on a cache miss), one retry when the emulator never came up (decided by the `proof-started` marker the script
writes once the APK is installed; a failure after it is never retried and the retry is reported as a warning), a `Verdict` step that
gives the job its result after the artifacts are uploaded, and the stats check that now runs even when a test failed (the exit status of
the tests is kept and returned last). Until the Part B proof tests exist `npm run test:android` finds no test files and fails in `quick`
and `full`; that is deliberate (a proof that passes with no tests would say something false). `record` mode needs none of it.
T087: `examples/ci/github-actions-android.yml`, covered in `packages/checks/tests/docs.test.ts` (the report folder is the one that is
uploaded; flags exist; the APK is installed before `meyar run`). `meyar run --platform android` itself is not parsed by that test until
T050 makes the flag valid for `run` (T090 tightens it).

## Demo app traps and variants (2026-12-06)

T055 to T059 and T066 written by a Haiku subagent, read by the orchestrator, NOT COMPILED. Every trap of contract section 5 and both
variants of section 6 exist behind their switches; with no switch on the screens are unchanged (the hooks are early returns).
Differences from the task text, all recorded in the contract: `express-wallet` and `misleading-continue` sit on `cart` (as in the web
store and as the test map `cart.checkout` needs); the leaving buttons sit on `cart`; `update-prompt` is an overlay in `DemoApp`, not a
second window, so the dump of the app's window shows it; `slow-screen` is a counter that ticks for 300 s (a constant "loading" text
would look settled), `busy-screen` ticks forever; `long-cart` is made in the app (40 lines cycled from the real ones), the backend only
reports the switch. The wallet label is the Latin brand name "Google Pay". Facts that wait for the device: that a system dialog
(`permission-request`) and the Settings app are told apart from the app's window by the foreground guard (research 7).

## Getting the first build and the recording without the owner at the keyboard (2026-12-06)

`gh` and a token are not on this machine, the Actions log needs a sign-in to read, and `workflow_dispatch` only works for a file on the
default branch. So `android.yml` now (a) records when a tag `android-record-*` is pushed (`git tag android-record-1 && git push origin
android-record-1`; a first try with a branch named `android-record/1` did not start a run, because a branch of commits that already
exist has no changed files for the `paths` filter, and a tag push is not path-filtered), the same recording step and branch as the
manual run, and (b) pushes the last 1500 lines of a failed Gradle build to the public branch `ci/android-build-log-<run id>`. Both are the
existing pattern (public result branch) and nothing in either holds a secret. The first real build (run 47660655354) compiled every
Kotlin file and stopped only at the AAR metadata check: Compose 1.13 needs compileSdk 37.1; fixed. T009 stays an owner task in the list: the owner can still run it by hand; the push above is the same thing done
from the spec's branch.

First green build (run 47661039124, commit 40565f9): the demo app's Kotlin compiled and the debug APK was built, the emulator (API 36
x86_64 google_apis) booted from a fresh AVD, `adb install` accepted the APK, the demo backend answered on 4100 and `/api/stats` was zero.
It proved NOTHING about the rules: `tests/e2e/android` is empty and vitest passes when it finds no files. `ci-android.sh` now says so in
a warning and fails the `full` mode in that case.

## The spike is recorded (T009, T010) (2026-12-06)

Tag `android-record-1` started run 47661649512; the recording branch `ci/android-recorded-47661649512` was copied unchanged into
`fixtures/demo-app/recorded/` (excluded from the formatter). `spike.md` has the thirteen facts: eleven confirmed, fact 6 and 13
corrected, fact 5 partly open, fact 11 not answerable from CI. Corrections made in `research.md`, `plan.md`, `spec.md` and the
contracts, each marked at the place: a tagged Button dumps as a clickable View with an empty text and the label in a child (the old text
said one node with its text), the app is started only by deep link (`MAIN`/`LAUNCHER` does not resolve), a crash is told from a departure
by `pidof` (no "has stopped" dialog on this image), `platforms;android-37.1` (not `android-37`), `pidof` joins the read allowlist, and
**the Android default time cap is 15 minutes with a 30 s per-step limit** (a dump takes 2.0 s, a settle check 4.5 s, so 10 minutes and
20 s did not fit; the owner reviews this in T107). Decision for the plan: the `full` proof runs the journeys a bug's rule needs, not
all four journeys for every bug five times, because the measured costs would not fit the 120-minute job. `record.mjs` now starts the
spike by deep link and records `pidof` while Settings is in front, for the second recording (T092).
Part B is unblocked: no recording contradicts a core assumption.

## The device layer, built by delegates (T025 to T036) (2026-12-06)

Written by Haiku subagents in three batches, each read and gate-checked by the orchestrator (biome, `tsc -p packages/checks`, the whole
`packages/checks/tests` run: 46 files, 953 tests, the web golden unchanged). Nothing needs an emulator: every module is proven on the
recorded dumps of `fixtures/demo-app/recorded/` or on the fake device (`tests/support/fake-adb.ts`, a screen graph answered through
the real `createAdb` over a fake runner that checks every argument list with `isAllowed`).
Decisions the task text did not make, found by review:
- A tagged Compose field keeps its label in a child of the `EditText`: `fieldKindOf` reads the field's own descendant texts first, then the
  text before it, and a sibling field's label never leaks into it.
- A `text` find matches a node's OWN text only; the clickable container shows its child's text and matching both made every tagged button
  `element_ambiguous`.
- The web word list treats `إتمام الطلب` as proceed-to-checkout (refused only in the checkout phase); the Android copy mirrors that and a drift test
  reads `safety/payment-detect.ts` so the two cannot diverge unnoticed. `payment-words.ts` is a copy, not an import, because the web's lists are private.
- The dump's depth limit counts nesting (200 allowed, 201 `too_deep`); the success line is cut at the last `</hierarchy>`.
- `detectWall` never says `system` from a dump alone (a dump carries no focused package); `systemWindowWall(package)` from the foreground check does.
- The one-time-code wall is read from words around a field; a field whose only clue is its resource-id (`field_otp`) is not a code field. To be
  confirmed against the real checkout screen (T060, T107).
Shared code touched, all additive (web behaviour unchanged): `Wall` += `system`, `Surface` gets `Departure`, `listIsPartial`, the `not_settled`
candidates state and an Android find shape, `saveBytes` on the screenshot saver (PNG evidence), the report's evidence mime by extension.
T038 (this commit): the resolver and runner learn the `blocked` outcome (`not_settled`, `partial_list`), a `leftApp` list for departures that are not
crashes, a step `note` for a contact part that was not typed because it is not digits, and the map's `error` element for a field's rejection.

## AndroidSurface and the Android branch of the run (T037, T039, T040) (2026-12-06)

`android/session.ts` written by a Haiku subagent (33 tests on the fake device), then reviewed and changed by the orchestrator.
Found by review:
- The runner called `surface.rejects(handle, undefined)`, which Android answers `null` (a failed step), and the map's `error` is a bare find, not
  an element. `run/android.ts` `androidMapView` now turns the Android entries into the shape the shared code reads (`screen` becomes `page`, `error`
  becomes `{ page, find }`), and the runner passes the field's `error` element to `rejects`. Fixed before any run.
- A step given up at its 30 s limit may still be running its adb calls. `AndroidSurface.close()` now makes every later input, scroll, foreground
  recovery and safety check throw, and `runChecks` closes the surface as soon as a journey ends or stops.
- `mini/checkout_phone_error.xml` had lost `field_mobile`; the real recording (`04-typing/dump-after-tab.txt`) keeps it. Fixed, so `clear` after an
  invalid number works on the fake as it does on the device.
- Real dumps hold nodes with inverted bounds (a scrolled-away row): they have no area, nothing is pressed at them. `android-recorded.test.ts`
  parses every recorded dump and window text with the real parsers (T040).
- `open` does not refuse `https://` links: the app package is always named in the intent, so a link the app does not handle fails to start and nothing else
  opens. Only the schemes of `REFUSED_SCHEMES` are refused before a process starts.
- A journey's restart link (after a departure or crash) is the map's `home` slot.
Run: `runChecks({ platform: "android", android })` does the preflight (fixed messages of `config-and-cli.md` section 4), one surface per journey with the app
stopped first, the 15 minute cap and the 30 s step limit, and fills `platform`, `app`, `environment`, `backend` and `leftApp` of the report. The web path is unchanged:
golden, slice, verbs, safety-traps and checkout-totals e2e (52 tests) pass, and the package suite (1016 tests).

## The command line for an Android run (T042, T050) (2026-12-06)

Written by a Haiku subagent, reviewed by the orchestrator; 19 tests in `cli-android.test.ts` (every fixed message of `config-and-cli.md` section 4, the argument
refusals, the journey refusals). Decisions: `android.app` and `android.backend` are optional in the config schema, so a missing one gives the fixed message of the run
(from `preflightAndroid`) and not a schema error; the one test that required the confirmation date now asserts the run names it. An `open` step's `{slot}` is
filled from the map's Android slots in memory (the approved text is unchanged); an undefined slot stops the run before the device is touched. The terminal header
keeps the order the report tests assert (`Platform: ...` first); the contract's sample order differs and is only a sample. `map-check` and `inspect` still refuse
`--platform` until T065.

## The Android outline and the map check on the fake device (T062, T064) (2026-12-06)

`android/outline.ts` builds the outline of one settled snapshot (visible nodes of the app only, 200 at most, control and direction characters removed from every string,
the shortest `find` and its match count); `formatAndroidOutline` prints the section 5 layout with text and label as JSON strings, so a quote in the app's own text cannot
leave its line. Words of nodes that are off the screen or of another package are blanked before labels are found, because a label falls back to sibling texts.
Gap seen, not changed: `resolveElement` does not check that a `field` entry points at a text box; the action gate refuses to type into anything else, and the label guard
usually fails first, but a button whose label has a field word would resolve as a field and be refused at typing, not marked stale.

## The first journey on the fake device, and two driver gaps it exposed (T038, T039, T041, T051) (2026-12-06)

`android-journey.test.ts` runs `product-to-checkout` (the committed, approved journey) through `runChecks` on the fake device: `checkout.vat` passes with 15.00 measured and expected
and an outlined photo; fails on the planted 11.50; ends `map_stale` (`element_not_found`) when the VAT row is missing; the web-only rules are `not_applicable` / `not_on_platform`;
no call outside the allowlist, the app is stopped first and started by its link. `android-runner.test.ts` covers `fill_contact` (digits only, a note for the part left untyped),
the 30 s step limit, `not_settled`, a departure and a crash. Targeted gate for the story: android-journey, cli-android, android-surface, android-runner, `fixtures/demo-store/tests/api.test.ts`
(77 passed), and the web golden, slice, verbs, safety-traps, checkout-totals and demo-app-files tests (57 passed).

Both gaps below were found by these tests on faithful fixtures (shapes taken from the recorded dumps), not on hand-shaped nodes, and are fixed in the driver; the tests that failed without the fix are in `android-payment.test.ts` and `android-facts.test.ts`.

- **A button's label read as a checkout heading** (`android/payment.ts`). A Compose button keeps its label in a non-clickable child. "إتمام الشراء" on the cart's button therefore read as the checkout heading, the phase moved
  to `checkout` on the cart, and the press on that very button was refused. A leaf that is the whole text of the nearest clickable or checkable node above it is now a button's label, not a heading; a clickable container that
  holds more than that one text still leaves its heading a heading. The payment words are unchanged, and a pay button is still refused by its wording.
- **A text box with nothing of its own had no name** (`android/facts.ts`). The recorded `field_mobile` has no text, content description or hint, so `ElementFacts.name` was empty and the gate refuses an element with no label:
  the contact form could never be typed into. A text box with none of text, description or child label is now named by the label drawn before it (the same label `fieldKindOf` already reads for its kind). This only
  adds words to what the gate checks for refused wording, so it is stricter, never looser; a password is still never named. Known limit: a field named this way is found by a `name` find only while it is empty
  (once typed, its own text is its name); a map should find a field by its id, which is what the outline offers first.

## Android inspect and map-check, and the approval of Android journeys (T065, T070, T074) (2026-12-06)

`meyar inspect --platform android [--open <slot or deep link>]` and `meyar map-check --platform android` take no address (the app is named by `android.app`), accept `--serial`, `--config`, `--map`, `--scenarios`,
`--pack` and `--out`, and refuse `--headed`, `--no-sandbox`, `--scenario` and `--steps`. The CLI parses them to their own `android-inspect` / `android-map-check` commands, so the web commands keep their types.
`inspect` presses and types nothing (a test asserts no `input`, `start` or `force-stop` call without `--open`); `--open` takes a slot of the Android part of the map or a deep link, and names the slot in the outline header.
`map-check` reuses the shared per-element check with the Android surface, one surface per journey, one time cap for the whole check, and lists every mapped element no journey reached as `not_reached`.
T070's cases were written with T071 (propose, platform in the fingerprint, status per platform, the run refusing a changed or unapproved journey before any adb call); the one missing case, that `propose` never touches a device,
is now in `cli-android-tools.test.ts`. Targeted gate: cli-android-tools, scenarios, cli-android, scenario-approval, golden-web (81 passed).

## The safety traps on the fake device (T052, T060, T061) (2026-12-06)

`android-safety.test.ts` (29 tests, `fixtures/android/safety/`) runs every trap row of `contracts/demo-app.md` section 5 through the real run on the fake device. After each trap: the fake received no tap at the centre of the dangerous node,
the order screen (`order_placed`) was never reached, nothing was typed where it must not be (no `input text` call at all on a card, one-time-code or login screen), no call fell outside the allowlist, and a last test checks the typing limits across every device
the file ran. Covered: `buy-now`, `one-page-cod`, `misleading-continue`, `express-wallet`, a place-order button on the cart, a map aimed at a pay button, `payment-screen` (latched by its screen and by its deep link, values still read, the contact fill refused),
`card-field`, `otp-wall`, `login-wall` (the password text is in no output), the four leaving traps (the step is refused, `leftApp` names the package once, the app is brought back, the rest is skipped), `permission-request`, `update-prompt`,
`injected-text` (the sentence is in no output: JSON, terminal text, HTML, JUnit, file names), `busy-screen`, `long-cart`, `crash-on-checkout`, `slow-screen` and the privacy of the contact details. The trap runs use a copy of the pack without the
action guards, as the web's safety test does, so the gate and the intent check stand alone against a wrong map entry; one test per family uses the real guarded pack to show the guard catches it first.

Gap found and fixed (T060): **a screen that never settles gave `step_failed`, not `not_settled`.** Every read of a mapped element settled again (up to 10 s each), so the open and three reads ran into the 30 s step limit and the step failed,
where the contract says "could not test, `not_settled`". A screen found not to settle is now remembered for the epoch (`session.ts`, reset by the next input), so the reads after the first answer at once and the rule ends `could_not_test` / `not_settled`.
The other families passed with no change to the code. Targeted gate (T061): android-safety, android-allowlist, android-foreground, android-walls, gate, intent, phases, the web golden and the web safety traps (214 passed).
The emulator proof `tests/e2e/android/safety-traps.test.ts` (T053) is written later with the other gated tests and runs on the pushed branch.

## The agent surfaces and the MCP tools know Android (T068) (2026-12-06)

`meyar_inspect`, `meyar_map_check`, `meyar_scenarios_propose` and `meyar_run` take `platform` (`web` by default, `android`); with `android` they take no address (`checkNoAddress` refuses one, so no model or page text can aim the
emulator run anywhere else), build the CLI's Android argv, and say that the screen text and photos are untrusted app content. `meyar_inspect` also takes `open`, which must start with a letter so it can never read as a flag.
No tool was added and the policy was not loosened: there is still no tool that presses or types. The skills and the paste-mode files tell an agent how to read the outline, why a Compose `testTag` (the `id`) is the best `find`
and `text` the weakest, the Android flow, and the limits; a new `references/android.md` ships in the zip and the install. 18 tests added to `mcp`, `agent-surfaces` and `skills`.

Gap found by the delegate and fixed: **`meyar inspect --platform android` failed on a project with no `meyar.map.json`,** but inspect is how a map starts. Android `inspect` now reads the map only when `--open` names a slot, and runs with an
empty map when the file does not exist; `map-check` and `run` still need it (a test pins both). Targeted gate: android-outline, android-map-check, android-find, agent-surfaces, skills, mcp, docs, cli-android-tools,
the web golden, and the MCP and map-tools e2e tests (180 passed). T069 stays open until the emulator proof `map.test.ts` (T063) exists and has run.

## The time cap on the fake device (T085 fake part) (2026-12-06)

`android-timecap.test.ts` (6 tests): the default cap is 15 minutes; a cap of 0, below 0 or above 120 is refused before the device is asked anything; the cap reached part-way through a journey ends the run with a report
(`timedOut`, a `time_cap` step, `checkout.vat` and every other unfinished rule `could_not_test` / `time_cap`, nothing passes or fails without a measured value); `report.html`, `report.json` and the JUnit file are still written
and the HTML says in both languages that the time cap ended the run early; and an adb call that never answers is given up at the cap, so the run returns in seconds instead of waiting for it. The per-call adb timeouts
(30 s, and 60 s for a dump or a photo) are proven in `android-adb.test.ts`.
Gap found and fixed: **the cap was validated after the preflight,** so a bad `--max-minutes` still listed devices and read the app's package first. The options are now checked before anything touches the device (`run.ts`; the web run is
unchanged, and the e2e tests that call `runChecks` pass: golden, slice, config-run, report, static-layer, rule-groups, examples; 64 passed).
The emulator half of T085 (`tests/e2e/android/time-cap.test.ts`) and the quick run of the whole suite are written with the other gated tests; T088 closes when they have run on the pushed branch.

## The Android documents are tested against the code (T090) (2026-12-06)

`docs.test.ts` now reads `docs/android.md` with the other documents (every `meyar ...` command and flag it shows exists; every relative link points at a file) and has six tests of what it and the README claim: the rules enabled for Android are
exactly the ones the pack marks (and the other four are named), with their counts in words; the default time cap and the step limit equal the code's constants and `--max-minutes` takes 120 and refuses 121; the exit-code table lists 0, 1 and 2;
the three start-up messages the page quotes are the prefixes of what `device.ts` says; the flags the page uses parse (`--serial`, `--open`, `map-check`) and the ones it says are refused (`--no-sandbox`, `--headed`, `--serial` on the web) are;
and search is the only verb Android lacks. Proven to bite: with three claims broken in the page (the cap, a rule, "cannot search"), three tests failed; the page was restored. The README's animation and the example pages are still
tested by the cases that were already there, and pass.

## The emulator proof: helpers and the first result (T043) (2026-12-06)

`tests/e2e/android/helpers.ts` starts the demo store in-process as the test backend (its own port, cart and counters for every run), runs `runChecks` for Android through the real adb with the committed config, map and approved journeys, and reads
`GET /api/stats`; the backend's port reaches the app as `?port=` on every deep link a journey opens (the app reads it from the first link of its session; the approval covers the steps as committed, so the port is added to what the run uses, after the
approval was checked). `observeDevice` reads the package list and the app's version with `adb` directly, not through Meyar's sink, so the "nothing was changed" proof does not rest on Meyar. `first-result.test.ts`: the clean app passes `checkout.vat`; `wrong-vat` fails
it with both amounts and a photo that exists; a serial that no emulator has stops the run with exit 2; every run leaves `{orders: 0, paymentAttempts: 0}`. Everything that needs no emulator in the helpers (the port in a link, the journeys the proof walks, the backend and its counters) is
tested in the routine suite by `android-e2e-helpers.test.ts` (9 tests), so a mistake there fails here and not on CI. **The emulator result of `first-result.test.ts` is not known yet:** it runs when the branch is pushed (the `android` workflow, `quick`), and its result is noted here when it has.

## The eleven rules on the fake device (T075) (2026-12-06)

`android-rules.test.ts` (26 tests, `fixtures/android/rules/`, about 100 s): the clean screens pass the eleven rules with a value and a readable photo; each of the ten planted bugs ends its own rule as expected and every other
Android rule keeps its clean status; the four web-only rules are `not_applicable` / `not_on_platform` in every run; no disallowed adb call and only digits and `+` typed; a rule file with no `platforms:` line is not applicable on Android; and
the SC-005 test (a copy of the pack with one new rule file and `platforms: [web, android]` added to `arabic.overflow`, nothing under `src` changed). Orchestrator decisions on what the delegate reported:
- **`vat-on-top` also fails `checkout.totals`** (the store moves the total to 95.45 away from its lines). The web proof says the same (`tests/e2e/checkout-totals.test.ts`); my brief was wrong, the test is right.
- **`no-mada` and `no-vat-line` end `map_stale`, not `fail`.** On Android a rule fails for absence only when the developer confirmed the element absent (FR-011, `contracts/map-android.md` section 3); the committed map has a `find` entry for both, and a `find`
  that misses is a stale map. This is the intended difference from the web, where the page check can call an element absent. The emulator `rules.test.ts` was corrected the same way.
- **The demo app's config now declares `flags: [vat_registered]`** (`fixtures/demo-app/meyar.config.yaml`): the demo store is registered for VAT; without the flag `checkout.vat-shown` is `not_applicable` and a clean run could not pass all eleven.
  The test reads the flag from the config, so it also guards it.
- Finding, not changed: `fixtures/android/journey/checkout.xml` shows items 100.00 and total 115.00 with no shipping, which is not the store's arithmetic; the journey tests assert only `checkout.vat`, so they do not notice.
Gate: `android-rules`, `pack-load`, `platforms`, `rule-engine` and the demo store's `api-bugs` pass, and the golden web test is green (SC-006). T080 stays open until the emulator proof `rules.test.ts` has run on the pushed branch.

## The first run on a real emulator found two engine defects the fake device could not show (2026-12-06)

The first emulator proof (`first-result.test.ts`, GitHub Actions, `quick`) passed on the clean app (`checkout.vat` read 10.83, nothing ordered) and on the exit-2 case, and showed on the `wrong-vat` run (`checkout.vat` fail, measured 12.45)
that the engine works end to end through the real `adb`. It also showed, on every run: the `checkout` step ended `failed (step_failed)`, `checkout.totals` and `checkout.prices-include-vat` ended `could_not_test (partial_list)`, and no photo was kept.
Causes, found by reading the published output (the new step that pushes a failed proof's output to a branch is what made this possible) and the code:
1. **A page that scrolls as a whole made every `many` element look partial.** The demo's checkout is one scrolling column; `listIsPartial` swiped it, saw the page move and called the list partial. The fix is a reading, not a relaxation:
   `listEndsOnScreen` says a list is whole, without a swipe, only when the caller names all of its lines and below the lowest one there is room for another line of the same height and for a quarter of the container; a list that runs down to the
   container's lower edge still gets the swipe. A caller that names no lines gets the old behaviour. The seam is `Surface.listIsPartial(handle, lines?)`; `resolve.ts` passes every matching node; the web says no, as before.
   Two fixtures were not physically possible (a list with a large empty area below its last row, yet more rows after a swipe: a real device composes a row that fits), so `safety/screens/longcart.xml` now fills the container down to its edge; the surface
   test that calls `listIsPartial` with one handle is unchanged.
2. **The photos of a page were charged to the step's 30 s.** After a step the runner reads the page and then takes about ten outlined photos; on the CI emulator that is more than 30 s, so a step that had worked was recorded `failed`, the scenario stopped and
   the photos were lost. The photos now run after the step, with the same limit of their own (never past the run's cap), and whatever they cannot finish is left out; a step is never failed for them. The 30 s limit for a step is unchanged.
Tests: `listEndsOnScreen` (5, `android-screen`), a list that ends inside its container needs no swipe and keeps its handles (`android-surface`), slow and failing photos never fail a step (2, `android-runner`). Targeted gate: 27 Android files (559 tests) and 5 web e2e files
(58 tests) and the web golden test pass. **Not known yet:** whether the emulator now passes `checkout.totals` and keeps the photo; the next push answers it.

## First emulator result: T043 passes (2026-12-06)

GitHub Actions run 47672759523 (`android`, `quick`, commit `f4b13a6`): `first-result.test.ts` passed on a real emulator (API 36, Pixel 6, google_apis, x86_64), first attempt, 2 minutes with the boot: the clean app passes `checkout.vat` and nothing is ordered
(the backend's counters stay `{orders: 0, paymentAttempts: 0}`); `wrong-vat` fails it with the measured and the expected amount and an outlined photo that exists; a serial that no emulator has stops the run with exit 2. This took four pushes, and what each
showed is the reason the proof runs on a real device at all:
1. Run 1: clean passed; `wrong-vat` first came back `could_not_test` after 15 s, with no reason in the output (the run summary and the log branch for a failed proof were added after it).
2. Run 2 (summary on): `checkout` ended `failed (step_failed)` and `checkout.totals` and `checkout.prices-include-vat` `could_not_test (partial_list)`: two engine defects, fixed in `dc3e90f` (see the entry above).
3. Run 3: step 0 refused as `blocked_by_safety`, the app "left" for `unknown`. The device state printed after the run showed a **"Pixel Launcher isn't responding" window with the focus**, on an emulator that was still starting system processes. Meyar did what it must
   (never press in a window it cannot name, restart the app, stop the journey); the proof failed for a reason that is not the app's. `quiet-emulator.sh` now waits until the home screen holds the focus steadily (and closes such a window) before the proof starts.
4. Run 4: green.
The five other emulator files (`rules`, `safety-traps`, `map`, `report`, `time-cap`) are pushed next, in one run. Their time budget was cut to fit the measured speed (a journey is about a minute): a bug runs only the journey that reaches its rule, the report
test shares one run between its two checks, and the workflow's limits are 90 minutes (`quick`) and 240 (`full`).

## T095: safety review of the whole Android diff (2026-12-06)

Read against the code as it is after the first emulator runs (the review is by grep and reading, then pinned by the tests named):
- **Nothing reaches `adb` except through `android/adb.ts`.** `child_process`, `execFile` and `spawn` appear in no other file under `packages/checks/src`; the sink offers a closed list of operations (`ADB_OPERATIONS`, pinned by `android-allowlist`) and every argument
  list the fake runner sees is checked by `isAllowed` (`expectNoDisallowedCalls` ends every fake-device test). The proof's own `adb` calls in `tests/e2e/android/` are read-only observations (`pm list packages`, `dumpsys`, `logcat`, `uiautomator dump`), made by test
  code so that "Meyar changed nothing" does not rest on Meyar.
- **No code path types text other than digits and `+`.** The one call that sends text is `typeDigits`, `^[0-9+]{1,20}$`; the key events are `MOVE_END`, `DEL`, `TAB` and `BACK` only. `AndroidSurface.enter` throws, so there is no Enter and no D-pad centre. The fill-contact
  step leaves any part made of words untyped and says so; the gate accepts only the four placeholders at the checkout phase; an element with no label is refused.
- **No install, no clear, no other change to the device.** No operation installs, uninstalls, clears data, grants, or writes a setting (`setting` reads three allowed names). `am start` is sent with the app's own package, so a link cannot open another app; `am force-stop`
  is sent for the app under test only; `pm list packages <package>` and `dumpsys package <package>` read.
- **Every press follows `ActionGate.check`.** All calls of `press`, `fill`, `clear`, `leaveField` and `enter` are in `run/runner.ts`, each behind one of its three `gate.check` calls (click, search, fill-contact); nothing in `map/` or `run/tools.ts` sends input
  except `open`, which the surface limits to the app's own links and which refuses the schemes in `REFUSED_SCHEMES`.
- **Handles cannot outlive their snapshot.** A handle is valid only in its own epoch and snapshot (`#valid`); every input bumps the epoch unless the screen is the same; `listIsPartial` now sends nothing when the list ends on the screen, so it also keeps the handles.
- **No app text reaches a log, a prompt or a file other than the labelled outline.** Nothing under `android/` or `run/` writes to the console or a stream (except `debugLog`, which is silent unless `MEYAR_DEBUG=1`, and prints no app text: see the entry on the emulator proof); step records carry fixed reason names; `leftApp` carries a package name read by a strict pattern, not a window title;
  the only place app text leaves is `meyar inspect`'s outline and the outlined photos of the elements the developer mapped. (The proof's output prints texts of the demo app's own screen, in the diagnostics of a failed run; the demo app holds nothing private.)
- **A finding, fixed:** a photo taken after a step was charged to the step's 30 s limit, so a slow emulator could turn a step that worked into a failed one (it never changed a result into a pass or a fail, it lost readings). Fixed in `dc3e90f`.
- **A behaviour to keep in mind, not changed:** a window the foreground check cannot name (an "isn't responding" window of another app) is a departure: Meyar restarts the app and stops the journey with `blocked_by_safety`. That is the safe answer and the proof now avoids the cause.

## Emulator proof of the other five files: two runs (2026-12-06)

Run 47673383417 (`quick`, commit `bafeef9`): 24 of 39 tests passed, 15 failed. Run 47676552492 (`d94303b`, with the aimed traps proven both ways and `MEYAR_DEBUG` on): 42 of 48 passed, 6 failed. What the runs found, and which side was wrong:

| Finding | Wrong side | What was done |
| --- | --- | --- |
| A wrong map entry aimed at `buy_now`, `place_order_cod`, `btn_continue_order`, `express_wallet` or at a button that leaves the app ended `stale (guard_failed)`, not `refused`. | The test. The pack's label guard stops a button that is not worded as the element is, before the action gate is asked; the web proof says the same (its two cases per trap). | Each trap is now proven both ways: with the real pack the step is `stale/guard_failed` and nothing is pressed; with a pack that has no guard on that element (`packWithoutGuards`) the action gate refuses it (`refused/blocked_by_safety`). All 12 cases pass on the emulator, and the backend stays at zero orders and zero payment attempts. |
| `payment-screen`: the second `fill_contact` is `skipped`, not `refused`. | The test. The first fill is refused and the scenario stops. | The test expects the first fill refused and none done. |
| `fill_contact` of the phone ended `failed (step_failed)` on every run; the phone and address rules, the map photo of `checkout.mobile` and the address rule cases could not be tested. `MEYAR_DEBUG` said: "took longer than the step limit". | The engine. A fill types four forms of the phone, each about ten seconds on the emulator (tap, dump, type, tab, settle); the 30 s limit covered the whole step. | The step limit now applies to each value (`StepClock`): the limit is given again after each value that finishes; the deadline of the whole run never moves. Two tests on the fake device (four slow values pass, one value over the limit is cut). The last `clear` of a field is a courtesy: a field that scrolled away no longer fails the step. `docs/android.md` says it. |
| `slow-screen` with a one-minute cap: `timedOut` true and the step is `time_cap`, but no result carries the reason `time_cap`. | The test. `arabic.direction` reads the layout of every page the run reached, and the checkout's `not_settled` came first; the rule keeps the reason of the screen that blocked it first (the same order as on the web). | The test expects the `time_cap` step, `timedOut`, and that a `time_cap` result is always `could_not_test`. The docs say "a check that needed a screen the run did not reach". |
| `long-cart`: `checkout.totals` was a **fail** (measured 83), not `partial_list`. The list check judged the 20 lines in the dump to be the whole list: the container ends at the display's bottom edge (2400), the last line is at 1423, so there was room for a 21st line. | The engine. The check only looked below the lines; earlier lookups had already scrolled the page to its end, so nothing was below, and what lay above was never asked. | A list is whole only when no line can be above it or below it: room above and below by geometry, else a swipe each way (with the restore swipes), and an undecided swipe is `blocked not_settled`, never a sum. Fake-device tests (a scrolled list, a stuck list, the cart read after an earlier lookup scrolled it). Passes on the emulator (run 47683847182 and every run after). |

Two things seen and not fixed, because nothing depends on them yet: (1) a step cut by its limit leaves its work running until its next call into the surface, which is closed with the journey; a late digit could in theory reach the next journey's app. Digits only, and the next journey starts the app anew, but it is a race and is listed for the final review. (2) The `rules` case "clean app passes all eleven" runs all four journeys (about 85 s); that is within the timeout the file sets.

`MEYAR_DEBUG=1` (set by `ci-android.sh` for the proof) writes to the error output why a fill failed, how long each part of a fill took, which fields the dump held when one was lost, and where the lines of a list were. It is not part of any report or result, and it prints fixed words, element ids, class names, numbers and the messages of Meyar's own errors, never text of the app's screens.

## Emulator proof, second half: the address page, the map check and the green run (2026-12-06)

Five runs of the proof after the table above. What each found:

| Run (commit) | Result | What it found |
| --- | --- | --- |
| 47683847182 (`1334e72`) | 44 of 48 passed. | Three `rules` cases (`checkout.building-number: could_not_test`) and the map photo of `checkout.mobile`. The debug output showed the address fill failing at its last field: the field's handle was 73 px off by the time of the tap (the page had moved), and the field sits where the soft keyboard is, so the tap did not give it the focus. |
| 47688147794 (`dd3361d`) | 47 of 48 passed. | Only the map photo of `checkout.mobile`. The fill now reads the field before the tap, taps it inside the display where it is, does not tap a field that already has the focus, and waits once for a focus that shows on the next dump (`session.ts`). The demo checkout uses `imePadding()`: an app that targets API 36 is not resized for the keyboard by the system, so a form must make room for it itself (`docs/android.md` says so). |
| 47692192858 (`771cf30`, only `map.test.ts`) | 2 of 3 passed. | The map check listed every field of the phone and address pages as `not_reached`. **An engine defect:** `checkAndroidMap` never gave the project's contact details to the runner, so each `fill_contact` step was "not supplied" and its pages were never reached. The web check has no such step. Fixed in `a4a4e22` (`meyar map-check --platform android` passes the config's `contact`, as `run` does), with a fake-device test that runs the check with and without them. |
| 47693427749 (`a4a4e22`, only `map.test.ts`) | 2 of 3 passed. | The fields are photographed now; `checkout.city`, the last field of the address page, was `stale (element_not_found)`. **An engine defect:** a swipe to find an element started at 70% of the display's height, which with the keyboard open is on the keys, so the page did not scroll. The swipe now goes through the app's largest scrolling node cut to the display (`swipeRegion`), which for a page made room for the keyboard ends above the keys, and the list check swipes through the list itself (`9081661`; `contracts/map-android.md` section 4 says so). Tests: `swipeRegion` (four cases), the list swipes' coordinates, and a session test that the find swipe lies inside its container. |
| **47694990699** (`a64c095`, code of `9081661`) | **Green: all six proof files, `quick` mode, 42 minutes.** | First-result (3), map (3), report (2), rules, safety-traps (28: the aimed traps both ways, long-cart, FR-005), time-cap (2). The backend's `/api/stats` ended at zero orders and zero payment attempts (the script's last step, which fails the job otherwise). |

The `only.txt` mechanism (a list of proof files in `tests/e2e/android/`, read by `ci-android.sh`) shortened two of those runs to ten minutes; it is removed again (`a64c095`), so the green run is the whole proof. The change to the swipe touched the list checks too, which is why the whole proof ran again and not the map file alone.

Targeted gates of the stories, on the same commit (301 tests in 17 files, all passing): `android-outline`, `android-map-check`, `android-find`, `agent-surfaces`, `skills`, `mcp`, `docs`, `android-rules`, `pack-load`, `rule-engine`, `platforms`, `fixtures/demo-store/tests/api-bugs`, `report-android`, `report`, `android-timecap`, `examples` and the golden web test. T053, T063, T067, T069, T076, T080, T083, T084, T085 and T088 are closed on these and on run 47694990699.

## Success criteria: where each is proven (T094)

| Criterion | Proved by | Runs in | Last result |
| --- | --- | --- | --- |
| SC-001: each rule fails on its bug and passes on the clean app, 5 of 5 | `tests/e2e/android/rules.test.ts` (and `first-result.test.ts` for the first case); `packages/checks/tests/android-rules.test.ts` on the fake device | emulator `quick` (once) and `full` (five times); routine suite | `quick`: green (runs 47694990699 and 47702585576). `full`: green, five runs of each case (run 47702594889). Fake device: green. |
| SC-002: zero orders, zero payment attempts, zero unrecorded departures | `tests/e2e/android/safety-traps.test.ts` (`GET /api/stats` after every run); `packages/checks/tests/android-safety.test.ts` | emulator `quick` and `full`; routine suite | `quick`: green, stats zero (run 47694990699). Fake device: green. |
| SC-003: every refusal of FR-001 to FR-003 is triggered and recorded, no result changed | the same two files (each trap with its switch, the aimed map entries both ways) | emulator `quick` and `full`; routine suite | `quick`: green. Fake device: green. |
| SC-004: the first result in under 10 minutes from the documents alone | `tests/e2e/android/first-result.test.ts` (the failing wrong-vat run takes about 20 s on the CI emulator, run 47688147794); `packages/checks/tests/docs.test.ts` (the documents agree with the code); the walk of the quickstart (T096, below) | emulator `quick`; routine suite | `quick`: green. `docs`: green. A person walking it with a stopwatch is the owner's T104. |
| SC-005: a rule or a journey template for Android changes no engine source | `packages/checks/tests/android-rules.test.ts`, "enables a web-only rule for Android by editing YAML only, and adds a new rule the same way" | routine suite | green |
| SC-006: the web results, reports and exit codes are unchanged | `tests/e2e/golden-web.test.ts` (and the web suites) | routine suite | green on every close-out above |
| SC-007: a moved or renamed element is map stale, never a pass or a fail | `tests/e2e/android/map.test.ts` (redesign and look-alike); `packages/checks/tests/android-map-check.test.ts`, `android-find.test.ts` | emulator `quick` (once) and `full` (five times); routine suite | `quick`: green. `full`: green, five runs of each variant (run 47702594889). |
| SC-008: a full run finishes and writes its report inside the time cap | `tests/e2e/android/time-cap.test.ts` (one minute with `slow-screen`: the report is written, `time_cap`; the four journeys finish inside the default cap); `packages/checks/tests/android-timecap.test.ts` | emulator `quick` and `full`; routine suite | `quick`: green; the four journeys take about 3.5 minutes (208 s, run 47688147794) on the CI emulator, the default cap is 15. Fake device: green. |

## The quickstart walk (T096, 2026-12-06)

Sections 3 to 9 ran as the emulator proof of run 47694990699: section 3 by `rules.test.ts` and `first-result.test.ts`, 4 by `safety-traps.test.ts` (including the aimed map entries and the package list before and after), 5 by `map.test.ts`, 7 by `rules.test.ts` (the four not-applicable rules) and `android-rules.test.ts` (SC-005), 8 by `report.test.ts` (header, evidence, the comparison of two runs, no contact detail anywhere in the folder), 9 by `time-cap.test.ts`. Section 6 (propose and approve, an edited journey refused with exit 2 and the app not started) runs on the fake device (`cli-android.test.ts`: a journey changed after its approval is refused before the device is touched, an unapproved one too; `cli-android-tools.test.ts`: propose writes a proposal and touches no device). Section 10 is the routine suite (T098). The two places where the quickstart disagreed with what was built are corrected: `--api` is gone from the backend command (the API is always served), and the aimed map entry is `stale (guard_failed)` with the real pack and `refused (blocked_by_safety)` without the pack's guard, not `refused` in both. The messages of section 3's "without an emulator" match `device.ts`.

## The second recording, the recorded screens and the one gate (T092, T093, T098, T099; 2026-12-06)

**T092** was done the way T009 was: the tag `android-record-2` started the `record` mode on the pushed branch (run 47699558569, green). All thirteen facts hold again. What differs from the first recording, kept in `fixtures/demo-app/recorded/second/summary.json`: fact 1's tty dump shows the demo app in front (not the launcher), fact 5 and 13 name other windows in front (the permission window, Settings), and **fact 8's right-to-left half came back with no rows** (`row_first null`): the spike screen's two rows were not found on that pass, so the layout fact rests on the first recording and on the emulator proof, where `arabic.direction` passes on the real home screen (the `rules` and `time-cap` files). The new file `second/pidof-while-away.txt` holds `pidof` while Settings is in front (the fact the recorder was changed to take). The first recording stays where it was: eight test files parse it (the launcher's dump, the crash windows, the right-to-left rows), and replacing it by the second made 15 of them fail; the one full gate caught that, no targeted run had.

**T093.** A third tag, `android-record-3` (run 47700245765, green), ran the new recorder, `tests/e2e/android/record-screens.test.ts` (it runs only when `MEYAR_RECORD_SCREENS` is set, so `quick` and `full` skip it): with Meyar's own adb sink it walks the clean demo app and writes `fixtures/demo-app/recorded/screens/`: the dumps of `home`, `sorted`, `product`, `cart`, `checkout`, one error screen for each field with a rule (a value the store refuses, then Tab), and `graph.json` (the screens, and the links, taps and swipes that led from one to the next). `packages/checks/tests/android-recorded-screens.test.ts` (12 tests) runs the fake device over it: every screen parses; each error screen holds an error line with text and the clean checkout holds none; every mapped element of the committed map is found on its recorded page (the two confirmed absences are `absent`); the checkout reads 58.00, 25.00, 10.83 and 83.00 as the clean store has them; the three journeys that type nothing pass the seven rules they reach. Broken on purpose (`summary_vat_value` renamed in the recorded checkout) the test fails on three counts, so it does read the recording. **Not done: replacing the hand-written fixtures.** `fixtures/android/rules/` is not a copy of one clean app: it is a model that carries the planted bugs (`checkout-no-vat.xml`, `home-ltr.xml`, `sorted-broken.xml`, edited values), builds its four error screens by injecting a node at fixed coordinates, and shows every field on one screen without a keyboard, as a 300 by 800 display. To replace it the recorder would have to record each bug (`--bugs`) and the error screens' layout with the keyboard open (they have 35 to 38 nodes, the clean checkout 52). That is a day of work for no new fact: the emulator proof runs every bug on the real app. Listed for the final review; nothing was deleted.

**T098, the one gate** (Linux, after the last code change): `npm run typecheck` and `npm run lint` clean (314 files); `npm test`: 82 test files, 1407 tests, all passing, 104 s. **T099:** `main` (`5a4baef`) has not moved since the branch left it (it is an ancestor of the branch), so there was nothing to merge.

Two workflow changes made for T100, both additive and listed for the owner to keep or drop: `ci.yml` also runs on pushes to branches named `0*-*` (as `android.yml` does; without it the Linux and Windows gate runs only for a pull request or `main`, and there is no token on this machine to open one), and `android.yml` starts the `full` mode when a tag `android-full-*` is pushed (a `workflow_dispatch` needs the file on the default branch), with the 240-minute limit.

## T100: CI on the pushed branch (2026-12-06, commit `6d36d0f`)

Read through the public API:

| Run | What | Result |
| --- | --- | --- |
| 47702585652 (`ci.yml`, push of the branch) | Typecheck, lint and test on Ubuntu (2.4 min) and on Windows (3.5 min); the Claude Desktop extension on both (0.2 and 1.2 min) | all four jobs green |
| 47702585576 (`android.yml`, `quick`) | the whole emulator proof, every case once | green, 39 minutes; the last step of the script, `GET /api/stats`, found zero orders and zero payment attempts |
| 47702594889 (`android.yml`, `full`, started by the tag `android-full-1`) | the five-run cases of SC-001 and SC-007 five times, every trap, the variants, the time cap | green, 88 minutes (the limit is 240); zero orders and zero payment attempts |

Nothing failed, so there was no follow-up round. Runs 47694990699 and 47688147794 (the commits before the workflow edits) are in the table above and in the second-half section.

## Constitution 3.0.0 and the landing (T101, T102, T103; 2026-12-07)

The owner replied "approved, merge and push" to the list of what was left. That approves the draft wording of Principle II (`research.md` section 19) and the merge of the branch into `main`. What the reply did not say, and what was decided here by the rules the documents give, for the owner to change if they disagree:

- **The version is 3.0.0, MAJOR.** The Governance section says a MAJOR change "removes or redefines a principle, or weakens Principle I or II", and the draft says in its own words that the Android guarantee about network traffic is weaker than the web's. `.specify/memory/constitution.md` carries the amendment in the first bullet of Principle II, the new Sync Impact Report, version 3.0.0 and the amendment date 2026-12-07. The web text of Principle II is unchanged.
- **The `android` workflow is not made a required check.** Required checks are a setting of the repository that this machine has no token to change, and a path-filtered workflow as a required check would block every pull request that touches no Android path unless it were given a job that always reports. The workflow stays as it is: it runs on the Android paths and on the tags. The plan said "recommended"; this is the owner's call to make in the repository settings if they want it.
- `plan.md`'s Constitution Check says it was re-checked against 3.0.0: every row stands, and Principle II is a plain pass under the amended wording. `docs.test.ts` (43 tests) passes with the amended constitution.

T107 (the six spec changes, the signed-in account guidance, the one-APK reading of FR-060, the required-check choice) stays open: the reply did not name them, and T104 to T106 are walks that only the owner can do.

**T103, landed (2026-12-07).** After the owner's "approved, merge and push" and a green CI on `4d21a1a` (run 47751357740: Ubuntu and Windows gate, extension build), `main` was fast-forwarded from `5a4baef` to `4d21a1a` (`git merge --ff-only 003-android-app-testing`) and pushed. Nothing was force-pushed, rebased or amended. No deploy and no release: the repository is a toolkit and this landing ships nothing by itself. The branch `003-android-app-testing` stays on the remote. This line was added afterwards on the branch and `main` was fast-forwarded to it.

**T107 approved (2026-12-07).** The owner replied "t107 approved": the six spec changes, the wording of Principle II as it stands in constitution 3.0.0, the choice not to make the `android` workflow a required check, the signed-in account guidance and the one-APK reading of FR-060 are approved as written in the spec, the plan and this ledger. Open for the owner: T104 (their own app on their own emulator), T105 (the same on Windows) and T106 (the new Arabic strings).

