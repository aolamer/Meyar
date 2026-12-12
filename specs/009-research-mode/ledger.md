# Ledger: Research mode (spec 009)

The record of this build. Written by the orchestrator. Dates are UTC.

## Decisions

- **2026-12-11, owner** (spec clarifications): hosts of the same registered domain are followed automatically; pictures of a
  third party's pages are kept only if the user asks; the confirmation is given once per site and remembered.
- **2026-12-11, owner**: "apply the constitution amendment". Constitution **10.0.0** applied (commit `b33ed06`).
- **Proposed by the plan, the owner may strike or change it**: the confirmation lapses after 30 days (T002).
- **2026-12-12, taken at the analysis ("fix all of them"), the owner may change them**:
  - I1: the visit announces itself. The browser's own user agent gets ` Meyar/<version>` appended; no option changes it.
  - A1: the confirmation binds the site's registrable domain (a shared platform domain counted as a suffix), not the exact host.
- **Build delegation, 2026-12-12, owner** ("using /opencode z.ai glm 5.3 flash and /agy-delegate"): implementers are
  `zai/glm-5.3-flash` through opencode (the Z.AI API credential) and Antigravity (`agy`, its own default model). The
  orchestrator reviews every diff, re-runs every targeted test and commits. Delegates never commit.

## Gates

- **G1** (10.0.1, the stories): OPEN. Waits for the owner (T002). Proposed text below. Phase 6 (T040 to T049) is neither started
  nor committed until it is approved.
- **G2** (Arabic wording read by a native reader): OPEN. Owner task T056.

### Proposed amendment 10.0.1 (PATCH; for the owner's approval, not applied)

In Principle II's AI-layer bullet: "...only the pictures a run or an exploration saved, taken before any contact detail was
typed..." becomes "...only the pictures a run, an exploration or a research visit saved, taken before any contact detail was
typed...". In Principle IV's AI-layer bullet: "...MUST work only on files a run or an exploration already wrote..." becomes
"...MUST work only on files a run, an exploration or a research visit already wrote...". No other word changes. Precedent:
8.0.1 did the same for explorations.

## Risks carried from the plan

- **R1**: DNS rebinding between the check and the connection. Mitigation: every host checked, `serverAddr` checked after each
  response, every non-GET refused. Left: blind GETs in a narrow window. An egress proxy would close it (T058).
- **R2**: an agent with shell access as the user can read the confirmation key and forge a record. No code check can stop it;
  the docs say so. On Windows the 0600 mode cannot be enforced.
- **R3**: refusing every non-GET means a site that reads its catalogue by POST maps partly. Measured by the first walk (T057).

## Base

- Branch `009-research-mode`, planned from `main` at `c6876ff`. Release `v0.2.0` is to be tagged on `c6876ff`.
- Landing (T055) waits for the first publish of `0.2.0`, or for the owner saying "land now".

## Tasks

(One line per task as it closes: the commit, the targeted tests, and who built it.)

- T001, T003, T004: `692d077`, orchestrator.
- T005: the guards seam in `explore/look.ts` (`LookGuards`: `admit`, `botWallLimit`), orchestrator. Targeted: `tests/research-guards-seam.test.ts` (5) and `tests/explore*` (19 files, 223 tests) pass, typecheck clean, the explorer passes no guards.
- T010: `research/text.ts` and `tests/research-text.test.ts` (6 tests), orchestrator (the Arabic is a draft for G2).

## Gate

(Counts and run ids at T053 and T054.)

## Landing

(The range, at T055.)

## Walks

(Owner walks T057, T058.)
