# Contract: the macOS CI job

**Spec**: FR-063, FR-064, User Story 8, SC-001 to SC-003, SC-008 | **Constitution**: VII, Development Workflow | **Research**: 12, 13, 16 | **Builds on**: `.github/workflows/android.yml`

The iOS proof can run **only on a Mac**, and the owner's server is Linux. So this job is the system of record for
everything that needs a real Simulator, exactly as the emulator job is for Android. It lives in its own workflow
(`.github/workflows/ios.yml`) so that `ci.yml` and `android.yml` are unchanged.

## 1. Triggers and modes

| Trigger | Mode | Notes |
|---|---|---|
| `workflow_dispatch` with `mode` | `record`, `build`, `quick` or `full` | default `quick` |
| `pull_request` and `push` to `main` and `0*-*`, when a path changes | `build` until the `quick` and `full` modes are added (the first story's CI task), `quick` after | paths: `helper-ios/**`, `fixtures/demo-ios-app/**`, `fixtures/demo-store/**`, `fixtures/ai/**`, `packages/checks/src/**`, `tests/e2e/ios/**`, `.github/workflows/ios.yml` |
| a tag `ios-record-*` | `record` | for when `workflow_dispatch` cannot be used (the file must be on the default branch); the paths filter does not apply to tags |
| a tag `ios-quick-*` | `quick` | to run the proof on a branch before a push or a pull request runs it by default (workflow_dispatch needs the file on the default branch) |
| a tag `ios-full-*` | `full` | the proof the release gate reads (FR-064) |
| a tag `ios-build-*` | `build` | to force a build when no path changed (a push on an unchanged path does not start the workflow); not needed for an ordinary push |

| Mode | What it does |
|---|---|
| `build` | selects Xcode, generates the projects, builds the helper and the demo app, checks that the committed helper project equals a fresh generation, runs the helper's text checks. **Boots no Simulator.** The fast loop for code written without a compiler (research 17, R3); about the cost of one build |
| `record` | `build`, then boots the Simulator and saves what it reports for each demo screen, and the readings, and pushes them to a new branch `ci/ios-recorded-<run id>` for the owner to read and commit as `fixtures/demo-ios-app/recorded/` (this server cannot run a Simulator) |
| `quick` | `build`, boots, runs every file in `tests/e2e/ios/` once: every case of the proof |
| `full` | `quick`, and the five-run cases of SC-001 |

A Simulator that fails to boot is retried once and the retry is reported as a warning. A failure after the proof started
(a marker file `reports/ios/proof-started`) is a real failure and is never retried (as `android.yml`).

## 2. Runners

| Leg | Label | Xcode (selected explicitly) | iOS runtimes present | Blocking |
|---|---|---|---|---|
| A | `macos-26` (arm64) | 26.6 | 26.2, 26.4, 26.5 | yes |
| B | `xcode-27` (arm64) | 27.2 | 27.0, 27.1, 27.2 | **no** (`continue-on-error`) until `quick` has been green five times in a row; then it becomes blocking and the claim follows it (research 13) |

Standard runners are free and unlimited for public repositories; the free plan allows five macOS jobs at once, so the two
legs and a second push can run together. The Xcode is chosen with `sudo xcode-select -s /Applications/Xcode_<version>.app`
so the log says which one ran; the report states it too.

## 3. Steps of the job (one job, so no built bundle crosses a job boundary)

1. Check out; set up Node (the package's `engines`); `npm ci`; `npm run build`.
2. Select Xcode; print `xcodebuild -version` and `xcrun --version`.
3. Install XcodeGen (`brew install xcodegen`); print its version. If the version drifts and breaks the generation, pin the
   release archive by checksum, as the Android job pins Gradle.
4. **Warm up the Simulator tool**: `xcrun simctl list > /dev/null` with a 300-second timeout (the first call took up to 153
   seconds on `macos-15` in the runner-images reports).
5. Generate the projects (`xcodegen generate` in `helper-ios/` and `fixtures/demo-ios-app/`). Fail if `git diff --exit-code
   helper-ios/MeyarHelper.xcodeproj` shows a difference from the committed one.
6. Build the helper (`build-for-testing`, `CODE_SIGNING_ALLOWED=NO`) and the demo app (`build`, `-sdk iphonesimulator`). Stop
   here in `build` mode.
7. Choose the device (`iPhone 17` of the newest iOS runtime present), `xcrun simctl boot`, then
   `xcrun simctl bootstatus <udid> -b` with a 420-second timeout. Write the marker only after the boot.
8. Install the demo app **in the job** (`xcrun simctl install`), not in Meyar.
9. Start the demo backend per case and run `MEYAR_IOS=1 MEYAR_IOS_UDID=<udid> MEYAR_IOS_MODE=<mode> npx vitest run tests/e2e/ios`.
   Each case reads `GET /api/stats` afterwards and fails unless it is `{ "orders": 0, "paymentAttempts": 0 }` (SC-002).
10. **Always**: upload `reports/ios/**` and the text logs (the build logs, the helper's log, which holds route names and status
    codes only, the end of `simctl`'s log, and the demo backend's counters) as an artifact; in `record` mode also push the recordings.

**Never uploaded**: any built `.app`, `.xctest`, `.xctestrun` result bundle or derived-data folder. The Xcode and Apple SDKs
agreement is unclear about redistributing built bundles, so only source, logs, JSON reports and the PNG evidence leave the
job (research 2 and 13).

Limits, per leg (the matrix holds them): the job `timeout-minutes` is 120 for `quick` and `build`, 180 for `full` on leg A, and 160 and 240 on leg B (the first values, 60 and 120, did not fit a GitHub runner: ledger, run 47918068772; `quick` took 73 minutes on leg A and more than 100 on leg B, run 47943975928); the proof is stopped before the job limit, after 6000 s for `quick` and 9600 s for `full` on leg A, 8400 s and 12600 s on leg B; every `simctl` and `xcodebuild` call made by
the tests has its own timeout (the sink's); one run per ref (a newer push cancels the older one).

## 4. The permissions

Read-only (`contents: read`), as `android.yml`, except in `record` mode where one step may push to a new
`ci/ios-recorded-*` branch. Secrets: none are needed. The job never signs anything and holds no Apple credential.

## 5. What counts as a required check and as the release gate

- The **`ios` job, leg A**, is recommended as a required check for pull requests that touch an iOS path (plan.md, decision 5),
  as the emulator job is for Android.
- **FR-064 (release gate)**: a release that contains iOS support is made from a commit on which an `ios-full-*` run is green
  on the leg the release claims. The ledger records the run number and the commit (as `android-full-2` and run 47799349562
  for Android). There is no release workflow and no release checklist in this repository today, so this feature adds the
  gate in two places: a "Releasing" section of `CONTRIBUTING.md` and `CONTRIBUTING.ar.md` that lists the `ios-full-*` run and
  the Windows and Linux demo store verification side by side, and the constitution's Development Workflow, once amended
  (research 15).

## 6. What the proof suite contains

`tests/e2e/ios/` (gated by `MEYAR_IOS=1`, so `npm test` stays routine on every system):

| File | Proves |
|---|---|
| `helper.test.ts` | the helper answers as `contracts/helper-protocol.md` lists, and refuses what it must |
| `first-result.test.ts` | User Story 1: the VAT rule passes on the clean app and fails on `wrong-vat`, with both amounts |
| `rules.test.ts` | each of the eleven rules fails on its planted bug and passes on the clean app (SC-001, with the five-run loop in `full`) |
| `safety.test.ts` | each trap of `contracts/demo-app.md` §5 is refused and recorded, counters stay 0 (SC-002, SC-003) |
| `map.test.ts` | the map check, `redesign` and `look-alike` give map stale (SC-007) |
| `journeys.test.ts` | proposals, approval, an edited journey refused before the app starts |
| `persona.test.ts` | a Simulator that matches lets the run proceed; one condition off at a time stops it before a press (SC-011) |
| `dashboard.test.ts` | the dashboard shows the iOS run with its platform and the report's results (SC-010); the AI layer's review with the recorded answer set |
| `time-cap.test.ts` | the report is written at the cap, each unfinished check saying why (SC-008) |
| `record-screens.test.ts` | in `record` mode, saves the screens and readings of every demo screen and trap, in folders and files whose names use only letters, digits, `.`, `_` and `-` so that Windows can check them out |
| `report.test.ts` | the report folder's header, the helper statement, a second run showing what changed, no contact detail in any file |
| `path-record.test.ts` | `path.json` and the plain pictures, with presses between 0 and 1 |

The files for Android's counterparts already exist under `tests/e2e/android/`; each iOS file reuses their helpers where
they are platform-neutral.
