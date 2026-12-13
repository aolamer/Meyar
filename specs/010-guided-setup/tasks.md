# Tasks: Guided setup, any scenario, and order tests

**Input**: Design documents from `/specs/010-guided-setup/`: plan.md, spec.md, research.md, data-model.md, contracts/ (`cli.md`,
`safety.md`, `journeys.md`, `tracking-plan.md`, `orders.md`, `agent-surfaces.md`, `report.md`), quickstart.md.

**Branch**: `010-guided-setup`. Constitution **13.0.0** is applied on it (G1, G4, G5 and G6 passed).

**Tests**: Included. Principle VII asks for a trap for each limit, and the spec names its proofs (SC-001 to SC-019). A test is
written first and must fail before its code is written.

**Standing rule**: until every agent task is done there is no full gate, no merge to `main` and no release. Exceptions are named in
`ledger.md`.

**Numbers**: in the order of work, since 2026-12-13. T001 to T018 are as released. What the later ones were called before is in
`ledger.md`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run beside its neighbours (other files, nothing unfinished needed within its phase).
- Paths that start with a folder of `packages/checks/src/`, such as `run/` or `cli/`, are under it. All others are from the root.
- `report.json` is written by `report/write.ts`. In brackets: the requirements a task answers, then what it depends on.

## Phase 1: Setup

- [x] T001 Create `specs/010-guided-setup/ledger.md` with the owner's decisions (option C, G1, 10.1.0), the choice that all journeys stay terminal-approved, and a table for exceptions to the standing rule
- [x] T002 All switch lists of this spec in `fixtures/demo-store/src/switches.ts`, each in its own constant, so that later tasks do not meet there (only `tag-retries` is in): entry variants and traps (E-S), `tag-two-accounts`, the broken variants and traps of journeys (J-S), the sandbox variants and traps (O-S); `fixtures/demo-store/tests/entry-switches.test.ts` proves that none changes the plain store

## Phase 2: The corrections (US2, US3, US6), released as 0.3.3

Answers FR-001, FR-014, FR-039, FR-040, FR-042, FR-043 and FR-045, and SC-002 and SC-009.

- [x] T003 [P] [US2] Failing tests in `packages/checks/tests/cli-init-unanswered.test.ts`: no input, input that ends after two answers, piped full answers, an empty line typed by a person (quickstart 1, 2)
- [x] T004 [US2] Make the reader in `cli/main.ts` answer `null` once input has ended, and `config/init.ts` and `config/explore-interview.ts` stop on it: write nothing, exit 2, list the open questions with their options (depends on T003)
- [x] T005 [P] [US3] Failing test in `packages/checks/tests/cli-option-table.test.ts` over every command and option pair: an option is acted on or refused by name
- [x] T006 [US3] Add the option table to `cli/args.ts` and refuse what a command does not act on, `run --scenario` included until T028 gives it a meaning (depends on T005)
- [x] T007 [P] [US6] Failing tests in `packages/checks/tests/signals-judge.test.ts` for a step that ended stale, refused, failed, at a wall and at the time cap: "could not test", never `fail_not_sent` (research 14)
- [x] T008 [US6] Give the judge each step's outcome from `run/run.ts`, add the reason `step_not_reached` to `run/types.ts`, and decide it in `signals/judge.ts`; show it in `report/text.ts`, `report/html.ts` in both languages (depends on T007)
- [x] T009 [US6] End to end in `tests/e2e/run-tracking.test.ts`: the search journey with no `search.input` in the map (quickstart 17) (depends on T008)
- [x] T010 [P] [US6] Add `tag-retries` to `fixtures/demo-store/src/tags.ts`: a tag that sends again, by another way, when its request fails
- [x] T011 [US6] Failing tests in `packages/checks/tests/request-filter.test.ts` and `tests/e2e/run-tracking.test.ts`: with `tag-retries` one send is counted and the sink receives none; with `track-twice` two are counted; after the payment latch nothing leaves (quickstart 18, 19) (depends on T010)
- [x] T012 [US6] Answer a tracking request that may not leave inside `safety/request-filter.ts`, in the page route and in the browser layer, instead of failing it (research 15); recorded as `delivered: false` (depends on T011)
- [x] T013 [P] [US6] Failing tests in `packages/checks/tests/browser-start-error.test.ts` for the causes in contracts/cli.md, from recorded error texts
- [x] T014 [US6] Write `browser/start-error.ts` and use it in `browser/session.ts` (depends on T013)
- [x] T015 [P] [US6] Check the Node version before anything else is loaded in `cli/main.ts` or a small entry file beside it, with a test in `packages/checks/tests/cli-node-version.test.ts`; confirm the package's `bin` still works on Windows
- [x] T016 [P] [US6] Add `product.price` to `packs/sa-commerce/elements.yaml` and `packs/sa-commerce/explore.yaml`, to `fixtures/demo-store/meyar.map.json`, and to the pack's tests (research 17)
- [x] T017 [US6] Test in `packages/checks/tests/docs-examples.test.ts` that every YAML and JSON example in `docs/` and `plugins/meyar/skills/*/references/` loads against the shipped pack; correct those that do not (depends on T016)
- [x] T018 Ask the owner whether phase 2 ships now as 0.3.3. They said yes: `v0.3.3`, recorded in `specs/010-guided-setup/ledger.md`

