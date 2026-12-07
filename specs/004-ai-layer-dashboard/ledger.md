# Ledger: Optional AI layer and screen map dashboard

What is built per phase, what differs from the plan and why, the owner's decisions, and the named exceptions to the
one-gate rule. Tasks are in `tasks.md`.

## Built

| Phase | State |
|---|---|
| 1 Setup, decisions, spike | T001 to T004 done (2026-12-07; the owner approved the wording "as recommended" and T004 applied it as constitution 4.0.0). T005 to T011 not started. |
| 2 to 12 | not started |

## Owner decisions, 2026-12-07 (T002)

| # | Question | Answer |
|---|---|---|
| 1 | Version of the constitution amendment | **MAJOR 4.0.0.** The owner reads the extension of Principle II (pictures may go to a model the developer names) as a change to Principle II. The wording of `research.md` section 12 still needs the owner's approval before T004 edits the constitution. |
| 2 | `meyar-rules/` overlay in the rule loader | **Accepted.** The check half of User Story 5 stays (T082 to T091). |
| 3 | Web persona text size | **Approximated by whole-page zoom**, not refused. |
| 3a | How the zoom is done | **Android's factors** (small 0.85, normal 1.0, large 1.15, largest 1.3), read back from the page, labelled "approximated by zoom" in the report. A real browser setting replaces it if the spike (T008) shows one works. |
| 4 | The five spec changes | **Approved** and applied to `spec.md` (T003); change 3 as in 3 and 3a. |
| 5 | Consent to send pictures to a hosted model | **Naming the model in the project settings and starting the command is the consent**, as designed. No extra flag. |
| 6 | First model for the owner's walk | **Both, local first** (T119), then a hosted one (T120, no longer optional). The documentation names only models the owner tried. |
| 7 | Commit the design files | **Commit and push the branch** `004-ai-layer-dashboard` (not `main`). |

## Changes to the spec (T003)

| Change | Where | Result |
|---|---|---|
| 1 | Story 1, FR-004, FR-067, edge case "staging data" | The layer reads the plain screen pictures a run now saves, as well as the evidence photos; a picture taken after a contact detail was typed is flagged and never sent. |
| 2 | FR-040, Story 6 | Text direction is not a persona condition; it follows the language. |
| 3 | FR-041, Story 6 (new scenario 4), Assumptions | Web text size approximated by zoom and labelled (differs from the plan's "refused until proven"; the owner's answer wins). |
| 4 | FR-051, new FR-054, Assumptions | Project rules in `meyar-rules/`, loaded after the pack's, approved like journeys. |
| 5 | FR-030 | An analysis sends element ids, types and page names, not the labels a map finds an element by. |
| - | FR-070, FR-074, clarifications | Version is MAJOR 4.0.0; FR-074 says "amended", no longer "extended, not weakened". |

## Differs from the plan, and why

- The boundary test of the plan said `fetch` appears only in `src/ai/client/`. The engine already has one in
  `src/static/fetch.ts`, so the rule now names that file as allowed and forbids `src/ai/` from importing `static/` and
  `mcp/`. The "no model request" proof records every outgoing request instead of replacing `fetch` with a function that
  throws, because the engine's own static fetch must keep working (found while writing `tasks.md`).
- `src/mcp/` and `src/dashboard/` read findings through `report/read.ts`; they do not import `src/ai/`.
- The zoom approximation (above) replaces "refused until proven" for web text size. A zoom also scales images and fixed
  boxes, so a layout finding under it is not the same as under a real text-size setting; the report says so.

## Exceptions to the one-gate rule

None.
