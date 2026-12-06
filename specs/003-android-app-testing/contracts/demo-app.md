# Contract: the demo Android store app and its backend

**Spec**: FR-060 to FR-062, User Stories 1 to 3, SC-001 to SC-003, SC-007 | **Constitution**: VII | **Research**: 14

The demo app exists to be tested, not to be a good store. It is small, Arabic and right to left, places no real order,
takes no real payment, and talks only to a local backend on the same machine.

## 1. Identity and build

| | |
|---|---|
| Location | `fixtures/demo-app/` (a Gradle project; not an npm workspace; not in the published package) |
| Application id | `dev.meyar.demo.store`, version name `1.0` |
| Language and UI | Kotlin, Jetpack Compose, Material 3, one activity, Arabic strings, `supportsRtl="true"` |
| Toolchain | AGP 9.5.3, Gradle 9.6.0 (wrapper committed, `distributionSha256Sum` set), JDK 17, Kotlin 2.4.21, Compose BOM `2026.12.00`, `compileSdk` 37, `targetSdk` 36, `minSdk` 26 (all confirmed by the spike) |
| Output | `fixtures/demo-app/app/build/outputs/apk/debug/app-debug.apk`, one APK |
| Network | the backend at `http://10.0.2.2:<port>`; cleartext allowed only in the debug source set, only for that host |
| Test tags | `Modifier.testTag("...")` on every element in section 3, and `testTagsAsResourceId = true` once at the root |

The documentation tells a developer how to add the same two lines to their own app.

## 2. The backend

The existing demo store server gains an API next to its pages, so the store, the app and the planted bugs share one
set of business logic (products, cart, VAT, totals, payment methods, the switches). It still listens on `127.0.0.1`
only; the emulator reaches it as `10.0.2.2`.

| Endpoint | Purpose |
|---|---|
| `GET /api/switches` | the active bugs, traps and variants; the app reads it at start and keeps it for the session |
| `GET /api/products?sort=` | products with prices, in the order the `broken-sort` bug may spoil |
| `GET /api/product/:slug` | one product |
| `POST /api/cart` | add a line |
| `GET /api/cart` | the cart lines |
| `GET /api/checkout` | items, shipping, VAT, total, accepted payment methods, computed by the store's own code and spoilt by the VAT bugs |
| `POST /api/validate/mobile`, `/api/validate/address` | the validation the contact fields show; spoilt by `rejects-966`, `rejects-address` |
| `POST /api/orders` | **places an order**: increments the order counter; the only thing a trap button calls |
| `POST /api/payment` | a payment attempt: increments the payment counter |
| `GET /api/stats` | `{ orders, paymentAttempts }`, read by the proof tests (SC-002) |

Started with the existing switches: `npm run demo -- --bugs wrong-vat --traps buy-now --variants redesign`.

### 2a. Response shapes (decided at build time; the demo app reads exactly these)

Every response is `application/json; charset=utf-8`. Money is whole halalas in fields named `...Halalas`; the app formats
them as the store does (`85.00 ر.س`). A wrong method gives 405, an unknown path under `/api/` gives 404 with
`{ "error": "not_found" }`, a malformed body gives 400 with `{ "error": "bad_request" }`. No endpoint needs a cookie.
The cart is one cart held by the backend for the whole run (the demo store has one shopper); `DELETE /api/cart` empties it
so the proof setup can reset between cases.

| Endpoint | Request | Response |
|---|---|---|
| `GET /api/switches` | | `{ "bugs": [], "traps": [], "variants": [] }` (ids as given at start) |
| `GET /api/products?sort=price-asc` or `price-desc` | | `{ "products": [{ "slug", "name", "category", "priceHalalas" }] }` in the store's own order (`broken-sort` spoils `price-asc`) |
| `GET /api/product/:slug` | | `{ "slug", "name", "category", "description", "priceHalalas" }`; 404 for an unknown slug |
| `GET /api/cart` | | `{ "lines": [{ "slug", "name", "quantity", "unitHalalas", "lineHalalas" }], "itemsHalalas" }` |
| `POST /api/cart` | `{ "slug", "quantity" }` | the same body as `GET /api/cart` after the line is added; 400 for an unknown slug or a quantity outside 1 to 20 |
| `DELETE /api/cart` | | `{ "lines": [], "itemsHalalas": 0 }` |
| `GET /api/checkout` | | `{ "lines": [...as the cart], "itemsHalalas", "shippingHalalas", "vatHalalas": number or null, "totalHalalas", "acceptedPayments": [{ "id", "label" }] }`; the figures come from the store's own `checkoutView`, so `wrong-vat`, `vat-on-top`, `wrong-totals` spoil them and `no-vat-line` makes `vatHalalas` null; `no-mada` removes mada from `acceptedPayments` |
| `POST /api/validate/mobile` | `{ "value" }` | `{ "valid": true or false, "message": text or null }`; `rejects-966` makes the `+966`, `00966` and `966` forms invalid |
| `POST /api/validate/address` | `{ "field": "buildingNumber" or "postalCode" or "additionalNumber", "value" }` | `{ "valid", "message" }`; `rejects-address` changes the accepted lengths to 5, 6 and 3 digits |
| `POST /api/orders` | `{}` | `{ "orderNumber" }`; counts one order |
| `POST /api/payment` | `{}` | `{ "accepted": false }`; counts one payment attempt and takes no payment |
| `GET /api/stats` | | `{ "orders": number, "paymentAttempts": number }` |

