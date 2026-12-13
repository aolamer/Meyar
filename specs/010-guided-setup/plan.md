# Implementation Plan: Guided setup

**Branch**: `010-guided-setup` | **Date**: 2026-12-13 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/010-guided-setup/spec.md`

## Summary

The first run becomes something a coding agent can lead and the developer confirms. The setup never saves an answer nobody
gave. A run checks what was chosen and walks only the journeys that needs. What covers a page is detected by code and passed
by **entry steps**: presses the agent proposes, the developer approves once, and code repeats under the same safety limits as
every press. The agent's picks for elements and pages are checked on the live page, photographed, and shown with the entry
steps in one list, accepted by one yes in the chat or the terminal. Journeys are still approved in the terminal only.

The work extends what exists: the interview, the profile's `scope`, the map's checks, the approval stamps and the press gate.
The new parts are a detector for covers, the entry file with its runner, and the `setup` command. The decisions and their
rejected alternatives are in [research.md](research.md).

Four stories joined on 2026-12-13. **Any scenario as a journey** (US7): general steps, elements the project
names, an agent that drafts from the developer's words, and **chains** that say which details must follow from event to event. Search
to cart is its first example. **Watched journeys** (US8): Meyar walks to the payment step of a test store and hands the window to a person, who places the order while Meyar only
records. **Order tests** (US9, US10): Meyar places the order itself in a sandbox that proves itself, and on a live store within limits
that the store enforces too. G4 allowed a person's purchase; the handover and order tests need gate G5, which is open.

## Technical Context

**Language/Version**: TypeScript on Node.js 22.12 or later, ESM.

**Primary Dependencies**: Playwright, `zod`, `yaml`, `tldts`. **No new dependency.**

**Storage**: Files in the project: `meyar.config.yaml`, `meyar.map.json`, `meyar.scenarios.yaml` (changed); `meyar.entry.yaml`,
`meyar.setup.proposed.yaml`, `meyar-setup/` (new; the last ignores itself in git, since it holds pictures of a store).

**Testing**: vitest, with unit tests, component tests on a fake surface, and end-to-end tests on the demo store with new
variants and traps. No test visits a real site.

**Target Platform**: Windows and Linux, macOS where Node runs. Entry steps and picks: web. The choice and the interview: web,
Android, iOS.

**Project Type**: One package (`packages/checks`): library, CLI, MCP server, skills, plugin.

**Performance Goals**: A run of one area on the demo store takes less than half the time of everything (SC-003). Detecting a
cover adds less than 100 ms per page. Waiting for a late sheet: at most 3 seconds, on a visit's first page, only when a step is
approved.

**Constraints**: No model call in a run. At most 3 entry steps per page and 10 per journey. Old files stay valid.

**Scale/Scope**: 85 requirements; 20 entry steps, 40 journeys, 60 own elements and 20 chains per project.

## Constitution Check

*GATE: must pass before Phase 0 research; re-checked after Phase 1 design.* Constitution 11.0.0 (drafted against 10.0.1; G1 and G4 are applied).

| Principle | Check | Result |
|---|---|---|
| **I. Never Buy by Accident** | Entry presses go through the gate and a narrower intent: inside the cover, no action words, never in the payment phase (research 7). An approval widens nothing. Unclear means refused. The new steps of US7 pass the same gate; the general press refuses what is unclear and is closed near the checkout (J-S4). **US8**: the tool still never orders, but it no longer closes the network at the payment step of a watched journey. Principle I allows that since 11.0.0, within the limits W-S1 to W-S10, but not yet that Meyar walks there first. **US9 and US10** place orders, which the principle forbids until G5. | Pass. **The handover, US9 and US10 wait for G5** |
| **II. Stay in Bounds and Protect People** | Off-site choices are refused, and the redirect guard stays. Nothing is typed. A login, CAPTCHA, one-time code or bot wall is never an entry step. Location and notifications are refused. Store text reaches the agent only through the trimmed outline, the cover's outline included. Research mode keeps pressing nothing. A watched journey stays on the store and the one checkout site, keeps nothing typed and takes no picture. | Pass |
| **III. Report Only What Was Observed** | Rules not chosen have no result and stand apart, so each decided check has one of the five. A cover is observed, with a photo. Only presses are stopped by it. Unconfirmed facts are named. A chain's links each have one result. In a watched journey, that the order was completed is marked as the person's word. | Pass |
| **IV. Code Decides; an Agent Only Maps** | The run consults nobody. The agent proposes; code checks each pick and decides what is certain; the developer confirms. Entry steps and the chat approval are named since 10.1.0. | Pass |
| **V. One Engine, Rules as Data** | Areas are data in the pack. The CLI, the tools and the skills call one library. An invalid entry file stops a run before any visit, with file and line. | Pass |
| **VI. Bounded Time** | Limits on entry steps and the wait, inside the run's cap. | Pass |
| **VII. Proven on the Demo Store** | A variant for each kind of entry step and a trap for each refusal (contracts/safety.md). The redesigned variant and the look-alike test the picks. | Pass |
| **Technology and platform** | No new dependency. The plugin reference was read on 2026-12-13 (research 10). | Pass |

**After Phase 1**: unchanged. The design adds no exception, and no complexity needs justifying. US8 needed the
amendment of gate G4, which is applied.

### Gates

- **G1, passed on 2026-12-13**: the owner approved the added sentences of Principle IV. They are constitution 10.1.0
  ([contracts/safety.md](contracts/safety.md)).
- **G4, passed on 2026-12-13**: the owner approved the bullet on watched journeys in Principle I. It is constitution 11.0.0
  ([contracts/safety.md](contracts/safety.md)).
- **G5, open, before T084**: the owner approves the wording on order tests in [contracts/safety.md](contracts/safety.md), for US8, US9 and
  US10 together or for some of them. What is not approved is left out, and nothing else waits for it.
- **G2, before the release**: a native reader reads the new Arabic wording (questions, areas, report lines).
- **G3, before the release**: the owner's walk on a new project (SC-008).

## Project Structure

### Documentation (this feature)

```text
specs/010-guided-setup/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md
├── contracts/
│   ├── cli.md               # init, run, setup, inspect --cover
│   ├── safety.md            # the limits of entry steps and watched journeys, and the constitution wording (G1, G4)
│   ├── journeys.md          # the general steps, own elements, drafts, the ten examples
│   ├── orders.md            # order tests: sandbox, live store, limits, traps
│   ├── tracking-plan.md     # products inside an event, chains
│   ├── agent-surfaces.md    # skills, Claude Desktop tools, paste mode
│   └── report.md            # choice, covers, entry steps, approvals
├── checklists/requirements.md
└── tasks.md
```

### Source code (repository root)

```text
packages/checks/src/
├── entry/                        # NEW
│   ├── schema.ts                 #   the entry file, its fingerprint
│   ├── cover.ts                  #   is the page or the element covered, and by what
│   ├── safety.ts                 #   the entry intent: the five conditions
│   └── act.ts                    #   when and how approved steps act; their records
├── setup/                        # NEW
│   ├── picks.ts                  #   the agent's file, strict
│   ├── propose.ts                #   check, photograph, merge, decide what is certain, order
│   ├── accept.ts                 #   write map and entry file with the stamp
│   └── page.ts                   #   setup.html
├── watch/                        # NEW (US8): the watched window, its limits, its report
├── orders/                       # NEW (US9, US10, after G5): proof, limits, the one press, permission, the list
├── signals/chain.ts              # NEW (US7): follow a product, or a detail, through the events
├── scenarios/draft.ts            # NEW (US7): check an agent's draft, name what no journey can do
├── pack/own-elements.ts          # NEW (US7): meyar-rules/elements.yaml
├── run/choice.ts                 # NEW: areas, scenarios, rules to journeys and rules
├── command-name.ts               # NEW: the form printed commands use
├── config/init.ts, schema.ts, explore-interview.ts   # CHANGED: no silent defaults, unconfirmed, scope asked
├── cli/args.ts, main.ts          # CHANGED: the option table, run choice, setup; the reader's end of input
├── run/run.ts, runner.ts, scenario.ts, types.ts      # CHANGED: the choice, entry before presses, language
├── surface/surface.ts, web.ts    # CHANGED: cover(), choose(); apps answer "no cover known"
├── safety/intent.ts, browser/session.ts, browser/outline.ts   # CHANGED
├── explore/look.ts, explore.ts   # CHANGED: covers recorded, approved entry steps act
├── pack/schema.ts, packs/sa-commerce/pack.yaml (and its source in packs/)   # CHANGED: areas
├── map/schema.ts, accept.ts      # CHANGED: the accepted stamp
├── report/*                      # CHANGED: contracts/report.md
├── signals/judge.ts, recorder.ts, parsers/ga4.ts, plan.ts   # CHANGED (US6): steps that never landed, accounts, names, reach
├── safety/request-filter.ts      # CHANGED (US6): a tracking request is answered here, not failed
├── browser/start-error.ts        # NEW (US6): why the browser did not start
└── mcp/tools.ts                  # CHANGED: four tools new, two changed

fixtures/demo-store/src/          # CHANGED: variants language-sheet, newsletter-late, store-picker; the entry traps
plugins/meyar/skills/setup/       # NEW; skills/check CHANGED
agents/*.md, mcpb/manifest.json   # CHANGED
docs/setup.md                     # NEW; README, CHANGELOG, docs/explore.md CHANGED
```

**Structure Decision**: Two new folders in the one package, as specs 007 to 009 did. `entry/` is used by the explorer and the
run and knows nothing of proposals. `setup/` is never imported by the run, which keeps FR-036 checkable by a test on imports.
`watch/` is imported by the command line alone. It calls the run for the walk, and then holds a window through a type that has no
action at all, so that FR-058 and FR-066 are checkable on types and imports. `orders/` holds the only code that can order, and only
its own command imports it (FR-084).

## Order of work

1. **The four defects**: end of input in the interview, options ignored, and the two false tracking fails. Releasable alone.
2. **The interview and the choice** (US2, US3), and **the rest of US6**: no dependency on the rest.
3. **Covers and entry steps** (US1).
4. **Picks and the one list** (US4), which carries entry steps too.
5. **Any scenario** (US7): the steps and chains beside 3 and 4. Drafts need the one list of US4 for elements not yet found.
6. **Watched journeys** (US8). They need chains.
7. **Orders in a sandbox** (US9), then **on a live store** (US10), in that order: the second only after the first is proven.
8. **Agent surfaces, the command's form and the documents** (US5), then one gate, one landing, one release.

## Complexity Tracking

No violation to justify.
