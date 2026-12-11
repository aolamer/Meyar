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
  and `logcat -v epoch --pid <pid> -s FA FA-SVC`. The persona guard ("no setter on the device") now names its one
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

## Gate

Not run. One gate, T051, when every agent task is built.

## Landing

Not landed. One landing, T052.

## Walks

W1 (matgrk web, T054) and W2 (an iBrand app, T055): not run.