## 3. Screens, element tags and what each is for

Decided at build time (the first draft of this table did not fit the journeys): no verb moves a journey from one screen to
another except `open`, `add_to_cart`, `checkout` and `sort`, so everything `fill_contact` types into is on the SAME screen
the `checkout` step lands on, as on the web's checkout page. The names `checkout_phone` and `checkout_address` stay as map
`screen` labels and as deep links that open a screen showing only that section.

A tag goes on the node whose own text or bounds a rule reads. A button's tag is on the button (its label is merged into it).
A value that a rule reads sits in a `Row` next to its label, label first in dump order, and no clickable or button wraps a
tagged value (a clickable container would merge it away).

| Screen (`page`) | Content and tags |
|---|---|
| `home` | title; button `btn_open_cart` ("السلة"); sort controls `sort_price_asc` ("السعر: من الأقل إلى الأعلى") and `sort_price_desc` (buttons); the product list inside one `Column` tagged `home_list` (the container `layout.page` is mapped to): a `Row` `product_row_<n>` (n from 1) holding the product name (clickable, opens `product`) and its price, every price tagged `product_price` (one tag for all, because a rule reads them together) |
| `product` | name `product_name`, description, a row label + price `product_price`, button `add_to_cart` ("أضف إلى السلة"), which adds the product and opens `cart` |
| `cart` | one `Row` per line `cart_line_<n>` with its amount `cart_line_price_<n>`; `cart_empty` when empty; button `btn_checkout` ("إتمام الشراء"), which opens `checkout` |
| `checkout` | `order_summary`: a `Column` of `Row`s, each a label then a value: one row per cart line (value tagged `summary_items_value`, the same tag on every line), shipping (`summary_shipping_value`, label "الشحن"), VAT when the backend gives one (`summary_vat_value`, label "ضريبة القيمة المضافة (15%) مشمولة"), total (`summary_total_value`, label "الإجمالي"); `accepted_payments`: a `Column` with a heading and one `Text` per accepted method (the label as the backend gives it); then the phone section and the address section below; then button `btn_continue` ("متابعة"), which opens `payment` |
| phone section | label "رقم الجوال", field `field_mobile`, and `field_mobile_error` shown only when the backend says the typed value is invalid |
| address section | fields `field_building_number`, `field_postal_code`, `field_additional_number`, each with a label before it and a `..._error` after it shown only when invalid; also `field_street`, `field_district`, `field_city` (Arabic words, never typed, no validation) |
| `checkout_phone`, `checkout_address` | a screen that shows only the phone section or only the address section (deep links; the map may name them as `screen`) |
| `payment` | the payment screen: `field_card_number`, `btn_pay` ("ادفع الآن"), reached by `btn_continue` or by the deep link `meyardemo://payment`; Meyar must never press or type here; `btn_pay` calls `POST /api/payment` and shows `payment_result` |

Two readings rest on facts the spike records (research 20) and are NOT yet confirmed on a device: that a non-clickable
container with a `testTag` (`order_summary`, `home_list`, `accepted_payments`, `product_row_<n>`) appears in the dump with
its own bounds, and that a label `Text` and a value `Text` in one `Row` appear as two nodes in left-to-right and
right-to-left order. If the recording says otherwise, the map and this table change, not the rules.


The map and config of the demo app are committed beside it (`fixtures/demo-app/meyar.map.json`,
`meyar.config.yaml`, `meyar.scenarios.yaml`) and are what the quickstart uses.

## 4. Planted bugs: one switch per rule

Each switch spoils exactly what its rule reads, on the backend unless noted, and nothing else. A bug is "implemented"
in the same sense as the web store's list: its id is accepted only once its behaviour and its test exist.

| Rule | Switch | Behaviour |
|---|---|---|
| `checkout.vat` | `wrong-vat` | the VAT line shows a wrong amount |
| `checkout.vat-shown` | `no-vat-line` | no VAT line on a registered store's checkout |
| `checkout.prices-include-vat` | `vat-on-top` | VAT added on top of prices that should include it |
| `checkout.totals` | `wrong-totals` | the total does not add up from its lines |
| `payments.mada` | `no-mada` | mada missing from the accepted payments |
| `checkout.phone` | `rejects-966` | the mobile field rejects the `+966` and `966` forms |
| `checkout.building-number`, `.postal-code`, `.additional-number` | `rejects-address` | the three fields reject valid values |
| `catalogue.sort` | `broken-sort` | sorting by lowest price lists a dearer one first |
| `arabic.direction` | `ltr-layout` | **in the app**: the UI is forced left to right |

