# Research: Store explorer

**Spec**: [spec.md](spec.md) | **Date**: 2026-12-10 | **Code read**: `main` at `19ab4aa`

Each section gives the decision, why, and what was rejected.

- Paths are under `packages/checks/src/` unless said otherwise.
- "Reused" means the module is called unchanged.
- No section adds an npm dependency.

## 1. Where the explorer lives

**Decision**: a new folder `explore/` in the one library. It is built on seams that already exist.

| Need | Reused |
|---|---|
| a browser that cannot leave the store | the web session: `createBrowserSession` (service workers blocked, `createRequestFilter`, `installRedirectGuard`) behind `WebSurface` |
| what is on a page | `outlinePage` (`browser/outline.ts`) and the `OutlineItem` shape (`map/inspect.ts`) |
| whether a candidate really finds one element | `resolveElement` (`run/resolve.ts`) with the pack's `ElementDefinition` |
| an outlined photo | `WebSurface.photo` and `ScreenshotSaver` |
| walking an approved journey | `runScenario` with its `afterPage` hook, as `checkMap` uses it |
| walls | `detectWall` (`run/walls.ts`) |
| words | `foldText`/`containsAny` (`text/fold.ts`), `normalizeLabel`, `refusedWording`, `isAddToCart` and `isSortControl` (`safety/wordlists.ts`) |
| the search word's second spelling | `spellingVariant` (`run/forms.ts`) |
| proposing journeys | `proposeScenarios` and `renderProposals` (`scenarios/propose.ts`) |
| files | `writeFileAtomic` (`report/files.ts`), `FileError`/`validateFile` (`files.ts`) |

**Why**: Principle V (one engine). The safety of a page load, a press and a photo already exists once, and the
explorer must not make a second copy.

**Rejected**:

- **A separate crawler with plain HTTP** (`static/fetch.ts`). Most stores build their links in the browser (the first
  real store is a Nuxt site), and the photos need a browser anyway.
- **A new surface.** The explorer is a user of `WebSurface`, not another kind of surface.

## 2. Looking around: load, never press

**Decision**: the first pass calls only `surface.open(address)`. `WebSurface.open` already checks `scope.allows`.

- **No interaction**: no `click`, `fill`, `press`, `selectOption`, scroll-to-load or dialog handling beyond what the
  session already does (dialogs are dismissed by the session, as for every run).
- **Links**: a new in-page reader, `browser/links.ts`. It returns at most 500 visible `a[href]` per page, each with its
  resolved address and its accessible name, cleaned as the outline cleans text.
- **Sign-in**: a page with a visible password field (the existing `login` wall) is recorded as behind sign-in.
- **Bot walls**: a bot wall stops the exploration (FR-005).

**Why**: FR-007. Loading a page the store links to is what a shopper's browser does, and it needs no approval under
Principle IV.

**Rejected**: reading links from the served HTML only. It misses links that the page's scripts build.

## 3. Which links are followed

**Decision**: `explore/addresses.ts`, which works on the URL. A link is followed only when all of these hold:

1. **It belongs to the store.** `scope.allows`, the same scope as a run.
2. **It is a page, not a file or a fragment.** http(s) only. Not a download extension such as `.pdf`, `.zip` or
   images. The fragment is dropped.
3. **It is not an action.** These are checked after folding:
   - the path segments;
   - the parameter names;
   - the link's name.

   The link is refused when any of them matches the action words. These are a new engine list, `ACTION_LINK_WORDS` in
   `safety/wordlists.ts`: add to cart, cart/add, buy, order, checkout, pay, payment, remove, delete, logout, sign out,
   subscribe, unsubscribe, wishlist, compare, account, login, sign in, register, orders, basket, cart. The link is also
   refused when `refusedWording` or `isAddToCart` fires on its name. A pack MAY add words, in `explore.yaml`
   `never_follow`; it cannot remove any.
4. **It is not only a variant.** Two links that differ only in tracking parameters (`utm_*`, `fbclid`, `gclid`,
   `msclkid`, `ref`) are the same page. A link that differs from a page already seen only in sort, filter or
   page-number parameters (the pack's `variant_params`, for example `sort`, `order`, `page`, `filter`, `price_min`,
   `price_max`, `in_stock`, `on_sale`) is not followed.
