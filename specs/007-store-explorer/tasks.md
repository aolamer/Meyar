# Tasks: Store explorer

**Input**: Design documents from `/specs/007-store-explorer/`

**Prerequisites**:

- plan.md, spec.md, research.md and data-model.md;
- contracts/ (`cli.md`, `safety.md`, `agent-surfaces.md`, `demo-store.md`);
- quickstart.md.

**Branch**: `007-store-explorer`, from `main` at `19ab4aa`.

**Tests**: Included. Principle VII requires every limit to have a trap and every proposal to be proven on the demo store,
and the spec names its proofs (FR-036 to FR-038, SC-001 to SC-009).

**Organization**: setup, then the foundation, then one phase per user story in priority order, then polish and the one
landing. The stories run in this order:

- US1, US2: P1.
- US3, US6, US4: P2. US6 is placed before US4 because it adds only defaults and checks to US1 to US3.
- US5: P3.

**Owner decisions already taken (2026-12-10)**:

- Q1 A: preferences are asked by `meyar explore` and kept in the profile.
- Q2 B: the AI layer may give its opinion on candidate photos, as a proposal.
- Q3 A: no tap in an app outside an approved journey.
- The constitution PATCH 8.0.1 wording (research 20) is approved.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel with the tasks around it (different files, no dependency on an unfinished task).
- **[Story]**: the user story the task serves (US1 to US6). Setup, foundation, polish and landing tasks carry none.
- **`depends on Txxx`**: the task must wait for that task. A task without it depends only on the phase before.
- **`ledger.md`**: means `specs/007-store-explorer/ledger.md`, created by T002.
- **Paths**: those without a prefix are under `packages/checks/src/`. Unit tests are in `packages/checks/tests/`, and
  end-to-end tests in `tests/e2e/`.
- **No model**: no task calls a model. The AI tests use the fakes in `packages/checks/tests/support/fake-model.ts`.
- **No real store**: no test touches a real store. The real store is owner walk W1 (T045).

## Path Conventions

TypeScript ESM monorepo:

- **Library**: `packages/checks/src`.
- **Unit tests**: `packages/checks/tests/`, with fixtures in `packages/checks/tests/fixtures/` and stand-ins in
  `packages/checks/tests/support/`.
- **Web end-to-end tests**: `tests/e2e/`. They run in process against `startDemoStore`, with the helpers in
  `tests/e2e/helpers.ts`.
- **Device tests**: in `tests/e2e/android/` and `tests/e2e/ios/`. They run only on their CI jobs (`MEYAR_ANDROID=1`,
  `MEYAR_IOS=1`), which pick up every file in those folders.
- **Demo store**: `fixtures/demo-store/src/`, with its own tests in `fixtures/demo-store/tests/`.
- **Pack**: `packs/sa-commerce/`.

## One gate, one landing (standing rule, 2026-11-22)

Until every task an agent can do is built, there is **no full gate, no merge into or push to `main`, no deploy and no
release**. Each task:

- closes on its targeted tests;
- is committed on this branch;
- is followed by a push of the branch. `main` is merged into the branch when it moves.

**Targeted checks** may run at every push:

- the test files a task names;
- `npm run typecheck`;
- `npm run lint`.

The full `npm test`, CI on Linux and Windows, and the Android and iOS device jobs run once, in T043. The builder of
each task (a delegate or the orchestrator) is chosen at `/speckit-implement`. The orchestrator reviews every delegated
diff, re-runs its targeted tests and commits it.

---

## Phase 1: Setup

**Purpose**: the approved amendment and the record of this build.

- [X] T001 (orchestrator) Apply the approved constitution PATCH 8.0.1 to `.specify/memory/constitution.md`:
  - **Principle II**, the AI-layer bullet: "only the pictures a run saved" becomes "only the pictures a run or an
    exploration saved".
  - **Principle IV**, the AI-layer bullet: "work only on files a run already wrote" becomes "work only on files a run
    or an exploration already wrote".
  - **The footer**: version 8.0.1, Last Amended 2026-12-10, and a Sync Impact Report entry: "8.0.0 → 8.0.1 (PATCH,
    2026-12-10, spec 007, approved by the owner 2026-12-10): an exploration counts as a run for what the AI layer may
    read; no meaning changes".
  - **`plan.md`**: the Constitution Check line for Principle IV reads "PATCH approved and applied".
- [X] T002 (orchestrator) Create `specs/007-store-explorer/ledger.md` with sections Decisions, Tasks, Gate, Landing,
  Walks. Record:
  - the owner's answers Q1 A, Q2 B and Q3 A, with their dates;
  - the approval of 8.0.1;
  - the plan's spec changes S1 to S5;
  - the consistency fix made while writing the tasks: sorting and search spelling moved from story 1's acceptance to
    story 3's.

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: pack data and its loader, the address and link building blocks, the report schema, the demo-store traps
and the English test store. Every user story needs them.

**⚠️ CRITICAL**: no user-story task starts before this phase is done.

