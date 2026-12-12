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

- T006, T007 (address policy), T008, T009 (confirmation), T013 (robots), T016 (schema): built by opencode, `zai-coding-plan/glm-5.3-flash`.
  Reviewed and re-run by the orchestrator: 7 research test files, 122 tests. The orchestrator added NAT64, 6to4 and Teredo handling to
  the policy after review (an IPv6 form that carries an IPv4 address was judged public).
  - T013 was built as `createRobotsKeeper(options)` (`allows(address)`, `hosts()`), not `robotsForHost(...)` as tasks.md first named it.
  - A conflict the delegate found: `.test` is not a listed TLD, so `shop.example.test` and `other.example.test` share the registrable
    domain `example.test`. The fixture host for another domain is now `elsewhere.test`; the shared-platform pair is `a.myshopify.com` and
    `b.myshopify.com` (names only ever resolved by the test browser's host-resolver rule).
- Delegation, 2026-12-12: `zai/glm-5.3-flash` answered 401 ("authentication failed") for the pay-as-you-go Z.AI key, so the same model
  on the Z.AI coding plan (`zai-coding-plan/glm-5.3-flash`) was used after a one-word probe. Antigravity (`agy`) was tried on a brief
  and in a no-shell variant: headless it is denied `command` and then `write_file`, and the only fix is
  `--dangerously-skip-permissions`, which the owner has not approved; agy did no work. Its share went to opencode.

- T011 (folder), T014 (pictures), T015 (reach): built by opencode (`zai-coding-plan/glm-5.3-flash`); T012 (request filter) and T017
  (the foreign demo store) likewise. Reviewed by the orchestrator, who re-ran 550 tests in 42 files (research, request-filter,
  browser-signals, explorer, demo store), lint and the full `npm run typecheck`: all pass. The existing request-filter and
  browser-signals tests have the same counts before and after (23).
  - T012 was built as a `guard` hook on `safety/request-filter.ts` (`RequestGuard`, absent = unchanged; checked also for the beacons a
    page sends while it is left, and for every redirect hop) plus `research/filter.ts` (`createResearchGuard`: reads only, public hosts
    only, no WebSockets, first-party GET calls recorded as `own_calls`), not an `installResearchFilter` as tasks.md first named it.
  - T015: ties between pages at the same distance go to the page opened first (the delegate pinned it with a test); research.md 10 reworded.
  - T017: `fixtures/demo-store/src/foreign.ts`, option `foreign: { robots }`, 26 tests; the default store is unchanged (116 tests before, 116 after).

- T024 (the visit), T025 (the report files): built by opencode (`zai-coding-plan/glm-5.3-flash`) with the plumbing in
  `browser/session.ts` (`guard`, `userAgentSuffix`, `launchArgs`, all optional; 85 tests of the session's users before and after: identical).
  Reviewed and re-run by the orchestrator (505 tests in 42 files, lint, typecheck). The orchestrator added the sentence "do not commit or
  publish what the visit writes" to the report's duty section and `text.ts` (the writer found it missing).
  - Decisions to know: `ResearchDeps` also carries the loaded `pack` and a `load` seam for robots; a redirect that lands on another host
    has that host's robots checked (an unreadable file is a `robots_unreadable` wall); a 429 or 503 is a `site_refused` wall and closes that
    host for the rest of the visit (T038 owns its full proof); refusal codes: unreadable start robots = `robots_closes_start`, a Disallow on
    the start = `site_refused`. The summary has four of the contract's five lines: the command prints the `Report:` path line.

- T026 (the command), T027 (`meyar run` in a research-mode project): built by opencode (`zai-coding-plan/glm-5.3-flash`); reviewed and re-run by
  the orchestrator (cli, docs, surfaces and research tests: 782, with the 3 below; lint and typecheck clean once the stray `meyar-report/` was removed).
  - Decisions to know: a visit with no valid confirmation REFUSES and names `meyar research confirm <address>` (the contract's inline confirmation in a
    terminal is not built: the command never writes a confirmation, and one path to it is simpler to prove; reopen if wanted); exit 2 also for
    `nothing_opened` and a start-page `site_refused` (the contract's table), 0 for every other end; `--stories` parses and does nothing until gate G1 (T044);
    outside a project the single bundled pack is loaded for the page words.
  - Known and not ours: `cli-ios-tools` (2 tests) and `cli-android-tools` (1) time out at the 5 s default on this machine, on the base commit
    `c6876ff` too; they pass with `--testTimeout 60000`. CI runs them green. A `meyar-report/` folder appears in the repo root after the cli tests (the
    old finding, still open) and breaks `biome check .` until removed.

## Gate

(Counts and run ids at T053 and T054.)

## Landing

(The range, at T055.)

## Walks

(Owner walks T057, T058.)
