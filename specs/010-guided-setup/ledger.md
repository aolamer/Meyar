# Ledger: Guided setup

## Decisions

| Date | Decision | By |
|---|---|---|
| 2026-12-13 | Option C: elements, pages and entry steps may be approved in the chat, journeys in the developer's terminal | Owner |
| 2026-12-13 | G1: constitution 10.1.0 | Owner |
| 2026-12-13 | Every journey stays terminal-approved, search and sort ones too. The owner may relax it | Agent |
| 2026-12-13 | Phase 2 ships first, as 0.3.3 (T018) | Owner: "ship the corrections first" |
| 2026-12-13 | FR-014 leaves out the four options that say where the project's files are: scripts and Meyar's own desktop tools give them to every command as one set, and ignoring one misleads nobody | Agent |
| 2026-12-13 | Following a sale from the search to the order joins this specification, as US7 and US8 | Owner: "add this to spec 010" |
| 2026-12-13 | G4: a person may complete a purchase on a test store while Meyar watches. Constitution 11.0.0, the wording of contracts/safety.md unchanged | Owner: "approved, yes" |
| 2026-12-13 | US7 is about any scenario, not the search: general steps, elements the project names, drafts from the developer's words, chains with nothing built in | Owner: "search to cart is an example" |
| 2026-12-13 | The general press is closed on a page that leads to the checkout, and from there on; named steps do what is needed there | Agent |
| 2026-12-13 | US8 becomes a handover: Meyar walks to the payment step, the person only places the order | Owner, after asking what Meyar adds when the person does the steps |
| 2026-12-13 | Meyar places orders itself with sandbox methods on a UAT or development store, and on a live store by handover or within limits for named methods. All in this specification, as US9 and US10 | Owner: "make everything in spec 10" |
| 2026-12-13 | Automatic on a live store: store credit and gift card only, since the store limits them | Agent; approved with G5 |
| 2026-12-13 | G5: handover, sandbox orders, and orders on the live store within limits. Constitution 12.0.0, the wording of contracts/safety.md unchanged | Owner: "yes to all 3" |
| 2026-12-13 | The plan was made again as a whole, after four stories had joined. Found: the network cannot be opened again after the latch, so it is kept (research 24, tried on the demo store); rules mix journeys when they compare pages (26); card payments leave the store (25); GA4's custom product fields measured (19) | Agent |
| 2026-12-13 | **Open, G6**: after a handover, may the person's payment go on to the gateway's and the bank's pages? | Waits for the owner |
| 2026-12-13 | The task list was made again from the whole plan. Found: the dashboard shows scores too, so it needs "partial" (T031); the CI examples and documents call `meyar run` with no choice, which will check nothing (T032); an order in a sandbox needs the handover's network change (T094). US5 moved before the orders, so that everything that never orders can be released alone | Agent |
| 2026-12-13 | **Open**: one release, or two (0.4.0 after phase 10, 0.5.0 with the orders)? One, unless the owner says two | Waits for the owner |
| 2026-12-13 | `/speckit-analyze`: 19 findings, written by the author of the specification (the outside reader had no quota). I3, I5 and I6 are put right, since phases 3 to 10 need them | Agent |
| 2026-12-13 | **Open**: the other 16. Three touch the constitution (who may start a handover in a sandbox; what the report of a handover must say; a look at the live address before a sandbox order). Phases 11 to 13 do not start before they are answered | Waits for the owner |
| 2026-12-13 | "/speckit-implement using /claude-delegate haiku": the relay cannot start here (`bwrap` and `socat` are missing), so Haiku works as subagents of the session. The agent reviews, runs the tests and commits | Owner, agent |

## Exceptions to the standing rule (one gate, one landing, at the end)

| What | Reason |
|---|---|
| Phase 2 lands, passes the gate and is tagged `v0.3.3` before the rest is built | The owner said so on 2026-12-13: 0.3.2 is public and gives two false tracking fails |

