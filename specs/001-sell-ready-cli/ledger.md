# Ledger: sell-ready v1

Proof results, exceptions, walk results and review notes. Newest notes at the bottom of each section.

## Current run

- **Scope** (owner, 2026-12-05): build and stop after T054, delegating to Z.AI GLM 5.3 Flash through
  OpenCode.
- **Implementer**: OpenCode 1.18.25, `zai-coding-plan/glm-5.3-flash` (the provider the owner's
  delegate lanes use).
- **Isolation**: runs in a throwaway `mcr.microsoft.com/playwright:v1.65.2-noble` container that sees
  only the repository, with git history, session notes and agent folders hidden, and only the Z.AI
  Coding Plan credential.
- **Roles**: the implementer edits the working tree; the orchestrator reviews, re-runs the checks on
  the host and commits. T001 and T008 are done by the orchestrator.

## Batches

| Batch | Tasks | State | Commit |
|---|---|---|---|
| 0 | T001 | done (orchestrator) | `8d35cfc` |
| 1 | T002–T006 | done, reviewed | see git log "build: workspace" |
| 2a | T008 | done (orchestrator) | see git log "sandbox" |
| 2b | T007, T009 | done, reviewed | `5e28277` |
| 3 | T010–T017 | done, reviewed, 3 fixes by the orchestrator | see git log "core types" |

## Review notes

- **Batch 1**: every file read; typecheck, lint and test re-run on the host (Node 22.22) after
  `npm ci`. Lockfile resolves only from registry.npmjs.org. Non-MIT-family licences: `lightningcss`
  (MPL-2.0, development only, through vitest) and `fast-sha256` (Unlicense). The orchestrator added
  `license` and `engines` fields to the packages. TypeScript 7 needs `"types": ["node"]`.
- **T008 sandbox**: on this server the browser sandbox works only in the container, as `pwuser` with
  `docker/seccomp_profile.json`; it fails on the bare host and with Docker's default seccomp. No
  owner decision needed: run real scans on this server through the container.
- **Batch 2b**: proofs read line by line; checks re-run on the host (15 tests pass). The implementer
  had reformatted `docker/seccomp_profile.json` to satisfy lint; the orchestrator restored the
  upstream bytes and excluded the file from lint instead. The T008 commit had not been linted.
- **Order change**: T038 (harness) calls `scan`, which T051 builds, so it moves to the last batch
  with T042 and T050–T054.
- **Batch 3**: options, report model, rule schema, loader, verdict, errors, events, pack and registry
  read; checks re-run on the host (66 tests pass). Fixed by the orchestrator, each with a failing
  test first: a store address with a user name or password was accepted (it would have reached the
  report); a pack with no enabled rule loaded, and a scan would have said Ready having checked
  nothing; YAML aliases were not resolved. Left open: a warning event's `code` is free text, and a
  check module that throws is not caught by the registry (the scan runner, T051, must handle it).

## Proof results

- **T007** (`tests/e2e/proofs/browser-assumptions.test.ts`, 2026-12-05): E1–E6 and the WebSocket
  probes all behave as recorded in the research evidence table, on Chromium 159.0.8154.6 (headless
  shell revision 1255). Details and implementation notes in `research.md`, evidence section.
- **T009** (`packages/engine/tests/zod-helper.test.ts`, 2026-12-05): `zodOutputFormat` from
  `@anthropic-ai/sdk/helpers/zod` 1.17.0 accepts a top-level `zod` 4.6.7 schema and builds a
  `json_schema` output format; `parse` validates model content locally. No request sent and no
  `z.toJSONSchema` replacement needed. The "to confirm" item of R3 is settled.

## Needs the owner's eyes

- Commits use this machine's git identity. Check it is the address you want in a public history before
  the repository is pushed (T169).
