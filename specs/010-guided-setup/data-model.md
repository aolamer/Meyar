# Data model: Guided setup

All files are in the developer's project. New fields are optional, so every file of 0.3.2 stays valid.

## Profile: `meyar.config.yaml` (changed)

| Field | Values | Meaning |
|---|---|---|
| `unconfirmed` | list of field names: `mode`, `url`, `countries`, `customer_type`, `languages`, `payment_methods`, `stage`, `vat_registered` | Facts that took a default. Absent in older files |
| `scope` | `all`, or a list of areas | The saved choice. The setup writes it only when it was answered |

## Pack: `pack.yaml` (changed)

`areas`: a list of `{ id, title: { ar, en }, rules: [<prefix>] }`. Each prefix belongs to at most one area. A prefix in no
area is an area of its own name. For `sa-commerce`: `arabic`, `search`, `catalogue`, `checkout` (prefixes `checkout` and
`payments`), `calls` (prefix `signals`), `trust`. `tracking` is added by the engine when there is a plan.

## Choice (in memory and in the report)

`{ kind: all | part, areas, scenarios, rules, source: option | profile | asked }`, then resolved to the journeys to walk and the
rules to decide. An unknown name, or a choice that needs a journey nobody approved, stops the run or is said in the list:

- unknown name: exit 2, with the closest names;
- a chosen rule with no approved journey: the rule ends "could not test", as today.

## Journey: `meyar.scenarios.yaml` (changed)

`language`: optional language code. In the fingerprint only when present.

## Cover (observed)

| Field | Meaning |
|---|---|
| `page`, `step` | Where it appeared |
| `extent` | `page` or `element`, with the element's id |
| `in_frame` | True for another site's frame: it cannot be read or pressed |
| `photo` | The picture, under the report's usual rules |
| `handled_by` | The entry step's id, or null |
| `returned` | True when it came back after being closed |

No text of the popup is kept in the report beyond the name of the control pressed, trimmed and escaped.

## Entry step: `meyar.entry.yaml` (new)

```yaml
version: 1
steps:
  - id: language-ar
    kind: language            # close | country | language | store
    value: "السعودية، عربي"    # what was chosen; not for close
    language: ar              # serves journeys in this language; optional
    pages: any                # or a list of page names
    expect: { role: dialog }  # a web find, as in the map; must be the cover or inside it
    do:
      - press: { role: button, name: "السعودية عربي" }
    approved: { on: 2026-12-13, how: chat, hash: "sha256:…" }
```

Rules: 1 to 4 actions; `press` or `choose: { find, option }`; no action types. At most 20 steps. `value` is required for all
kinds but `close`. The hash covers everything but `approved`. A step with no approval, or one that does not match, never acts.

**Result of a step in a visit**: `done`, `not shown`, `stale` (cover there, control not), `refused` (safety), `not approved`,
`failed`.

## Journey steps: `meyar.scenarios.yaml` (changed) and the draft (new input)

The steps of [contracts/journeys.md](contracts/journeys.md). In the fingerprint as written, with every argument, so an approval of
0.3.3 stays valid and any change to a new step asks again. A draft is the same file with no `approved`, plus `cannot: [{ part, why }]`
for what the agent already knows no journey can do.

## Project elements: `meyar-rules/elements.yaml` (new)

`{ version: 1, elements: { own.<name>: <a pack's element definition> } }`. At most 60. An id outside `own.` is refused.

## Tracking plan: `meyar.tracking.yaml` (changed)

`params.items.each` and `chains`, as in [contracts/tracking-plan.md](contracts/tracking-plan.md).

**What is followed (in memory only)**: the journey, the chain, the product or products if any, and the carried details' values from the last
`starts` event before the next event of `then`. Dropped when the journey is judged.

## Watched journey (new)

Profile: `watch: { confirmed_test_orders: <date> }`. Report: [contracts/report.md](contracts/report.md). States: asked → walking → handed over (never back) →
(`completed` | `closed` | `time_limit` | `left_site`) → the person's word → judged. Never goes back to open.

## Order tests (new)

Profile: `orders`, as in [contracts/orders.md](contracts/orders.md). Pack: `gateways.yaml`, for each gateway its test evidence, test cards
and codes, each with source and date. `checkout_site` in a sandbox: at most one. On the machine, outside the project: the permission (host, hash of `orders.live`, date, signature)
and the list of orders (store, day, journey, method, total, number, state).

**State of an order**: checked → written down → pressed → `placed` | `unknown` → settled. A crash after "written down" leaves `unknown`.

## Agent's picks (input file, strict)

`{ version: 1, elements: { <id>: { page, find, reason } }, slots: { <name>: { path, reason } }, entry: [ { …entry step without
approved, reason } ] }`. Reasons are at most 200 characters, shown as plain text. No field says absent, certain or approved:
one that does is refused.

## Setup proposal: `meyar.setup.proposed.yaml` (new, written by the tool)

Per line: the id, its kind (`element`, `page`, `word`, `entry`), the content, `origin` (`developer`, `explorer`, `agent`), `certain`
with the reason codes when not, the photo's name, the reason, other candidates, and `state` (`new`, `differs`, `same`,
`not found`, `refused` with its code). Then `fingerprint` over all lines that can be accepted.

Order: `differs`, uncertain, not found, certain, same.

## Map: `meyar.map.json` (changed)

`accepted`: `{ on, how, hash }` over the web part's elements and slots at the moment they were accepted. A mismatch later is
said in the report and changes nothing else.

## State of an entry step

proposed → (accepted in chat or terminal) approved → (any field changed) not approved → approved again.
approved → (control gone while the cover is there) stale → repaired by a new proposal for that step only.
