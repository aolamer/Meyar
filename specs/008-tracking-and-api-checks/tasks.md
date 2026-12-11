# Tasks: Tracking and API checks

**Input**: Design documents from `/specs/008-tracking-and-api-checks/`

**Prerequisites**:

- plan.md, spec.md, research.md and data-model.md;
- contracts/ (`tracking-plan.md`, `pack-tracking.md`, `map-calls.md`, `report.md`, `cli.md`, `safety.md`,
  `demo-store.md`);
- quickstart.md.

**Branch**: `008-tracking-and-api-checks`, from `main` at `b64ecb4`.

**Tests**: Included. Principle VII requires every rule and check to have a planted bug and a clean variant, and every
limit a trap. The spec names its proofs (FR-038 to FR-040, SC-001 to SC-009).

**Organization**: setup, then the foundation, then one phase per user story, then polish and the one landing. The
stories run in this order:

- US1, US2: P1.
- US3, US4: P2.
- US6: P3. It is placed before US5 because it needs only the web.
- US5: P2, built last. It waits for the owner's approval of the MAJOR amendment 9.0.0 (T002), as the plan's build
  order says.
- US7 (P2) is the owner walks, T054 and T055.

**Owner decisions already taken (2026-12-10)**:

- Tracking requests are recorded and then blocked by default on a live store.
- A journey may accept the cookie-consent banner.
- App debug logs are readable, after a constitution amendment.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel with the tasks around it (different files, no dependency on an unfinished task).
- **[Story]**: the user story the task serves (US1 to US6). Setup, foundation, polish and landing tasks carry none.
- **`depends on Txxx`**: the task must wait for that task. A task without it depends only on the phase before.
- **`ledger.md`**: means `specs/008-tracking-and-api-checks/ledger.md`, created by T001.
- **Paths**: those without a prefix are under `packages/checks/src/`. Unit tests are in `packages/checks/tests/`, and
  end-to-end tests in `tests/e2e/`.
- **Formats**: a parser task cites the research section that holds its vendor facts (research 2 to 5 and 12). A fact
  marked UNVERIFIED there is used as a test case, never as the only way a request is read.
- **No real store, no real platform**: no test touches a real store, a tracking platform or an app backend. The real
  store and app are owner walks W1 and W2 (T054, T055).

## Path Conventions

TypeScript ESM monorepo:

- **Library**: `packages/checks/src`. The new folder is `signals/`.
- **Unit tests**: `packages/checks/tests/`, with fixtures in `packages/checks/tests/fixtures/` (sample requests and log
  lines in `fixtures/signals/`) and stand-ins in `packages/checks/tests/support/`.
- **Web end-to-end tests**: `tests/e2e/`. They run in process against `startDemoStore`, with the helpers in
  `tests/e2e/helpers.ts`.
- **Device tests**: in `tests/e2e/android/` and `tests/e2e/ios/`. They run only on their CI jobs (`MEYAR_ANDROID=1`,
  `MEYAR_IOS=1`).
- **Demo store**: `fixtures/demo-store/src/`, with its own tests in `fixtures/demo-store/tests/`.
- **Pack**: `packs/sa-commerce/`.

## One gate, one landing (standing rule, 2026-11-22)

Until every task an agent can do is built, there is **no full gate, no merge into or push to `main`, no deploy and no
release**. Each task:

- closes on its targeted tests;
- is committed on this branch;
- is followed by a push of the branch. `main` is merged into the branch when it moves.

**Targeted checks** may run at every push:

- the test files a task names;
- `npm run typecheck`;
- `npm run lint`.

The full `npm test`, CI on Linux and Windows, and the Android and iOS device jobs run once, in T051. The builder of
each task is chosen at `/speckit-implement`. The orchestrator reviews every delegated diff, re-runs its targeted tests
and commits it. Commits carry the owner as their only author, with no assistant trailers.

**If the owner has not approved 9.0.0 when every other task is built**, the app tasks (T041 to T047) wait. The ledger
names this as the exception, and the web part takes the one gate and the one landing alone. The app part is then a
follow-up round with its own gate.

---

## Phase 1: Setup

**Purpose**: the record of this build, and the amendment the app part needs.

- [X] T001 (orchestrator) Create `specs/008-tracking-and-api-checks/ledger.md` with sections Decisions, Tasks, Gate,
  Landing, Walks. Record:
  - the owner's three decisions of 2026-12-10;
  - the gap analysis's "watch, never call" recommendation, which the owner did not change;
  - the plan's spec changes P1 to P4;
  - the MAJOR level of the amendment (research 14: Governance makes any weakening of Principle II MAJOR);
  - the vendor facts research 2 to 5 and 12 rest on, with their dates, and which are UNVERIFIED.
- [X] T002 OWNER TASK Approve, change or refuse the wording of amendment 9.0.0 in research 14. The answer goes in
  `ledger.md`, with its date. A narrower wording (for example Android only) shrinks T041 to T047 to match.

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: the new measures and reason codes, the pack's tracking data, the parsers, the plan, the recorder, the
profile block and the demo store's sink. Every user story needs them.

**⚠️ CRITICAL**: no user-story task starts before this phase is done.

