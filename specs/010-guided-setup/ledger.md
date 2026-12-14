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
| 2026-12-13 | The task list was made again from the whole plan. Found: the dashboard shows scores too, so it needs "partial" (T031); the CI examples and documents call `meyar run` with no choice, which will check nothing (T032); an order in a sandbox needs the handover's network change (T094). US5 moved before the orders, so that everything that never orders can be released alone | Agent |
| 2026-12-13 | `/speckit-analyze`: 19 findings, written by the author of the specification (the outside reader had no quota). I3, I5 and I6 are put right, since phases 3 to 10 need them | Agent |
| 2026-12-13 | "/speckit-implement using /claude-delegate haiku": the relay cannot start here (`bwrap` and `socat` are missing), so Haiku works as subagents of the session. The agent reviews, runs the tests and commits | Owner, agent |
| 2026-12-13 | The order code gets no independent review (T128 dropped). The traps of W-S and O-S are the proof | Owner: "not needed" |
| 2026-12-13 | G6: after a handover the person's payment may go on to the gateway's and the bank's pages. Constitution 13.0.0, the wording of contracts/safety.md unchanged | Owner |
| 2026-12-13 | A sandbox test never opens the live store (C3, against the agent's advice of one read). U2 falls away with it | Owner |
| 2026-12-13 | Because of that, the mark is made for one host, so a copy on the live address proves nothing there, and a run on the live store stops when it finds a mark. Not covered: a developer who calls their live address a sandbox themselves | Agent |
| 2026-12-13 | The other findings of the analysis are applied: C1, C2, U1, I1, I2, G1, I4, G2, U3, I7, A1 (90 days), I8 (pictures go to the agent and the tools say so), T1, D1 | Owner: "fix all of them" |
| 2026-12-13 | One release: no 0.4.0 before the order tests | Owner |
| 2026-12-13 | Gateways: Moyasar, Tap, HyperPay and Paymob. No UAT store, test account or live account to offer yet, so T138 and T139 wait | Owner |
| 2026-12-13 | After this specification, a small one of its own: a narrow read-only POST in research mode, and the egress proxy with it (spec 009, T058) | Owner |
| 2026-12-14 | T140: release 0.4.0 approved. It goes out before the owner's walks (T136 to T139), so the changelog and `docs/orders.md` say that order tests are proven on the demo store only | Owner: "0.4.0 release approved"; the wording is the agent's |

## Exceptions to the standing rule (one gate, one landing, at the end)

| What | Reason |
|---|---|
| Phase 2 lands, passes the gate and is tagged `v0.3.3` before the rest is built | The owner said so on 2026-12-13: 0.3.2 is public and gives two false tracking fails |
| The walks (T131 to T134) come before the landing, not after it, and T130's landing and T135's are one | The gate of `3d8b693` was green, but the walks on that same tree found false results (a first visit that missed a late sheet, a saved area that skipped a check). Landing it first would have put known defects on `main` for a day, and cost a second landing. So: the walks, one round of fixes, one gate on the fixed tree, one landing |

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
- **T072 to T074**: built by Haiku in three rounds, reviewed by the lead. The page reader first called helpers that do not exist
  in the page, so every question "is a checkout control visible?" was answered yes and every press refused; it is
  self-contained now. A refused step says why in fixed words. Two things are by design: a link is not asked about the page's
  checkout control, only a button is; and `set_quantity` goes on when a cart drawer with a checkout link opens between two
  presses, because it presses only the cart's own plus and minus. Not covered by a test: `back` once the payment page was
  reached, and `back` from the checkout on.
- **T078, T079**: built by Haiku, with five faults found in the review, each with a test that failed first. (1) When one of
  several followed products had no such detail in the first event, the later event was blamed. (2) A detail of the event itself
  was asked of one product, not of each. (3) With the same product on two lines of the cart only the first line was read. (4)
  An event that was not sent was hidden as `step_not_reached` when the journey stopped at a later step. (5) A page that could
  not be read before the first event hid a later one that was not sent. The wait for events also ignored the `step` of
  `on: { page, step }`. Left for T080: a run of a chosen part judges no chain.
- **T082**: built by Haiku. Fixed in the review: `--out` could name the approved scenarios file or the draft itself; `approve`
  called every page new; a control mapped by its role alone was "not in the map yet"; an app's hint named the web command.
- **Robots text (spec 009)**: the sentence now says what was seen: no robots file that can be read. The Arabic is new, so row
  408 of the Arabic sheet waits for a native reader again.
- **T075**: built by Haiku. `nothingChecked` names the journeys that no chosen rule, event or chain judges; a run of a chosen part
  judges no chain yet (T080). The choice reads `on: { page, step }` as one step now. Arabic rows 511 to 513 wait for a reader.
- **T083**: built by Haiku. The command and the tool `meyar_draft_journey` share one check (`scenarios/propose-draft.ts`). A coupon
  code is `(code)` in every answer for a machine. The ChatGPT text has 100 characters left of its 8000: T087 must make room
  before it adds to it.
- **T081**: built by Haiku. The examples found two faults of the engine, both fixed with a test that failed first. (1) The HTML
  report and `signals.json` held the value of a coupon or a search word when the plan named it: both say `(not kept)` now, in an
  event and in a failed value. (2) `on: { page, step }` did not count what the step's press sent, only what the landing page sent.
  Two examples were made stricter: the size and the campaign are events with a value now, so a store that sends another one
  fails instead of "could not test". The demo store's checkout event has no campaign, so no chain carries it.
- **T081, templates**: two of the general examples are templates, not three. A proposal holds eight journeys, and a ninth template
  pushed `two-products-to-checkout` out of it. Taking a product out of the cart stays an example.
- **T075, goldens**: the four golden reports were written again. The only change in them is `page` on a done step (46 lines).
- **T093**: built by Haiku, accepted as written. An expired date still loads, so no other command stops for it; only the order commands will read its age.
- **T084**: built by Haiku. The README wrote `open_cart`, `remove_from_cart` and `back` as bare words, which the schema refuses; they say `: true` now. The documents
  say which click counts in a chain in plain words, and do not name `meyar watch` yet (T103).
- **T121**: built by Haiku, with `research-confirmation.test.ts` unchanged. Two faults found in the review, fixed test first: the same order number on two stores was refused as
  taken (and settling by number now asks for the store then), and a list that was removed beside its key read as "no orders", which would have started the day's limits again.
  What cannot be seen: the list and its key removed together, or an older copy of both put back.
- **T094**: built by Haiku, read line by line. Added in the review: under `keep` Meyar opens no page itself after the payment step (with `close` the shut network refuses it), and the gate test
  first shows each action allowed before the step; its typing action had been refused before it as well, so it proved nothing. Broken on purpose both ways: with `keep` switched off 2 tests
  fail, with every session kept 7 fail.
- **T110**: built by Haiku. Two rules were too strict and are put right: a live block for handover alone needs no account, product or limit (the contract asks for them with `automatic`), and a
  product path may hold a 13-digit barcode. In such a path only a number with a card's check digit is refused; everywhere else any 12 to 19 digits are.
- **T080**: built by Haiku. A link chosen alone (`--rule tracking.<chain>.<event>`) could not be tested: the store was opened only when a pack rule was chosen, so nothing was walked. The same
  held for one tracking event alone, and for a named journey that no rule reads. All three open the store now. The run also waits for every event of a chosen chain; before, a link was read
  as soon as the step ended, and a store that sends a moment later would have failed. Test first, with both choices run end to end on the examples.
- **T086**: built by Haiku; two older boundary tests failed on it and its report did not say so. One was real: the save tool took an app's production backend (`read_only`, `full`) from the
  chat. It takes `test` only now; a production backend is the developer's answer, with `meyar init` in their terminal. A public store's address is refused by the save tool for the same
  reason as by every other tool, and the refusal names what the developer does.
- **T108, T109**: built by Haiku, with 35 tests that read the pages as text. In a browser the card path did nothing: the store's own security policy blocked the gateway's frame and the payment
  page's script. The policy opens for a sandbox store only, and `sandbox-browser.test.ts` pays by card, passes the code page, is declined, and springs the traps in a real browser. The
  `another-product` trap added the product every test buys, so it could not be noticed; it adds another one now. The names are those registered in `switches.ts`.
- **T106**: Haiku measured Moyasar and found nothing for the other three; its card list was then checked against the raw document. Tap was measured and Paymob's documents were read by the
  orchestrator. Moyasar and Tap have what an order by Meyar needs. Paymob (form of its key not documented, fields not measured) and HyperPay (documents answer 503) stay for handover, as
  the task says for a gateway without evidence. What would change it: a page in test mode of each, from the owner's UAT store.
- **T087, T088**: built by Haiku. Its report said every safety sentence was kept; the ChatGPT text had lost the one on a visited site's terms, and the Claude text pointed at the wrong step for
  the chosen area. Both are put right, with a test for the first. Two older tests failed on the new skill and the report said so: the test that loads every example knows the picks now, and
  the list of shipped skills has `setup`.
- **T113**: built by Haiku, then changed in the review, each change with a test that failed first. A page with a search or a newsletter form was refused, so only a form that holds a password field
  counts now. A form with no method, as a script-built store has it, is taken. From before the typing until the answer, a request that carries the password may go to the store's own site only, and
  never in an address: the form's action was checked, what the page's scripts send was not. Signed in means that the field has been gone for a second and the store has answered. Not covered: a
  beacon sent while the page is being left, and a password that a script encodes before it sends it.
- **T107**: built by Haiku. All 55 cards (33 of Moyasar, 22 of Tap) were compared with the saved documents again. Two values were guesses: a live key shorter than 32 characters would not have been
  seen as one (9 now, one more than the prefix), and the card published as "Frictionless Authentication" was marked as one that needs a page. Open: whether Tap's form takes the past date
  its document gives for a declined card, and Tap's code for a mada card, which its table does not give.
- **T085**: built by Haiku, which left three tests red and named a fourth gap, as it should. Every trap was refused and the store counted nothing. Four planted store faults were not caught, and the
  fault was in the example plan, not in the engine: a chain whose first event names another list never starts ("could not test"), a link is met by the cart shown before the language changed,
  and nothing judged the value of a changed quantity. Three events were added and one made stricter, the two presses land on page names of their own, and `docs/tracking.md` says when an event is
  needed beside a chain. All twelve journey faults are caught now. A run with a plan also said "is not an approved journey" of one that was edited after its approval; it says so now, with the
  command.
- **T089, T090**: built by Haiku. The first page showed `init` with ten options; it shows `meyar init` now, and the test proves both that it stops with the open questions where nobody can answer
  and that the answers as options write the profile, for all three installs from the packed file. Found by that test: `init` said `Next: meyar run`, which cannot start in a project with no
  map. It says `meyar explore <address>` then.
- **T100**: built by Haiku. Fixed in review: a failed or untested result showed only its status, so the page now says why and which detail failed, in the words of a run's report; the strict schema
  refused a stopped step that names its element, so such a report could not have been written; the step of the handover was nowhere. The sentence "A person placed the order" is written only when
  the person said yes, and `contracts/report.md` says so now. The report also holds the pack's currency and the list of chains, which the contract did not name.

- **T099**: built by Haiku, nothing changed in review. `place_order` is now a step kind of the tracking plan: an event may say `on: { step: place_order }`, with the same result as `on: { page: order_confirmation }`, and a plain run
  keeps it out of reach.
- **T112**: built by Haiku, nothing changed in review. The proof of a sandbox (`orders/proof.ts`) says no to everything it cannot read. Limits, for T115: a closed shadow root is not looked into, and a frame that never answers has no
  time limit here, so the caller must set one. The demo store's pages send nothing to the gateway themselves (their content policy), so the tests send the keyed requests from the gateway's frame.
- **T114**: built by Haiku, largely reworked in review. Its refusals stood in some callers only, and the runner's type did not compile. Now `runScenario` takes a `RunnableScenario` and refuses an order step before it opens anything, as do
  `run`, `inspect`, the three map checks and the explorer; a map check and `--all` leave the journey out with a line, and an exploration records it as `places_order`. The rules of the steps are one function for the journey file and the
  draft. A draft from the desktop tools needs the `orders` block too. A template or a model's proposal with an order step is refused. Research mode walks no journey. The tests count the requests that reach a local store: none.
- **T095, T097, and the window's part of T096 and T105**: built by Haiku, nothing changed in review. `openWatchSession` opens the window, `handOver` gives it to the person once and for good: every acting verb is refused after it, the
  object that is returned can only be closed, and the window ends when it is closed, on an abort and after the time limit (15 minutes, at most 30). Until the handover a redirect to a third site is refused; after it the payment may go to
  the bank, whose page, events and console are not kept, and pop-ups stay refused. A stand-in on the browser's debugging port plays the person. `orders-boundary.test.ts` holds the import table of plan.md, with planted files that break
  it. Left for T102: the same through the command, and the search of every written file, so T096 and T105 stay open.
- **Decided by the agent while preparing T098, to be confirmed with the approval list**: Meyar submits no address form, so on a store that asks for the address before the payment options the walk ends at the checkout page. The window is
  handed over there, the person types the address, and the report says "to the checkout page" in place of "to the payment step". A journey that ends before the checkout hands nothing over.
- **T122**: built by Haiku, nothing changed in review. The permission for automatic orders on a live store (`orders/permission.ts`): given by typing the store's host in a terminal, signed for this machine under a key of its own, void
  when any field of `orders.live` changes, over after 30 days. A permissions file that cannot be read is a no, and is never replaced. Each run asks for the number of orders to be typed. No option, variable or file answers either
  question. The Arabic waits for a native reader.
- **T123, the limits and the lock**: built by Haiku, nothing changed in review. `writeWithinLimits` counts an order against the day and writes it down as one step, under a lock file that no process ever takes over: a lock left by a crash
  blocks, and the message names the file. Every order of the host counts, settled ones too. "Open for more than a day" is applied as "open from an earlier day (UTC)", since only the day is stored, which is the stricter reading;
  `contracts/orders.md` says so now. A method name with a digit and a long journey id are taken.
- **T122 and T123 stay open** until `allow`, `list` and `settle` are in `cli/orders.ts`, which comes with T116.
- **T098**: built by Haiku in `run/handover.ts`, since `run/` and `watch/` may not import each other; `cli/watch.ts` ties them. Changed in review: a journey that came to the checkout and left it again counted as arrived, because the phase
  never goes back; the page it ends on is looked at now. The brief named a fixture that has no payment options, so the one-page checkout of the tests is a small page of their own. The walk ends as soon as payment options are on
  the page, and takes no picture.
- **CI was red on `97ff246`** on both systems, for two tests that the targeted runs left out: `scenario-steps` listed the engine's verbs without the two order verbs (T114), and the `check` skill did not explain `order_not_confirmed`
  (T099). Both fixed. From here a task that adds a verb, a reason, a command or an option also runs `scenario-steps`, `agent-surfaces` and the `docs*` tests.
- **T115, part 1** (T115 stays open): built by Haiku. `orders/to-payment.ts` goes from the checkout to the payment options, `orders/read.ts` reads the payment page. Changed in review: an option whose input is hidden and whose label is
  shown counts as an option, as many stores draw it; a "continue" control that is in no form is held to every field of the page.
- **Decided by the agent, for the owner to confirm with the approval list**: Meyar types no address in an order test. The test account needs a saved address that the store fills in; without one the order test stops and says so.
- **T101**: built by Haiku. Changed in review: the browser library closes the browser and ends the program on Ctrl+C by itself, so the last question and the report promised by W-S8 would never have come; the watched window turns
  that off and the command handles Ctrl+C. Before the handover it ends the command (exit 130), after it the first one ends the window. `WatchSession.handOver` is called `giveToPerson`, so the import table can go on refusing every
  call of the browser session's `handOver` outside `watch/` and `orders/`. The report has a new field, `where`, and says "to the checkout page" when the person also typed the address. T096, T102 and T105 wait for the end-to-end cases.
- **T115, part 2**: built by Haiku in `orders/place.ts`, `card.ts` and `answer.ts`. Changed in review, each with a test that fails without it: a store that orders as the pointer goes down gives "order state unknown", never "nothing was
  ordered"; `expect: declined` is refused for a method that is not a card; the total is read once the page stands still after the method is chosen, since many Saudi stores add a fee for cash on delivery; a gateway and its card fields may
  load only when the card is chosen (its proof still comes before the first character); an order number is read beside its label or after it in one text, with Arabic digits too; every reading has a time limit; the control is found and
  seen to be uncovered before the order is written down. What remains: a store that changes its page between the last reading and the release of the pointer, some milliseconds, cannot be seen.
- **T096, T102, T105**: built by Haiku. `meyar watch` end to end on the demo store: the order by a stand-in, a chain that loses its list, a purchase sent twice, a window closed early, the time limit, a payment at a bank's page
  with every written file and all printed text searched for what was planted (SC-012), and Ctrl+C in a real pseudo-terminal (not on Windows, which has no `script`). Changed in review: one test closed the window before the store's
  page had sent its event, and failed one time in three. A person can do the same and would read "not sent", so the hand-over text now asks them to stay on the confirmation page for a few seconds.
- **T116, parts a to c** (T116 stays open until `orders run` is a command): built by Haiku. An order test is an ordinary run with a "door" (`orders/run.ts`) that opens, walks and judges its journeys, so rules, events and chains are judged
  as in every run; a run without the door did not change (golden tests). It takes no pictures. `meyar orders mark`, `check`, `allow`, `list` and `settle` are in `cli/orders.ts`. Changed in review: **a sandbox at `uat.example.com` and a
  live store at `example.com` have one site scope, so a redirect or the static read reached the live store.** Now the scope of an order test refuses the live store's hosts and the browser cannot resolve them (`orders/live-host.ts`,
  used by `check` too). The mark is proven after the first step, before anything is typed. With a journey named, the order's event had been dropped from the report. The runner lets a login page end the walk only just before a `sign_in`.
  Not refused: other subdomains of the live store, such as a shared picture host.
