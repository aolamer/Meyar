# Journeys: any scenario, as a list of steps

A **journey** is a list of steps that a run walks on your store: open a page, press a control, add a product to the
cart, open the cart. Meyar has a fixed set of steps. A new scenario is a new list of steps, never new code.

A journey does not judge anything by itself. Something else says whether it worked: an event or a chain of your
tracking plan, or a rule of your project that compares two pages. With none, Meyar walks the journey, reports each
step, and says "nothing was checked".

The steps are listed in the README, in [Scenarios](../README.md#scenarios-the-journeys-a-run-walks). This page adds
the new steps, shows how a scenario becomes a journey, and says what no journey can do.

## From words to a run

Say the scenario in your own words first: "A shopper searches for a word, opens the first product, adds it, and goes
to the checkout." Then:

1. **A draft.** Your coding agent writes the journey as a file. A draft has the same shape as `meyar.scenarios.yaml`:

   ```yaml
   version: 1
   scenarios:
     - id: clicked-from-search
       title: Search for a word, open the first product found, add it, go to the checkout
       steps:
         - open: /search
           page: search
         - search: قهوه
           page: results
         - open_item: { list: catalogue.items, place: 1 }
           page: product
         - add_to_cart: true
           page: cart
         - checkout
   ```

2. **The check of the draft.** `npx meyar scenarios propose --from draft.yaml` checks every step, element and page
   against your map, the pack and your project. It opens no page. It writes `meyar.scenarios.proposed.yaml`, and it
   says which part of the scenario no journey can do, and why.

3. **Your reading.** Open the proposal and read each step, and the words of each control a step presses.

4. **Your approval.** `npx meyar scenarios approve --from meyar.scenarios.proposed.yaml` shows each journey and asks
   you in your terminal. A draft that holds an approval is refused. Only you approve.

5. **The run.** `npx meyar run http://127.0.0.1:4155 --scenario clicked-from-search` replays the approved journey.
   No agent and no model take part.

## The steps

On the web, the first step of every journey is `open`, such as `open: /` with `page: home`: a browser starts on no page.
Write the address itself (`/product/dates`), not a name that the map gives it.

The first steps (`open`, `search`, `sort`, `add_to_cart`, `checkout`, `fill_contact` and `consent`) work as the
README says. The steps below came with 0.4.0. Each is for the web only: a journey for an app that uses one is refused before
the app starts.

| Step                                                       | What Meyar does                                                                                            | Refused when                                                                                                                                                                                                              |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `open_item: { list: <element>, place: 1 }`, with a `page:` | Presses item 1 to 10 of any list: results, a category, recommendations, a banner row, favourites, the cart | The link leaves the store, or its words buy, order, pay, sign in, subscribe, delete or accept consent. A button is also refused where a control that leads to the checkout is visible                                     |
| `choose: { element: <element>, option: <text> }`           | Takes an option shown: a size, a colour, a filter, a city                                                  | The option is not on the list, or the control sends a form with a field to type in. The words are read as for `open_item`                                                                                                 |
| `press: <element>`                                         | Presses any other control the project named: a tab, "show more", a favourite button, a filter              | Its words buy, order, pay, sign in, subscribe, delete or accept consent, or it has no words. It sends a form with a field to type in, or leads off the store. A control that leads to the checkout is visible on the page |
| `open_cart`                                                | Opens the cart from its own link or button                                                                 | Its words are not those of a cart, or they say remove or empty                                                                                                                                                            |
| `set_quantity: 3`                                          | Sets the quantity of the cart's line to 1 to 10, by its field, its list, or its plus and minus buttons     | The control is not a quantity control. In a plain field only a whole number from 1 to 10 is typed                                                                                                                         |
| `remove_from_cart: true`, with a `page:`                   | Takes one item out of the cart                                                                             | Its words do not say remove or delete, or name an account, an address, a card or all items                                                                                                                                |
| `apply_coupon: MEYAR10`                                    | Types the code you wrote, and presses the button beside it                                                 | The field is not a coupon field. A one-time code, a gift card and a bank card are not coupon fields. The form holds any other field                                                                                       |
| `switch_language: en`                                      | Presses the store's own language control, whose words name `en` or `ar`                                    | Its words name no language, or it leaves the store                                                                                                                                                                        |
| `back: true`, with a `page:`                               | Goes back one page, to a page this journey reached before                                                  | The journey has no earlier page, or the payment page has been reached                                                                                                                                                     |

Some points the table does not show:

- **Checkout.** From the checkout on, every new step except `back` presses nothing. A coupon is applied in the cart
  only. So a store that takes coupons only at the checkout cannot be checked this way.
- **`press` near the checkout.** `press` is refused on any page where a control that leads to the checkout is visible,
  and a link in the footer counts. A mini-cart that is closed does not count. `choose` and `open_item` are refused in
  the same way only when what they press is a button.
- **After `add_to_cart`.** Many stores move to the cart after an item is added. To add a second product, `open` its list or its
  page again. One `back` may only reach the product you came from.
- **After `switch_language`.** An element that your map finds by its Arabic words is not found on the English page. Put
  `add_to_cart` and the like before the switch, or name the English page (`page: cart_english`) and map elements of your own
  for it. The rules for Arabic pages read nothing there, so an English page never fails them.
- **Words.** The words of a control decide a step. A control whose words buy or order is not pressed, even when your
  map names it. No map, rule or file of your project can widen these limits.

A step whose element is not found in the map is reported as "map stale", and what depends on it "could not test".
The report names each journey that stopped before its end beside the score, with the step and the reason. Read that line
first: another journey may have read all that the rules needed, so the score alone does not show it.

## Your own elements

A journey can press, choose or open an element that your project names. Put it in `meyar-rules/elements.yaml`, beside
your rules. The file has the form of a pack's `elements.yaml`: an id, a type, and the words the element must or must
not carry.

```yaml
version: 1
elements:
  own.recommendations:
    type: count
  own.favourite:
    type: action
    roles: [button]
    label_any: [save for later, favourite]
  own.cart_total:
    type: money
    label_any: [total]
```

Each id starts with `own.`, so it can never clash with a pack's element. A project may name at most 60 of them. Types
are those of a pack: `money`, `text`, `action`, `count`, `layout`, `field` and `link`. `many` applies to `money` and
`text` only.

Then add an entry for each one to the map, in `meyar.map.json`, under `elements`. Give the page it is on, and how to
find it. For example, `own.recommendations` goes under `elements` with `"page": "product"` and a `find` with a `css`
selector.

An element is a reading aid. It grants no permission: a press on it still passes the safety gate, and the file cannot
allow a control that buys, orders or pays.

## What says that it worked

A journey needs something to judge it. Any of these, alone or together:

- **An event or a chain** of your tracking plan, in `meyar.tracking.yaml`. See [Details that follow a product](tracking.md#details-that-follow-a-product).
- **A rule of your project**, in `meyar-rules/rules/`, which may compare a page with an earlier one. For example, the
  total after a coupon is lower than the total before it. Both totals come from the same journey. See
  [`examples/journeys/meyar-rules/rules/`](../examples/journeys/meyar-rules/rules).
- **A rule of the pack** that reads a page the journey reaches.

A journey with none of these is walked and reported step by step, with "nothing was checked". It takes no part in the
score.

## Ten examples, each on the demo store

[`examples/journeys/ten-scenarios.yaml`](../examples/journeys/ten-scenarios.yaml) holds ten journeys, each with the
developer's words in a comment. Nothing in it is approved. The examples folder explains how to run them on the demo
store: [`examples/README.md`](../examples/README.md).

| Journey                      | What it walks                                     | What judges it                                                                                                                                                     |
| ---------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `clicked-from-search`        | a search, the first product, add, checkout        | chain `bought-from-search` in [`meyar.tracking.yaml`](../examples/journeys/meyar.tracking.yaml)                                                                    |
| `added-from-recommendations` | a category, a product, a recommended product, add | event `ga4-select-recommended`, and chain `recommendation-list`                                                                                                    |
| `came-from-banner`           | a banner on the home page, a product, add         | chain `banner-to-cart`                                                                                                                                             |
| `filtered-then-sized`        | a filter, a product, a size, add                  | event `ga4-add-to-cart-sized`, and chain `variant-chosen`                                                                                                          |
| `coupon-lowers-total`        | add, the cart, a coupon, checkout                 | rule [`project.coupon-lowers-total`](../examples/journeys/meyar-rules/rules/project.coupon-lowers-total.yaml), and event `ga4-begin-checkout-coupon`               |
| `three-of-one`               | add, the quantity set to three                    | rule [`project.three-line-total`](../examples/journeys/meyar-rules/rules/project.three-line-total.yaml), and events `ga4-view-cart-three` and `ga4-quantity-value` |
| `changed-their-mind`         | add, the cart, remove                             | chain `changed-mind-same-product`                                                                                                                                  |
| `switched-language`          | add, English, the cart                            | event `ga4-view-cart` on the English cart, and chain `language-keeps-cart`                                                                                         |
| `came-from-campaign`         | a campaign link, a product, add                   | event `ga4-add-to-cart-campaign`                                                                                                                                   |
| `saved-then-added`           | save a product, the favourites, add               | event `ga4-select-favourite`, and chain `favourite-list`                                                                                                           |

The events are in [`meyar.tracking.yaml`](../examples/journeys/meyar.tracking.yaml), and the rules in
[`meyar-rules/`](../examples/journeys/meyar-rules). The own elements the journeys use are in
[`elements.yaml`](../examples/journeys/meyar-rules/elements.yaml). The test that walks all ten in one run is
[`tests/e2e/examples.test.ts`](../tests/e2e/examples.test.ts).

## What no journey can do

No journey signs in or makes an account. It passes no CAPTCHA and types no one-time code. It pays and places no order.
It types nothing but search words, a coupon code, your own contact details, and a quantity from 1 to 10 in the cart.
It sends no form and no review. It cannot see an event that the store's server sends.

When you write a scenario that needs one of these, `meyar scenarios propose` says so, for the part of the scenario that
needs it, and says why. A person does that part by hand. Meyar never does it for them.