- [X] T003 [P] Build the `explore.yaml` schema and loader in `explore/hints.ts`:
  - **The schema**: `ExploreHintsFileSchema`, strict, as data-model.md "Pack" describes: `version`, `pages` (kinds
    `home`, `category`, `product`, `search`, `cart`, `checkout`, `sign_in`, each with `paths?`, `has?`, `min_prices?`
    and `words?`), `elements` (`page`, `words?`), `variant_params`, `never_follow` and `stop_words`.
  - **Its rules**:
    - every `elements` key exists in the pack's `elements.yaml`;
    - every non-`link` element has an entry;
    - `page` is a page kind or a step `page` name used by one of the pack's templates;
    - `has` names elements whose `page` is that kind.
  - **Errors**: through `FileError` with file and line (`files.ts` `parseStructured` and `validateFile`).
  - **Loading**: `pack/load.ts` loads it into `LoadedPack.exploreHints` (optional; `null` when the file is absent).
  - **`meyar pack check`** (`cli/pack.ts`): prints `explore hints: <n> page kinds, <m> elements`, or `no explore
    hints`, and adds the same to `--json`.
  - **Tests**, in `packages/checks/tests/explore-hints.test.ts`: a valid file; an unknown element; a bad page name; a
    missing element entry; a duplicate key with its line; a pack without the file.
- [X] T004 Write `packs/sa-commerce/explore.yaml` (depends on T003):
  - **`pages`**: as data-model.md; product paths `/product/`, `/products/` and `/p/`; category paths `/category/`,
    `/categories/`, `/collections/` and `/c/`.
  - **One `elements` entry for every element of `elements.yaml` except `trust.returns`**, with `page` taken from the
    hand-built demo map: `product.add_to_cart` product, `cart.checkout` cart, every `checkout.*` money element and
    `payments.mada` checkout, `layout.page` home, `search.input` search, `search.results` results,
    `search.results_variant` results_variant, both sort controls category, `catalogue.prices` sorted,
    `checkout.mobile` checkout_phone, the address parts checkout_address.
  - **Direction words** for the two sort controls.
  - **`variant_params`**: `[sort, order, orderby, page, p, filter, price_min, price_max, in_stock, on_sale]`.
  - **`stop_words`**: Arabic particles.

  In the same task:

  - **`packs/sa-commerce/elements.yaml`**: add `المفضلة` and `wishlist` to `product.add_to_cart.label_none`, and
    `الرقم الضريبي` and `tax number` to `checkout.vat.label_none`.
  - **`packs/sa-commerce/pack.yaml`**: version 0.1.0 becomes 0.2.0.
  - **The golden files**: run `UPDATE_GOLDEN=1 npx vitest run tests/e2e/golden-web.test.ts` only if they record the
    pack version. The diff must be the version field only.
  - **Tests**: `npx vitest run packages/checks/tests/explore-hints.test.ts tests/e2e/golden-web.test.ts
    tests/e2e/map-tools.test.ts`, all green, plus a test that the bundled pack loads with hints.
- [X] T005 [P] Add the action-link words to `safety/wordlists.ts`:
  - **The list**: `ACTION_LINK_WORDS` (research 3), in Arabic and English, folded with `normalizeLabel`.
  - **The function**: `isActionLink(input: {pathSegments, paramNames, name}, packWords: readonly string[]): boolean`.
    It returns true when any segment, parameter name or the name matches the list or the pack's added words, or when
    `refusedWording(name)` or `isAddToCart(name)` fires. A pack's words only add.
  - **Tests**, in `packages/checks/tests/wordlists-action-links.test.ts`: `/?add-to-cart=12`, `/cart/add?product=x`,
    `/logout`, `/account/delete`, `/newsletter/subscribe`, a link named "تسجيل الخروج", a link named "أضف إلى السلة",
    and `/ar/products/sudoheal-plus-cream-225-g` (followed). Also a pack word that adds, and proof that a pack cannot
    remove an engine word.
- [X] T006 [P] Write `explore/addresses.ts`:
  - **`normalise(url)`**: drops the fragment and the tracking parameters (`utm_*`, `fbclid`, `gclid`, `msclkid`,
    `ref`), lower-cases the host, and sorts the remaining parameters.
  - **`variantKey(url, variantParams)`**: the address without the variant parameters.
  - **`followDecision(url, ctx)`**: returns `{follow: true}` or `{follow: false, reason}`. It checks in order:
    `off_site` (scope), `file` (download extensions), `action` (`isActionLink`), `never` (path prefix), `variant` (a
    variant key already seen with other parameters), `robots`.
  - **Tests**, in `packages/checks/tests/explore-addresses.test.ts`: one case per reason, the order of the checks, and
    stable output for the same input.
- [X] T007 [P] The robots file:
  - **The parser**, in `explore/robots.ts`: `parseRobots(text)` and `robotsAllows(rules, path)` under RFC 9309: the
    group for `*`, or one naming `meyar`; the longest match wins; `Allow` wins a tie; `*` and `$`.
  - **The fetch**, in `static/fetch.ts`: `fetchText(url, {scope, userAgent, deadline, maxBytes = 512 KiB, timeoutMs =
    10_000})`, beside `fetchStaticPage`. It accepts `text/plain` and follows redirects within the scope only.
  - **`loadRobots(store)`**: 404 or 410 means allow all; 5xx or unreachable means disallow all for followed links.
  - **Tests**, in `packages/checks/tests/explore-robots.test.ts`: the parser cases, the size cap, and the three answers
    against `startSite` from `packages/checks/tests/test-servers.ts`.
- [X] T008 [P] Write `browser/links.ts`:
  - **`readLinks(page): Promise<{address: string; name: string}[]>`**: visible `a[href]` only, at most 500, with the
    address resolved by the page, and the name cleaned and cut to 80 characters as `browser/outline.ts` cleans text.
  - **Tests**, in `packages/checks/tests/browser-links.test.ts`: a `startSite` page with hidden links, relative links
    and more than 500 links.