- [X] T003 [P] The new element type, measures and reason codes:
  - **`measure.ts`**:
    - `ELEMENT_TYPES` gains `signal`;
    - `MEASURES` gains `made`, `status`, `answer_ms`, `shape_errors`, `failed_calls` and `console_errors`;
    - `READINGS`: `signal` gets `failed_calls`, `console_errors` and `present`; the built-in kind `call` gets `made`,
      `status`, `answer_ms` and `shape_errors` (contracts/map-calls.md, "How a rule names a call");
    - the tracking-only measures `times`, `matches` and `before_consent` (contracts/report.md), which are not offered
      to rules;
    - every new measure gets an `ar` and `en` label in `MEASURE_LABEL`.
  - **Pack validation** (`pack/load.ts`): a rule may name any `call.*` id with no `elements.yaml` entry; a pack's
    `elements.yaml` may not declare one.
  - **`pack/schema.ts`**: `ElementDefinitionSchema` gains `signal: failed_calls | console_errors`. It is required when
    `type` is `signal`, and refused otherwise.
  - **`run/types.ts`**: `Reason` gains the codes of data-model.md "Planned-event check" (`not_reachable_order`,
    `not_reachable_form`, `not_reachable_sign_in`, `server_side`, `no_occurrence`, `consent_not_given`,
    `network_latched`, `endpoint_unreadable`, `platform_not_on_surface`, `signals_capped`). Each gets a line in the
    report's reason text (`report/text.ts`), in Arabic and English.
  - **Tests**: `packages/checks/tests/pack-schema.test.ts` gains the `signal` and `call.*` cases. `measure.test.ts`
    checks that every measure has both labels.
- [X] T004 [P] The pack's `tracking.yaml`, as contracts/pack-tracking.md says, in `signals/endpoints.ts`:
  - **The schema**: `TrackingPackFileSchema`, strict: `version`, `endpoints` (`id`, `platform`, `hosts`, `paths`,
    `format`, `event_field?`, `params_field?`), `identifying` (parameter names) and `out_of_reach` (event names by
    platform and reason code).
  - **The loader**: `pack/load.ts` loads it into `LoadedPack.tracking` (optional; `null` when absent). Errors give
    file and line, through `files.ts`.
  - **Overlay**: `pack/overlay.ts` makes `identifying` add-only. A pack may add a name and never remove one, as for
    the safety word lists.
  - **The matcher**: `matchEndpoint(url, storeHost, planEndpoints, packEndpoints)`:
    - plan endpoints first, then the pack's;
    - host match, with `*.` and `self`;
    - path prefix match;
    - a request to the store's own host matches only a `self` endpoint.
  - **`meyar pack check`**: prints `tracking: <n> endpoints, <m> identifying names`.
  - **Tests**: `packages/checks/tests/signals-endpoints.test.ts`:
    - the schema's refusals, with lines;
    - the add-only overlay;
    - matching order, `self`, wildcards and prefixes;
    - a store request that matches no endpoint.
- [X] T005 Write `packs/sa-commerce/tracking.yaml` (depends on T004):
  - **The five platforms' endpoints**, with hosts and paths from research 2 to 5;
  - **`identifying`**: research 2 to 5's identifying fields (for example `uid`, `cid`, `_fid`, `em`, `ph`, `fn`, `ln`,
    `external_id`, `ud[*]`, `user_id`, `u_hem`, `u_hpn`, `sha256_email`, `sha256_phone_number`);
  - **`out_of_reach`**: as contracts/tracking-plan.md lists.

  `meyar pack check packs/sa-commerce` must pass. `packages/checks/tests/pack-bundled.test.ts` gains a check that
  every format named is a known parser.
- [X] T006 [P] `signals/identifying.ts`: `splitParams(raw, planned, identifying)`. It returns:
  - the planned, non-identifying parameters, each value cut to 200 characters;
  - the names of identifying parameters that were present;
  - the names of the rest.

  Values of anything not planned are dropped here and never returned. Bracketed names (`ud[em]`, `cd[value]`) match
  as written and by their prefix. Tests in `packages/checks/tests/signals-identifying.test.ts`, including a planned
  name that is also identifying: it is returned as present only, never with its value.
- [X] T007 [P] The GA4 parser, `signals/parsers/ga4.ts`, from research 2:
  - query and body;
  - several events in one body;
  - `en`, the `ep.` and `epn.` parameters (`epn.` as numbers), `cu`, and the items `pr1` to `prN` read into a list of
    objects;
  - the consent signal from `gcs`;
  - an unknown field is ignored.

  Each event goes through `splitParams`. Tests in `packages/checks/tests/signals-ga4.test.ts`, on the documented
  sample requests saved in `packages/checks/tests/fixtures/signals/ga4/`, including a batched body and a request
  with no event (unreadable).
- [X] T008 [P] The Meta pixel parser, `signals/parsers/meta.ts`, from research 3: the GET image and POST forms, `ev`,
  `cd[...]` as parameters, `ud[...]` always identifying. Tests in `packages/checks/tests/signals-meta.test.ts`, on
  saved samples.
- [X] T009 [P] The TikTok and Snap parsers, `signals/parsers/tiktok.ts` and `signals/parsers/snap.ts`, from research
  4. Tests in `packages/checks/tests/signals-tiktok-snap.test.ts`, on saved samples.
- [X] T010 [P] The Google Ads parser, `signals/parsers/google-ads.ts`, from research 5: the conversion label as the
  event name, `value` and `currency_code` as parameters, and the enhanced-conversion fields identifying. Tests in
  `packages/checks/tests/signals-google-ads.test.ts`.
- [X] T011 [P] The `json` and `query` parsers, `signals/parsers/json.ts` and `signals/parsers/query.ts`:
  - `event_field` and `params_field` as dot paths;
  - a body that is a list of events;
  - non-JSON is unreadable;
  - a body over 64 kB is unreadable.

  Tests in `packages/checks/tests/signals-json-query.test.ts`, including a body shaped like matgrk's
  `/_storefront/client-log`, made up for the test, not copied from the store.