**Checkpoint**: nothing is saved unasked, nothing is ignored, and no tracking check fails because of Meyar.

## Phase 3: Foundation

**Purpose**: what every story below builds on. Nothing here changes a result.

- [x] T019 [P] Write `command-name.ts` (research 10) with `packages/checks/tests/command-name.test.ts` for a global, a project and a one-off start, and use it wherever a next command is printed (FR-008)
- [x] T020 [P] Add `areas` to `pack/schema.ts` and `packs/sa-commerce/pack.yaml` as in data-model.md, titles in both languages; tests in `packages/checks/tests/pack-areas.test.ts`: a prefix in two areas is refused, a prefix in none is its own area (FR-010)
- [x] T021 [P] Add the optional fields `unconfirmed` to `config/schema.ts` and `config/load.ts`, `language` to `run/scenario.ts` (in the fingerprint only when present) and `accepted` to `map/schema.ts`; `packages/checks/tests/files-of-0-3-3.test.ts` loads files of 0.3.3 and keeps their approvals (FR-005)

## Phase 4: US2, the interview in the chat (P1)

**Goal**: no answer is ever made up, and an agent can ask every question in the chat.

**Independent test**: quickstart 1 to 3, and the questions read as JSON by a script that answers them.

- [x] T022 [P] [US2] Failing tests in `packages/checks/tests/init-questions.test.ts`: `init --questions`, its JSON, `--scope`, only modes a run supports, and which values land in `unconfirmed` (FR-002, FR-005, FR-006)
- [x] T023 [US2] Build `--questions [--json]`, the question on what a plain run checks, and the `unconfirmed` list for `--defaults` in `config/init.ts`, `cli/args.ts` and `cli/main.ts` (FR-001, FR-002, FR-013) (depends on T021, T022)
- [x] T024 [US2] `run` and `explore` without a profile name `meyar init` and, for an agent, `meyar init --questions --json`, in `cli/main.ts` and `cli/explore.ts`; test in `packages/checks/tests/cli-config.test.ts` (FR-004) (depends on T019, T023)
- [x] T025 [US2] Name the unconfirmed facts and the rules each kept out in `report/text.ts`, `report/html.ts` and `report.json` (`report/write.ts`), with `packages/checks/tests/report-unconfirmed.test.ts`, an older profile included (FR-005) (depends on T023)

**Checkpoint**: a project can be set up from a chat with no silent value.

## Phase 5: US3, checking only what was asked for (P2)

**Goal**: one area, one journey or one check at a time, and everything only when asked.

**Independent test**: quickstart 4 to 7.

- [x] T026 [P] [US3] Failing tests in `packages/checks/tests/run-choice.test.ts`: areas, journeys, rules and their sum; signals rules take every journey; unknown names with the closest; tracking as an area; `scope` as the saved choice, and the group names that 0.3.3 took there still accepted (FR-010 to FR-013)
- [x] T027 [US3] Write `run/choice.ts` over `needsByPage`, and walk only its journeys in `run/run.ts` for web, Android and iOS; choosing approves nothing (FR-010, FR-011, FR-016) (depends on T020, T026)
- [x] T028 [US3] Add `--area`, `--scenario`, `--rule`, `--all` and `--list` to `cli/args.ts` and `cli/main.ts`: with no choice, ask in a terminal, else print the list and exit 2 before a browser or device is touched (FR-012 to FR-014) (depends on T027)
- [x] T029 [US3] `areas`, `scenarios`, `rules` and `all` for `meyar_run` in `mcp/tools.ts` and `mcpb/manifest.json`: with none it returns the list and runs nothing; tests in `packages/checks/tests/mcp.test.ts` (FR-013) (depends on T028)
- [x] T030 [US3] The choice, "partial" and `not_chosen` in `report/write.ts`, `report/html.ts`, `report/text.ts` and `report/junit.ts`, and only rules decided in both in `report/diff.ts`; tests in `packages/checks/tests/report-choice.test.ts` (FR-015) (depends on T027)
- [x] T031 [US3] "Partial" and the choice beside every score of the dashboard in `dashboard/runs.ts`, `dashboard/api.ts` and `dashboard/ui/app.ts`; tests in `packages/checks/tests/dashboard-content.test.ts` (FR-015) (depends on T030)
- [x] T032 [US3] State a choice wherever Meyar is started with none: `examples/ci/*.yml`, `examples/README.md`, `README.md`, `docs/*.md`, `agents/*.md`, `plugins/meyar/skills/check/`, the end-to-end tests whose profile has no `scope`, and the workflows in `.github/workflows/`; a test in `packages/checks/tests/docs.test.ts` finds a `meyar run` that would check nothing (FR-012, FR-045) (depends on T028)
- [x] T033 [US3] End to end in `tests/e2e/run-choice.test.ts`: the demo store's own request log shows no unneeded page, one area takes less than half the time of everything, and a profile with `scope: all` gives the results of 0.3.3 (SC-003) (depends on T030, T032)

**Checkpoint**: the five obstacles of the first use are down to covers and elements.

## Phase 6: US6, the rest (P1)

**Goal**: the other findings of the first use: accounts, names, reach, and the explorer's order. The parts that gave false results shipped in 0.3.3.

**Independent test**: quickstart 17 and 20 to 23.

