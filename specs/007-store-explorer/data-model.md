# Data model: Store explorer

**Spec**: [spec.md](spec.md) | **Research**: [research.md](research.md)

Every file below is validated by a strict zod schema. An invalid file stops the command before any store is visited,
naming the file, the field and the line (`FileError`, Principle V).

## ExplorePreferences: the `explore:` block of `meyar.config.yaml`

| Field | Type | Default | Notes |
|---|---|---|---|
| `interests` | list of rule groups | the profile's `scope`, else every group of the pack | A group must exist in the pack; an unknown one is an error. |
| `languages` | list of language codes | the profile's `languages` | |
| `cart` | `yes` or `no` | `no` when `stage: live` or `mode: audit`, else `yes` | Governs only the explorer's walks (FR-026). |
| `pages` | whole number, 1 to 200 | 30 | Page budget. |
| `per_kind` | whole number, 1 to 20 | 3 | Pages of each kind. |
| `max_minutes` | whole number, 1 to 60 | 10 | Time cap. |
| `first` | list of paths or deep links, up to 20 | empty | Opened first, never subject to the robots file. |
| `never` | list of paths, up to 50 | empty | Prefix match. |

Written by the first-run interview, or by hand. Read by `meyar explore`. Command-line options override a field for one
exploration (FR-030).

## Pack: `packs/<id>/explore.yaml` (new, optional)

```yaml
version: 1
pages:                       # PageHint per kind; kinds and priority are fixed (research 5)
  product:
    paths: [/product/, /products/, /p/]
    has: [product.add_to_cart]      # an element that must be found on the page
  category:
    paths: [/category/, /categories/, /collections/, /c/]
    min_prices: 2
  search:
    paths: [/search]
    has: [search.input]
  cart:     { paths: [/cart, /basket] }
  checkout: { paths: [/checkout] }
  sign_in:  { paths: [/login, /sign-in, /signin, /register, /account] }
elements:                    # ElementHint: where to look, and words for elements that have none in elements.yaml
  product.add_to_cart: { page: product }
  catalogue.sort_price_asc:  { page: category, words: [من الأقل, الأقل سعرا, low to high, lowest] }
  catalogue.sort_price_desc: { page: category, words: [من الأعلى, الأعلى سعرا, high to low, highest] }
  catalogue.prices: { page: sorted }
  search.results: { page: results }
  # ...one entry per element of elements.yaml
variant_params: [sort, order, orderby, page, p, filter, price_min, price_max, in_stock, on_sale]
never_follow: []             # words added to the engine's ACTION_LINK_WORDS; a pack cannot remove any
stop_words: [من, في, على, مع]  # never proposed as the search word
```

Rules on these hints:

- An `elements` key must exist in `elements.yaml`.
- An element's `page` must be a page kind, or a step `page` name used by one of the pack's templates.
- `has` must name elements of that page.
- Every element of `elements.yaml` has an entry, except `link` elements, which are read from the served page.

`elements.yaml` is not changed. Its `label_any`, `label_none` and `roles` stay the resolver's guards, and they are also
the explorer's first words. `label_none` is the look-alike list (research 8).

## Exploration: `meyar-explore/explore.json`

| Field | Type | Notes |
|---|---|---|
| `version` | `1` | |
| `notice` | string | The untrusted notice of the outline. |
| `meyar` | `{version}` | |
| `started`, `finished` | ISO time | |
| `store` | address | |
| `platform` | `web`, `android` or `ios` | |
| `mode`, `stage` | from the profile | |
| `pack` | `{id, version}` | |
| `preferences` | ExplorePreferences | As used, after overrides; `source` per field: `kept`, `option` or `default`. |
| `backend` | as in an app report | Apps only (spec 006). |
| `pages` | PageFound list | In the order opened. |
| `skipped` | `{reason: count}`, plus the first 50 `{address, reason}` | Reasons: `off_site`, `action`, `robots`, `never`, `variant`, `kind_full`, `budget`, `time_cap`, `file`. |
| `walks` | JourneyWalk list | Second pass. |
| `presses` | `{open, search, sort, add_to_cart, checkout, fill_contact}` | All zero after a first pass. |
| `elements` | ElementResult list | One per element of the pack. |
| `slots` | `{name: value}` | The proposed slots. |
| `journeys` | `{proposed: [id], not_proposed: [{id, why}]}` | |
| `findings` | StoreFinding list | |
| `stopped_by` | `done`, `budget`, `time_cap`, `wall` or `error` | |

