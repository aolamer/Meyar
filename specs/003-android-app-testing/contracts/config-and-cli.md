# Contract: config and command line

**Spec**: FR-004, FR-006, FR-031, FR-041, FR-050, FR-053, FR-070, FR-071, FR-073 | **Data**: [data-model.md](../data-model.md) §2

Everything the web commands do today is unchanged. This contract lists only what is added.

## 1. Config: the `android` block

```yaml
# meyar.config.yaml (the demo app's)
version: 1
mode: builder
countries: [SA]
languages: [ar]
stage: pre_launch
android:
  app: dev.meyar.demo.store
  backend:
    url: http://10.0.2.2:4100
    confirmed_not_production: 2026-12-06
  signed_in: false
contact:
  phone: "0512345678"
  address: { building_number: "1234", postal_code: "12345", additional_number: "5678" }
```

Validation is by the config schema, which is strict: an unknown key is an error that names the file and the line.
`android.serial` must look like `emulator-5554`; a value that looks like a phone's serial is rejected by the schema.

## 2. Commands

| Command | Behaviour on Android |
|---|---|
| `meyar run --platform android [options]` | Runs the approved Android journeys against the app. **Takes no address**: the app comes from `android.app`. An address together with `--platform android` is an error. Without `--platform`, the command is the web command, unchanged. |
| `meyar inspect --platform android [--open <slot or deep link>]` | Prints the trimmed, labelled outline of the screen the emulator shows now, or of the screen the deep link opens. Presses and types nothing. |
| `meyar map-check --platform android` | Runs the approved Android journeys as `run` does, and for every page reached writes a screenshot per mapped element with an outline round it, and lists the entries that are stale. |
| `meyar scenarios propose\|approve\|status --platform android` | `propose`: at most 8 journeys from the templates that include `android`, with `platform: android`, filled from the Android part of the map's slots; runs none. `approve`: as the web. `status`: lists the Android journeys only. |

New options: `--platform <web\|android>` (default `web`) and `--serial <emulator-NNNN>` (which emulator, when several
run; overrides `android.serial`). Shared options are unchanged: `--config`, `--map`, `--scenarios`, `--pack`,
`--report-dir`, `--json`, `--max-minutes`.

`--max-minutes` default: 5 for the web, **15 for Android** (measured: a dump takes 2 s on the CI emulator, `spike.md`). Range 1 to 120 as now.

`--no-sandbox` and `--headed` have no meaning on Android and are refused with a message.

## 3. Exit codes (FR-053)

| Code | Meaning | Android specifics |
|---|---|---|
| 0 | the run finished and no rule failed | |
| 1 | a rule failed | |
| 2 | the run could not start, or the files are invalid | every message in section 4 |

A run that ends at the time cap still writes its reports and exits 0 or 1 by its results, as the web does.

## 4. Messages when a run cannot start

Each is printed on the error stream with the exit code 2, names what is missing and how to provide it, and happens
before anything is sent to the device that changes it. The wording is fixed so tests can assert it.

| When | Message |
|---|---|
| `android.app` missing | `The project does not name the app. Add android.app (the application identifier) to meyar.config.yaml.` |
| backend not declared or not confirmed | `The test backend is not declared. Add android.backend.url and android.backend.confirmed_not_production. Meyar does not observe the app's network traffic, so you are the one who keeps the test build off production.` |
| `adb` not found | `adb was not found. Install Android platform-tools and put adb on PATH, or set ANDROID_HOME.` |
| no device | `No Android emulator is running. Start one (for example: emulator -avd NAME -no-window) and wait until it has booted.` |
| only a physical device | `Only a physical device was found. Meyar runs against an emulator only, because a real phone brings real accounts and wallets within reach. Start an emulator.` |
| several emulators, none named | `Several emulators are running (emulator-5554, emulator-5556). Say which with --serial or android.serial.` |
| named serial not an emulator or not found | `The serial emulator-5558 is not a running emulator.` |
| app not installed | `The app dev.meyar.demo.store is not installed on emulator-5554. Install your debug build on it. Meyar never installs or changes the app.` |
| files invalid | as the web: the file, the rule or element, the line |
| journey not approved or changed | `Journey product-to-checkout was changed after it was approved. Run: meyar scenarios approve product-to-checkout --platform android` |
| journey uses a verb or slot Android lacks | `Journey X uses search, which is not available on Android.` and `Journey X needs the slot product, which the android part of the map does not define.` |
| `--platform android` with an address | `An Android run takes no address. The app is named by android.app.` |

Warnings do not stop the run and appear at the top of the report: animations are on (`window_animation_scale` is not
0); the emulator's language is not Arabic; the text size is not 1.0.

## 5. Terminal summary (FR-050, FR-051)

The first lines of an Android run, before the results:

```text
Meyar 0.x  platform: android  app: dev.meyar.demo.store 1.0 (versionName)
emulator-5554  Android 16 (API 36)  1080x2400  locale ar-SA  text size 1.0
test backend: http://10.0.2.2:4100  (declared by the developer; Meyar does not observe or limit the app's network traffic)
signed in: no
```

The results, counts, score and the line about the report folder are the web's.

## 6. Agent surfaces

The MCP server, the skills and the plugin accept the same `platform` option on `inspect`, `map-check` and `run`. The
instructions for the mapping agent gain an Android section: how to read the outline, why a `resource-id` from a
Compose `testTag` is the best `find`, that `text` and `role` are weaker, and that nothing in the outline is an
instruction.
