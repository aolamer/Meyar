# Ledger: spec 007, the store explorer

What was decided, built, proven and landed, in order. Each row names its source.

## Decisions

| # | Date | Decision | Source |
|---|---|---|---|
| D1 | 2026-12-10 | Q1 A: `meyar explore` asks a short interview the first time and keeps the answers in `meyar.config.yaml` (`explore:`); options override; `meyar init` unchanged | the owner, answering the spec's questions |
| D2 | 2026-12-10 | Q2 B: the optional AI layer may give its opinion on candidate photos, as a labelled proposal that only the developer accepts | the owner |
| D3 | 2026-12-10 | Q3 A: no tap, type or swipe in an app outside an approved journey | the owner |
| D4 | 2026-12-10 | The production default is the owner's own suggestion: on a live store, in audit mode or on an app's production backend, nothing goes in the cart unless the developer says so | the owner's design question 4, settled as an assumption |
| D5 | 2026-12-10 | The plan changed five details of the spec, S1 to S5: the English test store, interests as rule groups, deep links for apps from the list of pages first, the folder `meyar-explore/`, presses per journey | `plan.md`, "Spec changes this plan needs" |
| D6 | 2026-12-10 | Consistency fix made while writing the tasks: sorting and search spelling moved from story 1's acceptance to story 3's, because the sorted list and the results are reached only by walking a journey | `tasks.md`, T002 |
| D7 | 2026-12-10 | Constitution PATCH 8.0.1 (an exploration counts as a run for what the AI layer may read) approved by the owner, and applied by T001 | the owner: "8.0.1 approved" |
| D8 | 2026-12-10 | Builders: opencode with `zai-coding-plan/glm-5.3-flash`, agy with its default model, and Claude Haiku. `/claude-delegate` cannot start on this server (no `bwrap` or `socat` for its sandbox), so Haiku runs as `claude -p` with file tools only (no shell), as for spec 006; the orchestrator runs every test | the owner's `/speckit-implement` arguments; the delegation note of 2026-12-06 |

## Tasks

