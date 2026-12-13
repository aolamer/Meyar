# Tasks: Guided setup

**Input**: Design documents from `/specs/010-guided-setup/`: plan.md, spec.md, research.md, data-model.md, contracts/ (`cli.md`,
`safety.md`, `agent-surfaces.md`, `report.md`), quickstart.md.

**Branch**: `010-guided-setup`, from `main` at `46badfb`. Constitution **12.0.0** is applied on this branch (G1, G4 and G5 passed).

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

## Phase 8b: US7, any scenario as a journey, and what must follow it (P2)

**Independent test**: quickstart 24 to 26 and 31 to 34. Tasks keep the numbers in which they were added, so those done stay as they are.

- [x] T072 [P] [US7] Measured on 2026-12-13: how Google's own tag sends a custom field of a product, with every request held back and a made-up property; the form and a recorded sample are in research 19
- [ ] T073 [P] [US7] The demo store for the ten examples of contracts/journeys.md: recommendations, home banners, a filter, sizes, favourites without sign-in, a coupon, quantity, removal, language switch; its events carry their details to the order in `fixtures/demo-store/src/tags.ts`, `cart.ts`, `catalogue.ts` and `pages/`; one broken variant for each example in `switches.ts`, with `chain-drops-list`, `chain-changes-term`, `chain-wrong-product` and `purchase-twice`
- [ ] T074 [P] [US7] Elements in `packs/sa-commerce/elements.yaml` and `explore.yaml` for the named steps (lists of results and of a category, cart link, quantity, removal, coupon field and button, language control), in the demo store's map, with the pack's tests
- [ ] T075 [US7] Failing tests, then the steps `open_item` and `choose` in `run/scenario.ts` and `run/runner.ts`, for any list or control, through the gate; `open_result` leaves `ALL_VERBS`; approvals of 0.3.3 keep their fingerprints; refused for apps (depends on T074, T096)
- [ ] T076 [US7] The ten examples as journey files in `examples/journeys/` with their chains, events and rules; the general ones also as templates in `packs/sa-commerce/scenarios/` (depends on T075, T097, T098)
- [ ] T077 [P] [US7] `params.items.each` and `any` in `signals/plan.ts` and `signals/judge.ts` (FR-052); tests in `packages/checks/tests/signals-plan.test.ts` and `signals-judge.test.ts`
- [ ] T078 [US7] Custom product fields in `signals/parsers/ga4.ts` in the form of research 19: `k0` to `kQ` with `v0` to `vQ`, a doubled `~` inside a value, and the promotion codes; tests on the recorded sample, a product name with a `~` among them (depends on T032, T072)
- [ ] T079 [US7] `chains` in `signals/plan.ts`: every rule of contracts/tracking-plan.md, the three kinds of `follows`, `{ from, to }`, every platform, with file and line; `on` takes the new steps and a page (depends on T075, T077)
- [ ] T080 [US7] `signals/chain.ts`: which first event counts, one result per link, values never in a result; tests in `packages/checks/tests/signals-chain.test.ts` for each row of the results table and each kind of `follows`, on GA4, Meta, TikTok and an app's log (depends on T078, T079)
- [ ] T081 [US7] Chains in `run/types.ts`, `report/text.ts`, `report/html.ts`, `report/junit.ts` and `report/prompt.ts`; the order's link is out of reach, and names `meyar watch` only where that command exists (depends on T080)
- [ ] T082 [US7] End to end in `tests/e2e/scenarios-any.test.ts`: the ten examples clean, each broken variant named, the search chain clean ten times, no search word or coupon code in any written file (SC-011, SC-014) (depends on T076, T081, T099)
- [ ] T093 [P] [US7] `docs/journeys.md` (new: any scenario, the steps, own elements, the ten examples, what no journey can do) and `docs/tracking.md` (details that follow a product, where to keep them until the order, contact details removed, what it does not prove); examples load in `packages/checks/tests/docs-examples.test.ts` (depends on T079, T098)
- [ ] T094 [P] [US7] The traps of J-S1 to J-S9 in `fixtures/demo-store/src/traps.ts`, each counting its presses
- [ ] T095 [P] [US7] Failing tests in `packages/checks/tests/journey-safety.test.ts` for J-S3 to J-S8, in Arabic and English wording
- [ ] T096 [US7] The intents of the new steps in `safety/intent.ts`, `safety/gate.ts` and `safety/wordlists.ts`: words that must be there for the named steps, words that must not for `press`, `choose` and `open_item`, the coupon field, and closed near the checkout (depends on T094, T095)
- [ ] T097 [US7] The named steps `open_cart`, `set_quantity`, `remove_from_cart`, `apply_coupon`, `switch_language`, `back`, and `press`, in `run/scenario.ts` and `run/runner.ts`, with tests (depends on T075, T096)
- [ ] T098 [US7] `pack/own-elements.ts`: `meyar-rules/elements.yaml`, read by the map, the run, `map check`, `inspect`, the rules and the plan; tests that it narrows and never widens (FR-068, J-S8)
- [ ] T099 [US7] A journey with nothing to judge, the list and place of an item, and a hidden coupon code in `run/types.ts`, `report/text.ts`, `report/html.ts` and `report.json`; in `run/evaluate.ts`, a rule on several pages is decided from one journey's own values (research 26, FR-073), with a test of two journeys that would mix, and `search.spelling` unchanged (depends on T097)
- [ ] T100 [US7] `scenarios/draft.ts` and `scenarios propose --from` in `cli/args.ts` and `cli/main.ts`: checks, missing elements, what no journey can do; the words of each control in `scenarios approve` (FR-069, FR-070) (depends on T097, T098)
- [ ] T101 [US7] The agent's part: `plugins/meyar/skills/check/SKILL.md`, `agents/*.md` and the tool `meyar_draft_journey` in `mcp/tools.ts` and `mcpb/manifest.json`; a test that none approves (depends on T054, T100)

