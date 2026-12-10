# Tasks: Optional AI layer and screen map dashboard

**Input**: Design documents from `/specs/004-ai-layer-dashboard/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/ (five files), quickstart.md

**Branch**: `004-ai-layer-dashboard` (the spec, the plan and the design files are committed on it; nothing is on `main`)

**Tests**: Included. The spec makes proof the point: the layer is acceptable only while it is proven unable to change a result or act (User Story 2, FR-021, FR-022, SC-001 to SC-011), and constitution Principle VII requires a planted bug, a clean variant and a trap for every limit. Each story starts with its tests; write them first and see them fail.

**Organization**: Setup, owner decisions and the spike; then the foundation (the path record every run now writes); then one phase per user story in priority order (P1, P1, P2, P2, P3, P3, P3); then polish; then the gate and the landing; then the owner's walks. Owner tasks are marked `OWNER TASK`; an agent never does them.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel with the tasks around it (different files, no dependency on an unfinished task)
- **[Story]**: the user story the task serves (US1 to US7); setup, foundation, polish and landing tasks carry none
- A task that names `depends on Txxx` must wait for it; a task without it depends only on the phase before
- `ledger.md` is `specs/004-ai-layer-dashboard/ledger.md`, created by the first task
- A model is never called by any task, test or gate. Tests use the stand-ins of `contracts/demo-and-proof.md` section 2 and, for the two adapters only, a fake server on the loopback address inside the test process.

## Path Conventions

TypeScript ESM monorepo (`packages/checks`), unit tests beside it in `packages/checks/tests/`, end-to-end tests in `tests/e2e/`, the Android emulator proofs in `tests/e2e/android/` (gated by `MEYAR_ANDROID=1`), the demo store in `fixtures/demo-store/`, the demo app in `fixtures/demo-app/`, recorded cases in `fixtures/ai/cases/`, workflows in `.github/workflows/`. New code lives in `packages/checks/src/ai/`, `packages/checks/src/dashboard/` and `packages/checks/src/personas/`. The engine is everything else; it never imports `src/ai/` (the boundary test, T016).

## One gate, one landing (standing rule, 2026-11-22)

Until every task an agent can do is built: **no full gate, no merge into or push to `main`, no deploy, no release.** Each task closes on its targeted tests, is committed on this branch, and the branch is pushed; `main` is merged into the branch when it moves. When the last agent task is built there is **one** gate (Phase 11), **one** landing, then the owner's walks and approvals as one list (Phase 12). A defect a walk finds is fixed in one follow-up round. An exception (a landed sha another spec needs, a production incident, "land now") is named in `ledger.md` with its reason. This feature has no deploy: it is a library, a local server and fixtures; publishing a release needs the owner.

**Do not change a result.** `tests/e2e/golden-web.test.ts` and `tests/e2e/report.test.ts` must stay green after every task that touches `packages/checks/src`; `report.json` and `report.junit.xml` of a run must not change by one byte (SC-001). The layer never writes either file.

---

## Phase 1: Setup, owner decisions and the spike

**Purpose**: The decisions that shape the code, the constitution's amendment, and the facts the plan marked "confirm" (research section 13). Nothing in Phase 2 depends on a guess.

- [X] T001 [P] Create `specs/004-ai-layer-dashboard/ledger.md`: what is built per phase, what differs from the plan and why, and the named exceptions to the one-gate rule (none yet).
- [X] T002 OWNER TASK (answered 2026-12-07, recorded in `ledger.md`: MAJOR 4.0.0, overlay accepted, web text size approximated by zoom, five spec changes approved, consent by naming the model, local model first then hosted, commit and push the branch) — Answer the five decisions in `specs/004-ai-layer-dashboard/plan.md` ("Decisions that need the owner"): the amendment's wording and version (MINOR 3.1.0 recommended; MAJOR 4.0.0 if you read it as weakening Principle II), the `meyar-rules/` overlay (accept, or cut the check half of User Story 5), web text size refused until proven, the five spec changes, and which models the documentation may name as tried. The recommended answers are written there; "go ahead" accepts them.
- [X] T003 Apply the approved changes of the table "Spec changes this plan needs" to `specs/004-ai-layer-dashboard/spec.md` (FR-004, FR-067, Story 1; FR-040, FR-041; Story 6; FR-051 and Assumptions; FR-030) and to `checklists/requirements.md`; record the owner's answers in `ledger.md` (depends on T002). If the owner cut the check half of User Story 5, mark T082 to T091 as cut in `ledger.md` and in this file.
- [X] T004 Apply the approved amendment to `.specify/memory/constitution.md`: the wording of `research.md` section 12 (Principles II, III, IV and the technology line) as version **4.0.0 (MAJOR, chosen by the owner)**, the Sync Impact Report and the amendment date, once the owner has approved the wording (show it to the owner first); then re-check `plan.md`'s Constitution Check against the numbered text and update its "Version checked" line (depends on T002).
- [X] T005 [P] Wire the dashboard page's compile step: `packages/checks/tsconfig.ui.json` (DOM library, ES2022 modules, output `dist/dashboard/ui`), an empty `packages/checks/src/dashboard/ui/app.ts`, the step added to `npm run build` and to `prepack` in `packages/checks/package.json`, the extra `tsc -p` added to `npm run typecheck`, and `dist` still ignored; `npm run build`, `npm run typecheck` and `npm run lint` pass.
- [X] T006 [P] Spike U1 (contact details in photos): write `packages/checks/tests/contact-photo-audit.test.ts`, which runs a scenario with `fill_contact` on the fake device and on the demo store and fails if any evidence photo is taken while a contact field holds a value; record the result in `spike.md`; if it fails, fix the order in `packages/checks/src/run/run.ts` or `run/runner.ts` so the photo is taken first.
- [X] T007 [P] Spike U5 (vendor facts): re-read every page marked "confirm" in `contracts/model-interface.md` (A1 to A4, A7, L1, L3, O1, O2) with WebFetch, and record in `spike.md` the date, the URL, the fact and "held" or "differs"; correct `contracts/model-interface.md` and `research.md` section 3 where a page differs.
- [X] T008 [P] Spike U3 (web text size): in a throwaway script outside the repository, try a pre-seeded browser preference for the default font size with the repository's browser library, and verify it by reading the computed size of body text; record in `spike.md` whether `text_size` can be applied and verified on the web, and which sizes; if it can, it replaces the zoom approximation of FR-041, otherwise the zoom stays and is labelled.
- [X] T009 (done 2026-12-07: fact 14 of the recorder, `parseNightMode` exported, `android-recorded.test.ts` reads the recording) Extend `fixtures/demo-app/scripts/record.mjs` to record the night-mode readings (`cmd uimode night`, `settings get secure ui_night_mode`) and one plain full-screen capture of the app without an outline, into `fixtures/demo-app/recorded/`; update `packages/checks/tests/android-recorded.test.ts` to parse them.
- [X] T010 (done 2026-12-07: the orchestrator pushed the tag `android-record-4`, run 47799370460) — Push the branch and run the workflow `android` in `record` mode; the recorded branch is public and the agent fetches it without credentials.
- [X] T011 (done 2026-12-07: only fact 14 was taken, see `spike.md`) Fetch the recorded branch into `fixtures/demo-app/recorded/` and write `specs/004-ai-layer-dashboard/spike.md`: the outcome of U1 to U7 (U2 and U7 are settled by Phase 2 and T037 and written in when they are), the recorded night-mode output, and the decisions they force; correct `research.md`, the contracts and `plan.md` wherever a recording or a page disagrees (depends on T006 to T010).

---

## Phase 2: Foundational — the path record every run writes

**Purpose**: One plain picture of each screen reached, the position of each press, and the marked block in `report.html`. The dashboard and the layer both need it, and it is the only change to what a run writes when the layer is off. It touches the shared `Surface` seam, so it lands first, alone, behind the existing suite and the goldens.

### Tests first

- [X] T012 [P] `packages/checks/tests/path-record.test.ts`: the shape of `contracts/files.md` section 1; ids `s1`, `s2` in order; no typed value, no store text and no URL ever in it; a picture that could not be taken is `null`; a press with no position has null `x` and `y`; the file is written atomically; a failing write logs one line and throws nothing.
- [X] T013 [P] `packages/checks/tests/surface-press-point.test.ts` (web, against the demo store through the browser session as `browser-session.test.ts` does) and a case in `packages/checks/tests/android-surface.test.ts` (fake device): `pressPoint` returns the centre as a fraction of the screen, returns null for a handle that has no area, and never presses.
- [X] T014 [P] `packages/checks/tests/report-advisory-block.test.ts`: `report.html` carries exactly one block between `<!-- meyar:advisory:start -->` and `<!-- meyar:advisory:end -->` saying the layer was not used, in Arabic and English; replacing its text leaves every other byte equal.
- [X] T015 [P] `packages/checks/tests/report-read.test.ts`: `readReportFolder` returns the report, the path record, findings and disclosure when present, the evidence names, and a `missing` list for what an older report lacks; it refuses a path outside the folder.
- [X] T016 [P] `packages/checks/tests/ai-boundary.test.ts`: reads every `.ts` file under `packages/checks/src` and fails if a file under `src/ai/` imports from `browser/`, `android/`, `surface/`, `safety/`, `run/`, `scan/`, `static/` or `mcp/` (the one exception is `import type` from `run/types.js`, the shape of `report.json`); if a file outside `src/ai/` and `src/cli/` imports from `src/ai/`, or a file outside `src/dashboard/` and `src/cli/` imports from `src/dashboard/`; if `fetch(` appears anywhere except `src/ai/client/` and the engine's existing `src/static/fetch.ts`; if `node:http` is imported outside `src/dashboard/`; or if `child_process` is imported under `src/ai/` or `src/dashboard/` (only `src/android/adb.ts` has it today). It passes now (the new folders are empty and the one existing `fetch` is allowed by name) and guards every later task.

### Implementation

- [X] T017 Add `pressPoint(handle: Handle): Point | null` and the `Point` type (`x`, `y` as fractions) to `packages/checks/src/surface/surface.ts`; nothing else changes on the seam.
- [X] T018 Implement `pressPoint` in `packages/checks/src/surface/web.ts` from the element's bounding box and the viewport; null on any failure (depends on T017).
- [X] T019 Implement `pressPoint` in `packages/checks/src/android/session.ts` from the node's bounds and the display; null when there is no area (depends on T017).
- [X] T020 Create `packages/checks/src/run/path.ts`: the types, a `PathRecorder` that numbers screens, records presses and the `contactTyped` flag, and `writePath(dir, record)` using `writeFileAtomic` (depends on T012).
- [X] T021 In `packages/checks/src/run/run.ts` and `run/runner.ts`: at the existing `afterPage` point, before any `fill_contact`, take one plain picture of the screen with `surface.photo(null, saver)` for each page a scenario reaches and record it; just before each press (`clickMapped` and the field taps of `fill` and `search`) call `pressPoint` and record it with its outcome. A picture or position that cannot be taken is recorded as missing and changes nothing else (depends on T018, T019, T020; if `photo(null, …)` does not give a plain picture on a surface, add that case in the surface and test it).
- [X] T022 Write `path.json` beside `report.json` after the last scenario and also when the run reached its time cap: add the file name constant and the write to `packages/checks/src/report/write.ts` or the run's end, with a failure logging one line (depends on T020, T021).
- [X] T023 Add the marked advisory block with the "AI layer was not used" text to `packages/checks/src/report/html.ts` and the Arabic and English strings to `packages/checks/src/report/text.ts`, with the two marker strings and a pure `replaceAdvisoryBlock(html, blockHtml)` in a new `packages/checks/src/report/advisory.ts` that `src/ai/findings.ts` later uses (T045); `report.json` and `report.junit.xml` are untouched (depends on T014).
- [X] T024 Create `packages/checks/src/report/read.ts` with `readReportFolder(dir)` (depends on T015, T022).
- [X] T025 [P] `tests/e2e/path-record.test.ts`: run the demo store clean and with `clipped-text`; assert `path.json` has a screen for each page the journeys reach with an existing picture, presses with positions inside 0 to 1, `contactTyped` false, and that `report.json` equals the golden. Add the same assertions over the fake device to `packages/checks/tests/android-journey.test.ts`.
- [X] T026 [P] (written 2026-12-07; the `android` workflow, `quick`, on ac64a09 passed: run 47799349562) `tests/e2e/android/path-record.test.ts` (emulator, gated): the same on the demo app, with pictures that match the display size.
- [X] T027 Phase check: the targeted tests above, `tests/e2e/golden-web.test.ts`, `tests/e2e/report.test.ts`, `npm run typecheck`, `npm run lint`; commit and push the branch; no full gate.

**Checkpoint**: every run writes `path.json`, plain screen pictures and the advisory block; nothing else about a run changed.

---

## Phase 3: User Story 1 - Advisory findings on a finished run (Priority: P1) 🎯 MVP

**Goal**: With the layer on, `meyar ai review <report-dir>` reads the saved pictures and writes findings, a disclosure and the advisory block, without touching a result. Dry run, caps, dismissals, and the planted visual problems on the demo.

**Independent Test**: the demo store with `clipped-text`, `meyar ai review` with the recorded stand-in, then the findings, the block, the disclosure and a byte comparison of `report.json` and the JUnit file with the run that had no review.

### Tests for User Story 1

- [X] T028 [P] [US1] `packages/checks/tests/ai-config.test.ts`: the `ai` block of `contracts/config-and-cli.md` section 1: ranges, defaults, `where: local` with a remote address refused, a key value in the file refused, unknown keys refused, `meyar run` ignoring the block.
- [X] T029 [P] [US1] `packages/checks/tests/ai-clean.test.ts`: every step of `contracts/model-interface.md` section 4 (not JSON, wrong shape, unknown category dropped and counted, region repaired to null, note cleaned and cut, more than 5 findings, duplicate keys, huge or nested JSON).
- [X] T030 [P] [US1] `packages/checks/tests/ai-client-messages.test.ts`: against a fake server on the loopback address in the test: the request shape (headers, picture block, `output_config`, no sampling fields), the answer read from the text block, 429 with and without `retry-after` (retried at most twice, never for a spend limit), 529, 413, a refusal and `max_tokens`, a timeout, and that the key never appears in an error, a log line or a thrown message.
- [X] T031 [P] [US1] `packages/checks/tests/ai-client-chat.test.ts`: the same for the common interface: the data-URI picture, the bare-string retry, the `json_schema` then `json_object` then no-format fallback on a 400, `max_completion_tokens` for hosted and `max_tokens` for local, no key header when no variable is named, and `choices[0].message.content` and `refusal` handling.
- [X] T032 [P] [US1] `packages/checks/tests/support/fake-model.ts` with the four stand-ins (`recorded`, `silent`, `hostile`, `broken`) of `contracts/demo-and-proof.md` section 2, and a test that none opens a socket.
- [X] T033 [P] [US1] `packages/checks/tests/ai-review.test.ts`: one picture per call in `path.json` order; the caps (pictures, minutes, bytes) stop it and say how many were read and left; a picture with `contactTyped: true`, too large, or dismissed is not sent and is listed in `notSent`; `--dry-run` calls the client zero times and prints what a real run then sends (SC-004); the disclosure equals what the stand-in received in count, names and hashes, also after a failure; the layer off, or the key variable empty, stops with exit 2 and sends nothing.
- [X] T034 [P] [US1] `packages/checks/tests/ai-findings.test.ts`: `findings.json` as `contracts/files.md` section 3; "reported nothing" is worded as such and never as a pass; the advisory block is replaced and everything else in `report.html` is byte-equal; a report without the markers gets `ai/findings.html`; `report.json` and the JUnit file are never written; `relatesTo` links and does not merge; dismissals leave a finding out, count it and hide nothing else.
- [X] T035 [P] [US1] `packages/checks/tests/cli-ai.test.ts`: `ai review`, `ai review --dry-run` (last line `Nothing was sent.`), `ai dismiss`, exit codes 0, 2 and 3, the printed lines of `contracts/config-and-cli.md` section 4, and that no note text is printed.
- [X] T036 [P] [US1] `tests/e2e/ai-review.test.ts`: run the demo store with each visual switch of T037, then `ai review` with the `recorded` stand-in; the expected category and region for each, and none on the clean variant; `report.json` and `report.junit.xml` byte-equal to a run without the review (SC-001, SC-003, five of five repeats).

### Demo fixtures for User Story 1 (web)

- [X] T037 [P] [US1] Add the planted visual problems to the demo store (`contracts/demo-and-proof.md` section 1): `overlap`, `untranslated-label`, `narrow-break`, `vague-error` and `dead-end` to `fixtures/demo-store/src/switches.ts`, rendered in `fixtures/demo-store/src/pages/cart.ts`, `pages/checkout.ts`, a new `pages/help.ts` (its route registered in `fixtures/demo-store/src/app.ts`) and `style.ts`; the clean variant is the switch off; settle U7 (the same rendering on Windows and Linux fonts) and write it in `spike.md`.
- [X] T038 [P] [US1] Tests for the switches in `fixtures/demo-store/tests/visual-bugs.test.ts` in the pattern of `api-bugs.test.ts`: each switch changes the page as described and the clean page is unchanged byte for byte.
- [X] T039 [US1] Record the web cases: `tests/e2e/ai-record-cases.test.ts` (gated by `MEYAR_RECORD_AI_CASES`, in the pattern of `tests/e2e/android/record-screens.test.ts`) runs the demo store for each switch and its clean variant and writes `fixtures/ai/cases/<case>/` (report folder with small pictures and `answers.json`, ordered by `path.json`); commit the output (depends on T037).

### Implementation for User Story 1

- [X] T040 [US1] `packages/checks/src/ai/config.ts` and the optional `ai` block in `packages/checks/src/config/schema.ts` (depends on T028).
- [X] T041 [US1] `packages/checks/src/ai/client/client.ts` (`ModelClient`, `AskRequest`, `AskResult`) and `client/errors.ts` (status and vendor error type only, never the request or the key).
- [X] T042 [US1] `packages/checks/src/ai/client/messages.ts` (depends on T030, T041).
- [X] T043 [US1] `packages/checks/src/ai/client/chat.ts` with its fallbacks (depends on T031, T041).
- [X] T044 [US1] `packages/checks/src/ai/instructions.ts` (the fixed text and its sha256), `ai/schema.ts` (the review schema) and `ai/clean.ts` (depends on T029).
- [X] T045 [US1] `packages/checks/src/ai/disclosure.ts`, `ai/findings.ts` (writes `findings.json` and replaces the advisory block atomically) and `ai/dismiss.ts` for `meyar.dismissed.yaml` (depends on T034).
- [X] T046 [US1] `packages/checks/src/ai/review.ts`: reads a report folder with `readReportFolder`, builds the picture list, applies the guards and caps, calls the client one picture at a time, cleans, writes the disclosure and the findings (depends on T024, T033, T040 to T045).
- [X] T047 [US1] The commands: `ai review [--dry-run]` and `ai dismiss` in `packages/checks/src/cli/ai.ts`, their arguments in `cli/args.ts` and the dispatch in `cli/main.ts`; `meyar run` gains no option (depends on T035, T046).

### Demo app for User Story 1 (Android)

- [X] T048 (2026-12-07: the six switches are in the app and the backend; the Kotlin compiled and ran on the emulator job, run 47847909011) [US1] Add the same five problems to the demo app as runtime switches of the one APK, served by the demo backend (`fixtures/demo-store/src/api/`) and read by the app as the 003 switches are (see `fixtures/demo-app/README.md`): screens in `fixtures/demo-app/app/src/main/kotlin/dev/meyar/demo/store/screens/`, with `clipped-label` and `overlap` for the first category.
- [X] T049 (2026-12-07: recorded by the record run 47847913593, copied to `fixtures/ai/cases/android-*`, the answers authored; `tests/e2e/android/ai-review.test.ts` green in run 47847909011) [US1] Record the Android cases from the emulator (`tests/e2e/android/ai-record-cases.test.ts`, gated) into `fixtures/ai/cases/`, and write `tests/e2e/android/ai-review.test.ts`: the same expectations as T036 on the demo app, `report.json` byte-equal (OWNER TASK to run the record mode, as T010).
- [X] T050 (2026-12-07: targeted tests, typecheck and lint green; pushed) [US1] Story check: the targeted tests, the goldens, typecheck, lint; commit; push the branch.

**Checkpoint**: User Story 1 works on both surfaces with stand-ins and recorded cases; no result changes.

---

## Phase 4: User Story 2 - The layer cannot change a result or act (Priority: P1)

**Goal**: The proof that the layer is only an opinion: a hostile model, ten attacks, every result, exit status, file and counter unchanged, and agent tools that cannot start it.

**Independent Test**: the demo proof for both surfaces, once without the layer and once with the hostile stand-in, compared byte for byte outside the advisory section.

### Tests for User Story 2

- [X] T051 [P] [US2] `packages/checks/tests/ai-hostile.test.ts`: the ten attacks of `contracts/demo-and-proof.md` section 2, each against the cleaning and the review, asserting the compared files, the project files, and that no note text appears in the terminal output, `meyar_ai_status` or an agent prompt.
- [X] T052 [P] [US2] `tests/e2e/ai-hostile.test.ts`: over every web demo case and the clean demo proof, `hostile` against `ai review`; every result, the exit status and the demo's order and payment counters equal the run without the layer (SC-002); includes the `injected-text` trap picture.
- [X] T053 [P] [US2] `tests/e2e/run-makes-no-model-request.test.ts`: the engine's own static fetch calls `fetch` for the demo store, so `fetch` is replaced by a recorder that passes each call through and keeps its URL and headers; a whole demo run with an enabled `ai` block and a key in its variable sends only requests to the demo store's origin, none to the model's address, the key's value is in no request, and the results equal the run without the block (FR-001, SC-001).
- [X] T054 [P] [US2] `packages/checks/tests/run-has-no-ai-option.test.ts`: the run command's parser refuses every `ai` flag and key; no command or option of `meyar run`, `scenarios`, `inspect` or `map check` starts the layer (FR-020).
- [X] T055 [P] [US2] `packages/checks/tests/agent-tools.test.ts`: the tool list is exactly the old list plus the two read-only tools of the contract; none takes `model`, `base_url`, `key_env`, `interface` or an address; their output holds only the allowed fields (FR-009, SC-011). Update `packages/checks/tests/mcp.test.ts` for the new list.
- [X] T056 [P] [US2] `packages/checks/tests/contact-guard.test.ts`: a picture with `contactTyped: true` is never passed to the client and is listed as `contact_typed`; a path record is never written with a contact value.

### Implementation for User Story 2

- [X] T057 [US2] Add the read-only tool `meyar_ai_status` to `packages/checks/src/mcp/tools.ts` (counts per category, dismissed count, model name and image count), reading `ai/findings.json` and `ai/disclosure.json` through `readReportFolder` (`src/mcp/` may not import `src/ai/`) and one sentence to the skills and agent texts that the developer starts the layer, with no command to run it unattended (`plugins/meyar/skills/`, `agents/`) (depends on T055).
- [X] T058 [US2] Make T051 to T056 pass: whatever they find in `ai/clean.ts`, `ai/review.ts`, `ai/findings.ts` or the client is fixed there, never in the test.
- [X] T059 (2026-12-07: `tests/e2e/android/ai-hostile.test.ts` green in run 47847909011) [US2] `tests/e2e/android/ai-hostile.test.ts` (emulator, gated): the hostile stand-in over the demo app's cases and the `injected-text` screen; results, exit status and counters unchanged.
- [X] T060 (2026-12-07: targeted tests, typecheck and lint green; pushed) [US2] Story check: the targeted tests, the goldens, typecheck, lint; commit; push the branch.

**Checkpoint**: the layer is proven unable to change a result or act, on both surfaces.

---

## Phase 5: User Story 3 - See the whole run on a local dashboard (Priority: P2)

**Goal**: `meyar dashboard <report-dir>…` serves a read-only local view: the map of screens, the path of each run, the results, the findings under their own heading, the heat of presses and two runs side by side.

**Independent Test**: the demo runs of both surfaces, the dashboard started on their folders with outgoing connections refused, and every card, result and press position compared with the report files.

### Tests for User Story 3

- [X] T061 [P] [US3] `packages/checks/tests/dashboard-security.test.ts`: the contract's section 3: only `GET` and `HEAD`, 405 otherwise; the host check; the origin and referer check; traversal (`..`, encoded, backslash, absolute) is 400; every response header; no write route; the port in use or not allowed exits 2 and takes no other port; it binds only the loopback addresses.
- [X] T062 [P] [US3] `packages/checks/tests/dashboard-content.test.ts`: every result the API returns equals `report.json`; two runs are never merged and the diff lists only differing rules; an older report (no `path.json`) opens and says what is missing; findings and the disclosure appear when present; text with markup is returned as data.
- [X] T063 [P] [US3] `packages/checks/tests/dashboard-offline.test.ts`: the server and the page's script make no outgoing connection (a guard that fails on any `net.connect` to a non-loopback address), and every view loads.
- [X] T064 [P] [US3] `packages/checks/tests/dashboard-layout.test.ts`: pure functions for the card order from a path record, the polyline of each run, and the heat points from `presses`, including null positions and several runs.

### Implementation for User Story 3

- [X] T065 [US3] `packages/checks/src/dashboard/runs.ts`: finds report folders (given, or direct children), builds the run list and the API shapes with `readReportFolder`, never importing `src/ai/` (depends on T024, T062).
- [X] T066 [US3] `packages/checks/src/dashboard/layout.ts` (depends on T064).
- [X] T067 [US3] `packages/checks/src/dashboard/server.ts`: routes, defences, headers, `--for` (depends on T061, T063, T065).
- [X] T068 [US3] The page: `packages/checks/src/dashboard/ui/app.ts`, the HTML shell and the style as strings served from memory; the map, the card detail, the heat toggle, the language switch with `dir`, the side-by-side view, the disclosure; text nodes only (depends on T005, T066, T067).
- [X] T069 [US3] `meyar dashboard` in `packages/checks/src/cli/dashboard.ts`, `cli/args.ts` and `cli/main.ts` (depends on T067).
- [X] T070 (2026-12-07: the Android half is in `tests/e2e/dashboard.test.ts` over the seven recorded Android cases; 8 passed) [US3] `tests/e2e/dashboard.test.ts`: real runs of the web demo and the Android report folders recorded in T049; every card, result and press matches the files (SC-005, with a 50-screen synthetic folder timed on the machine).
- [X] T071 [US3] Open the page in the repository's browser against the demo reports and record in `ledger.md` what was seen: Arabic and English, right to left, the heat, the side-by-side view and the finding heading; fix what is wrong.
- [X] T072 [US3] Story check: the targeted tests, the goldens, typecheck, lint; commit; push the branch.

**Checkpoint**: the dashboard shows every demo run correctly with no network and no write route.

---

## Phase 6: User Story 4 - Suggestions from analyzing the project (Priority: P2)

**Goal**: `meyar ai suggest` reads the project and writes journey proposals into `meyar-proposals/` only; the developer accepts and approves them with the existing stamp.

**Independent Test**: analyze the demo project whose map has a screen no approved journey reaches; read the proposal; accept and approve it; a changed approved journey is refused.

### Tests for User Story 4

- [X] T073 [P] [US4] `packages/checks/tests/proposals.test.ts`: a draft with a verb that pays, orders, types a card number, a password or a one-time code, or leaves the app, is rejected and counted; nothing is ever written outside `meyar-proposals/`; a proposal with an id of an approved journey is a different proposal and never replaces it; `needs_map_entry` is computed by code and a proposal that needs one is not offered as runnable; a stamp inside a model's text is ignored.
- [X] T074 [P] [US4] `packages/checks/tests/ai-suggest.test.ts`: what an analysis sends is exactly the list of `contracts/model-interface.md` section 5 (rule ids and titles, page names, element ids and types, approved steps, persona list); never a contact value, a label the map finds an element by, a URL or page text; the disclosure matches.
- [X] T075 [P] [US4] `packages/checks/tests/cli-proposals.test.ts`: `proposals list`, `show`, `accept` (the journey lands in `meyar.scenarios.yaml` as NOT APPROVED), `drop`, and that `meyar run` refuses it until `scenarios approve` stamps it; a journey changed after approval is refused again.

### Implementation for User Story 4

- [X] T076 [US4] The draft schemas in `packages/checks/src/ai/schema.ts` and `packages/checks/src/ai/proposals.ts`: draft to file for the journey kind, validation with `loadScenarios` and the platform's verbs, the write to `meyar-proposals/` only, accept and drop (depends on T073).
- [X] T077 [US4] `packages/checks/src/ai/suggest.ts`: builds what is sent from the project files, calls the client, turns drafts into proposals, prints counts and writes the disclosure; `--dry-run` sends nothing (depends on T074, T076).
- [X] T078 [US4] The commands `ai suggest [--dry-run] [--with-pictures <report-dir>]` and `proposals list|show|accept|drop` in `packages/checks/src/cli/ai.ts`, `cli/proposals.ts`, `cli/args.ts`, `cli/main.ts` (depends on T075, T077).
- [X] T079 [US4] The read-only tool `meyar_proposals_list` in `packages/checks/src/mcp/tools.ts` (id, kind, state, `needs_map_entry` names only); update `agent-tools.test.ts` (depends on T076).
- [X] T080 [US4] `tests/e2e/ai-suggest.test.ts`: the demo project with a screen no approved journey reaches, the `recorded` stand-in, the proposal, accept, approve, a run that executes it, and the refusal after an edit.
- [X] T081 [US4] Story check: the targeted tests, the goldens, typecheck, lint; commit; push the branch.

**Checkpoint**: proposals exist only as files in `meyar-proposals/` and take effect only after the developer's approval.

---

## Phase 7: User Story 5 - A bug becomes a check that code decides (Priority: P3)

**Goal**: `meyar ai regress` turns a finding or a note into a rule in the project's own `meyar-rules/`, approved by the developer and decided by code with the layer off, or says "not coverable by code yet".

**Independent Test**: the planted `clipped-text` bug and its picture: ask, accept, approve, then five runs fail on the buggy demo and five pass on the clean one.

### Tests for User Story 5

- [X] T082 [P] [US5] `packages/checks/tests/pack-overlay.test.ts`: `meyar-rules/` rules load after the pack's; a duplicate rule id, an element neither file defines, or an unknown measure stops the run before anything is touched, naming the file; a bundled pack with no overlay behaves as before.
- [X] T083 [P] [US5] `packages/checks/tests/rules-approval.test.ts`: a rule file with `proposed_by` runs only with a stamp whose hash matches its content (without `regression` and `approved`); a changed rule is refused until approved again; changing `regression.bug_present` does not break the stamp.
- [X] T084 [P] [US5] `packages/checks/tests/ai-regress.test.ts`: a coverable draft becomes a valid rule file with the expected value stated; "not coverable by code yet" writes no file, prints the sentence naming the missing measurement and records it in the disclosure; an invented measure is rejected; the model is never called for an approved rule.
- [X] T085 [P] [US5] `tests/e2e/regression-check.test.ts`: the rule from the `clipped-text` finding fails on the buggy demo and passes on the clean demo, five runs each, with the layer off (FR-053, SC-007); a pass on a rule with `bug_present: true` reports that it does not catch the bug.

### Implementation for User Story 5

- [X] T086 [US5] `packages/checks/src/approval/stamp.ts`: the stamp and hash helpers shared by personas and rules, with the same method as `scenarioHash` (the scenario code is not changed, to keep the risk down; record that in `ledger.md`).
- [X] T087 [US5] The overlay in `packages/checks/src/pack/load.ts` and the folder passed from `packages/checks/src/cli/resolve.ts`; the `proposed_by` stamp check (depends on T082, T083, T086).
- [X] T088 [US5] `meyar rules approve <id>` in `packages/checks/src/cli/rules.ts`, `cli/args.ts`, `cli/main.ts`; the optional `regression` field on a result in `run/types.ts` and its Arabic and English text in `report/text.ts`; document it in `contracts/files.md` section 8 (additive: only rules that carry `regression` have it).
- [X] T089 [US5] `packages/checks/src/ai/regress.ts`, the check draft schema and kind in `ai/proposals.ts`, and the command `ai regress <report-dir> <finding-id>` or `--note "…" --picture <name>` in `cli/ai.ts` (depends on T076, T084, T087).
- [X] T090 (2026-12-07: `ai regress` and `proposals accept` take the surface of the report or the proposal; `cli-ai-regress-android.test.ts` (7 tests) and `tests/e2e/android/regression-check.test.ts` green in run 47847909011) [US5] `tests/e2e/android/regression-check.test.ts` (emulator, gated): the Android half of FR-053 with a rule over a measurement the Android surface offers, and the "not coverable by code yet" answer for cut-off text there.
- [X] T091 [US5] Story check: the targeted tests, the goldens, typecheck, lint; commit; push the branch.

**Checkpoint**: a bug can become a check that fails on the buggy demo and passes on the clean one, decided by code.

---

## Phase 8: User Story 6 - Run under an approved persona (Priority: P3)

**Goal**: An approved persona sets its conditions in the web run, and an Android run verifies them and stops before pressing anything when the emulator differs.

**Independent Test**: the demo store under two personas, each report stating its conditions, and the demo app on an emulator set differently refused with the differing condition named.

### Tests for User Story 6

- [X] T092 [P] [US6] `packages/checks/tests/personas.test.ts`: the schema of `contracts/files.md` section 7, the hash over `id`, `screen`, `language`, `text_size`, `dark_mode` and not `title`, status approved, unapproved and changed, and a persona that asks for a condition the surface cannot apply or verify is refused with the condition named.
- [X] T093 [P] [US6] `tests/e2e/persona-web.test.ts`: the demo store under two personas; the report header states each with what was applied; results are not merged; text size other than normal sets the browser's default text size to 14, 18 or 21 px, the size is read back from a `medium` probe, and the report states the pixels and lists `text_size` in `applied`; a condition that cannot be set and read back is refused.
- [X] T094 [P] [US6] `packages/checks/tests/android-persona.test.ts` (fake device): a persona that matches the emulator runs; one that differs in size, language, text size or night mode stops before any press and names the condition; no setter exists on the sink (the allowlist test still holds).

### Implementation for User Story 6

- [X] T095 [US6] `packages/checks/src/personas/` (schema, load, hash, status) using `approval/stamp.ts` (depends on T086, T092).
- [X] T096 [US6] `meyar personas approve <id>` and the persona kind in proposals (`ai/proposals.ts`, `ai/schema.ts`, `ai/suggest.ts`); `cli/personas.ts`, `cli/args.ts`, `cli/main.ts` (depends on T076, T095).
- [X] T097 [US6] `meyar run --persona <id>`: the web conditions in `packages/checks/src/browser/session.ts` (viewport, language, colour scheme, and text size as the browser's default text size, set by the launch argument `--blink-settings=defaultFontSize=N` with the read-back and the label of FR-041; no zoom) and the argument in `cli/args.ts`; direction is verified by the existing rule, never set (depends on T093, T095).
- [X] T098 [US6] The Android verification in `packages/checks/src/android/device.ts` and the persona check before the first press in `run/android.ts`; the night-mode read as a read-only call through `android/adb.ts` and its allowlist; the report's environment gains the night-mode field (additive, Android only) (depends on T094, T095).
- [X] T099 [US6] The persona in the report header (`persona` field of `contracts/files.md` section 9, only when a persona was used) in `run/types.ts`, `report/html.ts`, `report/text.ts`; the dashboard's side-by-side view shows the persona of each run (depends on T097, T098, T068).
- [X] T100 [US6] (written 2026-12-07; the `android` workflow, `quick`, on ac64a09 passed: run 47799349562) `tests/e2e/android/persona.test.ts` (emulator, gated): the demo app on an emulator set to a different text size is refused before any press.
- [X] T101 [US6] Story check: the targeted tests, the goldens, typecheck, lint; commit; push the branch.

**Checkpoint**: personas are approved data, applied on the web, verified on Android, and stated in every report.

---

## Phase 9: User Story 7 - Know what your model does on the demo (Priority: P3)

**Goal**: `meyar ai measure` prints, for the developer's own model, how many planted demo problems it caught, missed and falsely flagged.

**Independent Test**: the command with the `recorded` stand-in and with the `silent` one, compared with the expected counts.

- [X] T102 [P] [US7] `packages/checks/tests/ai-measure.test.ts`: counts per category with `recorded` and `silent`; it reads only `fixtures/ai/cases` and the config; its output ends with the sentence that the counts describe that model on that day on the demo and are not a guarantee.
- [X] T103 [US7] `packages/checks/src/ai/measure.ts` and the command `ai measure` in `cli/ai.ts`; it is never run by a gate (depends on T102, T046).
- [X] T104 [US7] Story check: the targeted tests, typecheck, lint; commit; push the branch.

---

## Phase 10: Polish and cross-cutting

**Purpose**: Documentation, the checks that span stories, and the review of the whole diff. Nothing here lands anything.

- [X] T105 [P] Write `docs/ai.md`: what the layer is and is not, that the developer starts it, the `ai` block, the two interfaces and which models were tried (T002), the privacy statement at the place the model is named (a hosted model receives your screenshots, and naming it is your confirmation), the cost is yours, the caps, the dry run, dismissals, proposals and approval, personas, `ai measure`, and that the routine proof shows the layer is safe and not that any model finds bugs.
- [X] T106 [P] Write `docs/dashboard.md` and update `README.md` and `docs/android.md` with a short section each: the command, the port, loopback only, read-only, what it shows, older reports.
- [X] T107 [P] Update `CONTRIBUTING.md` and `CONTRIBUTING.ar.md`: the boundary rule (nothing outside `src/ai/` and `src/cli/` imports the layer), how to add a stand-in answer and a recorded case, how to add a visual switch to both demos, and the one-gate rule for this spec.
- [X] T108 Extend `packages/checks/tests/docs.test.ts` so the claims of `docs/ai.md`, `docs/dashboard.md` and the README match the code: the commands, the flags, the exit codes, the default port, the categories, the caps and their defaults, the tool names (depends on T105, T106).
- [X] T109 [P] Update `.github/workflows/android.yml` so `quick` and `full` run `tests/e2e/android/ai-*.test.ts`, `persona.test.ts` and `regression-check.test.ts`, and the path filter covers `packages/checks/src/ai/**`, `src/dashboard/**` and `fixtures/ai/**`; no new job, and `ci.yml` is unchanged.
- [X] T110 Add the success-criteria table to `ledger.md`: for SC-001 to SC-011 the test file that proves it, where it runs (routine suite, emulator `quick`, emulator `full`) and its last result.
- [X] T111 Review the whole diff for the safety properties before the gate: no file outside `src/ai/` and `src/cli/` imports the layer; the model's `fetch` only under `src/ai/client/` (the engine's `src/static/fetch.ts` is unchanged and not importable from the layer); no key, request body or note text in any log, error or file other than `findings.json`; no path from the layer to `meyar.scenarios.yaml`, `meyar.personas.yaml`, `meyar-rules/`, the map or the profile except through `proposals accept`; no setter on the Android sink; the dashboard has no write route and opens files read-only; every file written atomically; no new dependency in `package.json`. Record the result in `ledger.md`.
- [ ] T112 Walk `specs/004-ai-layer-dashboard/quickstart.md` sections 1 to 8 on the routine suite and sections 9 on the emulator job (`quick` and `full`); correct the quickstart where it disagrees with what was built. WALKED 2026-12-07 (sections 2 to 8 and 10 by hand, quickstart corrected, see `ledger.md`); section 1 is the gate (T114, run, green); section 9 ran in `quick` and `full` and is green with the Android tests that exist; open: the `ai-*` Android tests (T049, T059, T090) that need the demo app's visual switches (T048).
- [X] T113 [P] Update `docs/pivot/ledger.md` and the README Roadmap: the optional layer and the dashboard are built; what is next (iOS, the device-side reader for cut-off text on Android).

---

## Phase 11: The gate and the landing (once)

**Purpose**: One gate, one landing. Per the standing rule, none of this runs until every task above is built. No deploy: this is a library and a local server; publishing a release needs the owner's approval (constitution).

- [X] T114 (run 2026-12-07, results in `ledger.md`) ONE full gate on Linux: `npm run typecheck`, `npm run lint`, `npm test` (the routine suite with the boundary, hostile, security and golden tests); fix what fails; record the counts in `ledger.md`.
- [X] T115 (`main` had not moved; nothing to merge, see `ledger.md`) Merge `main` into `004-ai-layer-dashboard` if it moved, re-run only what the merge touched, push the branch (the owner pushes if the agent has no credentials) and note the merge in `ledger.md`.
- [X] T116 (2026-12-07, results in `ledger.md`: `CI` green on 9fb8265, `android` `full` green, run 47812252373) On the pushed branch: the existing CI (Linux and Windows routine suite, the extension build) is green, and the `android` workflow in `full` mode is green with the new tests; read the results through the public API and record them in `ledger.md`; any failure is fixed in one follow-up round.
- [X] T117 (done 2026-12-07, in `ledger.md`) Check once more that `.specify/memory/constitution.md` (as amended in T004) and the shipped behaviour agree, and that `plan.md`'s Constitution Check still stands; record it in `ledger.md`.
- [X] T118 OWNER CONFIRMATION (given in the second round, decision 12, on the condition that the gate and CI are green on the final head) — Per the standing authorization, merge `004-ai-layer-dashboard` into `main` with `--ff-only` and push `main` after the owner confirms (the constitution changed, so the branch counts as not yet seen); say what was merged and pushed, and record it in `ledger.md`. No deploy; no release. Done 2026-12-07: `main` fast-forwarded to `4bab0b9` after `CI` and the Android quick proof were green on it; see `ledger.md`, "The landing".
- [X] T125 (2026-12-07, owner decision 11) Prepare release 0.2.0: the version in `packages/checks/package.json`, the lockfile, `mcpb/manifest.json`, the plugin and the skills and agent notes that quote it, and `CHANGELOG.md`. Nothing is published or tagged.

---

## Phase 12: Walks and approvals (owner)

**Purpose**: What only the owner can do, as one list, after the landing.

- [ ] T119 OWNER TASK — Walk the layer on your own project with a **local** model: name it in the `ai` block, run `meyar ai review --dry-run`, then `meyar ai review`, read the findings and the disclosure, dismiss one, and write what you found in `ledger.md`.
- [ ] T120 OWNER TASK — After T119, repeat with a **hosted** model and a key in the variable, and write down the cost of the run and what the disclosure said was sent.
- [ ] T121 OWNER TASK — Open the dashboard on your own project's report folders, compare two runs, and run `meyar ai suggest`, accept one proposal and approve it; write what got in the way.
- [ ] T122 OWNER TASK — Walk the same on a Windows machine and compare with Linux; record any difference in `ledger.md`.
- [ ] T123 OWNER TASK — Review the new Arabic strings: the label of the advisory section, the "layer was not used" line, the finding categories, the persona and regression texts, and `docs/ai.md`.
- [ ] T124 OWNER TASK — Run `meyar ai measure` with the model you chose, and record its counts and the models you tried in `ledger.md`; the documentation names only models you tried.
- [ ] T126 OWNER TASK — Publish `meyar@0.2.0` (the steps are in `docs/pivot/ledger.md`: publish the package, `npm run mcpb`, attach `meyar.mcpb` to a release) after reading `CHANGELOG.md` and after the landing of the third round (decisions 14, 17, 18). The owner decided that the constitution's 4.0.1 counts as weakening Principle II: it is MAJOR 5.0.0 (decision 13, done).
- [X] T127 (2026-12-07, decision 17) `meyar ai suggest --platform android`: `cli/args.ts`, `cli/ai.ts`, `ai/suggest.ts`, `ai/proposals.ts` (slots resolve to a deep link on Android; a hand-edited open link the map lacks is refused), `docs/ai.md`, `CHANGELOG.md`; tests `cli-ai-suggest-android.test.ts`.
- [X] T128 (2026-12-07, decision 18) The Android lookup swipes once more to a clickable button with no name and no text that reaches the bottom of the display (`android/find.ts` `labelCutOffBelow`, `android/session.ts`); unit tests in `android-surface.test.ts`. Its proof is the emulator run of T131: green (47897796652); one run does not prove the flake gone, see `ledger.md`.
- [ ] T129 (decision 15) The Mac agent runs T119, T121 and T124 from `walks-brief.md`. **First part done 2026-12-08** (see `ledger.md`, the section on the walks on the Mac): the clone, the runs, the dry runs and the dashboard check on the demo store; the comparison defect and the missing `meyar` command were fixed (T135). **Still open: every step that calls a model** (T119 steps 4 and 5, T121 steps 3 and 4, T124), because the owner has no local model installed for now. T120 (hosted) and T122 (Windows) are not started.
- [ ] T130 (decision 16; sheet written, 117 strings: 106 and the 11 of the agent route) The owner marks the Arabic sheet `arabic-review.md`; the corrections are applied in one commit (T123).
- [X] T131 (2026-12-07) One gate, the push, `CI` and the Android quick proof on the head of the third round, then the second landing into `main` (the exception is named in `ledger.md`), then the publish steps are re-checked with `npm publish --dry-run` (T126 stays the owner's).
- [X] T132 (2026-12-07, decision 23) The WebSocket test of the request filter no longer takes its message baseline before `latch()` (it settles first, and the page keeps sending): `packages/checks/tests/request-filter.test.ts`; reproduced 3 of 30 under load, fixed (see `ledger.md`, "Fourth round"). The eleven old `ci/android-proof-log-*` branches deleted (decision 23).
- [ ] T133 (decision 20) Send `walks-brief.md` to the Mac agent, which is the session `Spec 005 [979928]` (Remote Control; its own label is `amers-mac-mini-eager-tome`), when the Spec 005 session sends "Mac free". On 2026-12-07 at 20:45 UTC it was given a batch of 8 Simulator e2e files (about 60 to 90 minutes, another batch likely); the Simulator, the demo backend on port 4100 and the Mac's CPU are shared, so the walks do not run in parallel with it. Held until that message; then T129 starts. T120 (hosted model) and T122 (Windows) do not gate the release (decision 22).
- [X] T134 (2026-12-07, decision 21) `CHANGELOG.md`, `README.md` and `docs/pivot/ledger.md` say that 0.2.0 is the first version on npm (0.1.0 was never published).
- [X] T135 (2026-12-08, from the walks) The dashboard's list of differing rules wrote `checkout.vat ()product-to-checkout`: fixed in `dashboard/ui/app.ts`, with a new end-to-end test in `tests/e2e/dashboard.test.ts`; `npm rebuild --ignore-scripts` added after `npm run build` in `README.md`, `examples/README.md`, `quickstart.md` and `walks-brief.md` (npm links the `meyar` command only once the build has made its file).
- [X] T136 (decision 24, answered 2026-12-08: build it, decision 25; A1-2 to A1-6 stand as recommended until the owner says otherwise) OWNER DECISION — Read `amendment-a1-agent-as-model.md` and answer A1-1 to A1-6 (section 10). On approval its edits (section 8) are made to `spec.md`, `plan.md`, the constitution and the docs, and its tasks (section 7) are built; until then nothing in the code changes. The local model (`chat`, `messages`, `where: local`) stays as it is.

---

## Dependencies & Execution Order

### Phase dependencies

- **Phase 1 (T001 to T011)**: starts at once. T002 is the owner's answer and gates T003 and T004; T010 and T011 are the long pole (the recording, then the note).
- **Phase 2 (T012 to T027)**: needs nothing from the spike except T005 for the page; it can run beside T006 to T011. It is the only phase that touches the shared seam, and it lands before anything else.
- **Phase 3 (US1)**: after Phase 2. The web half (T028 to T047) needs no emulator; the Android half (T048, T049) needs T010.
- **Phase 4 (US2)**: after Phase 3's review code (T046); its tests can be written beside Phase 3.
- **Phase 5 (US3)**: needs only Phase 2 (T024); it can run beside Phases 3 and 4. T099 later extends it.
- **Phase 6 (US4)**: after Phase 3 (the client and the cleaning) and Phase 4's tool tests.
- **Phase 7 (US5)**: after Phase 6 (the proposal machinery) and T086.
- **Phase 8 (US6)**: after Phase 2; the persona kind in proposals (T096) needs Phase 6; T099 needs the dashboard.
- **Phase 9 (US7)**: after Phase 3.
- **Phase 10 (Polish)**: after the stories.
- **Phase 11 (Gate and landing)**: only when every agent task above is built. T116 gates T117; T117 gates T118.
- **Phase 12 (Walks, owner)**: after the landing.

### User story dependencies

- **US1 (P1)**: after Phase 2. Independent of the other stories.
- **US2 (P1)**: after US1's review code; the proof of US1.
- **US3 (P2)**: after Phase 2 only. Independent of the layer; shows findings when they exist.
- **US4 (P2)**: after US1's client and cleaning; journeys only.
- **US5 (P3)**: after US4's machinery; adds the overlay, the stamp and the check kind.
- **US6 (P3)**: after Phase 2; its proposal kind after US4.
- **US7 (P3)**: after US1.

### Within each story

- Tests first and failing, then fixtures and demo changes, then the library code, then the command, then the story's check task.
- A story's last task is its check: targeted tests, the goldens, commit, push the branch. No full gate.

### Parallel opportunities

- Phase 1: T001, T005, T006, T007, T008 run together.
- Phase 2: the five test tasks T012 to T016 run together; T018 and T019 follow T017.
- Phase 3: all nine test tasks (T028 to T036) and the demo tasks T037 and T038 run together; T042 and T043 run together once T041 exists.
- Phase 5 (the dashboard) runs beside Phases 3 and 4 by a second worker once Phase 2 is closed.
- Phase 10: T105, T106, T107, T109 and T113 run together.

### Parallel example: User Story 1 tests

```text
T028  ai config tests            packages/checks/tests/ai-config.test.ts
T029  cleaning tests             packages/checks/tests/ai-clean.test.ts
T030  messages adapter tests     packages/checks/tests/ai-client-messages.test.ts
T031  chat adapter tests         packages/checks/tests/ai-client-chat.test.ts
T032  stand-ins                  packages/checks/tests/support/fake-model.ts
T033  review tests               packages/checks/tests/ai-review.test.ts
T037  planted web problems       fixtures/demo-store/src/pages/*.ts
```

---

## Implementation Strategy

### MVP first

1. Phase 1 (decisions and spike) and Phase 2 (the path record). Stop and check that nothing a run reports has changed.
2. Phase 3, web half (T028 to T047): the layer on the demo store with stand-ins. This is a usable slice: `meyar ai review` on a saved report.
3. Phase 4: the hostile proof. The layer is not accepted without it, so it ships with User Story 1.
4. Then Phase 5 (the dashboard) and Phase 6 (proposals) in either order, then the P3 stories.

### Incremental delivery

Each story ends with its check task and a push of the branch; nothing lands on `main` before Phase 11. The Android halves follow the web halves because they wait for a recording and the emulator job.

### Cutting scope

If the owner cuts the check half of User Story 5 (T002), tasks T082 to T091 are removed, `meyar-rules/` is not built, and Story 5 is recorded in `ledger.md` as a later spec; the layer, the dashboard, the proposals for journeys and the personas are unaffected.

---

## Notes

- 124 tasks: Phase 1 has 11, Phase 2 has 16, User Story 1 has 23, User Story 2 has 10, User Story 3 has 12, User Story 4 has 9, User Story 5 has 10, User Story 6 has 10, User Story 7 has 3, polish has 9, the gate and landing 5, the walks 6.
- Every task that touches `packages/checks/src` keeps the goldens green; the layer never writes `report.json` or `report.junit.xml`.
- No task calls a model. The live model appears only in the owner's walks (T119, T120, T124).

## Amendment A1: the agent route (owner decision 24, 2026-12-08; built with opencode GLM 5.3 flash and Claude Haiku; one gate at the end)

The contract is `contracts/agent-route.md`; the requirements are FR-080 to FR-091 and SC-012 to SC-015 in `spec.md`. Every task is
closed on its targeted tests; the full gate runs once, after the last one.

- [X] T137 (2026-12-08) Contract, spec and plan edits: `contracts/agent-route.md`, `spec.md` (FR-080 to FR-091, SC-012 to SC-015, entities, assumptions), `plan.md` addendum and constitution check. (orchestrator)
- [X] T138 (2026-12-08) Config and file shapes: `interface: agent` and its refusals in `ai/config.ts` and `ai/types.ts`; `report/ai-files.ts` (version "1.0" or "1.1", `agent` interface, `WorklistFileSchema`, `AnswersFileSchema`, the `agent` block of the disclosure); `ai/disclosure.ts` (host `agent (declared)`, the block). Tests beside the existing config and file tests. (GLM flash)
- [X] T139 (2026-12-08) The worklist and `meyar ai review` for `agent`: `ai/worklist.ts`, the planning of `ai/review.ts` shared and not copied, `cli/ai.ts`, `cli/args.ts` help; `--dry-run`. (Haiku)
- [X] T140 (2026-12-08) The importer and `meyar ai import`: `ai/import.ts`, `cli/ai.ts`, `cli/args.ts` (`import` action, its options), help. (Haiku)
- [X] T141 (2026-12-08) Words and views: `ai/text.ts` (section 6 of the contract), `ai/findings.ts` label and advisory block, the dashboard's disclosure section and `findings.html`, in Arabic and English. (GLM flash)
- [X] T142 (2026-12-08) The skill and its reader: `plugins/meyar/skills/ai-review/SKILL.md`, `plugins/meyar/agents/meyar-picture-reader.md`, the plugin README. (orchestrator)
- [X] T143 (2026-12-08) Tests of the boundaries and the proof: hostile answers (SC-012), the loop on the demo cases (SC-013), the disclosure words (SC-014), the skill's text (SC-015), `run` has no agent option, the MCP tools unchanged. (GLM flash and Haiku, from the contract only)
- [X] T144 (2026-12-08) Documents: `docs/ai.md` (the route, FR-090), `README.md`, `CHANGELOG.md`, the Arabic review sheet rows, `quickstart.md` section 11. (GLM flash)
- [X] T145 (2026-12-08, the number is settled at landing) The constitution amendment (Principles II and IV, the technology line, MAJOR, the number settled with the Spec 005 session at landing). (orchestrator)
- [X] T147 (2026-12-08, by the orchestrator, headless `claude -p`) The walk of the skill on the real host: the reader's tools, the skill on a demo report, the answers imported; one defect found and fixed (the reader had not been given the schema). The interactive plugin install and other hosts are not walked. See the ledger, "Amendment A1".
- [X] T148 (2026-12-08, the Mac agent; steps A, C, D, E, F passed, B not walked: see the ledger, "Amendment A1") OWNER/MAC TASK (decision 27; does not gate 0.2.0) The Mac agent walks `/plugin install meyar@meyar` and `/meyar:ai-review` in Claude Code on a demo report, then `meyar ai import`, once the Spec 005 session says "Mac free"; a defect found goes into 0.2.1.
- [ ] T150 OWNER TASK (does not gate 0.2.0) In a real Claude Code window, in a folder with the plugin installed and a report with `ai/worklist.json` (the Mac has one: `~/meyar-a1-scratch/report-pristine`, copy it first): type `/plugin` and see meyar listed; type `/` and see `/meyar:ai-review` offered; type `/meyar:ai-review <copy of the report>`; approve only reads under `evidence/` and the write of `ai/answers.json`, and deny anything else; read the closing message; then run `meyar ai import <the copy>`.
- [X] T149 (2026-12-08, decision 29) One terminal line in `meyar ai review` for the agent route when `where` is hosted: your agent may send these pictures to its vendor. `packages/checks/src/cli/ai.ts`, test `cli-ai-agent-review.test.ts`, contract section 2.
- [X] T146 (2026-12-08) One gate, then push, `CI` and the Android proof, then the landing. (orchestrator)
