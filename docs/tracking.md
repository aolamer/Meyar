# Tracking and the store's own calls

Meyar watches what your store's pages send while a journey runs: the calls a page makes to the store's own server, the
errors it writes to the console, and the requests it sends to analytics and advertising platforms. It checks the
tracking requests against a plan you write, and it blocks every one of them, so that nothing reaches a platform.

معيار يراقب ما ترسله صفحات متجرك أثناء الرحلة: الطلبات التي تصنعها الصفحة إلى خادم المتجر، وأخطاء وحدة التحكم، وطلبات
التتبع المرسلة إلى منصات التحليل والإعلان. يقارن طلبات التتبع بخطة تكتبها، ويحجبها كلها افتراضيًا فلا تصل إلى أي منصة.

This page covers the web. Apps are not read yet (see [Apps and the debug log](#apps-and-the-debug-log)).

## What is checked

| Measured                                                 | Where it comes from                                    | Rules that read it                                    |
| -------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------- |
| failed store calls in a step                             | the calls the page makes to the store's own site       | `signals.failed-calls` (ships in `sa-commerce`)       |
| console errors in a step                                 | the browser's console                                  | `signals.console-errors` (ships in `sa-commerce`)     |
| a named store call: made, status, time, answer shape     | the `calls` part of your store map                     | your own rules, in `meyar-rules/`                     |
| a planned tracking event: sent, its parameters, its count | the tracking requests, read against your plan          | the events of your plan, as results `tracking.<id>`   |

Both signal rules read every journey, apply to the web only, and have severity advice.

## The tracking plan

The plan is `meyar.tracking.yaml`, beside `meyar.config.yaml`. A different file can be named in the config's `tracking`
block (`plan:`, a path relative to the config) or with `--tracking <file>`. `--no-tracking` ignores the plan for one run;
store calls are still recorded. The example in [`examples/tracking/`](../examples/tracking) runs against the demo store.

```yaml
version: 1
events:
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
```

| Field                    | Meaning                                                                                                                       |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `id`                     | lower-case words joined by hyphens; the result is `tracking.<id>`                                                              |
| `platform` or `endpoint` | exactly one: a platform of the pack (`ga4`, `meta`, `tiktok`, `snap`, `google_ads`), or an `endpoint` the plan defines        |
| `name`                   | the event name, matched exactly                                                                                               |
| `on`                     | `{ page: <name> }`, or `{ step: open \| search \| sort \| add_to_cart \| checkout \| consent \| fill_contact }`               |
| `params`                 | up to 30 parameters, each with an expectation (below)                                                                         |
| `times`                  | `once`, or a whole number from 1 to 10                                                                                        |
| `consent`                | `after` (sent only once consent has been given) or `any` (the default)                                                        |
| `server_side`            | `true` marks the event as sent from a server: out of reach                                                                    |
| `severity`               | `advice` (the default) or `blocker`                                                                                            |
| `applies_to`, `title`    | as in a rule: which profiles it applies to, and its title in Arabic and English                                               |

A parameter expectation is one of: `present` (sent, any value); a string or number (sent, equal to it); `{ type: number |
string | list }`; `{ pattern: <regex> }`; `{ equals: <expression>, within: <n> }`, `{ at_least: <expression> }` or `{ at_most:
<expression> }`, where the expression reads a measured element such as `product.price`. A parameter named in the engine's
identifying list (an email, a phone, a user or client id, and the like) may only be `present`; any other expectation is
refused when the plan loads.

Check the plan without running anything:

```bash
meyar tracking check                 # the plan, against the pack, the map and the approved journeys
meyar tracking check --json          # the same as an object: { valid, events: [{ id, state, reason }] }
```

A problem in the plan stops the check with exit 2, naming the file, the event and the line. An event that cannot be
reached is listed with its reason and is not an error. The plan needs no approval of its own; the journeys it relies on
do, as every journey does.

To start a plan, run a journey with `--report-dir` and propose one from what the run recorded:

```bash
meyar tracking propose meyar-report  # writes meyar.tracking.proposed.yaml, names each event and its parameters, never a value
```

It never writes over `meyar.tracking.yaml`, and it refuses to overwrite a file (`--out <file>` names another). Read the
proposal, keep what is right, and save it as your plan.

## Results

Each planned event ends as one of these results:

| Result         | When                                                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| pass           | sent after its step, with every planned parameter as planned                                                                              |
| fail           | not sent (`fail_not_sent`); sent with a parameter not as planned (`fail_param`); sent a different number of times from `times` (`fail_times`); or sent before consent where `consent: after` was planned (`fail_before_consent`) |
| not applicable | the plan says it does not apply to this profile                                                                                            |
| could not test | out of reach (below), or the step was not reached, or the request could not be read                                                         |
| map stale      | a measured element the parameter compares with is no longer where the map says                                                             |

A fail always carries a measured value: the value sent, or how many times the event was sent. A "not sent" fail happens only
when the step reached its page and Meyar could watch the requests for the whole wait, and consent was as the plan asks.

`wait_seconds` in the config's `tracking` block is how long a step waits for its planned events, from 1 to 30, default 5.

## Store calls and named calls

For each call a page makes to the store's own site, a step records the method, the path, the names of the query parameters
(never their values), the status, the time to the answer, and whether it failed. A call Meyar refused itself, or one the page
cancelled, is not counted as failed. Failed calls are the ones with no answer or a status of 400 or more.

A named call is a store call you give a name to, in the `calls` part of `meyar.map.json`:

```json
"calls": {
  "call.delivery_estimate": {
    "page": "product",
    "method": "GET",
    "path": "/api/delivery-estimate",
    "shape": "shapes/delivery-estimate.json"
  }
}
```

`path` is a path with no query part; a final `*` makes it a prefix. A rule reads four measures of it: `made` (1 when the
call was sent on the page, else 0), `status`, `answer_ms` and `shape_errors`. The optional `shape` is a file of the fields
the answer must have, written as a subset of JSON Schema (`type`, `required`, `properties`, `items`, nested six levels
deep). Any other keyword is refused when the map loads. Only JSON answers of up to 1 MB are checked. The report lists the
paths of the fields that are missing or of the wrong type, never the values.

Each visit records at most 200 store calls and 200 tracking requests; a run records at most 2,000 of each. Beyond that
Meyar counts them without keeping them, and the report says how many were dropped.

## Blocked by default, never sent on a live store

Every tracking request is recorded and then refused, the way an ad blocker refuses one. The page gets a blocked request,
which its tags take as a refusal, so the page goes on as it would with a blocker installed. A request sent after the
payment step has begun is still recorded and refused, so an event sent there can be checked.

Nothing else changes this, and no option, file or flag does either, except one: the config's `tracking` block may set
`send: true`, which lets tracking requests through on a stage that is not `live`, in a mode that is not `audit`. Set on a
live stage, or in audit mode, the run stops with exit 2 before any page opens:

```yaml
tracking:
  send: false        # the default; true is refused on a live stage and in audit mode
  wait_seconds: 5
  plan: meyar.tracking.yaml
```

The report says what happened to the requests: `delivery` is `blocked`, or `sent` when `send: true` let them through.
The summary line reads, for example, `Tracking: 12 events planned, 9 pass, 1 fail, 2 could not test; 14 requests recorded
and blocked.`

Meyar never calls an API. It watches the requests the page and its tags make, and sends nothing itself.

## The consent step

A journey can press the cookie banner's accept button with a step of its own:

```yaml
steps:
  - open: /
    page: home
  - consent: accept
  - open: /product/dates-sukkari
    page: product
```

The step presses `consent.accept`, which is a mapped element like any other, through the action gate. The pack's
`sa-commerce` element carries consent words in Arabic and English (قبول, موافق, Accept, Allow all, and others), and refuses
a label that holds a reject or settings word, or any word a shopper pays or signs in with. Another country's pack brings its
own words.

| Outcome        | Meaning                                                                                |
| -------------- | -------------------------------------------------------------------------------------- |
| `done`         | the banner's accept button was pressed                                                 |
| `done`, `no banner` | the page has no banner, or the map does not hold `consent.accept`; the journey goes on |
| `refused`      | the gate refused the label                                                             |
| `stale`        | the button was found but had changed before the press                                 |

The step does not move the payment phase. Journey approval covers it, as it covers every step. A `consent: after` event
fails only when the same journey later has a consent step that found the banner and pressed it. Where no approved journey
has a consent step after its first page, `meyar tracking check` says so, and the "before consent" part is then not judged.

To map the button yourself, give the element a `css` find, for example one of the known banner tools' buttons, or a role
and name:

```json
"consent.accept": { "page": "home", "find": { "css": "#onetrust-accept-btn-handler" } }
```

## Out of reach, and why

Some events Meyar can never produce, because they need an order, a form or a sign-in. Meyar never places an order, never
submits a form, and never types credentials. Those events are listed before a run, with a reason, and they are "could not
test", never "fail":

| Reason                     | Events (the `sa-commerce` pack)                                                                                             |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `not_reachable_order`      | GA4 `purchase`, `refund`; Meta `Purchase`; TikTok `CompletePayment`, `PlaceAnOrder`; Snap `PURCHASE`                         |
| `not_reachable_form`       | GA4 `add_payment_info`, `add_shipping_info`, `generate_lead`; Meta `AddPaymentInfo`, `Lead`, `CompleteRegistration`, `SubmitApplication`, `Contact`; TikTok `AddPaymentInfo`, `SubmitForm`, `CompleteRegistration`; Snap `ADD_BILLING`, `SIGN_UP` |
| `not_reachable_sign_in`    | GA4 `login`, `sign_up`                                                                                                      |
| `server_side`              | any event marked `server_side: true`                                                                                        |
| `no_occurrence`            | an event whose `on` no approved journey reaches                                                                             |
| `platform_not_on_surface`  | on the web, a `firebase` event (the app log is not read on the web); on an app, any event that is not `firebase`        |

The lists are in the pack's `tracking.yaml`. Server-side events are out of reach because Meyar sees only the browser's
requests.

## Apps and the debug log

Not available yet. Reading an app's analytics debug log is planned as a later part of spec 008: on Android in the emulator
and on iOS in the Simulator, with the app's own log lines only, and no network traffic. It waits for an amendment of the
constitution (version 9.0.0), which the owner has not yet approved. Until then an app run records no tracking events, and
`meyar tracking check` lists an app's events that are not `firebase` as out of reach (`platform_not_on_surface`).

The planned iOS path has one exception to Meyar's rule that it never installs or changes an app. If the launch arguments
do not switch the debug log on, Meyar would write two debug settings to the app in the Simulator and delete them after the
run, and the report would say so. This is not built.

## Privacy: what is never kept

- A request is read in memory. Only the parameters the plan names are kept, with text cut to 200 characters. Every other
  parameter keeps its name and no value, and the request is then dropped.
- An identifying parameter keeps only its name, even when the plan names it. The engine's list (emails, phones, user and
  client ids, hashed values, device and click identifiers, and the like) can be extended by a pack, never shortened.
- Text the store sent (parameter values, call paths, query names) goes to `signals.json` and to `report.html`, labelled as
  taken from the store. `report.json`, the terminal output, the MCP tools and the prompts carry ids, result codes and
  numbers only. A coding agent is told not to open `signals.json`.
- Contact details from your profile are never shown in any report.
- Store calls are kept as a path and parameter names, never as values.

The end-to-end tests (`tests/e2e/tracking.test.ts`) plant identifying values and store text in the demo store's requests,
and check that no file a run writes holds an identifying value, and that `report.json` and the terminal hold no store text.

## The config block and the commands

| Command                                                   | What it does                                                                                 |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `meyar run <address> --tracking <file>`                   | runs with that plan                                                                          |
| `meyar run <address> --no-tracking`                       | runs without the plan; store calls are still recorded                                        |
| `meyar tracking check [--tracking <file>] [--json]`       | checks the plan; opens nothing and sends nothing                                             |
| `meyar tracking propose <folder> [--out <file>]`          | proposes a plan from a run's report folder or an exploration folder; never overwrites your plan |
| `meyar run ... --report-dir <folder>`                     | writes `report.html`, `report.json` and, beside them, `signals.json`                         |

The MCP tool `meyar_tracking_check` gives the same answer as `meyar tracking check --json`, with ids, states and reasons only.

Tracking results appear in the dashboard on each step card, with the store calls and console errors of that step.
[`docs/explore.md`](explore.md) describes the explorer. It records the tracking requests it sees, always blocked, and
writes their names (never a value) to `tracking-seen.json` in the exploration folder, so `meyar tracking propose
<exploration folder>` can start a plan before any journey is approved.
