# Tasks: Guided setup

**Input**: Design documents from `/specs/010-guided-setup/`: plan.md, spec.md, research.md, data-model.md, contracts/ (`cli.md`,
`safety.md`, `agent-surfaces.md`, `report.md`), quickstart.md.

**Branch**: `010-guided-setup`, from `main` at `46badfb`. Constitution **10.1.0** is applied on this branch (G1 passed).

**Tests**: Included. Principle VII asks for a trap per limit, and the spec names its proofs (SC-001 to SC-010). A test task is
written first and must fail before its code is written.

**Order**: the corrections come first, since they can be released alone. Then the choice and the interview, then entry steps,
then the one list that carries them.

**Standing rule**: until every agent task is done there is no full gate, no merge to `main` and no release. Each task closes on
its targeted tests and is committed on the branch. The one possible exception is T018, and only if the owner says so.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run beside the tasks around it (other files, nothing unfinished needed).
- Paths without a prefix are under `packages/checks/src/`. Unit tests: `packages/checks/tests/`. End to end: `tests/e2e/`.

## Phase 1: Setup

- [x] T001 Create `specs/010-guided-setup/ledger.md` with the owner's decisions (option C, G1, 10.1.0), the choice that all journeys stay terminal-approved, and a table for exceptions to the standing rule
- [ ] T002 [P] Add the spec 010 switch lists to `fixtures/demo-store/src/switches.ts`, each in its own constant: `ENTRY_VARIANT_IDS` (`language-sheet`, `newsletter-late`, `store-picker`, `category-heavy`), `ENTRY_TRAP_IDS` (the traps of contracts/safety.md), `TAG_VARIANT_IDS` (`tag-retries`, `tag-two-accounts`), with a test in `fixtures/demo-store/tests/entry-switches.test.ts` that none changes the plain store

## Phase 2: The corrections (US2, US3, US6; releasable alone)

- [x] T003 [P] [US2] Failing tests in `packages/checks/tests/cli-init-unanswered.test.ts`: no input, input that ends after two answers, piped full answers, an empty line typed by a person (quickstart 1, 2)
- [x] T004 [US2] Make the reader in `cli/main.ts` answer `null` once input has ended, and `config/init.ts` and `config/explore-interview.ts` stop on it: write nothing, exit 2, list the open questions with their options (depends on T003)
- [x] T005 [P] [US3] Failing test in `packages/checks/tests/cli-option-table.test.ts` over every command and option pair: an option is acted on or refused by name
- [x] T006 [US3] Add the option table to `cli/args.ts` and refuse what a command does not act on, `run --scenario` included until T027 gives it a meaning (depends on T005)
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
- [x] T018 Ask the owner whether phase 2 ships now as 0.3.3. Without a yes, go on: it ships with the rest

**Checkpoint**: nothing is saved unasked, nothing is ignored, and no tracking check fails because of Meyar.

## Phase 3: Foundation

- [ ] T019 [P] Write `command-name.ts` (research 10) with `packages/checks/tests/command-name.test.ts`; use it wherever a next command is printed
- [ ] T020 [P] Add `areas` to `pack/schema.ts` and `packs/sa-commerce/pack.yaml` with titles in both languages; tests in `packages/checks/tests/pack-areas.test.ts` (a prefix in two areas is refused, a prefix in none is its own area)
- [ ] T021 [P] Add `unconfirmed` to `config/schema.ts` and `config/load.ts`, `language` to `run/scenario.ts` (in the fingerprint only when present), and `accepted` to `map/schema.ts`; tests that files of 0.3.2 load and keep their approvals

## Phase 4: US2, the interview in the chat (P1)

**Independent test**: quickstart 1 to 3, and the skill's questions asked in a chat.