5. **The store's robots file allows it** (section 4). The developer's named pages are exempt.
6. **It is not on the developer's never list** (prefix match on the path).

When a rule cannot tell, the link is not followed (Principle I). Every refused link is counted by reason. The first 50
are listed in the report.

**Why**: FR-008 and FR-009. Some stores add to the cart or sign out through a plain link (WooCommerce's
`?add-to-cart=12` is the common case), so loading an address is not always safe.

## 4. The robots file

**Decision**: a small parser in `explore/robots.ts`, following RFC 9309 (the Robots Exclusion Protocol, September 2022;
checked 2026-12-10).

- **Groups**: the group for `*` applies. A group naming `meyar` would apply instead, if a store wrote one.
- **Matching**: the longest match wins, and `Allow` wins a tie. `*` and `$` are supported.
- **Fetching**: one GET of `/robots.txt` within the scope, with the session's user agent, a 500 KiB cap and a
  10-second timeout. This uses a new `fetchText` next to `fetchStaticPage`; the old function accepts HTML only.
- **Answers**:
  - 404 or 410: everything is allowed.
  - 5xx, or unreachable: nothing found by link is followed. This is the RFC's "complete disallow".
  - Named pages and journey pages: always opened (FR-010).

**Why**: politeness. The robots file is the store's own stated wish, and the owner's permission covers what they name
and approve.

**Rejected**: ignoring the robots file. On a live store that is what a careless crawler does.

## 5. Recognising a page

**Decision**: a pack file, `packs/<id>/explore.yaml`, gives each kind of page its hints (data model, `PageHint`). The
classifier in `explore/classify.ts` gives each page exactly one kind, in a fixed priority:
`sign_in`, `checkout`, `cart`, `product`, `category`, `search`, `home`, `other`. The first kind whose hints all hold
wins.

A hint can be:

- an address pattern (a path prefix or segment, such as `/product/`, `/products/`, `/category/`, `/categories/`);
- a required element (for example a product page needs a found `product.add_to_cart` candidate);
- a count (for example a category needs two prices or more);
- words.

The home page is the start address, or a language root (`/ar`, `/en`) on the same origin.

**Why**: FR-013 and Principle V. A store in another country, or one built on another platform, is described by data.
The demo store, the hand-built map and the first real store use the address patterns above.

**Rejected**:

- a score that adds hints up: it is harder to explain in the report than "this hint matched";
- page kinds built into the engine.

## 6. Order, sampling and the budget

**Decision**: a breadth-first queue, filled in this order:

1. the developer's named pages, in their order;
2. the start address;
3. links in the order they appear on each page.

Sampling and limits:

- **Per kind**: at most `per_kind` pages of each kind are opened (default 3; 1 for `home` per language). A link whose
  address already looks like a kind that is full is skipped before it is opened, by address patterns alone.
- **Budget**: counts the pages opened. Default 30, from 1 to 200.
- **Time cap**: default 10 minutes, from 1 to 60, enforced as in `runChecks` (a deadline checked before each load and
  raced against each step).
- **Pause**: at least one second between loads. Tests set it to zero through an internal option that the command line
  does not offer.

**Why**: FR-003, FR-004 and FR-011. The same store gives the same order, so SC-004 holds. Sampling keeps a
500-product store within 30 pages (SC-005).

## 7. Languages

**Decision**:

- **A page's language**: read from `<html lang>`.
- **The slots**: taken from the language of the pack's language-specific journeys (`applies_to.languages`, Arabic for
  `sa-commerce`), or the profile's first language when a pack names none.
- **Language roots**: a language root seen in links, such as `/en`, is opened once and recorded as that language's
  home. Nothing more is explored in that language unless the developer's languages include it.

**Why**: FR-012. The first real store redirects `/` to `/ar` and also has `/en`.

## 8. Finding candidates

