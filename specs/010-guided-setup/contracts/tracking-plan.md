# Contract: tracking plan, additions (US7)

Every plan of 0.3.3 stays valid. Both additions are optional.

## What an event's products hold

`items` in `params` takes, besides `present`, a block. It holds for **every** product of the event unless `any: true`.

```yaml
params:
  items:
    each:
      item_id: present
      item_list_id: search_results
```

An expectation inside is one of those a parameter takes today, without `equals`, `at_least` and `at_most`. An identifying name may
only be `present`, as everywhere.

## Chains

```yaml
chains:
  - id: bought-from-search
    platform: ga4
    item: item_id
    starts: { event: select_item, where: { item_list_id: search_results } }
    then: [add_to_cart, begin_checkout, purchase]
    carries: [item_list_id, search_term]
    once: [purchase]
    severity: blocker
```

| Field | Rule |
|---|---|
| `id` | Unique among events and chains. Each link is the check `tracking.<id>.<event>` |
| `item` | The product's field that identifies it: `item_id` (the default) or `item_name` |
| `starts` | One event, and optionally what its product holds |
| `then` | 1 to 6 events, in order, none twice |
| `carries` | 1 to 10 fields of the product. Each must be in the first event's product too, or the first link says so |
| `once` | Events of `then` that may be sent once only, for each account and, for `purchase`, for each order number |

At most 10 chains. An unknown field is refused with file and line.

**A link's result**

| Result | When |
|---|---|
| pass | The event holds the followed product, and every carried field is equal |
| fail, `chain_missing_product` | The event was sent in the journey's later steps without the product |
| fail, `chain_missing`, `chain_changed` | A carried field is absent, or not equal. The field is named, the values are not |
| fail, `fail_not_sent`, `fail_times` | As for an event today |
| could not test, `chain_not_started` | The first event never came for a product. The first link itself fails as `fail_not_sent` when its step was done |
| could not test, `step_not_reached` | As today |
| out of reach | As today: `not_reachable_order` for `purchase` in a run |

Values are compared as text, after trimming. They are held in memory and written to no file, since a search word is the shopper's.

## The verb `open_result`

`open_result: 1` (1 to 10) presses that product in the results, and lands on the page the step names. It needs the pack's new
element `search.result_link` (a link, many). Refused when the link leaves the store's site. Stale when the list has fewer. A plan
may say `on: { step: open_result }`.