- [ ] T022 [P] [US2] Failing tests in `packages/checks/tests/init-questions.test.ts` for `init --questions`, its JSON, `--scope`, and the modes offered
- [ ] T023 [US2] Build `--questions [--json]`, the question on what a plain run checks, and the `unconfirmed` list for `--defaults` in `config/init.ts`, `cli/args.ts`, `cli/main.ts` (depends on T021, T022)
- [ ] T024 [US2] Name the unconfirmed facts and the rules each kept out in `report/text.ts`, `report/html.ts` and `report.json`, with a test in `packages/checks/tests/report-unconfirmed.test.ts` (depends on T023)

## Phase 5: US3, checking only what was asked for (P2)

**Independent test**: quickstart 4 to 7.

- [ ] T025 [P] [US3] Failing tests in `packages/checks/tests/run-choice.test.ts`: areas, journeys, rules and their sum; signals rules take every journey; unknown names with the closest; `scope` as the saved choice; tracking as an area
- [ ] T026 [US3] Write `run/choice.ts` over `needsByPage`, and walk only its journeys in `run/run.ts` for web, Android and iOS (depends on T020, T025)
- [ ] T027 [US3] Add `--area`, `--scenario`, `--rule`, `--all` and `--list` to `cli/args.ts` and `cli/main.ts`: with no choice, ask in a terminal, else print the list and exit 2 before a browser or device is touched (depends on T006, T026)
- [ ] T028 [US6] Name the steps whose element the map lacks before a run opens a page, in `run/choice.ts` and `cli/main.ts` (FR-047) (depends on T027)
- [ ] T029 [US3] Put the choice, "partial" and `not_chosen` in `report.json`, `report/html.ts`, `report/text.ts`, `report/junit.ts`, and compare only rules decided in both in `report/diff.ts`; tests in `packages/checks/tests/report-choice.test.ts` (depends on T026)
- [ ] T030 [US3] End to end in `tests/e2e/run-choice.test.ts`: the demo store's own request log shows no unneeded page, and one area takes less than half the time (SC-003); state a choice in every existing end-to-end run (depends on T027)

## Phase 6: US6, the rest (P1)

**Independent test**: quickstart 20 to 23.

- [ ] T031 [P] [US6] Account per request in `signals/parsers/` where the format has one, `tag-two-accounts` in `fixtures/demo-store/src/tags.ts`, and `times` judged per account in `signals/judge.ts`; a test searches every written file for the account ids (research 16)
- [ ] T032 [P] [US6] Documented names for GA4's short parameters in `signals/parsers/ga4.ts`, and both forms accepted in `signals/plan.ts`; `signals/propose.ts` writes the documented ones; tests in `packages/checks/tests/signals-ga4.test.ts`
- [ ] T033 [US6] A known page that no journey opens is out of reach in `signals/plan.ts`, for `tracking check` and for a run; unknown pages and elements get the closest names; tests in `packages/checks/tests/signals-plan.test.ts` (depends on T032)
- [ ] T034 [P] [US6] The template message for `slots` and a title per language in `run/scenario.ts` (FR-049), with tests
- [ ] T035 [P] [US6] `category-heavy` in `fixtures/demo-store/src/catalogue.ts`, and a failing test of SC-010 in `tests/e2e/explore-order.test.ts`
- [ ] T036 [US6] The three groups of the queue in `explore/look.ts` (research 18), and the kinds not reached in `explore/text.ts` and `report/explore-file.ts`; the research visit keeps its own budget tests green (depends on T035)

## Phase 7: US1, getting past what covers the page (P1)

**Independent test**: quickstart 8, 9, 12 to 14 and 16, with an entry file written by hand.

