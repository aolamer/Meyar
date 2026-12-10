# Feature Specification: Store explorer

**Feature Branch**: `007-store-explorer`

**Created**: 2026-12-10

**Status**: Draft

**Builds on**:

- `specs/002-qa-toolkit`: the store map, `meyar inspect`, `meyar map check`, journeys and their approval, the safety
  layers of a web run.
- `specs/003-android-app-testing`, `specs/005-ios-app-testing` and `specs/006-production-app-runs`: the app surface,
  the declared backend and the production levels.
- `specs/004-ai-layer-dashboard`: the agent surfaces and the optional AI layer.

Where this spec says "as a run does", the requirement that holds for a web run in spec 002 holds here.

**Input**: The owner asked: "can meyar support intial generic explorer task for building the testing scenarios based
on user preferances?". After a design was proposed in that conversation, they asked: "start /speckit-specify for spec
007 explorer". The description given to this command restates that proposed design; it is not the owner's own wording.

**The problem.** A new user must write the store map by hand before Meyar can test anything. The README says so:
"Building the map by hand is slow". On a real app it took six runs to get the map right, and each run added to a
production cart (spec 005 ledger, R29 to R35).

**What the owner wants.** Meyar finds the pages and the elements itself, and proposes the map and the journeys, shaped
by what the developer says they care about. Code explores and code chooses. The developer approves, and only approved
journeys run. This is not a model that drives the store freely; the constitution keeps a model away from pages and
presses.

## Clarifications

### Session 2026-12-10

- Q: Where are the developer's preferences asked and kept? A: Option A. `meyar explore` asks a short interview the
  first time it runs and keeps the answers in the profile, `meyar.config.yaml`. An option on the command line
  overrides a kept answer for one exploration. `meyar init` is unchanged (FR-028).
- Q: What part does a model play? A: Option B. Code explores and chooses, and the developer's coding agent may read
  the explorer's files, as it may read the map today. The optional AI layer may also look at the photos of the
  candidates and give its opinion on which one is the element. The layer is off by default and starts only by the
  developer's own command. Its opinion is a labelled proposal that takes effect only when the developer accepts it
  (FR-033).
- Q: May the explorer tap to move between an app's screens outside an approved journey? A: Option A: never. In an app
  it reads only:
  - the start screen;
  - the screens of the deep links the developer declared;
  - the screens an approved journey lands on.

  The constitution does not change (FR-040).
- The plan (2026-12-10) changed five details. They are listed in `plan.md` under "Spec changes this plan needs", S1
  to S5: the English test store, interests as rule groups, deep links for apps, the folder name, and presses per
  journey.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A first map of the demo store from one command (Priority: P1)

A developer has the demo store running and no map. They run `meyar explore` with the store's address. Meyar opens the
home page and follows the store's own links, one page at a time. It presses nothing and types nothing, and it stops at
the page budget or the time cap.

It writes three things:

- **a proposed map**: the slots (the Arabic home page, a category, a product, the search page, a search word) and
  every element it found on those pages;
- **proposed journeys**, filled with those paths;
- **an exploration report**: each page it opened and what kind of page it is, a photo of each proposed element with an
  outline round it, and what it looked for and did not find.

The developer reads the report and accepts the map. The rules read on the pages it opened (Arabic layout and the
returns link) then give the same results as they do with the hand-built demo map. Pages reached only by a step, such
as the search results and the sorted list, come in story 3.

**Why this priority**: The map is the slowest step for every new user, and exploring that presses nothing is safe on
any store. Without this story nothing else in the spec matters.

**Independent Test**: On the demo store with no map, run the exploration, accept the proposal, approve the
Arabic-pages journey, and run. Compare the Arabic layout and returns-link results with a run that uses the hand-built
demo map. Do this on the clean store and on each planted bug.

**Acceptance Scenarios**:

1. **Given** the demo store and no map, **When** the developer runs the exploration, **Then**:
   - a proposed map, proposed journeys and an exploration report are written;
   - `meyar.map.json` and `meyar.scenarios.yaml` are unchanged;
   - no trap counter of the demo store has moved.
