# Implementation Plan: Guided setup, any scenario, and order tests

**Branch**: `010-guided-setup` | **Date**: 2026-12-13 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/010-guided-setup/spec.md`

## Summary

Three things, each standing on the one before.

1. **A first run a coding agent can lead and the developer confirms** (US1 to US6). The setup never saves an answer nobody gave. A run
   checks what was chosen. What covers a page is passed by **entry steps**: presses the agent proposes, the developer approves once,
   and code repeats. The agent's picks for elements and pages are checked on the live page and accepted as one list.
2. **Any scenario as a journey** (US7). General steps, elements the project names, drafts from the developer's words, and **chains** that
   say which details must follow from event to event.
3. **Orders** (US8 to US10). Meyar walks to the payment step and hands over to a person; places the order itself in a sandbox that
   proves itself; and, last, on a live store within limits that the store enforces too.

The work extends what exists: the interview, the profile's `scope`, the map's checks, the approval stamps, the press gate and the
signed confirmation of research mode. The decisions and their rejected alternatives are in [research.md](research.md).

Phase 2 of the tasks (the four defects) shipped as 0.3.3 on 2026-12-13.

## Technical Context

**Language/Version**: TypeScript on Node.js 22.12 or later, ESM.

**Primary Dependencies**: Playwright 1.65.2, `zod`, `yaml`, `tldts`. **No new dependency.**

**Storage**: Files in the project: `meyar.config.yaml`, `meyar.map.json`, `meyar.scenarios.yaml`, `meyar.tracking.yaml` (changed);
`meyar.entry.yaml`, `meyar.setup.proposed.yaml`, `meyar-rules/elements.yaml`, `meyar-setup/`, `meyar-watched/` (new; the last two ignore
themselves in git). On the machine, outside every project: the permission for live orders and the list of orders, signed as research
mode signs its confirmation.

**Testing**: vitest: unit tests, component tests on a fake surface, end-to-end tests on the demo store with new variants, traps, a
sandbox mark and a fake gateway. No test visits a real site or orders anywhere else.

**Target Platform**: Windows and Linux, macOS where Node runs. Entry steps, picks, the new steps and orders: web. The choice, the
interview and chains: web, Android, iOS. A handover needs a screen; a sandbox order does not.

**Project Type**: One package (`packages/checks`): library, CLI, MCP server, skills, plugin.

**Performance Goals**: A run of one area on the demo store takes less than half the time of everything (SC-003). Detecting a cover adds
less than 100 ms per page. Waiting for a late sheet: at most 3 seconds, on a visit's first page, only when a step is approved. The
last reading before an order and the press are less than 1 second apart.

**Constraints**: No model call in a run. At most 3 entry steps per page and 10 per journey. Files of 0.3.3 stay valid, approvals
included. One press for an order, never a second.

**Scale/Scope**: 85 requirements; 20 entry steps, 40 journeys, 60 own elements and 20 chains per project.

**Unknowns**: all resolved but two, which are measured by a task and fail closed until then: how HyperPay shows test mode (its pages
answered 503 on 2026-12-13; T106), and whether card fields can be filled in each gateway's frame (T106).

## Constitution Check

*GATE: must pass before Phase 0 research; re-checked after Phase 1 design.* Constitution 12.0.0 (G1, G4 and G5 are applied).

| Principle | Check | Result |
|---|---|---|
| **I. Never Buy by Accident** | Entry presses and the new steps pass the gate; what is unclear is refused, and the general press is closed near the checkout (J-S4). **Handover**: Meyar's ability to act ends when payment options appear, by the same one-way phase as today, and only such a session keeps its network (research 24). **Orders**: only in the two cases the principle names, from one module and one command, each limit read again before one press (O-S1 to O-S12). | Pass |
| **II. Stay in Bounds and Protect People** | Off-site choices are refused, and the redirect guard stays. Nothing is typed but what FR-072, FR-076 and FR-082 name. Passwords come from the environment and reach no file. Research mode and audits keep pressing nothing and order nothing. **Open**: a card payment by a person goes through the bank's own page, which is a third site (research 25). | Pass. **Card payments by handover wait for G6** |
| **III. Report Only What Was Observed** | Rules not chosen have no result and stand apart. Each chain link has one result. That a person completed an order is marked as their word. An order with no clear answer is "unknown", never "placed". | Pass |
| **IV. Code Decides; an Agent Only Maps** | A run consults nobody. The agent proposes picks, entry steps and drafts; code checks them; the developer confirms, and journeys in a terminal only. | Pass |
| **V. One Engine, Rules as Data** | Areas, gateways and their test cards are data in the pack; own elements are data in the project. Which methods may be automatic on a live store is code, since no file may widen it. | Pass |
| **VI. Bounded Time** | Limits on entry steps and waits, inside the run's cap. A handed-over window has its own: 15 minutes, at most 30. | Pass |
| **VII. Proven on the Demo Store** | A variant for each entry step and example scenario, and a trap for each refusal: E-S, J-S, W-S and O-S. | Pass |
| **Technology and platform** | No new dependency. The plugin reference was read on 2026-12-13 (research 10). | Pass |

**After Phase 1**: one finding, gate G6. No other exception.

### Gates

- **G1, G4 and G5, passed on 2026-12-13**: constitution 10.1.0, 11.0.0 and 12.0.0 ([contracts/safety.md](contracts/safety.md)).
- **G6, open, before a card is paid by handover**: after a handover, may the person's payment go on to the gateway's and the bank's own
  pages in that window? Principle II allows the store and one checkout site. The wording is in contracts/safety.md. With a no, a
  handover works for methods that stay on those two, such as cash on delivery and store credit, and a card ends as "could not test".
  Nothing else waits for it.
- **G2, before the release**: a native reader reads the new Arabic wording.
- **G3, before the release**: the owner's walk on a new project (SC-008).

## Project Structure

### Documentation (this feature)

```text
specs/010-guided-setup/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md, tasks.md, ledger.md
├── contracts/
│   ├── cli.md               # init, run, setup, inspect --cover, scenarios propose --from, watch, orders
│   ├── safety.md            # E-S, J-S and W-S limits; the constitution wording (G1, G4, G5, G6)
│   ├── journeys.md          # the general steps, own elements, drafts, the ten examples
│   ├── tracking-plan.md     # products inside an event, chains
│   ├── orders.md            # order tests: sandbox, live store, limits; O-S
│   ├── agent-surfaces.md    # skills, Claude Desktop tools, paste mode
│   └── report.md            # choice, covers, entry steps, approvals, chains, orders
└── checklists/requirements.md
```

### Source code (repository root)

```text
packages/checks/src/
├── entry/            # NEW (US1): schema.ts, cover.ts, safety.ts, act.ts
├── setup/            # NEW (US4): picks.ts, propose.ts, accept.ts, page.ts
├── watch/            # NEW (US8): session.ts (the window after a handover), judge.ts, report.ts
├── orders/           # NEW (US9, US10): proof.ts, sign-in.ts, place.ts, limits.ts, permission.ts, list.ts
├── approval/signed-state.ts      # NEW: the signed state of research mode, shared; research/confirmation.ts uses it
├── run/choice.ts                 # NEW (US3): areas, scenarios, rules to journeys and rules
├── scenarios/draft.ts            # NEW (US7): check an agent's draft, name what no journey can do
├── signals/chain.ts              # NEW (US7): follow a product, or a detail, through the events
├── pack/own-elements.ts          # NEW (US7): meyar-rules/elements.yaml
├── command-name.ts               # NEW (US5): the form printed commands use
├── config/                       # CHANGED: no silent defaults, unconfirmed, scope asked, watch, orders
├── cli/args.ts, main.ts          # CHANGED; NEW cli/setup.ts, cli/watch.ts, cli/orders.ts
├── run/run.ts, runner.ts, scenario.ts, types.ts      # CHANGED: choice, entry, the new steps, language
├── run/evaluate.ts               # CHANGED (US7): a rule that compares pages reads one journey's own values (research 26)
├── surface/surface.ts, web.ts    # CHANGED: cover(), choose(); apps answer "no cover known"
├── safety/intent.ts, gate.ts, wordlists.ts           # CHANGED: the intents of entry steps and new steps
├── safety/request-filter.ts, browser/session.ts      # CHANGED (US8): what happens to the network at the payment step
├── browser/outline.ts, explore/look.ts, explore.ts   # CHANGED: covers, entry steps
├── pack/schema.ts, map/schema.ts, map/accept.ts      # CHANGED: areas, gateways, the accepted stamp
├── signals/plan.ts, judge.ts, parsers/*.ts           # CHANGED: products of an event, chains, accounts, names, GA4's custom fields
├── report/*                      # CHANGED: contracts/report.md
├── dashboard/runs.ts, api.ts, ui/app.ts              # CHANGED (US3): "partial" beside every score
└── mcp/tools.ts                  # CHANGED: contracts/agent-surfaces.md

packs/sa-commerce/                # CHANGED: areas, elements, templates; NEW gateways.yaml
fixtures/demo-store/src/          # CHANGED: variants, the ten scenarios, traps, a sandbox mark, a fake gateway, a test account
examples/journeys/                # NEW files: the ten examples. examples/ci/ CHANGED: a run names its choice
plugins/meyar/skills/setup/       # NEW; skills/check CHANGED; agents/*.md, mcpb/manifest.json CHANGED
docs/setup.md, journeys.md, orders.md   # NEW; README, CHANGELOG, docs/explore.md, docs/tracking.md CHANGED
```

**Structure Decision**: New folders in the one package, as specs 007 to 009 did. Who may import whom is the safety design, and a test
on imports holds it:

| Module | May be imported by | Never imports |
|---|---|---|
| `entry/` | the run, the explorer, `surface/`, `setup/`, and the command line for `inspect --cover` | `setup/` |
| `setup/` | the command line, the tools | |
| `watch/` | `cli/watch.ts`, `orders/` | the gate, the runner, `entry/` |
| `orders/` | `cli/orders.ts`, and the tools through its sandbox door only | `setup/`, `explore/`, `research/` |

A session that keeps its network at the payment step is asked for by name when it is created, and only `watch/` and `orders/` hold
the name (FR-066, FR-084).

## Order of work

1. **The four defects**: done, 0.3.3.
2. **Foundation, the interview and the choice** (US2, US3), and **the rest of US6**.
3. **Covers and entry steps** (US1).
4. **Picks and the one list** (US4).
5. **Any scenario** (US7). The steps and chains go beside 3 and 4. Drafts need 4 for elements not yet found.
6. **Agent surfaces and documents** (US5) for everything so far. Nothing up to here orders anything.
7. **The handover** (US8). It needs chains.
8. **Orders in a sandbox** (US9), then **on a live store** (US10), the second only after the first is proven. Each brings its own part of the
   skills, tools and documents.
9. An independent review of `orders/` and `watch/` (T128), then one gate, one landing, one release.

**Risks**

| Risk | Answer |
|---|---|
| The specification grew from six stories to ten, and one release carries all | Steps 2 to 6 stand alone. The owner may release them first as 0.4.0 and orders as 0.5.0; the standing rule is one landing unless the owner says so |
| A gateway gives no evidence of test mode | Handover only, said by `meyar orders check` before anything runs |
| A store's test account signs in by a code on a phone | Meyar cannot order alone there. A person can, by a handover at the first page |
| An agent that runs as the developer's own user could imitate a terminal or read the signing key | Meyar cannot prevent that on one account. This is why the store's own balance, and not Meyar's limit, is the ceiling on a live store |

## Complexity Tracking

No violation to justify.