## Phase 8c: US8, Meyar walks to the payment step, a person places the order (P3)

**Independent test**: quickstart 27 to 30.

- [x] T083 [US8] Owner (G4): the wording for Principle I in contracts/safety.md approved on 2026-12-13, and applied to `.specify/memory/constitution.md` as 11.0.0
- [x] T103 [US8] Owner (G5): the wording on order tests in contracts/safety.md approved on 2026-12-13 for US8, US9 and US10, and applied to `.specify/memory/constitution.md` as 12.0.0
- [ ] T123 [US8] Owner (G6): approve the wording on the gateway's and the bank's pages after a handover in contracts/safety.md; with a yes, apply it as 13.0.0; with a no, a card by handover ends as "could not test"
- [ ] T084 [P] [US8] `watch.confirmed_test_orders` in `config/schema.ts`: a date, refused on a live stage, in audit and in research mode, with tests (depends on T083)
- [ ] T085 [P] [US8] Failing tests for W-S1 to W-S10 in `packages/checks/tests/watch-safety.test.ts` and `tests/e2e/watch.test.ts`, with a scripted stand-in who acts only after the handover, and a trap that redirects the payment to a third site in `fixtures/demo-store/src/traps.ts` (depends on T073, T103)
- [ ] T086 [US8] What happens at the payment step (`close` or `keep`) as an option of `browser/session.ts` and `safety/request-filter.ts` (research 24), and `watch/session.ts`: the handover, a window type with no action in it, tracking held back, the sites of W-S7, the time limit, whose turn it is; `run/run.ts` walks an approved journey to the payment step and gives the window up (depends on T084, T085)
- [ ] T087 [US8] `watch/judge.ts`: the plan's events and chains over what was seen, a repeated `purchase` per order number, and the person's word (FR-064) (depends on T080, T086)
- [ ] T088 [US8] `watch/report.ts`: `watched.json` and `watched.html` in both languages, no score, refused as a side of a comparison in `report/diff.ts` (depends on T087)
- [ ] T089 [US8] `meyar watch` in `cli/args.ts`, `cli/main.ts` and a new `cli/watch.ts`: the question each time, the refusals of contracts/cli.md (depends on T088)
- [ ] T090 [US8] The tests of T085 pass, with the payment traps of every other command still green, and SC-012 proved by a search of every written file (depends on T089)
- [ ] T091 [US8] `docs/tracking.md`, the check skill and `agents/*.md`: the agent gives the command and never places the order by another way; a test that no desktop tool reaches `watch/` (depends on T089)

