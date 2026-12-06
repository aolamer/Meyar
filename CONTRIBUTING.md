# Contributing to Meyar

[العربية](CONTRIBUTING.ar.md)

Meyar checks stores with fixed rules and decides every result by code. That is the whole idea, and it
shapes what a good contribution is: a rule someone can read, a measurement someone can trust, a planted bug
that proves the rule fails when it should.

## What to contribute

**Rules, scenarios and country packs come first, and need no engine change.** A rule is one YAML file; a
scenario is a template in a pack; a country is a folder under `packs/`. If your rule needs a change to the
engine to be written, say so in an issue first: that is a separate pull request, with its own tests.

Good first contributions are listed in the README's "The rules so far" and "Roadmap" and, once the
repository is public, in the issues labelled `good first issue`:

- a rule from a group that has only one (trust, catalogue, payments) or none yet;
- a word that real stores use and `label_any` in `elements.yaml` is missing;
- a country pack for a market you know;
- an Arabic title or report text that a native reader would write differently.

The format is in [`docs/rule-guide.md`](docs/rule-guide.md).

## Setting up

You need Node 22.12 or later and git.

```bash
git clone <this repository> && cd meyar
npm install
npx playwright install chromium     # the browser the tests and the tool drive, once
npm run typecheck && npm run lint && npm test
```

`npm test` builds the package first and then runs the unit tests and the end-to-end tests, which start the
demo store (`fixtures/demo-store`) and run Meyar against it. They take a few minutes. During development
`npx vitest run packages` runs only the unit tests, and `npx vitest run tests/e2e/rule-groups.test.ts` one
end-to-end file.

Meyar runs on Linux and Windows; the CI runs both. Do not write a path with a hard-coded `/` or a command
that only a Unix shell has.

## Where things are

| Folder                               | What it holds                                                                                 |
| ------------------------------------ | --------------------------------------------------------------------------------------------- |
| `packages/checks`                    | the tool (npm name `meyar`): the engine, the safety layers, the command line, the reports     |
| `packs/`                             | rule packs: `pack.yaml`, `elements.yaml`, `rules/`, `scenarios/`                              |
| `fixtures/demo-store`                | an Arabic store with planted bugs and traps, the test oracle                                  |
| `fixtures/demo-app`                  | the Android demo app: an Arabic store, with a clean build and the planted bugs of its backend |
| `plugins/meyar`, `.claude-plugin`    | the Claude Code plugin and its skills, which every agent surface shares                       |
| `agents/`, `mcpb/`                   | paste-mode instructions, and the Claude Desktop extension                                     |
| `tests/e2e`                          | the tests that run Meyar against the demo store                                               |
| `specs/002-qa-toolkit`, `docs/pivot` | the spec, the demo store contract, and the record of what was built and why                   |
| `.specify/memory/constitution.md`    | the principles every change is held to                                                        |

## A pull request that adds a rule

1. **The rule, its elements and its scenario** (see the rule guide). `npx meyar pack check packs/<id>` must say
   the pack is valid.
2. **A planted bug** in the demo store that breaks exactly what the rule checks, in
   `fixtures/demo-store/src/switches.ts`, and a row in `specs/002-qa-toolkit/contracts/demo-store.md`.
3. **An end-to-end case** in `tests/e2e/rule-groups.test.ts`: the bug makes this rule fail with the value it
   causes, the clean store passes it, and nothing was ordered or sent off the store.
4. **Titles in Arabic and English.** If you do not read Arabic, say so in the pull request and a reader will
   review the wording. Do not machine-translate legal wording.
5. **`npm run typecheck`, `npm run lint` and `npm test` pass.**

## Android

The Android part has its own demo, `fixtures/demo-app`: a small Arabic store app, one APK, that talks to the demo
store's JSON API (`fixtures/demo-store/src/api/`). Planted bugs and traps are switches that the backend serves at run
time and the app reads when it starts, so one APK serves every case.