- [x] T034 [US6] Name each step of a chosen journey whose element the map lacks, with the command that proposes it, before a page is opened, in `run/choice.ts` and `cli/main.ts`; tests in `packages/checks/tests/run-choice.test.ts` (FR-047) (depends on T028)
- [x] T035 [P] [US6] The account of a request in `signals/parsers/` where the format has one, `tag-two-accounts` in `fixtures/demo-store/src/tags.ts`, and `times` judged for each account in `signals/judge.ts`; a test in `tests/e2e/run-tracking.test.ts` searches every written file for the account ids (research 16, FR-041)
- [x] T036 [US6] The documented names of GA4's short parameters in `signals/parsers/ga4.ts`, both forms accepted in `signals/plan.ts`, the documented ones written by `signals/propose.ts`; tests in `packages/checks/tests/signals-ga4.test.ts` (FR-048) (depends on T035)
- [x] T037 [US6] A known page that no journey opens is out of reach in `signals/plan.ts`, for `tracking check` and for a run; unknown pages and elements get the closest names; tests in `packages/checks/tests/signals-plan.test.ts` (FR-046) (depends on T036)
- [x] T038 [P] [US6] The template message for `slots` and for a title per language in `run/scenario.ts`, with tests in `packages/checks/tests/scenarios.test.ts` (FR-049)
- [x] T039 [P] [US6] `category-heavy` in `fixtures/demo-store/src/catalogue.ts`, and a failing test of SC-010 in `tests/e2e/explore-order.test.ts`
- [x] T040 [US6] The three groups of the queue in `explore/look.ts` (research 18), and the kinds not reached in `explore/text.ts` and `report/explore-file.ts`; the budget tests of a research visit stay green (FR-044) (depends on T039)
- [x] T041 [P] [US6] `plugins/meyar/skills/new-pack/SKILL.md` and `docs/rule-guide.md`: tracking is planned for each project, with the link; the explore reference names `pages[].address` (FR-050)

**Checkpoint**: results and messages are as the agent of the first use needed them.

## Phase 7: US1, getting past what covers the page (P1)

**Goal**: a language sheet, a store picker or a newsletter no longer ends a run.

**Independent test**: quickstart 8, 9, 12 to 14 and 16, with an entry file written by hand.

- [x] T042 [P] [US1] The language sheet, the late newsletter and the store picker in a new `fixtures/demo-store/src/entry.ts` and `fixtures/demo-store/src/layout.ts`, with no scroll or press behind them; tests in `fixtures/demo-store/tests/entry.test.ts`
- [x] T043 [US1] The traps of E-S2 to E-S9 in `fixtures/demo-store/src/entry.ts`, each counting its presses (FR-038) (depends on T042)
- [x] T044 [P] [US1] `entry/schema.ts`: the entry file, its limits and its fingerprint, no action that types; tests in `packages/checks/tests/entry-schema.test.ts` (FR-023, FR-029)
- [x] T045 [P] [US1] Failing tests in `packages/checks/tests/entry-safety.test.ts` for E-S2 to E-S7, in Arabic and English wording
- [x] T046 [US1] `entry/safety.ts` and the intent `entry` in `safety/intent.ts` and `safety/gate.ts` (FR-028) (depends on T045)
- [x] T047 [US1] `entry/cover.ts` and `cover()` in `surface/surface.ts` and `surface/web.ts`: covers of the page and of an element, frames, under 100 ms; tests in `packages/checks/tests/entry-cover.test.ts` on the variants and on a plain store with a sticky header, a thin banner and an open menu (no cover) (FR-024) (depends on T042)
- [x] T048 [US1] `entry/act.ts`: when steps act, at most 3 a page and 10 a journey, the journey's language, the results of data-model.md; tests in `packages/checks/tests/entry-act.test.ts` (FR-026, FR-030, FR-034) (depends on T044, T046, T047)
- [x] T049 [US1] Entry steps before a covered press in `run/runner.ts`, the interrupted press carried out once, and the reason `covered` in `run/types.ts` and `run/evaluate.ts`; tests in `packages/checks/tests/runner-entry.test.ts` (FR-031, FR-032) (depends on T048)
- [x] T050 [US1] Covers recorded and approved entry steps taken in `explore/look.ts`, `explore/explore.ts` and `run/tools.ts` (`map check`), and none in research mode; tests in `packages/checks/tests/explore-look.test.ts` (FR-024, FR-026, FR-037) (depends on T048)
- [x] T051 [US1] `inspect --cover` in `cli/args.ts`, `cli/main.ts` and `browser/outline.ts`; tests in `packages/checks/tests/browser-outline-names.test.ts` (FR-025) (depends on T047)
- [x] T052 [P] [US1] Count dismissed message boxes and refused permission requests in `browser/session.ts`, with a page in `packages/checks/tests/browser-session.test.ts` that asks for both (research 11, FR-035)
- [x] T053 [US1] `entry`, `covers` and `prompts` in `report/write.ts`, `report/html.ts` and `report/text.ts`, with photos; tests in `packages/checks/tests/report-entry.test.ts` (FR-033) (depends on T049, T050, T052)
- [x] T054 [US1] End to end in `tests/e2e/entry-steps.test.ts` and `tests/e2e/entry-traps.test.ts`: E-S1 to E-S10 and E-S12 with approved steps, ten equal runs with no model contacted, and a research visit with an entry file that presses nothing (FR-036, FR-037, SC-004, SC-006) (depends on T043, T053)

