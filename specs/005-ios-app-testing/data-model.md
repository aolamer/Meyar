# Data Model: iOS app testing

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md) | **Research**: [research.md](research.md) | **Builds on**: `specs/003-android-app-testing/data-model.md`

Nothing here changes what a web or Android run reads or writes. Every addition is optional, so a web or Android project,
map, journey file and report stay valid and unchanged (SC-006). Field names are those the files and the report use.

## 1. Platform

`web`, `android` or `ios`. One run has exactly one platform.

| Where it is carried | Form | Default |
|---|---|---|
| The run | `meyar run --platform ios` | `web` |
| A rule or a journey template | `applies_to.platforms: [web, android, ios]` | absent means `[web]` only |
| An approved journey | `platform: ios` on the journey | absent means `web` |
| The profile and the report | `platform: ios` | **omitted for web**, so a web report is unchanged |

`PLATFORMS` in `profile.ts` and the `Platform` union in `surface/surface.ts` gain `ios`; the pack schema's message becomes
`each platform once: web, android, ios`. Types that today say `"web" | "android"` (the dashboard's, the AI layer's) are
replaced by `Platform`, so the compiler lists every place a platform is not handled.

## 2. Project config: the `ios` block (Target app)

An optional block in `meyar.config.yaml`. Web and Android runs ignore it. An iOS run refuses to start without `app` and
`backend` (FR-004, FR-070).

| Field | Type | Rule |
|---|---|---|
| `ios.app` | string | a bundle identifier: dotted segments of letters, digits and hyphens; at least two segments |
| `ios.backend.url`, `ios.backend.confirmed_not_production` | as `android.backend` | one shared schema |
| `ios.signed_in` | boolean, default `false` | the developer says the Simulator was prepared with a signed-in test account; the report says so (FR-006) |
| `ios.url_schemes` | list of 0 to 10 schemes | schemes the app registers, lowercase, none of the refused ones; the only schemes `open` may use |
| `ios.udid` | string, optional | a Simulator's identifier (UUID form); a physical device's form is rejected by the schema |

`contact` (phone, address) is shared. On iOS only digits and `+` can be typed (the helper refuses anything else), so the
address parts typed are those made of digits (building number, postal code, additional number), as on Android.

## 3. Map: the `ios` part

An optional `ios` key in `meyar.map.json`, beside `elements` (web) and `android`. Same shape and the **same schema type**
as the Android part (`slots`, `elements`; per element `screen`, `find`, optional `error`, or `state: "absent"` with
`confirmed`). Only the meaning of `id`, `text` and `role` differs (`contracts/map-ios.md` §2). `slots` values must be links
whose scheme is declared in `ios.url_schemes`.