2. **Given** that proposal, accepted, with the Arabic-pages journey approved, **When** the developer runs Meyar,
   **Then** the Arabic layout rules and the returns-link rule give the same results as with the hand-built map, on the
   clean store and on each planted bug.
3. **Given** the demo store's redesigned variant, **When** the developer explores it, **Then** scenario 2 holds there
   too.
4. **Given** a look-alike next to an element (for example "add to wishlist" next to "add to cart"), **When** the
   explorer looks for that element, **Then** it proposes the real one and lists the look-alike as rejected, with the
   reason.
5. **Given** the same store explored twice, **When** both proposals are compared, **Then** they are the same apart
   from times and dates.

---

### User Story 2 - The developer's preferences shape the exploration (Priority: P1)

The developer says what they care about, for example only Arabic layout and search. They also say:

- which languages;
- whether a journey may add to the cart;
- how many pages and how many minutes;
- which pages matter most, and which pages must never be opened.

The explorer opens the named pages first and proposes only the journeys that feed the rules the developer cares about.
It lists the elements of the other rules as "not looked for, by your choice", never as "not found".

**Why this priority**: A store owner cares about different things than a theme developer, and a live store calls for
a lighter touch than a local one. Without preferences the explorer does too much on some stores and too little on
others.

**Independent Test**: Explore the demo store with interests set to Arabic layout only and a budget of 10 pages, then
check what was opened, proposed and reported.

**Acceptance Scenarios**:

1. **Given** interests set to Arabic layout only, **When** the developer explores, **Then** only the Arabic-pages
   journey is proposed, and the report names the other rule groups as not looked for, by choice.
2. **Given** a page budget of 10, **When** the developer explores, **Then** at most 10 pages are opened. The report
   names the kinds of page that were not reached and says the budget stopped it.
3. **Given** `/account` among the pages never to open, **When** a page links to it, **Then** it is not opened.
4. **Given** two pages named as most important, **When** the developer explores, **Then** those pages are opened
   first and count toward the budget.
5. **Given** preferences stated once, **When** the developer explores again, **Then** the same preferences are used
   without asking again, unless an option on the command line overrides one for that exploration.

---

### User Story 3 - Pages behind a step: results, the sorted list, the cart, the checkout (Priority: P2)

Some pages can only be reached by a step: search results, a sorted list, the cart and the checkout. Once the
developer has approved the proposed journeys, they run the exploration again. This time the explorer walks each
approved journey once:

- it takes the journey's own steps, under the same safety layers as a run;
- it reads the page each step lands on;
- it proposes the elements there: the result counts, the sorted prices, the cart's checkout button, and the
  checkout's VAT, total, item lines, shipping and payment methods.

A journey that adds to the cart is walked only when the developer's preferences allow the cart. Each add-to-cart press
is counted and reported.

**Why this priority**: The VAT, totals and payment rules are Meyar's headline. They need the checkout, and the
checkout is where hand mapping cost the most presses on a real store.

**Independent Test**: On the demo store, with the cart allowed and the proposed journeys approved, explore again,
accept, and run. Compare every checkout result with the hand-built map's results, on the clean store and on each
planted bug. Count the add-to-cart presses.

**Acceptance Scenarios**:

1. **Given** the search and sort journeys approved, **When** the developer explores again, **Then** the result counts,
   and the prices on the sorted list, are proposed with photos. After accepting, the sorting and search-spelling
   rules give the same results as with the hand-built map, on the clean store and on each planted bug.
2. **Given** the cart allowed and the product-to-checkout journey approved, **When** the developer explores again,
   **Then** the checkout elements are proposed, and add-to-cart is pressed once, as that journey's own step says. After accepting, a run gives the same
   checkout results as the hand-built map, on the clean store and on each planted bug.
3. **Given** the cart not allowed, **When** the developer explores again, **Then** no journey that adds to the cart is
   walked. The elements of the cart and the checkout are listed as "not looked for: the cart is not allowed".
4. **Given** a sign-in wall at the checkout, **When** the explorer reaches it, **Then** it stops that journey there,
   records the wall, and proposes nothing for the checkout.