- [X] T012 The tracking plan, `signals/plan.ts`, as contracts/tracking-plan.md says (depends on T004, T006):
  - **The schema**: `TrackingPlanSchema`.
  - **The loader**: line numbers for every event.
  - **Validation against the pack**:
    - known platforms or plan endpoints;
    - identifying names only as `present`;
    - expressions that name pack elements, through `expr/expr.ts`;
    - `on.page` names a page of the map or of an approved journey.
  - **`reachability(plan, pack, approvedScenarios, platform)`**: it returns each event's state, `ok` or an
    out-of-reach reason code. For an event marked `consent: after`, it warns when no approved journey has a consent
    step after its first page; the "before consent" part is then out of reach (`no_occurrence`), and its parameters
    are still checked (FR-021, contracts/tracking-plan.md).
  - **Tests**: `packages/checks/tests/signals-plan.test.ts`:
    - every refusal with its line;
    - the six out-of-reach codes;
    - `no_occurrence` when no approved journey has the step;
    - `platform_not_on_surface` for `firebase` on the web;
    - the `consent: after` warning, with and without a later consent step.
- [X] T013 `meyar tracking check` and the MCP tool, as contracts/cli.md says (depends on T012):
  - **The command**: `cli/tracking.ts`; the parsing in `cli/args.ts`, with the help text in `HELP_TEXT`; the wiring
    in `cli/main.ts`. It takes `--tracking`, `--pack`, `--scenarios` and `--json`. Exit 0 when valid, 2 when not.
  - **The MCP tool**: `meyar_tracking_check` in `mcp/tools.ts`. It returns ids, states and reason codes only.
  - **Tests**: `packages/checks/tests/cli-tracking.test.ts` and `packages/checks/tests/mcp.test.ts` (the tool's
    output holds no endpoint path or parameter value).
- [X] T014 [P] The profile's `tracking:` block, in `config/schema.ts` (`send`, `wait_seconds` 1 to 30, `plan`):
  - **The resolver**: it refuses `send: true` when the stage is `live` or the mode is audit, with contracts/cli.md's
    message and exit 2, before any page.
  - **`--tracking <file>` and `--no-tracking`** on `meyar run`, in `cli/args.ts`.
  - **Tests**: `packages/checks/tests/config-tracking.test.ts`.
- [X] T015 The recorder, `signals/recorder.ts` (depends on T003, T006):
  - **Visits**: opened by the runner, ended by the next. Each holds its consent state and whether the network latched
    during it.
  - **Input methods**:
    - `storeCall(…)`;
    - `consoleError(visitKey)`;
    - `trackingRequest(endpoint, parsed, delivered)`;
    - `unreadable(endpointId)`;
    - `appEvent(name, params, atMs)`.
  - **Assignment**: a web request goes to the visit of the document that sent it (research 10). An app event goes to
    the visit open at its time.
  - **Caps**: research 11's, with dropped counts.
  - **Reading out**: `stepSignals(scenario, step)` for the report, and `occurrencesFor(plannedEvent)` for the judge.
  - **Tests**: `packages/checks/tests/signals-recorder.test.ts`, with no browser:
    - assignment, including an unload beacon;
    - the caps;
    - consent states;
    - latched visits;
    - a recorder that never stores a dropped value. It is checked by planting a value and searching the recorder's
      serialized state.
- [X] T016 [P] The demo store's tracking sink, as contracts/demo-store.md says:
  - **`fixtures/demo-store/src/tracking-sink.ts`**: a second local server, started and stopped with the demo store
    (`server.ts` and the `startDemoStore` helper). It answers the platforms' paths with 204 and counts. The store
    reports the count at `GET /__demo/sink-count`.
  - **T-S2**: the store counts every request it serves whose user agent is not the run's browser, and reports it at
    `GET /__demo/foreign-requests`.
  - **The e2e helpers** (`tests/e2e/helpers.ts`): after every e2e file, check that both counts are 0, unless a test
    switched `send` on and says how many it expects.
  - **Tests**: `fixtures/demo-store/tests/tracking-sink.test.ts`.

**Checkpoint**: foundation ready. `meyar tracking check` validates a plan, the parsers read their samples, and the
sink counts.

---

## Phase 3: User Story 1 - The store's own calls during a journey (Priority: P1) 🎯 MVP

**Goal**: a run records the page's calls to the store and its console errors, per step. The two pack rules and named
calls check them.

**Independent Test**: on the demo store with `call-500`, the failed-calls rule fails, naming the step, the pattern and
the status. The clean store passes. Meyar made no request of its own (T-S2 count 0).

### Tests for User Story 1

- [X] T017 [P] [US1] `tests/e2e/signals-calls.test.ts`, written first, failing until T018 to T024 are done:
  - the clean store passes `signals.failed-calls` and `signals.console-errors`;
  - `call-500` fails `signals.failed-calls` and `project.delivery-estimate` only;
  - `call-bad-shape` fails only the shape rule;
  - `console-error` fails only `signals.console-errors`;
  - a cancelled call and a refused call never count;
  - T-S2's count stays 0.

### Implementation for User Story 1

- [X] T018 [US1] Store calls and console errors from the browser:
  - **`browser/session.ts`**: attach the page listeners of research 1 (`request`, `requestfinished`,
    `requestfailed`, `response`, `console`, `pageerror`) to a `SignalRecorder` the session is given. Store calls are
    fetch and XHR to the scope's own site.
  - **`surface/surface.ts`**: the interface gains an optional `signals` (the recorder, plus `openVisit`). `WebSurface`
    exposes the session's recorder.
  - **`run/runner.ts`**: open a visit when a step lands on a page, before `observe`.
  - **Tests**: `packages/checks/tests/browser-signals.test.ts` on a small local page:
    - a failing fetch, a 500, a cancelled fetch and a console error;
    - query values never recorded;
    - a request refused by the filter recorded as `refused`.
