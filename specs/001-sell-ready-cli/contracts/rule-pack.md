# Contract: rule pack

```text
packs/sa/
├── pack.yaml          # id, country, version, currency, vatRate
└── rules/*.yaml       # a list of rules per group
```

```yaml
- id: payments.mada
  group: payments
  kind: payment-method
  severity: blocker
  title: { ar: "الدفع عبر مدى", en: "mada payment" }
  fix:   { ar: "فعّل مدى من بوابة الدفع.", en: "Enable mada in your payment gateway." }
  params:
    names: ["mada", "مدى"]      # matched only in payment areas and payment logos
    require: offeredAtCheckout
```

## Rule kinds

| Group | Kind | Main params | Decided by |
|---|---|---|---|
| arabic | `page-direction` | expected direction and language | code |
| arabic | `layout-overflow` | viewport widths | code |
| arabic | `clipped-text` | tolerance in pixels | code |
| arabic | `icon-mirroring` | | model |
| search | `search-spelling` | variant families | code |
| search | `search-brand` | | code, brand pair may come from the model |
| catalogue | `sort-order` | direction | code |
| catalogue | `price-currency` | accepted markers | code, model for an image symbol |
| catalogue | `product-images`, `stock-status`, `add-to-cart` | wording lists | code |
| checkout | `vat`, `totals` | rate, tolerance | code |
| checkout | `address-accepted`, `phone-accepted` | written forms | code |
| payments | `payment-method` | names, `advertised` or `offeredAtCheckout` | code |
| trust | `policy-page` | link words, text patterns | code, model if wording is unclear |
| trust | `contact-details`, `business-registration` (also records any VAT number shown) | patterns | code |
| any | `text-present` | page, words | code |
| testmode | `test-payment` | success wording | code, model if unclear |

## What can be changed without code

Wording, params, severity, `enabled`, and new rules of any kind above. Safety word lists, site scope
and test-card handling are **not** part of a pack.

## Errors

Unknown kind, unknown or missing param, duplicate id, missing language, or a `legal: true` rule
without `source` stops the run, naming file, rule id and line.
