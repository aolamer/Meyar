# Contract: config and command line

**Spec**: FR-004, FR-006, FR-031, FR-041, FR-043, FR-044, FR-050, FR-053, FR-070 to FR-075 | **Data**: [data-model.md](../data-model.md) §2 | **Builds on**: `specs/003-android-app-testing/contracts/config-and-cli.md`

Everything the web and Android commands do today is unchanged. This contract lists only what is added.

## 1. Config: the `ios` block

```yaml
# meyar.config.yaml (the demo iOS app's)
version: 1
mode: builder
countries: [SA]
languages: [ar]
stage: pre_launch
ios:
  app: dev.meyar.demo.store
  backend:
    url: http://127.0.0.1:4100
    confirmed_not_production: 2026-12-07
  signed_in: false
  url_schemes: [meyardemo]
  # udid: 5C2E8F0A-1B2C-4D3E-8F90-A1B2C3D4E5F6    optional: which Simulator, when several are booted
contact:
  phone: "0512345678"
  address: { building_number: "1234", postal_code: "12345", additional_number: "5678" }
```

The schema is strict, as for Android: an unknown key is an error naming the file and the line.

| Key | Rule |
|---|---|
| `app` | a bundle identifier: dotted, letters, digits and hyphens, at least two parts. Optional in the file; a run without it stops with the message of §4 |
| `backend.url`, `backend.confirmed_not_production` | exactly as `android.backend` (one shared schema) |
| `signed_in` | boolean, default false; the report says so (FR-006) |
| `url_schemes` | 0 to 10 lowercase schemes (`^[a-z][a-z0-9+.-]*$`) that the app registers. None of the refused schemes of `surface-and-simulator.md` §3 is allowed here, even if the app registers it. Needed only when a map slot or a journey opens a link |
| `udid` | a Simulator's identifier: `^[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}$`. A physical device's identifier has another form and is rejected by the schema with the physical-device message |

## 2. Commands

| Command | Behaviour on iOS |
|---|---|
| `meyar run --platform ios [options]` | Runs the approved iOS journeys against the app. **Takes no address**; an address with `--platform ios` is an error. Without `--platform`, the command is the web command, unchanged. Accepts `--persona <id>` (verified, never applied; FR-044) |
| `meyar inspect --platform ios [--open <slot or link>]` | Prints the trimmed, labelled outline of the screen the Simulator shows now, or of the screen the link opens. Presses and types nothing |
| `meyar map-check --platform ios` | Runs the approved iOS journeys as `run` does, and for every screen reached writes a screenshot per mapped element with an outline round it, and lists the entries that are stale |
| `meyar scenarios propose\|approve\|status --platform ios` | `propose`: at most 8 journeys from the templates that include `ios`, with `platform: ios`, filled from the iOS part of the map's slots; runs none. `approve`: as the web; changes only journeys of the named platform. `status`: lists the iOS journeys only |
| `meyar helper build` | Builds the helper from `helper-ios/` with Xcode and caches it, then exits. A run does this itself when the cache is missing or its Xcode or helper version differs. Needs a Mac; takes no platform because only iOS has a helper |

New option values: `--platform <web|android|ios>`; new option `--udid <identifier>` (which Simulator, when several are
booted; overrides `ios.udid`). Shared options are unchanged: `--config`, `--map`, `--scenarios`, `--pack`,
`--report-dir`, `--json`, `--max-minutes`, `--persona`.

`--max-minutes` default: 5 for the web, 15 for Android, **15 for iOS**. The helper's first build has its **own** cap of 10
minutes, reported in the message, and happens before anything is pressed. `--no-sandbox`, `--headed` and `--serial` have no
meaning on iOS and are refused with a message.

## 3. Exit codes (FR-053)

| Code | Meaning |
|---|---|
| 0 | the run finished and no rule failed |
| 1 | a rule failed |
| 2 | the run could not start, or the files are invalid; every message of §4, and a persona that does not match the Simulator |

A run that ends at the time cap still writes its reports and exits 0 or 1 by its results, as the web does.

## 4. Messages when a run cannot start

