# Ledger: Optional AI layer and screen map dashboard

What is built per phase, what differs from the plan and why, the owner's decisions, and the named exceptions to the
one-gate rule. Tasks are in `tasks.md`.

## Built

| Phase | State |
|---|---|
| 1 Setup, decisions, spike | T001 to T008 done (2026-12-07; the owner approved the wording "as recommended" and T004 applied it as constitution 4.0.0; spikes U1, U3 and U5 are in `spike.md`). T009 to T011 (Android recording) deferred to the Android phase, batched with T048 and T049. |
| 2 Path record, plain pictures, advisory block | T012 to T025 done on the web and the fake device; T026 (emulator proof) waits for the Android phase. T027 below. |
| 2 to 12 | not started |

## Owner decisions, 2026-12-07 (T002)

| # | Question | Answer |
|---|---|---|
| 1 | Version of the constitution amendment | **MAJOR 4.0.0.** The owner reads the extension of Principle II (pictures may go to a model the developer names) as a change to Principle II. The wording of `research.md` section 12 still needs the owner's approval before T004 edits the constitution. |
| 2 | `meyar-rules/` overlay in the rule loader | **Accepted.** The check half of User Story 5 stays (T082 to T091). |
| 3 | Web persona text size | **Approximated by whole-page zoom**, not refused. |
| 3a | How the zoom is done | **Android's factors** (small 0.85, normal 1.0, large 1.15, largest 1.3), read back from the page, labelled "approximated by zoom" in the report. A real browser setting replaces it if the spike (T008) shows one works. **T008 showed one works (2026-12-07), so 3a is superseded by item 3b.** |
| 3b | The real setting (result of T008, applied under 3a's own condition) | The browser's default text size, set at launch with `--blink-settings=defaultFontSize=N`, N = 14, 16, 18, 21 (Android's factors rounded to whole pixels). Read back with a `medium` probe; the report states the pixels and that fixed-pixel text does not follow it. No zoom. |
| 4 | The five spec changes | **Approved** and applied to `spec.md` (T003); change 3 as in 3 and 3a. |
| 5 | Consent to send pictures to a hosted model | **Naming the model in the project settings and starting the command is the consent**, as designed. No extra flag. |
| 6 | First model for the owner's walk | **Both, local first** (T119), then a hosted one (T120, no longer optional). The documentation names only models the owner tried. |
| 7 | Commit the design files | **Commit and push the branch** `004-ai-layer-dashboard` (not `main`). |

## Changes to the spec (T003)

| Change | Where | Result |
|---|---|---|
| 1 | Story 1, FR-004, FR-067, edge case "staging data" | The layer reads the plain screen pictures a run now saves, as well as the evidence photos; a picture taken after a contact detail was typed is flagged and never sent. |
| 2 | FR-040, Story 6 | Text direction is not a persona condition; it follows the language. |
| 3 | FR-041, Story 6 (new scenario 4), Assumptions | Web text size: the owner's zoom answer was conditional on no real setting working; one does (T008), so the real setting is used and labelled (differs from the plan's "refused until proven"). |
| 4 | FR-051, new FR-054, Assumptions | Project rules in `meyar-rules/`, loaded after the pack's, approved like journeys. |
| 5 | FR-030 | An analysis sends element ids, types and page names, not the labels a map finds an element by. |
| - | FR-070, FR-074, clarifications | Version is MAJOR 4.0.0; FR-074 says "amended", no longer "extended, not weakened". |

## Differs from the plan, and why

- The boundary test of the plan said `fetch` appears only in `src/ai/client/`. The engine already has one in
  `src/static/fetch.ts`, so the rule now names that file as allowed and forbids `src/ai/` from importing `static/` and
  `mcp/`. The "no model request" proof records every outgoing request instead of replacing `fetch` with a function that
  throws, because the engine's own static fetch must keep working (found while writing `tasks.md`).
- `src/mcp/` and `src/dashboard/` read findings through `report/read.ts`; they do not import `src/ai/`.
- The seam gained `screenPicture(saver)` (a plain picture of the screen, with no outline) next to `pressPoint`, because the
  existing `photo` outlines an element. On the web it is the whole page when the document is at most 8000 px high, else
  the viewport only (press positions are then relative to the viewport or null).
- The plain screen pictures are saved as `evidence/screen-N.jpg|png` with their own counter, so the evidence photos keep
  the names `screenshot-N.jpg` they always had and the web goldens stay byte-identical.
- T009 to T011 (record the night-mode readings and a plain capture on the emulator) move to the Android phase with T048
  and T049; nothing in Phase 2 to 4 needs them (the fake device covers the routine suite).
- T013's Android case is in its own file, `packages/checks/tests/android-press-point.test.ts`.
- The Messages adapter sends `Authorization: Bearer`, not `x-api-key` (U5, `spike.md`).
- The web text size is a real browser setting (3b), not the zoom of 3a, and replaces "refused until proven". Only text that
  follows the browser's default size changes, which is what the same setting does for a shopper; the report says so.

## Exceptions to the one-gate rule

None.