### PageFound

`{n, address, kind, language, hints: [string], title (≤80, untrusted), screen: "evidence/screen-N.jpg", wall: null|"login"|"bot"|"otp"}`

### ElementResult

| Field | Values |
|---|---|
| `element` | element id |
| `status` | `proposed`, `tie`, `not_found` (with `looked_on: [page n]` and `looked_for: [words]`), `not_looked_for` (with `why`: `interest` or `cart_not_allowed`), or `not_reached` (no page of its kind was opened) |
| `compared` | `new`, `same` or `different`; only when `meyar.map.json` exists |
| `chosen` | Candidate or null |
| `others` | Candidate list (rejected or tied) |

### Candidate

`{id: "c<N>", page: n, page_name, find: Find, order: "role"|"after"|"css", text (≤80, untrusted), photo: "evidence/screenshot-N.jpg", hints: [string], verdict: "chosen"|"tie"|"rejected", why}`

`why` for a rejected candidate is one of:

- the resolver's reason: `element_ambiguous`, `element_not_found` or `wrong_kind`;
- `look_alike`;
- `needs_a_choice`;
- `disabled`;
- `lower_order`.

### JourneyWalk

`{journey, walked: true|false, why_not: null|"cart_not_allowed"|"no_contact"|"not_approved"|"time_cap", steps: [StepRecord], stopped_at: null|{step, reason}, used_proposed: [element ids]}`

### StoreFinding

`{kind: "unnamed_control"|"price_in_picture"|"in_frame"|"covered"|"links_not_links"|"needs_a_choice", page: n, text (≤80, untrusted), photo?}`

Findings are not checks. They have no result and no score.

## Proposed map: `meyar.map.proposed.json`

A file valid under the existing `MapFileSchema`: `{version: 1, store, slots, elements}`, plus `android` or `ios` for an
app exploration. It holds only `chosen` candidates. It never holds an absent entry.

## Proposed journeys: `meyar.scenarios.proposed.yaml`

The existing proposal format (`renderProposals`). It is unchanged.

## Model opinion: `meyar-proposals/<id>.yaml`, kind `map-element` (new kind)

```yaml
kind: map-element
id: map-element-checkout-total-1
proposed_by: { model: <name>, interface: messages|chat|agent, on: 2026-12-10, from: meyar-explore }
reason: "one candidate answered yes, the others no"       # built by code from the answers
needs_map_entry: []
payload:
  element: checkout.total
  page: checkout
  find: { role: definition, after: الإجمالي }
  code_choice: null                    # the explorer's own choice, or null for a tie
  answers: [{candidate: c4, photo_sha256: ..., answer: yes}, {candidate: c5, photo_sha256: ..., answer: no}]
```

Accepted only by `meyar proposals accept <id>`, from the command line. Accepting writes the element into
`meyar.map.json` with the rules of `map accept`.

## States

**Exploration**: `started` → `looking around` → (`walking journeys` if any are approved) → `proposing` → `written`.

- A bot wall at any point goes to `written`, with `stopped_by: wall`. On the first page only the report is written,
  and the exit is 2.
- The budget or the cap goes to `proposing`.
- An error before the first page gives exit 2, and nothing is written.

**Element**: `not_looked_for`, or `not_reached`, or `not_found`, or `tie`, or `proposed`.

- After accepting, the element is in the map.
- `proposed` with `compared: different` stays out of the map until its id is named.
