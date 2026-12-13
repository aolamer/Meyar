# Pack format

```
packs/<id>/
  pack.yaml        id, version, countries, currency, constants
  elements.yaml    what each element is and the words it must carry
  rules/<id>.yaml  one rule per file, named after the rule
  scenarios/*.yaml journey templates
```

## pack.yaml

```yaml
id: sa-commerce # lower-case words joined by hyphens
version: 0.1.0
countries: [SA] # two-letter codes
currency: SAR
constants: # numbers a rule's expect may use by name
  rate: 0.15
```

## elements.yaml

```yaml
version: 1
elements:
  checkout.total:
    type: money # money | text | action | count | layout | field | link
    label_any: [الإجمالي, total] # the words the element must carry (compared folded)
    label_none: [المجموع الفرعي] # words that rule a node out
  checkout.items:
    type: money
    many: true # money or text only: every matching node must pass; money reads as the sum
  product.add_to_cart:
    type: action
    roles: [button, link] # the roles an action may have
  trust.returns:
    type: link # read from the served HTML by its words; never mapped, only confirmed absent
    label_any: [الاسترجاع, returns, refund]
```

| type     | what it is                       | readings (the first is what the bare id means)   |
| -------- | -------------------------------- | ------------------------------------------------ |
| `money`  | an amount in the pack's currency | `value`, `order` (needs `many: true`), `present` |
| `text`   | a piece of text                  | `present`                                        |
| `action` | something to press               | `present`                                        |
| `count`  | how many nodes match             | `count`, `present`                               |
| `layout` | the page's layout                | `direction`, `overflow`, `clipped`, `present`    |
| `field`  | an input the store validates     | `rejected`, `present`                            |
| `link`   | a link in the served HTML        | `present`                                        |
| `signal` | a count over the whole run       | `failed_calls` or `console_errors`, `present`    |

Readings: `value` the number read; `order` 1 if the prices rise, -1 if they fall, 0 if neither;
`count` how many; `direction` 1 right to left, 0 left to right; `overflow` pixels the page is wider
than the screen; `clipped` blocks of text cut off by their box; `rejected` how many values the
store's own validation refused while typing; `present` 1 if there, else 0.

A `signal` element has no map entry: it names `signal: failed_calls` (the page's calls to the store that failed) or
`signal: console_errors` (console errors and uncaught page errors), summed over the run. A rule may also name a call the
project maps in its own map, `call.<name>`, with no entry here: its readings are `made` (1 or 0), `status`, `answer_ms`
and `shape_errors`. Rules about calls belong to the project, in `meyar-rules/`, not to a country pack.

## A rule

```yaml
id: checkout.vat
title:
  ar: ضريبة القيمة المضافة (15%) تساوي الإجمالي × 15 ÷ 115
  en: VAT is 15% and equals the total × 15 ÷ 115
needs:
  - element: checkout.vat
    if_absent: not_applicable # fail | zero | not_applicable: what a developer-confirmed absence means
    if_zero: not_applicable # only not_applicable: what a zero reading means (money and count only)
  - checkout.total # a bare id means if_absent: fail
measure: checkout.vat # an element id, or { element: <id>, as: <reading> }
expect:
  equals: checkout.total * rate / (1 + rate) # equals | not_equals | at_least | at_most
  within: 0.05 # equals and not_equals only
severity: blocker # blocker weighs 3 in the score, advice 1
severity_by_stage: # optional: prototype | pre_launch | live
  live: blocker
applies_to: # optional; at least one key if present
  countries: [SA] # also: stages, flags, business_types, customer_types, languages, payment_methods, platforms
  platforms: [web, android] # web, android, or both; a rule that names none is for the web only
legal: true # only with a source
source: https://example.org/the-law
```

- `needs` lists every element the rule reads (1 to 12). An id the rule's `expect` names must be in `needs`
  or a pack constant.
- `applies_to.platforms` says where the rule runs: `web`, `android`, or both. A rule with no platform list is for
  the web only; on an Android run it is reported `not_on_platform`. A rule for Android lists `android`, and each
  element it reads must also have an entry in the Android part of the map.
- A rule that measures presence (`as: present`) decides absence itself: leave `if_absent` out.
- `measure.as: present` on an element confirmed absent by the developer reads 0, so `expect: equals: 1`
  fails. On a `link` it fails only when the developer confirmed the absence; a link that is not found is
  "could not test" until then.
- `flags` are facts the developer declares (`vat_registered`); a rule never guesses them from a store.

## Expression language (`expect` and `within`)

Numbers, element ids and pack constants, `+ - * /`, unary `-`, parentheses, and `round(x, digits)`,
`abs(x)`, `min(a, b, ...)`, `max(a, b, ...)`. Nothing else: a pack never runs code.

## A scenario template

```yaml
id: sort-by-price
title:
  ar: ترتيب قسم حسب السعر من الأقل إلى الأعلى
  en: Sort a category from the lowest price
applies_to:
  countries: [SA]
slots: [category] # filled from the developer's map `slots`
steps:
  - open: "{category}" # a path, given by a slot
    page: category
  - sort: price_asc # price_asc | price_desc
    page: sorted
```

Verbs: `open: <path>`, `search: <words>` (with `variant: spelling` to write the same words another way),
`sort: price_asc|price_desc`, `add_to_cart: true`, `checkout` (a bare word), `fill_contact: phone|address`,
`consent: accept` (the cookie banner's accept button, web only; with no banner the step goes on),
`open_item: { list: <element>, place: 1 }` (web only: the item at that place, 1 to 10, of a list; `page:` is required),
`choose: { element: <element>, option: <text> }` (web only: one option shown by a select or a list of choices),
`open_cart` (web only: opens the cart), `set_quantity: 3` (web only: 1 to 10, the cart's line),
`remove_from_cart` (web only: takes one item out of the cart), `apply_coupon: <code>` (web only: the cart's coupon),
`press: <element>` (web only: an action the project named, refused where a checkout control is visible),
`switch_language: en` (web only: the store's language control, `en` or `ar`), `back` (web only: one page back).
Every step after the first names the `page` where its result is read. A rule reads an element on the page a
scenario step reaches, so a rule and the scenario that reaches its element are written together.
