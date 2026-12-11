# Data model: Tracking and API checks

Entities of the spec, the files they live in, and their rules. Field names are as they appear in files. The formats,
field by field, are in [contracts/](contracts/).

## Visit

One page or screen the shopper was on during a journey, opened by a step.

| Field | Meaning |
|---|---|
| `scenario`, `step` | the journey and the index of the step that brought the shopper here |
| `page` | the page name the step declares, or null when the step names none |
| `opened_at` | milliseconds from the start of the run |
| `consent` | `not_asked`, `given` or `no_banner`: the journey's consent state when the visit opened |
| `recordable` | whether Meyar could record tracking requests for the whole visit: always true while requests are blocked (they are recorded after the payment latch too, FR-014); with `send: true`, false once the latch closed |

A visit ends when the next step opens another one or the journey ends. Everything sent by its document belongs to it
(spec change P1). On an app, a visit is the screen a step lands on, and log lines are assigned by time.

## Store call (web only)

| Field | Meaning |
|---|---|
| `method` | GET, POST, … |
| `pattern` | path, then `?` and the query parameter names sorted, without values; at most 200 characters |
| `status` | the HTTP status, or null with no answer |
| `outcome` | `answered`, `failed` (no answer, a network error the page did not cause), `cancelled` (the page aborted it) or `refused` (Meyar's own safety refused it) |
| `answer_ms` | time from sent to the answer's headers |
| `visit` | the visit it belongs to |

Only requests of type fetch or XHR to the store's own site are store calls. `cancelled` and `refused` never count as
failed (FR-010). A store call is failed when `status >= 400` or `outcome = failed`.

## Console error count (web only)

Per visit: the number of `console.error` messages plus uncaught page errors. The text is never kept.

## Named call

In `meyar.map.json`, under `calls` (spec change P2):

| Field | Meaning |
|---|---|
| id | `call.<name>`, as an element id |
| `page` | the page name where it should be made |
| `method` | the method |
| `path` | a path, which may end with `*` (prefix); it matches against the pattern's path |
| `shape` | optional: a file, relative to the map, holding the answer shape |

Readings, for rules: `made` (1 or 0), `status` (the status of the first matching call of the visit), `answer_ms`, and
`shape_errors` (the number of fields missing or of the wrong type, only when `shape` is given).

`call` is a built-in element kind (contracts/map-calls.md): rules may name any `call.*` id with no `elements.yaml`
entry, a pack may not declare one, and a rule naming a call the map lacks is "could not test" (`not_mapped`). The
rules that read calls are the project's own, in `meyar-rules/`.

## Signal element

Declared in the pack's `elements.yaml` with `type: signal` and `signal: failed_calls | console_errors`. It has no map
entry, and its reading is the sum over every visit of the run. With no visit at all, the reading is "page not
reached". Its evidence holds the first 20 failed calls or the error count per visit.

## Tracking endpoint

From the pack's `tracking.yaml`, or the plan's `endpoints`:

| Field | Meaning |
|---|---|
| `id` | a lower-case name, such as `ga4` or `matgrk_client_log` |
| `hosts` | host names; `*.` prefixes allowed; `self` means the store's own host |
| `paths` | path prefixes |
| `format` | `ga4`, `meta`, `tiktok`, `snap`, `google_ads`, `json` or `query` |
| `event_field`, `params_field` | `json` and `query` only: where the event name and the parameters sit (dot paths) |
| `platform` | the platform name shown in the report |

A request matches the first endpoint (plan endpoints first, then the pack's) whose host and path prefix match. A
request to the store's own host matches only an endpoint that names `self`.

## Tracking request and tracking event

A tracking request is never kept as a whole. When it matches an endpoint, it is parsed at once into zero or more
tracking events, and then refused (or let through, FR-012).

| Tracking event field | Meaning |
|---|---|
| `platform`, `endpoint` | from the endpoint |
| `name` | the event name, as sent |
| `visit` | the visit it belongs to |
| `at_ms` | from the start of the run |
| `params` | only the parameters a plan event of that name and platform names, minus identifying ones: name to value (string or number, cut to 200 characters) |
| `identifying` | names of identifying parameters that were present (values dropped) |
| `other_names` | names of the other parameters, without values |
| `consent_signal` | GA4 only: the consent state the request declares (`granted`, `denied`, `unknown`), from `gcs` (research 2) |
| `delivered` | false when refused (the default), true when let through |

A request that matches an endpoint but parses to no event is recorded as `unreadable` with the endpoint id.

Store calls and tracking events, with their text, are written to `signals.json`. `report.json` gets only their
counts per step (contracts/report.md, FR-027).

## Tracking plan

`meyar.tracking.yaml` (contracts/tracking-plan.md): `version: 1`, optional `endpoints`, and `events`.

| Planned event field | Meaning |
|---|---|
| `id` | lower-case words joined by hyphens; the result id is `tracking.<id>` |
| `platform` or `endpoint` | which platform or endpoint id |
| `name` | the event name expected |
| `on` | `{ page: <name> }` or `{ step: open | search | sort | add_to_cart | checkout | consent | fill_contact }` |
| `params` | parameter name to an expectation: `present`, a value, `{ type }`, `{ pattern }`, or `{ equals \| at_least \| at_most: <expression>, within }` |
| `times` | optional: `once` or a number; default "one or more" |
| `consent` | optional: `after` (must not be sent before consent) or `any` (default) |
| `server_side` | optional `true`: out of reach, never sent from the browser |
| `severity` | `advice` (default) or `blocker` |
| `applies_to` | optional, as a rule's |
| `title` | optional `{ ar, en }`; default built from the name and platform |

Validation: unique ids; a known platform or a declared endpoint; a known step kind or a page name; expressions name
elements of the pack; an identifying parameter may be named only as `present` (its value is never compared).

## Occurrence

Each time the plan event's `on` matched a visit (or a step), in any journey. It holds the visit, the events of that
name seen in the visit, and its own verdict: `pass`, `fail_not_sent`, `fail_param`, `fail_times`, `fail_before_consent`,
or a could-not-test reason.

`fail_not_sent` needs all of: the step reached its page, the visit was `recordable`, the endpoint was readable, and
consent was as planned. Otherwise the occurrence is "could not test" with the reason that failed (`page_not_reached`,
`network_latched`, `endpoint_unreadable`, `consent_not_given`).

Every pass and fail carries a measured value (Principle III), as contracts/report.md's table says: the number sent,
1 or 0 for a match or presence, or how many times the event was sent (0 for `fail_not_sent`).

## Planned-event check

A `RuleResult` with `ruleId: tracking.<id>`, its severity, and the new optional field `tracking`:

| Field | Meaning |
|---|---|
| `platform`, `name` | as planned |
| `occurrences` | how many were judged, and how many passed |
| `verdict` | the deciding occurrence's verdict |
| `param` | on a parameter failure: the parameter's name, from the plan |
| `decided_by` | the occurrence that decided the result: journey and step |

The text value the store sent, when a parameter failed on text, is kept in `signals.json` only (contracts/report.md).
Numbers go in `measured`.

Result per plan event:

- **fail** when any occurrence failed;
- else **pass** when at least one occurrence passed;
- else **could not test**, with the reason of the first occurrence, or `no_occurrence` when none matched;
- **not applicable** when `applies_to` excludes the profile;
- **map stale** when an expression's element is stale on the visit.

New reason codes: `not_reachable_order`, `not_reachable_form`, `not_reachable_sign_in`, `server_side`,
`no_occurrence`, `consent_not_given`, `network_latched`, `endpoint_unreadable`, `platform_not_on_surface`,
`signals_capped`.

## Proposed plan

`meyar.tracking.proposed.yaml`: the same format as the plan, with each event seen as one planned event:

- `on` set to the page name of its visit, or the step kind when the visit has no page;
- every parameter name as `present`, never a value;
- identifying names left out.

Written by `meyar tracking propose`. It never overwrites `meyar.tracking.yaml`.

## Profile: the `tracking:` block

| Field | Meaning |
|---|---|
| `send` | `false` (default) or `true`: let tracking requests through. Refused when the stage is `live` or the mode is audit, with a message naming the stage. |
| `wait_seconds` | 1 to 30, default 5 |
| `plan` | optional path of the plan; default `meyar.tracking.yaml` |

## App debug log (after 9.0.0)

| Entity | Meaning |
|---|---|
| Log session | on Android, the properties set and the logcat reader for the app's process id; on iOS, the launch arguments and the log stream for the app's process |
| Log event | name and parameters parsed from one line, kept only as a tracking event with platform `firebase`; the line itself is dropped |

The log session always restores the properties it set, on every way a run ends (research 13).

## State: consent per journey

```text
not_asked --(consent step: pressed)--> given
not_asked --(consent step: no banner)--> no_banner
```

There is no transition back. Each journey has its own browser session, as today, so every journey starts at
`not_asked`, with no consent cookie. For an event marked `consent: after`:

- **On a visit in state `given` or `no_banner`**: judged on its parameters, as any event.
- **On a visit in state `not_asked`**:
  - if the same journey **later** reaches `given` (its consent step found the banner and pressed it), a send here is
    `fail_before_consent`, and not sending here is a pass for this occurrence;
  - otherwise (no consent step, or `no_banner`), it is never a "before consent" failure. When sent, it is judged on its
    parameters; when not sent, the occurrence is "could not test", `consent_not_given`.

So "before consent" can fail only after the journey has proved that the store asks for consent (FR-021).
