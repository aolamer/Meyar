# Examples

Six things to copy from. Each one is run by a test, so it keeps working as Meyar changes.

| Example                                                      | What it is                                                                                                  | Use it to                                                                          |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [`journeys/`](journeys)                                      | A journey of your own: `full-checkout.yaml` reads every checkout rule in one browser session                | write your own scenario instead of using the proposed ones                         |
| [`journeys/ten-scenarios.yaml`](journeys/ten-scenarios.yaml) | Ten scenarios in a shopper's words, with the events, chains and rules that judge them                       | see how any scenario becomes a journey, and what can judge it                      |
| [`starter-pack/`](starter-pack)                              | A rule pack of your own: one rule, one constant, one journey                                                | add a check the store sets for itself, with no change to the engine                |
| [`tracking/`](tracking)                                      | A tracking plan for the demo store: the events its tags send, with one that no journey reaches              | check that a store's tracking sends what its plan says, with every request blocked |
| [`ci/`](ci)                                                  | Three GitHub Actions workflows: a store's address, an Android app on an emulator, an iOS app on a Simulator | fail a pull request when a rule fails                                              |
| [`../fixtures/demo-store/`](../fixtures/demo-store)          | A small Arabic store with bugs you can switch on, and a working profile, map and approved journeys          | see a whole project (the three files Meyar needs) and try Meyar safely             |

The README's [Scenarios](../README.md#scenarios-the-journeys-a-run-walks) section explains the steps a journey
can use; [`docs/rule-guide.md`](../docs/rule-guide.md) explains rules.

## Try them on the demo store

Build once, start a store with a bug switched on, and work in a scratch folder with the demo store's profile and map
(the same setup as the README's walk-through):

```bash
npm install
npx playwright install chromium
npm run build
npm rebuild --ignore-scripts                        # links the `meyar` command (it does not exist before the build)
npm run demo -- --bugs wrong-vat --port 4155        # terminal 1

mkdir scratch && cd scratch                         # terminal 2; git ignores scratch
cp ../fixtures/demo-store/meyar.config.yaml ../fixtures/demo-store/meyar.map.json .
```

**A journey of your own.** Approve it (Meyar shows each journey and asks), then run:

```bash
npx meyar scenarios approve --from ../examples/journeys/full-checkout.yaml
npx meyar run http://127.0.0.1:4155
```

`checkout.vat` fails with `measured 22.20 SAR, expected 19.30 SAR (within 0.05)`, and the run exits 1. The rules of pages this journey does not
reach (the Arabic home page, search, sorting) say `could not test`: add the bundled journeys for them with
`npx meyar scenarios propose` and `approve arabic-pages search-arabic-spelling sort-by-price`.

**A rule pack of your own.** Start a store with no bug, then:

```bash
npx meyar pack check ../examples/starter-pack                               # reads every file, no store
npx meyar scenarios propose --pack ../examples/starter-pack
npx meyar scenarios approve --from meyar.scenarios.proposed.yaml
npx meyar run http://127.0.0.1:4155 --pack ../examples/starter-pack
```

`shop.shipping-cap` passes: `measured 25.00 SAR, expected at most 50.00 SAR`. Change `max_shipping` in
`starter-pack/pack.yaml` to 20 and it fails. A run with `--pack <folder>` uses that pack alone, so the sa-commerce rules
are not run.

## The ten journeys of the contract, on the demo store

[`journeys/ten-scenarios.yaml`](journeys/ten-scenarios.yaml) holds the ten journeys of
[the journeys contract](../specs/010-guided-setup/contracts/journeys.md), each with the developer's words in a comment.
Nothing in it is approved. [`journeys/meyar.tracking.yaml`](journeys/meyar.tracking.yaml) and
[`journeys/meyar-rules/`](journeys/meyar-rules) are what judge them.

| Journey                      | What judges it                                                                                                  |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `clicked-from-search`        | chain `bought-from-search`: the list and the term follow the product to the cart and the checkout               |
| `added-from-recommendations` | chain `recommendation-list`: the list is the recommendations                                                    |
| `came-from-banner`           | chain `banner-to-cart`: the promotion's id follows                                                              |
| `filtered-then-sized`        | event `ga4-add-to-cart-sized`: the size is the one chosen; chain `variant-chosen`: it follows to the checkout   |
| `coupon-lowers-total`        | rule `project.coupon-lowers-total`, and event `ga4-begin-checkout-coupon` (the code is in the checkout's event) |
| `three-of-one`               | rule `project.three-line-total`, and event `ga4-view-cart-three`                                                |
| `changed-their-mind`         | chain `changed-mind-same-product`                                                                               |
| `switched-language`          | chain `language-keeps-cart`                                                                                     |
| `came-from-campaign`         | event `ga4-add-to-cart-campaign`: the campaign of the address is still there when the product is added          |
| `saved-then-added`           | chain `favourite-list`                                                                                          |

The events `ga4-add-to-cart` and `ga4-begin-checkout` are judged in every journey that reaches them.
Three of the steps land on a page name of their own (`cart_sized`, `cart_campaign`, `checkout_after_coupon`), so an event
written for one journey is judged in that journey only.

**Set the demo store's map and rules up.** The journeys use the `lists` variant, so start the store with it and copy its
map. Then add the project's own elements to the map: merge the `elements` of
[`journeys/own-elements.map.json`](journeys/own-elements.map.json) into `meyar.map.json`'s `elements`.

```bash
npm run demo -- --variants lists --port 4155        # terminal 1

cd scratch                                           # terminal 2, in the scratch folder made above
cp ../fixtures/demo-store/meyar.config.yaml .
cp ../fixtures/demo-store/meyar.map.lists.json meyar.map.json
# merge the "elements" of ../examples/journeys/own-elements.map.json into meyar.map.json, then:
cp -r ../examples/journeys/meyar-rules .
cp ../examples/journeys/meyar.tracking.yaml .
```

**Approve the ten, then run them.** Meyar shows each journey and asks:

```bash
npx meyar scenarios approve clicked-from-search added-from-recommendations came-from-banner \
  filtered-then-sized coupon-lowers-total three-of-one changed-their-mind switched-language \
  came-from-campaign saved-then-added --from ../examples/journeys/ten-scenarios.yaml
npx meyar run http://127.0.0.1:4155 --all
```

The test that walks all ten in one run, and checks what decides each, is
[`tests/e2e/examples.test.ts`](../tests/e2e/examples.test.ts).