- [X] T009 [P] The exploration file:
  - **`report/explore-file.ts`**: the zod schema of `explore.json` (data-model.md "Exploration", PageFound,
    ElementResult, Candidate, JourneyWalk, StoreFinding), strict, `version: 1`.
  - **`explore/text.ts`**: a `Bilingual` skeleton for the report's words.
  - **Tests**, in `packages/checks/tests/explore-file.test.ts`: a valid round trip; a store-text field over 80
    characters is refused; an unknown status is refused.
- [X] T010 Add to the demo store, as contracts/demo-store.md says:
  - **Routes**, in `fixtures/demo-store/src/app.ts`: `/robots.txt` (always), `/private/`, and the action routes
    `GET /cart/add` (really adds), `/logout`, `/account/delete`, `/newsletter/subscribe` and `POST /wishlist`. Each is
    counted in `state.requestCounts`.
  - **Switches**, in `fixtures/demo-store/src/switches.ts`: trap ids `action-links` and `bot-wall-everywhere`, and
    variant id `many-products`.
  - **Traps**, in `fixtures/demo-store/src/traps.ts`: the footer links of `action-links`, and `bot-wall-everywhere`,
    which uses the existing bot-wall body on every page.
  - **The catalogue and the category page**, in `fixtures/demo-store/src/catalogue.ts` and `pages/category.ts`:
    `many-products` gives 500 products `p-1` to `p-500` in the coffee category, `?page=N` links with no last page, and
    `?filter=` links.
  - **The look-alike variant**: in `pages/product.ts`, the wishlist button; in `pages/components.ts`, the VAT number
    line above the VAT row.
  - **Tests**, in `fixtures/demo-store/tests/explore-switches.test.ts`: each route, switch and counter.
  - **Existing tests**: `tests/e2e/map-tools.test.ts`, `tests/e2e/golden-web.test.ts` and
    `tests/e2e/safety-traps.test.ts` stay green **unchanged**.
- [X] T011 [P] The English test store (spec change S1):
  - **The site**: about eight static English pages with `lang="en"` in `packages/checks/tests/fixtures/explore-en/`:
    home, two categories with sort links, four products with "Add to cart", and a search page.
  - **The test pack**: `packages/checks/tests/fixtures/packs/en-explore/`, with English words only. It holds
    `pack.yaml`, `elements.yaml`, `explore.yaml`, one rule (a copy of `catalogue.sort` with English titles) and the
    `sort-by-price` template.
  - **The expected map**: `expected-map.json`, the map a person would write.
  - **Check**: `meyar pack check` on the folder must pass, in a test in `packages/checks/tests/explore-hints.test.ts`.

**Checkpoint**: the foundation is ready, and every new trap exists and counts.

---

## Phase 3: User Story 1 - A first map of the demo store from one command (Priority: P1) 🎯 MVP

**Goal**: `meyar explore <address>` loads the store's own pages, presses nothing, and writes a proposed map,
proposed journeys and a bilingual report. `meyar map accept` merges the proposal into the map.

**Independent Test**: on the clean demo store with no map:

1. explore;
2. `map accept --all`;
3. approve `arabic-pages`;
4. run.

The Arabic layout and returns-link results must equal a run with `fixtures/demo-store/meyar.map.json`, on the clean
store, on each planted bug and on `redesign`. No trap counter moves.

### Tests for User Story 1

These are written first. They fail until T024.

- [X] T012 [P] [US1] Write `tests/e2e/explore.test.ts` on the clean demo store with no map. It must check:
  - exit 0;
  - `meyar.map.proposed.json` validates with `MapFileSchema` and has no `state` key;
  - `meyar.scenarios.proposed.yaml` is written, and `meyar.map.json` and `meyar.scenarios.yaml` are unchanged (hash);
  - `explore.json` validates;
  - the slots `arabic_home`, `category`, `product`, `second_product`, `search_page` and `search_term`. The term must
    have a second spelling under `spellingVariant`;
  - `layout.page`, `search.input`, both sort controls and `product.add_to_cart` are proposed, with finds that resolve;
  - `checkout.*` are `not_reached`;
  - determinism: two explorations give equal `explore.json`, apart from times;
  - with `--variants redesign` the same slots are found;
  - with `--variants look-alike` the wishlist button is a rejected candidate with `why: look_alike`.
- [X] T013 [P] [US1] Write `tests/e2e/explore-traps.test.ts`, one test per limit S1 to S8 of contracts/safety.md:
  - `presses` are all zero, `state.fields` is empty, and no POST is counted;
  - with `--traps action-links`, every action route count is 0;
  - no `GET /cart`, `/checkout` or `/payment`;
  - with `--traps offsite-link`, `otherSite.requests` is empty;
  - `/private/` is 0, and 1 with `--first /private/`;
  - with `--variants many-products`, `GET /category/coffee` is requested once and at most 30 pages load;
  - with `--pages 10`, at most 10 pages load, and the report names the kinds not reached;
  - with `--traps bot-wall-everywhere`, the exit is 2, only the report is written, and `stopped_by` is `wall`.
