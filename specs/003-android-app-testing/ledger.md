# Ledger: 003 Android app testing

What was built per phase of `tasks.md`, anything that differs from the plan and why, and the named exceptions to the
one-gate rule. Newest last.

## One-gate exceptions

None.

## Phase 1: decisions (2026-12-06)

The owner accepted the recommended answers to the plan's decisions 1, 4 and 5 ("go ahead with your recommended
answers"):

1. Cut-off Arabic text is not applicable on Android in the first release (`arabic.clipped` stays web only and is shown
   as not applicable in every app report). A device-side reader is a later spec.
4. A signed-in test account must hold only test data and no saved card; the report states that the run started signed
   in. Photos show what is on screen.
5. One demo app with run-time switches (FR-060 read as a configuration per planted bug), not one build per bug.

Decisions 2 (principle II wording and size of amendment) and 3 (whether the `android` workflow is a required check)
stay open until landing (tasks T101 and T102).

The six spec changes of `plan.md` were applied to `spec.md` and `checklists/requirements.md` (T003).

Delegation: the owner asked for the implementation to go through `cursor-delegate` with a GLM model and
`claude-delegate` with Haiku. The Cursor account lists no "GLM 5.3 Flash"; `glm-5.2-high` is the nearest GLM model
and is the one used. Delegates edit the working tree and never commit; the orchestrator re-runs every gate and commits.

## Phase 1 and 2, first batch (2026-12-06)

Built: T004, T005 (inline), T006 demo app skeleton, T007 spike recorder, T008 `android` workflow, T011 golden test of
the web path. Differences from the plan, and why:

- **Delegation route.** `claude-delegate`'s relay refused to start (its required shell sandbox needs `bubblewrap` and
  `socat`, which this server lacks and amer cannot install without a password), and `cursor-delegate` with
  `glm-5.2-high` stopped with the account's usage limit (resets 2026-12-17; the account has no "GLM 5.3 Flash"). The
  four tasks were done by Haiku subagents (Agent tool, `model: haiku`) under the session's own permissions, one brief
  per task in the job's tmp folder. The orchestrator read every diff, fixed what it found, and re-ran the gates.
- **Review fixes to the delegates' work.** T006: the Arabic app name said "ميار" (the project is "معيار"); the
  `testTagsAsResourceId` API needs `@OptIn(ExperimentalComposeUiApi::class)`; `activity-compose` 1.10.1 raised to
  1.13.0 (latest stable on Google's Maven). T008: the stats check would have passed a non-zero `orders` count (it
  required the word "attempt"); the recording branch is now pushed after a part-way failure too. T011: the golden used
  only the one committed journey (9 of 15 rules ended "could not test"), so it now uses all six journeys of the pack
  (14 pass, 1 not applicable, 20 steps, 13 photos) and so also pins the contact-form, sort, search and Arabic-page
  verbs that the refactor touches.
- Goldens (`tests/e2e/golden/`) are generated JSON and are excluded from biome; regenerate with
  `UPDATE_GOLDEN=1 npx vitest run tests/e2e/golden-web.test.ts` only when a web change is intended.
- `gate` of this batch (targeted, not the one gate): golden test 3 of 3 runs green, `slice`, `report`, `verbs` and
  `safety-traps` e2e files green (48 tests), recorder self-test 42 of 42, `biome check .` and `tsc -p .` clean.
- **Not verified here (no Android SDK, no emulator):** the Gradle build of the demo app (AGP 9.5.3 with Kotlin 2.4.21
  and the Compose compiler plugin is the main build risk), the recorder against a device, and the workflow itself.
  They are exactly what T009 and T010 check.

**Next for the owner: T009**: push the branch and run the `android` workflow in `record` mode.