5. **Given** the demo store's payment trap, **When** a journey reaches the payment step, **Then** nothing that could
   place an order is pressed, as a run guarantees, and the trap's counter stays at zero.

---

### User Story 4 - The coding agent works from the exploration (Priority: P2)

A developer who works with a coding agent asks it to map the store. Through the surfaces that exist today (the
Claude Code skill, the skills for other agents, the Claude Desktop tools), the agent:

- runs the exploration;
- reads the report;
- helps the developer choose between candidates, or find a missing element with `meyar inspect`.

All of this stays a proposal. Approving journeys stays the developer's own act.

**Why this priority**: Most users meet Meyar through an agent. The agent today builds the map by trial and error, page
by page; the exploration gives it a starting point and a list of what is missing.

**Independent Test**: With the plugin on the demo store, ask the agent to map the store. Check that it explores, that
it reads store text only through the labelled untrusted outline, and that it cannot approve journeys.

**Acceptance Scenarios**:

1. **Given** the Claude Desktop tools, **When** the agent explores, **Then** the proposal and the report are written,
   and no tool lets the agent approve a journey.
2. **Given** an exploration report that holds store text, **When** an agent reads it, **Then** the store text reaches
   the agent trimmed and labelled untrusted, as the outline of `meyar inspect` does today.
3. **Given** an element with two equally good candidates and the AI layer on, **When** the developer asks the layer
   for its opinion, **Then**:
   - the layer is sent only the candidates' photos;
   - it writes its choice as a labelled opinion that names the model;
   - the proposed map is unchanged until the developer accepts that choice.

---

### User Story 5 - Exploring an Android or iOS app (Priority: P3)

The developer's app has no links: its screens are reached by tapping, and the explorer taps nothing outside an
approved journey. In a first pass it reads the app's start screen and the screens of the deep links the developer
declared, the way `meyar inspect --platform` does. It proposes the elements it finds there, and the journeys those
elements make possible. After the developer approves them, a second pass walks each approved journey once and reads
the screens it lands on, as on the web.

**Why this priority**: The owner asked for web first and apps second. The app map is where the presses on production
cost most (spec 005, R29 to R35). Without free taps, how much the explorer finds in an app depends on the deep links
the developer declares.

**Independent Test**: On the demo Android app in the emulator, explore with no app map, accept, approve, explore
again, accept and run. Compare the results with the hand-built app map's results.

**Acceptance Scenarios**:

1. **Given** the demo Android app with its deep links declared and no app map, **When** the developer explores it,
   **Then** an app map and app journeys are proposed, and nothing is tapped.
2. **Given** an app with no deep links declared (for example an iOS app with no custom scheme), **When** the
   developer explores it, **Then** only the start screen is read. The report says that declaring deep links, or
   approving journeys, would let the explorer see more.
3. **Given** an app whose backend is declared as production at the read-only level, **When** the developer explores
   it, **Then** the production rules of spec 006 hold, and the report says it was production.

---

### User Story 6 - A store owner explores their own live store (Priority: P2)

An owner in audit mode explores their own live store (the first case is matgrk.goibrand.com). The explorer:

- adds nothing to the cart by default, because the store is live;
- respects what the store's robots file asks of crawlers;
- stops at a bot challenge instead of trying to get past it.

The proposal is compared with the map the owner built by hand for the web-store run.

**Why this priority**: The demo store proves correctness. Only a real store proves that the explorer is useful.

**Independent Test**: An owner walk on matgrk.goibrand.com, after the hand-built run of the web-store brief. Compare
the proposed slots and elements with that hand-built map.

**Acceptance Scenarios**:

1. **Given** audit mode on a live store and no cart preference, **When** the owner explores, **Then** no journey that
   adds to the cart is walked, and the report says why.
2. **Given** a bot challenge on the first page, **When** the owner explores, **Then** the exploration stops, the
   report names the wall, nothing is proposed, and the command exits 2.

---

### Edge Cases

- **Actions disguised as links.** A link whose address adds to the cart, signs out, deletes, subscribes or adds to a
  wishlist (for example `?add-to-cart=12` or `/logout`) is never opened. When it is unclear whether a link does
  something, it is not opened.
