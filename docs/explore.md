# The store explorer

`meyar explore` finds the pages and elements of your store, and proposes a store map and journeys for you to read.
You do not have to write the map by hand first. Code finds and chooses. You decide what is accepted. Only the journeys
you approve are walked.

Use it first on a new project. The rest of this page says what it opens, what it writes, what it never does and what
it cannot do.

## What it does

- It opens your store's own pages, one at a time. For each page it reads the kind of page (home, category, product,
  search, results, cart, checkout, sign-in or other) and the elements the rules read.
- It proposes a map, `meyar.map.proposed.json`, and journeys, `meyar.scenarios.proposed.yaml`. It writes a report you
  can open offline.
- It never changes `meyar.map.json` or `meyar.scenarios.yaml`. You accept the map and approve the journeys yourself.
- The same store gives the same proposal, apart from the times and dates.

The pack must have an `explore.yaml`. It holds the words and page kinds the explorer reads. A pack without one is
refused, and the command exits 2.

A page's kind comes first from its address and what it holds: a product page of the `sa-commerce` pack has `/product/`,
`/products/` or `/p/` in its address and an add-to-cart button. Many stores use addresses no pack can list, such as
`/ar/<name>/p842274539`. A page that matches no kind by its address is read by its contents alone: it is a product when
it declares itself one (in its schema.org data or its `og:type`) and holds an add-to-cart button, and a category when it
lists two prices or more and does not declare itself a product. Search, cart, checkout and sign-in pages are only known
by their addresses. The report shows `by content` among the hints of a page read this way.

## The two passes

**Looking around** is the first run. The explorer loads addresses and reads the pages it gets. It presses nothing,
clicks nothing, types nothing, submits no form, dismisses no banner and loads no more items. It opens the pages you name
first, then your start address, then the links it finds, in the order they appear. It opens one page at a time, and it
waits at least one second between page loads.

It opens at most 3 pages of each kind (for example 3 categories and 3 products), so a store with 500 products is not
read as 500 pages. A page read by its contents teaches the explorer its address's shape (`/ar/<name>/p<digits>`, or
`/ar/brands/<name>`), and once its kind is full, addresses of that shape are not opened. It stops at the page budget or the time cap, whichever comes first. The report then says which kinds
of page it did not reach, and why.

**Walking the approved journeys** is the second run. After you approve journeys, run `meyar explore` again. The explorer
walks each approved journey once. The journey's own steps are taken under the same safety layers as `meyar run`: the
payment latch, the request filter, the walls and the time cap. On each page a step lands on, it looks for that page's
elements. This is how the search results, the sorted list, the cart and the checkout are read. A journey that adds to
the cart is walked only when your preferences allow the cart. Each add-to-cart press is counted in the report.

## Your preferences

### The first run

The first time you run `meyar explore` in a project that has a `meyar.config.yaml`, at a terminal, it asks six questions:

1. Which rule groups you care about. For `sa-commerce` these are `arabic`, `catalogue`, `checkout`, `payments`,
   `search` and `trust`. Answer with some of them, or `all`.
2. Which languages to explore, as two-letter codes such as `ar en`.
3. Whether a later exploration may walk journeys that add to the cart: `yes` or `no`.
4. The page budget (1 to 200 pages) and the time cap (1 to 60 minutes).
5. Pages to open first: paths that start with `/`, or links. Up to 20, or `none`.
6. Pages never to open: paths that start with `/`. Up to 50, or `none`.

The answers go into `meyar.config.yaml` as an `explore:` block. The comments in the file are kept. The explorer does not
ask again. It prints `Saved your answers in meyar.config.yaml (explore).`

`--defaults` asks nothing and uses the defaults. When there is no terminal to answer, as in CI or when an agent runs the
command, the explorer does not wait. It uses the answers already kept, or the defaults. When there is no `explore:`
block and it does not ask (no terminal, `--defaults`, or no config file), it prints
`No questions asked: using the defaults (no explore section in meyar.config.yaml).`

`meyar init` does not ask these questions. Running `meyar init` first is still the way to set your profile: the stage,
the mode and the languages. The explorer reads them.