## The old task numbers

`tasks.md` was made again in the order of work, from the whole plan. T001 to T018 kept their numbers. Commits up to `335cdb6` and the
records below use the old ones. New, with no old number: T031, T095.

| Old → new | | | | |
|---|---|---|---|---|
| T019 → T019 | T020 → T020 | T021 → T021 | T022 → T022 | T023 → T023, T024 |
| T024 → T025 | T025 → T026 | T026 → T027 | T027 → T028 | T028 → T034 |
| T029 → T030 | T030 → T032, T033 | T031 → T035 | T032 → T036 | T033 → T037 |
| T034 → T038 | T035 → T039 | T036 → T040 | T037 → T042 | T038 → T043 |
| T039 → T044 | T040 → T045 | T041 → T046 | T042 → T047 | T043 → T048 |
| T044 → T049 | T045 → T050 | T046 → T051 | T047 → T052 | T048 → T053 |
| T049 → T054 | T050 → T055 | T051 → T056 | T052 → T057 | T053 → T058 |
| T054 → T059 | T055 → T060 | T056 → T061 | T057 → T029, T086 | T058 → T087 |
| T059 → T088 | T060 → T041 | T061 → T089 | T062 → T090 | T063 → T129 |
| T064 → T131 | T065 → T132 | T066 → T134 | T067 → T130 | T068 → T135 |
| T069 → T136 | T070 → T137 | T071 → T140 | T072 → T062 | T073 → T064, T065, T066 |
| T074 → T067 | T075 → T072 | T076 → T081 | T077 → T076 | T078 → T077 |
| T079 → T078 | T080 → T079 | T081 → T080 | T082 → T085 | T083 → T091 |
| T084 → T093 | T085 → T096 | T086 → T094, T097, T098 | T087 → T099 | T088 → T100 |
| T089 → T101 | T090 → T102 | T091 → T103 | T092 → T138 | T093 → T084 |
| T094 → T068 | T095 → T069 | T096 → T070 | T097 → T073, T074 | T098 → T071 |
| T099 → T063, T075 | T100 → T082 | T101 → T083 | T102 → T133 | T103 → T092 |
| T104 → T106 | T105 → T107 | T106 → T108, T109 | T107 → T110 | T108 → T111 |
| T109 → T112 | T110 → T113 | T111 → T114, T115 | T112 → T116 | T113 → T117 |
| T114 → T118 | T115 → T120 | T116 → T123 | T117 → T121, T122 | T118 → T124, T125 |
| T119 → T126 | T120 → T119, T127 | T121 → T128 | T122 → T139 | T123 → T104, T105 |

## Record

- **T003, T004**: an interview whose input ends writes nothing and exits 2. Found on the way: lines piped in together were lost,
  since the old reader kept only the line that came while a question waited. They are kept now, and dropped for a person at a
  terminal, so that a line typed early never approves anything.
- **T005, T006**: the option table. `meyar run --scenario` is refused until T027 gives it a meaning. The desktop tool
  `meyar_inspect` passed `maxMinutes` to an app's inspect, which never read it: it is refused there now.
- **T015**: checked by the command's first import. Tried on real Node 20.20.2 and 18.20.8: the message, exit 2.
- **T007 to T009**: an event is judged only on a step that was done. Otherwise it is `step_not_reached`, with the step, its
  element and its reason in the terminal, both reports and the fix prompt. The words for `no_occurrence` said that the store
  had sent no event, which was not what it means: they say now that no approved journey reached the step or page.
- **T010 to T012**: reproduced first in a browser: with `tag-retries`, 0.3.2 gives `fail_times`. Answered locally, it passes,
  `track-twice` still fails, and the sink receives nothing. A script element takes a 204 as a failure, so it gets an empty script.
- The golden reports of the demo store changed by this alone: 84 recorded events became 76. The eight were the demo store's own
  first-party tag, which sends again on a failure. No result of a rule changed.