**Decision**: `explore/candidates.ts` builds candidates for one element from the outline of a page of the element's
kind (the element's `page` in `explore.yaml`). It uses the pack's own words: `label_any`, `label_none` and `roles` from
`elements.yaml`, plus the explorer-only words in `explore.yaml`, for elements that have none. How a candidate is formed
depends on the element's type:

| Type | Example | How a candidate is formed |
|---|---|---|
| action | `product.add_to_cart`, `cart.checkout`, sort controls | an outline item whose role is in `roles` and whose text matches the element's words and none of its `label_none`. Find: `{role, name: text}`. When that name matches more than one element: the outline's `css`. Sort controls use `isSortControl` plus the direction words of `explore.yaml`. |
| money | `checkout.vat`, `checkout.total`, `checkout.shipping` | a label item (dt, th, a label or the previous sibling) whose text matches the words, followed by a value that reads as money. Find: `{role: <value's role>, after: <label text>}`, or `{css, after}` when the value has no role. |
| money, many | `checkout.items`, `catalogue.prices` | the selector the outline gives the repeated value items, when it matches two items or more that read as money, and none of their labels matches `label_none`. Find: `{css}`. |
| count | `search.results`, `search.results_variant` | the repeated cards that each hold a link to a product page. Find: `{css}` of the card. |
| text | `payments.mada` | an item whose text matches the words. Find: `{css}` of a list item, with `:has-text("<word>")` added when the selector matches several. |
| field | `search.input`, the contact fields | an input whose role is searchbox or textbox and whose label, placeholder or name matches the words. Find: `{css: input[name=…]}` when the name is unique, else `{role, name}`. |
| layout | `layout.page` | always `{css: "html"}` on the Arabic home page, as in the hand-built map. |
| link | `trust.returns` | not mapped: it is read from the served page (`STATIC_TYPES`). The explorer only records whether the home page links to it. |

**Order (FR-014 and FR-015)**: role and name first, then `after`, then `css`. Within the same order, a candidate on a
page opened earlier comes first. Two candidates in the same position are a tie.

**Validation**: every candidate is turned into a map entry and checked on the live page with `resolveElement`. Only
`found` survives. This applies the exactly-one rule, the `label_none` guard, and, for actions, the live facts that a
run uses. A candidate that fails is listed as rejected, with the resolver's reason.

**Look-alikes**: an element's `label_none` is its look-alike list. The look-alike variant proves it: the shipping-tax
row, plus the wishlist button and the VAT registration line this plan adds.

**Why**: the hand-built demo map shows what a good entry looks like (`role`/`name` for buttons, `after` for summary
values, `css` for repeated items and inputs). The resolver is the only judge of "finds exactly one", so a proposal
cannot be valid on paper and stale on the page.

**Rejected**:

- `css` first: it breaks when the store's theme changes, which the redesign variant proves;
- a learned ranking: Principle IV.

## 9. Slots and the search word

**Decision**: the slots, in order:

- **`arabic_home`**: the home page in the journeys' language.
- **`category`**: the first category page whose sort controls and two or more prices were found.
- **`product`, `second_product`**: the first two product pages whose `product.add_to_cart` was found, is enabled, and
  has no unselected required choice (a `select`, or a radio group, inside the same form). A product that needs a
  choice is skipped, and the report says so.
- **`search_page`**: the first page of kind `search` whose `search.input` was found, else the home page when the
  search box is in its header. The first real store disallows `/search` in its robots file, so the home page is the
  likely answer there.
- **`search_term`**: words from the product names seen are split, folded, and kept when they are Arabic letters only,
  at least 3 letters long, not on the pack's `stop_words`, and `spellingVariant` gives them a second spelling. The most
  frequent wins, and ties go to the first seen. None means no slot, and the report says why.

**Why**: FR-018 and the edge case "no usable product". The search-spelling rule cannot be tested with a word that has
only one spelling.

## 10. Proposing journeys

**Decision**: `proposeScenarios` is called unchanged with the found slots. Its result is then kept only for the
journeys that feed the developer's interests.

A journey feeds a rule when the rule needs an element whose `explore.yaml` page is one of the journey's step pages.
All of this is data:

- the rule's `needs`;
- the element's page;
- the template's step `page` names.

The journey that types contact details is proposed only when the profile holds `contact`. Journeys that add to the
cart are proposed even when the cart is not allowed: proposing presses nothing, and the developer may want them for
runs. The report notes it.

**Why**: FR-020 and FR-029. This does the same job as the README's "Rules it feeds" table, but from data.

## 11. Interests

**Decision**: interests are the pack's rule groups, the part of a rule id before the first dot (`groupOf` in
`profile.ts`). For `sa-commerce` these are `arabic`, `catalogue`, `checkout`, `payments`, `search` and `trust`. The
same groups are already what the profile's `scope` uses.