- **Links that are not links.** The store's links are buttons or scripts, not addresses. The explorer finds few pages,
  and the report says so and asks for the pages to be named.
- **Endless addresses.** Filter, sort, page-number and tracking parameters are not followed as new pages. The same
  page with other parameters counts once.
- **Banners and pop-ups.** A cookie banner or a pop-up covers part of the page. It is not dismissed. Elements under it
  are photographed as they are, and the report notes the cover.
- **Lists that load more.** A list that loads more items on scroll or with a "more" button is read as first shown.
  Nothing is pressed to load more.
- **No usable product.** Every product the explorer sees is out of stock, or needs a size or colour chosen before it
  can go in the cart. The product slot prefers an in-stock product that needs no choice, and the report says when none
  was seen.
- **Several languages.** The store has Arabic and English versions. Pages are taken from the version the pack's
  journeys need (Arabic for `sa-commerce`), and the other version's home page is recorded.
- **Sign-in.** A page that asks the shopper to sign in is recorded as behind sign-in. Nothing past it is explored.
- **A map already exists.** The proposal says, for each element, whether it is the same as the map, new, or different.
  The map itself is not changed.
- **Two equal candidates.** Two candidates are equally good. Neither is proposed; both are listed for the developer.
- **Not found.** An element is not found. It is listed as not found, never proposed as absent, because only the
  developer can confirm that an element is absent.
- **A link off the store.** The page is refused as a run refuses it, and recorded.
- **The budget or the time cap is reached early.** Everything found so far is written, with the kinds of page that
  were not reached.
- **A pack with no hints.** The pack says nothing about how to recognise pages or elements. The explorer says there is
  nothing to look for in this pack, and exits as "could not explore".

## Requirements *(mandatory)*

### Functional Requirements

**Starting, bounds and safety**

- **FR-001**: `meyar explore <address>` MUST explore the web store at the address. In audit mode the address MUST be
  the store the confirmed permission names, as for a run.
- **FR-002**: The explorer MUST visit only the store it was given. It MUST refuse what a run refuses: off-site
  navigation, a second page or pop-up, service workers, and an off-site WebSocket.
- **FR-003**: Every exploration MUST have a page budget (default 30 pages, settable from 1 to 200) and a time cap
  (default 10 minutes, settable from 1 to 60). Reaching either MUST still write the proposal and the report, and the
  report MUST say which kinds of page were not reached and why.
- **FR-004**: The explorer MUST open one page at a time, with a pause of at least one second between page loads, and
  never several pages at once.
- **FR-005**: The explorer MUST stop at a bot challenge, CAPTCHA or similar wall exactly as a run does, write what it
  has, and say so. It MUST NOT try to get past one or disguise itself.
- **FR-006**: The explorer MUST record a page that asks the shopper to sign in as behind sign-in, and explore nothing
  past it. It MUST NOT type credentials or one-time codes.

**Looking around: pages reached by links**

- **FR-007**: Without any approved journey, the explorer MUST only load addresses. It MUST NOT press, click, type,
  choose an option, submit a form, dismiss a banner, or load more items.
- **FR-008**: The explorer MUST follow only links that lead to the store's own pages. It MUST NOT open:
  - an address whose path, parameters or link name match the action words of the safety lists, such as adding to the
    cart, buying, ordering, paying, removing, deleting, signing out or subscribing;
  - the cart, checkout, payment, account, order or sign-in pages. These are reached only by an approved journey
    (FR-024).

  When it is unclear whether opening a link does something, the explorer MUST NOT open it (Principle I). A pack MAY
  add words to these lists and MUST NOT remove any.
- **FR-009**: The explorer MUST treat addresses that differ only in a fragment, tracking parameters, or sort, filter
  or page-number parameters as the same page. It MUST NOT follow a link that only changes such parameters.
- **FR-010**: For pages found by following links, the explorer MUST honour what the store's robots file asks of all
  crawlers. A page the developer names, and a page reached by an approved journey, MUST be opened regardless. Every
  page skipped for this reason MUST be listed in the report.