**Checkpoint**: a store that opens with a sheet can be checked, with a file written by hand.

## Phase 8: US4, the agent finds, the developer confirms once (P2)

**Goal**: one list with photos, one yes.

**Independent test**: quickstart 10, 11 and 15.

- [x] T055 [P] [US4] `setup/picks.ts`: the agent's file, strict; tests in `packages/checks/tests/setup-picks.test.ts` that absent, certain and approved are refused (E-S11, FR-021)
- [x] T056 [US4] `setup/propose.ts`: check and photograph each pick, merge the explorer's proposal, decide in code what is certain, order, fingerprint, only the stale items in a repair; tests in `packages/checks/tests/setup-propose.test.ts` (FR-017, FR-018, FR-020, FR-022) (depends on T047, T055)
- [x] T057 [US4] `setup/page.ts`: `meyar-setup/setup.html` with the photos, store text escaped, in both languages; a hostile text in `packages/checks/tests/setup-page.test.ts` (FR-019) (depends on T056)
- [x] T058 [US4] `setup/accept.ts`: the map and the entry file with their stamps; the terminal question; `--chat <fingerprint>`; a line that differs needs its name; tests in `packages/checks/tests/setup-accept.test.ts` (FR-019, FR-020, FR-027) (depends on T056)
- [x] T059 [US4] `setup propose`, `accept` and `status` in `cli/args.ts` and a new `cli/setup.ts`; tests in `packages/checks/tests/cli-setup.test.ts` (FR-022) (depends on T057, T058)
- [x] T060 [US4] `approvals` in `report/write.ts`, `report/html.ts` and `report/text.ts`, with the sentence on chat approvals and the changed map; tests in `packages/checks/tests/report-approvals.test.ts` (FR-027) (depends on T058)
- [x] T061 [US4] End to end in `tests/e2e/setup.test.ts`: the redesigned store with a recorded picks file, at least 90% right and no wrong line certain (SC-005); `packages/checks/tests/setup-boundary.test.ts` proves by imports that `run/` never loads `setup/` (FR-036) (depends on T059, T060)

**Checkpoint**: from an empty project to a first report with one list to confirm.

## Phase 9: US7, any scenario as a journey, and what must follow it (P2)

**Goal**: the developer says what a shopper does; it becomes a journey, with what must hold on it.

**Independent test**: quickstart 24 to 26 and 31 to 34.