## Phase 8d: US9, Meyar places the order itself in a sandbox (P3)

**Independent test**: quickstart 36 to 38.

- [ ] T104 [P] [US9] Measure in test mode, on the owner's UAT store with their yes or on a local page with a gateway's public test key: whether the card fields of Moyasar and Tap are in a frame and can be filled, and how HyperPay shows test mode; write it in research 23 with dates. One without evidence stays for handover
- [ ] T105 [P] [US9] `packs/sa-commerce/gateways.yaml` and its schema in `pack/schema.ts`: evidence, published test cards and codes, each with source and date; tests that a number not marked as published is refused (depends on T104)
- [ ] T106 [P] [US9] The demo store as a sandbox in `fixtures/demo-store/src/`: the mark, a fake gateway with a test and a live key in its own frame, a test account, a declined payment, and the traps of O-S2 to O-S6 and O-S8
- [ ] T107 [P] [US9] `orders` in `config/schema.ts`: names of environment variables only, no shared host, with tests
- [ ] T108 [US9] Failing tests for O-S1 to O-S6, O-S8 and O-S10 in `packages/checks/tests/orders-safety.test.ts` (depends on T105, T106, T107)
- [ ] T109 [US9] `orders/proof.ts`: the mark, the live address looked at first, the gateway's evidence (depends on T108)
- [ ] T110 [US9] `orders/sign-in.ts` and the step `sign_in`: the store's own page only, stopped at a code or a CAPTCHA, nothing kept (depends on T108)
- [ ] T111 [US9] `orders/place.ts` and the step `place_order`: choose the method, fill a published test card, read everything again, write down, press once (depends on T109, T110)
- [ ] T112 [US9] `meyar orders mark`, `check` and `run --on sandbox` in a new `cli/orders.ts`; every other command refuses the two steps; a test on imports (FR-084) (depends on T111)
- [ ] T113 [US9] `order` in `report.json`, `report/html.ts`, `report/text.ts`; the order's event and links judged in an order test (depends on T080, T111)
- [ ] T114 [US9] End to end in `tests/e2e/orders-sandbox.test.ts`: ten unattended orders, each method once, the declined payment, every trap with no order (SC-017, SC-018) (depends on T112, T113)

## Phase 8e: US10, orders on the live store, within limits (P4)

**Not started before T114 is green.** Independent test: quickstart 39 to 42.

- [ ] T115 [P] [US10] Failing tests for O-S5 to O-S9 in `packages/checks/tests/orders-limits.test.ts`: each limit broken by one unit, a crash after writing down, two runs at once
- [ ] T116 [US10] `orders/list.ts`: the list on this machine, written before the press, the day's limits under a lock, open orders, `list` and `settle` (depends on T115)
- [ ] T117 [US10] `approval/signed-state.ts` from `research/confirmation.ts` with its tests unchanged, then `orders/permission.ts` and `meyar orders allow`: host typed, 30 days, hash of the limits, this machine (depends on T115)
- [ ] T118 [US10] `run --on live`: automatic methods in code (store credit, gift card), the question of each run with the most it can cost, what cannot be held back, and the handover for the other methods (depends on T086, T116, T117)
- [ ] T119 [US10] End to end in `tests/e2e/orders-live.test.ts`, the demo store playing a live one: within the limits, every refusal, the handover (SC-018) (depends on T118)
- [ ] T120 [P] [US9] `docs/orders.md` (new), in plain steps: the mark, the sandbox, what to set in the store before a live order, what cannot be held back; the skills, `agents/*.md` and `mcp/tools.ts` as in contracts/agent-surfaces.md, with a test that no tool reaches a live order (depends on T112, T118)
- [ ] T121 Review `orders/`, `watch/` and their traps by a reader who did not write them, before the landing (depends on T119)