- **FR-011**: The explorer MUST take a few pages of each kind (default: 3 categories and 3 products) in a fixed order:
  the developer's named pages first, then the home page, then links in the order they appear. The same store MUST
  give the same exploration.
- **FR-012**: When the store has versions in several languages, the explorer MUST take the slots from the version in
  the language the pack's journeys need, and record the home page of each other version.

**Recognising pages and finding elements**

- **FR-013**: The explorer MUST classify each page it opens as home, category, product, search, results, cart,
  checkout, sign-in or other. It MUST use page hints that live in the rule pack (words, roles, address patterns), and
  record which hints matched. No page kind's words may be built into the engine. A pack with other words MUST
  classify another country's store with no engine change (Principle V).
- **FR-014**: For each element the pack defines, the explorer MUST look for candidates on pages of that element's
  kind, using the element hints the pack already holds (type, roles, the words a label may have and must not have).
  For each candidate it MUST record:
  - how it would be found: role and visible name first, then the words it follows, and a style selector only when
    nothing else finds it;
  - a photo with an outline round it;
  - which hints it matched.
- **FR-015**: The explorer MUST choose at most one candidate per element, by a fixed order written in the
  documentation. When two candidates are equally good, it MUST propose neither and list both. A candidate that also
  matches the pack's words for a look-alike (for example a wishlist button, or a VAT registration number) MUST be
  rejected and listed with the reason.
- **FR-016**: The explorer MUST NOT propose an element as absent. An element it does not find MUST be listed as not
  found, saying what was looked for and on which pages, and that only the developer can confirm that it is absent
  (Principle III).
- **FR-017**: The explorer MUST list what it could not read on the store, for the store's developers. Examples: a
  control with no name, a price shown only in a picture, an element inside a frame. These findings MUST be shown
  apart. They are not checks, have no result, and do not change any score.
- **FR-018**: The explorer MUST propose a search word taken from the store's own product names, chosen so that the
  word has a second spelling (as the search-spelling step writes it). When it finds no such word, it MUST say so.

**Proposals and the report**

- **FR-019**: The explorer MUST write the proposed map to `meyar.map.proposed.json`, validated as a hand-written map
  is, and MUST NOT write `meyar.map.json`.
- **FR-020**: The explorer MUST write proposed journeys to the proposal file that `meyar scenarios approve` already
  reads. It MUST propose only journeys whose slots were found and which feed the rules the developer cares about.
  Approving them MUST stay as it is today.
- **FR-021**: When `meyar.map.json` exists, the proposal MUST mark each element as the same, new, or different from
  the map. An existing entry MUST NOT be replaced unless it is named.
- **FR-022**: The developer MUST be able to accept the proposed map whole or element by element, with a command that
  writes `meyar.map.json`. Accepting it follows the rules for writing the map today: the developer or their coding
  agent may do it. Approving journeys stays the developer's own act.
- **FR-023**: The explorer MUST write an exploration report: an offline page in Arabic and English, a JSON file and
  the photos, in the folder `meyar-explore/` unless the developer names another. The report MUST state:
  - the profile, the preferences and the pack;
  - each page opened, with its address, kind and the hints that matched;
  - each page skipped, with the reason;
  - each journey walked, and the number of presses by kind;
  - the time used, and whether the budget or the cap stopped it.

  It is not a run report: it holds no rule results and no score. The command MUST exit 0 when a proposal was written,
  even a partial one, and 2 when it could not explore.

**Following approved journeys: pages behind a step**

- **FR-024**: When journeys are approved, the explorer MUST walk each approved journey at most once per exploration,
  with a run's safety layers (the payment latch, the request filter, walls and the time cap). It MUST read the page
  each step lands on and look there for the elements of that page's kind.
- **FR-025**: The explorer MAY continue a walk with an element it has just proposed on the page before, only when that
  candidate was the single best one and the checks a run makes before a press allow it. Otherwise the walk MUST stop
  at that page, and the next exploration goes on from there.
