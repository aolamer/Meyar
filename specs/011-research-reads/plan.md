# Implementation Plan: Research reads

**Branch**: `011-research-reads` | **Date**: 2026-12-14 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/011-research-reads/spec.md` (owner's answers A, A, A; constitution 14.0.0
approved and applied on 2026-12-14, gate G1)

## Summary

A research visit lets a page's own `POST` out only when it matches a read list shipped in code (GraphQL query documents on
the site's own hosts; Algolia, Typesense, Meilisearch, Elasticsearch-style and Coveo searches), within caps, under every rule a
`GET` passes, and refuses and counts every other request that is not a read. The decision stays in the research guard of
the browser's request filter, which now also reads the body (research.md 1 to 3). Every connection of the visit, the
browser's and the robots requests, goes through a per-visit loopback proxy whose single `dial` resolves a host once,
checks every answer and connects only to the checked address (pinning), which closes spec 009's DNS window (research.md 4
to 7). The report lists the reads sent and the new refusals; 0.4.0 research files still load (research.md 8).

## Technical Context

**Language/Version**: TypeScript (strict, ESM) on Node 22.12+

**Primary Dependencies**: playwright 1.65.2 (Chromium, its `proxy` launch option), zod, tldts; `node:http`, `node:net`,
`node:https`, `node:dns`. No new dependency (research.md 4).

**Storage**: the research visit folder (spec 009), schema 1 with optional additions

**Testing**: vitest; e2e against the demo store's foreign site with an injected resolver and dial map

**Target Platform**: Linux and Windows (the gate's two legs); research mode does not run on Android or iOS

**Project Type**: CLI and library (`packages/checks`), with the tool server

**Performance Goals**: a visit at most 15% slower with the egress point (SC-005)

**Constraints**: constitution 14.0.0, Principle II's research clause; no decryption (FR-010); no real site in tests

**Scale/Scope**: about 6 source files changed or added, the foreign fixture, about 8 test files, docs and agent surfaces

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|-----------|-------|--------|
| I. Never Buy by Accident | The read list refuses any address or body with a cart, checkout, order or pay word; no press, no type; order tests untouched | Pass |
| II. Stay in Bounds | Exactly the 14.0.0 clause: reads from a shipped list, small caps, every page-load rule, refuse and count the rest, never build or change a request, keep no content, one egress point, no visit without it | Pass |
| III. Report Only What Was Observed | The report lists what was sent and refused, by name; no body, no judgement of the site | Pass |
| IV. Code Decides | The list is code; no agent, model, page, file or option adds to it; the tool server can only turn reads off | Pass |
| V. One Engine, Rules as Data | Entries are data in one file, read by one guard; no new engine | Pass |
| VI. Bounded Time | Caps per page and visit; the visit's time budget is unchanged; the proxy closes on every end | Pass |
| VII. Proven on the Demo Store | Every entry and refusal has a foreign-fixture case; rebinding proven with an injected resolver | Pass |

Post-design re-check: pass. No violation, no complexity to justify.

## Project Structure

### Documentation (this feature)

```text
specs/011-research-reads/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── read-list.md
│   ├── egress.md
│   └── cli-and-report.md
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
packages/checks/src/
├── safety/request-filter.ts   # GuardedRequest gains body and contentType
├── research/
│   ├── read-list.ts           # new: the entries, action words, GraphQL query check
│   ├── filter.ts              # the read decision, caps, records, new counts
│   ├── egress.ts              # new: the per-visit proxy and its pinned dial
│   ├── robots.ts              # robots requests through the dial
│   ├── visit.ts               # start/close the egress point, the session's proxy, checkResponse
│   ├── schema.ts, report.ts, text.ts  # the new optional fields and lines
├── browser/session.ts         # the proxy option and flags for a research session
├── cli/research.ts            # --no-read-posts, --read-posts
└── mcp/tools.ts               # read_posts, read_posts_per_page
fixtures/demo-store/src/foreign.ts   # the POST catalogue pages and the refusal cases
tests/e2e/helpers.ts                 # the harness: resolver and dial map instead of host-resolver rules
tests/e2e/research-reads*.test.ts, research-egress*.test.ts
packages/checks/tests/research-read-list.test.ts, research-egress.test.ts, research-schema*.test.ts
docs/research.md, plugins/meyar/skills/research/SKILL.md, agents/*.md, CHANGELOG.md
```

**Structure Decision**: the existing single package; research mode keeps its own folder, and the one shared change is the
optional body on `GuardedRequest`.

## Phases (for /speckit-tasks)

1. **Foundation**: `GuardedRequest` body; `read-list.ts` with unit tests; the egress point with unit tests (four rebinding
   patterns, token, close); a spike on what Chromium reports as the server through a proxy; the visit running through the
   egress point (session, robots, response check); the harness switched to resolver and dial map, with spec 009's e2e tests
   green on it. (Moved here by the analysis of 2026-12-14, finding F1, so that US1's tests need nothing of US2.)
2. **US1**: the guard's read decision; the fixture's `POST` pages and refusal cases; e2e.
3. **US2**: the session through the proxy, robots through the dial, `checkResponse` as a bypass detector; e2e, timing.
4. **US3**: schema, report, terminal and agent summaries, the command options and tool fields; the 0.4.0 file loads.
5. **Polish**: docs, skill, agent guides, changelog; the one gate (`npm run release:check`), landing, the owner's SC-007.

## Complexity Tracking

None.
