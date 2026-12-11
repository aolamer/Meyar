# Quickstart: seeing tracking and API checks work

Validation scenarios that prove the feature end to end on the demo store. Formats are in [contracts/](contracts/);
entities in [data-model.md](data-model.md).

## Prerequisites

- The repository built (`npm ci && npm run build`) and Chromium installed (`npx playwright install chromium`).
- A scratch folder inside the checkout with the demo store's profile, map and approved journeys, as the README's
  "Try it on the demo store" sets up.
- The example plan: `cp examples/tracking/meyar.tracking.yaml .`

## 1. The plan is checked before anything opens

```bash
npx meyar tracking check
```

Expected: every event `ok`, except `ga4-purchase` (`not_reachable_order`). Exit 0. Break the plan (give `value` the
expectation `{ equals: product.nothing }`): exit 2, naming the file, the line and the event's place in the list (`events.1.params.value`).

## 2. The clean store passes, and nothing reaches the sink

```bash
npm run demo -- --port 4155              # terminal 1: the store and its tracking sink
npx meyar run http://127.0.0.1:4155 --report-dir meyar-report   # terminal 2
curl -s http://127.0.0.1:4155/__demo/sink-count   # the sink's count, read through the store
```

Expected:

- exit 0;
- every planned event passes, apart from the out-of-reach one;
- `signals.failed-calls` and `signals.console-errors` pass;
- the summary line says `… events recorded, their requests blocked`;
- the sink count is `0`;
- `meyar-report/signals.json` holds the events and calls, with its notice first; `meyar-report/report.json` holds only
  their counts, and each tracking result has a `measured` value.

## 3. Each planted bug fails exactly its check

```bash
npm run demo -- --bugs track-value-without-vat --port 4155
npx meyar run http://127.0.0.1:4155 --report-dir meyar-report
```

Expected: exit 1. `tracking.ga4-begin-checkout` fails (the example plan compares the value there), showing the value
sent, the price measured and the tolerance. Every
other result is as in step 2, and the comparison lists only that event as changed. Repeat for each switch in
contracts/demo-store.md. `track-wrong-currency` fails every event that plans `currency`. `call-bad-shape` fails only with
a rule that measures the call's shape, which the demo project does not ship (`tests/e2e/signals-calls.test.ts` adds one).

## 4. Consent

```bash
npm run demo -- --variants consent-required --port 4155
```

The example plan has no `consent: after` event and the demo map no `consent.accept`: use the plan of
`tests/e2e/consent.test.ts` (Meta `PageView` and GA4 `page_view` on home, both `consent: after`), map `consent.accept` to
the banner's «قبول الكل», and a journey that opens home, accepts consent and opens a product.

- With the consent step, both events pass.
- Remove the consent step and approve again: every `consent: after` event is "could not test: consent not given",
  never "fail".
- Add the bug `track-before-consent`: the Meta `PageView` check fails.

## 5. Live stores never send

Set `stage: live` and `tracking: { send: true }` in the profile, then run. Expected: exit 2 before any page, with the
message about live stores. Set the stage to `pre_launch`: the run sends, the report says `delivered`, and the sink
counts the requests (fewer than the events listed: one GA4 request can carry several events).

## 6. A proposed plan

```bash
npx meyar explore http://127.0.0.1:4155
npx meyar tracking propose meyar-explore
```

Run both exploration passes, with the cart allowed and the example journeys approved (spec 007's flow). Expected:
`meyar.tracking.proposed.yaml` with every event the demo store sent during them, their parameter names as `present`,
no value, and no identifying name.

## 7. Apps (after amendment 9.0.0)

With the demo Android app installed in a running emulator, and the plan's events set to `platform: firebase`:

```bash
npx meyar run --platform android --report-dir reports/android
```

Expected: the four Firebase events are read and pass. With `track-value-without-vat` switched on in the app, only
`add_to_cart` fails. After the run, `adb shell getprop debug.firebase.analytics.app` prints `.none.`. On iOS, the same
with `--platform ios` on the Simulator.

## 8. The owner walks

- **W1**, matgrk.goibrand.com, stage `live`: with a plan naming `/_storefront/client-log` as a `json` endpoint, each
  planned event ends with a result and a reason, and the report says every request was blocked.
- **W2**, an iBrand app debug build: the Firebase events of one journey are read and checked.