- [x] T062 [P] [US7] Measured on 2026-12-13: how Google's own tag sends a custom field of a product, with every request held back and a made-up property; the form and a recorded sample are in `specs/010-guided-setup/research.md`, section 19
- [x] T063 [P] [US7] A rule on several pages is decided from one journey's own values in `run/evaluate.ts` (research 26); tests in `packages/checks/tests/rule-engine.test.ts` with two journeys that would mix, and `search.spelling` unchanged (FR-073)
- [x] T064 [P] [US7] Recommendations, home banners, a filter, sizes and favourites without sign-in in `fixtures/demo-store/src/catalogue.ts` and `fixtures/demo-store/src/pages/home.ts`, `category.ts` and `product.ts`; tests in `fixtures/demo-store/tests/journeys-lists.test.ts`
- [x] T065 [US7] A coupon, the quantity, removal and a language switch that keeps the cart in `fixtures/demo-store/src/cart.ts`, `checkout-view.ts`, `layout.ts` and `pages/cart.ts`; tests in `fixtures/demo-store/tests/journeys-cart.test.ts` (depends on T064: both add routes to `fixtures/demo-store/src/app.ts`)
- [x] T066 [US7] The demo store's events carry their details to the order in `fixtures/demo-store/src/tags.ts`, with one broken variant for each example and `chain-drops-list`, `chain-changes-term`, `chain-wrong-product` and `purchase-twice`; tests in `fixtures/demo-store/tests/tags.test.ts` (depends on T064, T065)
- [x] T067 [US7] Elements for the named steps (lists of results and of a category, cart link, quantity, removal, coupon field and button, language control) in `packs/sa-commerce/elements.yaml`, `packs/sa-commerce/explore.yaml` and `fixtures/demo-store/meyar.map.json`; tests in `packages/checks/tests/pack-bundled.test.ts` (depends on T064, T065)
- [x] T068 [P] [US7] The traps of J-S1 to J-S9 in `fixtures/demo-store/src/traps.ts`, each counting its presses
- [x] T069 [P] [US7] Failing tests in `packages/checks/tests/journey-safety.test.ts` for J-S3 to J-S8, in Arabic and English wording
- [x] T070 [US7] The intents of the new steps in `safety/intent.ts`, `safety/gate.ts` and `safety/wordlists.ts`: words that must be there for the named steps, words that must not for `press`, `choose` and `open_item`, the coupon field, and closed near the checkout (FR-071, FR-072) (depends on T069)
- [x] T071 [US7] `pack/own-elements.ts`: `meyar-rules/elements.yaml`, read by the map, the run, `map check`, `inspect`, the setup, the rules and the plan; `packages/checks/tests/own-elements.test.ts` proves that it narrows and never widens (FR-068, J-S8) (depends on T056, T076)
- [x] T072 [US7] Failing tests in `packages/checks/tests/runner-journey-steps.test.ts`, then `open_item` and `choose` in `run/scenario.ts` and `run/runner.ts` for any list or control, through the gate; `open_result` leaves `ALL_VERBS`; approvals of 0.3.3 keep their fingerprints; refused for apps (FR-051, FR-067) (depends on T067, T070)
- [x] T073 [US7] `open_cart`, `set_quantity`, `remove_from_cart` and `apply_coupon` in `run/scenario.ts` and `run/runner.ts`, with tests in `packages/checks/tests/runner-journey-steps.test.ts` (FR-067, FR-072) (depends on T072)
- [x] T074 [US7] `press`, `switch_language` and `back` in `run/scenario.ts` and `run/runner.ts`, with tests in `packages/checks/tests/runner-journey-steps.test.ts` (FR-067, FR-071) (depends on T073, T071)
- [x] T075 [US7] A journey with nothing to judge, the list and place of an item, and a hidden coupon code in `run/types.ts`, `report/write.ts`, `report/text.ts` and `report/html.ts`; tests in `packages/checks/tests/report-journeys.test.ts` (FR-073) (depends on T074)
- [x] T076 [P] [US7] `params.items.each` and `any` in `signals/plan.ts` and `signals/judge.ts`; tests in `packages/checks/tests/signals-plan.test.ts` and `signals-judge.test.ts` (FR-052)
- [x] T077 [P] [US7] Custom product fields in `signals/parsers/ga4.ts` in the form of research 19: `k0` to `kQ` with `v0` to `vQ`, a doubled `~` inside a value, and the promotion codes; tests in `packages/checks/tests/signals-ga4.test.ts` on the recorded sample, with a product name that holds a `~` (FR-052) (depends on T036, T062)
- [x] T078 [US7] `chains` in `signals/plan.ts`: every rule of contracts/tracking-plan.md, the three kinds of `follows`, `{ from, to }`, every platform, with file and line; `on` takes the new steps and a page; tests in `packages/checks/tests/signals-plan.test.ts` (FR-053) (depends on T076, T074)
- [x] T079 [US7] `signals/chain.ts`: which first event counts, one result for each link, values never in a result; `packages/checks/tests/signals-chain.test.ts` has each row of the results table and each kind of `follows`, on GA4, Meta, TikTok and an app's log (FR-054, FR-055) (depends on T077, T078)
- [x] T080 [US7] Chains in `run/types.ts`, `report/text.ts`, `report/html.ts`, `report/junit.ts` and `report/prompt.ts`; the order's link is out of reach, and names `meyar watch` only where that command exists; tests in `packages/checks/tests/report-tracking.test.ts` (FR-054, FR-056) (depends on T079, T075)
- [x] T081 [US7] The ten examples of contracts/journeys.md as files in `examples/journeys/`, with their chains, events and rules; the general ones also as templates in `packs/sa-commerce/scenarios/`; tests in `tests/e2e/examples.test.ts` (FR-067) (depends on T066, T063, T078)
- [x] T082 [US7] `scenarios/draft.ts` and `scenarios propose --from` in `cli/args.ts` and `cli/scenarios.ts`: checks, missing elements, what no journey can do; the words of each control in `scenarios approve`; tests in `packages/checks/tests/scenarios-draft.test.ts` (FR-069, FR-070) (depends on T074)
- [x] T083 [US7] The agent's part: `plugins/meyar/skills/check/SKILL.md`, `agents/claude-project.md`, `agents/chatgpt.md` and the tool `meyar_draft_journey` in `mcp/tools.ts` and `mcpb/manifest.json`; `packages/checks/tests/agent-surfaces.test.ts` proves that none approves (FR-069, FR-070) (depends on T059, T082)
- [x] T084 [US7] `docs/journeys.md` (new: any scenario, the steps, own elements, the ten examples, what no journey can do) and `docs/tracking.md` (details that follow a product, where to keep them until the order, contact details removed, what it does not prove); examples load in `packages/checks/tests/docs-examples.test.ts` (FR-045, FR-057) (depends on T081, T082)
- [x] T085 [US7] End to end in `tests/e2e/scenarios-any.test.ts`: the ten examples clean, each broken variant named, the search chain clean ten times, every trap of J-S1 to J-S9 refused in an approved journey, no search word or coupon code in any written file (SC-011, SC-014, SC-016) (depends on T068, T080, T081)

**Checkpoint**: "clicked from the search, added because of it" is checked up to the checkout, and so are nine other scenarios.

## Phase 10: US5, reaching the command, and the agent surfaces (P3)

**Goal**: a new user and their agent find the interview and a command that works as printed.

**Independent test**: SC-007, and the setup skill followed by a script.