- [X] T019 [P] [US1] Named calls in the map, as contracts/map-calls.md says:
  - **`map/schema.ts`**: a `calls` part. Keys start with `call.`; it holds `page`, `method`, `path` and `shape?`.
  - **`map/load.ts`**: a `shape` path must stay inside the project folder.
  - **`map/check.ts`**: lists named calls as "checked when a run reaches the page". `map/accept.ts` and the explorer
    never write `calls`.
  - **Tests**: `packages/checks/tests/map-calls.test.ts`.
- [X] T020 [P] [US1] The answer-shape checker, `signals/shape.ts`, as research 8 says:
  - the JSON Schema subset, depth 6;
  - other keywords refused at load, with the file and the keyword;
  - only JSON answers under 1 MB checked, through the `response` listener of T018 for named calls that have a shape;
  - the result is a count and the failing paths, never values.

  Tests in `packages/checks/tests/signals-shape.test.ts`.
- [X] T021 [US1] Observations for signal elements and named calls, `signals/calls.ts` (depends on T018, T019, T020):
  - **Signal elements**: run-wide sums over every visit. With no visit, the result is `page_not_reached`.
  - **Named calls**: per visit to their page: `made`, `status`, `answer_ms`, `shape_errors`. A rule naming a call the
    map lacks is "could not test", `not_mapped`, and never stops the run.
  - **Wiring**: `run/run.ts` merges these into the observations `run/evaluate.ts` reads, so rules need no new code
    path. Evidence: the first 20 failed calls (step, method, pattern, status).
  - **Tests**: `packages/checks/tests/signals-calls.test.ts`.
- [X] T022 [P] [US1] The pack's two rules:
  - **`packs/sa-commerce/elements.yaml`**: `signals.failed_calls` and `signals.console_errors`, both
    `type: signal`.
  - **The rules**: `packs/sa-commerce/rules/signals.failed-calls.yaml` and
    `packs/sa-commerce/rules/signals.console-errors.yaml`, each expecting `at_most: 0`, severity `advice`,
    `applies_to: { platforms: [web] }`, with titles in Arabic and English.
  - **Tests**: `meyar pack check` passes, and `packages/checks/tests/pack-bundled.test.ts` counts 17 rules.
- [X] T023 [US1] The demo store's calls, as contracts/demo-store.md says:
  - **The call**: the product page calls `GET /api/delivery-estimate?product=<slug>` from a script.
  - **The bugs**: `call-500`, `call-bad-shape` (the answer lacks `days`) and `console-error`, added to
    `fixtures/demo-store/src/switches.ts`.
  - **The map**: `fixtures/demo-store/meyar.map.json` gains `calls.call.delivery_estimate`, with
    `fixtures/demo-store/shapes/delivery-estimate.json`.
  - **The project rule**: `fixtures/demo-store/meyar-rules/project.delivery-estimate.yaml`, as contracts/map-calls.md
    shows. `withProjectRules` adds it to the pack when the run's config is the demo store's, so T017's run with
    `sa-commerce` evaluates it. `examples/starter-pack/` gains a copy with a comment for projects.
  - **Tests**: `fixtures/demo-store/tests/api-bugs.test.ts` gains the three bugs.
- [X] T024 [US1] The report:
  - **`report.json`**: `steps[].signals` with counts only: calls, failed calls, the slowest answer, console errors
    (contracts/report.md).
  - **`signals.json`** (new, `report/signals-file.ts`): the store text per step, with its notice first. The calls go
    here, failed ones first.
  - **`report/html.ts`**: the "Taken from the store (untrusted)" frame is new (`report.html` shows no store text
    today): a bordered, labelled block, its text escaped as all report text is. A "Calls to the store" block per step
    goes inside it, read from `signals.json`.
  - **The skills**: `plugins/meyar/skills/check/SKILL.md` and `references/reading-a-report.md` say never to open
    `signals.json`; `agents/README.md` says the same.
  - **The terminal summary** (`cli/format.ts`): a line with counts only.
  - **Strings**: Arabic and English in `report/text.ts`.
  - **Tests**: `packages/checks/tests/report-signals.test.ts`, with trap T-S6 for calls: a planted marker path is in
    `signals.json` and `report.html` only, never in `report.json`, the summary or `prompt.ts` output.

**Checkpoint**: US1 works alone. A deployment's run fails on a broken store call.

---

## Phase 4: User Story 2 - A martech expert's tracking plan, checked on the web (Priority: P1)

**Goal**: tracking requests are recorded, blocked and checked against the plan, with values compared with the page.

**Independent Test**: with the example plan on the demo store, the clean store passes every reachable event. Each
tracking bug fails exactly its event. The sink count stays 0.

### Tests for User Story 2

- [X] T025 [P] [US2] `tests/e2e/tracking.test.ts`, written first:
  - **The clean store** passes every planned event but `ga4-purchase`, which is "could not test" with
    `not_reachable_order` (SC-004 holds for all six out-of-reach codes in a second plan).
  - **Each bug** fails exactly its event: `track-missing-add-to-cart`, `track-value-without-vat`,
    `track-wrong-currency`, `track-missing-param` and `track-twice`.
  - **T-S1**: the sink count is 0.
  - **T-S1b**: `send: true` on `pre_launch`, where the sink counts exactly the delivered requests; on `live`, exit 2
    and 0.
  - **T-S3**: a search of every file the run wrote finds none of the planted identifying values.
  - **T-S5**: `track-after-latch` is recorded and refused, `post-after-latch` still holds, and a planned event on the
    payment step can still fail as "not sent" while requests are blocked (M1).
  - **T-S6**: the planted marker text in event values is in `signals.json` and `report.html` only, never in
    `report.json`, the MCP results or the terminal output.
  - **T-S7**: the clean store gives the same rule results, and the same page pictures in the path record apart from
    times, with tracking blocked and with `send: true` on `pre_launch` (FR-013).
  - **Measured values**: every pass and fail carries `measured`, as contracts/report.md's table says (C2).
  - **Time**: a loose bound only, the run with the plan within twice the time of `--no-tracking` plus the waits; the
    10% of SC-006 is measured in T050.

