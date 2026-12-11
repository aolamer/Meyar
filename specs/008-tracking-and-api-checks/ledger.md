# Ledger: spec 008, tracking and API checks

Branch `008-tracking-and-api-checks`, from `main` at `b64ecb4`. The record of this build: decisions, who built each
task, the one gate, the one landing and the walks.

## Decisions

- **Owner, 2026-12-10**:
  1. Tracking requests are recorded and then blocked by default on a live store.
  2. A journey may accept the cookie-consent banner.
  3. App debug logs are readable, after a constitution amendment.
- **Gap analysis, 2026-12-10**: "watch, never call". Meyar records the calls the store's own pages make and never
  calls an API itself. The owner did not change it.
- **Plan, 2026-12-11, spec changes P1 to P4** (plan.md, "Spec changes this plan needs"):
  - P1: a request belongs to the visit of the document that sent it, so an unload beacon counts for the step that
    opened its page.
  - P2: named calls live in a `calls` part of the web map.
  - P3: the "made-up address" is the demo store's tracking sink, which counts.
  - P4: the commands are `meyar tracking check` and `meyar tracking propose`.
- **Analysis, 2026-12-11**: C1, C2, H1 to H3, M1 to M6 and L1 to L4 fixed in the documents (plan.md, "Changes from
  the analysis"; commit `e1f8b21`).
- **Amendment level**: MAJOR 9.0.0 (research 14). Governance makes any weakening of Principle II MAJOR, and reading an
  app's debug log goes beyond "press and read only that app's own screens".
- **Open for the owner, outside this spec**: `report.json` already carries store addresses in `blockedNavigations`.
  Whether they move to `signals.json` too (research 18).

### Vendor facts (research 2 to 5 and 12, read 2026-12-11)

Most wire formats are reverse-engineered ([R], chiefly Omnibug's parsers), because Google, Meta, TikTok and Snap do not
document their browser hits. Every parser ignores unknown fields, and an unreadable request gives "could not test".
UNVERIFIED, to be settled by walks W1 and W2:

- GA4: custom item fields `k0`/`v0` (ignored); whether gtag retries a blocked hit.
- Meta: `fbp`, `fbc` and `udff[...]` placement (treated as identifying).
- TikTok: where the hashed identity fields sit (identifying by path in the pack).
- Snap: the current body format (a miss is "unreadable").
- Consent: Cookiebot's selector; the Arabic banner labels.
- Firebase (apps): the item bundle contents; whether `debug.firebase.analytics.app` works on a release build; how items
  appear in the iOS log; the emulator image's default properties (the restore makes it moot).

## Tasks

| Task | Builder | Commit | Targeted checks |
|---|---|---|---|
| T001 | orchestrator | `5c501d7` | ledger written |
| T006, `signals/types.ts` | orchestrator | `5c501d7` | `signals-identifying.test.ts` 5/5; typecheck; biome |
| T016 | Haiku subagent | cherry-picked | demo-store tests 91/91; tsc ×3; biome. Not yet wired into e2e files (T017 onward) |
| T014 | Haiku subagent | cherry-picked | config-tracking and neighbours 156/156; audit refusal wording is new (contract names only live) |
| T004, T005 | Haiku subagent; orchestrator fixed the matcher to compare host with port | cherry-picked | endpoints, pack-bundled, pack-load, pack-overlay, cli-pack 67/67 |
| T003 | Haiku subagent; orchestrator moved the AI proposer and the reference test to `RULE_MEASURES` and documented the new reasons and the `signal` type | cherry-picked, then follow-up | agent-surfaces, ai-*, measure, pack-schema 714/714; unit suite 4884, 1 expectation updated (cli-android run args) |
| T002 | OWNER | | waiting: approve, change or refuse amendment 9.0.0 (research 14) |
| T020 | Haiku subagent | `d7bda66` | `signals-shape.test.ts` 27/27 |
| T015 | Haiku subagent; orchestrator later made visit assignment happen when the recorder is read (see T018) | `c5c4788` | `signals-recorder.test.ts` 16/16 |
| T007, T008 | Haiku subagent (given to OpenCode first; see Builders) | `4901954` | ga4, meta 14/14 |
| T009, T010, T011 | Antigravity (agy) | `1549ace` | tiktok, snap, google-ads, json, query 21/21 |
| T012 | Haiku subagent | `700426a` | `signals-plan.test.ts` 28/28 |
| T019 | Haiku subagent | `19dec61` | map-calls 22/22; map tests 93/93 |
| T023 | Haiku subagent | `fe8c69b` | demo-store 96/96; the clean product page's visual baseline re-taken (the page now calls the estimate) |
| T022 | orchestrator (the Haiku subagent stopped on a conflict: signal elements needed an explore hint) | `f9a425b`, `641ad80` | pack-bundled, docs, agent-surfaces, explore-preferences, Android goldens (two more not applicable rules) |
| T013 | Haiku subagent; orchestrator renamed the MCP tool | `546acaa` | cli-tracking, mcp, docs, agent-surfaces, agent-tools, mcp-explore 197/197 |
| T018, T026 | orchestrator | `cb2bb2f` | `browser-signals.test.ts` 8/8 on a real page and real routes (the four filter cases are there, not on a fake route); `signals-recorder.test.ts` 20/20; checks suite 4931 passed, 12 skipped |
| T028 | Haiku subagent; orchestrator made a planned event with no `applies_to.platforms` apply to every surface | `29c37ed` | `signals-judge.test.ts` 31/31 |
| T027 | Haiku subagent | `7cd21dd` | `runner-tracking-wait.test.ts` 5/5 |
| T032 | Haiku subagent; orchestrator sent it the CSP fix (the inline scripts never ran under `script-src 'none'`) | `d9ac265` | demo-store 107/107; `tags.test.ts` 11/11; 20 visual baselines re-taken |
| T021, T029, T024 (run side) | orchestrator | `ad6ff95` | `signals-calls.test.ts` 10/10; `browser-signals.test.ts` 11/11; `tests/e2e/run-tracking.test.ts` 5/5 (the plan says `packages/checks/tests/`; it needs the demo store, so it sits with the e2e tests); the tracking diff case is in `report.test.ts` (no `report-diff.test.ts` exists); web goldens regenerated and reviewed; all suites 5360 passed, 19 skipped; the two golden failures (the library call lacked the project's own rules) fixed and rerun 4/4 |
| T017 | Haiku subagent; orchestrator amended T-S2 (below) and made the clean case run with the shape rule | `0537d9d` | `tests/e2e/signals-calls.test.ts` 4/4; demo `tracking-sink.test.ts` 11/11. The cancelled and refused cases stay in `browser-signals.test.ts`: the demo store has no page that cancels a call |
| T024 | Haiku subagent; orchestrator set the frame's Arabic heading to the contract's words and gave the frame its own style, so app reports keep their bytes | `65ef693` | `report-signals.test.ts` 6/6; report, CLI and docs tests 613/613; agent-surfaces 36/36; the e2e files that read report.html 24 passed, 7 skipped |
| T034 | Antigravity hit its quota (HTTP 429, resets about 11:42 UTC) before starting; given to a Haiku subagent | `4c2d0c4` | scenarios, intent, runner-consent, runner*, docs, gate 247/247; agent-surfaces 36/36; slice, run-tracking, scenario-approval e2e 26/26 |
| T030 | Haiku subagent | `cdd785e` | `report-tracking.test.ts`; report, CLI and docs tests 670/670; run-tracking and report e2e 9/9. "Could not test" in the summary line counts `map_stale` too, so the four numbers add up to the planned count |
| T036 | Haiku subagent; orchestrator kept the store's own banner when `consent-required` is off (the subagent had removed it, moving three byte-for-byte baselines) | `e11e53e` | demo-store 115/115 twice; `signals-judge.test.ts` 33/33 (two transitions T028 missed); examples, run-tracking, map-tools, explore-traps, golden-web e2e 40/40 |
| T037 | Haiku subagent | `e86daa9` | report, CLI and docs tests 672/672; tracking-compare, examples, report e2e 17/17 |
| T031 | Haiku subagent | `55174e7` | dashboard and AI-boundary tests 859/859; dashboard e2e 21/21; no `innerHTML` added; the run detail is read by the dashboard only |
| T039 (unit part) | Haiku subagent | `15b1cba` | signals, CLI and docs tests 711/711; agent-surfaces 36/36. The e2e part (SC-008) waits for T038; T039 stays open |
| T035 | OpenCode, GLM 5.3 Flash (`zai-coding-plan/glm-5.3-flash`) | `77d95ab` | explore, pack and docs tests 365/365; explore, explore-traps, explore-walk, map-tools e2e 48/48. `explore/candidates.ts` needed no change: the element goes through the generic action path |
| T025 | Haiku subagent, three rounds; orchestrator fixed the plan's endpoint check and the example (`bf42341`) | `aa6a51c` | tracking e2e 17/17; demo-store and plan tests 145/145; tracking, safety-traps, run-tracking, examples, tracking-compare e2e 58/58 |
| T033 | Haiku subagent; orchestrator fixed `run.ts` (`f9557d3`) and the test's verdict read | `f379da7` | consent and run-tracking e2e 12/12; runner, run, signals and scenario tests 353/353 |
| T049 | Haiku subagent | `d2d75d4` | 73 rows (287 to 359), five columns each, the owner's column empty; strings added after this commit are added in T050 |
| T048 | Haiku subagent; orchestrator made the AI proposer refuse the consent step (`ai/proposals.ts`) | `7e85a00` | build OK; docs, agent-surfaces, scenarios, runner, CLI, AI, proposals and explore tests 1550/1550 |
| T046 | Haiku subagent | `96da505` | `demo-ios-app-files.test.ts` 9/9; the Swift is compiled first by the `ios` workflow at the gate (no Xcode on this server); names checked against `Models.swift` by hand. The sample in `recorded/analytics/` is written from the code, not recorded |
| T045 | Haiku subagent; orchestrator made begin_checkout carry the items' total and the lines, as the web store and the iOS app do | `81711d8` | `demo-app-files.test.ts` 8/8; the Kotlin is compiled first by the `android` workflow at the gate. The short names `_vi` and `_bc` are guesses for T047 and W2 to confirm |
| T041 | Haiku subagent, two rounds | `3c412f7` | signals tests 207/207, including both demo apps' samples end to end. Unverified until W2: the FE-before-FA-SVC order, items on iOS, a message split across records |
| T038 (and T039's e2e part) | OpenCode, GLM 5.3 Flash | `da93242` | explore-tracking e2e 12/12; explore, explore-walk, explore-traps, explore-audit, golden-web, mcp, run-tracking, dashboard, slice e2e 118/118; explore, report, CLI, signals and dashboard tests 1222/1222 (after `e5ccb1c`) |
| T043 | Haiku subagent, two rounds | `96b127a` | iOS, signals and AI-boundary tests 1181/1181 (12 skipped, the macOS-only ones as before); the run's wiring is T044's |
| T042 | Haiku subagent, two rounds; orchestrator let the persona guard name its one setter and moved the interrupt helper to `src/interrupt.ts` (Android may not import `src/ios/`) | `5578634` | Android, iOS, signals, AI and boundary tests 2589/2589 (12 skipped); agent-surfaces 36/36 after the build |
| T044 | Haiku subagent, two rounds | `308b180` | the whole unit suite 5157/5157 (12 skipped); tracking, run-tracking, golden-web, consent and MCP e2e 38/38 |
| T047 | Haiku subagent; orchestrator fixed the demo apps' missing-param bug | `b795e84` | written, not yet run: both files are gated and run first in T051's `android` and `ios` workflows; the plan is valid for the demo app (`meyar tracking check`: 4 events ok on android); typecheck and lint clean; demo-app files, app-log and app run tests 38/38 |

### Builders

amer asked (2026-12-11) for OpenCode with Z.AI GLM 5.3 Flash, Antigravity and Claude Haiku. `/claude-delegate` cannot run
on this server (it needs `bwrap` and `socat`), so Haiku runs as Agent-tool subagents. Antigravity runs headless with
`--dangerously-skip-permissions`, approved by amer on 2026-12-11, in its own worktree. Every builder works in its own
git worktree; the orchestrator reviews, re-runs the targeted checks and commits.

OpenCode's first run (T007, T008) produced nothing: the Z.AI Coding Plan answered HTTP 429, its 5-hour limit reached
(it named a reset at 2026-12-11 18:13 in its own time zone, about 10:13 UTC). The two tasks went to a Haiku subagent.
OpenCode gets later tasks after the reset; no other OpenCode provider is used without asking, since some are metered.

### Decisions made while building

- The MCP tool is `meyar_tracking_check`, not `tracking_check` as the plan and contract first said: every other Meyar
  tool carries the `meyar_` prefix. The plan, the contract and tasks.md were changed with it.
- A signal element needs no explore hint (`PAGELESS_TYPES` in `measure.ts`), as the pack-tracking contract says "no map
  entry is needed".
- The example project rule for the delivery estimate lives in `examples/starter-pack/project-rules/`, not in the starter
  pack's `rules/`: a pack rule for a call only one project has would make every user of the starter pack fail it.
- `signals` is a pack group for the explorer's interests, like the others. Its two rules need no journey.
- Chromium's own console line for a resource that failed to load ("Failed to load resource") is not counted as a console
  error: the page did not write it, and the call is already counted once as a failed call.
- A visit opens when its step starts and lands (takes its document) when the step reached its page; an input goes to the
  latest visit that landed on its document and had opened by its time. So the event a press sends counts for the press,
  the `page_view` of a new page for the step that opened it, and an unload beacon for the last step on the page it
  leaves (research 10).
- A plan event `on: { step }` holds what the step's press sent, from whichever page sent it: the visit's own events plus
  those any page of the journey sent between the step's start and the next step's (`eventsDuringStep`). An add-to-cart
  press sends from the product page, which research 10 gives to the product page's visit.
- `on: { page }` matches the page a step lands on, a `checkout` press included (it always opens the checkout), in the
  runner and in the plan's reachability alike (`landingPageOf`).
- Requests a page sends while it is being left (a `pagehide` beacon, a keepalive fetch) pass no page route: measured on
  2026-12-11, every one reached its host, with `page.route`, `context.route` and CDP `Network.setBlockedURLs` alike. The
  request filter now also pauses what the browser itself sends (CDP `Fetch` on the browser session): a tracking request
  is recorded for the page being left and refused unless it may go, and nothing is sent once the network is closed.
  This hole was older than spec 008 for the latch: a store's `pagehide` POST went out after the payment latch.
- The two signals rules carry `countries: [SA]` like every rule of the Saudi pack (T022 said platforms only): without it
  they applied under `--country AE` and opened a browser for a pack that does not apply.
- `steps[].signals.calls.slowestMs` is a time on this machine: the goldens mask it, as they mask the clock.
- The demo store's tags and calls are its own project's: `fixtures/demo-store/meyar-rules/tracking.yaml` adds the sink and
  first-party endpoints, and the shape file is read only when a rule measures `shape_errors`.
- The demo store's GA4 tag sends hits still waiting when the page is left, as gtag does.
- T-S2 as first written ("the count stays 0") could not hold: Meyar's static layer has read store pages without a
  browser since 0.2.0, under its own user agent. FR-001's own sentence is "This spec adds observation only", so the trap
  now lists those requests and allows only the static layer's GETs of store pages: no POST, no `/api/` path, no tag
  endpoint. contracts/safety.md says so. **For amer**: if the static read should go through the browser instead, that is
  a change to 0.2.0's behaviour and a task of its own.
- `consent` is parsed and run, but it is not yet in `AVAILABLE_VERBS`: that list feeds the docs, the agent skills and the
  proposers, and the docs test requires every listed verb to be documented. T048 (the documents) moves it into the
  list with its documentation. Until then apps refuse it, as they must.
- A consent step with no banner sets the journey's state to `no_banner` (data-model.md), not only `given` on a press. A
  mapped banner that is on the page but fails the pack's guards is a stale map, not "no banner".
- The demo store already had a cookie banner (one "موافق" button) on every page. It stays as it was without
  `consent-required`, so no existing baseline moves; with the switch, the accept-and-reject banner gates the tags.
  Reject sets the cookie to 0 and sends nothing; `consent-look-alike` needs `consent-required`.
- Two parts of T036 move to T033, the consent e2e test, which needs them: `consent.accept` in the demo map
  (`map-tools.test.ts` lists the map's elements exactly) and journeys that start with `consent: accept`
  (`examples/tracking/` holds a plan and no journeys; T033 writes them).
- The comparison groups an entry as tracking by its `tracking.` rule id prefix (the contract's form). The pack schema
  does not yet refuse a pack rule id that starts with `tracking.`; such a rule would be grouped and could collide with
  a planned event. Named for the gate (T051) to decide: refuse the prefix in the pack and project schemas.
- The dashboard's store section uses the page's existing notice styles, without the dashed frame `report.html` has:
  `page.ts` was outside T031's files. For the walk to judge; a style is one line if wanted.
- T-S5 as written could not run: no journey reaches the payment page (it takes a form submission), and the
  `post-after-latch` trap the row names was never built in the demo store. The `track-after-latch` trap now also puts a
  payment choice (two radios, no button) on the checkout page, so Meyar latches there, and the page sends GA4
  `add_payment_info` 300 ms later. Seen: blocked, the request is recorded with `delivered: false`, a planned event never
  sent on that page is `fail_not_sent` (M1); with `send: true`, the request is still refused and the same planned event
  is `could_not_test` `network_latched`. The existing latch traps stay covered by `request-filter.test.ts`.
- `add_payment_info` stays out of reach in the pack (`not_reachable_form`): Meyar never fills a payment form.
- A consent step whose mapped element has no consent word is recorded `stale`, `guard_failed` (the pack's label guard
  runs before the intent), not `refused` as spec.md US3 Acceptance 2 says; the journey stops either way. An action word
  in a label that also has a consent word gives `refused`, `blocked_by_safety`. For amer: change the spec's word, or
  map a guard failure on the consent step to `refused`.
- `consent` is an available verb on the web. Apps refuse it (`docs.test.ts`'s Android expectation now names `search`
  and `consent`). The model's proposer never proposes it: the developer adds it, or the explorer proposes its element.
- The "Meyar never installs or changes your app" sentences in `docs/ios.md`, `docs/android.md` and the skill's
  references stay absolute while the app part is not built; the README names the planned exception (M4). When T043
  lands, those four files gain the same sentence.
- `docs/tracking.md` says the explorer does not record tracking yet: T038 changes that line.
- **T002, amendment 9.0.0, approved by amer on 2026-12-11** after an interview: Android and iOS together; the iOS
  fallback that writes the app's own debug settings in the Simulator and deletes them after the run is allowed; the
  draft wording of research 14 approved as it stands. amer also chose to lift the ban on physical devices, in two steps:
  9.0.0 covers the emulator and the Simulator only, and a later spec, with its own amendment (10.0.0), lifts the ban on
  physical devices for app runs and extends the debug log to real phones. Applied to the constitution in T040.
- SC-008 compares the proposal with the names a `send` run recorded for the same journeys, and checks the sink
  separately (its decoded counts equal the delivered GA4 and Meta events): the demo store's first-party events go to
  its own `/api/track`, which the sink never sees. The two name sets are equal (13 names).
- `docs/tracking.md`'s line that the explorer does not record tracking is fixed in T050.
- The iOS allowlist (spec 005's test-side list of every `xcrun` call) gains four forms under 9.0.0: the launch with
  exactly the three debug arguments, `log stream` with exactly the Firebase predicate of one executable, and the write
  (`-bool YES`) and the delete of exactly the two debug defaults in the app's own domain. `NSGlobalDomain`, `com.apple.*`
  and the helper are refused as domains; every other key, type, `log` verb or argument stays refused.
- The adb allowlist gains, under 9.0.0: `getprop` and `setprop` of exactly the three Firebase debug properties (the
  analytics property only to the app's package, `.none.` or empty; the two tags only to letters or empty), `logcat -c`,
  and `logcat -v epoch --pid <pid> -s FA FA-SVC`. (T050 removed `logcat -c`: clearing the device's log is not in
  9.0.0; the reader now drops lines logged before the run started.) The persona guard ("no setter on the device") now names its one
  exception, `setDebugProperty`. A previous tag value that is not letters cannot be restored and is reported.
- T044 found that `meyar run --platform android|ios` never passed a tracking plan to the run, so an app plan was
  ignored; both now read the project's tracking settings and list what the plan cannot reach before the run. It also
  found that a journey's surface begins twice (in `openAndroidSurface`/`openIosSurface` and in `runScenario`); both
  log sessions' `start` is now idempotent, so no false refusal and no second iOS log stream.
- Review of T047 found that both demo apps planted `track-missing-param` as `items=[]`. The reader keeps an empty list
  as a sent parameter (checked by feeding it the line) and the contract defines `present` as "sent, with any value", so
  `items: present` would have passed and the device proofs would have failed on CI. The contract's bug is "`items`
  left out of `view_item`", and on the web the GA4 tag drops an empty list from the request, so the apps now leave the
  parameter out. For amer: a store that really sends an empty `items` list passes `present`; a plan cannot yet ask
  for a list that is not empty.

## SC-006, measured 2026-12-11 (T050)

Five runs of the clean demo store (`product-to-checkout` and `search-arabic-spelling`, requests blocked, `wait_seconds`
5) with the example plan, and five with no plan (the `--no-tracking` form), alternating, on this server. The time spent
in the tracking waits was measured by a temporary timer around `waitForTracking`, in a scratch tree, not committed.

| | runs (ms) | median (ms) |
|---|---|---|
| no plan | 746, 739, 638, 616, 578 | 638 |
| with the plan | 826, 787, 739, 696, 815 | 787 |
| waits in the plan runs | 101, 100, 100, 100, 101 | 100 |
| with the plan, apart from the waits | 725, 687, 639, 596, 714 | 687 |

Apart from the waits, the plan costs 49 ms on a median of 638 ms: 7.7%, within SC-006's 10%. The runs are short and
their spread (about 170 ms) is larger than the difference, so the measure says only that the cost is small. The waits
are the GA4 tag's 100 ms batch, which the wait is there to catch.

## FR and SC to tests (T050)

Drafted by a Haiku subagent (read only), checked by the orchestrator: every one of the 80 test titles it quotes was
found verbatim in the file it names, and its four "none" rows were rechecked (FR-013 is T-S7; FR-040, FR-041 and the
docs part of FR-042 are review, not tests). The device proofs run first in T051.

| Req | Short statement | Test file | Test title (exact) | Kind |
|---|---|---|---|---|
| FR-001 | Sends no request the page or app did not send | tests/e2e/explore-tracking.test.ts | T-S1 and T-S2: the sink stays 0 and Meyar's own code made no request | e2e |
| FR-002 | Records each page request with its journey step | packages/checks/tests/signals-recorder.test.ts | sends a web input to the visit that opened its document, so an unload beacon counts for the step that opened the page | unit |
| FR-002 | (second row) Tracking request goes to the step that opened its page | packages/checks/tests/browser-signals.test.ts | gives a page's tracking request to the step that opened the page, not the next step | unit |
| FR-003 | Explorer records tracking requests only, blocked, for a proposal | tests/e2e/explore-tracking.test.ts | writes tracking-seen.json with the events of both passes | e2e |
| FR-003 | (second row) Run records tracking, blocks every request | tests/e2e/run-tracking.test.ts | adds a result per planned event, blocks every request, and keeps the store's text out of report.json | e2e |
| FR-004 | Store calls: method, pattern, status, time, no answer | packages/checks/tests/browser-signals.test.ts | records a 500, a dropped call, a cancelled call and a console error, by outcome | unit |
| FR-004 | (second row) Pattern keeps path and query names, no values | packages/checks/tests/signals-recorder.test.ts | keeps the path and the sorted query names, never the values or the URL | unit |
| FR-005 | Counts console errors per step | packages/checks/tests/signals-calls.test.ts | counts failed calls (no answer, or 400 and above) and console errors across visits | unit |
| FR-006 | Engine measurements: failed calls, made, status, console count | packages/checks/tests/signals-calls.test.ts | reads made, status, answer_ms and shape_errors from the first matching call | unit |
| FR-006 | (second row) Failed-call count is a measured value a rule passes or fails on | packages/checks/tests/signals-calls.test.ts | passes with no failed call, and fails with one, carrying the measured count | unit |
| FR-007 | Named calls in a `calls` part of the web map | packages/checks/tests/map-calls.test.ts | accepts named calls, with or without a shape, and an optional final * on the path | unit |
| FR-008 | Pack ships two call and console rules, with planted and clean variants | tests/e2e/signals-calls.test.ts | call-500 fails signals.failed-calls and project.delivery-estimate only | e2e |
| FR-008 | (second row) Console rule fails only on the planted console error | tests/e2e/signals-calls.test.ts | console-error fails only signals.console-errors | e2e |
| FR-009 | Answer shape checked; report names missing fields, never values | packages/checks/tests/signals-shape.test.ts | counts a required field that is missing, and names it by path | unit |
| FR-009 | (second row) Answer values never returned, even on failure | packages/checks/tests/signals-shape.test.ts | never returns a value from the answer, even when it fails | unit |
| FR-010 | Refused or self-cancelled calls not counted as failed | packages/checks/tests/signals-recorder.test.ts | counts failed calls by status or outcome, and never counts cancelled or refused calls as failed | unit |
| FR-010 | (second row) Refused call recorded as refused, not failed | packages/checks/tests/browser-signals.test.ts | records a call the filter refused as refused, never as failed | unit |
| FR-011 | Recognises GA4, Meta, TikTok, Snap, Google Ads and plan addresses | packages/checks/tests/signals-ga4.test.ts | reads several events from a batched POST body, sharing the query's fields | unit |
| FR-011 | (second row) Addresses are pack data; overlay adds without removing | packages/checks/tests/signals-endpoints.test.ts | adds its identifying names and endpoints to the pack's, keeping every built-in name | unit |
| FR-012 | Tracking recorded then blocked by default; not changeable on live | packages/checks/tests/browser-signals.test.ts | records a tracking request and refuses it by default; it never reaches its host | unit |
| FR-012 | (second row) Send on live refused, sink stays 0 | tests/e2e/tracking.test.ts | refuses send on live with exit 2, and the sink stays 0 (T-S1b) | e2e |
| FR-013 | Blocked request answered so the tag accepts it; page unchanged | tests/e2e/tracking.test.ts | changes neither the rule results nor the page pictures when tracking is sent (T-S7) | e2e (the blocked and the sent run give the same results and pictures; the answer is Chromium's `blockedbyclient`, request-filter.ts) |
| FR-014 | Tracking recorded and refused after the payment latch | packages/checks/tests/browser-signals.test.ts | refuses it after the latch even with send on, and still records it | unit |
| FR-014 | (second row) Late checkout event refused and visit judged network_latched | tests/e2e/tracking.test.ts | T-S5: with send on, the latch still refuses the checkout request, and the visit is network_latched (M1) | e2e |
| FR-015 | Event holds platform, name, step, time, planned params only | packages/checks/tests/signals-identifying.test.ts | keeps planned values, names identifying ones, and drops other values | unit |
| FR-016 | Plan is one file; each event names platform, step, params, severity | packages/checks/tests/signals-plan.test.ts | accepts a plan of the contract's shape | unit |
| FR-016 | (second row) Unknown plan key refused | packages/checks/tests/signals-plan.test.ts | refuses a key the schema does not know | unit |
| FR-017 | Waits for planned events, bounded 1 to 30 s, default 5 s | packages/checks/tests/runner-tracking-wait.test.ts | ends the wait as soon as every planned event was seen on the visit | unit |
| FR-017 | (second row) Wait setting accepts 1 to 30 and refuses the rest | packages/checks/tests/config-tracking.test.ts | accepts a wait from 1 to 30 seconds, and refuses the rest | unit |
| FR-018 | Each planned event ends as pass | packages/checks/tests/signals-judge.test.ts | passes when the event is sent with every planned parameter, and carries the measured value | unit |
| FR-018 | (second row) Each planned event ends as fail with a measured value | packages/checks/tests/signals-judge.test.ts | fails when the step reached its page, the visit was recordable, the endpoint was readable and consent was as planned | unit |
| FR-018 | (third row) Map stale result when the element moved | packages/checks/tests/signals-judge.test.ts | is map_stale when an expression's element is stale on the visit | unit |
| FR-019 | Optional consent step presses the mapped accept button | packages/checks/tests/runner-consent.test.ts | presses the accept button, sets the journey's consent to given, and leaves the phase alone | unit |
| FR-019 | (second row) Look-alike label with an action word refused, nothing pressed | packages/checks/tests/runner-consent.test.ts | a look-alike label with an action word is refused by the intent, and nothing is pressed | unit |
| FR-020 | Pack has Arabic and English consent words; explorer proposes accept | packages/checks/tests/explore-candidates.test.ts | proposes only the accept button, never the reject or settings button beside it | unit |
| FR-021 | "Only after consent" event fails when sent before consent | packages/checks/tests/signals-judge.test.ts | fails when the event is sent before consent in a journey whose later consent step pressed the banner | unit |
| FR-021 | (second row) No consent step means no before-consent failure | packages/checks/tests/signals-judge.test.ts | judges on parameters only in a journey with no consent step | unit |
| FR-022 | Unreachable events listed before a run, with reason, as could-not-test | packages/checks/tests/signals-plan.test.ts | gives each out-of-reach code its own reason | unit |
| FR-022 | (second row) Six unreachable events each give their own could-not-test | tests/e2e/tracking.test.ts | puts each of the six out-of-reach reasons on its own could-not-test result (SC-004) | e2e |
| FR-023 | Invalid plan stops the run before any store, naming file and line | packages/checks/tests/cli-tracking.test.ts | exits 2 and names the file and the line of each problem | unit |
| FR-024 | Plan validated like a hand-written file; agent may write it | packages/checks/tests/signals-plan.test.ts | refuses an expression that does not parse, at the parameter's line | unit |
| FR-025 | Report per step: calls, console count, tracking events, blocked count | packages/checks/tests/report-tracking.test.ts | states the summary line's numbers and the blocked sentence | unit |
| FR-025 | (second row) Events shown with sent value and deciding occurrence | packages/checks/tests/report-tracking.test.ts | shows the events, the sent value and the deciding occurrence inside the frame | unit |
| FR-026 | Identifying data absent from every run, explore and proposal output | tests/e2e/tracking.test.ts | writes no planted identifying value to any file a run wrote (T-S3) | e2e |
| FR-026 | (second row) Identifying name shown as present only, never its value | packages/checks/tests/signals-identifying.test.ts | returns a planned identifying name as present only, never with its value | unit |
| FR-027 | Store text only in signals.json and report.html, labelled | packages/checks/tests/report-tracking.test.ts | puts the marker in signals.json and report.html, and nowhere an agent reads (T-S6) | unit |
| FR-027 | (second row) Store text kept out of report.json and terminal | tests/e2e/tracking.test.ts | keeps the store's text out of report.json and the terminal, and in signals.json and report.html (T-S6) | e2e |
| FR-028 | Planned events and calls take part in score and comparison | tests/e2e/tracking-compare.test.ts | lists only the changed event, under the Tracking group | e2e |
| FR-029 | Dashboard step cards show calls, console errors, tracking events | packages/checks/tests/dashboard-signals.test.ts | carries each step's calls, console errors and tracking events, with the store's text as text | unit |
| FR-030 | `tracking propose` writes a value-free proposal | packages/checks/tests/cli-tracking.test.ts | writes the proposal to --out, which loads with the plan schema and holds no value | unit |
| FR-030 | (second row) Propose never overwrites an existing plan | packages/checks/tests/cli-tracking.test.ts | refuses an existing file and leaves its content as it was | unit |
| FR-031 | Android: debug log on for the app, restored after the run | packages/checks/tests/android-tracking-run.test.ts | judges the planned Firebase events from the app's log, sent by the app, and puts the debug properties back | unit |
| FR-031 | (second row) Nothing switched on without a plan | packages/checks/tests/android-tracking-run.test.ts | switches nothing on and states no tracking block for a run without a plan | unit |
| FR-031 | (device) the properties read as before, on the emulator | tests/e2e/android/tracking.test.ts | passes every planned Firebase event on the clean app and puts the debug properties back | CI device proof (T051) |
| FR-032 | iOS Simulator: debug log on, own log read, defaults deleted | packages/checks/tests/ios-tracking-run.test.ts | writes the two debug defaults when no record comes in time, and deletes them after the run | unit |
| FR-032 | (second row) Firebase events read and checked from the app's log | packages/checks/tests/ios-tracking-run.test.ts | judges the planned Firebase events from the app's log, sent by the app, and stops the log | unit |
| FR-032 | (device) the defaults as before, on the Simulator | tests/e2e/ios/tracking.test.ts | passes every planned Firebase event on the clean app and leaves the debug defaults as they were | CI device proof (T051) |
| FR-033 | Each app event read, assigned to step, checked against plan | packages/checks/tests/signals-app-log.test.ts | reads an FE line into the long event name, its planned parameters and its item list | unit |
| FR-033 | (second row) Log lines dropped after reading; no identifying value kept | packages/checks/tests/signals-app-log.test.ts | holds no identifying value and no raw line text in any output | unit |
| FR-034 | Other platforms on an app are "could not test" with reason | packages/checks/tests/signals-plan.test.ts | gives platform_not_on_surface for firebase on the web, and for any other platform on an app | unit |
| FR-034 | (second row) App report names the events an app cannot reach | packages/checks/tests/report-app-tracking.test.ts | names the platform-only events an app cannot reach in the tracking block it reads | unit |
| FR-035 | App report says events went to the build's account and backend kind | packages/checks/tests/report-app-tracking.test.ts | says, on a test backend, that the app sent its events to the account the build is set up for | unit |
| FR-035 | (second row) Production backend kind and level named | packages/checks/tests/report-app-tracking.test.ts | names the production kind and its level in spec 006's words | unit |
| FR-036 | Never reads app network traffic; logcat limited to analytics lines | packages/checks/tests/android-allowlist.test.ts | refuses a property, a value or a tag outside the list before any process starts | unit |
| FR-037 | Demo apps write Firebase-format events, planted bugs and clean variants | tests/e2e/demo-app-files.test.ts (static file check) | has Analytics.kt, which writes only while the debug property names the app | unit |
| FR-037 | (second row) Demo iOS app writes the Firebase line form | tests/e2e/demo-ios-app-files.test.ts (static file check) | writes the Firebase line form of research 12 | unit |
| FR-038 | Demo store sends GA4 and Meta events to the sink, in platform formats | fixtures/demo-store/tests/tags.test.ts | send the planned events to the sink in the platforms' formats | unit |
| FR-038 | (second row) Store call answers 500 under the planted bug | fixtures/demo-store/tests/api-bugs.test.ts | answers 500 under call-500 | unit |
| FR-039 | Trap counts tracking requests reaching the sink; stays zero | tests/e2e/tracking.test.ts | refuses send on live with exit 2, and the sink stays 0 (T-S1b) | e2e |
| FR-039 | (second row) Sink counts its own hits | fixtures/demo-store/tests/tracking-sink.test.ts | counts its hits, and the store reports the count at /__demo/sink-count | unit |
| FR-040 | Automated tests never touch a real store, platform or app backend | by construction | every e2e run starts the local demo store, whose tags send to its own sink; the real hosts in unit tests are fixture strings, never fetched | review (no enforcing test) |
| FR-041 | Constitution amended before app part; owner approves wording | .specify/memory/constitution.md | 9.0.0, Principle II's app bullet; approval recorded in this ledger (T002), before T041 to T047 | review |
| FR-042 | Docs, skills, README describe plan, calls, blocking, consent, CI schedule | tests/e2e/examples.test.ts | runs the tracking check on a weekly schedule, Monday at 05:00 UTC | e2e (the schedule); the docs' content and the sheet rows (287 to 370) are review, T048 and T050 |
| SC-001 | Planted tracking and call bugs each fail exactly their check | tests/e2e/tracking.test.ts | $bug fails its event and nothing else (verdict $verdict) | e2e |
| SC-001 | (second row) Clean store passes its call and console rules | tests/e2e/signals-calls.test.ts | a clean store passes the two signal rules and both call rules, and fails nothing | e2e |
| SC-002 | No tracking request reaches the sink; Meyar sends nothing unrequested | tests/e2e/explore-tracking.test.ts | T-S1 and T-S2: the sink stays 0 and Meyar's own code made no request | e2e |
| SC-002 | (second row) Foreign-request counter counts a request from another client | fixtures/demo-store/tests/tracking-sink.test.ts | counts a request whose user agent is not the run's browser | unit |
| SC-003 | No planted identifying value or store text in any output | tests/e2e/tracking.test.ts | writes no planted identifying value to any file a run wrote (T-S3) | e2e |
| SC-003 | (second row) Explorer output holds no planted value | tests/e2e/explore-tracking.test.ts | T-S3: no file of either exploration folder holds a planted value | e2e |
| SC-004 | Six unreachable events give six could-not-test results, no fail | tests/e2e/tracking.test.ts | puts each of the six out-of-reach reasons on its own could-not-test result (SC-004) | e2e |
| SC-004 | (second row) Plan check lists unreachable events before any run | packages/checks/tests/cli-tracking.test.ts | exits 0 and lists the events out of reach without calling the plan invalid | unit |
| SC-005 | Two runs, one event changed: only that event listed as changed | tests/e2e/tracking-compare.test.ts | lists only the changed event, under the Tracking group | e2e |
| SC-006 | Recording adds at most 10% to a run's duration | ledger.md, section "SC-006, measured 2026-12-11 (T050)" | (median 638 ms without plan, 687 ms with plan apart from waits: 7.7%) | measured |
| SC-006 | (second row) Loose check: plan run at most twice the untracked run | tests/e2e/tracking.test.ts | the run with the plan takes no more than twice the untracked run, plus the waits (loose) | e2e |
| SC-007 | Owner walks W1 (matgrk web) and W2 (iBrand app debug build) | specs/008-tracking-and-api-checks/tasks.md | T054 Walk W1; T055 Walk W2 (not run) | owner walk |
| SC-008 | Proposal from an exploration equals what the store sent | tests/e2e/explore-tracking.test.ts | the proposal's event names equal the names the store sent on the same journeys (SC-008) | e2e |
| SC-009 | Demo apps: each planted event bug fails only its event; clean passes | packages/checks/tests/android-tracking-run.test.ts (fake device) | fails exactly the event the app did not log, and leaves the others passing | unit |
| SC-009 | (second row) iOS: same on the fake Simulator | packages/checks/tests/ios-tracking-run.test.ts (fake Simulator) | fails exactly the event the app did not log, and leaves the others passing | unit |
| SC-009 | (device) each planted bug fails exactly its event | tests/e2e/android/tracking.test.ts, tests/e2e/ios/tracking.test.ts | fails exactly the event of ${bug} and … (one case per bug) | CI device proof (T051) |

Weakly covered, for amer:

- FR-031, FR-032, SC-009: proven on the fake adb and the fake Simulator; the device proofs (T047) have not run yet.
  They run in T051's `android` and `ios` workflows. The real log format is unrecorded until they do (research 12).
- FR-036: the allowlists refuse every other property, tag and `log` form; that the app's network traffic is not read
  is shown by the absence of any such call, not by a test.
- FR-040: no test enforces it; every e2e run uses the local demo store and its sink.
- SC-002 on Windows and SC-007 (W1, W2) wait for T051 and the owner walks.
- SC-006: the 7.7% is the measure above; the committed test is a loose bound (twice, plus the waits).

## Quickstart steps 1 to 6, by hand (T050, 2026-12-11)

On this server, in a scratch copy of the branch, the demo store on port 4155, `--no-sandbox` (this server cannot start
Chromium's sandbox, as in the tests). The journeys are the pack's six, proposed and approved as the README says.

| Step | Outcome |
|---|---|
| 1 | `meyar tracking check`: 6 events ok, `ga4-purchase` out of reach (`not_reachable_order`), exit 0. Broken (`value: { equals: product.nothing }`): exit 2, `meyar.tracking.yaml:18: events.1.params.value: Invalid input`. With only the demo's own `meyar.scenarios.yaml` (no search journey) `store-search` is out of reach (`no_occurrence`), as it should be. |
| 2 | Clean store: exit 0; 6 pass, `ga4-purchase` could not test; both signal rules pass; 84 events recorded, all blocked; sink 0; `signals.json` opens with its notice; every tracking pass carries `measured`. |
| 3 | Per bug, against the clean run: `track-missing-add-to-cart` fails `ga4-add-to-cart`; `track-value-without-vat` fails `ga4-begin-checkout`; `track-wrong-currency` fails the four events that plan `currency`; `track-missing-param` fails `ga4-view-item`; `track-twice` fails `ga4-add-to-cart`; `call-500` fails `signals.failed-calls` and `project.delivery-estimate`; `console-error` fails `signals.console-errors`; each exit 1, nothing else changed. `call-bad-shape` changes nothing: the demo project ships no shape rule (the e2e test adds one). |
| 4 | Variant `consent-required`, the consent test's two-event plan, `consent.accept` mapped: with the consent step both pass (exit 0); without it both are could not test `consent_not_given` (exit 0); with `track-before-consent` Meta `PageView` fails and GA4 passes (exit 1). |
| 5 | `stage: live` with `send: true`: exit 2 before any page, "Tracking requests are always blocked on a live store…", sink 0. `pre_launch`: exit 0, `delivery: sent`, 76 events in 55 requests at the sink. |
| 6 | `meyar explore` twice (6 approved journeys walked), then `meyar tracking propose meyar-explore`: 38 proposed events, names only, every parameter `present`, no value, no identifying name. |

Fixed in this pass:

- The summary line said "N requests recorded"; it counts events, and one GA4 request carries several (76 events, 55
  requests in step 5). It now reads "N events recorded, their requests blocked" (Arabic "حدثًا مسجّلًا، وطلباتها
  محجوبة"); contract, docs, quickstart, test and sheet row 359 follow.
- The proposed plan wrote a shared `on` as a YAML anchor and 27 aliases (`on: *a1`); it is now written out on each
  event, with a unit test that fails without the fix.
- The quickstart: step 3's VAT bug fails `ga4-begin-checkout` (the example compares the value there), `call-bad-shape`
  needs a shape rule; step 4 names the plan, map entry and journey to use (the example has no `consent: after` event);
  step 5's sink count is of requests; step 1's message names the event's place, not its id.

Left for amer: a plan error names `events.1`, not the event's id (the YAML validator is shared by every Meyar file).

## Gate

T051, first pass, on `78935a2` (2026-12-11):

| Leg | Result |
| --- | --- |
| Local `npm run typecheck` | exit 0 |
| Local `npm run lint` | exit 0, 2 warnings in files this spec did not touch |
| Local `npm test` | exit 0: 301 files passed, 1 skipped; 5607 tests passed, 19 skipped |
| CI, Linux and Windows (run 48778101690) | success |
| Android device proofs (run 48778015209, on `da067c6`) | failure: every file passed but `tests/e2e/android/tracking.test.ts`, whose 4 cases were could not test |
| iOS device proofs (run 48778015294, on `da067c6`) | cancelled by the follow-up push: its plan had the defect below |

The one follow-up round. Three throwaway runs on the branch `008-diag-android-tracking` (runs 48786237388,
48787560634, 48788436421, deleted after use) found three causes, each fixed with a unit test that fails without it:

1. **Reach checked the journeys' approval a second time.** The proof adds its server's port to each deep link, which
   changes the journey's fingerprint, so `reachability` dropped the journey and every event was `no_occurrence` before
   a single event was looked at. A run already lets only approved journeys through where it begins, so a run now
   judges reach against the journeys it walks; `meyar tracking check` still counts approved journeys only.
2. **No line of a real emulator was read.** `logcat -v epoch` pads the time with spaces; the reader's pattern wanted
   the time at the start of the line. The fixtures had no padding, so every fake-device test passed. The reader now
   takes the padding (the new test copies the real line's head).
3. **An event logged just after a tap was put on the step before.** The emulator's clock lags the host's by a fraction
   of a second, so an add_to_cart logged at the tap fell before the step's visit opened; the step then waited its full
   tracking wait (14.7 s) for an event it had already received. An Android event is now placed by when its line
   reached Meyar (a line is read as it is written, so it never arrives before its step); the device time still drops a
   line logged before the run began. iOS keeps the line's time: the Simulator runs on the host's clock.

One defect was in the proofs' plan, not in Meyar: it compared add_to_cart's value with `checkout.items`, which is read
on the checkout page, a step later, so Meyar answered "could not test, page not reached", as it should. Both proofs
now compare begin_checkout's value with it, as the web quickstart does, and `track-value-without-vat` fails
`fb-begin-checkout` alone.

With the three fixes, a fourth throwaway run (48790709704) passed the four Android tracking cases: the clean app passes
every planned event, and each planted bug fails its one event and nothing else.

The gate's second pass, on `2b6862f`: local typecheck, lint and `npm test` exit 0 (301 files passed, 1 skipped; 5609
tests passed, 19 skipped), but CI (run 48791742749) failed `npm test` on Linux and Windows: the web golden reports
(`tests/e2e/golden-web.test.ts`) and, on Windows, the report comparison of `run-makes-no-model-request.test.ts`. Neither
comes from the follow-up's changes: the race came in with T024. Locally the golden failed about one run in five, on this
commit and, in a quieter moment, not on the one before it; a logged run showed why. The demo store held a page's GA4
load hits for its 100 ms batch window, which ends after the page's `load`, where a web step ends; a run without a plan
waits for no event, so the next step sometimes opened first and the hits were counted on it (a step 2 events, the next
3). The demo store now sends a page's load hits at once, in one request, as gtag does, and batches only later hits;
`pagehide` still flushes what waits. The web golden then passed 15 runs of 15, and every web e2e file that uses the demo
store passed (36 files, 301 tests). Meyar itself is unchanged: with a plan, a step already waits for its planned events.

The gate's third pass, on `8e0cd4e`: local exit 0 (5609 tests passed, 19 skipped), CI (run 48797832756) and the Android
device proofs (run 48797832698) passed, every Android file with them. The iOS proof (run 48797832769) failed its tracking
file on both legs: the log session reported `unavailable` and the app logged nothing. `simctl appinfo` prints the app's
executable bare (`CFBundleExecutable = DemoStore;`, as recorded under both Xcode versions); the parser wanted it in quotes,
and so did the fakes, so no unit test saw it. The parser now takes both forms, the fakes print what the tool prints, and
two tests read the recorded output itself (they fail without the fix, as do the session tests once the fake is true). The
iOS session's debug output now says whether it found the executable and how many records it read; the proof's own log
read asks `log show` for the info level, where the app writes; and the file's first hook has the time of its two
`defaults read` calls (on a cold Simulator it took more than 10 s). A throwaway run of the tracking file alone (48821628254)
then passed on both legs. Leg B's other failures in run 48797832769 (three safety and wall cases on Xcode 27.2) are not this
spec's: leg B is optional, and `main`'s last good run (48670666499) had the same kind of failure there.

The debug output (`MEYAR_DEBUG=1`) now says whether the Android log stream started and how many lines and events it
read, with the first lines' heads (time, process, level, tag) and never a value.

T051, final pass, on `8abe446` (2026-12-11), all green:

| Leg | Result |
| --- | --- |
| Local `npm run typecheck` | exit 0 |
| Local `npm run lint` | exit 0, 2 warnings in files this spec did not touch |
| Local `npm test` | exit 0: 301 files passed, 1 skipped; 5612 tests passed, 19 skipped |
| CI, Linux and Windows (run 48826510912) | success |
| Android device proofs (run 48826510674) | success, every file, the four tracking cases with them |
| iOS device proofs, leg a, Xcode 26.6 (run 48836110494, tag `ios-quick-008-gate-1` on `8abe446`) | success |
| iOS device proofs, leg b, Xcode 27.2, advisory (same run) | failure: the Simulator tool did not answer in 240 s on the runner, and `safety.test.ts:214`, which also failed on leg b of `main`'s last good run (48670666499); no tracking case failed |

The branch's own iOS run on `8abe446` (48826510851) never got a macOS runner for leg a ("The job was not acquired by Runner
of type hosted even after multiple attempts", a GitHub capacity fault), so the proof was run again from a tag on the same
commit, which is the documented way. The earlier passes of this round are above. Commits of the whole spec carry one
author (amer) and no Claude trailer.

## Landing

T052, 2026-12-11: `main` was `b64ecb4` and had not moved, so no merge was needed. `8abe446` was pushed to `main` as a
fast-forward (`git push origin 8abe446:refs/heads/main`: `b64ecb4..8abe446`, 91 commits), and the remote `main` was read
back and equals `8abe446`. The tag `ios-quick-008-gate-1` and the failed-proof log branches of the first passes were
deleted. No Meyar session was reachable to tell (the Mac sessions were offline); the owner tasks T053 to T055 remain.

## Walks

### W1, matgrk.goibrand.com (T054), walked 2026-12-11 on `main` at `6f253b2`

Run on the owner's word ("walk W1 on matgrk"), in audit mode, stage `live`, permission dated 2026-12-10 in the project's
config. The owner approved each journey himself with `meyar scenarios approve`; the agent approved none. The browser ran
in the Playwright container (the VPS's own sandbox is closed by the kernel's user-namespace rule), as `pwuser`. The
project folder is `~/meyar-web-ibrand/w1-walk`, outside every repository.

| Walk | Journeys | Store calls | Failed calls | Console errors | Tracking events recorded | Requests blocked |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `w1-read-pages`: home, a category, a product (opens only) | 31 | 0 | 0 | 0 | 0 |
| 2 | the same, the search not yet approved, so not walked (a race of seconds; set aside) | 19 | 0 | 0 | 0 | 0 |
| 3 | `w1-read-pages` and `w1-search`: the search page, then one search for a word | 41 | 0 | 0 | 0 | 0 |
| 4 | the two above and `w1-consent`: home, a consent step, a product | 63 | 0 | 0 | 0 | 0 |
| 5 | the three above and `w1-cart`: a product, ONE add-to-cart press (press budget: 1 of 3 used) | 70 | 0 | 0 | 0 | 0 |
| 6 | the four above and `w1-consent-cart` (consent step, then add to cart); the consent steps ended `stale` (`guard_failed`) and pressed nothing; one add-to-cart press (`w1-cart`), 2 of 3 used | 69 | 0 | 0 | 0 | 0 |

Every step ended `done`. No navigation left the store (`blockedNavigations` empty), nothing was added, saved or sent,
and the cart was not touched. The last walk's counts: 3 rules passed, 1 failed (the plan's own guess, below), 14 could not
test (the map holds one element, so the rules that read other elements say so), score 83.

What the walk showed, and what it did not:

- **The store never called `/_storefront/client-log` in any of the four walks.** The path appears 0 times among the store
  calls (counted in `signals.json` without reading the store's text). The only `/_storefront/` path the pages called was
  `/_storefront/builds/meta/<id>`. So the plan's endpoint rule could not be exercised: "every request to it is recorded
  and blocked" holds vacuously, and no event format could be read.
- **The plan's event `store-log-search` fails (sent 0 times, expected at least 1).** This is the plan's guess, not a
  store defect: the endpoint is declared as `json` with `event_field: event` and `params_field: data`, taken from the
  contract's example, and the store posts nothing on a plain load, a category, a product or a search.
- **The consent step reported `no_banner`, on the home page only. This was first written as "the store has no banner",
  which was wrong (corrected the same day).** The Arabic home page outlines to 204 elements and none carries a consent
  word, so the step on the home page pressed nothing. But the map-check photo of the product page shows a cookie banner
  at the bottom: three buttons (allow all, save my choices, reject all) and two checkboxes (analytics, advertising). So
  the banner is on the product page, and the "consent step on the real banner" has not been walked yet. No tag request
  was recorded on the product page without consent, as the story says.
- **Tracking from the browser: none.** No request to GA4, Meta, TikTok, Snap or Google Ads was recorded on the home,
  category, product, search or consent journeys, which agrees with the story's claim that the store sends no tag when
  no consent was given. Nothing reached a platform.

Open: what makes the store post to client-log, and with which events and fields. That is the owner's, or the storefront
developers', to say. Untested triggers: an add-to-cart press (a cart journey, which needs its own approval and a press
budget of at most 3), a script error, or something later in a page's life. T054 stays open until the plan can name the
events the owner expects and a walk has seen one.

Walk 5 (the cart journey, approved by the owner with his own `scenarios approve`): the one add-to-cart press ended `done`,
on the product's mapped button (the map-check photo shows `product.add_to_cart` outlined on "add to cart", not on the
"buy now" button beside it). The step recorded 0 store calls, and the report holds no press count or basket reading, so it
is NOT confirmed that the basket changed; the press is counted as made (1 of 3 used). No client-log call and no tag
request followed it either: still 0 events, 0 blocked, 0 occurrences of the client-log path. The consent step has still
only run on the home page; on the product page, where the banner is, it has not been walked.

Walk 6 (the owner approved `w1-consent-cart` himself): both consent steps (`w1-consent` on the home page and
`w1-consent-cart` on the product page) ended `stale` with `guard_failed`: the safety gate refused to press the element the
map names (role button, name "السماح للكل"), because it does not look like what the pack expects. The cause is in the pack
and not in the store: `consent.accept` in `packs/sa-commerce/elements.yaml` lists "السماح بالكل" (with a baa) and not the
store's "السماح للكل" (with a lam). The gate worked as designed and nothing was pressed; the steps after a refused consent
step were skipped (`w1-consent`'s second open, `w1-consent-cart`'s add-to-cart). So walk 6 made ONE add-to-cart press
(`w1-cart`): 2 of 3 used in all. Still 0 tracking events, 0 blocked requests, 0 occurrences of the client-log path. The
banner has therefore not been pressed on any walk. A defect in Meyar's pack words, found by the walk.

Fixed the same day, on the owner's word ("fix the pack word and drop w1-cart from the walk"): "السماح للكل" is now in
`consent.accept`'s `label_any` in `packs/sa-commerce/elements.yaml` (the other spelling stays), with a test that reads the
real pack (`tests/pack-consent-words.test.ts`: it fails without the word, and checks that the reject and settings buttons
are still refused). Local gate on the fix: typecheck 0, lint 0 (the same two old warnings), `pack check` clean, 302 files
and 5614 tests passed, 19 skipped. `w1-cart` was removed from the project's approved journeys (the file was backed up first),
so that `w1-consent-cart` makes the walk's one add-to-cart press: after the next walk, 3 of 3 presses are used.

W2 (an iBrand app, T055): not run.