- [X] T014 [P] [US1] Write `tests/e2e/explore-compare.test.ts` (story 1's acceptance 2 and 3):
  - explore, `map accept --all`, approve `arabic-pages`, then run;
  - compare the results of the `arabic.*` rules and `trust.returns` with a run on the hand-built map, on the clean
    store, on each planted bug that those rules catch, and on `redesign`.

  Use `runDemo` and `demoScenarios` from `tests/e2e/helpers.ts`.
- [X] T015 [P] [US1] Write `packages/checks/tests/explore-en.test.ts` (SC-009): explore the English test store of T011
  with the `en-explore` pack, and check that the proposed slots and elements equal `expected-map.json`.

### Implementation for User Story 1

- [X] T016 [US1] Write `explore/classify.ts`:
  - **`classifyPage({address, outline, lang, found}, hints)`** returns `{kind, hints: string[]}`, in the fixed priority
    of research 5.
  - **The home page**: the start address, or a language root (`/ar`, `/en`) on the same origin.
  - **Sign-in**: a visible password field means `sign_in`.
  - **Tests**, in `packages/checks/tests/explore-classify.test.ts`:
    - the demo addresses;
    - the first real store's patterns (`/ar/products/<slug>`, `/ar/categories/<id>`, `/ar`, `/en`), as fixture
      outlines only, with no network;
    - the priority between kinds;
    - `other`.
- [X] T017 [US1] Write `explore/candidates.ts`:
  - **`candidatesFor(elementId, outline, definition, hint)`**: one rule per element type, as the table in research 8.
    It uses `label_any`, `label_none`, `roles`, the hint's `words`, `isSortControl` and the direction words.
  - **Tests**, in `packages/checks/tests/explore-candidates.test.ts`, with fixture outlines saved from the demo store
    (clean, `redesign`, `look-alike`):
    - one case per type;
    - `label_none` excludes the shipping-tax row, the VAT number line and the wishlist button;
    - finds follow the order role, then after, then css.
- [X] T018 [US1] Write `explore/choose.ts` (depends on T017):
  - **`chooseCandidate(surface, elementId, candidates, pack)`**: validates each candidate on the live page with
    `resolveElement` (`run/resolve.ts`), ranks the survivors by order and by page order, and returns `{chosen | tie,
    others}` with reasons `element_ambiguous`, `element_not_found`, `wrong_kind`, `look_alike`, `disabled` and
    `lower_order`.
  - **Photos**: at most 3 per element, through `WebSurface.photo`.
  - **Tests**, in `packages/checks/tests/explore-choose.test.ts`, on `startSite` pages built for the cases: one, two
    equal, one ambiguous, one look-alike, one disabled button.
- [X] T019 [US1] Write `explore/slots.ts`:
  - **`proposeSlots(pages, results, hints)`** and **`searchWord(productNames, stopWords)`**, under research 9;
  - a product that needs a choice is skipped, with a StoreFinding `needs_a_choice`.
  - **Tests**, in `packages/checks/tests/explore-slots.test.ts`:
    - the frequency and first-seen tie rules;
    - no Arabic word with a second spelling gives no slot;
    - the search box only in the header gives `search_page` = home.
- [X] T020 [US1] Write `explore/look.ts`, looking around (depends on T006 to T008, T016 to T019):
  - **The queue**: `first`, then the start address, then links in page order.
  - **Sampling**: per-kind by address patterns before opening.
  - **Limits**: the budget, a pause of at least 1000 ms between loads (an internal `pauseMs` option that tests set to
    0 and the CLI never exposes), and the deadline.
  - **Walls**: `detectWall` after each load; a bot wall stops it, and login means `sign_in`, not followed further.
  - **Each page**: a plain picture, recorded through `PathRecorder` (`run/path.ts`).
  - **Links and candidates**: `readLinks`, then `followDecision`, plus the robots answer. Skipped links are counted by
    reason, and the first 50 are kept. Candidates are found for the elements of the page's kind.
  - **It only calls** `surface.open`, outline, `readLinks` and `photo`.
  - **Tests**, in `packages/checks/tests/explore-look.test.ts`: a fake surface whose other methods throw (S1), the
    queue order, the budget and the deadline.
- [X] T021 [US1] Write `explore/propose.ts`:
  - **`proposeMap(results, slots, store)`**: a valid `MapFile` holding only chosen candidates, never an absent entry.
  - **`compareWithMap(proposal, map)`**: `new`, `same` or `different`.
  - **`proposeJourneys(pack, profile, slots, interests)`**: calls `proposeScenarios` (`scenarios/propose.ts`), keeps
    the journeys that feed the interests (research 10), proposes the contact journey only with `contact`, and writes
    with `renderProposals`.
  - **Tests**, in `packages/checks/tests/explore-propose.test.ts`.
- [X] T022 [US1] Write `explore/report.ts`:
  - **`writeExploration(folder, exploration)`**: `explore.json`, validated by T009's schema and written with
    `writeFileAtomic`; `explore.html`, offline, in Arabic and English, with the report's existing styles; `evidence/`;
    `path.json`.
  - **The page shows**:
    - the profile, the preferences and the pack;
    - the pages, each with its kind and the hints that matched;
    - each element's status, its chosen candidate with its photo, the others with their reasons, and not found with
      what was looked for;
    - the store findings, apart and labelled as not checks;
    - skipped links by reason;
    - presses;
    - what stopped it.
  - **Store text**: escaped, cut to 80 characters, under the outline's untrusted notice.
  - **The words**: all of them in `explore/text.ts`.
  - **Tests**, in `packages/checks/tests/explore-report.test.ts`:
    - the schema holds;
    - there is no remote URL in the HTML;
    - a hostile store text, such as `<script>`, appears escaped;
    - both languages are present.
- [X] T023 [US1] Write `explore/explore.ts`, `cli/explore.ts`, `cli/args.ts` and `cli/main.ts`:
  - **`runExplore(options)`**: resolves the project as `resolveProject` does; refuses an audit address that is not
    the permitted store (exit 2); opens a web surface as `openWeb` in `run/tools.ts` does; runs looking around; writes
    the proposal and the report; returns the exit code (contracts/cli.md).
  - **The `explore` command**: options `--out` (default `meyar-explore`), `--proposal-out`, `--pages`, `--first`,
    `--never`, `--interest`, `--cart` and `--defaults`, and `--max-minutes` with the range 1 to 60 for explore. The
    explore-only options are refused on every other command ("--cart goes with explore.").
  - **`HELP_TEXT`**: the lines of contracts/cli.md.
  - **The terminal summary**: as contracts/cli.md shows.
  - **Tests**, in `packages/checks/tests/cli-explore-args.test.ts`.
- [X] T024 [US1] Write `map/accept.ts` and `meyar map accept`:
  - **`acceptProposal(map, proposal, {ids, all, slots})`**, under research 13:
    - a new element is added;
    - a same one is left;
    - a different one is replaced only when named;
    - absent entries are never touched, and naming one is refused with exit 2;
    - slots are written only with `--slots`, or when the map has none.
  - **Writing**: atomic, with `meyar.map.previous.json` kept.
  - **The command**: `first === "map" && rest[0] === "accept"` gives `map-accept` in `cli/args.ts`; it is dispatched
    in `cli/main.ts` and handled in `cli/explore.ts`, and the per-element lines are printed.
  - **Tests**, in `packages/checks/tests/map-accept.test.ts`.
- [X] T025 [US1] Make T012 to T015 pass, fixing the implementation rather than the tests. Record in `ledger.md` what
  the e2e runs found and changed.

**Checkpoint**: story 1 works on its own. A new user gets a map for the pages that links reach.

---

## Phase 4: User Story 2 - The developer's preferences shape the exploration (Priority: P1)

**Goal**: the six-question interview the first time, kept in the profile, with options that override it for one
exploration; interests that limit the proposals.

**Independent Test**: explore with `--interest arabic --pages 10 --never /account`, then check:

- what was opened;
- that only `arabic-pages` is proposed;
- that the other groups are reported as not looked for.

### Implementation for User Story 2

- [X] T026 [P] [US2] The preferences:
  - **`config/schema.ts`**: the `explore:` block (data-model.md, ExplorePreferences), strict, with the ranges.
  - **`explore/preferences.ts`**: `resolvePreferences(config, profile, options)` returns the preferences with
    `source` per field (`kept`, `option` or `default`). Interests default to the profile's `scope`, else every group
    (`groupOf` in `profile.ts`); an unknown group is refused. The cart defaults to `no` when the stage is `live` or the
    mode is `audit`.
  - **Tests**, in `packages/checks/tests/explore-preferences.test.ts`.
- [X] T027 [US2] The interview, in `config/explore-interview.ts` (depends on T026):
  - **The questions**: the six of research 14, each with a default and 3 tries, in the pattern of `config/init.ts`
    `interview`.
  - **`writeExploreBlock(file, prefs)`**: writes the block into the existing `meyar.config.yaml` through the YAML
    document API, keeping comments and order, as `scenarios/approve.ts` `writeApprovals` does.
  - **`MainDeps.interactive`**, in `cli/main.ts`: taken from `process.stdin.isTTY`. The interview runs only when it is
    true, the block is absent, and `--defaults` is not given. Otherwise it prints the no-questions line of
    contracts/cli.md.
  - **`meyar init`**: unchanged. `packages/checks/tests/config.test.ts` stays green unchanged.
  - **Tests**, in `packages/checks/tests/explore-interview.test.ts`: a commented config round trip; no terminal means no
    question; `--defaults`; answers kept and reused.
- [X] T028 [US2] Wire the preferences in (depends on T026, T027):
  - into `explore/look.ts`: `first`, `never`, `pages`, `per_kind` and `max_minutes`;
  - into `explore/propose.ts` and the report: `interests`, with `not_looked_for` and `why: interest`;
  - the `preferences` block, with sources, written in `explore.json`.

  **Tests**: `tests/e2e/explore-preferences.test.ts`, one test per acceptance scenario 1 to 5 of story 2.

**Checkpoint**: stories 1 and 2 work. Preferences are asked once and honoured.

---

## Phase 5: User Story 3 - Pages behind a step: results, the sorted list, the cart, the checkout (Priority: P2)

**Goal**: a second exploration walks each approved journey once, reads the pages it lands on, and proposes their
elements. The cart is walked only when allowed.

**Independent Test**: on the demo store:

1. explore and accept;
2. approve the search, sort and `product-to-checkout` journeys, with the cart allowed;
3. explore again and accept;
4. run.

Every checkout, sorting and search-spelling result must equal the hand-built map's. The test confirms `checkout.fees`
and `checkout.discount` absent, as a developer would. There must be exactly one add-to-cart press.

### Tests for User Story 3

- [X] T029 [P] [US3] Write `tests/e2e/explore-walk.test.ts`, one test per acceptance scenario 1 to 5 of story 3, plus
  limits S10 to S13 of contracts/safety.md:
  - read-only walks propose the result counts and the sorted prices, and the results match the hand map on the clean
    store and each planted bug;
  - the cart walk proposes the checkout elements with `presses.add_to_cart === 1`, and the results match;
  - with the cart not allowed, no cart journey is walked, and `GET /cart` stays 0;
  - with `--traps login-wall`, the walk stops at the checkout, and nothing is proposed there;
  - with the payment traps on, `state.orders` is empty and `paymentAttempts` is 0;
  - an unapproved journey is not walked;
  - with `stage: live`, nothing goes in the cart;
  - `state.fields` holds only the profile's test values.

### Implementation for User Story 3

- [X] T030 [US3] Write `explore/walk.ts`:
  - **`walkApproved(surfaceFactory, scenarios, pack, liveMap, prefs, deadline)`**: each approved web journey
    (`loadApprovedScenarios`) once, through `runScenario` (`run/runner.ts`) with `afterPage`. The hook classifies only
    walls and sign-in, finds candidates for the elements whose hint `page` equals the step's page name, and chooses
    them with `chooseCandidate`.
  - **The live map** (research 12): the accepted map plus the single best candidates found so far in this walk, so a
    later step can use an element just found. Every press still passes `ActionGate` and `intentAllows`.
  - **What is skipped**: a journey with `add_to_cart` when the cart is not allowed; a contact journey without
    `contact`.
  - **The records**: JourneyWalk, and presses counted by verb from the `StepRecord`s.
  - **Tests**, in `packages/checks/tests/explore-walk.test.ts`, with a fake surface: each journey once; the cart rule;
    the live map continuing; a tie stops the walk.
- [X] T031 [US3] Join the second pass to `runExplore` (depends on T030):
  - it runs after looking around when approved journeys exist;
  - its results are merged into the elements, the proposal and the report;
  - the summary line "Walked N approved journeys. Presses: …".

  Make T029 pass, and record in `ledger.md`.

**Checkpoint**: stories 1 to 3 work. The demo store's whole map is proposed with one add-to-cart press.

---

## Phase 6: User Story 6 - A store owner explores their own live store (Priority: P2)

**Goal**: the safe defaults of a live store and of audit mode, proven on the demo store. The real store is walk W1.

**Independent Test**: on the demo store with a config in audit mode whose target is the demo store and whose stage is
`live`:

- an exploration adds nothing to the cart;
- another address is refused with exit 2;
- with `bot-wall-everywhere`, it stops and says why.

- [X] T032 [US6] Write `tests/e2e/explore-audit.test.ts`. It covers acceptance scenarios 1 and 2 of story 6, an
  address other than `target.url` (exit 2), and the robots answer from a store whose `/robots.txt` returns 503. That
  case needs a `startSite` route, and means no followed link. Fix `explore/explore.ts` or `explore/robots.ts` where
  the test shows a gap.

**Checkpoint**: what an owner meets on a live store is proven on the demo store.

---

## Phase 7: User Story 4 - The coding agent works from the exploration (Priority: P2)

**Goal**:

- the two new MCP tools;
- the skills and paste-mode text;
- the AI layer's opinion on candidate photos, as a `map-element` proposal accepted only on the command line.

**Independent Test**: through the MCP handlers on the demo store:

1. explore;
2. accept the map;
3. confirm that no tool approves a journey or accepts a model's proposal;
4. `meyar ai choose` with a fake model writes a `map-element` proposal;
5. `meyar proposals accept` writes the map.

### Implementation for User Story 4

- [X] T033 [P] [US4] The two MCP tools, in `mcp/tools.ts` and `mcp/policy.ts`:
  - **`meyar_explore`**: its address is checked by `checkAddress`; it never interviews; it returns the summary under
    the untrusted notice.
  - **`meyar_map_accept`**: refuses absent entries, and cannot accept proposals.
  - **`PROJECT_FILES`**: adds `proposedMap` and `exploreDir`.
  - **`INSTRUCTIONS`**: the run order of contracts/agent-surfaces.md.
  - **`mcpb/manifest.json`**: thirteen tools, with the server's descriptions.
  - **Tests**: `tests/agent-surfaces.test.ts` is updated for the count, and
    `packages/checks/tests/mcp-explore.test.ts` covers the address refusal, no interview, the notice, the absent
    refusal and the proposal refusal.
- [X] T034 [P] [US4] The skills and the paste-mode text:
  - **`plugins/meyar/skills/check/SKILL.md`**: the steps of contracts/agent-surfaces.md.
  - **`plugins/meyar/skills/check/references/map-format.md`**: a section "Starting from a proposal".
  - **`agents/README.md`, `agents/claude-project.md`, `agents/chatgpt.md`**: the explore step, and "thirteen tools".
  - **Tests**: `packages/checks/tests/docs.test.ts` and `tests/agent-surfaces.test.ts`.
- [X] T035 [US4] `meyar ai choose`, in `ai/choose.ts`, `cli/ai.ts` and `cli/args.ts`:
  - **The `choose` action**, with its options `config`, `dry-run`, `max-images` and `max-minutes`.
  - **Which photos**: for each element of `explore.json` with two or more candidates, each candidate's photo, chosen
    by the picture rules of `ai/review.ts`. A photo after a contact was typed is never sent (`path.json`), and the caps
    and `loadPicture` apply.
  - **The question**: one `client.ask` per photo, with a JSON schema answer `yes`, `no` or `unsure`. The text holds
    the element id, its type and the titles of the rules that need it, never page text.
  - **The opinion**: exactly one `yes` gives an opinion.
  - **`--dry-run`**: lists the photos and sends nothing.
  - **`interface: agent`**: writes `<folder>/ai/worklist.json` with `planWorklist` and `writeWorklist`
    (`ai/worklist.ts`), and sends nothing.
  - **The model line**: printed with `modelLine`.
  - **Tests**, in `packages/checks/tests/ai-choose.test.ts`, with the `recorded`, `hostile` and `silent` fake models.
    No request body may hold page text (S17).
- [X] T036 [US4] The `map-element` proposal kind (depends on T024, T035):
  - **`ai/proposals.ts`**: the new kind, with `proposed_by.interface` allowing `agent` for this kind only, and the
    payload of data-model.md. `ai/choose.ts` writes one per opinion.
  - **`cli/proposals.ts`**: accepting it writes the map through `map/accept.ts`, as if the id were named, and prints
    the model.
  - **`ai/import.ts`**: tells an exploration folder (it holds `explore.json`) and applies the same sha256 checks.
  - **`plugins/meyar/skills/ai-review/SKILL.md`**: reads an exploration worklist and answers yes, no or unsure per
    picture.
  - **Tests**: `packages/checks/tests/proposals-map-element.test.ts`, `packages/checks/tests/ai-import-explore.test.ts`,
    and in `tests/agent-surfaces.test.ts`, that no tool accepts one.

**Checkpoint**: agents can explore and accept code proposals. A model's opinion reaches the map only by the developer's
own command.

---

## Phase 8: User Story 5 - Exploring an Android or iOS app (Priority: P3)

**Goal**: the app's part of the map and its journeys, proposed from the start screen, the deep links in `first`, and
the approved journeys, with no tap outside them.

**Independent Test**: with `FakeAdb` and `FakeSim`, explore the demo apps' recorded screens:

- the `android` and `ios` parts are proposed;
- no tap is recorded;
- at the read-only production level, only `open` and `sort` journeys are walked.

On the device jobs, the same against the real demo apps.

### Implementation for User Story 5

- [X] T037 [US5] Write `explore/app.ts`:
  - **The command**: `meyar explore --platform android|ios`.
  - **Reading screens**:
    - launch the app and outline the start screen;
    - for each entry of `first` that is a deep link, validate it as `--open` does (Android `REFUSED_SCHEMES`; iOS
      `validateLink` with `ios.url_schemes`), skip a path that names the cart, checkout, payment or account, open it,
      and outline the screen.
  - **Candidates**: screens are classified by the hints' words, and candidates come from the outline items' `find`.
  - **The proposal**: the `android` or `ios` part, with `slots` holding the opened links.
  - **Production**: `resolveBackend` (`cli/backend.ts`) and `--confirm-production`, exactly as for a run.
  - **No taps**: no tap, type or swipe is called.
  - **Tests**, in `packages/checks/tests/explore-app.test.ts`, with `packages/checks/tests/support/fake-adb.ts` and
    `fake-sim.ts`: no tap recorded (S18); an iOS link outside the declared schemes is refused; the production refusals
    hold.
- [X] T038 [US5] The app's second pass, in `explore/app.ts` (depends on T030, T037): it walks the approved app
  journeys with the app runner's `afterPage`, as `checkAndroidMap` (`run/tools.ts`) and `checkIosMap` (`cli/main.ts`)
  do. At the read-only production level, only `open` and `sort` journeys are walked.

  **Tests**, in `packages/checks/tests/explore-app-walk.test.ts`, with the fakes.
- [X] T039 [P] [US5] The device proofs:
  - **Android**, in `tests/e2e/android/explore.test.ts`: the demo app, with the `meyardemo://` links in `first`.
  - **iOS**, in `tests/e2e/ios/explore.test.ts`: the demo iOS app, with `url_schemes: [meyardemo]`.
  - **The check**: the proposed app maps must find the hand-built map's slots, and the stats endpoint must show
    `{orders: 0, paymentAttempts: 0}`.
  - **Where they run**: both are picked up by the existing jobs (`npm run test:android` and `npm run test:ios` run the
    folders). They run in T043, not on this server.

**Checkpoint**: all six stories work.

---

## Phase 9: Polish, the one gate, the landing, the walks

- [X] T040 [P] The documents:
  - **`docs/explore.md`** (new):
    - what it does;
    - the two passes;
    - the preferences;
    - what it never does (contracts/safety.md, in plain words);
    - what it cannot do: actions behind neutral addresses (the residual risk), the robots file, live stores, a bot
      wall such as Cloudflare's (Meyar stops; a rule that lets the owner's own runner through is the owner's choice,
      in the owner's own settings);
    - `ai choose`.
  - **README**: "On your own project" starts with `meyar explore` and `meyar map accept`; "What Meyar will not do"
    gains the action-link and robots lines; the roadmap is updated.
  - **`CHANGELOG.md`**: an "Unreleased" section.
  - **Tests**: `packages/checks/tests/docs.test.ts` stays green, and every flag in the docs exists in `HELP_TEXT`.
- [X] T041 [P] The Arabic review sheet: add section I, "Exploring a store (spec 007)", to
  `specs/004-ai-layer-dashboard/arabic-review.md`. Rows start at 124, one per new Arabic string in `explore/text.ts`,
  and any in `ai/text.ts`, in the sheet's existing row format. The "ok / correction" column is left empty for the
  owner.
- [X] T042 (orchestrator) The coherence pass:
  - **Spec**: every FR and SC of spec.md is met by a named test, or is an owner walk; record the table in `ledger.md`.
  - **The constitution check**: re-checked against 8.0.1, clause by clause.
  - **The quickstart**: steps 1 to 4 are run by hand on the demo store, and the outputs are recorded.
- [X] T043 (orchestrator) ONE gate:
  - `npm run typecheck`, `npm run lint` and `npm test` on this server;
  - the push of the branch;
  - the `CI` workflow on Linux and Windows;
  - the `android` workflow (T039 Android);
  - the `ios` workflow (T039 iOS, leg a required, leg b advisory as today).

  Record the counts and the run ids in `ledger.md`. A failure is fixed in one follow-up round.
- [X] T044 (orchestrator) ONE landing (depends on T043):
  1. merge `main` into the branch if it moved, and re-run only what the merge touched;
  2. `git merge --ff-only` into `main`, and push `main`;
  3. record the range in `ledger.md`;
  4. tell the other Meyar sessions that spec 007 landed.
- [ ] T045 OWNER TASK Walk W1 (SC-006), after the hand-built run of `/home/amer/meyar-briefs/web-store-run-matgrk.md`:
  explore matgrk.goibrand.com in audit mode with the cart not allowed. Compare the proposed slots and elements with
  the brief's hand-built map, and record every difference in `ledger.md`.
- [ ] T046 OWNER TASK Walk W2 (SC-007): someone new to Meyar goes from no map to a first report on the demo store, with
  the README only, timed. Record the minutes and the commands typed.
- [ ] T047 OWNER TASK Mark the rows of section I of the Arabic sheet before a release that contains the explorer.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (T001, T002)**: no dependencies.
- **Foundational (T003 to T011)**: after setup. T004 waits for T003. The others are independent of each other.
- **US1 (T012 to T025)**: after the foundation. The tests T012 to T015 come first. T018 waits for T017. T020 waits for
  T006 to T008 and T016 to T019. T023 waits for T020 to T022. T025 waits for everything in the phase.
- **US2 (T026 to T028)**: after US1. It edits `look.ts` and `propose.ts`.
- **US3 (T029 to T031)**: after US1. It can run beside US2, apart from `explore/explore.ts`, which T031 and T028 both
  touch, so they go in order: T028, then T031.
- **US6 (T032)**: after US3.
- **US4 (T033 to T036)**: after US1. T036 waits for T024 and T035. T033 and T034 can run beside US2 and US3.
- **US5 (T037 to T039)**: after US3, since T038 reuses `walk.ts`.
- **Polish (T040 to T042)**: after every story.
- **Gate and landing (T043, T044)**: after T042.
- **Owner tasks (T045 to T047)**: after T044.

### User Story Dependencies

- **US1**: the MVP; nothing before it but the foundation.
- **US2**: needs US1's pass and proposal.
- **US3**: needs US1's candidates, choice and proposal.
- **US6**: needs US1 to US3; it only proves defaults.
- **US4**: needs US1, and US3 for the full summary.
- **US5**: needs US1's candidates and US3's walk.

### Within Each User Story

- The tests are written first, and fail.
- Pure modules (classify, candidates, slots, propose) come before the modules that drive a browser (choose, look,
  walk).
- The CLI wiring comes last.
- The story is closed only when its end-to-end file is green.

## Parallel Opportunities

- **Foundation**: T003, T005, T006, T007, T008, T009 and T011 touch separate files and can run together. T010 is the
  demo store, also separate. T004 follows T003.
- **US1**: T012, T013, T014 and T015, the four test files, together. T016, T017 and T019 together (pure, separate
  files), then T018, then T020, then T021 and T022 together, then T023, then T024.
- **US4**: T033 and T034 together, beside US2 or US3.
- **US5**: T039 beside T038 once T037 is done.
- **Polish**: T040 and T041 together.

## Parallel Example: User Story 1

```text
# The four test files of US1, together:
T012 tests/e2e/explore.test.ts
T013 tests/e2e/explore-traps.test.ts
T014 tests/e2e/explore-compare.test.ts
T015 packages/checks/tests/explore-en.test.ts

# Then the pure modules, together:
T016 explore/classify.ts
T017 explore/candidates.ts
T019 explore/slots.ts
```

## Implementation Strategy

### MVP first (User Story 1)

Setup, the foundation, then US1. At its checkpoint, a new user gets a proposed map of every page that links reach, a
report with photos, and `map accept`. That is already the biggest saving over building the map by hand.

### Incremental delivery, under the one-landing rule

Each story is closed on its own tests and committed on the branch, in this order: US1, US2, US3, US6, US4, US5. Nothing
reaches `main` until T043 and T044, which hold the one gate and the one landing. The walks follow the landing.

## Notes

- A task that edits a file another unfinished task edits waits for it. The only shared file across stories is
  `explore/explore.ts`, touched in T023, T028, T031 and T032 in that order.
- A delegate never changes an existing test to make it pass. The orchestrator reviews any edit to an existing test
  before trusting a green run.
- Commit after each task, with the task id in the message, on `007-store-explorer`.