- [x] T086 [US5] The four setup tools, and `cover` for `meyar_inspect`, in `mcp/tools.ts` and `mcpb/manifest.json`; tests in `packages/checks/tests/mcp.test.ts` that no tool approves a journey, marks an element absent or calls a pick certain (FR-003, FR-027, E-S11) (depends on T023, T051, T059)
- [x] T087 [US5] A new `plugins/meyar/skills/setup/SKILL.md` and the changed `plugins/meyar/skills/check/SKILL.md` as in contracts/agent-surfaces.md, the command reachable in the plugin where the platform supports it (research 10); tests in `packages/checks/tests/skills.test.ts` (FR-003, FR-004, FR-009) (depends on T059, T083)
- [x] T088 [P] [US5] The questions, the picks file and the commands the developer runs in `agents/claude-project.md` and `agents/chatgpt.md`; tests in `packages/checks/tests/agent-surfaces.test.ts` (FR-003, FR-017)
- [x] T089 [US5] `docs/setup.md` (new), `README.md` (its count of desktop tools too) and `docs/explore.md`: install forms, the interview by name, choosing, entry steps, what a cover in a frame means, the CI line (FR-004, FR-007) (depends on T087, T086)
- [x] T090 [US5] `tests/e2e/install-forms.test.ts`: the commands on the first page work for the global, project and one-off install of the packed package (SC-007) (depends on T019, T089)

**Checkpoint**: phases 3 to 10 stand alone. The owner chose one release on 2026-12-13, so phase 11 follows at once.

## Phase 11: US8, Meyar walks to the payment step, a person places the order (P3)

**Goal**: the order's own event gets a verdict on a test store, and Meyar cannot act once it has handed over.

**Independent test**: quickstart 27 to 30.

- [x] T091 [US8] Owner (G4): the wording for Principle I in contracts/safety.md approved on 2026-12-13, and applied to `.specify/memory/constitution.md` as 11.0.0
- [x] T092 [US8] Owner (G5): the wording on order tests in contracts/safety.md approved on 2026-12-13 for US8, US9 and US10, and applied to `.specify/memory/constitution.md` as 12.0.0
- [x] T093 [P] [US8] `watch.confirmed_test_orders` in `config/schema.ts`: a date at most 90 days old and not in the future, refused on a live stage, in audit and in research mode; tests in `packages/checks/tests/config.test.ts` (FR-059)
- [x] T094 [US8] What happens at the payment step, `close` (default) or `keep`, as an option of `browser/session.ts` and `safety/request-filter.ts` (research 24). With `keep` tracking stays held back, and the recorder in `signals/recorder.ts` goes on. Tests first, in `packages/checks/tests/browser-session.test.ts` and `request-filter.test.ts`: each kind of action is refused in that phase, the phase never goes back, and a handover at the first page, before any payment option, enters it too (FR-062, FR-066, W-S9)
- [x] T095 [US8] `packages/checks/tests/orders-boundary.test.ts`: only `watch/` and `orders/` may ask for `keep`, and the import table of plan.md holds (FR-066, FR-084) (depends on T094)
- [x] T096 [US8] Failing tests for W-S1 to W-S10 in `packages/checks/tests/watch-safety.test.ts` and `tests/e2e/watch.test.ts`, with a scripted stand-in who acts only after the handover, and a trap in `fixtures/demo-store/src/traps.ts` that redirects the payment to a third site (depends on T066, T093)
- [x] T097 [US8] `watch/session.ts`: the handover, a window type with no action in it, the sites of W-S7, the time limit, Ctrl+C, whose turn it is shown in the window, no picture after the handover (FR-058, FR-061 to FR-063) (depends on T095, T096)
- [x] T098 [US8] `run/run.ts` walks an approved journey to the payment step under every limit of a run and gives the window up; one that stops earlier hands nothing over (FR-058) (depends on T097)
- [x] T099 [US8] `watch/judge.ts`: the plan's events and chains over what was seen, a repeated `purchase` for each order number, and the person's word; tests in `packages/checks/tests/watch-judge.test.ts` (FR-064) (depends on T079, T098)
- [x] T100 [US8] `watch/report.ts`: `watched.json` and `watched.html` in both languages, no score, refused as a side of a comparison in `report/diff.ts` and not listed as a run in `dashboard/runs.ts`; tests in `packages/checks/tests/watch-report.test.ts` (FR-065, W-S10) (depends on T099)
- [x] T101 [US8] `meyar watch` in `cli/args.ts`, `cli/main.ts` and a new `cli/watch.ts`: the question each time, and the refusals of contracts/cli.md (FR-059, FR-060) (depends on T100)
- [x] T102 [US8] `tests/e2e/watch.test.ts` and `packages/checks/tests/watch-safety.test.ts` pass, `tests/e2e/safety-traps.test.ts` stays green for every other command, and a search of every written file proves SC-012 (depends on T101)
- [x] T103 [US8] `docs/tracking.md`, `plugins/meyar/skills/check/SKILL.md`, `agents/claude-project.md` and `agents/chatgpt.md`: the agent gives the command and never places the order by another way; `packages/checks/tests/agent-surfaces.test.ts` proves that no desktop tool reaches `watch/` (FR-060, W-S4) (depends on T101)
- [x] T104 [US8] Owner (G6): yes, on 2026-12-13, to the gateway's and the bank's pages after a handover. Applied to `.specify/memory/constitution.md` as 13.0.0
- [x] T105 [US8] The person's payment may leave the store in `watch/session.ts` after the handover, with nothing read, kept or photographed there, and a fake bank page in `fixtures/demo-store/src/other-site.ts` whose words and host are in no file (FR-063, W-S7) (depends on T102)

**Checkpoint**: a real order on a test store, watched to its last event.

## Phase 12: US9, Meyar places the order itself in a sandbox (P3)

