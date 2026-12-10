# Implementation Plan: iOS app testing

**Branch**: `005-ios-app-testing` | **Date**: 2026-12-07 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/005-ios-app-testing/spec.md`

## Summary

Meyar tests the developer's own iOS store app in the Simulator the way it tests their Android app and their website: the
same rules, decided by code from values measured on the app's screens, the same five results, the same reports. The
approach, from [research.md](research.md):

1. **One engine, a third surface.** `IosSurface` implements the `Surface` seam that spec 003 built, next to `WebSurface` and
   `AndroidSurface`. The verbs, the action gate, the phase latch, the observation model, the rule evaluation and the
   reports are shared, so safety exists once. No web or Android behaviour changes.
2. **`simctl` for what it can do, one helper for what it cannot.** `xcrun simctl` launches, opens declared links, takes
   pictures and reads the text size, appearance and language. It has no command to press or to read the screen (research
   1), so the owner's allowed helper (spec FR-075) is a small XCUITest runner of our own, `helper-ios/`, built from source
   on the developer's Mac and speaking JSON over loopback with a per-run token. It carries out only what the safety layer on
   the Mac allowed, and it can only refuse more.
3. **An adapter, not a fork.** The helper's accessibility tree is translated into the existing `ScreenNode` model, so
   Android's facts, find, outline, payment, wall, direction, scroll and word-list modules are reused unchanged
   (research 5). Android keeps working because nothing in it is edited except one small, behaviour-preserving change in `screen.ts`.
4. **Data, not code.** `ios` joins the platforms list in rules and templates, the map gets an `ios` part of the same shape,
   and the config an `ios` block. Enabling a rule for iOS is a YAML change.
5. **Proven on a demo app, on a Mac.** A small SwiftUI app re-tells the Android demo with the same identifiers, switches
   and backend. Because this server cannot run a Simulator, **a macOS CI job is the proof** and a `record` mode brings its
   recordings back so that a fake Simulator (`FakeSim`) lets the routine suite run on Linux and Windows.
6. **The first task is a spike on a Mac.** Apple's tools were read in documentation, not run (research 16). Nothing that
   depends on a fact is built before that fact is recorded.

Five results of the research change what the spec says and are listed under "Spec changes this plan needs".

## Technical Context

**Language/Version**: TypeScript on Node.js 22.12 or later (as the package today). **Swift** (of the pinned Xcode) for the
helper and the demo app, deployment target iOS 17.0.

**Primary Dependencies**: existing (`playwright`, `zod`, `yaml`, `parse5`, `tldts`, `pngjs`); **no new npm dependency**.
External, supplied by the developer: macOS, **Xcode 26.6 or 27.x** and one iOS Simulator runtime. Maintainers only:
XcodeGen 2.49.0 (MIT) to generate the demo app's and the helper's projects; the generated helper project is committed so
users need Xcode alone (research 2, 12). Checked 2026-12-07.

**Storage**: files only, as today: `meyar.config.yaml`, `meyar.map.json`, `meyar.scenarios.yaml`, the report folder; plus the
helper's build cache in the user's cache folder (`meyar/ios-helper/<helper version>-<xcode version>/`).

**Testing**: vitest. Routine suite: unit tests plus `FakeSim` over recorded screens, on Linux and Windows. Proof suite: the
real demo app, helper and Simulator on macOS CI, gated by `MEYAR_IOS=1` so `npm test` stays routine.

**Target Platform**: the CLI and library run on Windows, Linux and macOS; **an iOS run needs macOS**; the device is the iOS
Simulator. The report states the iOS version and Xcode used and no other is claimed. The proof claims the newest macOS image
that is green five runs in a row (research 13).

**Project Type**: library and CLI (existing monorepo), plus two Xcode projects: `helper-ios/` (shipped as source) and
`fixtures/demo-ios-app/` (not shipped).

**Performance Goals**: first rule result in under 15 minutes by following the documentation, Xcode and a Simulator being
installed (SC-004); the first-journeys run inside the time cap (SC-008); on Windows and Linux an iOS run stops with the Mac
message in under 5 seconds (SC-009).

**Constraints**: Simulator only, never a physical device; `simctl` only to read, launch, open declared links, stop the app and
take pictures; one helper, loopback, token, allowlisted routes; digits and `+` only are typed; Meyar reads the Simulator's
settings and never changes them; the helper is removed at the end; time cap default 15 minutes for iOS (web 5, Android 15),
the helper's first build has its own 10-minute cap, the first `simctl` call 240 seconds, every other call its own timeout.

**Scale/Scope**: about 20 mapped elements; 4 first-release journeys; at most 8 proposals; at most 4 scrolls per lookup; 11
rules enabled for iOS; the demo app has the same 9 planted bugs as Android, about 22 traps and 2 variants as runtime switches;
the helper has 11 routes and a goal of under 650 lines of Swift in four source files (595 when written with 10 routes; the first goal, 500, did not fit the deadlines, the snapshot-only reads and the press checks; the eleventh route, `/open`, and the goal of 650 came with the first Simulator proofs, 2026-12-07: see the ledger).

## Constitution Check

*GATE: passed before Phase 0 with the readings below, one conditional; re-checked after Phase 1 design (second table).*

Version checked: constitution **4.0.0** (2026-12-07); **rechecked against 7.0.0** (2026-12-08, T116: every clause holds,
with the known gaps T124 and T120; the clause-by-clause table is in `ledger.md`, section T116). Constitution 8.0.0 (spec 006,
production runs of an app) came after and changes only Principle II's backend clause; the table holds under it for this spec.

| Principle | Result | How the plan meets it |
|---|---|---|
| **I. Never Buy by Accident** | **Pass** | The unchanged `ActionGate`, `intentAllows`, phase controller and word lists run on iOS facts; no verb pays or orders; the only presses are a tap on the element the gate approved (the helper refuses it if another element is at the point), a digit typed into a gated field, and a swipe inside the app's frame; the sink exposes no other action (research 3, 4). Default is refuse, including when the guard cannot read the state. The payment phase latches on payment wording, a secret field, or a system modal. Traps prove each refusal, including a system-drawn sheet (conditional on spike fact F9, decision 4) |
| **II. Stay in Bounds** | **Pass (the owner's amendment, drafted as 5.0.0 and 6.0.0, approved 2026-12-07 and in force as 7.0.0)** | The web guarantees are unchanged. For an app run the plan reads "store" as the one app under test, kept inside by four layers (research 4). Meyar does not fence the app's network, as for Android (the owner's decision of 2026-12-06), and says so in every report. **Two additions to what Principle II says today:** the Android exception is extended to iOS, and a helper of our own runs inside the Simulator. Draft wording in research 15. Principle II cannot be waived by a plan, so this is the owner's decision (decision 1) |
| **III. Report Only What Was Observed** | **Pass** | Same five results, one reading each, evidence a screenshot or a value. Anything not observable is could not test or map stale: a truncated tree, a dead helper or an unreadable guard state is never a pass or a fail. Cut-off text, which the tree does not show, is not applicable on iOS and is not guessed. The report states the profile, the platform, the app, the Simulator and the helper |
| **IV. Code Decides; an Agent Only Maps** | **Pass** | No AI request anywhere in the engine. An agent proposes map entries from the labelled outline; the developer confirms. The optional layer of spec 004 stays outside the engine, off by default; iOS only adds a platform label to what it reads |
| **V. One Engine, Rules as Data** | **Pass** | One engine behind `Surface`; the iOS code is an adapter plus a sink and reuses Android's pure modules. Rules and templates stay YAML, one rule per file, with `platforms`; the pack keeps one copy of each. SC-005 is a test: enabling a rule for iOS changes no engine file. An invalid file stops the run before the Simulator is touched |
| **VI. Bounded Time** | **Pass** | Default cap 15 minutes for iOS, settable; the helper's build, the first `simctl` call, every other call and every step have their own limits; the report is written at the cap with each unfinished check saying why |
| **VII. Proven on the Demo Store** | **Pass, with two stated gaps** | Every enabled rule has a planted bug and a clean pass on the demo iOS app; every safety limit has a trap; the map is tested on `redesign` and `look-alike`; nothing touches a real store or a real device. **Two gaps:** (1) whether the system's Apple Pay sheet itself can be shown by an unsigned Simulator build is unknown (F9); if it cannot, the trap uses the nearest system-drawn sheet; (2) whether the Simulator hands over to the App Store, a call, a mail composer or a wallet app is unknown (F10); where it does not, no button can leave the app that way, so the limit is carried by a trap that is always built (a map slot with each refused scheme, exit 2 before the Simulator is touched) and by the departure traps that do react (Settings, the share sheet, Safari). The documentation says what was proven in each case (decision 4) |
| Technology and Platform | **Departures recorded** | Swift for the helper and the demo app (an XCUITest runner and an iOS app cannot be TypeScript); an iOS run needs macOS, so "the same results on Windows and Linux" holds for the web and Android and the iOS proof is on macOS (Complexity Tracking; the amendment of research 15). No new npm dependency. Apple documentation is dated in research |
| Development Workflow | **Pass with additions** | The routine suite includes the iOS safety traps over `FakeSim` on Windows and Linux. The release gate gains the iOS proof on macOS (FR-064, decided in clarification). The macOS job is recommended as a required check for iOS paths (decision 5) |

### Second check, after design

The design added: a helper with a published route list and an owner approval step (`contracts/helper-protocol.md`); a
guard with a default-refuse row; link validation by declared scheme before the Simulator is touched; `xcodebuild` as the
sink's second program; a generated, committed helper project; an `isAppReport` generalisation of the report code. None
loosens a principle. Result: **same as the first table**. Principle II is the one conditional pass, as in spec 003; the
owner approves the amendment before any iOS work lands.

## Project Structure

### Documentation (this feature)

```text
specs/005-ios-app-testing/
├── plan.md                        # this file
├── research.md                    # decisions, sources, facts to confirm (the spike list is section 16)
├── data-model.md                  # entities, fields, states
├── quickstart.md                  # how to prove it end to end
├── contracts/
│   ├── config-and-cli.md          # ios block, flags, exit codes, messages
│   ├── map-ios.md                 # the ios part of the map
│   ├── rules-and-templates.md     # ios in platforms; which rules
│   ├── surface-and-simulator.md   # IosSurface, the one sink, the guard, FakeSim
│   ├── helper-protocol.md         # what the helper is and does: the page the owner approves
│   ├── report-ios.md              # fields, header, JUnit, dashboard
│   ├── demo-app.md                # screens, identifiers, switches, traps
│   └── ci-macos.md                # the macOS workflow, modes, the release gate
├── checklists/requirements.md
└── tasks.md                       # not created here: /speckit-tasks
```

### Source Code (repository root)

```text
packages/checks/src/
├── ios/                           NEW  everything iOS
│   ├── types.ts                   Sim interface, IOS_OPERATIONS, SimDevice, HelperSnapshot, HelperState, errors
│   ├── sim.ts                     the one sink: xcrun and xcodebuild; the helper connection; no raw command
│   ├── helper-client.ts           loopback HTTP, token, allowlisted routes (used only by sim.ts)
│   ├── helper-build.ts            build, cache, start, stop, remove; starts with the built xctestrun and TEST_RUNNER_ variables
│   ├── device.ts                  preflight (macOS, Xcode, Simulator, app), device selection, environment readings
│   ├── tree.ts                    helper snapshot to ScreenNode and Snapshot; the type table
│   ├── guard.ts                   app state and system modal to clear, wall, departure, unreadable
│   ├── scheme.ts                  link validation: declared custom schemes only
│   ├── persona.ts                 text-size table, iosPersonaMismatches, verifyIosPersona
│   └── session.ts                 IosSurface
├── android/screen.ts              CHANGED  one behaviour-preserving edit: settle takes any { take() } source and
│                                           treats an error flagged retryable as "the screen is changing"
├── surface/surface.ts             CHANGED  Platform union gains ios
├── profile.ts, pack/schema.ts     CHANGED  PLATFORMS and platforms gain ios
├── config/schema.ts, config/load.ts  CHANGED  the ios block
├── map/schema.ts, map/inspect.ts  CHANGED  the ios part (same find type); the outline names the bundle identifier
├── run/                           CHANGED  run.ts and runner.ts take the third surface; ios.ts NEW (iosMapView, preflight to
│                                           run options, persona record); scenario.ts, resolve.ts, walls.ts, path.ts,
│                                           tools.ts, types.ts (isAppReport, platformOf)
├── scenarios/propose.ts, approve.ts  CHANGED  platform ios
├── report/                        CHANGED  ios.ts NEW (rows, helper statement, warnings); html.ts, junit.ts, prompt.ts, text.ts
├── dashboard/api.ts, runs.ts, ui/app.ts  CHANGED  Platform type, platformOf, the label
├── ai/project-view.ts, proposals.ts   CHANGED  Platform type; write the platform for every non-web run
├── cli/                           CHANGED  args.ts (--platform ios, --udid; the `android-inspect` and `android-map-check` command
│                                           kinds become platform-neutral app kinds), main.ts, resolve.ts, scenarios.ts, personas.ts,
│                                           format.ts, helper.ts NEW (meyar helper build)
├── mcp/tools.ts, mcp/policy.ts    CHANGED  platform ios; no tool builds the helper
packs/sa-commerce/                 CHANGED  `ios` added to 11 rules and 4 templates (YAML only)
helper-ios/                        NEW  Swift source of the helper, project.yml, generated MeyarHelper.xcodeproj,
                                        README; copied into the package by copy-assets