`iosMapView(map)` (in `run/ios.ts`, as `androidMapView`) shapes the `ios` entries as the web's so the shared run reads
them (`screen` becomes `page`; a field's `error` find becomes an entry of its own on the same page).

## 4. Journey (Scenario)

Unchanged, with `platform: ios` allowed. A run reads only the journeys of its platform (FR-043). Approval fingerprints,
the approval date and the refusal after a change are those of the web. Ids are unique in the whole scenarios file.

## 5. Rule and template: `platforms`

`platforms` may include `ios` (`contracts/rules-and-templates.md`). Absent still means `[web]`.

## 6. Device and Test environment

Read at the start of a run, never changed. All reads are by `simctl` on the Mac except where it says the helper.

| Field | Source | Unreadable means |
|---|---|---|
| `udid`, `device`, `iosVersion` | `simctl list devices -j`: the booted Simulator and its runtime | the run does not start (exit 2) |
| `xcode` | `xcodebuild -version` | the run does not start |
| `screen` (`width`, `height` pixels, `scale`, and the size in points) | the PNG's size; the scale from the helper's screen size in points; a persona's screen is compared in **points and scale** by the table of `research.md` section 8 | `unknown`; scrolling then uses the frame of the root element and the report says so |
| `language` | `defaults read NSGlobalDomain AppleLanguages`, first entry | `unknown`; a persona refuses |
| `textSize` | `ui content_size` (one of the 12 names, validated) | `unknown`; a persona refuses |
| `appearance` | `ui appearance` (`light` or `dark`) | `unknown`; a persona refuses |
| `appVersionName`, `build` | `appinfo` or `listapps` for the app (format confirmed by the spike) | `unknown` |
| `appInstalled` | the same call | the run does not start (exit 2) |
| `helper` (`name`, `version`) | the helper's `/health` | the run does not start |
| `appLanguageRead` | always `false` in the first release | |

## 7. Screen reading

**HelperSnapshot**: what `/snapshot` returns: `id`, `takenAt`, `truncated`, and a list of elements (order, depth, parent,
children, type name, identifier, label, value, placeholder, frame in points, enabled, selected, focused, hittable, secure).
**HelperState**: `app` (`foreground`, `background`, `notRunning`, `unknown`), `modal` (`none`, `alert`, `sheet`,
`unknown`), the screen in points and its scale, the keyboard flag.

**ScreenNode and Snapshot** are the existing types. `ios/tree.ts` builds them from a `HelperSnapshot` by the table of
research 5; `Snapshot.activePackage` is the app's bundle identifier when the app is in front, else `null`. Every
`Handle` names an element in one snapshot; `press`, `fill`, `clear`, `leaveField` and `photo` refuse a handle from an
older snapshot than the last input (S2). A tap also carries the element the gate approved, as `expect { type, identifier, label }` (S12).

**Departure**: `{ scenario, step, package }` is the existing type; on iOS `package` holds the bundle identifier the shopper
was found in only if a reading names it, else the fixed text `unknown`; `crashed` is true when the app's state was
`notRunning`. The report's field is `bundle` (`contracts/report-ios.md` §1).

## 8. Results and observations

Unchanged: the five results, `Observation`, `Resolved`, `RuleResult`; and the reasons `not_on_platform`, `not_settled`,
`partial_list` of spec 003. Two reasons are added, both fixed codes with no app text (`contracts/rules-and-templates.md`
§4): `helper_unavailable` (could not test) and `persona_mismatch` (a start refusal text, not a rule result).

## 9. Run report additions (iOS only)

A web or Android report gains no field. An iOS report adds `platform: "ios"`, `app { id, versionName, build }`,
`environment { device, udid, iosVersion, xcode, screen, language, textSize, appearance, helper, appLanguageRead }`,
`backend`, `leftApp` (with `bundle`), `persona`, and `profile.platform`. Exact shape and the fixed texts:
`contracts/report-ios.md`. `REPORT_VERSION` stays `"1.0"`: fields are only added. `isAndroidReport` is generalised to
`isAppReport(report)` and a `platformOf(report)` that returns the stated platform; no code may default an unknown
platform to `web` except for a report that has none (a web report).

## 10. Lifecycle

```text
preflight (nothing is sent to the Simulator)
  host is macOS -> files valid -> app, backend, confirmation declared -> xcrun and Xcode found, licence accepted
  -> one Simulator picked and verified (booted, in simctl's list) -> app installed -> readings taken
  -> persona verified (if one) -> helper built (its own 10-minute cap) and started, /health answered
        any failure: exit 2, nothing pressed; the helper, if started, is stopped and removed
per approved iOS journey:
  stop the app, launch it  ->  for each step:  gate -> guard -> input -> settle -> guard
                                              -> wall check -> payment check -> read the screen it named
  a step that fails, is refused, meets a wall or hits the cap stops the journey; later steps are skipped
after all journeys (or the cap): evaluate every rule from the observations -> write reports
close: POST /shutdown, terminate the helper process, uninstall the runner's own identifier (safe to call again)
```

The safety phase is the web's: `browse` to `cart` to `checkout` to `payment-latched`, forward only, never past the latch.
A departure during checkout, or a system modal on a screen after the cart, latches it.

**Helper states**: `absent` (not built) → `built` (cached for helper version and Xcode version) → `starting` → `ready`
(`/health` answered) → `serving` → `stopping` → `removed`. A helper that dies while serving makes every later read
`unreadable` (could not test with `helper_unavailable`); it is never restarted in the middle of a journey.

## 11. What stops a run before the Simulator is touched

The host is not macOS; an invalid map, rule, template or journey file (named, with rule and line); an approved journey that
changed or a journey not approved; a journey that uses an unavailable verb, or a slot with no value or with a scheme Meyar
will not open; a missing `ios.app`, `ios.backend` or its confirmation; Xcode missing or its licence not accepted; no
Simulator booted, several with none named, or a named identifier that is not a booted Simulator; the app not installed; a
persona that does not match; the helper not built or not answering. Each exits with code 2 and says what is missing and how
to provide it (FR-070, FR-073, FR-074; `contracts/config-and-cli.md` §4).
