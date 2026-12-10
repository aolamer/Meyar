# Data Model: Android app testing

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md) | **Research**: [research.md](research.md)

Nothing here changes what the web run reads or writes. Every addition is optional, so a web project, a web map, a web
journey file and a web report stay valid and unchanged (SC-006). Field names are those the files and the report use.

## 1. Platform

`web` or `android`. One run has exactly one platform.

| Where it is carried | Form | Default |
|---|---|---|
| The run | `meyar run --platform android` | `web` |
| A rule or a journey template | `applies_to.platforms: [web, android]` | absent means `[web]` only |
| An approved journey | `platform: android` on the journey | absent means `web` |
| The profile and the report | `platform: android` | **omitted for web**, so a web report is unchanged |

## 2. Project config: the `android` block (Target app)

An optional block in `meyar.config.yaml`. A web run ignores it. An Android run refuses to start without `app` and
`backend` (FR-004, FR-070).

| Field | Type | Rule |
|---|---|---|
| `android.app` | string | the app's application identifier: dotted segments, each starting with a letter, `[A-Za-z0-9_]` after; at least two segments |
| `android.backend.url` | string | an `http` or `https` URL with no user name or password: the test backend the developer says the app talks to |
| `android.backend.confirmed_production` | date `YYYY-MM-DD` | (spec 006) instead of `confirmed_not_production`, only where `apps.production` permits; see `specs/006-production-app-runs/contracts/production-runs.md` |
| `android.backend.confirmed_not_production` | date `YYYY-MM-DD` | the developer's confirmation that it is not production; the same pattern as `permission.confirmed` |
| `android.signed_in` | boolean, default `false` | the developer says the emulator was prepared with a signed-in test account; the report says so (FR-006) |
| `android.serial` | string `emulator-<digits>`, optional | which emulator when several run; a physical device serial is rejected by the schema |

`contact` (phone, address) is shared with the web. On Android only digits and `+` can be typed, so the address parts
typed are those whose value is made of digits (building number, postal code, additional number); the others are
skipped and the step record says which (research 6).

## 3. Map: the `android` part

Optional top-level key in `meyar.map.json`, beside `elements` (the web part). `version` stays 1.

```text
android
├── slots?     record slot name -> string   the way to reach a screen or a value (a deep link such as store://product/dates)
└── elements   record element id -> entry
```

An **entry** is one of:

| Form | Fields |
|---|---|
| found | `screen` (lower-case word), `find`, optional `error` (a `find`) |
| absent | `screen`, `state: "absent"`, `confirmed` (a date): only this can make a rule fail for absence |

A **find** has exactly one of these three ways to name a node, and optionally `after`:

| Key | Matches |
|---|---|
| `id` | the node's `resource-id`: exactly the bare tag, or the part after `:id/` for a View |
| `text` | the node's visible text, after collapsing white space, exactly |
| `role` with optional `name` | the node's role (research 5) and, when given, a name containing the words (folded, as the web's `getByRole`) |
| `after` | the visible text of the node before it in the dump's order, contained in it, as on the web |

Element ids are the pack's. Whether an entry is the right kind of thing and carries the right words is decided by the
pack's element definition, shared with the web (FR-021).

## 4. Journey (Scenario)

The entry in `meyar.scenarios.yaml` is the web's, plus:

| Field | Meaning |
|---|---|
| `platform` | `android` for an Android journey; absent means `web` |

- The approval fingerprint covers the id and the steps as now. For an Android journey it also covers `platform`; a web
  journey's fingerprint is computed exactly as before, so existing approvals stay valid.
- A run only loads the journeys of its own platform. The other platform's journeys are neither run nor reported as
  unapproved.
- The verbs on Android: `open` (a deep link, validated), `sort`, `add_to_cart`, `checkout`, `fill_contact`. `search`
  is not available on Android; a journey that uses it is refused before the device is touched.
- A step's `page` names a screen of the Android map part.

## 5. Rule and template: `platforms`

`applies_to` gains `platforms` (non-empty list of `web`, `android`). `appliesTo()` checks it first; a rule that does
not apply to the run's platform ends as `not_applicable` with the reason `not_on_platform`. A file that lists no
platform applies to the web only. Journey templates use the same field; proposals for an Android project are made
only from templates that include `android`, at most eight (FR-041).

## 6. Device and Test environment

Read at the start of a run, never changed.

