# Implementation Plan: Tracking and API checks

**Branch**: `008-tracking-and-api-checks` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/008-tracking-and-api-checks/spec.md`

## Summary

A run records what the page or the app sends while each step runs. Rules and a tracking plan check it. Meyar never
sends a request of its own. The approach, from [research.md](research.md):

1. **One recorder per surface.** A new folder `signals/` holds a `SignalRecorder` that every surface feeds:
   - the web feeds it from the browser session: store calls and console errors from the page's own events, which
     only listen; tracking requests from the request filter, which already sees every request;
   - Android and iOS feed it from the Firebase debug log of the app under test.

   The runner opens a "visit" when a step lands on a page. What is sent belongs to the visit of the document that
   sent it, so a beacon sent as a page unloads counts for the step that opened that page (spec change P1).
2. **Tracking requests are matched in the request filter.** The filter is the one place that sees every request,
   including those after the payment latch. A request that matches a tracking endpoint of the pack or the plan is
   recorded, then aborted as a blocked client (as an ad blocker does). It is let through only when the profile says
   so, the stage is not `live` and the mode is not audit, and the latch is open. Nothing else in the filter changes.
3. **Formats are parsers; addresses are data.** Seven parsers in the engine: `ga4`, `meta`, `tiktok`, `snap`,
   `google_ads`, `json`, `query`. Which hosts and paths use which parser is pack data, in a new optional pack file
   `tracking.yaml`. The plan can add an endpoint of its own, such as matgrk's `/_storefront/client-log`. Each parser
   returns events with only the planned parameters, plus the names of the others. The engine's built-in list of
   identifying parameter names can be added to by a pack and never shortened, as the safety word lists can.
4. **Planned events become results like rules.** Each planned event becomes a `RuleResult` with the id
   `tracking.<event-id>`, so the five results, the score, the comparison with the previous run, JUnit, the dashboard
   and the exit code all work unchanged. A new optional `tracking` field on the result holds the occurrence that
   decided it, in ids and codes. Every pass and fail carries a measured value (Principle III), such as the number
   sent, 1 or 0 for a match, or how many times the event was sent. Store text (call patterns, the values the store
   sent) goes to a file of its own, `signals.json`, for `report.html` and the dashboard. `report.json`, which the
   `check` skill reads, keeps ids, codes and numbers only (FR-027).
5. **Store calls become signal elements.** A new element type `signal` in `elements.yaml`, which needs no map entry,
   reads a run-wide number: `failed_calls` or `console_errors`. The two pack rules read them. A named call is a new
   `calls` part of the web map (`call.<name>`: page, method and path), with the readings `made`, `status`,
   `answer_ms` and `shape_errors`. `call` is a built-in element kind that needs no `elements.yaml` entry. The rules
   that read calls are the project's own, in its `meyar-rules/` folder, which the run already adds to the pack. An
   answer shape is the developer's own JSON Schema subset file, checked by a small checker written here.
6. **The consent step.** The new journey step `consent: accept` presses `consent.accept` through the unchanged action
   gate. Its label must match the element's `label_any` (the consent words) and none of the safety lists. Not found
   means "no banner": the step is done, with a note. The explorer proposes `consent.accept` as a candidate and never
   presses it.
7. **The app log, after the amendment.** Android: `setprop debug.firebase.analytics.app` and the `FA` and `FA-SVC`
   log tags on the emulator, `logcat` filtered to the app's process, all switched off at the end, even on a failed
   run. iOS: the app is launched with the Firebase debug arguments, and `log stream` is filtered to the app's
   process. Nothing reads the app's network. Built last, after the owner approves amendment 9.0.0 (research 14).
8. **Proven on the demo store and the demo apps.** A tracking sink on a second local server (as `other-site.ts`)
   counts every hit that reaches it, and that count must stay at zero. The demo pages send GA4-format, Meta-format and
   first-party JSON events, with ten planted bugs. The demo apps write Firebase-format log lines, with three planted
   bugs each.

Four details of the spec change in this plan, and the analysis changed more. Both are listed under "Spec changes
this plan needs".

## Technical Context

**Language/Version**: TypeScript on Node.js 22.12 or later, as the package today. Kotlin for the demo Android app and
Swift for the demo iOS app, as today.

**Primary Dependencies**: existing (`playwright`, `zod`, `yaml`). **No new npm dependency.** The answer-shape checker is
a small subset of JSON Schema (type, required, properties, items), written here (research 8).

**Storage**: files only:

- `meyar.tracking.yaml`, the tracking plan (new; `--tracking <file>` names another);
- `meyar.tracking.proposed.yaml`, the proposed plan (new);
- `meyar.map.json`, which gains a `calls` part for the web;
- `meyar.config.yaml`, which gains a `tracking:` block (`send`, `wait_seconds`);
- the pack's optional `tracking.yaml` (new);
- the report folder:
  - `report.json` gains counts per step and an optional `tracking` field on results, as ids, codes and numbers;
  - the new `signals.json` holds the store text.

**Testing**:

- **Unit tests**: vitest in `packages/checks/tests/`, with each parser tested on recorded sample requests taken from
  the platforms' documentation (research 2 to 6). No test reaches a real platform.
- **Web e2e**: on the demo store, in process, as `tests/e2e/*` do today, with the tracking sink's counter checked
  after every e2e file.
- **App proofs**: gated by `MEYAR_ANDROID` and `MEYAR_IOS` on their CI jobs, on the demo apps.
- **The real-store proofs**: owner walks W1 (matgrk.goibrand.com) and W2 (an iBrand app debug build), never automated
  tests (Principle VII).

**Target Platform**: Windows, Linux and macOS for the web. The app log needs the emulator (adb) or the Simulator
(Xcode), as app runs do.

**Project Type**: library and CLI, in the existing monorepo.

**Performance Goals**: recording adds at most 10% to a run of the four demo journeys, apart from the plan's waits
(SC-006). Parsing a request takes under 1 ms. A step waits for planned events up to `wait_seconds` (default 5), and
stops waiting as soon as every planned event of that step was seen.

**Constraints**:

- no request of Meyar's own (FR-001);
- tracking requests blocked by default, always on `live` and in audit mode;
- the payment latch is never loosened: after it, tracking requests are still recorded and refused;
- identifying parameters are never kept: they are dropped as soon as a request is parsed, and only present or absent
  is shown;
- store text (address patterns, parameter values) goes only to `signals.json` and `report.html`, labelled. It never
  goes into `report.json` (which the `check` skill reads), MCP results, prompts or the terminal summary (trap T-S6);
- at most 200 store calls and 200 tracking events kept per step, and 2,000 per run, with what was dropped counted
  (research 11);
- one parameter value is cut to 200 characters.

**Scale/Scope**: about 1,900 new lines of source (`signals/` about 1,300, the rest in the filter, runner, map, pack,
report, dashboard, CLI and the app sessions). About 2,000 lines of tests. One new pack file of about 150 lines, two
rules, two elements. Demo store: one sink server and about 250 lines of tags and bugs. Demo apps: about 120 lines
each. Two commands (`meyar tracking check`, `meyar tracking propose`), one step, one MCP tool (`meyar_tracking_check`), and
about 35 new Arabic strings.

## Constitution Check

*GATE: passed before Phase 0; re-checked after Phase 1 design (second check below).* Version checked: **8.0.1**
(2026-12-10).

| Principle | Result | How the plan meets it |
|---|---|---|
| **I. Never Buy by Accident** | **Pass** | No verb pays or orders. The consent step goes through the unchanged `ActionGate`, and its label must carry a consent word and no action word (research 9). The payment latch is unchanged: after it, every non-GET request is still refused, tracking requests included. They are only recorded. |
| **II. Stay in Bounds and Protect People** | **Pass. MAJOR 9.0.0 approved (2026-12-11) and applied.** | Watching only: Meyar sends no request (FR-001; trap T-S2). Blocking a tracking request keeps the run inside the store more strictly than today. Identifying parameters are dropped when parsed and never written (FR-026; SC-003 searches every output). Store text reaches people only, labelled, in `signals.json`, which the skills tell an agent not to open. `report.json`, the MCP tools and prompts carry ids, codes and numbers only (FR-027; trap T-S6). Apps: reading the analytics debug log of the app under test is new. The sentence "does not observe or limit the app's network traffic" stays, and the amendment adds the log. |
| **III. Report Only What Was Observed** | **Pass** | "Not sent" fails only when the step reached its page, tracking requests could be recorded for the whole wait, the parser could read the endpoint, and consent was as the plan asks. Every other case is "could not test", with a fixed reason code. Every pass and fail carries a measured value, and "sent before consent" fails only after the same journey found and pressed the banner. Unreachable events are "could not test" by design and listed before the run (FR-022). |
| **IV. Code Decides; an Agent Only Maps** | **Pass** | Parsers and checks are deterministic. An agent may write a plan or named calls. A plan presses nothing and loosens nothing, so it needs no approval (FR-024). The consent step is a journey step, and journeys are approved as today. A proposed plan is a proposal file. |
| **V. One Engine, Rules as Data** | **Pass** | Endpoints, identifying names, unreachable events and consent words are pack data. The two new rules are YAML. New measurements (`failed_calls`, `console_errors`, `made`, `status`, `answer_ms`) and the parsers are an engine change, made once here and proven with an English test pack that adds an endpoint with no code. An invalid plan stops the run before any page, naming file, event and line. |
| **VI. Bounded Time** | **Pass** | The plan's wait (1 to 30 s) sits inside the step clock and the run's cap. A capped run still writes the signals so far, and the events not judged say `time_cap`. |
| **VII. Proven on the Demo Store** | **Pass** | Every new rule and every plan check has a planted bug and a clean variant (contracts/demo-store.md). The new limits have traps: the sink counter (T-S1), no request of Meyar's own (T-S2), identifying values absent from every output (T-S3), a consent look-alike that must be refused (T-S4), the latch still refusing a tracking request (T-S5), store text kept out of what an agent reads (T-S6), and the page unchanged by blocking (T-S7). No automated test touches a real store or platform. |
| Technology and Platform | **Pass** | No new dependency. The same results on Windows and Linux. Vendor facts (formats, adb properties, launch arguments) are taken from current documentation and dated 2026-12-11 (research 2 to 7). |
| Development Workflow | **Pass** | Typecheck, lint and the routine suite with every trap, before the one landing. The spec is updated with the four changes below. Nothing from a real store is committed. |

### Second check, after design

The design added: a tracking branch inside the request filter, which records and refuses and never allows more than
today; the `signal` element type; a `calls` part of the map; a `tracking.yaml` pack file with an add-only identifying
list; the `consent` step; a `tracking:` profile block whose `send` is refused on `live` and in audit mode; and an app
log reader. None loosens a principle on the web. The app reader needs MAJOR 9.0.0 (research 14). Result: **same as the
first table**. The items for the owner: approve the wording of 9.0.0 before the app tasks (T-gate), and walks W1 and
W2.

### Third check, against 9.0.0 and what was built (T050, 2026-12-11)

Principle II's app bullet, clause by clause, against the shipped code:

| 9.0.0 says | Built |
|---|---|
| in the emulator or the Simulator only | Android switches on only for an `emulator-<digits>` serial, else `not_emulator`; iOS runs only in the Simulator |
| by launch arguments or a debug property | Android: the three Firebase debug properties; iOS: the three launch arguments |
| the Simulator fallback writes the app's own debug settings, which the report names | the two `/google/...debug_mode` defaults in the app's own domain, only after 10 s with no record; the report's fallback sentence |
| only that app's analytics lines | Android `logcat --pid <app> -s FA FA-SVC`; iOS the Firebase predicate AND the app's process |
| each line dropped once read | the reader keeps no line; the recorder gets the event only |
| only the parameters the plan names; no identifying data | `splitParams` keeps planned values; identifying names keep their name only |
| restore every setting changed, on every way a run ends | properties put back and defaults deleted on close, time cap, wall, crash and signals; a failed restore is reported |
| it cannot hold back what the app sends; the report says the events were sent | `delivery: app_sent` and the sentence naming the backend |
| no network traffic observed | no proxy, no packet capture; the allowlists hold no such call |

Found and fixed in this check: the Android session cleared the emulator's whole log (`logcat -c`) before reading,
which 9.0.0 does not allow. The clear is gone from the session, the sink and the allowlist (where it is now a refused
case), and the reader drops every line logged before the run started instead. Result: **pass**.

## Spec changes this plan needs

These are applied to `spec.md` in the same commit as this plan.

| # | Where | Change | Why |
|---|---|---|---|
| P1 | FR-002, edge case "Events sent while leaving a page" | A request belongs to the step that brought the shopper to the page that sent it. A beacon sent as a page unloads counts for the step that opened that page, not the step that leaves it. | The tag sends the unload beacon about the page being left. Counting it for the next step would put `page_view` and `scroll` events on the wrong page (research 10). |
| P2 | FR-007, Key Entities | Named calls live in a new `calls` part of the web map, with ids `call.<name>`, each with page, method and path. A path may end with `*`. | The map's elements are found on screen; a call is not. A separate part keeps `map check` and `map accept` unchanged (research 7). |
| P3 | FR-038, FR-039 | The "made-up address" is a second local server of the demo store, the tracking sink. It counts what reaches it, so the trap can count. | A host that does not exist cannot count anything, and the trap must prove that nothing got through (research 15). |
| P4 | FR-022, FR-030 | The command that checks the plan without running is `meyar tracking check`. The proposal is written by `meyar tracking propose <report-or-exploration-folder>`. | They are the names this plan gives the two commands (contracts/cli.md). |

### Changes from the analysis (2026-12-11)

`/speckit-analyze` found two conflicts with the constitution (C1, C2), three high findings (H1 to H3), six medium
(M1 to M6) and four low (L1 to L4). All are fixed in the spec, this plan, the data model, the contracts and the tasks:

| # | Fix |
|---|---|
| C1 | Store text goes to `signals.json`, never to `report.json`, which the `check` skill reads (FR-027, research 18, trap T-S6). |
| C2 | Every pass and fail carries a measured value (FR-018, contracts/report.md). |
| H1 | "Sent before consent" fails only when the same journey later found and pressed the banner (FR-021, data-model.md). |
| H2 | `call` is a built-in element kind, and call rules live in the project's `meyar-rules/` (contracts/map-calls.md). |
| H3 | The proposal is measured after both exploration passes, against what the sink log shows (story 6, SC-008). |
| M1 | "Network open" means tracking requests could be recorded, which stays true after the payment latch while they are blocked (FR-018). |
| M2 | The "taken from the store" frame in `report.html` is new, built in T024. |
| M3 | Trap T-S7: the page is unchanged by blocking (FR-013). |
| M4 | The iOS fallback that writes the app's settings is reported, and the README names it (research 12). |
| M5 | Trap T-S3 searches the exploration and proposal outputs too (SC-003). |
| M6 | `meyar tracking check` warns when no journey has a consent step after its first page (FR-021). |
| L1 to L4 | `fill contact` in FR-016; the edge case points to FR-026; the timing check moves to T050; the task notes count T040. |

## Project Structure

### Documentation (this feature)

```text
specs/008-tracking-and-api-checks/
├── plan.md              # This file
├── research.md          # Phase 0: formats, decisions, the amendment draft
├── data-model.md        # Phase 1: entities and their files
├── quickstart.md        # Phase 1: how to see it work on the demo store
├── contracts/
│   ├── tracking-plan.md     # meyar.tracking.yaml, field by field
│   ├── pack-tracking.md     # the pack's tracking.yaml, signal elements, the two rules
│   ├── map-calls.md         # the map's calls part and the answer shape
│   ├── report.md            # report.json additions and the result codes
│   ├── cli.md               # commands, options, exit codes, MCP tool
│   ├── safety.md            # traps T-S1 to T-S7 and what each proves
│   └── demo-store.md        # the sink, the tags, the planted bugs, the demo apps
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/checks/src/
├── signals/                     # new
│   ├── recorder.ts              # SignalRecorder: visits, store calls, console errors, tracking events, caps
│   ├── endpoints.ts             # matching a request to a pack or plan endpoint
│   ├── parsers/ga4.ts meta.ts tiktok.ts snap.ts google-ads.ts json.ts query.ts
│   ├── identifying.ts           # the add-only identifying list; drop-at-parse
│   ├── plan.ts                  # meyar.tracking.yaml: schema, load, line numbers, reachability
│   ├── judge.ts                 # planned event + occurrences -> RuleResult (five results)
│   ├── calls.ts                 # signal elements and named calls -> observations
│   ├── shape.ts                 # the answer-shape checker (JSON Schema subset)
│   ├── propose.ts               # meyar.tracking.proposed.yaml from recorded events
│   └── app-log.ts               # Firebase debug-log line parser (Android and iOS forms)
├── safety/request-filter.ts     # + the tracking branch (record, then refuse or allow)
├── browser/session.ts           # + page listeners for store calls and console errors
├── surface/surface.ts web.ts    # + Surface.signals (optional)
├── run/runner.ts scenario.ts    # + visits, the plan wait, the consent step
├── run/run.ts evaluate.ts       # + tracking results, signal observations
├── map/schema.ts                # + calls
├── pack/schema.ts load.ts overlay.ts measure.ts  # + signal type, readings, tracking.yaml
├── config/schema.ts             # + tracking block
├── android/session.ts adb.ts    # + debug log on, read, off (after 9.0.0)
├── ios/session.ts sim.ts        # + launch arguments, log stream (after 9.0.0)
├── report/*.ts dashboard/*      # + counts per step, tracking detail; report/signals-file.ts writes signals.json
├── cli/tracking.ts args.ts main.ts  # + meyar tracking check | propose, --tracking
└── mcp/tools.ts                 # + meyar_tracking_check (counts and ids only)

packs/sa-commerce/
├── tracking.yaml                # new: endpoints, identifying names, unreachable events
├── elements.yaml                # + consent.accept, signals.failed_calls, signals.console_errors
└── rules/signals.failed-calls.yaml, signals.console-errors.yaml   # new

fixtures/demo-store/src/
├── tracking-sink.ts             # new: the second local server and its counter
├── tags.ts                      # new: the demo tags (GA4, Meta, first-party JSON), consent banner
└── switches.ts                  # + tracking bugs, consent variant, call and console bugs

fixtures/demo-app/…/Analytics.kt, fixtures/demo-ios-app/Sources/DemoStore/Analytics.swift   # new, after 9.0.0
examples/ci/github-actions.yml   # + a weekly schedule
examples/tracking/               # new: a plan for the demo store
```

**Structure Decision**: one new folder `signals/`, which owns everything this spec adds apart from the hooks in the
existing safety, runner and surface code. The filter's tracking branch is the only change to a safety file, and it
can only refuse or record.

## Build order

1. **Amendment draft** (research 14) written, for the owner to approve. Web work does not wait for it.
2. **Foundations**: the pack's `tracking.yaml` schema and loader, the plan schema and `meyar tracking check`, the
   identifying list, the parsers with their unit tests.
3. **Story 1 (store calls)**: the recorder's store-call and console parts, signal elements, named calls, the two
   rules, the shape checker, the demo bugs.
4. **Story 2 (tracking on the web)**: the filter branch, visits and the wait in the runner, the judge, the report and
   dashboard parts, the sink and the demo tags and bugs, traps T-S1 to T-S3 and T-S5.
5. **Story 3 (consent)**: the step, `consent.accept`, the explorer's candidate, the consent variant, trap T-S4.
6. **Story 4 (schedules)**: the comparison lines, the weekly CI example, docs.
7. **Story 6 (proposal)**: recording during exploration, `meyar tracking propose`.
8. **Story 5 (apps)**: only after the owner approves 9.0.0: the log parser, the Android and iOS readers, the demo
   apps' analytics, the gated app proofs.
9. **The one gate, the one landing**, then the walks W1 and W2, then the owner's list.

## Risks

| Risk | What reduces it |
|---|---|
| A tag sends differently from the documented format (GA4 changes its parameters often). | Parsers read only the documented fields, and an unknown field is ignored, never an error. A request that parses to no event is recorded as "unreadable", so its events are "could not test", never "fail". W1 checks a real store. |
| Blocking a tag changes what the page does (a tag that retries, or a page that waits for the tag). | The block is the same one an ad blocker gives (`blockedbyclient`). The demo store has a tag that retries, and the run must not slow down because of it. If a page waits for a tag, its steps are "not settled", as today. |
| Identifying data leaks through a parameter with an unusual name. | Parameters are kept only when the plan names them. Everything else is reduced to its name. The pack's identifying names are dropped even when the plan names them. SC-003 searches every output for planted values. |
| Firebase changes its debug-log wording. | The app parser reads the event name and the bundle, with tests on lines from the documentation and from the walk W2. An unreadable log is "could not test", with the reason. |
| The owner does not approve 9.0.0, or approves a narrower wording. | The app part is the last story, and the web part ships without it. |
| A store's consent banner is in an iframe or a shadow root. | Meyar reads it as it reads any element. When it cannot be found, the step says "no banner", and the events that need consent are "could not test", never "fail". The report says so. |

## Complexity Tracking

No principle is violated. The amendment for the app log is the owner's decision of 2026-12-10, recorded in the spec,
and is drafted in research 14 for approval.
