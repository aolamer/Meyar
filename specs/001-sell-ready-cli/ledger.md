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

## Review notes

- **Batch 1**: every file read; typecheck, lint and test re-run on the host (Node 22.22) after
  `npm ci`. Lockfile resolves only from registry.npmjs.org. Non-MIT-family licences: `lightningcss`
  (MPL-2.0, development only, through vitest) and `fast-sha256` (Unlicense). The orchestrator added
  `license` and `engines` fields to the packages. TypeScript 7 needs `"types": ["node"]`.
- **T008 sandbox**: on this server the browser sandbox works only in the container, as `pwuser` with
  `docker/seccomp_profile.json`; it fails on the bare host and with Docker's default seccomp. No
  owner decision needed: run real scans on this server through the container.

## Needs the owner's eyes

- Commits use this machine's git identity. Check it is the address you want in a public history before
  the repository is pushed (T169).
