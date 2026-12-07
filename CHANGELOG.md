# Changelog

## 0.2.0 (prepared, not published)

This is the first version to be published on npm: 0.1.0 was only the number in the repository while it was built.

This version adds an optional layer in which a model you choose reads the pictures of a run, and a dashboard that shows
your reports. Every result of a run is still decided by code: nothing below changes a rule, a measurement or one of the
five results, and `meyar run` never reaches a model.

### Added

- **The optional AI layer** (`meyar ai ...`). Off until you name a model in the `ai` block of `meyar.config.yaml`;
  naming a hosted model is your consent to send it your screenshots, and the report says which model saw what.
  - `meyar ai review <report-dir>` reads the pictures of a run and writes advisory findings beside the five results
    (cut-off or overlapping text, text that is not translated, a layout that breaks, confusing wording, a dead end).
    `--dry-run` shows what would be sent and sends nothing. `meyar ai dismiss` takes a finding you have seen out of the
    report; it is kept in `meyar.dismissed.yaml` by picture and category, and counted as dismissed by the team.
  - `meyar ai suggest` proposes journeys and personas from your map and approved journeys. `meyar ai regress`
    turns one bug, a finding or your own note, into one check or journey. Both write proposals only. `meyar proposals
    accept` adds one as NOT approved; a journey, a persona or a rule runs only after `meyar scenarios approve`,
    `meyar personas approve` or `meyar rules approve`.
  - `meyar ai measure` counts a model on labelled cases: the planted problems it found, the ones it missed, and what it
    flagged on a clean screen. The demo's cases are in `fixtures/ai/cases`, recorded from the demo store. Their answers are
    hand-written for a stand-in model and labelled so (see `fixtures/ai/README.md`); a real model's score is yours to
    measure.
  - Project rules live in `meyar-rules/`, approved like journeys. Read [`docs/ai.md`](docs/ai.md) before turning it on.
- **The path record.** A run with `--report-dir` writes `path.json` (the screens it reached, in order, and where it
  pressed) and a plain picture of each screen, on the web and on Android. The layer and the dashboard read them.
- **The dashboard**, `meyar dashboard <report-dir>...`. Read-only, loopback only, works with the network disconnected:
  the screens of a run as cards with their pictures and the checks that read each one, the path of the run, the heat of
  the presses, two runs side by side, and the advisory findings under their own heading. See
  [`docs/dashboard.md`](docs/dashboard.md).
- **Personas.** A persona (text size, language, dark mode, right to left) is read back before a run presses anything. On
  the web the browser's default text size is set and read; on Android Meyar only reads the emulator's setting and stops if
  it differs, and never changes it.
- **Six planted visual problems on the demo store and on the demo app** (`overlap`, `narrow-break`, `untranslated-label`,
  `dead-end`, `vague-error`, and on Android `clipped-label`), switched on from the test backend, so the layer can be
  measured on both surfaces.
- **The regression check on Android.** `ai regress` takes the surface from the report folder, so a bug found on an Android
  run becomes a check that applies to Android only.
- **`meyar ai suggest --platform android`.** Journeys and personas proposed from the app's part of the map, with the verbs
  of an Android run. A proposal that opens a deep link of the map is accepted and approved like a web one.

### Changed

- The constitution is at 5.0.0. Principle II now allows pictures to go to a model you name, and says which key the layer
  sends: your own, only to the host you named. Version 4.0.0 introduced the layer; 4.0.1 amended the wording about keys;
  5.0.0 counts that amendment as weakening Principle II (a MAJOR change under Governance). The wording is the same in all
  three; only the number changed.
- On Android, a lookup that finds a tagged button cut off at the bottom of the display, so that its label (drawn in a child)
  has left the screen dump, swipes once more to see it whole instead of reading it as nameless. This was found while
  chasing an intermittent failure of one emulator test (the checkout button read as the wrong element once in a few runs);
  the mechanism is likely but was not proven on a failing run, and `MEYAR_DEBUG=1` now logs the lookups that would show it.
- The tool version is 0.2.0 in `packages/checks`, the Claude Desktop extension, the plugin and the skills that quote it.
  The rule pack `sa-commerce` is still 0.1.0: no rule changed.

### Not built

- A device-side reader for cut-off Arabic text on Android, and iOS.
- A model's real score on the demo cases: `meyar ai measure` has run only against stand-in models in this repository.

### Before you publish

`meyar@0.2.0` is not on npm. The steps are in `docs/pivot/ledger.md`: publish the package, run `npm run mcpb` and attach
`meyar.mcpb` to a release. This file and the version numbers are prepared; nothing has been published or tagged.
