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