- **T013, T014**: the causes are read from texts that Playwright 1.65.2 gave on 2026-12-13. The command names that version, since
  a plain `npx playwright install` outside a project takes the newest one, whose browser this copy does not find.
- **T016**: more was wrong than the missing element. An element that only the plan names was never read in a run, so the
  documented example ended as `page_not_reached`. It is read now, and an element with no place in the map is `not_mapped` (or
  `confirmed_absent`) and named. The explorer proposes an amount that the pack has no words for.
- **T017**: every YAML and JSON example of the documents loads. The tracking example was the only wrong one.
- **The landing of phase 2 (0.3.3)**: the first full gate, on `cd06944`, failed 9 of 6,183 tests, all of them tests that were out
  of date: two helpers gave `--no-sandbox` to commands that open no browser, and one list lacked `product.price`. On `ead3a20`
  `npm run release:check` passed (6,164 passed, 19 skipped) and `ci` was green on Linux and Windows (run 49077955708, and
  49079169552 on `main`). `main` went from `46badfb` to `ead3a20`, fast-forward. The tag `v0.3.3` is on that commit, and
  release run 49080157496 published it on 2026-12-13 after the owner approved it in GitHub; npm listed it at 09:17 UTC, with
  provenance, and the published package was installed and tried. T002 is done only as far as phase 2 needed it.
- **T054**: the end to end proofs found two faults in the code, both fixed. A store picker that answers with the home page made
  the rules read the home page under the product's name, and the report called the map stale: Meyar now opens the page again
  (research 5). A control outside the cover, and a step that fits a cover at the checkout, were `stale` or silent: they are
  refused as `outside_cover` and `phase` now. The newsletter trap brought a second sheet that hid it, and does not any more.
  A late popup with no approved step hides a page in one run and not in the next. Its results are then `covered`, never failed.
- **T061**: SC-005 is 9 of 9 on the plain and the redesigned store, and no wrong line is certain. Measured against the demo
  store's own map, over its elements whose page has an address. The 15 others are on pages that only a journey reaches, so
  nothing can propose them before one is approved. For the two search results, which a rule only counts, the same number is
  right. Found on the way: `inspect` never listed a price in plain text, so no agent could have picked one. It lists up to 40
  amounts now, after the controls, and marks one that is struck through. The first picks file held two wrong picks on purpose,
  which made 90% impossible; they have their own file and test.
- **T061, a regression found and fixed**: the amounts `inspect` lists were read for the explorer too, which then saw each
  price twice and tied. Eleven tests of `tests/e2e/explore-walk.test.ts` failed at `2114e38`; the checks run for that commit
  did not include them. Only `inspect` asks for the amounts now. From here a change under `browser/` or `map/` is closed on
  `tests/e2e/explore*` as well.
- **T066**: the events of the ten journeys are sent by a second script, under `lists` only, so every older page keeps its
  bytes. Tests are in `fixtures/demo-store/tests/journeys-tags.test.ts`. The demo store has no TikTok tag, so Meta alone
  carries `contents`.
- **T067**: the new elements' finds are in `fixtures/demo-store/meyar.map.lists.json`, not in `meyar.map.json`: they exist
  under `lists` only. The explorer named the cart link "السلة (0)", which stops matching at the first product. A control with
  a count in its name is found by its selector now, or by its place in the header or the footer.
- **T068**: the traps are in `fixtures/demo-store/src/own-trap.ts`. Two things came out of them. (1) J-S4 refuses `press` on a
  page whose footer links to the checkout, which many stores do on every page. The rule stays: the documents must say it. The
  demo store's footer has no such link under `lists`. (2) A size or a colour drawn as radio buttons or buttons could not be
  chosen at all. `choose` takes them now, and a choice or an item that is a button has the rule of `press` (J-S4).
  `own-offsite-redirect` is stopped after the press, by the redirect guard.
