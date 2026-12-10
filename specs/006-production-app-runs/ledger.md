# Ledger: spec 006, runs of a mobile app against production

| # | Question | Decision |
|---|---|---|
| 1 | Why is a mobile app refused on a production backend, and may it be allowed? (asked 2026-12-08, "why not prod? one objective is to qa websites and application after deployments") | The refusal was a design default of specs 003 and 005 (FR-004), because Meyar cannot see or limit an app's traffic; the web may already run on a live store. **It may be allowed, as the developer's preference in the setup interview.** |
| 2 | What may a run do on a production backend? | **Two levels**, offered by the interview: read-only and full. |
| 3 | Where do the choice and the safety checks live? | **The interview saves the choice; every production run also needs `--confirm-production`.** |
| 4 | What is the interview's default? | **None**: the developer must choose (test, read_only or full). |
| 5 | Which platforms? | **Android and iOS together.** |
| 6 | Approve the amendment as drafted, with constitution 8.0.0? (open points of the draft: the flag can only lower the level; one `apps.production` for both platforms; the flag alone is the per-run consent) | **Approved as drafted, 2026-12-08**, and "build using /opencode-delegate z.ai glm 5.3 flash". |

## How it was built (2026-12-08)

- T002 to T007 were written by GLM 5.3 flash through opencode (`zai-coding-plan/glm-5.3-flash`), each in its own worktree; T003, T004 and T005 ran in parallel after T002, T006 and T007 in parallel after them. The orchestrator wrote T001 and every brief, read every diff, re-ran the delegate's gates itself, and committed.
- T002 took a second round: the delegate had edited about twenty existing tests and both e2e helpers only to add three optional fields to a backend, and had moved Android's "backend missing" error from the preflight into the resolver (which would have broken `inspect` and `map-check` with no backend). Both were sent back; no existing test is edited by this spec.
- The two production flags are absent (not `false` / `null`) from the arguments of a run that does not give them, so the existing parser tests and every non-production run's arguments are unchanged.
- The contract was corrected once while building: a bad `--apps` word is refused with `--apps takes test, read_only or full.` (the form of `--production-scope`), not with the interview's own stop text.
- T006 found one stale sentence in the plugin's check skill reference (it said the developer keeps the build off production); reworded without naming the flag or the config key, which the boundary test forbids a skill to carry.
- Spec 005 reported a Windows flake in spec 004's `cli-dashboard.test.ts` (a fixed 20 ms wait for the SIGINT handler); fixed here with a poll (69e6f6b), because it is a spec 004 test and the fix is three lines.

## Exceptions to the one-gate rule

None named. One departure from "targeted tests only": to review each delegate's diff I ran `tsc`, `biome` and the whole `packages/checks` suite (a few minutes each) in its worktree before committing. That is wider than the targeted tests the rule asks for; no deploy, merge, push to `main` or release happened before the one gate below.

## The one gate and the landing (2026-12-08)

- **Gate** on `cdcc3ad`, run once by the orchestrator after the last agent task: `npm run typecheck` exit 0, `npx biome check .` exit 0
  (617 files), `npm test` exit 0 (220 files passed and 1 skipped; 4567 tests passed and 19 skipped).
- **CI** run 48087368299 on `cdcc3ad`: ubuntu green, **windows red** in the new `production-boundary.test.ts` (it named its folders
  with `\` on Windows and matched `/`). Fixed in `d877c44` (a test-only change, outside the Android and iOS path filters);
  CI run 48091358960 on `d877c44`: green on both.
- **Android emulator proof** run 48087368209 on `cdcc3ad` (quick, every file in `tests/e2e/android`, so `production.test.ts` too): green.
  On the emulator, the demo store declared as production: read-only `sort-by-price` ran; read-only `product-to-checkout` was refused before
  anything ran; `full` ran it; the store saw no order and no payment attempt in all three.
- **iOS Simulator proof** run 48087368215 on `cdcc3ad`: leg (a), the required check, green (15:34 to 17:20). Leg (b), the optional
  Xcode 27 leg (`continue-on-error`), got no runner and was cancelled after 38 minutes in the queue, which made the run's own
  conclusion "failure"; on main's last green run (48054016434) leg (b) failed and was tolerated the same way. Not a code result.
- **Landing**: `main` fast-forwarded to this branch (main had not moved since `d5bbc61`), one push, under the owner's standing
  authorization of 2026-08-11. No release, no publication: `meyar@0.2.0` remains the owner's (spec 004 T126).
