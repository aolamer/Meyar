# Implementation Plan: Store explorer

**Branch**: `007-store-explorer` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/007-store-explorer/spec.md`

## Summary

`meyar explore` finds a store's pages and elements, and proposes the map and the journeys, so a new user does not
build the map by hand. Code explores and code chooses. The developer accepts the map and approves the journeys. The
approach, from [research.md](research.md):

1. **Built on what exists.** A new folder `explore/` drives the web session a run already uses (`WebSurface`, with the
   request filter, the redirect guard and the scope). It reads pages with `outlinePage`, judges every candidate with
   `resolveElement`, photographs it with `WebSurface.photo`, and walks journeys with `runScenario`. Safety exists once.
   Nothing about how a run, `inspect` or `map check` behaves changes.
2. **Two passes, no new approval.**
   - **Looking around** only loads addresses that the store links to. It follows a link only when the address is in
     the store, is not an action, is allowed by the robots file, is not only a sort, filter or page variant, and is not
     on the developer's never list.
   - **Walking** takes each approved journey once and reads the page each step lands on. That is how the results, the
     sorted list, the cart and the checkout are reached.

   Neither pass presses anything the developer did not approve, so the web part needs no change to a principle.
3. **Words are pack data.** A new optional pack file, `explore.yaml`, says how to recognise each kind of page and
   where each element lives. `elements.yaml` keeps its role: its `label_any`, `label_none` and `roles` are the
   explorer's first words and the resolver's guards, and `label_none` is the look-alike list.
4. **Proposals only.** `meyar.map.proposed.json` is a valid map file. Journeys go to the existing proposal file. The
   new `meyar map accept` merges the proposal into `meyar.map.json`. It never touches an absent entry, and never
   replaces a different entry unless its id is named.
5. **Preferences kept in the profile** (the owner's answer Q1 A). A six-question interview the first time, in a new
   `explore:` block. It never asks when there is no terminal.
6. **A model's opinion, as a proposal** (Q2 B). `meyar ai choose` asks yes, no or unsure for each candidate photo.
   Code turns the answers into a `map-element` proposal, and only `meyar proposals accept` on the command line writes
   it.
7. **Apps without taps** (Q3 A). Story 5 reads the start screen and the deep links the developer lists, then walks
   approved journeys. It is built last.
8. **Proven on the demo store.** The demo store gains a robots file, action-link traps, a 500-product variant, and
   two more look-alikes. A small English test store proves that the words are data.

Five details of the spec change in this plan; they are listed under "Spec changes this plan needs".

## Technical Context

**Language/Version**: TypeScript on Node.js 22.12 or later, as the package today.

**Primary Dependencies**: existing (`playwright`, `zod`, `yaml`, `parse5`, `tldts`, `pngjs`). **No new npm
dependency.** The robots parser is small and written here (RFC 9309, checked 2026-12-10).

**Storage**: files only:

- `meyar.config.yaml`, which gains an `explore:` block;
- `meyar.map.proposed.json`;
- `meyar.scenarios.proposed.yaml`, which already exists;
- the exploration folder, `meyar-explore/`;
- `meyar-proposals/`, which already exists and gains the kind `map-element`.

**Testing**:

- **Unit tests**: vitest in `packages/checks/tests/`.
- **Web e2e**: on the demo store, in process, as `tests/e2e/*` do today.
- **App proofs**: gated by `MEYAR_ANDROID` and `MEYAR_IOS` on their CI jobs.
- **The real-store proof**: an owner walk, never an automated test (Principle VII).

**Target Platform**: Windows, Linux and macOS for the web. App exploring needs the emulator or the Simulator, as runs
do.

**Project Type**: library and CLI, in the existing monorepo.

**Performance Goals**:

- the default exploration (30 pages) finishes in under 5 minutes on the demo store;
- a 500-product store stays within the budget and the cap (SC-005);
- a new user reaches a first report in under 15 minutes (SC-007).

**Constraints**:

- one page at a time, with at least one second between page loads;
- budget 30 pages (1 to 200), 3 pages of each kind, cap 10 minutes (1 to 60);
- no press, typing or choice while looking around;
- each approved journey walked at most once;
- the cart is not allowed by default on a live store or in audit mode;
- store text is cut to 80 characters and labelled untrusted;
- at most 3 photos per element.

**Scale/Scope**: about 2,200 new lines of source in `explore/`, about 400 changed lines elsewhere, and about 1,800
lines of tests. One new pack file of about 120 lines. Two MCP tools (13 in all), three commands (`explore`,
`map accept`, `ai choose`), one proposal kind, about 40 new Arabic strings.

## Constitution Check

*GATE: passed before Phase 0; re-checked after Phase 1 design (second check below).* Version checked: **8.0.0**
(2026-12-08).

| Principle | Result | How the plan meets it |
|---|---|---|
| **I. Never Buy by Accident** | **Pass** | Looking around never presses, and refuses any link that looks like an action. When unclear, it does not open the link (research 3). Walks go through the unchanged `ActionGate`, `intentAllows` and payment latch. No new verb exists. Traps S2, S3 and S12 prove it. |
| **II. Stay in Bounds and Protect People** | **Pass** | Same scope, request filter and redirect guard as a run (S4). A bot wall stops the exploration and is never bypassed (S8). There is no sign-in (S9). It types only an approved search and the profile's own contact details (S13). Store text reaches an agent trimmed and labelled (S16). The AI layer sends only photos (S17). Apps: no tap outside an approved journey (S18), and spec 006's backend rules apply. |
| **III. Report Only What Was Observed** | **Pass** | Not found is listed as not found, never as absent (S14). Store findings are shown apart and are not checks. The exploration report holds no results and no score. |
| **IV. Code Decides; an Agent Only Maps** | **Pass (PATCH 8.0.1 approved by the owner 2026-12-10 and applied, T001)** | The explorer is code, and its output is a proposal the developer accepts. Approving journeys is unchanged. The AI layer reads only files an exploration wrote, and its choice takes effect only through `meyar proposals accept` on the command line. The words "a run" in Principles II and IV are made explicit by a drafted PATCH, 8.0.1 (research 20), which the owner approves before the landing. |
| **V. One Engine, Rules as Data** | **Pass** | One library. The CLI, the MCP tools and the skills call it. Page kinds, element places and words live in `explore.yaml`. Interests are the rule groups the ids already carry. The English test pack proves another set of words works with no engine change (SC-009). An invalid `explore.yaml` stops the command with file and line. |
| **VI. Bounded Time** | **Pass** | Its own cap (default 10, from 1 to 60) and page budget. Reaching either still writes the proposal and the report, with the kinds not reached. |
| **VII. Proven on the Demo Store** | **Pass** | Every new limit has a trap (contracts/safety.md, S1 to S18). The map is proposed on the clean store, on each planted bug, on `redesign` and on `look-alike`. No automated test touches a real store. The real store is an owner walk (W1). |
| Technology and Platform | **Pass** | TypeScript and Playwright; no new dependency; the same results on Windows and Linux (SC-003 and SC-004 run on both in CI). MCP and skill changes follow the existing tools' shapes; any new vendor fact is taken from current documentation and dated. |
| Development Workflow | **Pass** | Typecheck, lint and the routine suite with every trap, before the one landing. The spec is updated with the five changes below. Nothing from a real store is committed. |

### Second check, after design

The design added: `ACTION_LINK_WORDS` (add-only for packs), a robots parser, `meyar map accept` with the absent-entry
rule, an `explore:` config block written in place, a proposal kind `map-element`, and two MCP tools. None loosens a
principle. Result: **same as the first table**. The one item for the owner is the wording PATCH 8.0.1.

## Spec changes this plan needs

These are applied to `spec.md` in the same commit as this plan.

| # | Where | Change | Why |
|---|---|---|---|
| S1 | FR-037, SC-009 | The English proof is "a small English test store in the test fixtures", not an English variant of the demo store. | The demo store has no English page. A full English variant would cost more than it proves (research 19). |
| S2 | FR-028 | Interests are the pack's rule groups (for `sa-commerce`: arabic, catalogue, checkout, payments, search, trust). Contact forms belong to checkout, and their journey is proposed only when the profile holds contact details. | The groups already exist, in every rule id and in the profile's `scope` (research 11). |
| S3 | FR-034 | For apps, "the deep links the developer declared" are the deep links in the developer's list of pages to open first. They are validated as `inspect --open` validates them. | Android has no key that declares deep links today (research 18). |
| S4 | FR-023 | The exploration folder is `meyar-explore/` by default, set with `--out`. | It is the same pattern as `map check`. |
| S5 | SC-008, story 3 | "Each approved journey is walked at most once per exploration, so add-to-cart is pressed only as often as the journeys' own steps say (once for product-to-checkout)". | The two-product journey presses twice by design. |

## Project Structure

### Documentation (this feature)

```text
specs/007-store-explorer/
├── spec.md
├── plan.md                    # this file
├── research.md                # decisions 1 to 21
├── data-model.md              # preferences, explore.yaml, explore.json, the map-element proposal
├── quickstart.md              # the proof by hand, and the owner walks W1 to W3
├── contracts/
│   ├── cli.md                 # explore, map accept, ai choose, exit codes, terminal lines
│   ├── safety.md              # limits S1 to S18 and the trap that proves each
│   ├── agent-surfaces.md      # two MCP tools, skills, paste-mode text
│   └── demo-store.md          # robots, traps, variants, the English test store
├── checklists/requirements.md
├── ledger.md                  # written during implement
└── tasks.md                   # not created here: /speckit-tasks
```

### Source Code (repository root)

```text
packages/checks/src/
├── explore/                         NEW
│   ├── explore.ts                   runExplore(options): ExploreOutcome; the two passes, the deadline, the budget
│   ├── look.ts                      looking around: queue, per-kind sampling, pause, walls, sign-in
│   ├── addresses.ts                 normalise, action filter, variant parameters, never list
│   ├── robots.ts                    RFC 9309 parser; fetched with fetchText
│   ├── hints.ts                     load and validate explore.yaml (ExploreHintsFileSchema)
│   ├── classify.ts                  page kinds in fixed priority
│   ├── candidates.ts                candidates per element type (research 8)
│   ├── choose.ts                    order, ties, validation with resolveElement, look-alikes
│   ├── slots.ts                     slots and the search word
│   ├── walk.ts                      second pass: approved journeys, live map, cart rule, press counts
│   ├── propose.ts                   proposed map, comparison with the map, journeys filtered by interests
│   ├── report.ts                    explore.json and explore.html
│   ├── text.ts                      Bilingual strings of the report
│   └── app.ts                       story 5: start screen and listed links, no taps
├── browser/links.ts                 NEW   in-page reader of a[href] with names (500 per page)
├── static/fetch.ts                  CHANGED  fetchText, beside fetchStaticPage
├── safety/wordlists.ts              CHANGED  ACTION_LINK_WORDS, with packs able to add words
├── report/explore-file.ts           NEW   zod schema of explore.json
├── map/accept.ts                    NEW   merge rules (new, same, different, absent)
├── pack/load.ts, pack/check output  CHANGED  optional explore.yaml in LoadedPack; meyar pack check reports it
├── config/schema.ts                 CHANGED  the explore block
├── config/explore-interview.ts      NEW   six questions; writes the block keeping comments
├── cli/args.ts                      CHANGED  explore, map accept, ai choose, new options, help text
├── cli/explore.ts                   NEW   the explore and map accept handlers
├── cli/main.ts                      CHANGED  dispatch; MainDeps.interactive
├── cli/ai.ts, ai/choose.ts          CHANGED, NEW  the choose action
├── ai/import.ts                     CHANGED  exploration folders
├── ai/proposals.ts, cli/proposals.ts CHANGED  kind map-element; accepting it writes the map
└── mcp/tools.ts, mcp/policy.ts      CHANGED  meyar_explore and meyar_map_accept

packs/sa-commerce/
├── explore.yaml                     NEW
├── elements.yaml                    CHANGED  look-alike words added to two label_none lists
└── pack.yaml                        CHANGED  version (minor)

fixtures/demo-store/src/             CHANGED  robots.txt, /private/, action-link routes and trap, many-products variant,
                                              the wishlist and VAT number look-alikes (contracts/demo-store.md)

packages/checks/tests/               NEW   explore-*.test.ts, map-accept.test.ts, ai-choose.test.ts,
                                           fixtures/explore-en/, fixtures/packs/en-explore/
tests/e2e/                           NEW   explore.test.ts, explore-walk.test.ts, explore-traps.test.ts;
                                           android/explore.test.ts and ios/explore.test.ts (gated)

mcpb/manifest.json, plugins/meyar/skills/check/*, plugins/meyar/skills/ai-review/SKILL.md,
agents/README.md, agents/claude-project.md, agents/chatgpt.md,
README.md, docs/explore.md (NEW), CHANGELOG.md   CHANGED  the explore step; thirteen tools
specs/004-ai-layer-dashboard/arabic-review.md    CHANGED  section I, from row 124
.specify/memory/constitution.md                  CHANGED  PATCH 8.0.1, after the owner approves the wording
```

**Structure Decision**: a new folder in the existing package, as specs 003 and 005 added `android/` and `ios/`. Every
other change is an addition to an existing module. No module behind a run, `inspect` or `map check` changes its
behaviour.

## Build order

This order is for `/speckit-tasks`. Under the standing rule there is one gate, one landing and then the walks.

1. **Ground**:
   - the constitution PATCH, drafted for the owner;
   - `explore.yaml` and its schema;
   - `ACTION_LINK_WORDS`, `fetchText` and `browser/links.ts`;
   - the demo store's additions, with their traps first, so each limit is red before it is green.
2. **Story 1** (P1): looking around, classification, candidates, choice, slots, the proposal, the report, `map accept`.
3. **Story 2** (P1): preferences, the interview, the options, interests filtering.
4. **Story 3** (P2): the second pass, the cart rule, the live map, press counts.
5. **Story 6** (P2): live and audit defaults, the robots file, walls. Most of it is proven in story 1's traps; the
   real store is walk W1.
6. **Story 4** (P2): the two MCP tools, the skills, the paste-mode text, then `ai choose` with its proposal kind.
7. **Story 5** (P3): apps, with no taps, proven on the fakes and then on the device jobs.
8. **Polish**: `docs/explore.md`, the README, CHANGELOG, the Arabic sheet, the ledger, the gate.

## Risks

| Risk | What the plan does |
|---|---|
| Candidate rules fit the demo store and miss real themes | The look-alike and redesign variants, the English test store, and W1 on a Nuxt store before anything is called done. Misses are listed as not found with a reason, never guessed. |
| A store adds to the cart or signs out through a plain GET link that does not look like one | Action words on the path, the parameters and the link name, plus "when unclear, do not open". It stays a residual risk on stores that hide actions behind neutral addresses, and it is stated in `docs/explore.md`. |
| The added look-alikes change existing results | contracts/demo-store.md checks the hand-built finds against them. `map-tools.test.ts` and `golden-web.test.ts` stay green unchanged. |
| A pack version bump changes golden files | The golden files are regenerated only with `UPDATE_GOLDEN=1`, and the diff is reviewed and limited to the version field. |
| The interview writes a config file the developer edited by hand | Written through the YAML document API, keeping comments and order. A test round-trips a commented file. |

## Complexity Tracking

No principle is departed from. Nothing to justify.
