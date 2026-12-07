# Implementation Plan: Android app testing

**Branch**: `003-android-app-testing` | **Date**: 2026-12-06 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/003-android-app-testing/spec.md`

## Summary

Meyar tests the developer's own Android store app the way it tests their website: the same rules, decided by code
from values measured on the app's screens, the same five results, the same reports. The approach, from
[research.md](research.md):

1. **One engine.** Put a neutral `Surface` between the run logic and the thing driven. The web keeps today's code behind
   `WebSurface`; Android gets `AndroidSurface`. The verbs, the action gate, the phase latch, the observation model, the
   rule evaluation and the reports are shared, so safety exists once.
2. **adb only.** Screens are read with `uiautomator dump`, pictures taken with `screencap`, input sent through one sink
   with an allowlist and digits-only typing. Nothing is installed on the device.
3. **Data, not code.** `applies_to.platforms` on rules and journey templates, and an optional `android` part of the
   map file. Enabling a rule for Android is a YAML change.
4. **Proven on a demo app.** A small Arabic Compose store app, one APK, whose planted bugs and safety traps are runtime
   switches served by the existing demo store backend. A fake-device layer keeps the routine suite fast on Linux and
   Windows; an emulator job on Linux CI is the proof.

Two results of the research change the spec and are listed under "Spec changes this plan needs": cut-off Arabic
text cannot be measured through adb, and Arabic direction is measured from the order of items on a line.

## Technical Context

**Language/Version**: TypeScript on Node.js 22.12 or later (as the package today). Demo app: Kotlin 2.4.21.

**Primary Dependencies**: existing (`playwright`, `zod`, `yaml`, `parse5`, `tldts`) plus `pngjs` 7.0.0 (MIT, no
dependencies). External, supplied by the developer: Android platform-tools (`adb`), the emulator and one x86_64 system
image. Demo app only: AGP 9.5.3, Gradle 9.6.0, JDK 17, Compose BOM 2026.12.00 (checked 2026-12-06).

**Storage**: files only, as today: `meyar.config.yaml`, `meyar.map.json`, `meyar.scenarios.yaml`, the report folder.

**Testing**: vitest. Routine suite: unit tests plus the fake-device layer, on Linux and Windows. Proof suite: the real demo
app on a real emulator on Linux CI, gated by an environment variable so `npm test` stays routine.

**Target Platform**: the CLI and library run on Windows and Linux (no display needed); the device is an Android
emulator. Proven on API 36 (x86_64, Google APIs image); the report states the version used and no other is claimed.

**Project Type**: library and CLI (existing monorepo), plus a Gradle fixture under `fixtures/`.

**Performance Goals**: first rule result in under 10 minutes by following the documentation (SC-004); the full
first-release journeys on the demo app inside the time cap (SC-008).

**Constraints**: adb only; no helper on the device; `input text` carries digits and `+` only; Meyar reads the device
and never changes its settings; time cap default 15 minutes for Android (web stays 5, changed from 10 after the spike), per-step 30 s, every adb call has
its own timeout.

**Scale/Scope**: about 20 mapped elements; 4 first-release journeys; at most 8 proposals; at most 4 scrolls per lookup;
11 rules enabled for Android; the demo app has 9 planted bugs, 19 traps and 2 variants (30 runtime switches).

## Constitution Check

*GATE: passed before Phase 0 with the readings below; re-checked after Phase 1 design (second table).*

Version checked: constitution 2.0.0 when the plan was written; re-checked against 3.0.0 (the owner's amendment of Principle II, 2026-12-07) before landing: every row below stands, and Principle II is now a plain pass under the amended wording.

| Principle | Result | How the plan meets it |
|---|---|---|
| **I. Never Buy by Accident** | **Pass** | The same `ActionGate`, `intentAllows`, phase controller and word lists run on Android facts; no verb pays or orders; the only presses are tap on a node the gate approved, from the app's own package, and the sink exposes no other action (research 6, 7, 8). The payment phase latches on payment wording, a secret field, or a system window in front. Default is refuse. Traps prove each refusal. |
| **II. Stay in Bounds** | **Pass (amended 3.0.0; was a reading the owner had to approve)** | Web guarantees are unchanged. For an app run the plan reads "store" as the one app under test and "visit" as what Meyar presses and opens, kept inside by four code layers (research 7). Meyar does not fence the app's network (the owner's decision of 2026-12-06), so the guarantee is weaker than the web's and is stated as such in every report. Draft amendment in research 19. Principle II cannot be waived by a plan, so the amendment is an owner decision (below). |
| **III. Report Only What Was Observed** | **Pass** | Same five results, one reading per result, evidence screenshot or value. Anything not observable is could not test or map stale: new reasons `not_settled` and `partial_list` exist so a moving value or a partial list is never a failure. Cut-off text, which cannot be observed through adb, is not applicable on Android and is not guessed. The report states the profile, the platform, the app and the emulator. |
| **IV. Code Decides; an Agent Only Maps** | **Pass** | No AI request anywhere. An agent proposes map entries from the labelled outline (research 18); the developer confirms. |
| **V. One Engine, Rules as Data** | **Pass** | One engine behind `Surface`. Rules and templates stay YAML, one rule per file, with `platforms`. The pack keeps one copy of each rule. SC-005 is a test: enabling a rule for Android changes no engine file. An invalid file stops the run before the device is touched. |
| **VI. Bounded Time** | **Pass** | Default cap 15 minutes for Android (10 before the spike measured a dump at 2 s), settable; per-step and per-call limits; the report is written at the cap with each unfinished check saying why. |
| **VII. Proven on the Demo Store** | **Pass** | Every enabled rule has a planted bug and a clean pass on the demo app; every safety limit has a trap; the map is tested on `redesign` and `look-alike`; nothing touches a real store or a real device. |
| Technology and Platform | **Departures recorded** | The demo app is Kotlin (an Android app cannot be TypeScript), kept in `fixtures/` and not shipped. "Same results on both systems" is proven for the driver on Windows by the fake-device layer, and for the demo app on Linux only (Complexity Tracking). |
| Development Workflow | **Pass with one addition** | Routine suite includes the fake-device safety traps. The emulator proof job is recommended as a required check. Release verification on Windows is an owner walk for Android. |

### Second check, after design

The design added: a one-method `Scope` interface (the Android surface has no URL to allow); `Handle` as an opaque type
(so the runner cannot reach into a node); an `Adb` that exposes no raw command; a new `android` part of the map
that the web never reads; `leftApp` records instead of overloading the web's `blockedNavigations`. None of these
loosens a principle. Result: **same as the first table**. Principle II was the one conditional pass; the owner approved the amendment on 2026-12-07 and it is in the constitution (3.0.0).

## Project Structure

### Documentation (this feature)

```text
specs/003-android-app-testing/
├── plan.md                        # this file
├── research.md                    # decisions, sources, facts to confirm
├── data-model.md                  # entities, fields, states
├── quickstart.md                  # how to prove it end to end
├── contracts/
│   ├── config-and-cli.md          # profile, config, flags, exit codes
│   ├── map-android.md             # the android part of the map
│   ├── rules-and-templates.md     # platforms, reasons, which rules
│   ├── surface-and-adb.md         # the seam and the one device sink
│   ├── report-android.md          # fields, header, JUnit, comparison
│   └── demo-app.md                # screens, element ids, switches, traps, backend
├── checklists/requirements.md
└── tasks.md                       # not created here: /speckit-tasks
```

### Source Code (repository root)

```text
packages/checks/src/
├── surface/                       NEW  the seam
│   ├── surface.ts                 Surface, Handle, Candidate, Scope
│   └── web.ts                     WebSurface: today's behaviour, behind the interface
├── android/                       NEW  everything Android
│   ├── adb.ts                     Adb interface; the real one is the only sink
│   ├── device.ts                  preflight, emulator check, environment readings
│   ├── dump.ts                    uiautomator XML to nodes
│   ├── facts.ts                   node to ElementFacts, roles, field kinds
│   ├── find.ts                    map `find` to candidates (package-bound, exactly one)
│   ├── screen.ts                  settle, scroll, partial-list detection
│   ├── foreground.ts              dumpsys window parse; the app guard
│   ├── walls.ts                   login, one-time code, system window
│   ├── payment.ts                 payment on a screen, phase latch
│   ├── direction.ts               direction from the order of items on a line
│   ├── shot.ts                    screencap, outline with pngjs
│   ├── outline.ts                 trimmed untrusted outline for `inspect`
│   └── session.ts                 AndroidSurface
├── run/                           CHANGED  resolve.ts split (decide vs fetch); runner.ts and run.ts take a Surface
├── map/                           CHANGED  schema.ts (android part); check.ts, inspect.ts via Surface
├── pack/schema.ts, profile.ts     CHANGED  applies_to.platforms; platform in appliesTo()
├── config/schema.ts               CHANGED  android block
├── safety/gate.ts                 CHANGED  scope becomes an interface; no behaviour change
├── report/                        CHANGED  platform header, environment, leftApp, reason texts (Arabic and English)
└── cli/                           CHANGED  --platform, --serial; no address for an app run
packs/sa-commerce/                 CHANGED  `platforms` added to 11 rules and 4 templates (YAML only)
fixtures/demo-store/src/api/       NEW  JSON endpoints and the order counter, sharing the store's logic
fixtures/demo-app/                 NEW  Gradle project: Compose app, wrapper, recorded outputs, map, config
packages/checks/tests/             android-*.test.ts, fake-adb support (routine suite)
tests/e2e/android/                 emulator proof (gated by MEYAR_ANDROID=1)
.github/workflows/android.yml      NEW      one job `emulator`, path-filtered (ci.yml unchanged)
docs/, README.md, examples/        CHANGED  Android section, setup, mapping guide, CI example
packages/checks/skills, agents/    CHANGED  Android instructions for the mapping agent
```

**Structure Decision**: the existing monorepo. Android code is one new directory next to the web's, the seam is the only
shared new code, and the app and its backend are fixtures so they never ship in the package.

## Build order (for /speckit-tasks)

The order below keeps the repository working at each step (constitution workflow) and puts the riskiest facts first.

1. **Spike** (research section 20): build the app skeleton, run it on the CI emulator, record real outputs, confirm or
   correct each fact. Output: recorded fixtures and a short "confirmed" note. Nothing else depends on guesses.
2. **The seam**: `Surface` and `WebSurface`; move the web path behind it. The existing suite passes unchanged (SC-006).
3. **Platform**: `platforms` in rules, templates and `appliesTo`, the `not_on_platform` reason, the profile field,
   web output unchanged. YAML for the 11 rules.
4. **The driver**: `Adb`, device check, dump, facts, find, settle and scroll, foreground guard, walls, payment,
   direction, screenshot. With `FakeAdb` and the recorded outputs.
5. **Map, config, CLI, run**: android map part, config block, `--platform android`, inspect, map check, the run loop.
6. **Reports**: platform header, environment, backend statement, left-app list, reasons, comparison by platform.
7. **Demo app and backend**: screens, switches, traps, counter; the proof suite on the emulator.
8. **CI, documentation, agent surfaces, examples.**

Stories map onto this: US1 needs steps 1 to 5 and 7; US2 is built with step 4 and proved in step 7; US3 is step 5; US4
reuses the approval code and needs the templates from step 3; US5 is step 3; US6 is step 6; US7 is step 8.

## Spec changes this plan needs (approved 2026-12-06 and applied to spec.md)

| # | Where | Change | Reason |
|---|---|---|---|
| 1 | FR-022 | Remove "Arabic text cut off by its box" from the rules that apply to Android; add `arabic.clipped` to the rules shown as not applicable, with `arabic.overflow`, `trust.returns` and `search.spelling` | adb alone cannot read cut-off text (research 10) |
| 2 | User Story 5, scenario 1 | The list of web-only rules includes the cut-off rule | same |
| 3 | FR-022 (wording) | State how direction is measured: from the order of items on one line | the dump has no direction attribute (research 10) |
| 4 | Assumptions | Add: the default time cap for app runs is 15 minutes (10 in the first draft) | the spec left the number to the plan |
| 5 | Assumptions | Add: Arabic street, district and city are not typed on Android in the first release | `input text` is digits only (research 6) |
| 6 | FR-060 | Read "a build for each planted bug" as "a configuration for each", one APK with runtime switches | research 14; the owner may prefer separate APKs |

## Decisions that need the owner

1. **Cut-off text on Android** (change 1 to 3). Recommended: not applicable now, a device-side reader in a later
   spec. The alternative is to let Meyar install a helper app on the emulator, which contradicts the spec's
   assumption that Meyar installs nothing.
2. **Principle II reading and amendment** (research 19). Choose the wording, and whether it is a MINOR clarification or a
   MAJOR change, because the Android guarantee about network traffic is weaker than the web's.
3. **Required check.** Whether the emulator job must pass before a merge. Recommended: yes for changes that touch
   Android paths.
4. **Signed-in test account and screenshots.** A photo shows what is on screen, including a test account's saved
   name or address. Recommended: document that the account must hold only test data, and keep the report's
   "signed in" statement.
5. **FR-060** (change 6): one APK with switches, or separate flavours.

## Risks

| Risk | Likelihood | What holds it |
|---|---|---|
| A dump or `dumpsys` format differs on API 36 from what research read in source | medium | the spike records real outputs; a recorded-output test fails when a format changes |
| Compose merges nodes so a mapped element is not one node | medium | the demo app is built with tags and merging in mind; the guide says how to tag |
| The refactor changes web behaviour | low, serious | it lands alone, first, behind the full existing suite (SC-006) |
| Emulator flakiness makes the proof job slow or unreliable | medium | fake-device layer carries the routine gate; the proof job is retried once, and a retry is reported |
| The project's own server cannot run an emulator (the Android documentation says a VM-accelerated emulator cannot run inside another VM) | likely | CI is the system of record; the spike checks `emulator -accel-check`; a developer machine does the local loop |
| New Android release changes a format | certain, over time | recorded outputs and the emulator job are the alarm; the report states the version |
| Kotlin or Gradle moves fast (Kotlin 2.5.0 is four days old) | low | versions pinned; the wrapper checksum pinned; upgrade is its own task |

## Complexity Tracking

Principles I and II cannot be waived here, and none is. These are departures from other parts of the constitution.

| Departure | Why needed | Simpler option rejected because |
|---|---|---|
| Demo app written in Kotlin; the constitution says the project is TypeScript | An Android app is Kotlin or Java; it is a test fixture, outside the shipped package | A web view wrapping the web demo would not exercise native screens, which is the whole point of the feature |
| Android demo results proven on Linux only; the constitution asks for the same results on Windows and Linux | GitHub's Windows runners have no documented emulator acceleration; the Android documentation calls unaccelerated runs unsupported and very slow | Running the emulator unaccelerated on Windows CI: unreliable and slow; the fake-device suite and an owner walk give the Windows evidence instead |
| Refactor of the web run path behind `Surface` | One engine (V): the alternative copies the safety rules | A second runner: two copies of the gate, the latch and the evaluation, drifting apart |
| Planted bugs as runtime switches, not builds | Same method as the web demo store; one APK to build | A build per bug: 15 or more APKs and a slow job, for no gain in proof |