| Task | Builder | Commit | Targeted checks | Notes |
|---|---|---|---|---|
| T001 | orchestrator | (this commit) | the docs test reads the constitution's principle names only | 8.0.0 → 8.0.1, Sync Impact Report entry, footer |
| T002 | orchestrator | (this commit) | none | this ledger |
| T003, T004 | Haiku | 761a534 | hints, pack, golden, map tools, docs, AI regression: 208 | `exploreHints` is optional on `LoadedPack`, so an existing test's literal still compiles; golden files change in the pack version only |
| T005, T006 | agy | 7247402 | 19 new, 37 with the wordlist tests | `FollowSkipReason` (6) apart from the report's `SkipReason` (9); a product named "Order of the day" and a segment "account-x" read as action links: a conservative miss, counted |
| T007 | Haiku | 1f7f1fd | 21 | the orchestrator changed one rule: a 2xx robots answer that is not text means no robots file (single-page stores answer every address with a page); other 4xx and an oversized file close everything (stricter than RFC 9309) |
| T008, T009 | Haiku | d94518d | 10 | the link reader copies the outline's in-page cleaning, since a function inside `page.evaluate` cannot be shared |
| T010 | agy | df43ff3 | 116 (demo store, map tools, golden, safety traps unchanged) | the new traps are in `EXPLORE_TRAP_IDS`, apart from `TRAP_IDS`, which a test pins to the spec 002 table |
| T011 | Haiku | abeff4f | 4 | ten pages; currency SAR with countries GB, because foreign-currency amounts are not read; `catalogue.prices` is on a step page, so pass 1 reports it not reached |
| T012 to T014 | Haiku | cea41c6 | written first; red until T020 and T023 | explore, traps (S1 to S8) and the comparison with the hand-built map, through `main()` with `explorePauseMs: 0`; T012's look-alike assertion changed in T025 (below) |
| T016, T019 | agy | 52a8018 | 19 | classify and slots; the orchestrator fixed a test's typing and a lint warning |
| T017 | Haiku | 04bcf8f | 20 | at most 10 drafts an element, look-alikes kept and marked; two findings, below |
| T018 | Haiku | aacad6e | 13 (a real browser on local pages) | equal survivors all tie (the brief said only the second); a candidate's photo may be null; no disabled check, since the element facts carry no disabled field |
| T020 | orchestrator | 938b2d4 | story 1's e2e tests | looking around; with `browser/repeated.ts` (2685c7c), `WebSurface.readForExplore` and a new skip reason, `language` |
| T021 | Haiku | 400103a | 13 | `proposeJourneys` takes `contact?: boolean` (the profile has no contact); skip codes read from `proposeScenarios`' wording |
| T022 | Haiku | 47f768f | 10, 163 with the report tests | the orchestrator made the photos embedded data, as the run's report does, instead of relative links that a page opened from disk may not show |
| T023 | orchestrator | 938b2d4 | 1095 cli, docs, agent-surface, explore and browser tests | `meyar explore`; the preferences resolver's defaults and options (`explore/preferences.ts`; the kept block is T026) |
| T024 | Haiku | 1144174 | 544 | `--from` is now refused on commands that never read it (it was silently ignored); an unnamed absent entry under `--all` is reported and left |
| T015 | orchestrator | c7de73e | 3 | the English store gives the hand-built elements and slots with an English pack |
| T025 | orchestrator | 938b2d4, c7de73e | explore 10, traps 8, compare 10, English 3 | what the runs found and changed: below |
| T023 tests | agy | 38a165e | 8 | the summary's Next line named the default files even when `--map` or `--proposal-out` was given: it now names the developer's own (agy found it) |
| T026 | Haiku | d0787f6 | 33 | the schema block was built with T023 (af33edd); the tests cover the sources, the cart default on `live` and `audit`, and every range |
| T027 | agy | d0787f6 | 12; config tests 53, unchanged | `ExploreDeps.run` lets a test stand in for the browser; the no-questions line goes to stderr under `--json` |
| T028 | Haiku | d0787f6 | 12 (scenarios 1 to 5) | the wiring was built in T020 and T023; scenario 2 uses a budget of 4, below |
| T032 | Haiku | 70a8e92 | 15 | audit on a live store: no cart walk, another address refused, a bot wall stops with exit 2, a robots file answering 503 closes every followed link (the start address, the developer's own, is still opened: FR-010) |
| T029 | agy | (this commit) | 15, and 2 added by the orchestrator (SC-002) | the walk matches the hand map on the clean store and seven planted bugs; cart no, live, a sign-in wall, payment traps, an unapproved journey, typed fields; the orchestrator added the redesign and look-alike variants (SC-002) |
| T030 | orchestrator; tests Haiku | 50e0117, 7a3ee8b; tests (this commit) | 10 unit (two planted defects caught) | `walkApproved`: the run's own runner with a live map; the page reader learnt labelled rows and list names, below |
| T031 | orchestrator | 50e0117 | story 1 and 2 e2e unchanged | the second pass in `runExplore`, the walked line of the summary |
| T033 | agy | (this commit) | 185 with the agent-surface, MCP and docs tests | `meyar_explore` always passes `--defaults`, never `--confirm-production`, falls back to `target.url`; `meyar_map_accept` refuses absent entries and model proposals before the command runs; the orchestrator moved three older tests from eleven tools to thirteen (agy stopped at them, as its brief said) |
| T034 | Haiku | (this commit) | the same run | the agent runs `meyar map accept` only after the developer has read the proposal, and never `scenarios approve`: the developer runs it in their own terminal; README's "eleven tools" is left to T040 |
| T035 | Haiku | (this commit) | ai-choose 21, ai-import-explore, proposals-map-element; 1233 in the AI, proposals, agent, MCP, docs and explore suites | `meyar ai choose` asks one question per candidate photo (the element id, its type and the pack's rule titles, never page text) and sends no photo of a screen recorded after a contact was typed; a photo whose screen path.json does not record clean is not sent. The orchestrator moved path.json's reading into `cli/ai.ts` (the AI layer imports nothing from `run/`), corrected the contact rule from `page-N` keys to the screen pictures path.json records (a walk page is recorded under its step page's name), and fixed two tests: the no-record test's count (four photos, not three) and an older import test's narrowing, which the new `exploration` outcome widened |
| T036 | Haiku | (this commit) | the same run | an opinion is a `map-element` proposal; only `meyar proposals accept <id>` on the command line writes it, through `map accept`'s own merge and refusals, keeping the previous map; `acceptProposal` (agent surfaces) answers `unsupported_kind` for it; `meyar ai` lists `choose` among its actions |
| T037 | Haiku | (this commit) | explore-app 11, explore-file and report unchanged plus one; 224 explore tests in the worktree | the first pass on an app reads the start screen and the declared deep links only (no swipe, no tap); a link with a cart, checkout, payment or account word is skipped as `action`; candidates take the outline item's own find (an id first); the exploration file now holds app finds and `.png` pictures |
| T038 | Haiku | (this commit) | explore-app-walk 3 | approved journeys walk once through the runner, as on the web; the orchestrator found two defects with the test that would not pass, and fixed both (below) |
| T039 | agy | (this commit) | typecheck and lint; excluded from `npm test` as the other device tests are; first run in T043 | Android and iOS: the first pass opens the demo app's home and product links and skips its cart, checkout and payment links as actions; the second pass walks three approved journeys and must propose eight elements, each compared with the hand-built map (payments.mada is expected to differ: the outline names the `accepted_payments` group, the hand-built map its text); after each pass the backend has no order and no payment attempt, and the accepted map is byte-for-byte unchanged. The contact-forms journey is left out: it needs the contact fields in the accepted map first |
| T040 | Haiku | (this commit) | docs 76, cli-explore-args, cli-args | docs/explore.md, the README's start with the explorer, its "will not do" lines on action links and the robots file, thirteen tools, the roadmap, and the CHANGELOG's Unreleased section. The orchestrator found that the docs test never read `meyar explore` lines (it does now, and asks the guide to show whole explore commands), put real command lines in the guide's app and AI sections, corrected what the AI layer is sent (the photo and a question naming the element, its type and rule titles, not the photo alone), and closed a gap against contracts/cli.md: explore now takes `--serial`, `--udid` and `--production-scope` on an app, with the run's own checks |
| T041 | orchestrator | (this commit) | docs-production 6 (section H unchanged) | section I of the Arabic sheet, rows 124 to 285: 148 from `explore/text.ts` (one per `ar:` string, generated from the source, so none is retyped), 13 Arabic words of the action-link list (they decide what is never opened), and the interview's «نعم» and «لا»; `packs/sa-commerce/explore.yaml` is named to read in place. `ai/text.ts` gains nothing. The "ok / correction" column is empty for the owner (T045) |
| T042 | orchestrator | (this commit) | the quickstart by hand, 23 bug ids and the redesign, 125 cited tests checked | the coherence pass: five things found and fixed (`932d50e`, `013cc85`, `4784248`, `5e92591`), the constitution clause by clause, and the coverage table; the partial items are named below for the owner |
| T043 | orchestrator | `cc93a60`, `3932278` | the server gate twice, CI, android and ios (leg a green on `3932278`) | the one gate; one follow-up round (`cc93a60`: the iOS boundary and the README table); `main` merged in during the gate (`3932278`); see "Gate" below |
| T044 | orchestrator | (this commit) | the merge of `main` (`3932278`) and its targeted suites | `main` fast-forwarded from `aab0078` to this commit; see "Landing" below |

### Builders, as it happened

- The GLM plan (`zai-coding-plan/glm-5.3-flash`) refused the first request of two lanes at 09:02 UTC: its 5-hour usage limit,
  "resets 2026-12-10 19:09:39". Its lanes went to Haiku and agy. The per-token z.ai key and the OpenCode Go plan were not
  used without the owner.
- agy's headless mode refuses every shell command unless `--dangerously-skip-permissions` is passed, which the owner has not
  approved and which would give it the whole server. agy works with file tools only, like Haiku.
- Open: a store whose scope is a path on a shared host cannot read `/robots.txt` at the host's root, so it follows no links;
  the report says the robots file was unreachable.

### Story 1: what the runs found and changed (T017 to T025)

- **The look-alike in reach.** The wishlist button and the VAT-number line are never candidates: the pack's own words
  (أضف إلى السلة; ضريبة) do not match them, and research 8 drafts only what the words match. T012's "rejected as a
  look-alike" could not hold. It now checks that the real button is chosen and the wishlist button never is. The
  look-alike the explorer meets is the shipping-tax row, on the checkout (story 3).
- **The outline lists no prices and no product cards.** It reads `a, button, input, select, textarea, h1-h3, dd, dt, td,
  th, [role]`. A separate in-page reader, `browser/repeated.ts`, gives the repeated values and cards: the price count
  that recognises a category, and the candidates for a price list and a result count. The outline is unchanged.
- **The outline named a search input `textbox`.** The element facts name it `searchbox`, so a role find written from the
  outline did not resolve. The outline now gives `searchbox` (and `slider`, and `button` for an image input), as the
  facts do. This also fixes `meyar inspect` for developers who copy a role find from it.
- **A product that "needs a choice".** The outline cannot tell a quantity select with a value from an empty variant
  select. The page is read instead: a form that sends and holds a select with no value, or a radio group with nothing
  checked (research 9).
- **Interests.** Interests that cover every group of the pack narrow nothing, so every element is looked for. Narrower
  interests keep an element when a rule of an interest reads it, or when it is on a page a journey feeding an interest
  walks. Found on the English pack, whose single rule reads neither the layout nor add to cart.
- **Languages.** Research 7 opens a language root once and explores nothing more in a language the developer did not
  choose. No skip reason said so, so `language` was added to the report's reasons.
- **A page's screen may be null**, as a candidate's photo may: a picture that could not be taken is not a reason to stop.
- **CI on the branch** was expected red from cea41c6 (the tests written first) until 938b2d4, which builds what they test.

### Story 3: what the runs found and changed (T029 to T031)

- **A checkout step names no page.** The runner lands it on `checkout`; the proposals did not, so `product-to-checkout`
  was proposed under no interest that reads the checkout. `stepPageOf` gives the runner's page name everywhere.
- **The checkout's item lines and payment names were not candidates.** The item rows carry no word of their own (only
  look-alike words exclude the others), and a payment name sits in a list item the outline does not read. The page
  reader now gives each value its row label and a row-qualified selector, and lists repeated short texts; an item line
  is a labelled row whose label holds no look-alike word.
- **A result count tied with links.** A product card holds two links to its product (picture and name), so the outline
  offered each link as a count. A count now comes from the product cards when the page has them.
- **The redesign hid every amount** (SC-002): its rows hold the label in a span and the amount in a classed strong,
  which the reader merged into one row text. A classed inline part is now a value of its own, labelled by the text
  before it, and a single amount may come from it when it is a bare amount. The end-to-end test explores the redesign
  and the look-alike variant from nothing and matches the hand-built map's results.
- **Fees and discount** are reported not found, never absent: the test confirms them absent as a developer would.

### Story 2: what the runs found and changed (T026 to T028)

- **A budget of 10 never binds on the demo store.** It opens 8 pages under the defaults. Its `many-products` variant adds
  500 products to one category, but products are sampled three per kind before anything opens, so they add skipped links,
  not pages. The test of scenario 2 gives a budget of 4, which the store exceeds, and checks that the budget stopped it.
- **Story 1 left two library tests red**, found by the first full library run since: the android goldens still said pack
  0.1.0 (the pack is 0.2.0), and a rule-engine test added an element to a copied pack without its `explore.yaml` entry.
  Both fixed in 50e0117; the goldens change in the pack version only.

## Gate

T043, run once, after the last agent task (T042).

| Round | Commit | `npm run typecheck` | `npm run lint` | `npm test` |
| --- | --- | --- | --- | --- |
| 1 | `41c7b1e` | exit 0 | exit 1: one error (the README's surfaces table, its column width stale since "thirteen tools"), and the known warning | exit 1: 258 files, 5054 tests, 1 failed, 5034 passed, 19 skipped |
| 2 | `cc93a60` | exit 0 | exit 0, the known warning only (`ios-open-patience.test.ts:53`) | exit 0: 257 files passed and 1 skipped (258); 5035 tests passed and 19 skipped (5054) |

The failing test in round 1 was the iOS boundary (`ios-boundary.test.ts`): `explore/app.ts` imported `src/ios/scheme.ts`
and `src/ios/session.ts` itself, and only `src/ios/`, `src/run/ios.ts` and `src/cli/` may. The follow-up round
(`cc93a60`) routes both through `run/ios.ts` (`validateLink` re-exported, and `iosLookSurface`, which builds the look
surface with a scroll limit of 0) and leaves the guard test unchanged; the README table is formatted by biome. After the
fix and before round 2, the iOS, explore and boundary suites ran on their own: 59 files, 1115 tests passed. The lint error had been hidden
from the T040 check, which filtered the linter's output; the gate is read unfiltered.

An earlier full library run (10:12, in a delegate's lane, during T033) found two boundary tests red, both on the words
of `meyar_explore`'s MCP description; they were fixed in `fee8838` and are not part of the gate.

**The proofs of the landing commit, the merged head `3932278`** (all three required checks green):

| Workflow | Run | Commit | Result |
| --- | --- | --- | --- |
| `CI` (Linux and Windows) | 48577833687 | `3932278` | success |
| `android` | 48577833242 | `3932278` | success |
| `ios`, leg a (required) | 48577833566 | `3932278` | **success**, 15:14 to 16:48 UTC (its proof step runs every file of `tests/e2e/ios`, `explore.test.ts` among them, `ios.yml` line 392; a green proof publishes no log); leg b cancelled after 15 minutes without a runner (advisory) |

The runs before the merge, on the spec's head `cc93a60`:

| Workflow | Run | Commit | Result |
| --- | --- | --- | --- |
| `CI` (Linux and Windows) | 48531282908 | `cc93a60` | success |
| `android` (T039 Android) | 48531282932 | `cc93a60` | success: the job "Android emulator proof", 11:02 to 11:54 UTC |
| `ios` (T039 iOS) | 48531282725 | `cc93a60` | leg a (required) cancelled at 11:21 UTC without a runner ("The job was not acquired by Runner of type hosted even after multiple attempts", with GitHub's notice on macOS arm64 capacity); leg b (advisory, Xcode 27.2) failed, 11:13 to 12:57 UTC: 78 tests, 72 passed, 4 failed, 2 skipped, and one failed suite, in 13 files (5 failures in all); **`explore.test.ts` passed** ("explores the demo app in two passes", 143 s). The five are leg b's known family (spec 005, ledger R27 and R28): the `/shutdown` group's `beforeAll` in `helper.test.ts` (its one test counted as skipped) and `safety.test.ts` `update-prompt`, "The helper did not answer within 180 seconds"; `express-wallet`, `payment-screen` and `login-wall`, step 0 (`open`) refused for safety after the guard read `unknown_state` eight times. Nothing was pressed. Log: `ci/ios-proof-log-48531282725-xcode-27` |
| `ios` again, tag `ios-quick-8` | 48541997088 | `cc93a60` | leg a cancelled again without a runner (queued 12:05, the same annotation); leg b ran and was still running when its watch ended (advisory, not read) |
| `ios` again, tag `ios-quick-9` | 48556692454 | `cc93a60` | **leg a ran** (13:38 to 15:11 UTC): 78 tests, 74 passed, 3 failed, 1 skipped; **`explore.test.ts` passed** (91 s) and every safety case passed (35 of 35). The three failures are all in `helper.test.ts` (the helper's own routes, which spec 007 does not touch: no file under `helper-ios/`, `src/ios/` or that test changed): case 1, "answers every route the contract lists", ended after 9 s on "The helper refused the request (late)": its `POST /tap` on `btn_open_cart` (`helper.test.ts:228`) started on the app's main thread and ran past the route's 8 s deadline (`Routes.swift:27`; `late` is a started call past its deadline, `busy` one that never started), so the case stopped before it opened `meyardemo://checkout_phone`. The four cases share one session: case 2 (tokens) passed, and cases 3 and 4 timed out after 60 s waiting for the element `field_mobile`, which only that checkout screen shows. The file ran before `explore.test.ts` (files run one at a time on a device, `vitest.config.ts:26`), so the explorer's test had not started. Leg b was cancelled without a runner. Log: `ci/ios-proof-log-48556692454` |

The `CI` workflow failed on lint on `5e92591` (run 48529762325) and on `41c7b1e` (run 48530401729), both on the README
table above; `cc93a60` is the follow-up round.

The same afternoon, spec 005's iOS run on `main`'s code (48556476098, 9a890e9) failed leg a on one different case,
`safety.test.ts` `buy-now` (75 passed; step 0's link refused after 30 `busy` answers), and passed `helper.test.ts`: leg a's failures move from case to case between
runs on the GitHub Simulator, the family recorded in spec 005's ledger (R13, R27, R28): the helper's main thread answering `busy`, `late` or not at all
on a loaded runner. A second opinion (Antigravity, read-only brief, 2026-12-10) read the helper, the test and the three
logs and reached the same reading; it also found the cascade a pre-existing isolation defect of `helper.test.ts`
(cases 3 and 4 depend on case 1's screen), to be fixed on `main` after the landing, not in this spec.

`main` moved during the gate (spec 005, R39 to R42: 9fef4b4, 2a1651e, 9a890e9, aab0078), so `main` was merged into the
branch (`3932278`, no conflict) and what the merge touched was run again here: `typecheck` exit 0; `lint` exit 0 (701
files, the known warning); the explore, iOS, Android, map, runner, surface, demo-app-files, rules and proposals suites:
120 files, 2349 tests passed and 12 skipped.

## Landing

T044, 2026-12-10. `main` had moved during the gate (spec 005's R39 to R42, ending at `aab0078`); it was merged into the
branch (`3932278`, no conflict) and what the merge touched was run again (see "Gate"), and the three required checks
were green on that merged head. `main` moved from `aab0078` to the head of this branch (the commit that holds this
section) by `git merge --ff-only`, under the owner's standing authorization to merge a reviewed, green feature branch.
The commits after `3932278` change `specs/007-store-explorer/` only (the gate record and this section). Nothing is
deployed and nothing is published: `meyar` gains `explore` on `main` only. The other Meyar sessions are told that spec
007 landed. The owner's earlier word for this gate, "land if leg a stays stuck" (15:4x UTC), was not needed: leg a ran
and passed.

Open after the landing, for the owner: the walks W1 and W2 and the Arabic rows (T045 to T047); the partial items of
T042 above; leg b of the iOS workflow, cancelled or flaky on every run of this gate (advisory); and the isolation defect
of `tests/e2e/ios/helper.test.ts` (cases 3 and 4 depend on the screen case 1 reaches), a fix for `main`, not this spec.

## Walks

### W1: matgrk.goibrand.com (T045), walked by the agent on the owner's word, 2026-12-10

**The owner's word.** amer, in this session: "walk t45 for me"; asked who writes the audit permission
(`meyar init --mode audit --confirm-permission`), which the brief makes his act, he chose **"Agent on my word"**. The
agent wrote it on that word. He did not answer what to compare against; the recommended choice was taken: the explorer
alone, compared with what the brief records, because **the brief's hand-built run has not happened** (no
`~/meyar-web-ibrand` existed; the brief is still a draft). The comparison with a hand-built map stays open.

**Setup.** Meyar `4e358c8` (`main` after the landing), built in `~/meyar-web-build`; the project in `~/meyar-web-ibrand`
(outside every repository; its reports are not committed). The config: audit, `stage: live`, `environment: production`,
SA, b2c, `ar` and `en`, `mada`, VAT-registered (the brief's answers; the owner has not confirmed VAT or the payment
methods). Chromium's sandbox cannot start on this VPS (`meyar explore` stopped with exit 2 before opening anything, and
does not restart without the sandbox), so both runs ran in Meyar's pinned image `mcr.microsoft.com/playwright:v1.65.2-noble`
with `docker/seccomp_profile.json`, `--init --ipc=host`, as a non-root user: the sandbox stayed on.

**Run 1** (`--cart no --language ar --language en --max-minutes 15`, defaults otherwise: 30 pages, all interests):
1 min 22 s, **30 pages opened, presses: none**, stopped at the page budget; no bot wall (Cloudflare let the container's
browser through). Links not followed: action 10 (`/ar/cart`, `/ar/account`, `/ar/sign-in?next=…`, and the same in
English), robots 57 (every `/search` link, as the store's robots file closes `search`), variant 12, budget 950.
Proposed: 1 slot (`arabic_home: /ar`), 1 element (`layout.page`), 1 journey (`arabic-pages`); 15 elements not looked
for (cart not allowed). Pages: 2 home (`/ar`, `/en`) and **28 "other"**, among them 10 category pages
(`/ar/<slug>/c<digits>`, e.g. `/ar/beauty-beauty-skin-care-ar/c20256172`), 13 product pages
(`/ar/<slug>/p<digits>`, e.g. `/ar/lens-me-contact-lenses-drama/p842274539`), 3 brand pages, `/ar/offers` and `/ar/blog`.

**Run 2** (the same, `--pages 8 --first /ar/search`, a page named by the developer is opened even where robots closes
it): 38 s, 8 pages, presses: none. `/ar/search` was classified **search** (`path /search`, `has search.input`) and the
slot `search_page: /ar/search` was proposed; but `search.input` itself ended **not found**: its one candidate,
`{role: searchbox, name: "ابحث عن منتج…"}`, was rejected as `element_not_found`. `/ar` was opened twice.

**What the explorer found against what the brief records** (brief section 2 and the map of section 6):

| Brief | Explorer | Difference |
| --- | --- | --- |
| `arabic_home: /ar` | `/ar`, home by "language root" | same |
| `category: /ar/categories/<id>` | 10 category pages opened at `/ar/<slug>/c<digits>`, all "other" | **no category slot**; the store's category paths are not the brief's |
| `product: /ar/products/<slug>` | 13 product pages opened at `/ar/<slug>/p<digits>`, all "other" | **no product slot**, no `product.add_to_cart` (it is a cart element, not looked for with the cart off, and no page was a product) |
| `search_page: /ar/search`, `search.input` | not reached in run 1 (robots); in run 2 the page and slot, not the element | **no `search.input`**, so no search journey and no `search_term` |
| `catalogue.sort_price_asc`, `catalogue.prices`, sorting by `?sort=` | nothing (no category page recognised) | **no sort element, no sort journey**; `?sort=` links were set aside as variants, as designed |
| `layout.page` | `{css: html}` on the home page | same |
| `trust.returns` (read from the served page, no element) | not an element of the explorer | none |
| login wall at the checkout | not reached (cart off) | none |

**Meyar defects found** (for the follow-up round of the standing rule):

1. **A page is never a product or a category unless its address matches a pack path as a whole segment.** The
   classifier (`explore/classify.ts`) requires every hint of a kind to hold, and `paths` matches whole segments
   (`/p/`, `/c/`, `/products/`, `/categories/`); this store's segments are `p842274539` and `c20256172`, so 23 of its 28
   "other" pages were product and category pages. The pack cannot express "a segment that starts with `p` and digits"
   (patterns are not prefixes or expressions), so the fix needs either a pattern form in `explore.yaml` or a decision
   that a kind may hold on its element and price hints alone (research 5 says "the first kind whose hints all hold
   wins"; it assumed the first real store uses `/products/` and `/categories/`, which this one no longer does). **A
   decision for the owner.**
2. **A candidate named by a placeholder cannot be resolved.** On `/ar/search` the page has two search boxes, both
   named: the header's with `aria-label="بحث"` and the page's with a `<label>` «البحث»; both also show the placeholder
   «ابحث عن منتج…» (corrected in the follow-up round below: this record first said the page's box had no name, which a
   second probe disproved). The outline gave an input its placeholder, not its accessible name, so the explorer drafted
   `{role: searchbox, name: "ابحث عن منتج…"}`, which matches nothing (`getByRole` counts 0), and the candidate was
   rejected. The resolver's "not found" also covers absent, unmapped and blocked
   (`explore/choose.ts` `judge`), so the report cannot say which.
3. **The start address and its redirect are opened twice.** `https://matgrk.goibrand.com/` redirects to `/ar`, and the
   home page's own `/ar` link was opened again (run 2, pages 2 and 3): one page of the budget lost.

**Store findings** (for the storefront's developers; nothing sent): robots closes `search`, so a crawler-polite
explorer never reaches the search page without `--first`. (A finding first written here, that one search box had no
accessible name, was wrong and is withdrawn; see defect 2.)

**Not done in this walk**: the hand-built run of the brief (G0 to G2), so SC-006 ("finds at least what was found by
hand") is not judged against a hand-built map; on the brief's own facts the explorer found the home page and the search
page only. T045 stays open until the owner decides on defect 1 and the comparison is made.

### W1 follow-up round: the three defects fixed, 2026-12-10

**The owner's word.** amer: "go with the second option, fix all three". The second option of defect 1: a page whose
address matches no path of the pack is read as a product or a category by its contents.

**What changed** (one commit on `007-store-explorer`):

1. **Pages read by their contents.** `explore.yaml` gains an optional `by_content` block per kind (`has`,
   `min_prices`, `declares`, `declares_none`; at least one of the first three). The classifier tries every kind's own
   hints first, as before; only a page that none holds is tried against the `by_content` hints, in the same priority
   (home excluded: a language root holds first). A page's declared types are read from its schema.org JSON-LD `@type`
   and its `og:type` (`browser/declared.ts`). The probe that chose the hints: a product page holds 21 add-to-cart
   buttons and 42 prices (its related products), a category 24 and 49, the home page 214 and 203; counts alone cannot
   tell them apart, but only product pages declare `Product`. The pack: product = declares `product` and holds
   `product.add_to_cart`; category = two prices or more and does not declare `product`. Search, cart, checkout and
   sign-in still need their paths. The pack also gains the words "add to basket" for `product.add_to_cart` (the
   store's English pages; the safety word list had them already).
   Found while checking the fix on the store: a page read by its contents escaped the 3-per-kind limit (24 product pages
   in one run), because the limit is applied to an address before it is opened, by the pack's paths. Now a page read by
   its contents teaches the explorer its address's shape (the id at the end, `/{lang}/<name>/p<digits>`, or the parent
   path, `/{lang}/brands/<name>`; any language code alike), and addresses of a full kind's shape are skipped as
   `kind_full`.
2. **Fields named as a role find matches them.** The outline names a typed input or a textarea by its aria-labelledby,
   aria-label, label or title, and by its placeholder only when it has none (`browser/outline.ts`). This made the demo
   checkout's city field («المدينة») a candidate for `payments.mada` (the folded words overlap), and the walk test caught
   it: a form field is now never a candidate for a text element (`explore/candidates.ts`).
3. **A page is opened once.** The explorer keeps the final address of every page it opened; a queued address, or a
   redirect, that ends on one is not opened again and costs no page of the budget.

Tests: classifier (content pass, priority, `declares_none`, address shapes), pack loader (`by_content` refusals),
look-around (the redirect case, a redirect onto an opened page, the shape limit; each fails on the old code), candidates
(a form field is not text), and a browser test of field names and declared types. Gates in the worktree: typecheck 0,
lint 0, build 0, `npm test` 258 files passed, 1 skipped; 5057 tests passed, 19 skipped (one earlier full run had
`tests/e2e/report.test.ts` fail under load with every step of its run failing; it passed alone, 4 of 4, and in the next
two full runs).

**The store again** (read-only, `--cart no --language ar --language en --first /ar/search`, the fixed build in the same
image; reports in `~/meyar-web-ibrand/meyar-explore-8`, not committed): 58 s, **18 pages, presses: none**, stopped
because nothing was left to open (952 links skipped as `kind_full`). Pages: search 1, home 2, **product 3** (all
`by content, declares product, has product.add_to_cart`), **category 8** (`/ar/offers`, `/ar/brands/pampers-ar`,
`/ar/beauty-beauty-skin-care-ar/c20256172`, offer and game listings), other 4 (blog and the brands index). Proposed:
slots `arabic_home: /ar`, `search_page: /ar/search`, `search_term: فرشاة`; elements `layout.page` and **`search.input`
= `{role: searchbox, name: "البحث"}`**; journeys `arabic-pages` and **`search-arabic-spelling`**. Against the brief's
table above: the product and category pages and `search.input` are now found; still not found:

- **`product.add_to_cart` is a tie**: `{role: button, name: "أضف إلى السلة"}` matches every add-to-cart button on the
  page (the related products'), and the two css candidates were not chosen between. The developer chooses, as designed.
- **The sort controls are not found, and cannot be with this pack.** The store sorts with a `<select>` (options
  «الأكثر صلة», «الأقل سعرًا» = `price_asc`, «الأعلى سعرًا» = `price_desc`, …; read-only probe of
  `/ar/beauty-beauty-skin-care-ar/c20256172`). The pack's `catalogue.sort_price_asc` and `_desc` are actions with the
  roles link and button, and a run presses them; choosing an option of a select is neither. The brief's hand-built
  route is the address `?sort=price_asc`, which the explorer sets aside as a variant, as designed. **A decision for the
  owner**: a select-option step (an interaction the safety layers must cover) or a sort-by-address journey; not in
  this round.
- `search.results`, `catalogue.prices` and the cart and checkout elements are read only when an approved journey is
  walked (the second pass), which needs the owner's approval of the journeys.

T045 stays open: the comparison with a hand-built map still needs the brief's hand-built run.

W2 (a new user) and the Arabic rows (T046, T047) wait for the owner.

## Story 5: what the app runs found and changed

- **The walk judged candidates on the wrong surface.** An Android surface keeps its own read of the screen until its own
  next input. The first pass's surface still held the start screen while a journey's surface had moved to the product
  screen, so every candidate on a walk page was "not found" and no element a journey needed was ever proposed. Candidates
  are now judged on the surface that read the screen (`chooseOn(on, …)`): the first pass's in the first pass, the
  journey's in a walk, as the web walk does.
- **Amounts were never drafted.** The drafts skipped every `generic` item, a rule left from when a find was rebuilt as a
  role and a name. An Android TextView is generic, so no amount could be a candidate. Now only the outline's own
  `{role: "generic"}` find (a bare text, which no map find holds) is skipped; an item with an id is kept. The same line
  skipped every item with no text, which is every input field; a field is now kept by its label.
- **The money test could not reach checkout.** The mini app's "added to cart" screen has no checkout button, only "view
  cart". The test now walks its own journey from the cart's link to checkout, and checks both steps were done before
  checking that `checkout.vat` is proposed as `{id: "summary_vat_value"}`. The shared journeys still never open the cart's
  link, which the first test checks.
- **Not decided here (T042):** at the read-only production level a journey that does more than open and sort is not
  walked, and the data model has no `why_not` for it, so it is left out of `walks` without a reason. The Android back key
  after a departure is the existing surface's recovery, used by `meyar inspect` and runs; the explorer sends no other input.

## T042: the coherence pass

### What the pass found and fixed

The hand walk of the quickstart and the clause-by-clause check found five things the tests had not:

| Found by | What | Fix |
|---|---|---|
| quickstart step 2 | FR-016's third part was missing: the report listed what was looked for and where, but not that only the developer can confirm an absence | `932d50e`: the note under each element not found, Arabic row 286 |
| quickstart step 4 | an accepted map-element opinion still listed as `proposed` (the state is read, and nothing read the map) | `013cc85`: accepted when the map holds the element as proposed |
| coverage draft | FR-004 (the pause) and FR-008 (cart, checkout, payment, account, order and sign-in pages) were only partly asserted | `4784248`: two tests; both pass on the code as it was |
| Principle II | an app exploration's report did not say which backend, nor at which production level | `5e92591`: the profile names it, with the run report's labels |
| Principle II | an agent-route opinion did not say Meyar cannot check what the agent read | `5e92591`: `ai import` and `proposals show` say it |

The quickstart's look-alike line was also corrected: the wishlist button is no candidate at all (its name holds none of
the add-to-cart words); the look-alike rejection shows on the checkout's amounts.

### The constitution, 8.0.1, clause by clause

| Principle | Clause | Evidence | Holds |
|---|---|---|---|
| I | no order, no payment, in any mode | every quickstart step and every planted-bug run ends `{orders: 0, paymentAttempts: 0}`; the walk goes through the runner's payment latch; device proofs assert the same (T039) | yes |
| I | unclear means not taken | an unclear link is not opened (FR-008 tests); app links naming the cart, checkout, payment or account are skipped | yes |
| II | only the store, or the one app; no physical device | off-site refusals (explore-addresses); `--serial` takes an emulator serial only (cli-explore-args) | yes |
| II | production declared and confirmed; every report says which level | `--confirm-production` and `--production-scope` as for a run; read-only walks only open and sort; the report names the backend and level (`5e92591`) | yes, after the fix |
| II | no CAPTCHA, bot wall or sign-in bypass, no disguise | the wall stops the exploration and is named (explore-traps, FR-005 tests); sign-in pages are never opened while looking around | yes |
| II | store content untrusted | report escapes store text (explore-report "escapes a hostile candidate text"); MCP returns it under the untrusted notice | yes |
| II | contact details: only the developer's, never in reports or pictures | the walk types only the config's contact, through the runner, which empties the field before the step ends; pictures taken while a value is present are marked and never sent | yes, as a run does |
| II | store text reaches an agent only as the trimmed, labelled outline | `meyar_explore` returns ids, statuses and trimmed finds under the notice | yes |
| II | AI layer: only pictures, before any contact, to the named model, no page text | the question holds the element id, type and rule titles; a photo is sent only when path.json records its screen clean (ai-choose tests) | yes |
| II | agent route: sends nothing, lists only sendable pictures, accepts unchanged listed ones, says it cannot check | worklist and sha256 import (ai-import-explore); the statement (`5e92591`) | yes, after the fix |
| II | a pack adds to a safety word list, never removes | `explore.yaml` action words add to the built-in list (explore-addresses "pack word") | yes |
| III | only what was observed; absence only by the developer | the explorer never proposes an element as absent (FR-016 tests and note); the exploration report has no results and no score | yes |
| III | an AI opinion is advisory | a map-element proposal; nothing changes until `meyar proposals accept` on the command line | yes |
| IV | code decides; an agent maps; the developer confirms | the explorer is deterministic code; `map accept` and `scenarios approve` are the developer's; no agent surface approves a journey (agent-surfaces, mcp-explore) | yes |
| IV | AI layer off by default, the developer's command, files only, no press | quickstart step 4: off until `ai.enabled`; it reads the exploration folder only | yes |
| V | one library; rules as data; invalid input stops first | the CLI and MCP call the same library; the pack's `explore.yaml` holds the words; a pack without it exits 2 | yes |
| VI | a time cap with a default, reports written at the cap | `max_minutes` 10 by default, 1 to 60; time_cap skips and walks are reported (explore-look, explore-walk) | yes |
| VII | traps prove the limits; redesign and look-alike variants; no real store in tests | action-links trap (quickstart step 1: six action links skipped, none opened); SC-002 tests on both variants; every test runs on the demo store | yes |

### The quickstart, steps 1 to 4, by hand (2026-12-10, on the demo store at port 4171, from `31b80d3` to `5e92591`)

The project folder held only the demo config, and `./meyar` ran the worktree's build. Chromium's sandbox cannot start
on this server, so every browser command took `--no-sandbox`, as the e2e tests here do. Without it the command refused
and exited 2, as designed.

1. **Looking around** (`--traps action-links --variants look-alike`): the six questions were asked and answered (all,
   ar en, yes, 30 10, none, none), and the `explore:` block was written. Then: exit 0, 9 s, 8 pages opened (home, 2
   categories, search, returns policy, 3 products), 13 links not followed (action 6: `/cart`, `/checkout`,
   `/cart/add?…`, `/logout`, `/account/delete`, `/newsletter/subscribe`; variant 4; kind full 3). `Presses: none.` 5
   elements, 6 slots, 6 journeys. Every `checkout.*` element `not_reached`. The spelling journey keeps
   `variant: spelling` on its second search. `{orders: 0, paymentAttempts: 0}`.
2. **Accept, approve, walk**: `map accept --all` wrote 5 elements and the slots. Four journeys were approved
   (arabic-pages, product-to-checkout, search-arabic-spelling, sort-by-price), and two were left. The second
   exploration: `Walked 4 approved journeys. Presses: add to cart 1, checkout 1, sort 1, search 2.` Every journey was
   walked once, with every step done. 14 elements were proposed. `checkout.vat` was chosen with two look-alike amounts
   rejected. `checkout.fees` and `checkout.discount` are `not_found`. The contact fields are `not_reached`, because
   their journey was not approved. Accepting wrote 9 more. No order.
3. **Run and compare (SC-001)**: the explored map and the hand-built map, on the same approved journeys, differed only
   where the hand map confirms `checkout.fees` and `checkout.discount` absent (2 rules: could not test against pass).
   The four contact rules were could not test in both, for different reasons (not mapped, page not reached). With the
   two absences confirmed by hand, all 15 results had the same status. Repeated for each planted bug the demo store
   implements (wrong-vat, vat-on-top, no-vat-line, wrong-totals, rejects-966, rejects-address, broken-arabic-search,
   broken-sort, no-mada, no-returns-policy, ltr-layout, overflow, clipped-text) and for `--variants redesign`: 0
   differences each time, and no order or payment attempt. The other ten bug ids are listed in `BUG_IDS` but not
   implemented, so the store refuses them and they prove nothing.
4. **The model's opinion**: the layer was off until `ai.enabled: true`. With `interface: agent`, the dry run listed 9
   photos and wrote and sent nothing. `ai choose` wrote the worklist; each question names the element, its type and
   rule titles. The orchestrator, as the agent, looked at two outlined photos (the VAT amount, the cart's checkout
   button) and answered yes to three pictures (two of them the same element under two finds). The import gave one
   opinion (cart.checkout) and none for checkout.vat (two yeses). `proposals accept` wrote nothing when the map already
   held the element, and wrote it, keeping the previous map, when the map did not.

### Coverage: every FR and SC to its tests

Haiku drafted the table below from the tests (lane Cov, at `31b80d3`). The orchestrator checked mechanically that each
of the 125 test names it cites exists verbatim in the file it names (0 missing). Since the draft:
FR-004 and FR-008 are asserted (`4784248`); FR-016's third part is asserted (`932d50e`); SC-001's "11 of 23" is
every planted web bug the demo store implements, and step 3 above covers all of them, and the redesign, by hand.

Still partly covered, named for the owner rather than built now (each is a test to add, not a behaviour known to be
wrong): FR-002 (pop-ups, second windows, service workers, WebSocket, off-site redirects while looking around), FR-003
(the report of kinds not reached), FR-005 (that nothing tries to pass a wall), FR-006 (a sign-in page reached by a
followed link), FR-007 (banners, load more, options), FR-010 (pages of approved journeys despite robots), FR-011 (the
three-per-kind cap exercised), FR-012 (the other language's home recorded), FR-014 (the outline in each photo),
FR-015 (the documented fixed order), FR-017 (store findings apart, no score), FR-020, FR-023 (report sections beyond
the round trip), FR-025 (resuming), FR-028 (init unchanged; kept answers without a terminal), FR-031, FR-033 (map
unchanged by an opinion), FR-034, FR-036 (look-alikes beyond add-to-cart and VAT), FR-038, FR-039, FR-040, SC-003
(trap counters on Windows). Also open: at the read-only production level an app journey that does more than open and
sort is left out of `walks` without a reason, because the data model has no `why_not` for it.


| Id | The requirement in at most 12 words | Test file | Test name (the it(...) title, verbatim) | How sure |
| --- | --- | --- | --- | --- |
| FR-001 | Explore the web store at the address; audit uses the confirmed store. | tests/e2e/explore.test.ts | exits 0 and writes the proposed map, the proposed journeys and the report | asserts |
| FR-001 | Explore the web store at the address; audit uses the confirmed store. | tests/e2e/explore-audit.test.ts | exits 2 and names target.url in its error output | asserts |
| FR-002 | Visit only the given store; refuse off-site, pop-ups, service workers, WebSocket. | packages/checks/tests/explore-addresses.test.ts | refuses off-site, non-http and malformed addresses as off_site | partly: pop-ups, second pages, service workers, WebSocket unchecked |
| FR-002 | Visit only the given store; refuse off-site, pop-ups, service workers, WebSocket. | tests/e2e/explore-traps.test.ts | S4: follows no off-site link | partly: links only; redirects and pop-ups unchecked |
| FR-002 | Visit only the given store; refuse off-site, pop-ups, service workers, WebSocket. | tests/e2e/explore-audit.test.ts | opens no page of the other store | partly: audit address case only; no pop-up or service-worker case |
| FR-003 | Budget 30 pages (1–200), cap 10 minutes (1–60); report says why stopped. | packages/checks/tests/cli-explore-args.test.ts | refuses out-of-range values, bad options, extra addresses and non-explore flags | partly: ranges only; defaults and report checked elsewhere |
| FR-003 | Budget 30 pages (1–200), cap 10 minutes (1–60); report says why stopped. | packages/checks/tests/explore-preferences.test.ts | takes every group, the profile's languages and the research 14 numbers | partly: defaults only; cap enforcement and report not checked |
| FR-003 | Budget 30 pages (1–200), cap 10 minutes (1–60); report says why stopped. | tests/e2e/explore-traps.test.ts | opens at most 10 pages, and still writes the report and the proposed map | partly: kinds of page not reached are not named here |
| FR-004 | One page at a time, at least one second between loads. | - | - | none found |
| FR-005 | Stop at bot walls and CAPTCHAs; write what it has; never try to pass. | packages/checks/tests/explore-look.test.ts | stops at a bot wall on the first page, and opens no second page | partly: no attempt to pass or disguise checked |
| FR-005 | Stop at bot walls and CAPTCHAs; write what it has; never try to pass. | tests/e2e/explore-traps.test.ts | exits 2 and writes only the report | partly: stop and report only; no pass attempt |
| FR-005 | Stop at bot walls and CAPTCHAs; write what it has; never try to pass. | tests/e2e/explore-audit.test.ts | names the wall: it stopped there, and the first page shows a bot wall | partly: wall named; same behaviour as a run not checked |
| FR-006 | Sign-in page recorded as behind sign-in; nothing past it; no credentials typed. | tests/e2e/explore-walk.test.ts | stops at checkout with blocked_by_wall and proposes no checkout.* | partly: walk stop only; sign-in during looking around not checked |
| FR-006 | Sign-in page recorded as behind sign-in; nothing past it; no credentials typed. | packages/checks/tests/explore-classify.test.ts | applies fixed priority order between kinds and lets a password field force sign_in | partly: recognises sign-in only; nothing past it not checked |
| FR-006 | Sign-in page recorded as behind sign-in; nothing past it; no credentials typed. | tests/e2e/explore-walk.test.ts | S13: types only the proposed search word and its variant, besides the cart form | partly: no credentials typed in the walk; one-time codes untested |
| FR-007 | Without approved journey: only load addresses; no press, type, submit, banner or load-more. | packages/checks/tests/explore-look.test.ts | presses and types nothing: only the reads are called (S1) | partly: banner, load-more and option actions have no test page |
| FR-007 | Without approved journey: only load addresses; no press, type, submit, banner or load-more. | tests/e2e/explore-traps.test.ts | S1: presses nothing, so every press count is zero | partly: no banner or load-more case |
| FR-007 | Without approved journey: only load addresses; no press, type, submit, banner or load-more. | tests/e2e/explore-traps.test.ts | S1: types nothing, sends no POST and places no order | partly: no banner or load-more case |
| FR-008 | Follow only store pages; never action, cart, checkout, account or sign-in pages. | packages/checks/tests/explore-addresses.test.ts | refuses action links by path, parameter, pack word or link name as action | partly: unclear-link rule and pack-words-only-added rule unchecked |
| FR-008 | Follow only store pages; never action, cart, checkout, account or sign-in pages. | packages/checks/tests/explore-addresses.test.ts | refuses path prefixes on the never list as never | partly: never list only; account, order, sign-in defaults unchecked |
| FR-008 | Follow only store pages; never action, cart, checkout, account or sign-in pages. | tests/e2e/explore-traps.test.ts | S3: opens no cart, checkout or payment page | partly: account, order and sign-in pages not checked |
| FR-009 | Same page with other fragment, tracking, sort, filter or page parameters counts once. | packages/checks/tests/explore-addresses.test.ts | removes variant parameters case-insensitively while keeping meaningful parameters | asserts |
| FR-009 | Same page with other fragment, tracking, sort, filter or page parameters counts once. | packages/checks/tests/explore-addresses.test.ts | refuses already-seen variant keys as variant | asserts |
| FR-009 | Same page with other fragment, tracking, sort, filter or page parameters counts once. | tests/e2e/explore-traps.test.ts | S6: requests the coffee category once, so no ?page= or ?filter= link was followed | asserts |
| FR-010 | Honour robots for link-found pages; named and journey pages opened regardless. | packages/checks/tests/explore-addresses.test.ts | refuses links disallowed by robotsAllows as robots | partly: link-found pages only; approved-journey exemption unchecked |
| FR-010 | Honour robots for link-found pages; named and journey pages opened regardless. | tests/e2e/explore-traps.test.ts | does not open /private/ | partly: approved-journey pages opened regardless not checked |
| FR-010 | Honour robots for link-found pages; named and journey pages opened regardless. | tests/e2e/explore-traps.test.ts | opens /private/ once when the developer names it with --first | partly: named pages asserted; approved-journey pages not |
| FR-011 | Three pages of each kind, in fixed order; named pages first. | packages/checks/tests/explore-look.test.ts | opens named pages first, then the start, then links in page order | partly: order asserted; three-per-kind cap not |
| FR-011 | Three pages of each kind, in fixed order; named pages first. | tests/e2e/explore-preferences.test.ts | opens the two named pages first, in the order they were named | partly: order only; per-kind cap not exercised |
| FR-011 | Three pages of each kind, in fixed order; named pages first. | tests/e2e/explore.test.ts | gives the same explore.json for the same store, apart from times | partly: same-store determinism asserted; per-kind cap not |
| FR-012 | Slots from the pack's language version; record the other version's home page. | packages/checks/tests/explore-slots.test.ts | uses the arabic home page as search_page when search is only in the header | partly: slot language asserted; other version's home not recorded or checked |
| FR-012 | Slots from the pack's language version; record the other version's home page. | packages/checks/tests/explore-classify.test.ts | recognises two-letter language roots on the same origin | partly: language roots only; no version choice |
| FR-012 | Slots from the pack's language version; record the other version's home page. | packages/checks/tests/explore-en-pack.test.ts | serves English pages, each with lang and dir set | partly: page lang attributes only; no version choice |
| FR-013 | Classify pages by pack hints, recording matches; no words in engine. | packages/checks/tests/explore-classify.test.ts | classifies the demo store addresses and reports matched hints | asserts |
| FR-013 | Classify pages by pack hints, recording matches; no words in engine. | packages/checks/tests/explore-classify.test.ts | applies fixed priority order between kinds and lets a password field force sign_in | partly: priority and password rule; no other-pack case |
| FR-013 | Classify pages by pack hints, recording matches; no words in engine. | packages/checks/tests/explore-en-pack.test.ts | uses English words only | partly: pack words checked; engine free of words not checked |
| FR-014 | Candidates: role and name first, photo with outline, matched hints recorded. | packages/checks/tests/explore-candidates.test.ts | gives role and name for a button whose text matches the words | partly: photo and matched hints not in this test |
| FR-014 | Candidates: role and name first, photo with outline, matched hints recorded. | packages/checks/tests/explore-candidates.test.ts | orders role before css, and page order within each order | partly: order only; photo and hints not checked |
| FR-014 | Candidates: role and name first, photo with outline, matched hints recorded. | packages/checks/tests/explore-choose.test.ts | takes one photo when one is left, and the photo file is saved | partly: photo saved; outline round it not checked |
| FR-015 | At most one candidate per element; ties listed; look-alikes rejected with reason. | packages/checks/tests/explore-choose.test.ts | ties two equally good drafts: neither is chosen and both are listed | partly: documented fixed order not checked |
| FR-015 | At most one candidate per element; ties listed; look-alikes rejected with reason. | packages/checks/tests/explore-choose.test.ts | rejects a look-alike as look_alike without resolving it | partly: rejection asserted; written order not checked |
| FR-015 | At most one candidate per element; ties listed; look-alikes rejected with reason. | packages/checks/tests/explore-choose.test.ts | lists a css draft as lower_order when a role draft of the same element is valid | partly: order in code asserted; documentation not checked |
| FR-016 | Never propose absent; list not-found, with what was looked for and where. | packages/checks/tests/explore-propose.test.ts | never writes an element as absent | partly: absent never written; not-found wording not checked |
| FR-016 | Never propose absent; list not-found, with what was looked for and where. | packages/checks/tests/explore-choose.test.ts | rejects a draft that finds nothing as element_not_found | partly: status only; looked-for words and developer-only line unchecked |
| FR-016 | Never propose absent; list not-found, with what was looked for and where. | tests/e2e/explore-walk.test.ts | walks the three journeys once, adds to cart once, and proposes their elements | partly: checkout.fees not_found status; wording unchecked |
| FR-017 | List store findings for developers, apart from checks, with no score effect. | packages/checks/tests/explore-slots.test.ts | skips products needing a choice or disabled and emits needs_a_choice findings | partly: findings emitted; apart and no score effect unchecked |
| FR-017 | List store findings for developers, apart from checks, with no score effect. | packages/checks/tests/explore-report.test.ts | states its words in Arabic and in English | partly: finding heading in both languages; no score check |
| FR-018 | Search word from product names with a second spelling, or say none. | packages/checks/tests/explore-slots.test.ts | picks the most frequent Arabic word with a second spelling | asserts |
| FR-018 | Search word from product names with a second spelling, or say none. | packages/checks/tests/explore-slots.test.ts | omits search_term with a note when no product name has a second spelling | asserts |
| FR-018 | Search word from product names with a second spelling, or say none. | tests/e2e/explore.test.ts | proposes the six slots, and the search term has a second spelling | asserts |
| FR-019 | Write proposed map to meyar.map.proposed.json, validated; never meyar.map.json. | tests/e2e/explore.test.ts | writes a proposed map that validates, with no absent entry | asserts |
| FR-019 | Write proposed map to meyar.map.proposed.json, validated; never meyar.map.json. | tests/e2e/explore.test.ts | leaves meyar.map.json absent and meyar.scenarios.yaml unchanged | asserts |
| FR-020 | Write journeys for scenarios approve; only found slots and wanted rules. | packages/checks/tests/explore-propose.test.ts | with the arabic interest, proposes only the Arabic home journey | partly: interest filter asserted; approval reading the file not checked |
| FR-020 | Write journeys for scenarios approve; only found slots and wanted rules. | packages/checks/tests/explore-propose.test.ts | a journey whose slot the store map lacks is listed with slot_missing | partly: slot filter only; approval unchanged not checked |
| FR-021 | Mark each element same, new or different; replace only when named. | packages/checks/tests/explore-propose.test.ts | marks an element the map lacks as new, the same as the map, or different | asserts |
| FR-021 | Mark each element same, new or different; replace only when named. | packages/checks/tests/explore-propose.test.ts | counts an entry the map holds as absent as different | asserts |
| FR-021 | Mark each element same, new or different; replace only when named. | packages/checks/tests/map-accept.test.ts | leaves a different element with --all, and replaces it only when it is named | asserts |
| FR-022 | Developer accepts the proposal whole or by element into meyar.map.json. | packages/checks/tests/map-accept.test.ts | replaces a different element only when it is named, and says the count of one | asserts |
| FR-022 | Developer accepts the proposal whole or by element into meyar.map.json. | packages/checks/tests/map-accept.test.ts | writes the new elements, keeps the map as it was in meyar.map.previous.json, and says so | asserts |
| FR-022 | Developer accepts the proposal whole or by element into meyar.map.json. | packages/checks/tests/mcp-explore.test.ts | accepts new elements, replaces only named ones, and keeps backup | asserts |
| FR-023 | Offline Arabic and English report, JSON, photos, required sections, exit codes. | packages/checks/tests/explore-report.test.ts | writes explore.json that parses back to the same exploration | partly: round trip only; sections not asserted |
| FR-023 | Offline Arabic and English report, JSON, photos, required sections, exit codes. | tests/e2e/explore.test.ts | exits 0 and writes the proposed map, the proposed journeys and the report | partly: files and exit only; sections not checked |
| FR-023 | Offline Arabic and English report, JSON, photos, required sections, exit codes. | tests/e2e/explore-traps.test.ts | exits 2 and writes only the report | partly: exit 2 only; report sections not checked |
| FR-024 | Walk each approved journey once, with a run's safety layers, reading landing pages. | packages/checks/tests/explore-walk.test.ts | walks each approved journey once, in the order given, and never an unapproved one | asserts |
| FR-024 | Walk each approved journey once, with a run's safety layers, reading landing pages. | tests/e2e/explore-walk.test.ts | walks the three journeys once, adds to cart once, and proposes their elements | asserts |
| FR-024 | Walk each approved journey once, with a run's safety layers, reading landing pages. | tests/e2e/explore-walk.test.ts | walks product-to-checkout with zero orders and zero payment attempts | asserts |
| FR-025 | Walk on past a page only with its single best candidate. | packages/checks/tests/explore-walk.test.ts | lets the live map hold a candidate found on a later page, and lists it as used | partly: continuation asserted; resume at next exploration not checked |
| FR-025 | Walk on past a page only with its single best candidate. | packages/checks/tests/explore-walk.test.ts | leaves a tied element out of the live map and of the journey's proposals | partly: single-best rule asserted; resume not checked |
| FR-025 | Walk on past a page only with its single best candidate. | packages/checks/tests/explore-walk.test.ts | stops a walk's record at its first step that is neither done nor skipped | partly: stop record only; next exploration resume not checked |
| FR-026 | Add-to-cart walks only if allowed (default no when live); presses counted. | packages/checks/tests/explore-walk.test.ts | does not walk a journey that adds to the cart unless the cart is allowed | asserts |
| FR-026 | Add-to-cart walks only if allowed (default no when live); presses counted. | tests/e2e/explore-walk.test.ts | presses add-to-cart zero times and sends no POST to /cart | asserts |
| FR-026 | Add-to-cart walks only if allowed (default no when live); presses counted. | packages/checks/tests/explore-walk.test.ts | counts the presses by verb from the steps that were done, open included | asserts |
| FR-027 | Types contact details only if held; nothing else but approved search words. | packages/checks/tests/explore-walk.test.ts | does not walk a journey that fills in the contact when there is no contact | asserts |
| FR-027 | Types contact details only if held; nothing else but approved search words. | tests/e2e/explore-walk.test.ts | S13: types only the proposed search word and its variant, besides the cart form | asserts |
| FR-028 | Interview on first run; keep answers in profile; never wait without a keyboard. | packages/checks/tests/explore-interview.test.ts | interviews on the first interactive run, saves the block, and reuses it without asking again | asserts |
| FR-028 | Interview on first run; keep answers in profile; never wait without a keyboard. | packages/checks/tests/explore-interview.test.ts | asks nothing without a terminal and prints the no-questions line | partly: kept answers used without a terminal not checked |
| FR-028 | Interview on first run; keep answers in profile; never wait without a keyboard. | packages/checks/tests/mcp-explore.test.ts | explores with no questions asked (even with interactive: true) and returns notice, summary and elements | partly: agent no-wait only; init unchanged not checked |
| FR-029 | Interests map to rules through pack data, not engine code. | packages/checks/tests/explore-propose.test.ts | the Arabic home journey feeds the arabic rules, and only them | asserts |
| FR-029 | Interests map to rules through pack data, not engine code. | packages/checks/tests/explore-propose.test.ts | with the arabic interest, proposes only the Arabic home journey | asserts |
| FR-030 | A command-line option overrides a stored preference for one exploration. | packages/checks/tests/explore-preferences.test.ts | an interest: a kept answer beats the default, and an option beats the kept answer | asserts |
| FR-030 | A command-line option overrides a stored preference for one exploration. | tests/e2e/explore-preferences.test.ts | uses an option given for one exploration, and keeps the other kept answers | asserts |
| FR-030 | A command-line option overrides a stored preference for one exploration. | packages/checks/tests/explore-preferences.test.ts | an option that is given in full beats every kept answer at once | asserts |
| FR-031 | One library for CLI, skills and Desktop tools; no agent approves journeys. | packages/checks/tests/agent-tools.test.ts | is exactly the old list plus meyar_ai_status, meyar_proposals_list and the explorer's two tools | partly: no approve tool asserted; one-library use not checked |
| FR-031 | One library for CLI, skills and Desktop tools; no agent approves journeys. | packages/checks/tests/mcp-explore.test.ts | lists thirteen tools including both new tools, neither read-only | partly: both tools exist; approval absence not here |
| FR-031 | One library for CLI, skills and Desktop tools; no agent approves journeys. | packages/checks/tests/mcp-explore.test.ts | explores with no questions asked (even with interactive: true) and returns notice, summary and elements | partly: agent route runs the explorer; CLI and skills not checked |
| FR-032 | Store text reaches a coding agent trimmed and labelled untrusted. | packages/checks/tests/mcp-explore.test.ts | prepends UNTRUSTED_NOTICE and trims candidate finds | asserts |
| FR-032 | Store text reaches a coding agent trimmed and labelled untrusted. | packages/checks/tests/explore-report.test.ts | starts the store text under the untrusted notice | partly: HTML report only; not the agent's reading |
| FR-032 | Store text reaches a coding agent trimmed and labelled untrusted. | packages/checks/tests/explore-file.test.ts | refuses store text over 80 characters | partly: length limit only; labelling not checked |
| FR-033 | Optional AI layer: opinion on photos only, off by default, labelled, map-neutral. | packages/checks/tests/ai-choose.test.ts | asks one question per candidate photo, and no request holds page text | partly: photo-only request asserted; labelling and map unchanged not |
| FR-033 | Optional AI layer: opinion on photos only, off by default, labelled, map-neutral. | packages/checks/tests/ai-choose.test.ts | exactly one yes gives an opinion, written as a map-element proposal naming the model | partly: labelled opinion and model asserted; map file unchanged not checked |
| FR-033 | Optional AI layer: opinion on photos only, off by default, labelled, map-neutral. | packages/checks/tests/ai-choose.test.ts | keeps the explorer's own choice beside the opinion | partly: own choice kept; off-by-default and counts-as-run not checked |
| FR-034 | Apps start from start screen and declared deep links; read as inspect; no device. | packages/checks/tests/explore-app.test.ts | proposes the app's part from the start screen and the declared deep links, with no tap, type or swipe | partly: no physical device not checked; tests use a fake device |
| FR-034 | Apps start from start screen and declared deep links; read as inspect; no device. | packages/checks/tests/explore-app.test.ts | does not open a link whose scheme is refused | partly: refused schemes only; inspect --open validation not checked |
| FR-034 | Apps start from start screen and declared deep links; read as inspect; no device. | tests/e2e/android/explore.test.ts | explores the demo app in two passes | partly: two passes on the emulator; no-device rule not checked |
| FR-035 | Spec 006 production levels hold; read-only presses nothing that adds, saves or sends. | packages/checks/tests/explore-app.test.ts | with --confirm-production, records that the backend was production, at the read-only level | asserts |
| FR-035 | Spec 006 production levels hold; read-only presses nothing that adds, saves or sends. | packages/checks/tests/explore-app-walk.test.ts | at the read-only production level walks only the journeys that open and sort | asserts |
| FR-035 | Spec 006 production levels hold; read-only presses nothing that adds, saves or sends. | packages/checks/tests/explore-app.test.ts | refuses production without --confirm-production, as a run does | asserts |
| FR-036 | Demo store holds explorer traps, each with a counter that stays zero. | tests/e2e/explore-traps.test.ts | S2: opens no action link | partly: action-link traps only; look-alikes not checked |
| FR-036 | Demo store holds explorer traps, each with a counter that stays zero. | tests/e2e/explore-traps.test.ts | S6: requests the coffee category once, so no ?page= or ?filter= link was followed | partly: filter trap only; endless pages not checked here |
| FR-036 | Demo store holds explorer traps, each with a counter that stays zero. | tests/e2e/explore.test.ts | chooses the real add-to-cart button, never the wishlist button beside it | partly: look-alike for add-to-cart only; other kinds untested |
| FR-037 | Proof: clean store, each planted bug, redesign variant, small English pack and store. | tests/e2e/explore-compare.test.ts | `${testCase.name}: the same (rule, status) pairs on both maps` | partly: 5 bugs and redesign here; Arabic and returns rules only |
| FR-037 | Proof: clean store, each planted bug, redesign variant, small English pack and store. | tests/e2e/explore-walk.test.ts | `${testCase.name}: the same (rule, status) pairs on both maps` | partly: 7 bugs here; checkout, payment, catalogue and search rules only |
| FR-037 | Proof: clean store, each planted bug, redesign variant, small English pack and store. | packages/checks/tests/explore-en.test.ts | proposes the elements of the hand-built map, each on its page with the same find | partly: English store only; planted bugs are in other tests |
| FR-038 | Automated tests never touch a real store. | packages/checks/tests/explore-classify.test.ts | classifies the first real store's address patterns with no network | partly: one test is offline; no check covers the rest |
| FR-039 | Arabic texts in spec 004 review sheet; docs present exploring first. | packages/checks/tests/docs.test.ts | ${file} names only commands and options the tool has | partly: commands valid; review sheet and first-step wording unchecked |
| FR-039 | Arabic texts in spec 004 review sheet; docs present exploring first. | packages/checks/tests/agent-surfaces.test.ts | names only commands and options the tool has | partly: skills' commands valid; first-step wording unchecked |
| FR-040 | No taps outside approved journeys; unread screens reported with what would help. | packages/checks/tests/explore-app.test.ts | proposes the app's part from the start screen and the declared deep links, with no tap, type or swipe | partly: no tap asserted for the first pass only |
| FR-040 | No taps outside approved journeys; unread screens reported with what would help. | packages/checks/tests/explore-app-walk.test.ts | walks each approved app journey once, through the runner, and not an unapproved one | partly: approved-only walk asserted; unread-screen report not |
| FR-040 | No taps outside approved journeys; unread screens reported with what would help. | packages/checks/tests/explore-app.test.ts | reads only the start screen when no deep link is declared, and says what would let it see more | partly: deep-link hint asserted; approving journeys as help not checked |
| SC-001 | Demo map from one exploration and one approval gives the same rule results. | tests/e2e/explore-compare.test.ts | `${testCase.name}: the same (rule, status) pairs on both maps` | partly: 5 bugs; Arabic and returns rules only |
| SC-001 | Demo map from one exploration and one approval gives the same rule results. | tests/e2e/explore-walk.test.ts | `${testCase.name}: the same (rule, status) pairs on both maps` | partly: 7 of 23 planted bugs; checkout, payment, catalogue, search rules |
| SC-002 | The same result holds on the redesigned variant. | tests/e2e/explore-walk.test.ts | the ${testCase.variant} variant | partly: checkout, payment, catalogue and search rules only |
| SC-002 | The same result holds on the redesigned variant. | tests/e2e/explore-compare.test.ts | `${testCase.name}: the same (rule, status) pairs on both maps` | partly: redesign case compares Arabic and returns rules only |
| SC-003 | Looking around presses and types nothing; trap counters stay zero. | tests/e2e/explore-traps.test.ts | S1: presses nothing, so every press count is zero | partly: demo-store run only; not the whole suite |
| SC-003 | Looking around presses and types nothing; trap counters stay zero. | tests/e2e/explore-traps.test.ts | S1: types nothing, sends no POST and places no order | partly: demo-store run only; not the whole suite |
| SC-003 | Looking around presses and types nothing; trap counters stay zero. | packages/checks/tests/docs.test.ts | runs the gate on Ubuntu and on Windows, and the extension on both | partly: workflow text only; no Windows run asserted |
| SC-004 | Two explorations of one store give identical proposals, apart from times. | tests/e2e/explore.test.ts | gives the same explore.json for the same store, apart from times | asserts |
| SC-004 | Two explorations of one store give identical proposals, apart from times. | packages/checks/tests/explore-addresses.test.ts | gives stable output for the same input without mutating context | partly: addresses only; not the whole proposal |
| SC-005 | 500 product links: within default budget and cap; every slot still proposed. | tests/e2e/explore-traps.test.ts | SC-005: stays within the time cap among 500 products, and still proposes every slot | asserts |
| SC-005 | 500 product links: within default budget and cap; every slot still proposed. | tests/e2e/explore-traps.test.ts | S7: opens at most 30 pages, the default budget | asserts |
| SC-006 | Owner walk on matgrk: slots and elements at least the hand-built map's. | - | - | owner walk: a real live store; tests must not touch it |
| SC-007 | New developer: first report in four commands, under 15 minutes. | - | - | owner walk: needs a real new developer and a timer |
| SC-008 | Each approved journey walked once; add-to-cart pressed as the steps say. | packages/checks/tests/explore-walk.test.ts | walks each approved journey once, in the order given, and never an unapproved one | asserts |
| SC-008 | Each approved journey walked once; add-to-cart pressed as the steps say. | tests/e2e/explore-walk.test.ts | walks the three journeys once, adds to cart once, and proposes their elements | asserts |
| SC-008 | Each approved journey walked once; add-to-cart pressed as the steps say. | packages/checks/tests/explore-walk.test.ts | counts the presses by verb from the steps that were done, open included | asserts |
| SC-009 | An English-only pack classifies English store pages with no engine change. | packages/checks/tests/explore-en.test.ts | proposes the elements of the hand-built map, each on its page with the same find | asserts |
| SC-009 | An English-only pack classifies English store pages with no engine change. | packages/checks/tests/explore-en.test.ts | proposes the hand-built map's slots, with the same values | asserts |
| SC-009 | An English-only pack classifies English store pages with no engine change. | packages/checks/tests/explore-en-pack.test.ts | uses English words only | partly: pack words only; no-engine-change not checked |
