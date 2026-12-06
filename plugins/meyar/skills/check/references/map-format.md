# The store map: `meyar.map.json`

```json
{
  "version": 1,
  "store": "my store (local dev)",
  "slots": {
    "product": "/product/dates-sukkari",
    "second_product": "/product/dates-medjool",
    "category": "/category/coffee",
    "search_page": "/search",
    "search_term": "قهوة",
    "arabic_home": "/"
  },
  "elements": {
    "product.add_to_cart": {
      "page": "product",
      "find": { "role": "button", "name": "أضف إلى السلة" }
    },
    "cart.checkout": { "page": "cart", "find": { "role": "link", "name": "إتمام الشراء" } },
    "checkout.vat": {
      "page": "checkout",
      "find": { "role": "definition", "after": "ضريبة القيمة المضافة" }
    },
    "checkout.total": { "page": "checkout", "find": { "role": "definition", "after": "الإجمالي" } },
    "checkout.items": { "page": "checkout", "find": { "css": ".summary-row.line-item dd" } },
    "checkout.fees": { "page": "checkout", "state": "absent", "confirmed": "2026-12-06" }
  }
}
```

## Slots

What the journeys need that is the store's own. Paths start with `/`; `search_term` is a few words, and for
`search.spelling` it must contain a letter that has another spelling (ة, أ, إ, ى) or the search step is not
run. `product` is the page of one product that can be added to the cart without choosing options.

## An element

- `page`: one lower-case word naming where it is read. It is the name used by a scenario step's `page`, so
  the element is read on the page that step reaches. Use the page names the proposed scenarios use
  (`product`, `cart`, `checkout`, `home`, `search`, `results`, `category`, `sorted`, `checkout_phone`,
  `checkout_address`).
- `find`, either:
  - `{ "role": "button", "name": "…" }`: an ARIA role and the accessible name. The first choice.
  - `{ "css": "…" }`: a CSS selector. Use only when no role and name tells the element apart.
  - `"after": "…"` may be added to either: the element that follows the text. Use it for a value shown
    beside its label (`definition` after "ضريبة القيمة المضافة").
- The locator must match **exactly one node**, unless the element's definition says `many` (the lines of
  a cart). The node must also carry the words the pack asks for (`labelAny`), or the map is stale.
- **Absent:** `{ "page": "…", "state": "absent", "confirmed": "YYYY-MM-DD" }`. Only the developer's own
  statement that the store does not have this, on the date they said it. It is what lets a rule fail for
  a missing element; without it a missing element is "could not test". `link` elements need no entry and
  are only ever listed this way.

## Contact details for checkout steps (in `meyar.config.yaml`)

```yaml
contact:
  phone: "05XXXXXXXX" # the developer's own test number; Meyar types its four written forms
  address:
    building_number: "1234"
    postal_code: "12345"
    additional_number: "5678"
```

These are typed into checkout fields only, never submitted, never printed in a report. Ask the developer
for them; do not make them up.
