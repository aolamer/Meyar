# Tasks: runs of a mobile app against production (spec 006, amendment to specs 003 and 005)

Rules of this build (owner, 2026-11-22 and 2026-12-08): the code is delegated to GLM 5.3 flash through opencode
(`zai-coding-plan/glm-5.3-flash`); each task closes on its targeted tests; there is no full gate, no merge into or push to `main`
and no deploy until every task an agent can do is built; then ONE gate, ONE landing.

- [X] T001 (2026-12-08, orchestrator) The constitution at 8.0.0 (Principle II, the Sync Impact Report, the footer), the notes under FR-004 of specs 003 and 005, the Android data model, this folder: `amendment.md`, `contracts/production-runs.md`, `tasks.md`, `ledger.md`.
- [X] T002 (GLM) The foundation: `config/schema.ts` (`confirmed_production`, `apps`), `cli/backend.ts` (`resolveBackend`, refusals R1 to R5), the two flags in `cli/args.ts` and `cli/main.ts`, the run options and records (`run/android.ts`, `run/ios.ts`, `run/types.ts`, `ios/device.ts`), and their tests. Contract sections 1 to 4.
- [X] T003 (GLM, after T002) The read-only refusal: a journey with `add_to_cart`, `checkout` or `fill_contact` is refused before any run at the read-only level (`run/scenario.ts`, `run/run.ts`), and its tests. Contract section 5.
- [X] T004 (GLM, after T002) What a production run says: `report/text.ts`, `report/android.ts`, `report/html.ts`, `cli/format.ts`, the dashboard label, the report reader, in Arabic and English, and their tests. Contract section 6.
- [X] T005 (GLM, after T002) The interview: the `apps` question, `--apps`, `detect.ts`, `MAX_QUESTIONS` 9, the written `apps.production`, and their tests. Contract section 7.
- [X] T006 (GLM, after T003 to T005) The documents: README, `docs/android.md`, `docs/ios.md`, `docs/dashboard.md`, CHANGELOG, the option tables the docs test reads, the Arabic sheet (a new section, rows for the new words).
- [X] T007 (GLM, a fresh session, after T006) The proofs: every refusal and acceptance over both platforms, the read-only refusal for each of the three steps, the interview, the report words for the three kinds in both languages, `report.json` old and new, a scan that no skill, MCP tool or agent surface passes `--confirm-production` or sets `apps.production`, and a run of the demo app against the demo backend declared as production (read-only and full) where an emulator or Simulator exists (CI proofs).
- [X] T008 (orchestrator) ONE gate, the push, `CI`, the Android proof, then the landing into `main`, and Spec 005 told.
- [ ] T009 OWNER TASK Mark the new Arabic rows of the Arabic sheet (`specs/004-ai-layer-dashboard/arabic-review.md`, section H) before publishing a release that contains this.
- [ ] T010 OWNER TASK Walk one production run of an app with a test account of your own, at the read-only level first, and read what the report says.