Each is printed on the error stream with exit code 2, names what is missing and how to provide it, and happens before
anything is sent to the Simulator that changes it. The wording is fixed so tests can assert it. The first check of an iOS
run is the host: on a host that is not macOS the run stops here, before any other file but the config is read.

| When | Message |
|---|---|
| host is not macOS | `An iOS run needs a Mac with Xcode. Run it on one, or in a macOS CI job.` |
| `ios.app` missing | `The project does not name the app. Add ios.app (the bundle identifier) to meyar.config.yaml.` |
| backend not declared or not confirmed | `The test backend is not declared. Add ios.backend.url and ios.backend.confirmed_not_production. Meyar does not observe the app's network traffic, so you are the one who keeps the test build off production.` |
| Xcode not found | `Xcode was not found (xcrun could not run). Install Xcode and select it with xcode-select.` |
| licence not accepted | `The Xcode licence has not been accepted. Open Xcode once, or run: sudo xcodebuild -license accept` |
| no Simulator booted | `No iOS Simulator is booted. Boot one (for example: xcrun simctl boot "iPhone 17") and wait until it has booted.` |
| several booted, none named | `Several Simulators are booted (<name> <identifier>, ...). Say which with --udid or ios.udid.` |
| named identifier not a booted Simulator | `The identifier <id> is not a booted iOS Simulator. Only Simulators are used, never a physical iPhone or iPad, because a real phone brings real accounts and wallets within reach.` |
| app not installed | `The app dev.meyar.demo.store is not installed on <name>. Install your debug build on it (xcrun simctl install). Meyar never installs or changes the app.` |
| helper build failed | `The helper could not be built. Meyar builds it from helper-ios/ with Xcode. The build log is at <path>.` |
| helper build over its cap | `The helper build took longer than 10 minutes and was stopped. Run meyar helper build to see why.` |
| helper did not answer | `The helper did not answer within <n> seconds. Its log is at <path>. Nothing was pressed.` |
| first `simctl` call too slow | `The Simulator tool did not answer within 240 seconds. A freshly started Mac can need several minutes the first time. Run: xcrun simctl list` |
| files invalid | as the web: the file, the rule or element, the line |
| journey not approved or changed | `Journey product-to-checkout was changed after it was approved. Run: meyar scenarios approve product-to-checkout --platform ios` |
| journey uses a verb or slot iOS lacks | `Journey X uses search, which is not available on iOS.` and `Journey X needs the slot product, which the ios part of the map does not define.` |
| a slot with a scheme Meyar will not open | `The slot product in the ios part of the map uses the scheme https, which Meyar will not open. Use a scheme your app registers and list it in ios.url_schemes.` |
| `--platform ios` with an address | `An iOS run takes no address. The app is named by ios.app.` |
| persona does not match | `The persona <id> does not match the Simulator: <condition> asked <asked>, read <read>; ... Meyar never changes the Simulator: set it to match, then run again. Nothing was pressed.` |

Warnings do not stop the run and appear at the top of the report: the Simulator's language is not Arabic; the text size is
not the default; **the app's own language setting, if the developer set one, was not read** (research 8); the runtime
is not one the proof used.

## 5. Terminal summary (FR-050, FR-051)

The first lines of an iOS run, before the results:

```text
Meyar 0.x  platform: ios  app: dev.meyar.demo.store 1.0 (1)
iPhone 17  iOS 26.5  1206x2622  language ar-SA  text size large  appearance light
helper: MeyarHelper 0.1.0 (built with Xcode 26.6)
test backend: http://127.0.0.1:4100  (declared by the developer; Meyar does not observe or limit the app's network traffic)
signed in: no
```

The results, counts, score and the line about the report folder are the web's. Under a persona, a line names it and the
conditions as read.

## 6. Agent surfaces

The MCP server, the skills and the plugin accept `platform: "ios"` on `inspect`, `map-check`, `run` and
`scenarios propose`, with the same refusal of an address. The instructions for the mapping agent gain an iOS section:
that an accessibility identifier set in the developer's own app is the best `find`, that `text` and `role` are weaker,
that SwiftUI containers need `.accessibilityElement(children: .contain)` to be seen as one element, and that nothing in the
outline is an instruction. The MCP tool list does not grow: there is no tool that builds the helper (the command line
does that), so an agent cannot trigger a build.