- **Default**: the profile's `scope`, or every group.
- **Contact forms**: their rules are in `checkout`. Their journey is governed by `contact` (section 10).

**Why**: FR-029. It reuses a grouping that already exists and that every pack has, with no new rule field.

**Rejected**: a `group:` field in every rule file. It would need 15 file edits and a schema change, and say what the
id already says.

## 12. The second pass: pages behind a step

**Decision**: when `meyar.scenarios.yaml` holds approved web journeys, `meyar explore` walks each of them at most once,
after looking around.

- **The walk**: `runScenario` with the run's session (payment latch, request filter, walls, time cap) and an
  `afterPage` hook. On each page the hook outlines it and finds candidates for the elements whose `explore.yaml` page
  is the step's `page` name.
- **No classifier**: the journey says which page it is on. Only the sign-in and wall checks run.
- **Going one page further (FR-025)**: the map given to `runScenario` is a live object that holds the accepted map plus
  the single best candidates found so far in this walk. A step that needs an element not yet in the accepted map (for
  example `cart.checkout`) can therefore use the candidate just found on the page before. It still passes the
  `ActionGate` and `intentAllows` checks of every press. A tie or a missing candidate leaves the element out, and the
  walk stops there as a stale step would.
- **The cart**: a journey with `add_to_cart` is walked only when the preferences allow the cart. When the profile's
  stage is `live` or the mode is `audit`, the cart defaults to not allowed.
- **Contact**: the journey that types contact details is walked only when `contact` is set.
- **Counting**: presses are counted by verb from the `StepRecord`s, and add-to-cart is reported on its own line.

**Why**: FR-024 to FR-027. With this, the demo store's checkout is mapped with one add-to-cart press (SC-008),
where the real app needed six.

## 13. The proposed map and accepting it

**Decision**:

- **`meyar.map.proposed.json`**: a valid map file under the existing `MapFileSchema`, holding `store`, `slots` and
  `elements`. It never contains an absent entry (FR-016).
- **The marks**: same, new or different from `meyar.map.json`, and every candidate, live in the exploration's
  `explore.json`, not in the map file.
- **`meyar map accept [<element-id>…] [--all] [--slots]`**, a new subcommand beside `map check`:
  - a new element is added;
  - a same element is left as it is;
  - a different element is replaced only when its id is named;
  - an absent entry is never added, changed or removed;
  - slots are written only with `--slots`, or when the map has none.
- **Writing**: atomic, with the previous map kept as `meyar.map.previous.json`, the way `meyar_map_save` does it.

**Why**: FR-019 to FR-022. A proposed map that is a valid map file can be read by every tool that reads maps, and the
existing `meyar map check --map meyar.map.proposed.json` works on it with no change.

## 14. Preferences

**Decision**: a new optional `explore:` block in `meyar.config.yaml` (data model, `ExplorePreferences`).

- **The interview**: `config/explore-interview.ts` asks six questions:
  1. interests;
  2. languages;
  3. the cart;
  4. pages and minutes;
  5. pages first;
  6. pages never.

  It runs the first time `meyar explore` runs for a project without an `explore:` block, and only when the command's
  input is a terminal. `MainDeps` gains `interactive`, taken from `process.stdin.isTTY`.
- **Writing the answers**: into the existing file through the YAML document API, which keeps comments. This is the
  method `scenarios/approve.ts` uses.
