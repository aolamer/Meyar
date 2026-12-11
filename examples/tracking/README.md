# Tracking plan example

`meyar.tracking.yaml` is an example plan for the demo store (`fixtures/demo-store`). Run the demo store with
`npm run demo`, then check the plan against it. The demo tags send GA4 and Meta requests to the run's tracking sink,
and the first-party tag to the store's own `/api/track`. Nothing reaches a real platform.

The plan lists `ga4-purchase`. The demo store never places an order by tag, so that event is reported as "could not
test" with `not_reachable_order`, and the other events are checked.

The demo store's planted bugs fail exactly the events they change: `track-missing-add-to-cart` fails
`ga4-add-to-cart`, `track-value-without-vat` fails the value checks, `track-wrong-currency` fails the currency
checks, `track-missing-param` fails `ga4-view-item`, and `track-twice` fails `ga4-add-to-cart`'s `times: once`.