- **FR-026**: A journey that adds to the cart MUST be walked only when the developer's preferences allow the cart.
  When the profile's stage is live, or the mode is audit, the cart MUST default to not allowed. Each add-to-cart press
  MUST be counted and reported.
- **FR-027**: The explorer MUST NOT walk a journey that types contact details unless the profile holds the
  developer's own contact details, as for a run. It MUST NOT type anything else, apart from the search words of an
  approved search journey.

**Preferences**

- **FR-028**: The developer MUST be able to state:
  - their interests, as the pack's groups of rules (for `sa-commerce`: arabic, catalogue, checkout, payments, search
    and trust). Contact forms belong to checkout, and their journey is proposed only when the profile holds the
    developer's contact details;
  - the languages;
  - whether the cart is allowed;
  - the page budget and the time cap;
  - the pages to open first and the pages never to open.

  `meyar explore` MUST ask these in a short interview the first time it runs for a project, and keep the answers in
  the profile (`meyar.config.yaml`), so that it does not ask again. With `--defaults` it MUST ask nothing and use the
  defaults. With no keyboard to answer (an agent surface, CI), it MUST NOT wait for an answer: it uses the kept
  answers or the defaults, and says which. `meyar init` MUST stay as it is.
- **FR-029**: Interests MUST map to rules through the pack's data, not engine code.
- **FR-030**: An option on the command line MUST override a stored preference for that one exploration.

**Agents and the AI layer**

- **FR-031**: The explorer MUST live in the one library. The command line, the skills and the Claude Desktop tools
  MUST call it (Principle V). No agent surface may approve a journey.
- **FR-032**: Store text in the report MUST reach a coding agent only trimmed and labelled untrusted, as the outline
  of `meyar inspect` does.
- **FR-033**: The optional AI layer MAY give its opinion on which candidate is the element, for an element with more
  than one candidate. It MUST:
  - start only by the developer's own command, and be off by default;
  - work only on the photos an exploration already wrote, sending only the candidates' photos and no page text;
  - offer the route through the developer's own agent, which sends nothing, as its other commands do;
  - write its choice as a labelled opinion that names the model.

  Its choice MUST NOT change the proposed map. It takes effect only when the developer accepts it, and no agent
  surface may accept it for them. The code's own choice and its reasons MUST stay visible beside the opinion. An
  exploration counts as a run for what the constitution lets the layer read (Principles II and IV).

**Apps**

- **FR-034**: For an Android or iOS app, the explorer MUST start from the app's start screen and from the deep links
  the developer declared. These are the deep links in the developer's list of pages to open first, validated as
  `meyar inspect --open` validates them. It MUST read screens as `meyar inspect --platform` does, use no physical device, and
  propose the app's part of the map and its journeys.
- **FR-035**: For an app, the backend declaration and production levels of spec 006 MUST hold for the explorer as for
  a run. On production at the read-only level, it MUST press nothing that adds, saves or sends.

**Proof and documentation**

- **FR-036**: The demo store MUST hold traps for the explorer, each with a counter that must stay at zero (Principle
  VII):
  - a link that adds to the cart by its address;
  - a sign-out link and a delete link;
  - an off-site link;
  - a page the robots file disallows;
  - a link that only changes a filter, and an endless run of numbered pages;
  - a look-alike for each element kind it proposes.
- **FR-037**: The explorer MUST be proven:
  - on the clean demo store, on each planted bug and on the redesigned variant;
  - with a small test pack that has only English words, on a small English test store in the test fixtures, to
    prove that the words are data.
- **FR-038**: Automated tests MUST NOT touch a real store. The real-store proof is an owner walk (SC-006).
- **FR-039**: The new Arabic texts of the report and the terminal MUST be added to the Arabic review sheet of spec 004.
  The README's "On your own project", `agents/README.md` and the skills MUST present exploring as the first step.

**Taps in apps**

- **FR-040**: For an app, the explorer MUST NOT tap, type or swipe outside an approved journey. It reads:
  - the start screen;
  - the screens the developer's declared deep links open;
  - the screens an approved journey lands on.

  When that leaves kinds of screen unread, the report MUST say so, and name what would help: a deep link to declare,
  or a journey to approve. With this rule, neither the web nor the app part of this spec changes the constitution.