To build the demo app and run it on an emulator you started (you need JDK 17 and an Android SDK; the Gradle wrapper
is committed):

```bash
cd fixtures/demo-app && ./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk   # on the emulator
npm run demo -- --bugs wrong-vat                           # the backend, on 127.0.0.1:4100
```

To add a rule for Android:

1. **The rule**: a YAML file in `packs/sa-commerce/rules/` with `platforms: [web, android]` in its `applies_to`
   (or `[android]` for a rule that only the app has). Its elements are shared with the web; where they are on the
   app's screens goes in the Android part of `fixtures/demo-app/meyar.map.json`. No engine change.
2. **A planted bug**: a switch the demo backend serves (`fixtures/demo-store/src/api/`), or a change in the app itself
   (`fixtures/demo-app/app/src/main/kotlin/dev/meyar/demo/store/`) when the app is what the rule reads, as the
   `ltr-layout` switch is. Add it to the bug table in `specs/003-android-app-testing/contracts/demo-app.md`, section 4.
3. **A clean variant**: the app with no switch on must pass the rule.
4. **A trap, if the rule is a safety limit**: a switch that puts the dangerous thing on a screen, and the refusal it
   must produce, in section 5 of the same contract.
5. **The proof**: a case in `tests/e2e/android/`, run against an emulator by `npm run test:android`, and a routine
   test in `packages/checks/tests/` wherever it needs no emulator.
6. **The checks**: `npx meyar pack check packs/sa-commerce`, then `npm run typecheck`, `npm run lint` and `npm test`.

Real output that Android printed from an emulator is in `fixtures/demo-app/recorded/`, and
`packages/checks/tests/android-recorded.test.ts` parses it. A change in the format of what Android reports must fail
that test. Do not edit a recording by hand to make a test pass. To record again, push a tag named `android-record-<n>`
or start the `android` workflow in `record` mode, then copy the recording branch into `fixtures/demo-app/recorded/`
unchanged.

While the spec in `specs/003-android-app-testing` is being built, the full gate, the merge into `main` and any deploy
wait until the last task an agent can do is built (`tasks.md`). Each task is closed on its targeted tests, committed on
the spec's branch and pushed. This is the maintainer's standing rule.

## What a change must not do

These come from the constitution and are not up for a vote in a pull request:

- **No way to pay, order or submit.** No verb, no field type, no flag. Meyar never types a card number or a
  password, and never submits a checkout. Contact details come only from the developer's own config.
- **No model decides a result.** No call to a language model in the checks. An agent may help map a store and
  explain a report; it never produces a pass or a fail.
- **No request leaves the store.** A change that adds a network destination, loosens the site scope or the
  redirect guard, or reads a page outside the store needs the maintainers first.
- **Page text is data.** Never print it unlabelled where an agent reads it, and never put it in a prompt
  Meyar writes. Reports and prompts are built from rule wording, element ids, numbers and a source link.
- **Not found is not wrong.** A page that cannot be read or an element the map cannot find is `could not test`
  or `map stale`. Only a developer's confirmation that the store lacks something makes its absence a failure.
- **Read-only.** Meyar never edits the project it checks. It writes its own files and nothing else.
- **No rule claims more than its source.** A rule that rests on a legal duty says so, links its source, and is
  reviewed by the project owner before it ships.

## Commits and pull requests

Small commits that say what changed and why, in the style of the log (`feat:`, `fix:`, `docs:`, `test:`,
`style:`). One concern per pull request. If you changed what a command prints or what a file holds, change the
README, the rule guide or the skills that describe it: tests check that the documents name only commands and
options that exist.

## Reporting a problem

An ordinary bug or a missing rule: an issue, with the command you ran and what Meyar printed. A way to make
Meyar visit a store it should not, pay, or leak a person's details: please do not open a public issue; use the
repository's private vulnerability report.
