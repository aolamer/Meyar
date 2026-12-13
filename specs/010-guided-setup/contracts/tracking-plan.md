# Contract: tracking plan, additions (US7)

Every plan of 0.3.3 stays valid. All additions are optional. `on: { step: … }` also takes the new steps of
[journeys.md](journeys.md), and for a step used more than once the page it lands on: `on: { step: open_item, page: product }`.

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
only be `present`, as everywhere. The products are those the platform's request carries: `items` for GA4, TikTok and Firebase,
`contents` for Meta, each under the names its platform uses. A custom field of a GA4 product is written by its own name, such as `search_term`.

## Chains

A chain says that what began in one event must still be there in later ones. It knows nothing of searches: the events and the details
are the project's.

```yaml
chains:
  - id: bought-from-search
    platform: ga4
    follows: { product: item_id }
    starts: { event: select_item, where: { items.item_list_id: search_results } }
    then: [add_to_cart, begin_checkout, purchase]
    carries: [items.item_list_id, items.search_term]
    once: [purchase]
    severity: blocker

  - id: banner-to-cart
    platform: ga4
    follows: journey
    starts: { event: select_promotion }
    then: [add_to_cart]
    carries: [{ from: promotion_id, to: items.promotion_id }]
```

| Field | Rule |
|---|---|
| `id` | Unique among events and chains. Each link is the check `tracking.<id>.<event>` |
| `platform` or `endpoint` | As for an event |
| `journeys` | Optional: the journeys it is judged in. Without it, every journey in which the first event is expected or seen |
| `follows` | `{ product: <field> }`: the one product of the first event. `{ products: <field> }`: every product of it must be in each later event. `journey`: no product, only the details |
| `starts` | One event, and optionally what it holds |
| `then` | 1 to 6 events, in order, none twice |
| `carries` | 1 to 10 details, read from the first event. A name alone is a detail of the event, `items.<name>` one of the product. `{ from, to }` when the later events call it something else or hold it elsewhere |
| `once` | Events of `then` that may be sent once only, for each account and, for `purchase`, for each order number |
| `severity`, `applies_to`, `title` | As for an event |

At most 20 chains. An unknown field is refused with file and line, and so is `items.` in a chain that follows the journey, unless it
is in `to`.

**A link's result**

| Result | When |
|---|---|
| pass | The event holds what is followed, and every carried detail is equal |
| fail, `chain_missing_product` | The event was sent after the first one, without the product |
| fail, `chain_missing`, `chain_changed` | A carried detail is absent, or not equal. The detail is named, the values are not |
| fail, `fail_not_sent`, `fail_times` | As for an event today |
| could not test, `chain_not_started` | The first event was not seen, or it held several products where one is followed |
| could not test, `step_not_reached` | As today |
| out of reach | As today: `not_reachable_order` for `purchase` in a run |

**Which first event.** A shopper may click several products. The one that counts for a chain is the last first event before the next
event of the chain that holds the same product, or before the next event at all for `journey`.

Values are compared as text, after trimming, and numbers as numbers. They are held in memory and written to no file, since a search
word is the shopper's.

**In detail.** A chain's `starts`, `then` and `once` name events by their `name`
(as an event's `name` is written), not by the plan's id. A Meta chain names its products `contents.<field>`, and `items.` there
is refused with the right one named. When a link's event was not sent: `fail_not_sent` if the step or page that the plan names for it was done
after the first event, or if a later event of the chain was sent; else `step_not_reached` if the journey stopped; else
`fail_not_sent` if the chain names the journey; else `no_occurrence`. So an event is best planned as well as chained. The followed product may be
on several lines of a cart, and one line that holds the detail is enough. Each account that has a first event is
judged on its own and the worst one decides the journey; the account count is shown only when it is more than one, and no
account is ever named. A first event that lacks a carried detail is not a missing detail on the later event: the chain is
`chain_not_started`, and the link is not tested. A journey that stopped before its first event's step is `step_not_reached`.