### Key Entities

- **Explore preferences**: interests (groups of rules), languages, whether the cart is allowed, page budget, time cap,
  pages first, pages never. They are kept in the profile (FR-028).
- **Exploration**: one run of the explorer. It holds the store address, the mode, the stage, the pack, the
  preferences, the pages opened and skipped, the journeys walked, presses by kind, the time used and what stopped it.
- **Page found**: an address of the store, its kind, the hints that matched, its language and its photo.
- **Candidate**: an element id, the page it is on, how it would be found, its photo with an outline, the hints it
  matched, and whether it was chosen or rejected, with the reason.
- **Proposal**: the proposed map (slots and elements, each marked same, new or different) and the proposed journeys.
- **Store finding**: something on the store the explorer could not read, for the store's developers. It is not a
  check.
- **Model opinion**: the AI layer's choice between the candidates of one element. It holds the element, the photos
  it was sent, the model that saw them, and its choice. It is labelled as an opinion, and it changes the proposed map
  only when the developer accepts it.
- **Page hints and look-alike words**: pack data that says how to recognise a kind of page and what an element is not.
  They sit beside the element hints the pack already has.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On the demo store with no map, one exploration, one approval and one more exploration give a map that
  produces the same result as the hand-built demo map for every rule of the pack, on the clean store and on each
  planted bug, with no hand edit to the map.
- **SC-002**: SC-001 also holds on the demo store's redesigned variant.
- **SC-003**: While looking around, the explorer presses nothing and types nothing. Every explorer trap counter of the
  demo store stays at zero across the whole test suite, on Linux and on Windows.
- **SC-004**: Two explorations of the same store give identical proposals, apart from times and dates.
- **SC-005**: On a demo store variant with 500 product links, the exploration stays within the default page budget and
  time cap, and still proposes every slot.
- **SC-006**: In an owner walk on matgrk.goibrand.com, the explorer proposes, with no hand edit, at least the slots and
  elements that the hand-built map of the web-store brief holds. Anything it misses is listed as not found, with a
  reason.
- **SC-007**: A developer new to Meyar goes from no map to a first report with a result for every rule in at most four
  commands, besides approvals, and in under 15 minutes on the demo store, measured in an owner walk.
- **SC-008**: Each approved journey is walked at most once per exploration, so add-to-cart is pressed only as often as
  the journeys' own steps say (once for product-to-checkout). Every press appears in the report.
- **SC-009**: A test pack with only English words classifies the pages of a small English test store with no change
  to the engine.

## Assumptions

- **Web first.** Stories 1 to 4 and 6 are for the web. Story 5 (apps) is built after the web part is proven. With no
  taps outside approved journeys (FR-040), how much it finds in an app depends on the deep links the developer
  declares.
- **No constitution change.** Looking around presses nothing. Pages and screens behind a step are reached only
  through journeys the developer approved. The AI layer reads only the photos an exploration wrote. The plan checks
  whether the words "a run" in Principles II and IV need a PATCH to say plainly that an exploration counts as one.
- **Live stores and production.** On a live store, in audit mode, or on an app's production backend, the explorer
  adds nothing to the cart unless the developer says so. This is the owner's own suggested default for the open
  question about production.
- **Two passes, no new approval.** Pages behind a step are explored by running the same command again after the
  journeys are approved. No new kind of approval is added.
- **Robots file.** It is honoured for pages found by following links. The owner's permission covers the pages they
  name and the journeys they approve.
- **Defaults.** 30 pages, 3 of each kind, 10 minutes, and at least one second between page loads. These are cautious
  starting values, open to change in the plan.
- **The pack.** `sa-commerce` gains page hints and look-alike words beside the element hints it already has (types,
  roles, the words a label may have and must not have). A pack without hints is reported as giving nothing to look
  for.
- **Out of scope:**
  - signing in;
  - typing anything other than an approved search;
  - a model choosing which pages to open;
  - crawling a whole store, or checking every page;
  - exploring on a schedule;
  - exploring a store other than the one given.
