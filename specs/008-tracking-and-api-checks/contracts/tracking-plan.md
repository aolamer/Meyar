# Contract: the tracking plan, `meyar.tracking.yaml`

The martech expert's file. It is read at the start of `meyar run` and by `meyar tracking check`. An invalid plan stops
the command before any page is opened, naming the file, the event id and the line (FR-023). A plan presses nothing and
needs no approval (FR-024).

## Example

```yaml
version: 1

# Optional: addresses the pack does not know. Plan endpoints are matched before the pack's.
endpoints:
  - id: store_log
    platform: store
    hosts: [self]                    # the store's own host
    paths: [/_storefront/client-log]
    format: json
    event_field: event               # dot path in the JSON body
    params_field: data               # dot path to an object of parameters

events:
  - id: ga4-view-item
    platform: ga4
    name: view_item
    on: { page: product }
    params:
      currency: SAR
      value: { equals: product.price, within: 0.01 }
      items: present

  - id: ga4-add-to-cart
    platform: ga4
    name: add_to_cart
    on: { step: add_to_cart }
    times: once
    consent: after
    severity: blocker
    params:
      currency: SAR
      value: { equals: product.price, within: 0.01 }

  - id: meta-add-to-cart
    platform: meta
    name: AddToCart
    on: { step: add_to_cart }
    params:
      currency: SAR
      value: { type: number }
      ud[em]: present                # identifying: only presence may be planned

  - id: ga4-purchase
    platform: ga4
    name: purchase
    on: { page: checkout }           # listed as out of reach; never fails

  - id: store-search
    endpoint: store_log
    name: search
    on: { step: search }
    params:
      query: { pattern: "\\S" }
```

## Fields

| Field | Required | Rule |
|---|---|---|
| `version` | yes | `1` |
| `endpoints[]` | no | at most 20; fields as the pack's endpoints (contracts/pack-tracking.md); `id` must not repeat a pack endpoint id |
| `events[]` | yes | 1 to 300 |
| `events[].id` | yes | `^[a-z][a-z0-9-]*$`, unique; the result id is `tracking.<id>` |
| `events[].platform` or `.endpoint` | exactly one | a platform of the pack's endpoints (`ga4`, `meta`, `tiktok`, `snap`, `google_ads` in `sa-commerce`, `firebase` on apps) or an endpoint id of the plan |
| `events[].name` | yes | 1 to 100 characters, matched exactly (case-sensitive) |
| `events[].on` | yes | `{ page: <page name> }` or `{ step: open \| search \| sort \| add_to_cart \| checkout \| consent \| fill_contact }` |
| `events[].params` | no | name to expectation, at most 30 |
| `events[].times` | no | `once` or an integer 1 to 10; default one or more |
| `events[].consent` | no | `after` or `any` (default) |
| `events[].server_side` | no | `true` makes the event out of reach |
| `events[].severity` | no | `advice` (default) or `blocker` |
| `events[].applies_to` | no | as a rule's `applies_to`, including `platforms` |
| `events[].title` | no | `{ ar, en }`, each 1 to 300 characters |

### Parameter expectations

| Written | Passes when |
|---|---|
| `present` | the parameter is sent, with any value |
| a string or a number | the value sent equals it (a number compares as a number, within 0.000001) |
| `{ type: number \| string \| list }` | the value has that type (`list` for item arrays) |
| `{ pattern: <regex> }` | a string value matches it (Unicode, no flags; at most 200 characters) |
| `{ equals: <expr>, within: <n> }`, `{ at_least: <expr> }`, `{ at_most: <expr> }` | a number value compares as said with the expression, over the elements measured earlier in the same journey and the pack's constants, as rules use expressions |

A parameter named in the pack's identifying list may only be `present`. Any other expectation is refused at load.

Parameter names are as each parser reads them (research 2 to 5): Meta's `cd[value]` is `value`, its `ud[em]` stays
`ud[em]`; GA4's `cu` is `currency`; TikTok's `properties.value` is `value`. For GA4 items, a parameter `items` is the
list. `items.count` reads its length, and `items[0].price` and `items[0].item_id` read the first item's fields (research
2).

## What `on` matches

- `{ page: product }`: every visit that a step of an approved journey opened with `page: product`.
- `{ step: add_to_cart }`: the visit opened by each `add_to_cart` step, from the moment the step starts. An event sent
  on the press itself, before the next page, counts.

A plan event whose `on` no approved journey has is out of reach, with the reason `no_occurrence` (FR-022).

### Consent and `consent: after` (H1, M6, FR-021)

- An event marked `consent: after` that is sent before consent **fails only** when the same journey later has a
  consent step that found the banner and pressed it. That press proves the store asks for consent.
- Sent in a journey with no consent step, or one whose consent step found no banner, it is never a "before consent"
  failure. It is judged on its parameters only.
- `meyar tracking check` warns when no approved journey has a consent step after its first page. The "before consent"
  part of such an event is then out of reach (`no_occurrence`), and its parameters are still checked.

## Out of reach before the run (FR-022)

`meyar tracking check` and the start of `meyar run` list:

| Reason code | Events |
|---|---|
| `not_reachable_order` | the pack's order events (`sa-commerce`, GA4: `purchase`, `refund`; Meta: `Purchase`; TikTok: `CompletePayment`, `PlaceAnOrder`; Snap: `PURCHASE`) |
| `not_reachable_form` | the pack's form events (GA4: `add_payment_info`, `add_shipping_info`, `generate_lead`; Meta: `AddPaymentInfo`, `Lead`, `CompleteRegistration`, `SubmitApplication`, `Contact`; TikTok: `AddPaymentInfo`, `SubmitForm`, `CompleteRegistration`; Snap: `ADD_BILLING`, `SIGN_UP`) |
| `not_reachable_sign_in` | GA4 `login`, `sign_up` |
| `server_side` | events marked `server_side: true` |
| `no_occurrence` | events whose `on` no approved journey reaches |
| `platform_not_on_surface` | events of a platform the run's surface cannot read (web: `firebase`; apps: every platform but `firebase`) |

Each ends as "could not test" with its code, never "fail".