- **`--defaults`**: asks nothing.
- **No terminal** (MCP, CI): it asks nothing, uses the kept answers or the defaults, and prints which.
- **Options** that override a kept answer for one exploration:
  - `--interest <group>` (repeatable);
  - `--language`, which already exists;
  - `--cart <yes|no>`;
  - `--pages <n>`;
  - `--max-minutes`, which already exists; its range for explore is 1 to 60;
  - `--first <path|link>` (repeatable);
  - `--never <path>` (repeatable).

**Why**: FR-028 and FR-030, and the owner's answer Q1 A. `meyar init` and its nine-question test are untouched.

**Rejected**: an isatty check hidden in `io.ask`. It would change `init`'s behaviour today, where a closed input means
"take the default".

## 15. The exploration folder and report

**Decision**: `meyar explore` always writes a folder, default `meyar-explore/`, set with `--out` as `map check` does.
It holds:

- **`explore.json`**: version 1, validated by its own zod schema (`report/explore-file.ts`).
- **`explore.html`**: offline, in Arabic and English, built with the report's existing styles and helpers.
- **`evidence/`**: `screenshot-N.jpg`, the outlined photos, and `screen-N.jpg`, a plain picture of each page opened.
- **`path.json`**: the pages in order, through `PathRecorder`.

Store text in `explore.json` (link names, candidate text, page titles) is cleaned and cut to 80 characters, as the
outline does. The file starts with the untrusted notice that the outline uses. Exit codes:

- **0**: a proposal was written, even a partial one;
- **2**: it could not explore (an invalid option, an invalid pack or config, a wall or a failure on the first page, a
  pack with no `explore.yaml`).

The new Arabic text goes in `explore/text.ts` (`Bilingual`), with each string added to the Arabic review sheet,
section I, from row 124.

**Why**: FR-023 and FR-039. Keeping every photo means the developer and the AI layer judge the same pictures.

## 16. Agent surfaces

**Decision**:

- **Two new MCP tools**, for thirteen in all:
  - `meyar_explore`: the address is checked by `checkAddress`, as for `meyar_inspect`. It writes the two proposal files
    and `meyar-explore/`, and returns a summary that starts with the untrusted notice;
  - `meyar_map_accept`: code proposals only. It cannot touch an absent entry, and it cannot accept a model's opinion,
    which lives in `meyar-proposals/` (section 17).
- **The manifest**: `mcpb/manifest.json` lists both tools.
- **Text to update**: the "eleven tools" wording in the README, `agents/README.md`, `agents/claude-project.md` and
  `agents/chatgpt.md`, and the tests that compare them.
- **The skill**: `plugins/meyar/skills/check/SKILL.md` starts with exploring, and then uses `inspect` for what the
  report says was not found.

Both tools follow the existing tools' shapes, so no new fact about MCP or the bundle format is needed. If the build
needs one, it is taken from the current official documentation and the date is recorded, under the constitution's
platform rule.

**Why**: FR-031 and FR-032.

## 17. The AI layer's opinion

**Decision**: a new action, `meyar ai choose <exploration-folder>`, used for each element with more than one candidate,
including ties and candidates that were rejected.

- **Requests**: one request per candidate photo. The client takes at most one picture per request (`AskRequest`). The
  request asks whether the outlined element is the element described, and the answer is `yes`, `no` or `unsure`.
- **The description**: the element's id, its type, and the titles of the rules that need it. That is rule wording, not
  page text.
- **The opinion**: it names a candidate only when exactly one candidate got `yes`.
- **What is sent**: only photos in the exploration's `evidence/` that no contact detail was typed before (`path.json`
  marks them, as for a run).
- **Caps and model naming**: the layer's existing caps, settings, key handling, model line and `--dry-run` apply.
- **The agent route**: `interface: agent` writes `ai/worklist.json` in the exploration folder and sends nothing.
  `meyar ai import <exploration-folder>` reads `ai/answers.json`, with the same sha256 checks.