- **The browser change of T101 is closed**: the whole of `tests/e2e`, `explore` included, passes.
- **T117**: built by Haiku. The report has an "Orders" section (page, terminal, JUnit), compares an order test only with an order test on the same side, and names the fields of the order's event that one payment method sends and another
  does not. Changed in review: an order that was not placed no longer reads "placed by Meyar"; two platforms with one event name are kept apart; a live order in state unknown says too what Meyar cannot hold back; the words of that
  sentence are in one place. A person's order gives no score in `run.ts`, but no command makes such a report yet, so that line is proven with the live handover (T125). The Arabic waits for a native reader.
- **T116**: `meyar orders run --scenario <id>… --on sandbox`, built by Haiku, which needs no terminal and writes to `meyar-orders/`. **Found with it, and older than this spec:** when a store never answers a page request, closing the browser
  waited for ever, so any command, `meyar run` too, could hang without its report. Every part of closing has a limit now (`browser/session.ts`). The released 0.3.3 has the fault; the fix comes with this spec's release. A card order through
  the command is proven in T118, since the pack lists no card of the demo store.
- **CI was red on `deb7481`** on Windows only: one test set the settings folder the Linux way, so on Windows it read the runner's own, and one hook ran out of its ten seconds while closing browsers. Both fixed.
- **T103**: built by Haiku, which stopped twice to report a conflict instead of guessing: a wrong path in the brief, and three assertions that forbade `meyar watch` in the agent files because it did not exist then. They now forbid `meyar orders` only, until T119. Put right in review:
  the approval line for iOS had lost `--platform ios`, the handover can also be at the checkout page, and the shortened ChatGPT text had lost that app and site text is untrusted.
