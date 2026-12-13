# Tracking and the store's own calls

Meyar watches what your store's pages send while a journey runs: the calls a page makes to the store's own server, the
errors it writes to the console, and the requests it sends to analytics and advertising platforms. It checks the
tracking requests against a plan you write, and it blocks every one of them, so that nothing reaches a platform.

معيار يراقب ما ترسله صفحات متجرك أثناء الرحلة: الطلبات التي تصنعها الصفحة إلى خادم المتجر، وأخطاء وحدة التحكم، وطلبات
التتبع المرسلة إلى منصات التحليل والإعلان. يقارن طلبات التتبع بخطة تكتبها، ويحجبها كلها افتراضيًا فلا تصل إلى أي منصة.

This page covers the web first. Android and iOS apps are read through the app's own analytics debug log (see
[Apps and the debug log](#apps-and-the-debug-log)).

## What is checked

| Measured                                                  | Where it comes from                              | Rules that read it                                  |
| --------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------- |
| failed store calls in a step                              | the calls the page makes to the store's own site | `signals.failed-calls` (ships in `sa-commerce`)     |
| console errors in a step                                  | the browser's console                            | `signals.console-errors` (ships in `sa-commerce`)   |
| a named store call: made, status, time, answer shape      | the `calls` part of your store map               | your own rules, in `meyar-rules/`                   |
| a planned tracking event: sent, its parameters, its count | the tracking requests, read against your plan    | the events of your plan, as results `tracking.<id>` |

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

| Field                    | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                     | lower-case words joined by hyphens; the result is `tracking.<id>`                                                                                                                                                                                                                                                                                                                                                                                     |
| `platform` or `endpoint` | exactly one: a platform of the pack (`ga4`, `meta`, `tiktok`, `snap`, `google_ads`), or an `endpoint` the plan defines                                                                                                                                                                                                                                                                                                                                |
| `name`                   | the event name, matched exactly                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `on`                     | `{ page: <name> }`, `{ step: <step> }`, or both, `{ step: <step>, page: <name> }`, when a step is done more than once and only one of its pages counts. The steps are `open`, `search`, `sort`, `add_to_cart`, `checkout`, `consent`, `fill_contact`, `open_item`, `choose`, `press`, `open_cart`, `set_quantity`, `remove_from_cart`, `apply_coupon`, `switch_language`, `back` and `place_order` (an order test only) (see [journeys](journeys.md)) |
| `params`                 | up to 30 parameters, each with an expectation (below)                                                                                                                                                                                                                                                                                                                                                                                                 |
| `times`                  | `once`, or a whole number from 1 to 10                                                                                                                                                                                                                                                                                                                                                                                                                |
| `consent`                | `after` (sent only once consent has been given) or `any` (the default)                                                                                                                                                                                                                                                                                                                                                                                |
| `server_side`            | `true` marks the event as sent from a server: out of reach                                                                                                                                                                                                                                                                                                                                                                                            |
| `severity`               | `advice` (the default) or `blocker`                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `applies_to`, `title`    | as in a rule: which profiles it applies to, and its title in Arabic and English                                                                                                                                                                                                                                                                                                                                                                       |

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

To start a plan, run a journey (a run writes `meyar-report/` unless you say `--no-report`) and propose one from what the run recorded:

```bash
meyar tracking propose meyar-report  # writes meyar.tracking.proposed.yaml, names each event and its parameters, never a value
```

It never writes over `meyar.tracking.yaml`, and it refuses to overwrite a file (`--out <file>` names another). Read the
proposal, keep what is right, and save it as your plan.

A GA4 event may name a parameter by its documented name (`page_location`, `page_title`, `page_referrer`, `language`,
`screen_resolution`, `ga_session_id`, `ga_session_number`, `engagement_time_msec`) or by the short name the request sends
(`dl`, `dt`, `dr`, `ul`, `sr`, `sid`, `sct`, `_et`). Both mean the same parameter, so an older plan with `dl` still judges
the same events. Naming one parameter in both forms in one event is refused. On any other platform a name is taken as
written.

## Results

Each planned event ends as one of these results:

| Result         | When                                                                                                                                                                                                                             |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| pass           | sent after its step, with every planned parameter as planned                                                                                                                                                                     |
| fail           | not sent (`fail_not_sent`); sent with a parameter not as planned (`fail_param`); sent a different number of times from `times` (`fail_times`); or sent before consent where `consent: after` was planned (`fail_before_consent`) |
| not applicable | the plan says it does not apply to this profile                                                                                                                                                                                  |
| could not test | out of reach (below), or the step was not reached, or the request could not be read                                                                                                                                              |
| map stale      | a measured element the parameter compares with is no longer where the map says                                                                                                                                                   |

A fail always carries a measured value: the value sent, or how many times the event was sent. A "not sent" fail happens only
when the step reached its page and Meyar could watch the requests for the whole wait, and consent was as the plan asks.
The one exception is a link of a chain: it names the detail that is missing or changed, and never shows its values
([below](#details-that-follow-a-product)).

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

Every tracking request is recorded and then stopped: it never leaves your machine. Meyar answers the page itself, with an
empty success, or a picture of one pixel where the tag asked for a picture. A tag that sends again when a request fails
therefore sends once, as it does for a shopper, and `times: once` counts what the store does. (Up to 0.3.2 the page got a
failed request, and such a tag was counted twice.) A request sent after the payment step has begun is still recorded and
stopped, so an event sent there can be checked.

Nothing else changes this, and no option, file or flag does either, except one: the config's `tracking` block may set
`send: true`, which lets tracking requests through on a stage that is not `live`, in a mode that is not `audit`. Set on a
live stage, or in audit mode, the run stops with exit 2 before any page opens:

```yaml
tracking:
  send: false # the default; true is refused on a live stage and in audit mode
  wait_seconds: 5
  plan: meyar.tracking.yaml
```

The report says what happened to the requests: `delivery` is `blocked`, or `sent` when `send: true` let them through.
The summary line reads, for example, `Tracking: 12 events planned, 9 pass, 1 fail, 2 could not test; 14 events recorded,
their requests blocked.` The count is of events: one request can carry several (GA4 sends them in batches).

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

| Outcome             | Meaning                                                                                |
| ------------------- | -------------------------------------------------------------------------------------- |
| `done`              | the banner's accept button was pressed                                                 |
| `done`, `no banner` | the page has no banner, or the map does not hold `consent.accept`; the journey goes on |
| `refused`           | the gate refused the label                                                             |
| `stale`             | the button was found but had changed before the press                                  |

The step does not move the payment phase. Journey approval covers it, as it covers every step. A `consent: after` event
fails only when the same journey later has a consent step that found the banner and pressed it. Where no approved journey
has a consent step after its first page, `meyar tracking check` says so, and the "before consent" part is then not judged.

To map the button yourself, give the element a `css` find, for example one of the known banner tools' buttons, or a role
and name:

```json
"consent.accept": { "page": "home", "find": { "css": "#onetrust-accept-btn-handler" } }
```

## Details that follow a product

Some checks need more than one event. A shopper searches for a word, opens a product from the results, adds it, and
goes to the checkout. The product, and the list and the word it came from, should still be there at the checkout. A
**chain** says that: what the first event holds must still be in each later event.

A chain needs events that send the details. This plan is for a store that sends GA4 events with the product's list and
search word. The ten journeys in [`examples/journeys/`](../examples/journeys) have a fuller plan of the same kind:

```yaml
version: 1
events:
  - id: ga4-select-item
    platform: ga4
    name: select_item
    on: { step: open_item }
    params:
      items:
        each:
          item_id: present
          item_list_id: present
          search_term: present
  - id: ga4-add-to-cart
    platform: ga4
    name: add_to_cart
    on: { step: add_to_cart }
    params:
      items:
        each:
          item_id: present
  - id: ga4-begin-checkout
    platform: ga4
    name: begin_checkout
    on: { step: checkout }
    params:
      items:
        each:
          item_id: present
chains:
  - id: bought-from-search
    platform: ga4
    follows: { product: item_id }
    starts: { event: select_item, where: { items.item_list_id: search_results } }
    then: [add_to_cart, begin_checkout]
    carries: [items.item_list_id, items.search_term]
    severity: blocker
```

`follows` says which product is followed: here `item_id`, the one product of the first event. `starts` says which first
event counts: a `select_item` from the `search_results` list. `then` lists the later events in order. `carries` lists the
details that must be the same in each later event as in the first.

Each link of a chain gets its own result, `tracking.bought-from-search.<event>`:

| Result                                   | When                                                                                                        |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| pass                                     | The later event holds the followed product, and every carried detail is the same                            |
| fail, `chain_missing_product`            | The later event was sent without the followed product                                                       |
| fail, `chain_missing` or `chain_changed` | A carried detail is absent, or not the same. The report names the detail and never its values               |
| fail, `fail_not_sent` or `fail_times`    | As for an event above                                                                                       |
| could not test, `chain_not_started`      | The first event was not seen, it held several products where one is followed, or it lacked a carried detail |
| could not test, `step_not_reached`       | The journey stopped before the step of the first event                                                      |
| out of reach, `not_reachable_order`      | A `purchase` in a run. See below                                                                            |

**Which first event counts.** A shopper may click several products before the checkout. For a chain that follows a
product, it is the last click whose product is in the chain's next event, such as `add_to_cart`. If that event holds
none of the clicked products, it is the last click before it. For `follows: journey`, it is the last first event before the
chain's first later event.

**When the first event itself is wrong.** A chain that starts with a click on the `recommendations` list never starts when
the store names another list in that click: the result is "could not test", not a fail. Write an event for the click too,
on the page that the press lands on, with the list it must name. The events `ga4-select-recommended` and
`ga4-select-favourite` of the [ten journeys](journeys.md) do that. In the same way, a link is met by any later event of its
name: to judge one cart page and not an earlier one, write an event on that page.

**Where to keep a detail.** Keep it until the order, where the store can read it again at the payment page: in the cart
line, or on the server with the order. A mark kept only in the browser, such as a value the page reads once, is often
lost by the payment page. A run stops before the order, so it cannot show you that loss.

**Comparing values.** Values are compared as text after trimming, and numbers as numbers, so `1` and `1.0` are the same.
Meyar holds the values in memory and writes them to no file. A search word is the shopper's own text, so it is never
kept, and a fail names only the detail, not its value.

**What a chain does not prove.** A chain shows what the pages sent, in the order of the journey. It does not show what
the platform did with an event, an event that the store's server sends, or the order's own event. A run does not reach
the order, so a `purchase` in `then` is out of reach, with the reason `not_reachable_order`.

**Contact details.** Meyar removes the identifying parameters of a request, such as an email, a phone number or a user
id, at once, before anything is kept. Meyar does not look for contact details inside other values, such as a search
word. So take a contact detail out of a search word before the store sends it.

A Meta chain names its products `contents.<field>` instead of `items.<field>`, and the check says which one to use.

## Check the purchase event

An ordinary run stops at the payment step. Meyar never places an order in a run, so the purchase event stays "could not
test". To see it, open a watched window and place a test order yourself:

```bash
meyar watch --scenario <id>
```

`<id>` is a journey you have approved. Leave out `--scenario` and the window opens at the store's first page instead.

Meyar asks in your terminal, each time, whether the store takes test orders only. Nothing answers that question for you.
It opens only when your profile names the store and holds the date of that answer, written by you:

```yaml
target:
  url: https://uat.your-store.example
watch:
  confirmed_test_orders: 2026-12-13
```

The date must be today or earlier, and no older than 90 days. After that the command stops and says which line to renew.
It also stops for a live store, an audit or research profile, an app, a run with no terminal or no screen, and a store
with no tracking plan. It stops before any page opens.

Then Meyar walks the journey to the payment step, under the same limits as a run, or to the checkout page when the store
asks for the address first. It hands the window to you there. From
that moment Meyar presses, types, chooses and submits nothing in the window, and nothing in the command can undo the
handover. You add the address if the checkout asks for it, choose the payment, and place the order. Once the store
confirms the order, stay on that page for a few seconds: the purchase event is sent from there. Then close the window,
or press Ctrl+C.

Your payment may go on to the payment gateway's and the bank's own pages. Meyar reads, keeps and photographs nothing on
those pages. It records only that the window left the store, and whether it came back. Pop-up windows are refused.

The window closes by itself after 15 minutes. `--max-minutes` sets another time, up to 30. Once it closes, Meyar asks
"Did the store confirm the order?" and writes the report to `meyar-watched/`, as `watched.json` and `watched.html`.
`--report-dir` picks another folder. The report marks your answer as your word. Meyar cannot check it. Nor can Meyar
know whether the store's payment method is a test one: that is the question you answer.

The report lists the plan's events and chains with their results, as a run does, plus the order's outcome as your word.
It has no score. The exit code is 0 when no result failed, 1 when one did, and 2 when the command stopped before the
handover. Use `--json` for the report as JSON.

## Out of reach, and why

Some events Meyar can never produce, because they need an order, a form or a sign-in. A check never places an order (only
an order test on a sandbox does, see [`docs/orders.md`](orders.md)), never submits a form, and never types credentials. Those events are listed before a run, with a reason, and they are "could not
test", never "fail":

| Reason                    | Events (the `sa-commerce` pack)                                                                                                                                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `not_reachable_order`     | GA4 `purchase`, `refund`; Meta `Purchase`; TikTok `CompletePayment`, `PlaceAnOrder`; Snap `PURCHASE`                                                                                                                                              |
| `not_reachable_form`      | GA4 `add_payment_info`, `add_shipping_info`, `generate_lead`; Meta `AddPaymentInfo`, `Lead`, `CompleteRegistration`, `SubmitApplication`, `Contact`; TikTok `AddPaymentInfo`, `SubmitForm`, `CompleteRegistration`; Snap `ADD_BILLING`, `SIGN_UP` |
| `not_reachable_sign_in`   | GA4 `login`, `sign_up`                                                                                                                                                                                                                            |
| `server_side`             | any event marked `server_side: true`                                                                                                                                                                                                              |
| `step_not_reached`        | an event whose step was not done: the journey stopped there or before, for example because the map lacks the search box. The report names the step and the element                                                                                |
| `no_occurrence`           | an event whose `on` no approved journey reaches                                                                                                                                                                                                   |
| `platform_not_on_surface` | on the web, a `firebase` event (the app log is not read on the web); on an app, any event that is not `firebase`                                                                                                                                  |

A page the pack knows, a page kind such as `checkout` or a step page of a journey template, that no approved journey opens
is out of reach for `no_occurrence`, not a mistake in the plan. A page name that nobody knows is a mistake, and the check
names the closest known pages. When an event is out of reach the run reports it as could not test, never as a fail.

The lists are in the pack's `tracking.yaml`. Server-side events are out of reach because Meyar sees only the browser's
requests.

## Apps and the debug log

On an app, Meyar reads the tracking events your app sends through Firebase Analytics, from the app's own debug log, in
the Android emulator or the iOS Simulator only. It reads no network traffic. Plan events for an app with
`platform: firebase`; every other platform is "could not test" `platform_not_on_surface`, and `meyar run` lists those
before the run starts.

- **Android, in the emulator.** Before the first step Meyar reads three properties (`debug.firebase.analytics.app`,
  `log.tag.FA`, `log.tag.FA-SVC`), sets them for your app, and reads logcat for your app's process only. On every way
  the run ends (done, time cap, a wall, a crash, Ctrl+C) it puts each property back as it was. On a device that is not an
  emulator, or when a property cannot be read, it switches nothing on and the report says why.
- **iOS, in the Simulator.** Meyar launches your app with Firebase's three debug arguments and reads the Simulator's log
  for your app's process only. If no analytics line comes within 10 seconds, it writes two Firebase debug settings in
  your app's own settings (`/google/firebase/debug_mode`, `/google/measurement/debug_mode`), relaunches the app, and
  deletes both settings on every way the run ends. The report says when it did this. This is the one case where Meyar
  changes your app.

Meyar cannot hold back what your app sends: the events go to the Firebase project your build is set up for, and the
report says so (`delivery` is `app_sent`), with the backend kind and level. Point a debug build at a test project. Each
log line is read once and dropped: only the parameters the plan names are kept, and identifying parameters keep their
name only, as on the web.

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

| Command                                             | What it does                                                                                                                 |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `meyar run <address> --tracking <file>`             | runs with that plan                                                                                                          |
| `meyar run <address> --no-tracking`                 | runs without the plan; store calls are still recorded                                                                        |
| `meyar tracking check [--tracking <file>] [--json]` | checks the plan; opens nothing and sends nothing                                                                             |
| `meyar tracking propose <folder> [--out <file>]`    | proposes a plan from a run's report folder or an exploration folder; never overwrites your plan                              |
| `meyar run ... [--report-dir <folder>]`             | writes `report.html`, `report.json` and `signals.json` to `meyar-report/`, or to the folder given; `--no-report` writes none |

The MCP tool `meyar_tracking_check` gives the same answer as `meyar tracking check --json`, with ids, states and reasons only.

Tracking results appear in the dashboard on each step card, with the store calls and console errors of that step.
[`docs/explore.md`](explore.md) describes the explorer. It records the tracking requests it sees, always blocked, and
writes their names (never a value) to `tracking-seen.json` in the exploration folder, so `meyar tracking propose
<exploration folder>` can start a plan before any journey is approved.