- **Storing the opinion**: as a proposal of a new kind, `map-element`, in `meyar-proposals/`.
  - `proposed_by.interface` may say `agent` for this kind.
  - The payload is the element id, the page and the candidate's find.
  - The code's own choice and reasons are copied beside it.
- **Accepting it**: only `meyar proposals accept <id>`, which runs only from the command line today, writes the
  element into `meyar.map.json` with the same rules as `map accept`.

**Why**: FR-033 and the owner's answer Q2 B. A yes or no per picture fits the one-picture client and the existing
caps. The choice is put together by code from those answers, and accepting it stays the developer's own act, as for
every proposal of the layer (spec 004).

**Rejected**:

- one request with several pictures: the client and its tests allow one;
- a composite picture: it is new image code, and a model reads a crop of a page less reliably than the page.

## 18. Apps (story 5, built last)

**Decision**: `meyar explore --platform android|ios` works with no taps.

1. **Start**: it launches the app and reads the start screen.
2. **Deep links**: it opens each deep link in the developer's `first` list. These are validated as `--open` validates
   them: `REFUSED_SCHEMES` on Android, the declared `ios.url_schemes` on iOS. A link whose path names the cart,
   checkout, payment or account is not opened in this pass (section 3).
3. **Reading**: each screen is read with the existing app outline. The `explore.yaml` words classify it (app screens
   have no address patterns), and candidates come from the outline items' `find`.
4. **Second pass**: it walks the approved app journeys with the app runner's `afterPage`, as `checkAndroidMap` and
   `checkIosMap` do.
5. **Production**: `resolveBackend` applies exactly as for a run. Production needs `--confirm-production`, and the
   read-only level walks only `open` and `sort` journeys (spec 006).

**Why**: FR-034, FR-035 and FR-040, and the owner's answer Q3 A. Android has no key for declared deep links today, so
the developer's list of pages to open first is that list (spec change S3).

## 19. The demo store and the proof

**Decision**: additions to `fixtures/demo-store/`. None of them changes the hand-built map's results.

- **`/robots.txt`**: always served. It disallows `/private/`, and a page `/private/` counts its visits.
- **A new trap, `action-links`**: the footer gains:
  - a GET add-to-cart link, `/cart/add?product=<slug>`;
  - `/logout`;
  - `/account/delete`;
  - `/newsletter/subscribe`.

  Each route counts its requests in `state.requestCounts`. A test asserts that every count is zero after every
  exploration.
- **A new variant, `many-products`**: one category lists 500 product links, numbered pages `?page=N` with no last
  page, and filter links.
- **A new trap, `bot-wall-everywhere`**: every page is the existing bot-wall page. Today's `bot-wall` replaces only
  the checkout, and story 6 needs a wall on the first page.
- **The `look-alike` variant gains** a wishlist button, "أضف إلى المفضلة", beside add-to-cart, and a "الرقم الضريبي"
  line beside the VAT line.
- **An English test store** (spec change S1): the demo store has no English page. A small static site under
  `packages/checks/tests/fixtures/explore-en/`, served by `startSite`, and a test pack with English words only, prove
  that the words are data (SC-009).

**Why**: Principle VII. Every new limit has a trap, and the map is tested against the redesign and the look-alikes.

## 20. The constitution

**Decision**: no principle changes in meaning. One PATCH, 8.0.1, is drafted for the owner, because Principles II and IV
say "a run" where the AI layer may read pictures and files:

- Principle II: "only the pictures a run **or an exploration** saved";
- Principle IV: "work only on files a run **or an exploration** already wrote".

It is wording only, but an amendment needs the owner's approval. It lands with the one landing of this spec.

**Why**: the spec's assumption that an exploration counts as a run. Writing it down beats relying on a reading.

## 21. Sizes

| Item | Size |
|---|---|
| New source | about 2,200 lines in `explore/`, plus about 400 in edits elsewhere |
| New tests | about 1,800 lines |
| New pack file | `explore.yaml`, about 120 lines |
| Page budget | 30 pages; at 5 to 10 seconds a page with photos, 3 to 5 minutes, inside the 10-minute default cap |
| Photos per element | at most 3 (the chosen one and two rejected), and one plain picture per page |