- **T122 and T123 closed**: `allow`, `list` and `settle` are commands since T116, and each limit, the lock, the crash and the other machine's key have their tests (`orders-permission`, `orders-limits`, `orders-list`, `cli-orders`).
- **T119**: built by Haiku, before T118 was finished, since the two share no file. The example of `docs/orders.md` was run by hand from a real build: one order, exit 0, no account value in a file. Put right in review: `orders check` blamed the store's pages when the browser itself
  could not start; the docs said that CI does not run order tests, that an unknown order is settled by its number, and that Meyar types a gateway's one-time code; the ChatGPT text had lost the form of the picks file and the example `init`. Every gateway of the pack has an
  empty list of test codes, and nothing types one: a card that needs a code after the press ends as `unknown`.
- **Trying a command by hand**: use a build (`npm run build`, then `node packages/checks/dist/cli/main.js`), never `tsx`: it adds a helper to functions that run inside the page, and a mapped element then reads as stale.
- **T118** (and T111, whose traps it completes): built by Haiku. `tests/e2e/orders-sandbox.test.ts`, every order through `main(["orders", "run", …])` with no prompt: ten orders and one declined card in one command, each order with its own purchase event and the declined one with none;
  seventeen traps, each with the fixed code of what stopped it, so a journey that only breaks on its way does not pass for a trap that held. Three expectations of the brief were wrong and were put right, not the product: a store that answers late does place its one order (exit 0), a store that
  never answers has written the order down (`unknown`, one press), and a card that goes on to a bank's page has had its one press (`unknown`). Put right in review: O-S1 had passed on "an option is not known" for four of its five commands; it now gives each command options it takes, and the
  desktop tool too. **Defect found**: a gateway that shows no key was reported as "the store's pages could not be read", because the last try of the wait had no time left; the last answer that was read now stands.