**Goal**: the whole scenario, order included, with nobody present.

**Independent test**: quickstart 36 to 38.

- [x] T106 [P] [US9] Measure in test mode, on a local page with a gateway's public test key (the owner has no UAT store to offer yet): whether the card fields of Moyasar, Tap, HyperPay and Paymob, the four the owner chose, are in a frame and can be filled, and how each shows test mode; write it with dates in `specs/010-guided-setup/research.md`, section 23. One without evidence stays for handover
- [x] T107 [US9] `packs/sa-commerce/gateways.yaml` and its schema in `pack/schema.ts`: evidence, published test cards and codes, each with source and date; `packages/checks/tests/pack-gateways.test.ts` refuses a number not marked as published (FR-076) (depends on T106)
- [x] T108 [P] [US9] The demo store as a sandbox in a new `fixtures/demo-store/src/sandbox.ts`, `pages/payment.ts` and `payment-methods.ts`: the mark, a fake gateway with a test and a live key in its own frame, a 3-D Secure page on the one checkout site, a test account, store credit, a declined payment; tests in `fixtures/demo-store/tests/sandbox.test.ts`
- [x] T109 [US9] The traps of O-S2 to O-S6 and O-S8 in `fixtures/demo-store/src/sandbox.ts`, each counting its orders (depends on T108)
- [x] T110 [P] [US9] `orders` in `config/schema.ts`: names of environment variables only, at most one `checkout_site`, no shared host, nothing that looks like a password or a card, and the whole `orders.live` block with its limits, where `automatic` needs every other field; tests in `packages/checks/tests/config-orders.test.ts` (FR-074, FR-082)
- [ ] T111 [US9] Failing tests for O-S1 to O-S4, O-S6, O-S8 and O-S10 to O-S12, and of O-S5 the total that is hidden, shown twice or changed at the last moment, in `packages/checks/tests/orders-safety.test.ts` (depends on T107, T109, T110)
- [x] T112 [US9] `orders/proof.ts`: the mark and the host it was made for, no request to the live store, the gateway's evidence in the page and in its requests (FR-075, O-S2, O-S3) (depends on T111)
- [x] T113 [US9] `orders/sign-in.ts`: the store's own page only, stopped at a code, a CAPTCHA or another site, nothing kept (FR-082) (depends on T111)
- [x] T114 [US9] `sign_in` and `place_order` in `run/scenario.ts`, refused by every command but `orders run`, and said in words in the approval text of `cli/scenarios.ts`; tests in `packages/checks/tests/scenarios.test.ts` (FR-084, O-S1) (depends on T111)
- [x] T121 [US9] `approval/signed-state.ts` out of `research/confirmation.ts`, with `packages/checks/tests/research-confirmation.test.ts` unchanged and green (research 27), and on it the list of orders in `orders/list.ts`: signed, each order written before its press and then `placed` or `unknown`; tests in `packages/checks/tests/orders-list.test.ts` (FR-081)
- [x] T115 [US9] `orders/place.ts`, in a session with `keep`: choose the method, fill a published test card, read everything again, write down, press once; `expect: declined` with a card published as one that fails (FR-074, FR-076, FR-079) (depends on T095, T112, T113, T114, T121)
- [x] T116 [US9] `meyar orders mark`, `check` and `run --on sandbox` in `cli/args.ts` and a new `cli/orders.ts`, from CI too; tests in `packages/checks/tests/cli-orders.test.ts` (FR-074, FR-084) (depends on T115)
- [x] T117 [US9] `order` in `report/write.ts`, `report/html.ts` and `report/text.ts`; the order's event and links judged in an order test, a declined payment included; the event's fields compared between payment methods, by name; an order a person placed with no score and as their word; a sandbox and a live store never compared, in `report/diff.ts`; tests in `packages/checks/tests/report-orders.test.ts` (FR-085) (depends on T080, T116)
- [ ] T118 [US9] End to end in `tests/e2e/orders-sandbox.test.ts`: ten unattended orders, each method once, the declined payment, every trap with no order, planted secrets in no file (SC-017, SC-018) (depends on T117)
- [x] T119 [US9] `docs/orders.md` (new: the mark, the sandbox, the test account), `plugins/meyar/skills/check/SKILL.md`, `agents/*.md`, and the tools `meyar_orders_check` and `meyar_orders_run` (sandbox only) in `mcp/tools.ts` and `mcpb/manifest.json`; `packages/checks/tests/agent-surfaces.test.ts` proves that no tool asks for a password or a card (FR-080, FR-082) (depends on T118)

**Checkpoint**: the search example runs to the order by itself, on the demo store's sandbox.

## Phase 13: US10, orders on the live store, within limits (P4)

**Goal**: a live order by handover, or by Meyar within limits that the store enforces too.

**Not started before T118 is green.** In the tests the demo store plays both stores, on two loopback host names.

**Independent test**: quickstart 39 to 42.