### The `explore:` block

```yaml
explore:
  interests: [arabic, search]
  languages: [ar, en]
  cart: no
  pages: 30
  max_minutes: 10
  first: [/category/coffee]
  never: [/account]
  per_kind: 3 # not asked by the interview; set it by hand. No command-line option sets it.
```

`meyar run` never reads these answers. Only `meyar explore` does.

### The defaults

| Answer        | Default when nothing is kept or given                                                      |
| ------------- | ------------------------------------------------------------------------------------------ |
| `interests`   | every rule group of the pack, or the profile's `scope` when the profile has one            |
| `languages`   | the profile's languages                                                                    |
| `cart`        | allowed, except on a live store (`stage: live`) and in audit mode, where it is not allowed |
| `pages`       | 30 pages, from 1 to 200                                                                    |
| `per_kind`    | 3 pages of each kind                                                                       |
| `max_minutes` | 10 minutes, from 1 to 60                                                                   |
| `first`       | none                                                                                       |
| `never`       | none                                                                                       |

The cart rule matters most on a real store. On a live store, or in audit mode, nothing is added to the cart unless you
say so: in the answers, or with `--cart yes` for one exploration.

### Options for one exploration

An option on the command line changes one answer for that one exploration. It does not change the kept answers.

```bash
meyar explore https://your-store.example --interest checkout --interest arabic --pages 20
meyar explore https://your-store.example --cart no --never /account --first /category/coffee
```

| Option                 | Changes       | Notes                                                 |
| ---------------------- | ------------- | ----------------------------------------------------- |
| `--interest <group>`   | `interests`   | repeatable                                            |
| `--language <code>`    | `languages`   | repeatable                                            |
| `--cart <yes\|no>`     | `cart`        |                                                       |
| `--pages <n>`          | `pages`       | 1 to 200                                              |
| `--max-minutes <n>`    | `max_minutes` | 1 to 60                                               |
| `--first <path\|link>` | `first`       | repeatable; a page opened even where robots closes it |
| `--never <path>`       | `never`       | repeatable                                            |

Other options: `--out <folder>` names the exploration folder, `--proposal-out <file>` names the proposed journeys,
`--pack`, `--config`, `--map` and `--scenarios` work as they do for `meyar run`, `--defaults` asks nothing, `--json`
prints the exploration as JSON instead of the summary, and `--no-sandbox` works as it does for `meyar run`.

In audit mode the address must be the store that the permission in your config names. Any other address is refused
with exit 2.

## What it writes

The proposal goes to the project folder. The proposed map is written beside your map file, and the proposed journeys
go to `meyar.scenarios.proposed.yaml`, unless you name another file with `--proposal-out`.

- `meyar.map.proposed.json`: the proposed map. It is a valid map file, so `meyar map check` can read it. It holds the
  slots and the elements found. It never holds an element marked as absent.
- `meyar.scenarios.proposed.yaml`: the proposed journeys. Each one is filled with the paths the explorer found. It
  proposes only journeys whose slots were found, and which feed the rules you care about.

The exploration folder, `meyar-explore/`, holds the report:

- `explore.html`: the report. It works offline, in Arabic and English.
- `explore.json`: the same facts, for scripts and for your coding agent. It marks each element as the same as, new, or
  different from `meyar.map.json`, and it lists every candidate with the reason for the one chosen. The address of each
  page opened is in `pages[].address`.
- `evidence/`: a photo of each candidate, with an outline round the element.

The report lists:

- the profile, the preferences and the pack;
- each page opened, with its address, its kind and the hints that matched;
- the links not followed, counted by reason, and the first 50 of them with their reason;
- each element: the one chosen, the ties, the look-alikes rejected and the reason, and the elements not found, with
  what was looked for and on which pages;
- each approved journey walked, and the presses by kind;
- what the explorer could not read on the store, such as a control with no name or a price shown only in a picture;
- the time used, and what stopped the run.

The report is not a run report. It holds no rule results and no score.

## The summary and the exit codes

The command prints a summary like this:

```text
Explored https://your-store.example in 1m 42s: 14 pages opened (budget 30), 37 links not followed (action 6, robots 2, variant 21, kind full 8).
Presses: none.
Proposed: 15 elements, 6 slots, 4 journeys. Ties: 1 (catalogue.sort_price_asc). Not found: 2 (product.price, catalogue.items). Not looked for: 6 (cart not allowed).
Map: meyar.map.proposed.json   Journeys: meyar.scenarios.proposed.yaml   Report: meyar-explore/explore.html
Next: read the report, then `meyar map accept --all` and `meyar scenarios approve --from meyar.scenarios.proposed.yaml`.
```

A second run adds a line: `Walked 3 approved journeys. Presses: add to cart 1, checkout 1, sort 1, search 2.`

The exit codes:

- **0**: a proposal was written. A partial one counts: the budget, the time cap or a wall after the first page may have
  stopped the run early.
- **2**: nothing was proposed. This happens with an invalid option, config, map or pack; a pack without `explore.yaml`;
  an audit address that is not the store the permission names; a failure on the first page; or a bot wall on the first
  page. In the last case only the report is written, and it names the wall.

A link the explorer does not follow has one reason: `off site`, `action`, `robots`, `never`, `variant` (it changes only
the sort, the filter or the page number), `kind full` (enough pages of that kind are open), `budget`, `time cap`,
`file` (a download) or `language` (a language you did not choose).

## Accepting the proposal

1. Read `meyar-explore/explore.html`. Check each element and its photo, and each element that was not found.
2. Accept the map:

   ```bash
   meyar map accept --all --slots
   ```

   - `--all` accepts every new element. An element that is different from your map is replaced only when you name its
     id, for example `meyar map accept checkout.vat`.
   - `--slots` also writes the proposed slots. Without it, slots are written only when your map has none.
   - Accepting never writes an entry that says an element is absent. It keeps the previous map as
     `meyar.map.previous.json`.
   - It prints one line per element: `added`, `replaced`, `same` or `left (different: name it to replace)`.

3. Approve the journeys you want. You read each one, and answer `yes` to approve it:

   ```bash
   meyar scenarios approve --from meyar.scenarios.proposed.yaml
   ```

4. Explore again, so the second pass walks the approved journeys. Then accept what that pass proposed:

   ```bash
   meyar explore https://your-store.example
   meyar map accept --all
   ```

5. Run Meyar:

   ```bash
   meyar run https://your-store.example --all
   ```

Approving journeys is always your own act. No agent can approve one for you.

## Covers and entry steps

A cover is what sits over a page: a cookie banner, a country dialog, a sheet, or a frame of another site. The explorer
does not close it. An entry step is the approved press or choice that gets past it, and the explorer never runs one.
To see only what covers a page, run `meyar inspect <address>/<path> --cover`. It presses nothing. A cover inside another
site's frame cannot be pressed, so the checks under it end as "could not test". [`docs/setup.md`](setup.md) says how
entry steps are proposed and approved, with `meyar setup`.

## What it never does

- It never pays and never places an order. No verb Meyar has does either.
- It never submits a form.
- It never types a password or a one-time code. While looking around, it types nothing. In a walk, it types only the
  search words of an approved search, and your own contact details from the `contact` block of `meyar.config.yaml`.
- It never passes a CAPTCHA, a bot challenge or a wall. It stops there, writes what it has, and says so.
- It never signs in. A page that asks for sign-in is recorded as behind sign-in, and nothing past it is explored.
- It never opens a link that adds to the cart, deletes something, signs out or subscribes. It checks the address, the
  parameter names and the link's name. When it cannot tell what a link does, it does not open the link.
- While looking around, it never opens the cart, checkout, payment, account, order or sign-in pages. Only an approved
  journey reaches them.
- It never follows a link that only changes the sort, the filter or the page number. The same page with other
  parameters counts once.
- It never leaves the store, and it never opens a second window. The run's own checks apply.
- It never proposes an element as absent. An element it does not find is listed as not found. Only you can confirm that
  an element is absent.