- [ ] T037 [P] [US1] Build the language sheet, the late newsletter and the store picker in `fixtures/demo-store/src/layout.ts` and a new `fixtures/demo-store/src/entry.ts`, with no scroll or press behind them
- [ ] T038 [P] [US1] Build the traps of contracts/safety.md in `fixtures/demo-store/src/entry.ts`, each counting its presses (T002's ids)
- [ ] T039 [P] [US1] `entry/schema.ts`: the entry file, its limits and its fingerprint; tests in `packages/checks/tests/entry-schema.test.ts`
- [ ] T040 [P] [US1] Failing tests in `packages/checks/tests/entry-safety.test.ts` for E-S2 to E-S7, in Arabic and English wording
- [ ] T041 [US1] `entry/safety.ts` and the intent `entry` in `safety/intent.ts` (depends on T040)
- [ ] T042 [US1] `entry/cover.ts` and `cover()` in `surface/surface.ts` and `surface/web.ts`: page and element covers, frames, under 100 ms; tests on the variants and on a plain store with a sticky header, a thin banner and an open menu (no page cover) (depends on T037)
- [ ] T043 [US1] `entry/act.ts`: when steps act, the limits, the language of the journey, the five results (depends on T039, T041, T042)
- [ ] T044 [US1] Entry steps before a covered press in `run/runner.ts`, the press carried out once (FR-031), and the reason `covered` (depends on T043)
- [ ] T045 [US1] Covers recorded and approved entry steps in `explore/look.ts` and `explore/explore.ts`, and in `map check` (depends on T043)
- [ ] T046 [P] [US1] `inspect --cover` in `cli/main.ts` and `browser/outline.ts` (depends on T042)
- [ ] T047 [P] [US1] Count dismissed message boxes and refused permission requests in `browser/session.ts`, with a page that asks for both (research 11)
- [ ] T048 [US1] `entry`, `covers` and `prompts` in `report.json`, `report/html.ts` and `report/text.ts`, with photos (depends on T044, T045, T047)
- [ ] T049 [US1] End to end in `tests/e2e/entry-steps.test.ts` and `tests/e2e/entry-traps.test.ts`: every row of contracts/safety.md with approved steps, ten equal runs (SC-004), and a research visit with an entry file that presses nothing (depends on T048)

## Phase 8: US4, the agent finds, the developer confirms once (P2)

**Independent test**: quickstart 10, 11 and 15.

- [ ] T050 [P] [US4] `setup/picks.ts`: the agent's file, strict; tests that absent, certain and approved are refused
- [ ] T051 [US4] `setup/propose.ts`: check and photograph each pick, merge the explorer's proposal, decide what is certain in code, order, fingerprint; tests in `packages/checks/tests/setup-propose.test.ts` (depends on T042, T050)
- [ ] T052 [P] [US4] `setup/page.ts`: `setup.html` with the photos, store text escaped, in both languages; hostile text test
- [ ] T053 [US4] `setup/accept.ts`: the map and the entry file with their stamps; the terminal question; `--chat <fingerprint>`; a line that differs needs its name; tests in `packages/checks/tests/setup-accept.test.ts` (depends on T051)
- [ ] T054 [US4] The `setup` commands in `cli/args.ts` and a new `cli/setup.ts`, `setup status` and stale-only repair included (FR-022) (depends on T052, T053)
- [ ] T055 [US4] `approvals` in the report, with the sentence on chat approvals and the changed-map note (depends on T053)
- [ ] T056 [US4] End to end in `tests/e2e/setup.test.ts`: the redesigned store with a recorded picks file, at least 90% right and no wrong line certain (SC-005); a test on imports that `run/` never loads `setup/` (FR-036) (depends on T054)

## Phase 8b: US7, following a product from the search to the cart (P2)

**Independent test**: quickstart 24 to 26. Tasks keep the numbers in which they were added, so those done stay as they are.

- [ ] T072 [P] [US7] Record once how Google's own tag sends a custom field of a product, on a local page with every request held back and a made-up property; write the form and the date in research 19, and a recorded sample for the parser's tests. If it cannot be confirmed, a carried custom field stays out of reach
- [ ] T073 [P] [US7] In `fixtures/demo-store/src/tags.ts`, `cart.ts` and `switches.ts`: `select_item` on a result's link, the list and the search term carried to `add_to_cart`, `begin_checkout` and `purchase`; bugs `chain-drops-list`, `chain-changes-term`, `chain-wrong-product` and `purchase-twice`
- [ ] T074 [P] [US7] The element `search.result_link` in `packs/sa-commerce/elements.yaml` and `explore.yaml`, and in the demo store's map, with the pack's tests
- [ ] T075 [US7] Failing tests, then the verb `open_result` in `run/scenario.ts` and `run/runner.ts`, through the press gate: place 1 to 10, off-site refused, too few results is stale, not for apps; a plan may hang an event on it (depends on T074)
- [ ] T076 [US7] The journey `packs/sa-commerce/scenarios/search-to-cart.yaml`, proposed like the others and approved in the terminal (depends on T075)
- [ ] T077 [P] [US7] `params.items.each` and `any` in `signals/plan.ts` and `signals/judge.ts` (FR-052); tests in `packages/checks/tests/signals-plan.test.ts` and `signals-judge.test.ts`
- [ ] T078 [US7] Custom product fields in `signals/parsers/ga4.ts`, in the form T072 recorded (depends on T032, T072)
- [ ] T079 [US7] `chains` in `signals/plan.ts`: every rule of contracts/tracking-plan.md, with file and line (depends on T077)
- [ ] T080 [US7] `signals/chain.ts`: the last click before the cart, one result per link, values never in a result; tests in `packages/checks/tests/signals-chain.test.ts` for each row of the results table (depends on T078, T079)
- [ ] T081 [US7] Chains in `run/types.ts`, `report/text.ts`, `report/html.ts`, `report/junit.ts` and `report/prompt.ts`; the order's link is out of reach, and names `meyar watch` only where that command exists (depends on T080)
- [ ] T082 [US7] End to end in `tests/e2e/run-chain.test.ts`: clean ten times, each bug named, no search word in any written file (SC-011) (depends on T076, T081)
- [ ] T093 [P] [US7] `docs/tracking.md`: sending a chain, where to keep the details until the order, contact details removed, what it does not prove (FR-057); its examples load in `packages/checks/tests/docs-examples.test.ts` (depends on T079)

## Phase 8c: US8, a person completes the purchase while Meyar watches (P3)

**Not started before T083.** Independent test: quickstart 27 to 30.

- [ ] T083 [US8] Owner (G4): approve the wording for Principle I in contracts/safety.md, or leave US8 out. With a yes, apply it to `.specify/memory/constitution.md` as 11.0.0; with a no, mark T084 to T092 as left out, and go on
- [ ] T084 [P] [US8] `watch.confirmed_test_orders` in `config/schema.ts`: a date, refused on a live stage, in audit and in research mode, with tests (depends on T083)
- [ ] T085 [P] [US8] Failing tests for W-S1 to W-S10 in `packages/checks/tests/watch-safety.test.ts` and `tests/e2e/watch.test.ts`, with a scripted stand-in for the person, and a trap that redirects the payment to a third site in `fixtures/demo-store/src/traps.ts` (depends on T073, T083)
- [ ] T086 [US8] `watch/session.ts`: a window with no latch at the payment step, tracking held back, the store and the one checkout site only, the time limit, the sign that Meyar is watching; no import of a runner, a gate or an entry step (depends on T084, T085)
- [ ] T087 [US8] `watch/judge.ts`: the plan's events and chains over what was seen, a repeated `purchase` per order number, and the person's word (FR-064) (depends on T080, T086)
- [ ] T088 [US8] `watch/report.ts`: `watched.json` and `watched.html` in both languages, no score, refused as a side of a comparison in `report/diff.ts` (depends on T087)
- [ ] T089 [US8] `meyar watch` in `cli/args.ts`, `cli/main.ts` and a new `cli/watch.ts`: the question each time, the refusals of contracts/cli.md (depends on T088)
- [ ] T090 [US8] The tests of T085 pass, with the payment traps of every other command still green, and SC-012 proved by a search of every written file (depends on T089)
- [ ] T091 [US8] `docs/tracking.md`, the check skill and `agents/*.md`: the agent gives the command and never places the order by another way; a test that no desktop tool reaches `watch/` (depends on T089)

## Phase 9: US5, the agent surfaces and the documents (P3)

- [ ] T057 [US5] Four new tools and two changed in `mcp/tools.ts` and `mcpb/manifest.json`; tests in `packages/checks/tests/mcp.test.ts` that no tool approves a journey and `meyar_run` without a choice runs nothing (depends on T023, T027, T054)
- [ ] T058 [US5] `plugins/meyar/skills/check/SKILL.md` and a new `plugins/meyar/skills/setup/SKILL.md` as in contracts/agent-surfaces.md; the skills build and `packages/checks/tests/skills.test.ts` (depends on T054)
- [ ] T059 [P] [US5] `agents/claude-project.md` and `agents/chatgpt.md`: the questions, the picks file, the commands the developer runs
- [ ] T060 [P] [US6] `plugins/meyar/skills/new-pack/SKILL.md` and `docs/rule-guide.md`: tracking is planned per project, with the link (FR-050); the explore reference names `pages[].address`
- [ ] T061 [US5] `docs/setup.md`, `README.md`, `docs/explore.md`, `docs/tracking.md`: install forms, the interview by name, choosing, entry steps, what a cover in a frame means, the CI line (depends on T058)
- [ ] T062 [US5] Test that the commands on the first page work for the global, project and one-off install of the packed package (SC-007), in `tests/e2e/install-forms.test.ts` (depends on T019, T061)
- [ ] T063 [P] `CHANGELOG.md` for 0.4.0: what a plain `meyar run` now needs, `scope: all` kept, new optional fields that 0.3.2 refuses

## Phase 10: The one gate and the one landing

- [ ] T064 Walk quickstart 1 to 30 (27 to 30 only if G4 passed) on the demo store and record each row in `ledger.md`
- [ ] T065 Walk the setup headless with a real agent on the demo store with `language-sheet` (SC-001), and record the decisions it asked for
- [ ] T066 Compare the shipped behaviour with the constitution then in force, clause by clause, in `ledger.md`
- [ ] T067 Merge `main` into the branch, run `npm run release:check` and the full gate once, then land on `main` and read the gate job by job
- [ ] T068 One follow-up round for what the walks and the gate found

## Phase 11: The owner's list

- [ ] T069 Owner (G2): a native reader reads the Arabic wording of the questions, areas, entry and report lines
- [ ] T070 Owner (G3, SC-008): the first-use walk on a new project
- [ ] T092 [US8] Owner (SC-013): one test order in a watched journey, on a test store of their own
- [ ] T071 Owner: approve the release 0.4.0

## Dependencies

- Phase 2 needs phase 1 only. Phase 3 needs nothing from phase 2 but comes after it, so that phase 2 can ship alone.
- US2 and US3 need phase 3. US6's second part needs phase 1. US1 needs phase 3. US4 needs US1. US5 needs US2, US3 and US4.
- US7 needs phase 3 and T032, and nothing of US1 or US4. US8 needs US7 and the owner's yes (T083). Only US8 waits for that yes.

## In parallel

- Phase 2: T003, T005, T007, T010, T013, T015 and T016 touch different files.
- Phases 4, 5 and 6 can go side by side, except where `cli/args.ts` and `cli/main.ts` meet (T023, T027, T028).
- Phase 7: T037 to T040 together, then T046 and T047 beside T043.
- Phase 8b can go beside phases 7 and 8: T072, T073, T074 and T077 together.

## Smallest useful release

Phase 2. It repairs results and messages and changes nothing a project relies on, except that a command now refuses an option
it used to ignore. The first release with new abilities is phases 3 to 7: the interview, the choice and entry steps.