| Field | Source | Unreadable means |
|---|---|---|
| `serial` | `adb devices -l`, must match `emulator-<digits>` and the qemu property is `1` | the run does not start (exit 2) |
| `androidRelease`, `sdk` | `getprop ro.build.version.release`, `ro.build.version.sdk` | `unknown` in the report |
| `screen` (`width`, `height`) | `wm size` | `unknown`; scrolling then uses a default display of 1080 by 1920 and the report says so |
| `locale` | `getprop persist.sys.locale`, then `ro.product.locale` | `unknown` |
| `fontScale` | `settings get system font_scale` | `unknown` |
| `animations` | `settings get global window_animation_scale` and the two other scales | `unknown`; a value other than 0 produces a preflight warning |
| `appVersionName` | `dumpsys package <app>`, line `versionName=` | `unknown` |
| `appInstalled` | `pm list packages` matched on the full `package:<app>` line | the run does not start (exit 2) |

## 7. Screen reading

**ScreenNode**: one `<node>` of the dump. `text`, `resourceId`, `className`, `package`, `contentDesc`, `hint`, the
flags `checkable checked clickable enabled focusable focused scrollable longClickable password selected`, `bounds`
(`left top right bottom`), `drawingOrder`, and `order` (its position in the dump, the logical order).

**Snapshot**: the nodes of one dump, with the time it was taken and the active window's package. A snapshot is
immutable. Everything resolved from it carries its id.

**Candidate**: a node of the app's package that matches a `find`, with its collapsed `text` and the `label` before it
(the previous sibling's text, or the parent's other text), the same two readings the web gives the pack's guards.

**Handle**: opaque to the runner. For Android it names a node in one snapshot. `press`, `fill`, `clear` and the
outline need a handle from a snapshot taken after the last input, and refuse an older one: the gate decided on what
was on screen then, and a moved screen is a different decision.

**Foreground**: `{ package, focusedApp }`, each a package name or null, from `dumpsys window displays`.

**Departure**: `{ scenario, step, package }`: the focused package when Meyar found the shopper outside the app.

## 8. Results and observations

Unchanged: the five results, `Observation` (found, stale, missing), `Resolved`, `RuleResult`. Three reason codes are
added, all fixed codes with no app text:

| Reason | When | Result |
|---|---|---|
| `not_on_platform` | the rule does not apply to the run's platform | not applicable |
| `not_settled` | the screen never stopped changing, or the dump kept reporting no idle state | could not test |
| `partial_list` | a list needed in full is scrollable and one swipe changed it | could not test |

`StaleWhy` is unchanged. `unreadable_value` is reused when direction cannot be read from the mapped node.

## 9. Run report additions (Android only)

A web report gains no field. An Android report adds:

| Field | Content |
|---|---|
| `platform` | `"android"` |
| `app` | `{ id, versionName }` |
| `environment` | `{ serial, androidRelease, sdk, screen, locale, fontScale, animations }`, each possibly `"unknown"` |
| `backend` | `{ url, confirmedNotProduction, signedIn }` and the fixed statement that Meyar does not observe or limit the app's traffic |
| `leftApp` | list of departures; empty when none |
| `profile.platform` | `"android"` |

`blockedNavigations` stays `[]` on Android: it is the web's record of addresses. `store` carries the app identifier.
`REPORT_VERSION` stays `"1.0"`: fields are only added, none removed or changed.

## 10. Lifecycle

```text
preflight (no device input)
  files valid -> app, backend, confirmation declared -> adb found -> one emulator picked and verified
  -> app installed -> readings taken -> warnings noted
        any failure: exit 2, nothing else done
per approved Android journey:
  stop the app, start it  ->  for each step:  gate -> input -> settle -> foreground check
                                              -> wall check -> payment check -> read the screen it named
  a step that fails, is refused, meets a wall or hits the cap stops the journey; later steps are skipped
after all journeys (or the cap): evaluate every rule from the observations -> write reports
```

The safety phase is the web's: `browse` to `cart` to `checkout` to `payment-latched`, forward only, never past the
latch. A departure during checkout latches it.

## 11. What stops a run before the device is touched

An invalid map, rule, template or journey file (named, with rule and line); an approved journey that changed or a
journey not approved; a journey on Android that uses an unavailable verb or a slot with no value; a missing
`android.app`, `android.backend` or its confirmation; a missing `adb`; no emulator, only a physical device, or several
emulators with no `serial`; the app not installed. Each exits with code 2 and says what is missing and how to provide
it (FR-070, FR-073).