- It never writes `meyar.map.json`. Only `meyar map accept`, `meyar setup accept` and `meyar proposals accept` write it.
- It never walks a journey you have not approved, and it walks each approved journey once.
- In an app, it never taps, types or swipes outside an approved journey.

## What it cannot do

### An action behind a neutral address

The explorer decides from the address, the parameter names and the link's name. A link with a harmless address and a
harmless name can still change the store when a plain page request reaches the server. The explorer cannot see that.
This is the residual risk of looking around.

Name the pages you do not want loaded with `--never`, or in `never` in the block. Read the report after each run and
check which pages were opened.

### The robots file

For the links it follows, the explorer honours the store's robots file, as a crawler should. A link the file closes is
not followed, and the report lists it with the reason `robots`. A file that answers 404 allows everything. A file that
cannot be read, because the server errors or does not answer, closes every followed link.

The start address and the pages you name are yours to choose, so the explorer opens them even where the robots file
closes them. On a store that is a folder of a shared host, the robots file at the host's root is not the store's. The
explorer then follows no links, and the report says the robots file could not be read.

### A live store

The explorer loads the store's public pages on a live store, as a shopper's browser would. The store sees those
requests. The cart is off by default on a live store and in audit mode. Turn it on with `--cart yes` for one
exploration, or with `cart: yes` in the block, only where you accept that items will be added to the store's cart.

### A bot wall such as Cloudflare's

Meyar stops at a bot challenge, a CAPTCHA or a similar wall. It writes what it has, and the report says so. On the first
page the command exits 2, and the report alone names the wall. Meyar does not try to get past a wall, and it does not
disguise itself.

If your own bot protection lets your own runner through, that is a choice you make in your own settings. Meyar does not
make it and has no option for it.

### Apps

For an app, give `--platform android` or `--platform ios`, and no address: the app is the one your config names. The
explorer reads the app's start screen and the screens of the deep links you declare, in the pages to open first (the
`first` answer, or `--first`). On iOS a link's scheme must be one of the config's `url_schemes`. As on the web, a link
that names the cart, checkout, payment or account is not opened while looking around.

```bash
meyar explore --platform android --serial emulator-5554 --first meyardemo://home --first meyardemo://product/dates-sukkari
meyar explore --platform ios --defaults
```

It reads screens the way `meyar inspect` reads an app. It does not swipe, and it taps nothing outside an approved
journey. In the second pass it reads the screens that an approved journey lands on.

An app with no deep links declared is read from its start screen only. The report says that declaring deep links, or
approving journeys, would let the explorer see more. The app options work as they do for `meyar run`, under the rules
of spec 006: `--serial` and `--udid` choose the emulator or the Simulator, a production backend needs
`--confirm-production`, and `--production-scope` sets its level. On production at the read-only level, the explorer
walks only the journeys that open and sort, and presses nothing that adds, saves or sends.

See [Android apps](android.md) and [iOS apps](ios.md) for the setup.

## The AI layer's choice: `meyar ai choose`

When an element has more than one candidate, the optional AI layer can give its opinion. This is `meyar ai choose`. It is
off by default, and it uses the same `ai` block and the same rules as `meyar ai review`. See [The optional AI layer](ai.md).

For each candidate, the layer is sent the candidate's photo and one question: is the outlined element the one
described? The question names the element, its type and the titles of the rules that need it. No page text is sent,
and no photo of a page reached after your contact details were typed. The layer answers `yes`, `no` or `unsure`. It
names a candidate only when exactly one of them got `yes`.

```bash
meyar ai choose meyar-explore --dry-run
meyar ai choose meyar-explore --max-images 20
```

The layer's choice is written as a proposal of the `map-element` kind. The proposal names the model that gave it, and
the code's own choice and its reasons are shown beside it. The proposed map does not change. Only
`meyar proposals accept`, on the command line, writes the chosen element into `meyar.map.json`, and no agent can run it
for you.

Its options are `--config`, `--dry-run` (which lists the photos it would send and sends nothing), `--max-images` and
`--max-minutes`. With `interface: agent`, Meyar sends nothing. It writes `ai/worklist.json` in the exploration folder,
and tells you to run `/meyar:ai-review` in Claude Code.