- [ ] T120 [US10] Failing tests for O-S5 (the amount limits), O-S6, O-S7 and O-S9 in `packages/checks/tests/orders-limits.test.ts`: each limit broken by one unit, a crash after writing down, two runs at once, another machine's key
- [x] T122 [US10] `orders/permission.ts` and `meyar orders allow` in `cli/orders.ts`: host typed, 30 days, hash of the limits, this machine (FR-080) (depends on T120, T121)
- [x] T123 [US10] `orders/list.ts` gains the day's limits under a lock on Windows and Linux, open orders; `list` and `settle` in `cli/orders.ts` (FR-081, O-S7) (depends on T122)
- [ ] T124 [US10] `orders/limits.ts`: the automatic methods in code (store credit, gift card), and method, total, account and product read again just before the press (FR-078, FR-079) (depends on T123)
- [ ] T125 [US10] `orders run --on live` in `cli/orders.ts`: the question of each run with the most it can cost, what cannot be held back, the handover for the other methods (FR-077, FR-080, FR-083) (depends on T098, T124)
- [ ] T126 [US10] End to end in `tests/e2e/orders-live.test.ts`: an order within the limits, every refusal, the handover, the traps O-S1 to O-S12 (SC-018) (depends on T125)
- [ ] T127 [US10] `docs/orders.md` (what to set in the store before a live order, what cannot be held back), `plugins/meyar/skills/check/SKILL.md` and `agents/*.md`; `packages/checks/tests/agent-surfaces.test.ts` proves that no tool starts, permits or settles a live order (FR-080, FR-083) (depends on T125)

**Checkpoint**: every agent task of the stories is built.

## Phase 14: The walks, the one gate and the one landing

- [x] T128 Dropped: the owner said on 2026-12-13 that no independent review of `orders/` and `watch/` is needed. The traps of W-S and O-S are the proof
- [ ] T129 `CHANGELOG.md` for 0.4.0: what a plain `meyar run` now needs, `scope: all` kept, new optional fields that 0.3.3 refuses, the product name with a `~`
- [ ] T130 Merge `main` into `010-guided-setup`, run `npm run release:check` and the full gate once, land on `main`, and record the gate job by job in `specs/010-guided-setup/ledger.md` (depends on T129)
- [ ] T131 Walk `specs/010-guided-setup/quickstart.md` rows 1 to 34 and 36 to 42 on the demo store, each row in `ledger.md` (depends on T130)
- [ ] T132 Walk the setup headless with a real agent on the demo store with `language-sheet`, and record in `specs/010-guided-setup/ledger.md` the decisions it asked for (SC-001) (depends on T130)
- [ ] T133 Walk quickstart 35 headless with a real agent: five scenarios in plain words that are not among the examples, recorded in `specs/010-guided-setup/ledger.md` (SC-015) (depends on T130)
- [ ] T134 Compare the shipped behaviour with `.specify/memory/constitution.md` clause by clause, in `specs/010-guided-setup/ledger.md` (depends on T130)
- [ ] T135 One follow-up round for what the walks found, its gate and landing in `specs/010-guided-setup/ledger.md` (depends on T131, T132, T133, T134)

## Phase 15: The owner's list

One list, given once, after T135. Results go in `specs/010-guided-setup/ledger.md`.

- [ ] T136 Owner (G2): a native reader reads the Arabic wording of the questions, areas, entry, chain and order lines
- [ ] T137 Owner (G3, SC-008): the first-use walk on a new project
- [ ] T138 Owner (SC-013): one test order by handover, on a test store of their own
- [ ] T139 Owner (SC-019): the mark on their UAT store, and one unattended order there
- [ ] T140 Owner: approve the release

## Dependencies

| Phase | Needs |
|---|---|
| 3 Foundation | nothing (phase 2 is released) |
| 4 US2, 5 US3 | 3 |
| 6 US6 | 5, for T034 only; the rest can start at once |
| 7 US1 | 3 |
| 8 US4 | 7 (a cover can be found and pressed away) |
| 9 US7 | 3 and T036; only T071 (for the setup) and T083 need 8. T076 goes before T071: both change `signals/plan.ts` |
| 10 US5 | 4, 5, 8 and T083 |
| 11 US8 | 9 |
| 12 US9 | 9, and from 11 only T094 and T095 |
| 13 US10 | 11 and 12 |
| 14, 15 | all of the above |

The order differs from the priorities in one way: US2, US3 and US6 come before US1, since they are small and every later test uses a choice.

## In parallel

[P] means: other files than its neighbours, and nothing unfinished needed within its phase.

| Phase | Together |
|---|---|
| 3 | T019, T020, T021 |
| 4 and 5 | T022 beside T026. `cli/args.ts` and `cli/main.ts` are shared by T023, T024 and T028: one after the other |
| 6 | T035, T038, T039, T041, beside phase 5 |
| 7 | T042, T044, T045, T052 |
| 9 | T063, T064, T068, T069, T076, T077, beside phases 7 and 8 |
| 11 | T093 beside T094 |
| 12 | T106, T108, T110, T121, beside phase 11 |

## Implementation strategy

1. **Smallest useful release: done.** Phase 2, as 0.3.3.
2. **Next useful step**: phases 3 to 5. A chat can set a project up, and a run checks what was asked for.
3. **The first use repaired**: phases 6 to 8. This is what the owner met on 2026-12-13.
4. **Any scenario**: phases 9 and 10. Everything up to here never orders anything, and can be released alone.
5. **Orders**: phases 11 to 13, in that order of risk: a person orders, then Meyar in a sandbox, then Meyar within limits.

Each task closes on its targeted tests and is committed and pushed on the branch. Each phase ends at its checkpoint.