## Phase 9: US5, the agent surfaces and the documents (P3)

- [ ] T057 [US5] Four new tools and two changed in `mcp/tools.ts` and `mcpb/manifest.json`; tests in `packages/checks/tests/mcp.test.ts` that no tool approves a journey and `meyar_run` without a choice runs nothing (depends on T023, T027, T054)
- [ ] T058 [US5] `plugins/meyar/skills/check/SKILL.md` and a new `plugins/meyar/skills/setup/SKILL.md` as in contracts/agent-surfaces.md; the skills build and `packages/checks/tests/skills.test.ts` (depends on T054)
- [ ] T059 [P] [US5] `agents/claude-project.md` and `agents/chatgpt.md`: the questions, the picks file, the commands the developer runs
- [ ] T060 [P] [US6] `plugins/meyar/skills/new-pack/SKILL.md` and `docs/rule-guide.md`: tracking is planned per project, with the link (FR-050); the explore reference names `pages[].address`
- [ ] T061 [US5] `docs/setup.md`, `README.md`, `docs/explore.md`, `docs/tracking.md`: install forms, the interview by name, choosing, entry steps, what a cover in a frame means, the CI line (depends on T058)
- [ ] T062 [US5] Test that the commands on the first page work for the global, project and one-off install of the packed package (SC-007), in `tests/e2e/install-forms.test.ts` (depends on T019, T061)
- [ ] T063 [P] `CHANGELOG.md` for 0.4.0: what a plain `meyar run` now needs, `scope: all` kept, new optional fields that 0.3.2 refuses

## Phase 10: The one gate and the one landing

- [ ] T064 Walk quickstart 1 to 34 and 36 to 42 on the demo store and record each row in `ledger.md`
- [ ] T065 Walk the setup headless with a real agent on the demo store with `language-sheet` (SC-001), and record the decisions it asked for
- [ ] T102 [US7] Walk quickstart 35 headless with a real agent on the demo store: five scenarios in plain words that are not among the examples (SC-015), recorded in `ledger.md`
- [ ] T066 Compare the shipped behaviour with the constitution then in force, clause by clause, in `ledger.md`
- [ ] T067 Merge `main` into the branch, run `npm run release:check` and the full gate once, then land on `main` and read the gate job by job
- [ ] T068 One follow-up round for what the walks and the gate found

## Phase 11: The owner's list

- [ ] T069 Owner (G2): a native reader reads the Arabic wording of the questions, areas, entry and report lines
- [ ] T070 Owner (G3, SC-008): the first-use walk on a new project
- [ ] T092 [US8] Owner (SC-013): one test order in a watched journey, on a test store of their own
- [ ] T122 [US9] Owner (SC-019): the mark on your UAT store, and one unattended order there
- [ ] T071 Owner: approve the release 0.4.0

## Dependencies

- Phase 2 needs phase 1 only. Phase 3 needs nothing from phase 2 but comes after it, so that phase 2 can ship alone.
- US2 and US3 need phase 3. US6's second part needs phase 1. US1 needs phase 3. US4 needs US1. US5 needs US2, US3 and US4.
- US7 needs phase 3 and T032; only its agent part (T101) needs US4. US8, US9 and US10 need US7. US10 needs US8 and US9.

## In parallel

- Phase 2: T003, T005, T007, T010, T013, T015 and T016 touch different files.
- Phases 4, 5 and 6 can go side by side, except where `cli/args.ts` and `cli/main.ts` meet (T023, T027, T028).
- Phase 7: T037 to T040 together, then T046 and T047 beside T043.
- Phase 8b can go beside phases 7 and 8: T072, T073, T074, T077, T094 and T095 together.

## Smallest useful release

Phase 2. It repairs results and messages and changes nothing a project relies on, except that a command now refuses an option
it used to ignore. The first release with new abilities is phases 3 to 7: the interview, the choice and entry steps.