fixtures/demo-ios-app/             NEW  project.yml, Swift sources, map, config, scenarios, recorded/ (from record mode)
fixtures/demo-store/               unchanged (the API and switches already serve the app)
packages/checks/tests/             ios-*.test.ts, support/fake-sim.ts (routine suite)
tests/e2e/ios/                     proof suite on macOS (gated by MEYAR_IOS=1)
.github/workflows/ios.yml          NEW  modes record, build, quick, full; two legs (ci.yml and android.yml unchanged)
packages/checks/package.json       CHANGED  "files" gains helper-ios; scripts/copy-assets.mjs copies it
docs/ios.md (English, as docs/android.md is), README.md, CONTRIBUTING.md (a Releasing section), examples/, agents/,
plugins/meyar/skills (the source; packages/checks/skills is a build copy made by copy-assets)   CHANGED
.specify/memory/constitution.md    CHANGED after the owner approves (6.0.0)
```

**Structure Decision**: the existing monorepo. iOS code is one new directory next to the Android one; the only new shared
change is the platform value and the report generalisation; the helper ships as source and the demo app and its project do
not ship.

## Build order (for /speckit-tasks)

The order keeps the repository working at each step (constitution workflow) and puts the riskiest facts first. Under the
owner's standing rule for `/speckit-implement`, each task is closed on its targeted tests, committed and pushed on the
branch, and there is **one** gate, **one** landing and **one** deploy at the end, with the macOS proof as a part of that gate.

1. **Owner approvals first** (decisions 1 and 2): the constitution wording and the helper page. No iOS code lands before
   them; the spike below may run meanwhile because it changes nothing shipped.
2. **Spike on a Mac** (research 16): the smallest `ios.yml` (`record` and `build`), a skeleton helper (`/health`, `/state`,
   `/snapshot`) and a one-screen demo app, enough to answer F1 to F16 on both runners. Output: `spike.md` and the recorded
   outputs. **Every later task that leans on a fact waits for it.**
3. **Platform data**: `ios` in `Platform`, the config block, the map part, the scenario platform, the YAML of 11 rules and 4
   templates; `isAppReport` and `platformOf` in place of `isAndroidReport` and every `"web" | "android"` replaced by
   `Platform`, which lets the compiler list the places. Web and Android outputs unchanged (SC-006).
4. **The sink and the client**: `types.ts`, `sim.ts`, `helper-client.ts`, the allowlist and boundary tests, `FakeSim`.
5. **The adapter and the readings**: `tree.ts`, `guard.ts`, `device.ts`, `scheme.ts`, `persona.ts`, and the one Android edit,
   with the Android suite as the guard.
6. **The surface and the run**: `IosSurface`, `run/ios.ts`, the CLI (`--platform ios`, `--udid`, `meyar helper build`), inspect,
   map check, scenarios, MCP; the run loop on `FakeSim`.
7. **Reports and the views**: `report/ios.ts`, HTML, JUnit, prompt, text, dashboard, AI layer labels; SC-010's test.
8. **The helper in Swift and the demo app in Swift**: full routes and the route-list tests; screens, switches, traps, variants;
   the `build` loop in CI first, then the proof suite (`tests/e2e/ios/`).
9. **CI, recordings, documentation** (English and Arabic), README, CONTRIBUTING, examples, agent surfaces; apply the
   constitution amendment once approved; the ledger; the five-run `ios-full-*` proof for FR-064.

Stories map onto this: US1 needs 2 to 6 and 8; US2 is built with 4 and 5 and proved in 8; US3 is 6; US4 reuses the approval
code and needs the templates from 3; US5 is 3; US6 and US7 are 7; US8 is 5 and 6; US9 is 9.

## Spec changes this plan needs

Each is small and each is the owner's to approve (as in spec 003). **None is applied to `spec.md` yet.**

| # | Where | Change | Reason |
|---|---|---|---|
| 1 | Edge case "iOS lets a person set a language for one app", FR-044 | A persona's language is compared with the **Simulator's** first language. The per-app language cannot be read from outside the app (research 1, 8), so the report says it was not read, and the documentation tells the developer to leave per-app language unset | no way found to read it; refusing every run with a per-app setting we cannot see would be wrong, and pretending to read it would be worse |
| 2 | FR-040, Assumptions | "A link that opens the app on that screen" means a link with a **custom scheme the app registers and the developer declares** (`ios.url_schemes`). Universal links (`https`) are out of scope for the first release | `simctl openurl` names no app, so only a scheme that belongs to the app is known to land in it (research 4) |
| 3 | FR-001 ("including the one the system draws"), User Story 2 (the story's reason, scenario 2 and the independent test), the edge case on a system-drawn window, FR-062 ("including the system payment sheet and the links that leave the app") | The words "the system's Apple Pay sheet" hold **if** an unsigned Simulator build can show Apple's sheet (F9); if not they read "a sheet drawn by the system". Where F10 shows the Simulator does not hand over to the App Store, a call, a mail composer or a wallet app, FR-062's "the links that leave the app" is proved for those links by the map-slot refusal (a link with such a scheme is refused before the Simulator is touched) and for the departures that do react. SC-003 needs no change: it says "every safety refusal", not Apple Pay | an unsigned build has no merchant entitlement, and the Simulator may not react to every scheme; decision 4 |
| 4 | SC-004 | Stays 15 minutes **if** the helper's first build is short (F5). If the spike measures a build over about 6 minutes, SC-004 becomes 25 minutes, the first build being counted | the spec had no number for the build because it did not know there would be one |
| 5 | FR-044, FR-045, User Story 8 scenario 3, SC-011 | FR-045's fixed table also covers the **screen**: a persona's `screen` is compared with the Simulator in points and scale by the table of `research.md` section 8 (`phone-small` 375×667 @2, `phone` 402×874 @3, `tablet` 820×1180 @2, or an explicit screen as given), and the device class follows from it. The words "screen size" and "device class" in FR-044 and SC-011 keep their meaning; the table says how they are compared | the persona presets are the Android emulator's pixel sizes and match no iPhone or iPad Simulator, so comparing pixels would refuse every preset persona (analysis finding U1); the sizes are confirmed by F17 |

## Decisions that need the owner

1. **The constitution, 5.0.0 to 6.0.0 (MAJOR; drafted as 4.0.0 to 5.0.0, before spec 004 took 5.0.0)** (research 15). Principle II's Android exception extended to iOS and one
   helper of our own allowed; the Windows-and-Linux sentence restated; the release gate gains the iOS proof. Recommended:
   approve the wording as drafted. Nothing iOS lands without it.
2. **The helper** (`contracts/helper-protocol.md`). You approved the idea on 2026-12-07; this is the page that says what it
   is: ten routes, loopback, a token, source only, built on the developer's Mac, removed after the run, under 600 lines (eleven routes and under 650 lines since the first Simulator proofs: `/open` opens the app's own links, see the ledger).
   Two additions since you saw the idea, both found by the analysis: `/tap` carries the element the gate approved and the helper
   refuses it if another element is at the point (invariant S12), and the helper logs only route names and status codes (§5), so
   no contact detail can reach a log that CI uploads. Recommended: approve it after reading §4 and §5. Changing a route later
   needs the same approval.
3. **Spec changes 1, 2, 4 and 5** above (per-app language not read; custom-scheme links only; SC-004's number if the build is
   long; the persona screen table). Recommended: approve 1, 2 and 5 now; 4 only if the spike needs it, and change 3 once F9 and
   F10 are known.
4. **If the Apple Pay sheet cannot be shown by an unsigned build (F9), or the Simulator does not hand over to the App Store, a
   call, a mail composer or a wallet app (F10)**: accept proving the "payment sheet drawn by the system" with the nearest
   system-drawn sheet, and the other links by the always-built map-slot refusal and the departures that do react, with the
   documentation saying what was proven, and word the spec as in change 3. Recommended: accept. The
   alternative is a signing identity and merchant identifier in CI, which needs an Apple developer account and puts a
   credential in a public repository's workflow; the plan rejects it.
5. **Required check.** Whether the macOS job, leg A, must pass before a merge that touches an iOS path, and when the second
   leg (`xcode-27`) becomes blocking. Recommended: yes for leg A now; leg B after five green `quick` runs.
6. **Merge order.** This branch was started from `004-ai-layer-dashboard`, which is not on `main`; merging 005 would bring
   004's commits. Recommended: land 004 first, then merge `main` into 005, so each spec lands once.
7. **Committing the generated helper project** (research 2) so users need Xcode only. Recommended: yes, with the CI
   check that it equals a fresh generation. The alternative is to ask every user to install XcodeGen.

## Risks

See research 17 for the full table. The ones that decide whether the feature ships:

| Risk | Likelihood | What holds it |
|---|---|---|
| A system-drawn window is on top and neither the app state nor SpringBoard reports it (R1) | medium | default-refuse guard, the helper's hittability check, a trap per window kind; a trap that is not seen fails the proof and the feature does not ship |
| The runner cannot attach to an installed app without a target (R2, F5) | medium | spike first; a fallback runner with a placeholder target |
| All Swift is written without a compiler and compiled only in CI (R3) | **certain** | small helper and demo; the `build` mode on every push; the helper and demo are built before anything depends on them |
| The proof can only run on a Mac, and this server is Linux | certain | `ios.yml` is the system of record; `record` mode brings outputs back; `FakeSim` carries the routine gate on Windows and Linux |
| Xcode and the Simulator move fast (Xcode 27.3 is in beta; Device Hub replaced Simulator.app this year) | certain, over time | the report states Xcode and iOS; recorded outputs and the macOS job are the alarm; versions pinned in CI |
| The Apple SDKs licence is unclear about redistributing a built runner | unclear | source only; no built artifact is published or uploaded |

## Complexity Tracking

Principles I and II cannot be waived here, and none is: Principle II needs the owner's amendment (decision 1). These are
departures from other parts of the constitution, or choices with a cost.

| Departure | Why needed | Simpler option rejected because |
|---|---|---|
| Swift for the helper and the demo app; the constitution says the project is TypeScript | An XCUITest runner and an iOS app are Swift or Objective-C; the helper is a small shipped source file set and the demo is a fixture | A web view wrapping the web demo would not exercise native screens; there is no TypeScript XCUITest runner |
| An iOS run needs macOS; the constitution asks for the same results on Windows and Linux | The Simulator exists only inside Xcode on a Mac | A reimplementation of the Simulator: impossible. The routine suite replays recorded screens on both systems instead (FR-063) |
| A helper installed in the Simulator; spec 003 promised "nothing installed" for Android | `simctl` has no command to press or read the screen (research 1); the owner allowed one helper | idb (private frameworks, an external install, and a read-only tool); WebDriverAgent (a large surface with no safety layer of ours); both rejected in research 2 |
| iOS borrows Android's class-name vocabulary through the adapter | It reuses about a dozen proven modules and edits one of them by one small step | Moving them into a neutral `native/` directory edits about a dozen Android files while the only emulator proof runs in CI: a separate mechanical change for a later spec, with the iOS proof behind it |
| `xcodebuild` as a second program in the sink | The helper must be built and started by Xcode's own tool | Asking developers to build the helper by hand: a worse first-run experience and an unreviewed step |
| Two macOS legs (`macos-26` and `xcode-27`) | Developers now use Xcode 27 and the stable image uses 26.6; the claim should match users | One leg only: either it proves an Xcode no one uses any more, or it blocks on a new image's open issues |
| A committed generated project in `helper-ios/` | Users then need Xcode alone | Requiring XcodeGen of every user, or a hand-written project that cannot be checked on this server |
