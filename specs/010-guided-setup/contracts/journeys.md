# Contract: journeys for any scenario (US7)

A journey is a list of steps from a fixed set. The set is general: a new scenario is a new list of steps, never new code. Journeys
of 0.3.3 stay valid and keep their approvals.

## The steps

Those of 0.3.3 (`open`, `search`, `sort`, `add_to_cart`, `checkout`, `fill_contact`, `consent`) and, new:

| Step | Does | Refused when |
|---|---|---|
| `open_item: { list: <element>, place: 1 }` | Presses an item, 1 to 10, of **any** list: results, a category, recommendations, a banner row, a wishlist, the cart | The link leaves the store, or its words are refused ones |
| `choose: { element: <element>, option: <text> }` | Takes an option shown: a size, a colour, a filter, a city | The option is not in the list, or the control sends a form with a field to type in |
| `press: <element>` | Presses any other control the project named: a tab, "show more", a favourite button, a filter | Any row of J-S3 to J-S6 in [safety.md](safety.md) |
| `open_cart` | Opens the cart | Its words are not those of a cart |
| `set_quantity: 3` | 1 to 10, by the field, the list or the plus and minus buttons | The control is not a quantity. In a field, only a whole number from 1 to 10 is typed |
| `remove_from_cart` | Takes one item out of the cart | Its words are not those of removing, or name an account or an address |
| `apply_coupon: <code>` | Types the code the developer wrote in the journey, and presses the button beside it | The field is not a coupon field (a one-time code, a gift card and a bank card are not), the form holds any other field, or the checkout has begun: a store that takes coupons only there cannot be checked this way |
| `switch_language: en` | Presses the store's own language control | It leaves the store |
| `back` | Goes back one page, as the browser does | There is no earlier page of the journey |

Every step may name the page it lands on (`page:`), and the same page may be reached twice under two names, such as `cart` and
`cart_after_coupon`, so that a check can compare the two. A step whose element is not found is "map stale", and what depends on it
"could not test". `open_result`, reserved in the code and never available, is replaced by `open_item`.

The new steps are for the web first. A journey for an app that uses one is refused before the app starts, as today.

## The project's own elements

`meyar-rules/elements.yaml`, beside the project's own rules, in the form of a pack's `elements.yaml`: a type, the words it must or
must not carry, `many`. Ids start with `own.`, such as `own.recommendations`, so a pack can never clash with one. They go in the map
like any other, can be picked and confirmed in the one list of US4, and can be read by the project's own rules and by the tracking
plan. A file of `elements.yaml` holds no permission: whatever it says, a press passes the gate.

## From words to a journey

| Who | Does |
|---|---|
| The developer | Says the scenario in their own words |
| The agent | Writes a draft: the journey, the elements it lacks, and what should hold (a chain, an event, a rule) |
| `meyar scenarios propose --from <draft>` | Checks every step, element and page against the map, the pack and the project, opens nothing, and writes the proposal. Says which parts of the scenario no journey can do, and why |
| The developer | Reads the steps and the words of each control pressed, and approves in their terminal |
| `meyar run --scenario <id>` | Replays it. No agent, no model |

A draft that holds an approval is refused. At most 40 journeys and 40 steps each, as today.

## What says that it worked

A journey needs something to judge. Any of these, together or alone:

- **A chain or an event** of the tracking plan ([tracking-plan.md](tracking-plan.md)).
- **A rule of the project**, in `meyar-rules/rules/`, which may compare a page with an earlier one: the total of
  `cart_after_coupon` is less than the total of `cart`. The two are two elements of the project, one for each page, and both values come
  from the same journey (research 26).
- **A rule of the pack** that reads a page it reaches.

A journey with none is walked and reported step by step with "nothing was checked", and takes no part in the score.

## Examples, each proven on the demo store

On the web every journey opens a page first: a browser starts on none, so a draft whose first step is another verb is refused with
its line (added 2026-12-13, the walk of T133). An address is written out: a
name from the map's `slots` in its place is refused, with the address to write. The table leaves that first `open` out where the scenario does not name it.

| Scenario in the developer's words | Steps | What must hold |
|---|---|---|
| Clicked from the search, added because of it | `search`, `open_item`, `add_to_cart`, `checkout` | The list and the term follow the product |
| Added from "you may also like" | `open`, `open_item` on the recommendations, `add_to_cart` | The list is the recommendations, not the page before |
| Came through a home page banner | `open`, `open_item` on the banners, `open_item`, `add_to_cart` | The promotion's id follows |
| Filtered a category, then chose a size | `open`, `choose` a filter, `open_item`, `choose` a size, `add_to_cart` | The variant in the event is the one chosen |
| A coupon lowers the total | `add_to_cart`, `open_cart`, `apply_coupon`, `checkout` | The total is lower, and the code is in the checkout's event |
| Three of one product | `open`, `add_to_cart`, `set_quantity: 3` | Quantity and value in the event, the total on the page |
| Changed their mind | `add_to_cart`, `open_cart`, `remove_from_cart` | `remove_from_cart` names the same product |
| Switched to English half way | `add_to_cart`, `switch_language: en`, `open_cart` | The cart is kept, and the product's id is the same |
| Came from a campaign link | `open` with the campaign in the address, `open_item`, `add_to_cart` | The campaign follows |
| Saved for later, then added | `press` the favourite, `open` the list, `open_item`, `add_to_cart` | The list is the favourites |

## What no journey can do

Sign in or make an account, pass a CAPTCHA or a one-time code, pay or order, type anything but search words, a coupon code and the
developer's own contact details, send a review or a form, or see an event the store's server sends. The proposal says so for the part
of a scenario that needs one. On a test store a person can do that part in a watched journey (US8). Signing in with a test account and
placing an order are possible in an order test only ([orders.md](orders.md), US9 and US10).