### Implementation for User Story 2

- [X] T026 [US2] The tracking branch of the request filter, `safety/request-filter.ts`:
  - **Placement**: after the second-page and service-worker checks.
  - **Matching**: a request that matches an endpoint (T004's matcher, given to the filter by the session) is parsed
    and recorded.
  - **Delivery**: it is then refused with `abort("blockedbyclient")`. It is let through only when `send` is on, the
    stage is not live, the mode is not audit, the latch has not closed and the network is not closed.
  - **Nothing else in the filter changes.** A matched request from a second page is refused as today, and not
    recorded.
  - **Tests**: `packages/checks/tests/request-filter.test.ts` gains cases with a fake route:
    - recorded and refused by default;
    - let through with `send`;
    - refused after the latch even with `send`, but recorded;
    - a non-matching request unchanged.
- [X] T027 [US2] The runner's wait and consent state, `run/runner.ts` (depends on T015):
  - **The wait**: after `observe`, when the plan has events whose `on` matches this visit or step, poll the recorder
    until all of them were seen or `wait_seconds` passed, inside the step clock.
  - **Consent state**: the journey's consent state goes to the visit.
  - **The network**: the latch's closing marks the visit `latched`.
  - **Tests**: `packages/checks/tests/runner-tracking-wait.test.ts`, with a fake surface:
    - the wait ends early when everything was seen;
    - a time cap during the wait.
- [X] T028 [US2] The judge, `signals/judge.ts`, as data-model.md "Occurrence" and "Planned-event check" say (depends
  on T012, T015):
  - **Occurrences**: from `on`.
  - **Verdicts**: `pass`, `fail_not_sent` (only when the visit reached its page, was `recordable` for the whole wait,
    the endpoint was readable and consent was as planned), `fail_param`, `fail_times`, `fail_before_consent` (only
    when the same journey later found and pressed the banner, data-model.md "State: consent per journey"), or a
    could-not-test reason.
  - **Expressions**: through `expr/expr.ts`, over the elements measured earlier in the same journey. A stale element
    gives `map_stale`.
  - **The result**: aggregated into a `RuleResult` with `ruleId: tracking.<id>` and the `tracking` field, in ids,
    codes and numbers (contracts/report.md). Every pass and fail carries `measured` and `expected`, as the table in
    contracts/report.md says. A text value the store sent goes to `signals.json` only.
  - **Tests**: `packages/checks/tests/signals-judge.test.ts`, one case per verdict and per result, including
    `applies_to` giving not applicable, a `measured` value on every pass and fail, and the consent cases: sent before
    a consent step that pressed the banner (fail), sent in a journey with no consent step (judged on parameters), and
    a consent step that found no banner (never a "before consent" fail).
- [X] T029 [US2] The run, `run/run.ts` (depends on T013, T014, T026, T027, T028):
  - **The plan**: load it from `--tracking`, the profile or the default file, and skip it with `--no-tracking`.
  - **Before the run**: print the out-of-reach list.
  - **The session**: give the session the endpoints.
  - **The results**: add the tracking results to `results`, so the counts, the score, `report.junit.xml`, the
    comparison and the exit code follow unchanged.
  - **The report**: write the report-level `tracking` block (`delivery`, `recorded`, `blocked`, `outOfReach`).
  - **Tests**: `packages/checks/tests/run-tracking.test.ts`; `packages/checks/tests/report-diff.test.ts` gains a
    tracking result that changes.
- [X] T030 [US2] The report for tracking:
  - **Per step**: tracking events with their planned parameters, identifying names as "present", and other names, in
    `signals.json`; their counts in `report.json`.
  - **Per result**: the deciding occurrence and the parameter detail; the text value sent is in `signals.json` and
    shown in `report.html`'s store-text frame (T024).
  - **Lines**: the summary line of contracts/report.md, and a sentence saying the requests were blocked and none
    reached the platforms (or that they were sent).
  - **Files and strings**: `report/html.ts`, `report/text.ts` (Arabic and English), `cli/format.ts`.
  - **Tests**: `packages/checks/tests/report-tracking.test.ts`. `report.json`, the terminal summary and `prompt.ts`
    hold no parameter text value (T-S6).
- [X] T031 [P] [US2] The dashboard: each step card shows the calls, the console errors and the tracking events of its
  step (FR-029), in `dashboard/runs.ts` and `dashboard/ui/app.ts`, read from `signals.json`, with text values shown as
  store text. Tests in
  `packages/checks/tests/dashboard-signals.test.ts` and `tests/e2e/dashboard.test.ts`.
- [X] T032 [US2] The demo tags, as contracts/demo-store.md says (depends on T016):
  - **`fixtures/demo-store/src/tags.ts`**:
    - GA4 to the sink's `/g/collect`, batching events within 100 ms;
    - Meta to `/tr`;
    - the first-party `json` events to `/api/track`;
    - one tag that retries once.
  - **The bugs**: `track-missing-add-to-cart`, `track-value-without-vat`, `track-wrong-currency`,
    `track-missing-param`, `track-twice` and `track-after-latch`.
  - **The planted values**: the identifying values of T-S3, including the profile's contact phone in a hashed field,
    and the `MEYAR-STORE-TEXT-…` markers of T-S6 in an event value and a call path.
  - **CSP**: `http.ts`'s content security policy allows the sink's origin.
  - **The test pack**: `packages/checks/tests/fixtures/packs/sink-pack/tracking.yaml` maps the sink's host.
  - **The example plan**: `examples/tracking/meyar.tracking.yaml`, with its README.
  - **Tests**: `fixtures/demo-store/tests/tags.test.ts`, which checks that each bug changes only its event, by
    reading the sink in `send` mode.

**Checkpoint**: US1 and US2 together are the owner's two scenarios on the web.

---

## Phase 5: User Story 3 - Accepting the cookie banner, and nothing before consent (Priority: P2)

**Goal**: the `consent: accept` step, the `consent.accept` element, and `consent: after` checks.

**Independent Test**: with `consent-required`, the example journeys (which start with the consent step) pass. Without
the step, every `consent: after` event is "could not test". `track-before-consent` fails its check, and
`consent-look-alike` is never pressed.

- [X] T033 [P] [US3] `tests/e2e/consent.test.ts`, written first: the four cases of the Independent Test, a page with
  no banner ("no banner", and the journey goes on), and T-S4.
- [X] T034 [US3] The step:
  - **`run/scenario.ts`**: `ConsentStep = { consent: "accept", page? }`, strict. The approval fingerprint covers it,
    as every step.
  - **`run/runner.ts`**: `VERB_ELEMENT.consent = "consent.accept"`, through `clickMapped` with intent `consent`. Not
    found gives `done` with the note `no banner`. It never advances the phase.
  - **`safety/intent.ts`**: the `consent` intent refuses a label with any action-list word.
  - **The consent state**: goes to the recorder (T027).
  - **Tests**: `packages/checks/tests/scenarios.test.ts`, `packages/checks/tests/intent.test.ts` and
    `packages/checks/tests/runner-consent.test.ts`.
- [X] T035 [US3] The pack and the explorer:
  - **`packs/sa-commerce/elements.yaml`**: `consent.accept`, `type: action`, with `label_any` the consent words in
    Arabic and English (research 9a) and `label_none` the reject and settings words.
  - **`packs/sa-commerce/explore.yaml`**: an `elements` entry for it on `home`.
  - **The explorer** (`explore/candidates.ts`): proposes the candidate when a banner is seen, and presses nothing.
  - **Tests**: `packages/checks/tests/explore-candidates.test.ts`, and `tests/e2e/explore-traps.test.ts`, which shows
    that the counters still stay 0.
- [X] T036 [US3] The demo store's consent:
  - **The banner**: in `fixtures/demo-store/src/tags.ts` and the layout, with accept and reject buttons.
  - **The switches**: variant `consent-required` (no tag before accept), variant `consent-look-alike` (T-S4) and bug
    `track-before-consent`.
  - **The judge**: the `consent: after` verdicts in `signals/judge.ts`, with their T028 test cases, proven on the
    demo store: `track-before-consent` fails only in the journey whose consent step pressed the banner.
  - **The example**: the example journeys in `examples/tracking/` start with the consent step.
  - **Tests**: `fixtures/demo-store/tests/consent.test.ts`.

---

## Phase 6: User Story 4 - Every deployment, or every week (Priority: P2)

**Goal**: the comparison names a changed event, and the CI example runs weekly.

**Independent Test**: two runs, with one event broken in the second: the comparison lists only that event as
changed. The CI example's test passes.

- [X] T037 [US4] The comparison and the schedule:
  - **The comparison**: `report/diff.ts` lists tracking results under a "Tracking" heading when any changed. It needs
    no new logic, only the grouping. The summary gains the line of contracts/report.md.
  - **The CI example**: `examples/ci/github-actions.yml` gains `schedule: - cron: "0 5 * * 1"`, with a comment that a
    weekly run checks the tracking plan against the live store, blocked.
  - **Tests**: `tests/e2e/tracking-compare.test.ts` (two runs on the demo store); `tests/e2e/examples.test.ts`
    validates the CI file.

---

## Phase 7: User Story 6 - A first tracking plan from what was seen (Priority: P3)

**Goal**: `meyar tracking propose` writes a plan from recorded events, with names only.

**Independent Test**: explore the demo store in both passes, the cart allowed and the example journeys approved,
then propose. The proposal lists every event the sink log shows for the same journeys in `send` mode, with their
parameter names as `present`, and no value or identifying name.

- [X] T038 [US6] The explorer records tracking (research 19):
  - **The session**: `explore/explore.ts` gives its session the pack's endpoints, with `send` forced off.
  - **The folder**: the events seen are written to the exploration folder, in `tracking-seen.json`, with planned-style
    filtering. No plan exists, so only names are kept.
  - **The run folder**: `meyar run` also writes `tracking-seen.json` to its report folder.
  - **Tests**: `tests/e2e/explore-tracking.test.ts`. The sink stays 0, the file holds no value, and T-S3's search of
    the exploration folder (both passes) finds none of the planted values (M5).
- [X] T039 [US6] The proposal:
  - **The builder**: `signals/propose.ts`, as data-model.md "Proposed plan" says.
  - **The command**: `meyar tracking propose <folder> [--out]` in `cli/tracking.ts`. It refuses to write over
    `meyar.tracking.yaml`, and exits 2 when the folder holds no events.
  - **Tests**: `packages/checks/tests/signals-propose.test.ts` and `packages/checks/tests/cli-tracking.test.ts`. The
    proposal loads with `TrackingPlanSchema`. `tests/e2e/explore-tracking.test.ts` checks SC-008: the event names in
    the proposal equal the names the sink log recorded for the same journeys in `send` mode on `pre_launch`, and T-S3's
    search of the proposal file finds none of the planted values.

---

## Phase 8: User Story 5 - Tracking events in an Android or iOS app (Priority: P2)

**Goal**: the same plan, checked from the Firebase debug log in the emulator and the Simulator.

**Independent Test**: on the demo Android and iOS apps, the four planned Firebase events pass on the clean app. Each
planted bug fails exactly its event. The debug property is restored after every way a run ends.

**⚠️ GATE**: no task of this phase starts before T002 records the owner's approval. T040 applies it first.

- [X] T040 (orchestrator) Apply the approved amendment to `.specify/memory/constitution.md` (depends on T002):
  - the wording T002 approved, in Principle II's bullet for apps;
  - version 9.0.0, Last Amended with the approval date;
  - the Sync Impact Report entry of research 14;
  - `plan.md`'s Constitution Check line for Principle II, which then reads "MAJOR 9.0.0 approved and applied".
- [X] T041 [P] [US5] The log-line parser, `signals/app-log.ts`, from research 12:
  - the Android logcat form and the iOS unified-log form of a logged event;
  - the bundle into parameters, through `splitParams`;
  - item lists;
  - a line that is not an event is ignored.

  Tests in `packages/checks/tests/signals-app-log.test.ts`, on the documented lines saved in
  `packages/checks/tests/fixtures/signals/firebase/`.
- [X] T042 [US5] Android, `android/session.ts` and `android/adb.ts` (depends on T040, T041):
  - **Switching on**: read and keep the previous values of `debug.firebase.analytics.app`, `log.tag.FA` and
    `log.tag.FA-SVC`; set them for the app under test; clear the log.
  - **Reading**: stream `logcat` filtered to the app's process id, feeding `appEvent`.
  - **Restoring**: put back every property in a `finally` that also runs on a time cap, a wall, a crash and SIGINT
    (research 13).
  - **The surface**: `AndroidSurface` exposes `signals`.
  - **Tests**: `packages/checks/tests/android-signals.test.ts`, with the fake adb, covering each way a run ends.
- [X] T043 [US5] iOS, `ios/sim.ts` and `ios/session.ts` (depends on T040, T041):
  - **The launch**: `simctl launch` with the debug launch arguments of research 12. When the fallback writes the
    app's debug settings, the report says so, and the settings are deleted on every way a run ends (M4).
  - **Reading**: `log stream` filtered to the app's process and the analytics subsystem, feeding `appEvent`. The
    stream is stopped on every way a run ends.
  - **Tests**: `packages/checks/tests/ios-signals.test.ts`, with the fake simctl, including the fallback's report line
    and its clean-up.
- [X] T044 [US5] App reports and planning:
  - **Delivery**: `delivery: app_sent`.
  - **The report sentence**: the events were sent by the app to the account the build is set up for, with the
    declared backend kind and level (spec 006's line).
  - **The plan**: `platform_not_on_surface` for non-Firebase events.
  - **Files and strings**: `report/android.ts`, `report/ios.ts`, and `report/text.ts` in Arabic and English.
  - **Tests**: `packages/checks/tests/report-app-tracking.test.ts`.
- [X] T045 [P] [US5] The demo Android app, `fixtures/demo-app/app/src/main/kotlin/dev/meyar/demo/store/Analytics.kt`:
  - it writes the Firebase-format lines of research 12 under the real tag, and only while the debug property names
    the app;
  - events `screen_view`, `view_item`, `add_to_cart` and `begin_checkout`;
  - the bugs `track-missing-add-to-cart`, `track-value-without-vat` and `track-missing-param`, from the app's
    existing switches.

  A recorded sample goes in `fixtures/demo-app/recorded/`. Tests in `tests/e2e/demo-app-files.test.ts`.
- [X] T046 [P] [US5] The demo iOS app, `fixtures/demo-ios-app/Sources/DemoStore/Analytics.swift`: the same, through
  `os_log` with the real subsystem, only when launched with the debug argument. A recorded sample goes in
  `fixtures/demo-ios-app/recorded/`.
- [X] T047 [US5] The device proofs:
  - **Android**: `tests/e2e/android/tracking.test.ts`, gated by `MEYAR_ANDROID`. The clean app passes, each bug fails
    exactly its event, and the properties read as before afterwards.
  - **iOS**: `tests/e2e/ios/tracking.test.ts`, gated by `MEYAR_IOS`. The same.

---

## Phase 9: Polish, the one gate, the landing, the walks

- [X] T048 [P] The documents:
  - **`docs/tracking.md`** (new):
    - the tracking plan;
    - store calls and named calls;
    - blocked by default, and never sent on a live store;
    - the consent step;
    - what is out of reach and why;
    - server-side tracking;
    - apps and the debug log;
    - privacy (what is never kept).
  - **README**:
    - "Scenarios": the `consent` step in the steps table;
    - "What Meyar will not do": tracking requests are blocked by default and never sent on a live store, and Meyar
      never calls an API;
    - "Meyar never installs or changes your app": name the one exception, the iOS debug settings fallback, written
      and deleted (M4);
    - the rules list: the two signal rules;
    - the roadmap.
  - **The `meyar` skill** under `plugins/meyar/skills/`, and **`agents/README.md`**: a "Tracking plan" section.
  - **`CHANGELOG.md`**: "Unreleased".
  - **Tests**: `packages/checks/tests/docs.test.ts` stays green, and every flag in the docs exists in `HELP_TEXT`.
- [X] T049 [P] The Arabic review sheet: section J, "Tracking and API checks (spec 008)", in
  `specs/004-ai-layer-dashboard/arabic-review.md`. Rows start at 287, one per new Arabic string, in the sheet's row
  format. The "ok / correction" column is left empty for the owner. Add "Read in place" lines for the consent words
  in `packs/sa-commerce/elements.yaml`.
- [X] T050 (orchestrator) The coherence pass:
  - **Spec**: every FR and SC is met by a named test, or is an owner walk. The table goes in `ledger.md`.
  - **The constitution check**: re-checked against 9.0.0, or 8.0.1 if the app part waits.
  - **The quickstart**: steps 1 to 6 run by hand on the demo store, with the outputs recorded.
  - **SC-006**: five runs of the clean demo store with the example plan and five with `--no-tracking`; the medians
    differ by at most 10% apart from the waits. Recorded in `ledger.md`.
- [X] T051 (orchestrator) ONE gate:
  - `npm run typecheck`, `npm run lint` and `npm test` on this server;
  - the push of the branch;
  - the `CI` workflow on Linux and Windows;
  - the `android` workflow (T047 Android);
  - the `ios` workflow (T047 iOS, leg a required, leg b advisory as today).

  Record the counts and the run ids in `ledger.md`. A failure is fixed in one follow-up round.
- [X] T052 (orchestrator) ONE landing (depends on T051):
  1. merge `main` into the branch if it moved, and re-run only what the merge touched;
  2. `git merge --ff-only` into `main`, and push `main`;
  3. record the range in `ledger.md`;
  4. tell the other Meyar sessions that spec 008 landed.
- [ ] T053 OWNER TASK Mark the rows of section J of the Arabic sheet before a release that contains this spec.
- [ ] T054 OWNER TASK Walk W1 (SC-007, story 7) on matgrk.goibrand.com, stage `live`, audit mode, with the owner's
  permission:
  - **The plan**: names `/_storefront/client-log` as a `json` endpoint, with the events the owner expects.
  - **Check**: every request to it is recorded and blocked, each planned event ends with a result and a reason, and
    the consent step behaves on the real banner, if there is one.
  - **Record**: every unexpected result in `ledger.md`.
- [ ] T055 OWNER TASK Walk W2 (SC-007, story 7) on an iBrand app debug build, in the emulator (and the Simulator if
  the Mac is free): the Firebase events of one journey are read and checked. Record the real log lines' format
  against research 12 in `ledger.md`, as parameter names only.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: none. T002 is the owner's and may come at any time before Phase 8.
- **Foundational (Phase 2)**: after Setup. Blocks every story.
- **US1 (Phase 3)** and **US2 (Phase 4)**: after Phase 2. US2's T027 uses the visits US1's T018 opens, so T018 comes
  before T027.
- **US3 (Phase 5)**: after US2 (it extends the judge and the demo tags).
- **US4 (Phase 6)**: after US2.
- **US6 (Phase 7)**: after US2.
- **US5 (Phase 8)**: after Phase 2 and T002's approval. It shares only the recorder, the judge and the report with the
  web stories.
- **Polish (Phase 9)**: after every story that is built. T051 needs every agent task done (or the US5 exception
  recorded).

### User Story Dependencies

- **US1**: none beyond the foundation.
- **US2**: T018's visits.
- **US3, US4, US6**: US2.
- **US5**: the amendment (T002, T040).

### Within Each User Story

- The e2e test is written first and fails until the story is done.
- Schema and data before the code that reads them; the recorder before the judge; the judge before the run's wiring;
  the demo store's bugs before the e2e test can pass.

## Parallel Opportunities

- **Phase 2**: T003, T004, T006, T014 and T016 in parallel. Then the parsers T007 to T011 in parallel. Then T012,
  T013 and T015.
- **US1**: T017, T019, T020 and T022 in parallel, after T018 starts.
- **US2**: T025 and T031 in parallel with T026 to T030.
- **US5**: T041, T045 and T046 in parallel. Then T042 and T043 in parallel.
- **Polish**: T048 and T049 in parallel.

## Parallel Example: Phase 2 parsers

```text
Task: "GA4 parser in packages/checks/src/signals/parsers/ga4.ts (research 2)"
Task: "Meta parser in packages/checks/src/signals/parsers/meta.ts (research 3)"
Task: "TikTok and Snap parsers in packages/checks/src/signals/parsers/tiktok.ts and snap.ts (research 4)"
Task: "Google Ads parser in packages/checks/src/signals/parsers/google-ads.ts (research 5)"
Task: "json and query parsers in packages/checks/src/signals/parsers/json.ts and query.ts"
```

## Implementation Strategy

### MVP first (User Story 1)

Setup, the foundation, then US1. A run then fails a deployment whose store calls break. That is the owner's scenario 1
without tracking. Under the one-landing rule it is not landed alone. It is the first checkpoint.

### Incremental delivery, under the one-landing rule

US1 and US2 make both owner scenarios work on the web. US3 makes consent-gated stores testable. US4 and US6 make it
routine. US5 brings apps after the amendment. Everything lands once (T052). The exception is US5, which follows in its
own round when the owner has not approved 9.0.0 by the time the rest is built.

## Notes

- 55 tasks: 2 setup, 14 foundation, US1 8, US2 8, US3 4, US4 1, US6 2, US5 8 (T040, which has no story label, and
  T041 to T047), polish and landing 5, owner 3 (T002, T053 to T055, counted in their phases).
- Every safety trap in contracts/safety.md is asserted by a named task: T-S1, T-S1b, T-S3, T-S5, T-S6 and T-S7 in
  T025; T-S3 also in T038 and T039; T-S6 also in T024 and T030; T-S2 in T016 and T017; T-S4 in T033.
- The analysis of 2026-12-11 changed T003, T012, T021, T023 to T025, T028, T030 to T032, T036, T038, T039, T043, T048
  and T050 (plan.md, "Changes from the analysis").
- No task contacts a real platform, store or app backend.
