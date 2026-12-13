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

## Exceptions to the standing rule (one gate, one landing, at the end)

| What | Reason |
|---|---|
| Phase 2 lands, passes the gate and is tagged `v0.3.3` before the rest is built | The owner said so on 2026-12-13: 0.3.2 is public and gives two false tracking fails |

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
