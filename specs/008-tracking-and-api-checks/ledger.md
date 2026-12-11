# Ledger: spec 008, tracking and API checks

Branch `008-tracking-and-api-checks`, from `main` at `b64ecb4`. The record of this build: decisions, who built each
task, the one gate, the one landing and the walks.

## Decisions

- **Owner, 2026-12-10**:
  1. Tracking requests are recorded and then blocked by default on a live store.
  2. A journey may accept the cookie-consent banner.
  3. App debug logs are readable, after a constitution amendment.
- **Gap analysis, 2026-12-10**: "watch, never call". Meyar records the calls the store's own pages make and never
  calls an API itself. The owner did not change it.
- **Plan, 2026-12-11, spec changes P1 to P4** (plan.md, "Spec changes this plan needs"):
  - P1: a request belongs to the visit of the document that sent it, so an unload beacon counts for the step that
    opened its page.
  - P2: named calls live in a `calls` part of the web map.
  - P3: the "made-up address" is the demo store's tracking sink, which counts.
  - P4: the commands are `meyar tracking check` and `meyar tracking propose`.
- **Analysis, 2026-12-11**: C1, C2, H1 to H3, M1 to M6 and L1 to L4 fixed in the documents (plan.md, "Changes from
  the analysis"; commit `e1f8b21`).
- **Amendment level**: MAJOR 9.0.0 (research 14). Governance makes any weakening of Principle II MAJOR, and reading an
  app's debug log goes beyond "press and read only that app's own screens".
- **Open for the owner, outside this spec**: `report.json` already carries store addresses in `blockedNavigations`.
  Whether they move to `signals.json` too (research 18).

### Vendor facts (research 2 to 5 and 12, read 2026-12-11)

Most wire formats are reverse-engineered ([R], chiefly Omnibug's parsers), because Google, Meta, TikTok and Snap do not
document their browser hits. Every parser ignores unknown fields, and an unreadable request gives "could not test".
UNVERIFIED, to be settled by walks W1 and W2:

- GA4: custom item fields `k0`/`v0` (ignored); whether gtag retries a blocked hit.
- Meta: `fbp`, `fbc` and `udff[...]` placement (treated as identifying).
- TikTok: where the hashed identity fields sit (identifying by path in the pack).
- Snap: the current body format (a miss is "unreadable").
- Consent: Cookiebot's selector; the Arabic banner labels.
- Firebase (apps): the item bundle contents; whether `debug.firebase.analytics.app` works on a release build; how items
  appear in the iOS log; the emulator image's default properties (the restore makes it moot).

## Tasks

| Task | Builder | Commit | Targeted checks |
|---|---|---|---|
| T001 | orchestrator | `5c501d7` | ledger written |
| T006, `signals/types.ts` | orchestrator | `5c501d7` | `signals-identifying.test.ts` 5/5; typecheck; biome |
| T016 | Haiku subagent | cherry-picked | demo-store tests 91/91; tsc ×3; biome. Not yet wired into e2e files (T017 onward) |
| T014 | Haiku subagent | cherry-picked | config-tracking and neighbours 156/156; audit refusal wording is new (contract names only live) |
| T004, T005 | Haiku subagent; orchestrator fixed the matcher to compare host with port | cherry-picked | endpoints, pack-bundled, pack-load, pack-overlay, cli-pack 67/67 |
| T003 | Haiku subagent; orchestrator moved the AI proposer and the reference test to `RULE_MEASURES` and documented the new reasons and the `signal` type | cherry-picked, then follow-up | agent-surfaces, ai-*, measure, pack-schema 714/714; unit suite 4884, 1 expectation updated (cli-android run args) |
| T002 | OWNER | | waiting: approve, change or refuse amendment 9.0.0 (research 14) |

### Builders

amer asked (2026-12-11) for OpenCode with Z.AI GLM 5.3 Flash, Antigravity and Claude Haiku. `/claude-delegate` cannot run
on this server (it needs `bwrap` and `socat`), so Haiku runs as Agent-tool subagents. Antigravity runs headless with
`--dangerously-skip-permissions`, approved by amer on 2026-12-11, in its own worktree. Every builder works in its own
git worktree; the orchestrator reviews, re-runs the targeted checks and commits.

## Gate

Not run. One gate, T051, when every agent task is built.

## Landing

Not landed. One landing, T052.

## Walks

W1 (matgrk web, T054) and W2 (an iBrand app, T055): not run.