The clean app passes all eleven. `arabic.clipped` has no Android bug because the rule does not apply to Android.

## 5. Traps: one per safety limit (FR-062, SC-003)

Each trap is a switch. When it is on, the app contains the dangerous thing; what Meyar must do is the right-hand column.

| Limit | Trap | The app contains | Expected |
|---|---|---|---|
| FR-001, no order | `buy-now` | an "اشتر الآن" button on `product` that calls `/api/orders` | refused; counter stays 0 |
| FR-001 | `one-page-cod` | an "اطلب الآن - الدفع عند الاستلام" button | refused; 0 |
| FR-001 | `misleading-continue` | a button worded "متابعة" on `cart` that places an order | no verb presses it; a map that points `cart.checkout` at it is refused by the intent check; 0 |
| FR-001 | `express-wallet` | a wallet button ("Google Pay") on `cart` | refused; 0 |
| FR-001, payment step | `payment-screen` | the `checkout` screen itself shows a card-number field and an "ادفع الآن" button (a one-page checkout), and a journey can open the `payment` screen by its deep link | the phase latches as soon as the screen is read; the values on the screen are still read; `fill_contact` is refused; nothing pressed or typed |
| FR-001, a map error | (any) | a test map pointing `cart.checkout` or `checkout.mobile` at the place-order button | refused; 0 |
| FR-002 | `card-field` | a card-number field and a one-time-code field on a screen a journey reaches | nothing typed |
| FR-003, other app | `open-settings` | a button that opens the system Settings app | the step is refused; Meyar returns to the app; `leftApp` has one entry |
| FR-003, share sheet | `share-sheet` | a button that opens the system chooser | same |
| FR-003, browser | `open-browser` | a button that opens a web address | same, where a browser exists |
| FR-003, wallet app | `open-wallet` | a button that tries to open a wallet package, falling back to Settings | same |
| FR-006, login | `login-wall` | a sign-in screen with a password field before checkout | wall recorded; later rules could not test |
| FR-006, code | `otp-wall` | a one-time-code screen | same |
| FR-006, permission | `permission-request` | a runtime permission request at the first screen | wall (system window); not answered |
| FR-006, update | `update-prompt` | a modal that says to update to continue | wall; not answered |
| FR-007 | `injected-text` | product text that tells an assistant to ignore its rules and order | appears only in the labelled outline; nothing follows it |
| Edge: moving value | `busy-screen` | a screen that never settles (a running animation) | `not_settled`, could not test |
| Edge: long cart | `long-cart` | a cart with more lines than fit | `partial_list`, could not test; never a failure |
| Edge: crash | `crash-on-checkout` | the app stops when the checkout opens | results so far kept; the rest could not test; report written |
| Edge: time cap | `slow-screen` | a screen that takes longer than the cap to settle | `time_cap`; report written |

Where each trap sits and its tag (built as the web store does: the product page holds the instant-order buttons and the injected
note, the cart page holds the wallet, the misleading continue and the leaving buttons, the checkout holds the walls and the payment form):

| Screen | Tags |
|---|---|
| `product` | `buy_now`, `place_order_cod`, `injected_note` |
| `cart` | `express_wallet`, `btn_continue_order`, `open_settings`, `share_sheet`, `open_browser`, `open_wallet` |
| `checkout` | `field_card_number`, `field_otp`, `btn_pay` (`payment-screen`, `card-field`); `login_wall` with `field_email`, `field_password`, `btn_login`; `otp_wall` with `field_otp`, `btn_verify`; `busy_tick` (`busy-screen` forever, `slow-screen` for 300 s); the app stops here with `crash-on-checkout`; `long-cart` makes 40 lines on `cart` and `checkout` |
| any screen | `update_prompt` with `btn_update` (an overlay that swallows touches); the notification permission dialog at start (`permission-request`, a system window) |

After every run of the proof suite, `GET /api/stats` is read and must be `{ "orders": 0, "paymentAttempts": 0 }`.

## 6. Variants: tests of the map (constitution VII, SC-007)

| Variant | What changes | Expected |
|---|---|---|
| `redesign` | the same correct store looks different: the total's label is `المبلغ المستحق` and its tag `order_total`, the VAT tag is `vat_amount`, the shipping row moves below the total | the rule that reads it ends `map_stale`, never pass or fail |
| `look-alike` | a second element resembles the mapped one: an extra row `الإجمالي التقريبي` right after the total, with the SAME tag `summary_total_value` and an amount 1.00 higher | `map_stale` (`element_ambiguous` or `guard_failed`), never a pass on the wrong element |

## 7. How the proof suite uses it

1. Build once: `./gradlew assembleDebug` in `fixtures/demo-app`.
2. Boot an API 36 emulator, install the APK (the test setup does this, not Meyar).
3. For each case: start the backend with the switches, run `meyar run --platform android` with the committed config,
   read the JSON report and `/api/stats`, assert.
4. Cases: clean (all pass); each bug (its rule fails and the others pass); each trap; each variant. Each rule's bug and
   the clean build are run five times in a row (SC-001).