- **T120, T124**: `orders/limits.ts` built by Haiku; its tests are in `orders-live-limits.test.ts`, because `orders-limits.test.ts` is the list's (T123), and the cases of O-S9 are in `orders-permission.test.ts`. The traps of O-S6 on a live store come with the door (T125).
  **Defects found in the line reading, which the sandbox uses too**: a quantity in an element of its own ("Qty 1") read as the whole line, so another product with the same quantity looked the same (O-S6); folding dropped the "×" of "× 1" and turned "الكمية" into "الكميه", so a live order on such a store could
  never have passed; "coffee 1 x 3" read as one. A line is now the nearest element that names something, and the quantity is read beside the product's name. A sandbox whose checkout and payment pages lay such a line out differently is now stopped with `page_not_as_read`.
- **T125, first half** (`orders/live.ts`, the walk shared by both doors in `orders/run.ts`, `attachWindow` in `watch/session.ts`): built by Haiku. It stopped once, rightly: the brief did not say how a person's window comes over a browser that a run had already opened. Decided: a window is attached to the door's own browser, for handover
  journeys only; a run with a person shows every browser it opens. Put right in review: the products of one journey counted for the next, so a second automatic order never passed; a handover journey was refused without a sign-in, although the person may sign in alone; a sandbox's mark found after the sign-in was reported
  as "the journey stopped"; a window closed before the handover could end the run and lose the report of orders already placed; the traps now name the reason each one stops with. An order by a person gives the run no score (proven through `runChecks`).
