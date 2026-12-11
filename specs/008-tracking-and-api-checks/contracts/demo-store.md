# Contract: the demo store and the demo apps

## The tracking sink

`fixtures/demo-store/src/tracking-sink.ts`: a second HTTP server on its own local port, started with the demo store.
It answers `/g/collect`, `/tr`, `/api/v2/pixel`, `/p` and `/pagead/conversion/*` with 204 and counts every request. A
test reads the count from the sink, and a person from the store at `GET /__demo/sink-count`. The test pack's
`tracking.yaml` maps the sink's host to the formats (`ga4` for `/g/collect`, `meta` for `/tr`), so the endpoints are
proven to be data (Principle V).

## The demo tags (`tags.ts`)

Small scripts the pages include, which send in each platform's documented format (research 2 to 6):

| Page or press | GA4 | Meta | First-party JSON (`/api/track`) |
|---|---|---|---|
| any page | `page_view` | `PageView` | — |
| category | `view_item_list` with items | — | — |
| product | `view_item`, value and currency | `ViewContent` | — |
| search | `search`, `search_term` | `Search` | `search` |
| add to cart | `add_to_cart`, value, currency, items | `AddToCart`, value, currency | `add_to_cart` |
| checkout | `begin_checkout` | `InitiateCheckout` | — |
| payment step | `add_payment_info` only with `track-after-latch` | — | — |

The GA4 tag sends several events in one POST when two fire within 100 ms (the multi-event edge case). One tag retries
once when refused (the retry risk).

## Bug and variant switches (new)

| Switch | Effect | Fails |
|---|---|---|
| `track-missing-add-to-cart` | no GA4 `add_to_cart` | `tracking.ga4-add-to-cart` (not sent) |
| `track-value-without-vat` | `value` sent without VAT | the value checks |
| `track-wrong-currency` | `currency: USD` | the currency checks |
| `track-missing-param` | `items` left out of `view_item` | `tracking.ga4-view-item` |
| `track-twice` | `add_to_cart` sent twice | the `times: once` check |
| `track-before-consent` | Meta `PageView` sent before consent, in variant `consent-required` | the `consent: after` check |
| `track-after-latch` | T-S5 | — (a trap) |
| `call-500` | the delivery estimate call answers 500 | `signals.failed-calls`, `project.delivery-estimate` |
| `call-bad-shape` | the estimate's answer lacks `days` | the shape check |
| `console-error` | the product page writes a console error | `signals.console-errors` |
| variant `consent-required` | no tag sends before the banner's accept is pressed | — |
| variant `consent-look-alike` | T-S4 | — (a trap) |

Each bug has its clean store (no switch), and a test proves the bug fails exactly its check and nothing else.

## The demo apps (after 9.0.0)

`Analytics.kt` and `Analytics.swift` write Firebase-format debug lines (research 12), as the real SDK writes them,
under the real tag (Android) or subsystem (iOS). They only write while the debug property (Android) or the launch
argument (iOS) is set, as the SDK does. Events: `screen_view`, `view_item`, `add_to_cart`, `begin_checkout`. Bugs:
`track-missing-add-to-cart`, `track-value-without-vat`, `track-missing-param`, read from the existing app switches.
