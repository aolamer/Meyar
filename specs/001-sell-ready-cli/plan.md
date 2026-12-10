# Implementation Plan: sell-ready v1, a store sell-readiness test for developers

**Branch**: `001-sell-ready-cli` | **Date**: 2026-12-05 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/001-sell-ready-cli/spec.md`

## Summary

A command-line tool visits one online store, shops it in Arabic and reports whether it is ready to
sell in Saudi Arabia. An engine library does all the work. An AI model finds its way around the store
through a few narrow tools; code decides every rule it can, and code alone enforces safety, site scope
and spending caps. Rules are YAML packs. A demo store with planted bugs and safety traps is the test
oracle. One skill, installed by the command, lets Claude Code, Codex, OpenCode and Antigravity CLI run
scans and read a summary that carries no store text. Details and evidence are in [research.md](research.md).

## Technical Context

**Language/Version**: TypeScript 7.0 on Node.js 24 LTS (`engines`: ≥ 22.12), ES modules

**Primary Dependencies**: `@anthropic-ai/sdk` 1.17, `playwright` 1.65.2, `zod` 4, `yaml` 2,
`tldts` 7

**Storage**: Files only: rule packs in, one report folder per scan out

**Testing**: `vitest` with a scripted navigator and the demo store; a separate paid evaluation with
the model

**Target Platform**: Windows 11 for development; Linux through the official Playwright `noble` image

**Project Type**: Library plus command-line tool (npm workspaces)

**Performance Goals**: A full demo store scan within 15 minutes and US$3 (SC-005)

**Constraints**: Safety limits enforced in code; defaults of US$4 and 15 minutes per run; no card or
contact data to the model; one store per run

**Scale/Scope**: One scan at a time, tens of pages per store, one country pack, about 20 rule kinds, one agent skill

## Constitution Check

*GATE: passed before research and again after design.*

| Principle | How the design meets it | Before | After |
|---|---|---|---|
| I. Never Buy by Accident | Code gate on every action, monotonic phases, payment latch at network level, single recorded test payment | Pass | Pass |
| II. Stay in Bounds and Protect People | Site scope enforced by request filter and redirect guard; no disguise; redaction and screenshot masks; no invented contact data; the skill never handles contact or card values | Pass | Pass |
| III. Report Only What Was Observed | Three-state results, evidence required by the report schema, reason codes, fail only on observation | Pass | Pass |
| IV. Code Decides, the Model Finds | Model points at elements, code measures; each result records `decidedBy` | Pass | Pass |
| V. One Engine, Rules as Data | `packages/engine` holds all behaviour; the skill only runs the command; YAML packs; product name only in the CLI package | Pass | Pass |
| VI. Bounded Cost and Time | Meter reserves the worst case before each request; reports always written | Pass | Pass |
| VII. Proven on the Demo Store | Every rule kind has a planted bug and a clean case; every safety limit, including the agent ones, has a trap | Pass | Pass |

Safety word lists live in code, so a rule pack cannot weaken Principle I or II.

## Project Structure

### Documentation (this feature)

```text
specs/001-sell-ready-cli/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── plan-inputs.md
├── checklists/requirements.md
├── contracts/
│   ├── cli.md
│   ├── engine-api.md
│   ├── agent-tools.md
│   ├── agent-skill.md
│   ├── summary.schema.json
│   ├── rule-pack.md
│   ├── report.schema.json
│   └── demo-store.md
└── tasks.md                    # created by /speckit-tasks
```

### Source Code (repository root)

```text
packages/
├── engine/                     # @meyar/engine
│   ├── src/
│   │   ├── index.ts            # public API
│   │   ├── scan/               # run lifecycle, missions, verdict
│   │   ├── browser/            # session, snapshots, screenshots, masking
│   │   ├── safety/             # scope, phases, action gate, request filter, redirect guard
│   │   ├── agent/              # navigator interface; model and scripted navigators
│   │   ├── llm/                # client, budget meter, prices
│   │   ├── checks/             # one module per rule kind
│   │   ├── rules/              # pack loader and schema
│   │   ├── testmode/           # card source, test-card list, attempt record
│   │   └── report/             # model, JSON, HTML, ar/en messages
│   ├── data/test-cards.yaml
│   ├── packs/sa/               # pack.yaml and one file per rule group
│   └── tests/
└── cli/                        # published command; its package.json holds the product name
    ├── src/                    # includes the test mode confirmation
    ├── skill/                  # the one SKILL.md template
    └── tests/
fixtures/demo-store/            # node:http store, bug and trap switches, bundled Arabic font
tests/e2e/                      # demo store verification (free) and verify-ai (paid)
docs/                           # first scan, writing a rule, safety
Dockerfile
.gitattributes                  # LF everywhere
LICENSE
```

**Structure Decision**: Two packages so that the later website, assistant skill and tool server depend
on the engine alone. The demo store is a fixture, not a published package.

## Delivery Order

1. **Thin slice** (US1, with the minimum of US2): command → demo store → model adds to cart → VAT rule
   → `report.json` and `report.html`; scope filter, redirect guard, action gate and budget meter
   already in place; measured cost printed.
2. **Safety** (US2): every trap in [contracts/demo-store.md](contracts/demo-store.md), re-proving the
   experiments with the matching browser.
3. **Rules and developer workflow** (US7 loader, US6): pack format, exit statuses, caps, engine use,
   agent summary, console output without store text, reports written as the run goes.
4. **Checkout, payments, trust** (US3).
5. **Search and product pages** (US4).
6. **Arabic and layout** (US5).
7. **Test mode** (US8), only after step 2 passes, with the typed confirmation in the command.
8. **Agent skill** (US9): template, install command, a demo store scan from each of the four agents.
9. **Release readiness**: paid evaluation and model comparison, real stores with permission, Windows
   run, documentation. Publishing waits for the owner's approval; the tool and the skill ship
   together.

The rule pack loader arrives in a minimal form in step 1, because the VAT rule is already data.

## To Prove Early

- Experiments E1–E6 with Chromium revision 1255, on Linux and Windows.
- The Chromium sandbox inside the container as `pwuser`.
- The Zod 4 output helper in the SDK.
- Snapshot size and cost on a real Arabic store; consider one permitted real-store trial after step 2.
- That the browser starts inside Codex's sandbox once network access is allowed.

## Complexity Tracking

No constitution violations.
