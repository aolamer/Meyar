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

**Scale/Scope**: 38 requirements; 20 entry steps, 40 journeys per project.

## Constitution Check

*GATE: must pass before Phase 0 research; re-checked after Phase 1 design.* Constitution 10.0.1.

| Principle | Check | Result |
|---|---|---|
| **I. Never Buy by Accident** | Entry presses go through the gate and a narrower intent: inside the cover, no action words, never in the payment phase (research 7). An approval widens nothing. Unclear means refused. | Pass |
| **II. Stay in Bounds and Protect People** | Off-site choices are refused, and the redirect guard stays. Nothing is typed. A login, CAPTCHA, one-time code or bot wall is never an entry step. Location and notifications are refused. Store text reaches the agent only through the trimmed outline, the cover's outline included. Research mode keeps pressing nothing. | Pass |
| **III. Report Only What Was Observed** | Rules not chosen have no result and stand apart, so each decided check has one of the five. A cover is observed, with a photo. Only presses are stopped by it. Unconfirmed facts are named. | Pass |
| **IV. Code Decides; an Agent Only Maps** | The run consults nobody. The agent proposes; code checks each pick and decides what is certain; the developer confirms. The principle names the map and scenarios, not entry steps. See G1. | Pass, with G1 |
| **V. One Engine, Rules as Data** | Areas are data in the pack. The CLI, the tools and the skills call one library. An invalid entry file stops a run before any visit, with file and line. | Pass |
| **VI. Bounded Time** | Limits on entry steps and the wait, inside the run's cap. | Pass |
| **VII. Proven on the Demo Store** | A variant for each kind of entry step and a trap for each refusal (contracts/safety.md). The redesigned variant and the look-alike test the picks. | Pass |
| **Technology and platform** | No new dependency. The plugin reference was read on 2026-12-13 (research 10). | Pass |

**After Phase 1**: unchanged. The design adds no exception, and no complexity needs justifying.

### Gates

- **G1, before any entry step is built**: the owner approves the added sentence of Principle IV (constitution 10.1.0, drafted in
  [contracts/safety.md](contracts/safety.md)). The interview, the choice and the picks for elements do not wait for it, except
  that their approval in the chat rests on the same sentence: until it is approved, `setup accept` asks in the terminal only.
- **G2, before the release**: a native reader reads the new Arabic wording (questions, areas, report lines).
- **G3, before the release**: the owner's walk on a new project (SC-008).

## Project Structure

### Documentation (this feature)

```text
specs/010-guided-setup/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md
├── contracts/
│   ├── cli.md               # init, run, setup, inspect --cover
│   ├── safety.md            # the twelve limits, and the constitution draft (G1)
│   ├── agent-surfaces.md    # skills, Claude Desktop tools, paste mode
│   └── report.md            # choice, covers, entry steps, approvals
├── checklists/requirements.md
└── tasks.md                 # /speckit-tasks, not made here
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
└── mcp/tools.ts                  # CHANGED: four tools new, two changed

fixtures/demo-store/src/          # CHANGED: variants language-sheet, newsletter-late, store-picker; the entry traps
plugins/meyar/skills/setup/       # NEW; skills/check CHANGED
agents/*.md, mcpb/manifest.json   # CHANGED
docs/setup.md                     # NEW; README, CHANGELOG, docs/explore.md CHANGED
```

**Structure Decision**: Two new folders in the one package, as specs 007 to 009 did. `entry/` is used by the explorer and the
run and knows nothing of proposals. `setup/` is never imported by the run, which keeps FR-036 checkable by a test on imports.

## Order of work

1. **The two defects**: end of input in the interview; options refused instead of ignored. Small, and releasable alone.
2. **The interview and the choice** (US2, US3): no dependency on the rest.
3. **G1**, then **covers and entry steps** (US1).
4. **Picks and the one list** (US4), which carries entry steps too.
5. **Agent surfaces, the command's form and the documents** (US5), then one gate, one landing, one release.

## Complexity Tracking

No violation to justify.