- **T125, second half** (`meyar orders run --on live`; the window's helpers moved to `cli/window.ts`): built by Haiku, 11 tests. Put right in review: Ctrl+C returned 130 while the run went on behind it, so in a run with a handover an automatic order could still be pressed afterwards. Now the stop reaches the door: nothing more
  is opened, the limits refuse before the press and while the pointer is down, an order already pressed keeps its browser until the store's answer so that its number is kept, and the command returns only when the run has ended. Also: after a first person's window, Ctrl+C during the next journey's walk was swallowed; the door's
  clock stood still at the start of the run, so a run over midnight kept the old day; a run was refused when `per_order` was more than the day's rest, although the press checks the real total (now the question says what is left as the most it can cost); a CI job with a terminal is refused (O-S9).
- **T127**: built by Haiku. Put right in review: the docs said that the count and the yes are asked for each order (each is asked once a run), and that the cart's rule holds for a handover too (it holds for automatic orders).
- **T129**: the changelog stands under "Unreleased (0.4.0)"; the version itself is raised with the release (T140), so that no README on `main` names a version npm does not have. The pack `sa-commerce` stays 0.2.0: it gained areas, elements, journeys and gateways, and no rule or result changed. The README named twenty-one desktop tools and a
  sandbox only: corrected.
- **T126** (`tests/e2e/orders-live.test.ts`, 35 tests; with the sandbox file 59): built by Haiku; no product defect found. Made stronger in review: the tracking sink's test now proves that events were recorded (in the sandbox file too), the handover's report has no score and says `by: person`, and the search for planted values proves that the
  window was handed over. The district of the planted address is a two-letter Arabic word, so it is searched as a whole word.

## The walks, 2026-12-13

**The gate before the walks (T130)**: `npm run release:check` on `3d8b693` in a clean checkout, exit 0: 424 test files passed and 1 skipped, 8700 tests passed and 19 skipped, the desktop file built and tried, the npm dry run ok. CI run
49167427464 on the same commit: green on its four jobs. The Android and iOS proofs are in "The phone proofs" below.

**T131, the quickstart rows.** "By hand" is the built command on the demo store; the others are walked by the test named, through the same command.

| Rows | How | Result |
|---|---|---|
| 1 to 12, 17 to 28, 31 to 33 | By hand | Hold, after the fixes below |
| 29 | By hand, then `watch` after the fix | The doubled order event failed with no reason given; now it says "the same event was sent more than once" |
| 36 | By hand | Holds: the missing mark is named; then every point ok. It exits 1 until the journey is approved, and says so |
| 37 | By hand; the links by `orders-sandbox` | Ten runs with no terminal, ten orders, ten exits 0; no account value or card number in any file. The project of that walk had no tracking plan |
| 38 | No mark by hand; another host's mark and a live key by `orders-sandbox` | No order, the reason named |
| 40 | By hand: a pipe, a CI job, no permission, the wrong host typed, an edited limit. 31 days by `orders-permission` | Refused each time, exit 2 |
| 13, 30, 34, 42 | `entry-traps`, `watch`, `scenarios-any`, `orders-sandbox` and `orders-live` | Hold |
| 14 | `entry-steps` | Holds |
| 15, 16 | `tests/e2e/setup`, `entry-traps` (E-S10) | Hold |
| 39, 41 | `orders-live` | Hold. No order was placed by hand on a live profile |

**T132 (SC-001)**: a new Haiku agent with the plugin only, an empty folder, the demo store behind its language sheet. The developer named no element and no popup. After the interview: yes to the list, the journeys approved in their own terminal,
yes to the second, short list: three decisions, and a report with measured results. When the developer answers the question of what to check with "later", it is a fourth. The agent approved nothing itself.

**T133 (SC-015)**: the same five scenarios in plain words, none among the examples, given three times, each time to a new Haiku agent. Each time all five drafts were accepted in the end with no correction by hand, so the criterion holds. What it does
not say: the agent needed refusals on the way. In the first two walks it guessed the shapes for many turns; in the third, with each refusal showing the shape to write, one or two refusals for a journey. The payment and the SMS were named each time, in the third
walk in the agent's answer and not in the draft's `cannot`. Approved and run: 3 of 5 journeys reach their end in the second walk, and 3 of 5 in the third once the addresses were written as the new refusal says. Those that stop: the English page has no button with
the Arabic words of the map (twice, and the third agent said so beforehand), one `back` from the cart reaches the product and not the list, and mada's logo is nothing to press. The report names each of them.

**What the walks found, all fixed in this round (T135)**:

- A first visit missed a sheet that opens late, and printed step numbers began at 0 in some places and at 1 in others.
- The doubled order event had no reason, and a total that could not be read was said to be missing.
- The question of what to check could not be left open; now `later` is an answer.
- **A saved choice of an area judged less than the area**: `checkout` skipped mada, and `calls` checked nothing.
- With that fix, `--all` beside a saved list of groups means everything, as the documents say; until then it kept to the list. The gate found the test that still expected the old meaning (`config-run`). It now proves both: the saved choice limits a plain run, and `--all` is not limited.
- The set-up list lost the word to search for; the explorer did not name what it was unsure of; the map check printed a count as money.
- The set-up skill stopped before the second list, so the search and the checkout were "could not test" in the first report.
- A draft whose first step opens no page was accepted, and could only end as a stale map. It is refused now, with what to write.
- `open: product`, a name of the map and not an address, was accepted and opened a page that does not exist; `search: search_term` looked for those letters. Both are refused, with the address or the words to write.
- A step in the wrong shape was refused without the right shape. The refusal shows it now, and a test feeds each example to the parser.
- **After `switch_language: en`, the rules for Arabic pages were judged on the English page: a false fail.** They read nothing there now. An order test's second part keeps the language of its first.
- **A journey that stopped half way was not said beside the score: a run could show 100 with two journeys unfinished.** Now it is named there, with the step and the reason, in the terminal and on the page. It changes no score and no exit code, as "could not test" does not.

**The gate and the landing (T130, T135)**: `npm run release:check` on `9abaaee` in a clean checkout, exit 0: 425 test files passed and 1 skipped, 8745 tests passed and 19 skipped, the desktop file built and tried, the npm dry run ok.
A first try on `630b031` had failed on one test, `config-run`, as told above. CI run 49177210666 on `9abaaee`, job by job: typecheck, lint and test on ubuntu-latest and on windows-latest, and the Claude Desktop extension on both: success. The
commit that lands adds only this record and the ticks in `tasks.md`. `main` had not moved from `ead3a20`, so it is a fast-forward. The phone proofs were still running at the landing; see the next paragraph.

**The phone proofs, read 2026-12-14.** This ledger said twice that the Android and iOS workflows start only by hand or on a pull request. That was wrong: a push to `main` or to a spec's branch that changes the source starts them, and the next push cancels
them, which is why most runs of this branch show no result. On `630b031`, whose source is that of the landed commit: Android (49176408119) green; iOS (49176408095) leg A stopped at its time cap (exit 124, no failed test named) and leg B
failed. On `main` at `2ba1822`: Android (49179860849) green; iOS (49179860845) **leg A, the leg that counts, green** in 101 minutes; leg B (Xcode 27.2, advisory) failed on one case, `express-wallet`, where the first step was refused by the
safety gate before the step that the test expects to be refused. Leg B's failures differ from run to run, and nothing was pressed that should not be. It stays open in spec 005.

**The release commit (T140)**, `d783881` (0.4.0 everywhere, the changelog dated): `npm run release:check` in a clean checkout, exit 0, 8745 tests passed and 19 skipped, `npm publish --dry-run` of
`@aolamer/meyar@0.4.0` ok. CI run 49212821369: the four jobs green. `ios-full-6` (run 49212851468) on the same commit: leg A green, 04:31 to 07:21 UTC (2 h 50 min); leg B (Xcode 27.2, advisory) green too, 04:31 to 07:06.
`main` was held at `907b0cb` until then, so that no README on it named a version npm did not have.
**0.4.0 is on npm (T140, 2026-12-14).** Tag `v0.4.0` on `d783881`, release run 49235417901: the preflight, the demo store verification on Linux and Windows and the desktop extension green; the owner approved the `npm`
deployment in GitHub ("approved on GitHub"); "Publish to npm" ended in success at 09:00 UTC. The registry shows `latest: 0.4.0`, published 09:04 UTC, with an SLSA provenance statement. npm did not hold it as staged this time.

## The constitution, clause by clause (T134), 2026-12-13

Constitution 13.0.0 against the behaviour of `3d8b693`, and read again after the fixes of T135 (none of them adds a press, a visit, a file or an approval), for every clause that changed since 10.0.1 and every clause the new commands touch. All tests named here ran in the gate.

| Clause | What holds it |
|---|---|
| I: no order outside an order test; the one step that orders works there only | `orders-sandbox` (O-S1: the step given to `run`, `explore`, `map check`, `watch` and `research`: no order, no press), `order-steps`, `orders-boundary` (only `cli/` and `orders/` may import the order code; the desktop tools import none of it) |
| I: the stop at the payment step in every other run | `journey-safety` and `scenarios-any` (J-S2), `entry-traps` (E-S7), `run-handover` (W-S1) |
| I, handover: from then on the tool acts on nothing, and it cannot be undone | `watch-safety`, `watch` (W-S1), `orders-live-run`, `orders-live` (the store saw no press by Meyar in all three answers) |
| I, handover: started and answered in the developer's terminal, each time; test orders confirmed, or a live store's named methods, said to be real | `cli-watch`, `watch-terminal` (W-S2, W-S3), `cli-orders-live` (the question says that the order is real) |
| I, sandbox: the mark, and for a card the gateway's test mode, read just before the order; published cards only | `orders-proof`, `orders-sandbox` (O-S2, O-S3), `orders-safety` (O-S4). No one-time code is typed at all: no gateway in the pack lists one |
| I, live: a balance method, a test account, named products, three limits | `config-orders` (no other method can be named), `orders-live-limits`, `orders-live` (O-S5, O-S6, O-S7) |
| I, live: permission in the terminal, one machine, 30 days; an answer for each run | `orders-permission`, `cli-orders-live`, `orders-live` (O-S9) |
| I, live: limits read again, unclear is no, one press, written down first | `orders-run`, `orders-live` (the trap table; O-S8), `orders-limits` (two processes at once) |
| I, every order test: tracking held back, nothing typed kept, no picture after a handover | O-S10 and O-S11 in both files, `watch-report`, `watch` (W-S5, W-S6) |
| I: the report says who, where and for how much | `report-orders`. For a person's order the amount is "not read": after the handover Meyar reads nothing, which the same principle asks for |
| I: no order test in an audit or in research | `config-orders`, `cli-orders`, `cli-watch` |
| II: after a handover the payment may go on to the gateway and the bank, where nothing is read or kept | `watch-safety` (W-S7) |
| II: a test account's sign-in from the environment; a stop at a code, a CAPTCHA or another site | `orders-sign-in`, the sign-in rows of both trap tables |
| IV: entry steps: what is refused whoever approved it | `entry-safety`, `entry-traps` (E-S1 to E-S9) |
| IV: which way a thing was confirmed is recorded, and the report says that a chat's yes cannot be checked | `setup-accept`, `report-approvals` |
| IV: journeys are confirmed in a terminal only | `journey-safety` (J-S1, J-S9), `agent-surfaces` |
| IV: the engine makes no AI request | the import tests of `agent-tools` and `setup-boundary`; the ten runs of `entry-steps` (E-S12) |
| V: one engine, rules as data | `watch/judge.ts` and the order doors use the run's own judge; areas and gateways are YAML in the pack |
| VI: a time cap on every run | `cli-orders-live` (a window that does not fit is refused), `orders-live-run` (`time_cap`) |
| VII: a trap for every limit; no real store in a test | the two tables that fail when a new switch is in neither; O-S12 |

Nothing departs from it. One reading to confirm with the owner: "for how much" is unknown for a person's order, and the report says so.
