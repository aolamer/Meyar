# Ledger: Optional AI layer and screen map dashboard

What is built per phase, what differs from the plan and why, the owner's decisions, and the named exceptions to the
one-gate rule. Tasks are in `tasks.md`.

## Built

| Phase | State |
|---|---|
| 1 Setup, decisions, spike | T001 to T008 done (2026-12-07; the owner approved the wording "as recommended" and T004 applied it as constitution 4.0.0; spikes U1, U3 and U5 are in `spike.md`). T009 to T011 (Android recording) deferred to the Android phase, batched with T048 and T049. |
| 2 Path record, plain pictures, advisory block | T012 to T026 done: the web and the fake device, and the emulator proof of the Android path record (run 47799349562). T027 below. |
| 3 Review pipeline and commands (web) | T028 to T038, T040 to T047 done (2026-12-07): the settings, the two adapters, the cleaning, the stand-ins, the disclosure, the findings file and the advisory block, `reviewReport`, `meyar ai review` and `meyar ai dismiss`, the planted visual problems in the demo store. Waiting: T039 (the recorded web cases need a real model and `MEYAR_RECORD_AI_CASES`), T048 and T049 (Android, with T009 to T011 and T026), T050 (story check; web halves checked, see below). |
| 4 Hostile model, no way in (web) | T051 to T058 done: `ai-hostile`, `contact-guard`, `run-has-no-ai-option`, `agent-tools`, the e2e hostile and no-model-request proofs, `meyar_ai_status`. T059 (Android) waits for the Android phase; T060 (story check) as T050. |
| 5 Dashboard (web) | T061 to T069 and T071 done (2026-12-07): the runs and the shapes the API returns, the layout (card order, the line of each run, the heat, the colours), the server and its defences, `meyar dashboard`, the page. T070 waits for the Android report folders (T049); the web half is `tests/e2e/dashboard.test.ts` (real runs of the demo store, Chromium). T072 below. |
| 6 US5 regression check, 7 US6 personas, 8 `ai measure` | Built on the web and the fake device (2026-12-07): `ai regress`, `meyar rules approve`, `meyar personas approve`, `meyar run --persona` (web sets the browser's default text size and reads it back; Android reads the emulator and compares, never sets), the persona sentence in every report, `meyar ai measure`. T100 passed on the emulator (run 47799349562). T090 is built and green on the emulator job (third round, below); T039 is built with authored answers (decision 10). |
| 9 Polish | T105 to T111 and T113 done; T112 walked by hand on the web (sections 2 to 8 and 10, see below); section 9 of the quickstart is the emulator job, green in run 47847909011. |
| Third round (2026-12-07) | T039, T048, T049, T050, T059, T060, T070, T090 and T125 (release 0.2.0 prepared) done; see "Third round" below. |
| 10 to 12 | T114 the gate: run (see "The gate" below). T115 to T118 done: `main` is at the branch head (see "The landing" below). The owner's walks T119 to T124 and T126 remain: see "Third round". |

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

## Owner decisions, second round, 2026-12-07 (after the gate)

Asked by interview when the gate and the first CI were green.

| # | Question | Answer |
|---|---|---|
| 8 | Principle II says the layer MUST NOT send "keys"; a hosted model needs the developer's own key | **Amend the wording.** Constitution **4.0.1** (PATCH: it clarifies, the behaviour is unchanged): "the one key it sends is the developer's own key for the model they named, as the credential of that host only, never in a body, a log, a report or a result". Governance could count an exception to a Principle II prohibition as weakening II (MAJOR); the owner may say so, and the number would be 5.0.0. |
| 9 | Send each distinct picture once? | **No.** One request for each picture, as designed (FR-004, SC-004). The 17% repeated bytes stay, and the disclosure still lists every picture sent. |
| 10 | Who produces the answers of the recorded cases (T039, T049) | **Hand-written answers, labelled "authored".** The pictures are recorded from the demo; the answers are written from `expected.json`. The documents no longer say "recorded answers"; `ai measure` on these cases does not describe any model unless the owner runs it with theirs (T124). |
| 11 | Release after the merge | **Prepare it, the owner publishes.** The version bump and the release notes are committed on the branch before the merge, so `main` receives them by the same fast-forward; nothing is published. |
| 12 | Order of the work | **Build the Android visual switches, then merge into `main`** (the owner's confirmation of T118, given on the condition that the gate and CI are green again on the final head). |

## Owner decisions, third round, 2026-12-07 (interview after the landing)

Asked by interview for the open items, after `main` was at `331c585`.

| # | Question | Answer |
|---|---|---|
| 13 | Does the 4.0.1 wording about keys count as weakening Principle II? | **Yes: MAJOR 5.0.0.** The wording is unchanged, only the number. The Spec 005 session numbers its iOS amendment 6.0.0 instead of 5.0.0 (told by message). |
| 14 | When is `meyar@0.2.0` published? | **Now**, by the owner. Because 17 and 18 below change code, the publish waits for their landing, so that the published version is the one on `main`. |
| 15 | Who runs the walks with a real model (T119, T121, T124; T120 hosted, T122 Windows)? | **The Mac agent**, from a brief (`walks-brief.md`); it stops before any request to a hosted model and before printing or storing any key. Results come back to this session and are recorded in this ledger. |
| 16 | How is the Arabic reviewed (T123)? | **One sheet of all the new strings** (`arabic-review.md`); the owner marks each; corrections applied in one commit. |
| 17 | `ai suggest` on Android: build or leave out? | **Build it now.** |
| 18 | The `long-cart` flake: leave, harden or mark flaky? | **Harden the engine now.** |
| 19 | The six `ci/android-proof-log-*` branches | **Delete them.** |

## Owner decisions, fourth round, 2026-12-07 (interview after the second landing, `main` at `e64f9a4`)

| # | Question | Answer |
|---|---|---|
| 20 | When does the brief for the Mac agent go out? | **When the Spec 005 session is idle**: the only live Mac session is the one running the iOS proofs, so it is not interrupted. The brief is not sent yet. |
| 21 | Is `meyar@0.1.0` on npm? | **No: 0.2.0 is the first published version.** `CHANGELOG.md` and `README.md` say so; the old step "publish `meyar@0.1.0`" in `docs/pivot/ledger.md` carries a note. The rule pack `sa-commerce` stays at 0.1.0 (its own number). |
| 22 | Which owner walks gate the release of 0.2.0? | **Neither T120 (hosted model) nor T122 (Windows).** The release waits for the Arabic review (T123) only; T120 and T122 stay open in `tasks.md`. |
| 23 | Which cleanups now? | **Delete the eleven old `ci/android-proof-log-*` branches** of spec 003 (done) and **harden the `request-filter` WebSocket test** (see "Fourth round" below). Not chosen: three more Android quick proofs for `long-cart`. |
| 24 | Could the model be an agent (Meyar run as a skill inside an agent), with no API key and no local model? (asked 2026-12-08, after the walks found no local model on the Mac) | **Keep the local model as an option, and draft "agent as the model" as a spec amendment.** Drafted as `amendment-a1-agent-as-model.md`; not part of `spec.md`, not built, awaits the owner's decisions A1-1 to A1-6. |
| 25 | Build amendment A1 (the agent as the model)? (asked 2026-12-08: "build the amendment with opencode glm 5.3 flash and claude haiku, no gate until all built") | **Yes, build it all, with no gate until all of it is built.** The owner did not answer A1-2 to A1-6 one by one, so the recommendations of the amendment's section 10 stand until the owner says otherwise: A1-2 the constitution change is MAJOR; A1-3 files of this route carry version "1.1" and the other routes stay "1.0"; A1-4 Claude Code only; A1-5 `ai suggest`, `ai regress` and `ai measure` stay on a model over HTTP; A1-6 the constitution number is settled at landing against Spec 005's. Built by delegates (opencode, GLM 5.3 flash on the Z.AI coding plan, because the OpenCode Go subscription of the workspace has ended; Claude Haiku subagents), reviewed by the orchestrator; the skill, the reader and the constitution text are the orchestrator's own. |
| 26 | Approve the constitution at 6.0.0 (MAJOR) as written, and do A1-3 (agent route files version "1.1"), A1-4 (Claude Code only) and A1-5 (`ai suggest`, `ai regress`, `ai measure` stay HTTP-only) stand? (asked 2026-12-08, after A1 was built and its proof was green) | **Yes to all four.** 6.0.0 is approved as written; A1-3, A1-4 and A1-5 stand as built. A1-6 (the number settled at landing) is as agreed with Spec 005: A1 lands first at 6.0.0, Spec 005 renumbers its own amendment to 7.0.0 afterwards. |
| 27 | Who walks `/plugin install meyar@meyar` and `/meyar:ai-review` in Claude Code, and does it gate 0.2.0? (asked 2026-12-08) | **The Mac agent (Spec 005's session) walks it, once that session says "Mac free"; it does not gate 0.2.0.** `0.2.0` ships on the headless walk (ledger, "Amendment A1") and its notes say the interactive install was not walked; a defect the walk finds goes into 0.2.1. Task T148. |
| 28 | How are the steps that need a real model over HTTP (T119 steps 4 and 5, T121 steps 3 and 4, T124) treated for 0.2.0? (asked 2026-12-08) | **Release without them; the notes say so** (as decision 22 did for T120 and T122). No model was walked over HTTP and no score is claimed. The agent-route walk on Claude Code is the only real-model evidence. |
| 29 | Should `meyar ai review` warn that a hosted agent may send the pictures to its vendor? (asked 2026-12-08) | **Yes, one line**: `Your agent may send these pictures to its vendor; Meyar cannot see where.`, printed on the line after the model line in a dry run and a real run, only when `where` is `hosted` and a picture is listed. Terminal text only (English, like its neighbours): it is not in the report and has no Arabic row, which corrects what was said when asking. Task T149, built. |
| 30 | May `main` take the branch with a commit after the proven one? (asked 2026-12-08) | **Yes**, the decisions above go in with the landing. The emulator proof is of `092034f`; the later commits change the documents and the one terminal line of `ai review` for the agent route (a path the emulator proof does not run), so `main`'s own `android` run after the push is the check of the final commit. |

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

- `ai review` and `ai dismiss` both take `--dismissed <file>` (default `meyar.dismissed.yaml`, relative to the current folder),
  because the review has to read the team's dismissals from somewhere; `contracts/config-and-cli.md` now says so.
- A dismissal removes the finding from the report; **its picture is still read** (T033's wording said a dismissed picture is
  skipped). A dismissal is per finding (picture hash and category), not per picture, so a new problem on the same picture is
  still found. The disclosure therefore still lists that picture as sent.
- `meyar_ai_status` takes **no input** and reads the fixed `meyar-report` folder, the one `meyar_run` writes: an agent has no
  path to steer (`contracts/config-and-cli.md` section 3 now says so). The one sentence that the developer starts the layer is in the two skills, the server text, the extension manifest's tool list and `agents/README.md`; there are no agent
  files in `plugins/meyar/`.
- `ReviewOutcome.capReached` is one of `images`, `minutes`, `auth`, `quota`. A refused key or a spent quota stops the asking
  at once and leaves the rest as not sent with the reason `cap`. A client that throws counts as an unusable answer; the run goes on.
- A finding is linked to a code result by its scenario only (`RuleResult` carries no page name), never merged with it.
- The advisory block embeds each picture once as a data URI: the report page's content policy allows `img-src data:` only, so a
  path to `evidence/` would never have shown (found while reading the policy, before any test saw it; the tests now fail without it).
- The planted visual problems' CSS lives in the demo store's stylesheet, keyed on `cart-bug-*` classes: a first version put it in a
  `<style>` element, which the store's own content policy blocks, and passed its text tests while showing nothing. Only a test that
  measures the page in a browser (`tests/e2e/visual-switches-measured.test.ts`) caught it.
- T036 covers the three problems a run can reach (`overlap`, `narrow-break`, `untranslated-label`) with a scripted stand-in: it
  proves the layer from a real run's pictures to the report, not that a model sees the problem. `dead-end` (the help page, on no
  approved journey) and `vague-error` (after a payment form, which Meyar never submits) are covered by the recorded cases (T039).
- `HTML`, `data:` and the region borders were looked at once in a browser (the report page, Arabic, one finding): the picture is
  shown once with the region over it; the clean pictures are listed as "the model reported nothing; this is not a check".
- Tests that were never red: the two helpers who wrote `ai-hostile`, `contact-guard` and the first e2e tests saw them pass on the
  first run, so each was mutation-checked in a throwaway copy (contact guard off, note cut off, HTML escaping off, the five-per-picture cap
  off, direction characters kept, an embedded image dropped, a stray write into `report.json` or the junit file, an empty key allowed,
  the dry-run flag ignored, a note or the host in the agent tool, `--dry-run` accepted everywhere, a model request added to a run):
  each mutation fails the test it should.
- The dashboard has a route that `contracts/dashboard.md` did not list, `/api/layout?runs=`: the server works out the cards, the
  lines, the heat and the colours (pure functions in `layout.ts`, tested without a browser) and the page only draws them. A run's
  detail also carries `evidenceRecords`, the report's own record of each kept photo, which is how a result is tied to a page. Both
  are in the contract now.
- `src/dashboard/` may import the types of `run/path.js` (the boundary test lists `run/types.js` and `run/path.js` as the only
  allowed type-only targets; a value import of either is still a violation), and the page script `dashboard/ui/app.ts` is the one
  file of the dashboard that calls `fetch()`: it runs in the browser, reads only its own server, and `dashboard-offline.test.ts`
  pins it to one GET of a path.
- The server refuses `Host` headers that do not name this machine with the dashboard's own port, a request with no `Host` is 403
  (not Node's own 400), and the `::1` listener is optional: where IPv6 loopback is missing the dashboard runs on IPv4 alone; where
  it is present but its port is taken the start fails with the port message and closes the IPv4 one.
- The page was looked at in Chromium over two real runs of the demo store (T071, 2026-12-07), in English and Arabic and at 390 px,
  with a stand-in model's findings on one run. Found and fixed: the numbers of a result mixed with Arabic words and ran backwards
  (each is now its own left-to-right run); a float's tail (`95.44999999999999`) is shown to four decimals; the table of a run in
  the two-run view was cut off (now status, then the rule with its details under it); the line of a run crossed the names of the
  cards (now drawn in the gap under them); a single press was hard to see (a small dot now marks it); and, found by the new
  narrow-screen check, the page scrolled sideways by 871 px after switching to Arabic and shrinking the window, because the line
  layer was sized by attributes (now by the style). Each is held by an assertion in `tests/e2e/dashboard.test.ts`, which was
  mutation-checked. The three Arabic strings of the page are drafts for the owner's review, like the layer's.
- Mutation checks of the dashboard (throwaway copies): the runs module (4 changes), the layout (5), the server, the command and
  their tests (15), the page (17) and the static checks of the page (6): each change fails the test that names it. One change,
  dropping the check for an encoded slash, fails nothing, because the later checks (decoded backslash, the picture-name rule, the
  404 for an unknown route) already refuse the same requests; it stays as a second layer.

### User Story 4 (journey proposals), decisions made while building

- `run/scenario.ts` gained `parseScenarios(file, text, platform)`; `loadScenarios` reads the file and calls it. The same code that
  will run a proposed journey is the code that checks it, with no copy of its rules in `src/ai`. The boundary test now lets `src/ai`
  (and only `src/ai`) import the VALUES of `run/scenario.js`, and no other `run/` file: that file parses and hashes, and drives no
  browser, device or step.
- The analysis sends only the items of `ProjectView` (profile without contact and addresses, rule ids and titles, page names,
  element ids with page and type, approved journeys' steps, persona ids, the verb list). The map's slots (name to path) are read by
  code to fill an `open` step and are never sent: a draft names a slot, code writes the path. A test builds a view whose slots and
  profile hold marker strings and checks that none reaches the request.
- A draft is read for `id`, `reason` and `steps` only. No verb that pays, orders or logs in exists to be named; a search term with a
  run of four digits or a password word is refused; an `open` step whose target is not a slot name is refused, so no draft types an
  address. `needs_map_entry` is computed by code. `acceptProposal` checks the payload again, because a proposal file can be edited
  by hand: an address that leaves the store, a card number in a search and an `approved` key are all refused or dropped there.
- Accepting a proposal appends a journey to the scenarios file with NO `approved` key, with the `yaml` Document API so every
  comment and every other journey stays byte for byte; approval is still `meyar scenarios approve <id>` and nothing else.
- **Where the disclosure of an analysis goes.** The contract says "the disclosure of the call" and an analysis has no report folder.
  Decision: `meyar-proposals/analysis.json`, written by every call that is not a dry run (success or failure), holding the model,
  where it runs, the counts of what was sent (rules, pages, elements, journeys, personas), the bytes, how many proposals were
  written and how many dropped for each reason, and the sha256 of the instructions; never the text, a key, a reason or an answer.
  `--dry-run` writes nothing and prints what would be sent and `Nothing was sent.`
- **Deferred: `ai suggest --with-pictures <report-dir>`.** The contract lists it; it needs the review pipeline's picture handling
  applied to a call that builds proposals, and the proposal's `from.pictures` to name them. The command refuses it as an unknown
  option for now, and `from.pictures` is written empty. It is not needed for any story's independent test. Revisit with US5, whose
  `ai regress` is the command that really does send one picture.

- **An `open` step names a page, code finds its slot.** A draft's `open` target is a page name. Code reads it as a slot name of the map
  and writes that slot's path; with no such slot the proposal says `needs_map_entry: slots.<name>` and cannot be accepted until the
  map has it. A model never types an address.
- **Where the commands read the project.** `meyar ai suggest` and `meyar ai regress` read the project in the current folder; the
  `proposals` commands take `--dir`. Both build the project view through `resolveProject`, so they need the config (or `--pack`) a
  run needs. Because that also loads the project's own rules, an unapproved rule in `meyar-rules/` stops these commands with the
  loader's message ("not approved ... meyar rules approve"), as it stops a run. That is the same refusal on purpose: the commands read
  the pack a run would read. A developer who accepts two checks approves the first before accepting the second.

### User Story 5 (a bug becomes a check), decisions made while building

- **The rule is the project's own and carries the model's name.** `regress.<id>` is written to `meyar-rules/rules/regress.<id>.yaml`
  from a fixed list of keys (id, title, needs, measure, expect, severity, applies_to, regression) with `proposed_by` stamped by code
  and NO `approved` key. A run stops on it until `meyar rules approve regress.<id>`. `needs` is derived from the one element measured
  and `applies_to.platforms` from the project, so the model names neither; `regression.bug_present` is written `true` by code.
- **The model's words cannot make a rule the loader would refuse.** The draft is a fixed form (id, two titles, severity, element,
  measure, expect kind and value, reason). The measure must be a reading of the element's type (the `READINGS` table), the value a
  finite number below 1e9, the id strict (`[a-z][a-z0-9-]{0,39}`, not slugged: a bad id is dropped, as a bad journey id is), and the
  built rule is checked by `loadRuleText`, the loader a run uses. A title is cleaned like a note; a title that is empty after
  cleaning is dropped. An accepted payload must carry the id `regress.<proposal id>`, and a hand-edited `approved` or `proposed_by`
  in it is never copied.
- **`analysis.json` gains two optional keys**, `command` (`regress`) and `notCoverable` (the missing measurement, cleaned), and the
  newest analysis replaces the older one: it describes the last call, not a history.
- **A journey is written only for a page no approved journey reaches**, and a dropped check does not stop a valid journey (nor the
  reverse).
- **`meyar rules approve`** shows a summary (title, severity, needs, measure, expectation, who proposed it, status), asks, and stamps
  only on `yes`, `y` or `نعم`; an empty answer leaves the rule as it is. It writes nothing unless every named id is found and was
  proposed with a model's help; it checks the file name equals the rule id (the loader's own rule); it keeps comments, key order and
  the developer's own flow lists byte for byte; it does not load the pack, so an element the pack lacks is still refused later by the
  loader, at the next run. The `regression` note and the stamp are outside the hash, so changing `bug_present` after the bug is fixed
  does not need a new approval.
- **The clock.** `askedAt` uses `new Date().getTime()` with a `biome-ignore` (the static test forbids the literal `Date.now` in the
  `ai` modules, and the proposal itself never reads the clock). Tests pass `now` and `today`.

### User Story 6 (personas), decisions made while building

- **Presets.** `phone-small` 360x640 at 2, `phone` 360x800 at 3, `tablet` 800x1280 at 2; an explicit screen takes width 240 to 2560,
  height 320 to 2560 and a scale of 1, 1.5, 2, 2.5, 3 or 3.5. The physical sizes are chosen to match the emulator the Android run is
  compared with; the Android half (T098) checks that on the real emulator.
- **Text size.** Web default text size 14, 16, 18, 21 pixels; Android `font_scale` 0.85, 1, 1.15, 1.3 with a tolerance of 0.01.
- **The hash** covers `id`, the RESOLVED screen (so a change to a preset invalidates approvals made with it), `language`,
  `text_size` and `dark_mode`; not the title and not the stamp. No `direction` key exists (it follows the language and is verified
  by the existing rule); a file that has one is refused.
- **What a web run records.** `applied` lists the conditions set (viewport, language, dark mode, and the text size when it is not
  `normal`, since only then is the launch argument used); `verified` lists every condition read back from the blank page before any
  page is visited, the text size included for `normal`.
- **The persona sentence.** One function (`personaText`) builds it for the HTML report, the terminal line `Persona ...`, the JUnit
  property `persona` and the dashboard, so all four say the same: id, screen (`360x640 at 2x`), language, text size with the browser's
  default text in pixels when it was read back and the statement that text with a fixed pixel size does not follow it (FR-041), and
  `dark mode` when it is on. A report without a persona is byte for byte what it was. The Arabic words are a DRAFT for the owner's
  review (T123). The dashboard shows the whole sentence (cap 240 characters; the longest real one is about 210) and reads each field
  of the record with its type: a hand-edited report gives no persona, never a crash.
- **`personas approve`** shows the screen (name and size), language, text size with its web pixels and Android font scale, dark mode
  and status, then asks; `yes`, `y` and `نعم` approve, an empty answer does not; each named persona is answered on its own and only the
  ones answered yes are stamped. `meyar run --persona <id>` refuses a missing, unapproved or changed persona before it touches the
  project, the browser or the store.
- **What "refused before any page" means on the web.** The persona is read back from a blank page the browser opens before a journey
  starts. The static layer reads the store's pages with its own plain request (no browser, no press) before the browser opens, so a
  refused persona can come after those requests. The message therefore says `No journey was started.`, not that no page was visited,
  and the test asserts that every request the store saw was the static layer's and none came from the browser.
- **Night mode on Android** is read with `cmd uimode night` and no argument, which only reads; the forms that take `yes`, `no` or `auto`
  change the device and are on the forbidden list of the allowlist test. The answer is `yes`, `no` or `auto` (a custom schedule counts
  as `auto`), or `unknown`. The report's Android environment gains `nightMode` (additive; every Android report has it, `unknown` when it
  could not be read). `readEnvironment` itself is unchanged.
- **An Android persona is read, never set.** Meyar compares the persona with what the emulator says, after the preflight and before
  any surface is opened, so nothing has been pressed: the physical size (`width x scale` by `height x scale`, rounded, against `wm
  size`; the density is not read, the size stands for both), the language (the locale starts with `ar` or `en`), the font scale
  (`ANDROID_FONT_SCALE` within 0.01) and the night mode. A reading that is unknown cannot be verified and refuses, and so does a night
  mode of `auto`, because the theme then depends on the hour; the developer sets the emulator (`adb shell cmd uimode night yes`, by
  hand) and runs again. One message names every condition that differs. The report states the persona with `applied: []` (Meyar
  changed nothing) and all four conditions in `verified`, and no pixel clause (that is the web's browser default text size). The
  sink has no setter and the allowlist test says so. U4 (is `cmd uimode night` readable on API 36) is still to be recorded on the
  emulator job; until then an unreadable answer refuses, as the plan says.

## Success criteria: what proves each, and where it runs (T110)

"Routine" is `npm test` on Linux and Windows. "Emulator" is the `android` workflow (`quick` and `full`). The counts are from
targeted runs on 2026-12-07 on Linux; the one gate (T114) repeats them.

| SC | Proved by | Runs | Last result |
|----|-----------|------|-------------|
| 001 layer off: same results, no model request | `tests/e2e/run-makes-no-model-request.test.ts`, `packages/checks/tests/run-has-no-ai-option.test.ts`, `tests/e2e/golden-web.test.ts`; Android: the existing `tests/e2e/android/` proof, unchanged | routine; emulator | 107 passed (web). Android: the existing `tests/e2e/android/` proof ran green in run 47847909011 (counts not read: GitHub serves no job logs without a sign-in). |
| 002 hostile stand-in changes nothing, counters stay 0 | `tests/e2e/ai-hostile.test.ts`, `packages/checks/tests/ai-hostile.test.ts`, `packages/checks/tests/contact-guard.test.ts` | routine; Android half (T059) emulator | 25 passed (web). Android: `tests/e2e/android/ai-hostile.test.ts` green in run 47847909011. |
| 003 recorded answers give exactly the planted findings, five of five | `tests/e2e/ai-review.test.ts` proves the path from a run's pictures to the report with a scripted answer | routine | 5 passed. **Not proved:** that any model finds a planted problem (the recorded cases carry authored answers; a real model is the owner's walk, T124). Proved on both surfaces: the layer over real pictures with a stand-in (`packages/checks/tests/ai-cases.test.ts`, 31 passed) and, on the emulator, `tests/e2e/android/ai-review.test.ts` (run 47847909011). Original text: needs the emulator. |
| 004 dry run lists what is sent; disclosure matches, also on failure | `packages/checks/tests/ai-review.test.ts` (dry run, disclosure after a failure), `packages/checks/tests/cli-ai.test.ts` | routine | 56 passed |
| 005 dashboard: first screen in 5 s for 50 screens, offline, same results as the report | `tests/e2e/dashboard.test.ts` ("50 screens within 5 seconds"), `packages/checks/tests/dashboard-offline.test.ts`, `packages/checks/tests/dashboard-content.test.ts` | routine | 68 passed |
| 006 proposals pass the same validation, none pays or types a secret, a changed proposal is refused | `packages/checks/tests/proposals.test.ts`, `ai-persona-proposals.test.ts`, `approval-stamp.test.ts`, `rules-approval.test.ts`, `tests/e2e/scenario-approval.test.ts` | routine | 100 passed |
| 007 a regression check fails on the buggy variant and passes on the clean one, five of five | `tests/e2e/regression-check.test.ts` | routine (web); emulator (T090, T100) | 9 passed (web). Android: `cli-ai-regress-android.test.ts` (7 passed, no device) and `tests/e2e/android/regression-check.test.ts` green in run 47847909011. |
| 008 500 screenshots: stops at the cap, says how many were read, results unchanged | `packages/checks/tests/ai-review.test.ts` ("reads the first 40 of 500 pictures") | routine | 29 passed |
| 009 first advisory findings from the docs alone in under 15 minutes | the owner's walk (T119); `packages/checks/tests/docs.test.ts` checks that every command the docs name exists | owner | the check runs in routine; the walk is open |
| 010 same outcomes on Windows and Linux | the routine suite on both | CI (T116) | not run yet |
| 011 agent tools never start the layer, take no model or key, return only category and count | `packages/checks/tests/agent-tools.test.ts`, `tests/e2e/mcp.test.ts` | routine | 21 passed |

## Safety review of the whole diff (T111)

Read against `origin/main` on 2026-12-07, before the gate. Mechanical checks were run by search, then confirmed by the test named.

| Property | Result |
|----------|--------|
| Nothing outside `src/ai/`, `src/dashboard/` and `src/cli/` imports the layer | No match. `ai-boundary.test.ts` enforces it, and also keeps the engine layers from importing `personas/`, `ai/` and `cli/`. |
| The model's `fetch` only under `src/ai/client/`; `src/static/fetch.ts` unchanged and not importable from the layer | The only two `fetch(` in the layer are `ai/client/http.ts` (the model) and `dashboard/ui/app.ts` (the page reading its own server). `git diff origin/main` on `static/fetch.ts` is empty. |
| No key, request body or note text in any log, error or file other than `findings.json` | Nothing in `ai/`, `dashboard/`, `personas/` or `approval/` writes to the console. Errors carry a reason, a status and a vendor type matching `^[A-Za-z0-9_.-]{1,60}$`. The key is read once per request and sits in one header. Tests: `ai-client-chat`, `ai-client-messages`, `ai-config`, `cli-ai`, `cli-ai-regress`. Notes appear in `findings.json`, the advisory block and the dashboard as text. |
| No path from the layer to `meyar.scenarios.yaml`, `meyar.personas.yaml`, `meyar-rules/`, the map or the profile except through `proposals accept` | The only caller of `acceptProposal` is `cli/proposals.ts`; the three writes to live files (`ai/proposals.ts` lines 584, 631, 701) are inside the accept functions, and each requires the developer's command. Everything else the layer writes is `meyar-proposals/`, `meyar.dismissed.yaml`, and the report folder's `ai/`, `path.json` and advisory block. |
| No setter on the Android sink | `android-allowlist.test.ts` pins the operations and refuses setter forms; the persona is read and compared only (`android-persona.test.ts`). |
| The dashboard has no write route and opens files read-only | `dashboard/server.ts` answers only `GET` and `HEAD` (405 and `Allow: GET, HEAD` otherwise) and opens files with `"r"` or a read stream. `dashboard-security.test.ts` covers it. |
| Every file written atomically | Every write goes through `writeFileAtomic`. Two exceptions, neither a deliverable: `ai/measure.ts` copies the cases to a temporary folder and removes it, and `proposals drop` deletes a proposal file. |
| No new dependency | `package.json` differs from `main` only in the `build`, `typecheck` and `prepack` scripts (they now also build `tsconfig.ui.json`, the dashboard page). `dependencies`, `devDependencies` and the lock file are unchanged. |

Result: no violation found. This is a reading of the diff and the tests, not a proof; the owner's own review is T118.

## Walk of the quickstart (T112), 2026-12-07

Walked by hand on Linux, from the built CLI, in a scratch folder with the demo store's profile and map: two demo stores
(clean, `--bugs overlap`, `--bugs clipped-text`) and a scripted local model, a 40-line Node server of my own that answers a
chat-completions request by the schema it carries. It exercised the real HTTP adapter, the settings loader, the disclosure
and the files; it is not a model and says nothing about what a model finds.

| Section | What was seen |
|---------|---------------|
| 2 layer off | `path.json` and 17 plain `screen-N.jpg` beside the 13 element photos; "The AI layer was not used" in the report; no request to the model. |
| 3 review | `overlap` passes all 14 rules (a visual problem is not a measurement). Dry run lists 30 pictures and "Nothing was sent."; the review read 30, wrote `ai/disclosure.json`, `ai/findings.json` and the advisory block; `report.json` and `report.junit.xml` byte-identical before and after. |
| 5 dashboard | Two runs, 11 cards, "AI 3" badges, a coloured line for each run, the advisory heading; the browser asked only its own address; `POST` 405, a foreign `Host` 403, a strict CSP. Diff of clean and `clipped-text`: `arabic.clipped` pass to fail, nothing else differs. |
| 6 suggest | Dry run asked "15 rules, 11 pages, 23 elements, 6 approved journeys, 0 personas", sent nothing; the real run wrote one persona proposal and `analysis.json`; `accept` added it NOT approved; a run before approval stopped with exit 2 and no report. |
| 7 regress | Check proposed, accepted (NOT approved), a run before approval stopped before the store, approved with `yes`; then five runs on the buggy store all failed `regress.tagline-clipped` and five on the clean store all passed. A "not coverable" answer printed "Not coverable by code yet. Missing: ..." and wrote no file. Across all of it the model received 60 review requests (two reviews of 30), one suggest and one regress: none from a run. |
| 8 persona | After `personas approve`, the run printed the `Persona` line (screen 360x640 at 2x, Arabic, largest, 21 px) and the report holds `applied` and `verified` for all four conditions. |
| 10 measure | No cases folder: "No case was found in fixtures/ai/cases ..." and exit 2. With two cases built from the walk's reports: dry run said "60 pictures would be sent"; a silent model gave planted 1, caught 0, missed 1, falsely flagged 0; a model that flags everything gave caught 1, falsely flagged 59; both exit 0 and end with the fixed sentence. |

Not walked: section 1 is the gate (T114); section 9 (Android) ran on the emulator job after this walk (third round); a real model (T119, T120); Windows (T122).

Fixed after the walk, in one round:

- The quickstart named commands that do not exist (`--url`, `?bug=clipped-text`, `rules approve <id>` without `regress.`, a
  "stand-in the repository ships", test files `ai-disclosure` and `approval`). It is rewritten to the commands the walk used.
- `meyar proposals show` printed an empty `Steps:` line for a persona or a check. It now prints the conditions of a persona
  and the reading of a check, and only plain words are printed (a control character in a hand-edited file shows as a dash).
- The header of a proposal file always said `meyar scenarios approve <id>`; it now names the command for its kind
  (`personas approve`, `rules approve regress.<id>`).

Found, not changed, for the owner:

- **The same picture is sent more than once.** In both reviews 5 of the 30 pictures were byte-identical to another (25 distinct),
  about 17% of the bytes. For a hosted model that is cost with no gain. Skipping a picture whose hash was already sent, and
  saying so in the disclosure, would be a small change; it alters "one request for each picture" (FR-004, SC-004), so it is
  your decision.
- `meyar ai measure` names the model as `walk-stub (local, 127.0.0.1:11502)` and `ai review` as `walk-stub (chat, local
  machine)`. Both are true; they could be one line.
- On a machine whose Chromium sandbox cannot start (this VPS) every `meyar run` needs `--no-sandbox`, as before this spec.

## The gate (T114), 2026-12-07

Run on Linux on the branch head, once the agent's tasks that can be built here were built:

| Step | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run lint` | exit 0 (425 files) |
| `npm test` | 137 files, 2771 tests passed, none skipped (104 s) |

## CI on the branch, and one follow-up round for Windows (SC-010)

The first push of the docs (bd45c73) passed on Linux and failed on Windows in two e2e files that had only ever run on
Linux. One round fixed all of it (d1a19bb, ac64a09):

- `regression-check.test.ts` expected the file name in the message of `proposals accept` with the platform's separator;
  the command prints `meyar-rules/rules/<id>.yaml` with forward slashes everywhere. The failed assertion stopped step 3,
  so steps 4 to 8 then ran against a rule that was never approved: one defect, five red tests.
- `dashboard.test.ts` started `node_modules/.bin/tsc`, a shell script, which Windows cannot start without a shell. It runs
  the compiler's own launcher with `node`.
- `dashboard.test.ts` also named a folder `folder-<b>bold</b>`, which Windows cannot create (`<`, `>` and `/`). On Linux
  the name was really two folders. The markup is now written as character references and the test checks that the page
  shows them as they are.

CI on the branch, read from the public run pages (T116):

| Head | Workflow | Result |
|---|---|---|
| ac64a09 | `CI` (Linux, Windows, extension build on both) | green (run 47799349166) |
| ac64a09 | `android`, `quick` | green (run 47799349562): the 003 proof, `path-record` (T026) and `persona` (T100) |
| fd41898 | `CI`, `android` `quick` | both green (runs 47805399737, 47805399672) |
| 9fb8265 | `CI` | green (run 47812246718) |
| 9fb8265 | `android`, `full` (tag `android-full-2`, five runs of each case) | green (run 47812252373, about 1 h 40 min) |

The GitHub API's limit for a caller with no token (60 an hour) ran out while I polled every 30 seconds from two scripts, so
the results above were read from the run pages and the workflow badges; the jobs of the first failed Windows run were read
from the API before that.

## Android: what was done, what waits for the demo app (T009 to T011, T026, T100)

- T009 to T011: fact 14 of the recorder and its run on the emulator job (tag `android-record-4`, run 47799370460).
  `cmd uimode night` is readable on API 36 and the parser reads all three words (`spike.md`). Only fact 14 was taken from
  the recording; the others stay as 003 recorded them.
- T026 (`tests/e2e/android/path-record.test.ts`) and T100 (`tests/e2e/android/persona.test.ts`) are written and passed.
  They run only on the emulator: the `android` workflow, `quick` mode, on ac64a09 ran them with the rest of
  `tests/e2e/android/` and passed (run 47799349562). `full` mode (five runs of each case) has not been run on this branch.
- Built later, in the third round (below): T048 (the visual switches of the demo app), T049, T059, T070 and T090, and T039
  with authored answers. This section keeps what was true when it was written.

## Third round (2026-12-07): the Android visual switches, the Android cases and tests, release 0.2.0

Built after the owner's second round of decisions (8 to 12, above).

- **The switches (T048).** Six planted visual problems on the demo app, as runtime switches of the one APK, served by the demo
  backend like the 003 switches: `overlap`, `narrow-break` (the cart line), `clipped-label` and `untranslated-label` (the
  shipping line of the summary), `dead-end` (a help screen reached by `meyardemo://help`) and `vague-error` (the backend
  answers "Error 17" to the phone check). `clipped-label` is the sixth id, which the web store ignores. With every switch off,
  the screens draw what they drew before. The Kotlin is compiled only by the `android` workflow (no SDK on the VPS).
- **The cases (T049).** Recorded by the record mode of the `android` workflow (tag `android-record-5`, run 47847913593, pushed
  to `ci/android-recorded-47847913593`): seven folders, `fixtures/ai/cases/android-*`, 1080 by 2400 pictures. A person (this
  session's agent) looked at each planted picture and wrote its `answers.json`, labelled authored (decision 10). The recorded
  branch also re-recorded the older spike and screen files; only the AI cases were taken.
- **The tests.** `tests/e2e/android/ai-record-cases`, `ai-review`, `ai-hostile` and `regression-check` (emulator, gated);
  `packages/checks/tests/ai-cases.test.ts` now lists both surfaces' cases and runs `ai review` and `ai measure` over all
  fourteen with the authored stand-in; the Android half of `tests/e2e/dashboard.test.ts` opens the seven Android folders in
  Chromium and compares counts, cards and pictures with the files (8 passed).
- **The regression check on Android (T090).** `buildProjectView` takes a platform and reads the app's part of the map;
  `ai regress` takes it from the report folder's `path.json` and `proposals accept` from the proposal. This is a change to
  the CLI that the spec's task text did not spell out; without it FR-053 could not be met on Android. Not done: `ai suggest`
  still reads the web part of the map and has no flag for the platform; `docs/ai.md` says so.
- **Emulator proof.** The quick run on b9f7142 (47840462930) failed one test of 50: `safety-traps` "long-cart" (the `checkout`
  step went stale, `guard_failed`, in the 40-line cart). The default drawing of a cart line is unchanged, and the run on the
  next commit (9f78269, run 47847909011) passed every file, so it reads as a flake of the swipe that reveals the button; the
  cause was not found. If it comes back, it is a defect to look into, not to retry away.
- **CI.** `CI` (Linux, Windows, the extension) green on 9f78269 (run 47847909010).
- **`long-cart` is intermittent on the emulator; the cause is not found.** The quick run on the final head 8865e00 (47859082449)
  failed the same one test again (`checkout` stale, `guard_failed`), all 66 others passing, so of three runs with the new
  Kotlin one passed. Two throwaway branches (`004-diag-long-cart`, the code of the head, and `004-diag-long-cart-old`, the
  cart screen as it was before the switches) ran only that test eight times and logged the engine's lookups
  (runs 47869781358 and 47869891338): the old cart passed 8 of 8; the new one passed 6 of 8, the two failures being the first
  two runs after the emulator's start, which ran out of the 30 s step limit (a slow cart load, a swipe on a screen that had
  not loaded, a second swipe). With `busy-screen` run before each `long-cart`, as the real file does (runs 47872979881 and
  47873002627), both passed 8 of 8. Where the button ends up after the swipe varies from run to run (its top edge anywhere
  from 2233 to 2364 on a 2400 pixel display; a button whose top is below about 2367 would show no label in the dump and read
  as `guard_failed`, which was not seen in the sixteen samples). The new Kotlin draws the default cart line exactly as the old
  one did, so no mechanism was found that would make the new code slower; the samples are too few to say it is not.
  The engine now logs its lookups and the reason of a failed label guard under `MEYAR_DEBUG=1` (no text of the screen), so that
  the next failure says why. Not fixed; a follow-up of the 003 engine if it recurs (for instance: scroll once more when a
  clipped button has lost its label).
- **The gate, again, on the final code (T114 repeated once for the third round).** On e71f665 (the code of the head; only
  documents differ after it): `npm run typecheck` exit 0, `npm run lint` exit 0 (436 files), `npm test` 139 files passed, 1
  skipped, 2819 tests passed, 7 skipped, none failed. An earlier trial run of the suite, run while other work was using the
  machine, failed `request-filter.test.ts` "closes WebSockets that opened before the latch" once (6 messages where 5 were
  expected); it passed alone and in this run, so it is a timing test that is sensitive to load (not looked into further).
- **Safety review of this round's diff.** The source files changed are `cli/project-view.ts`, `cli/ai.ts` and `cli/proposals.ts`:
  no new `fetch`, file write, process or dependency (`package.json` differs only in the version). The layer is still
  read-only toward the map, the scenarios and the app.
- **Release 0.2.0 (T125).** The version and `CHANGELOG.md` are on the branch; nothing is published or tagged. T126 is the owner's.
- **Constitution.** 4.0.1 (PATCH) as the owner chose in the second round; counted as MAJOR 5.0.0 in the third round
  (decision 13).

## Third round (2026-12-07, after the landing): what was built

Owner decisions 13 to 19 are in "Owner decisions, third round" above. Built on the branch after `main` was at `331c585`:

- **`meyar ai suggest --platform android` (decision 17, T127).** The project view already read the app's part of the map; the
  command now takes `--platform` (default web), the request of an Android call starts with one line saying it is an app
  (a web request is byte for byte what it was), and the deep links of the map's slots are never sent, only their names.
  A journey the model proposes opens a deep link the map already has and carries `platform: android`. While doing this a gap
  of `ai regress` on Android showed up and was closed: its journeys named a slot, and the slot was only resolved when its
  value was a web path, so an Android journey always came out as "needs a map entry" even though the map had the slot;
  slots are now resolved to a link on Android, and a proposal file edited by hand to open a link the map does not have is
  refused by `proposals accept` (`cli-ai-suggest-android.test.ts`, 11 tests). Personas are proposed as on the web: an
  Android run already reads the emulator against them and never changes it.
- **The cut-off button (decision 18, T128).** The checkout button of the demo app is a tagged Compose button whose label is
  a child node. The label guard of an action reads that child (`nameOf`, "a tagged Compose button keeps its label in a
  child"). The dump leaves out a node that lies wholly below the display, so a button the swipe leaves cut off at the bottom
  edge reads as having no name, which is a `guard_failed`: map stale. The sixteen samples of the diagnosis put the button's
  top between 2233 and 2364 and none failed, a child at the edge would be lost from about 2373; the real suite failed in
  two of four runs, so this is a likely mechanism and **not a proven one**. The lookup now swipes once more when every
  visible candidate is a clickable node with no name and no text that reaches the bottom of the display (once per lookup at
  most, never past the four swipes, never on a screen that does not move). Three unit tests on the fake device
  (`android-surface.test.ts`). Whether it is enough is shown by the emulator runs: the next quick proof, and any later one.

- **The gate of the third round (T131).** On the head with all of the above: `npm run typecheck`, `npm run lint` and
  `npm test` (build, then the whole suite): 140 test files passed, 1 skipped; 2833 tests passed, 7 skipped (2819 before,
  plus 11 for `ai suggest --platform android` and 3 for the cut-off button). The first run found one failure that was mine
  and not the engine's: a new fixture link `meyardemo://edge` collided with a screen of the same name that
  `android-press-point.test.ts` builds for itself, and mine won; the link is now `meyardemo://edge-cut`, and the second run
  was green.
- **CI and the emulator on `cd85c31` (T131).** `CI` (Linux, Windows, the extension) run 47897797315, green; the `android`
  workflow, quick mode, run 47897796652, green, with `long-cart`. One green run does not show that the flake of the cut-off
  button is gone: the failure was seen in two of four earlier runs, so the engine change stays a likely fix until several
  runs in a row have passed; a recurrence is read with `MEYAR_DEBUG=1`.
- **The publish steps, checked without publishing (T126, for the owner).** On this head: `npm pack --dry-run` in
  `packages/checks` lists `meyar-0.2.0.tgz`, 586 files, 501 kB, none of them an env file, key, test or fixture; `npm run mcpb`
  built `meyar.mcpb` (2060 files, 7.7 MB) and its smoke test said "meyar 0.2.0 serves 11 tools over stdio". The file is
  git-ignored and was not kept; the owner builds their own. `npm publish` itself was not run.
- **The second landing.** `main` was fast-forwarded from `331c585` to this round's head (the 8 commits of the third round
  and this record), nothing force-pushed, no tag, no deploy.

## Fourth round (2026-12-07, decisions 20 to 23): what was done

- **The eleven old proof-log branches** (`ci/android-proof-log-4766...` to `...47693427749`, spec 003's runs) were deleted
  from the remote (decision 23). No proof-log branch is left; the `ci/android-recorded-*` and the iOS branches are not mine
  and were not touched.
- **The WebSocket test of the request filter, understood and fixed (T132).** The test "closes WebSockets that opened before
  the latch and forwards nothing more" (`packages/checks/tests/request-filter.test.ts`) counted the messages the server had
  received just before calling `latch()` and then expected the same count at the end. But `latch()` first waits (up to
  `settleMs`) for the page to settle, and only then closes the sockets, without waiting for the close; the test page sends
  `spam` every 100 ms; so a message sent just before the close arrived and was counted: 6 where 5 were expected. That is
  correct behaviour of the filter and a wrong baseline in the test. Reproduced: with the machine's 16 cores busy and three
  copies of the test at once, **3 of 30 runs failed** before the change. The baseline is now taken when the server has seen
  the socket close (nothing on that socket can arrive after it), and what remains asserted is that no second upgrade and no
  further message came through another way (the second socket, a reconnect) and that the filter recorded `latched-socket`.
  After the change, under the same load: **0 of 90** (30, then 60 more). The two figures are small samples of a timing
  test: 0 of 30 alone would still happen about one time in twenty-five by chance at the earlier rate, which is why the
  cause (read in `safety/request-filter.ts`) is given and not only the count. Test code only; no source file changed.

- **Gate and CI of the fourth round (T132).** On `34d8c29`: `npm run typecheck` exit 0, `npm run lint` exit 0 (437 files),
  `npm test` 140 test files passed, 1 skipped, 2833 tests passed, 7 skipped; `CI` run 47916362945 green. One lint error
  of mine (a note in `docs/pivot/ledger.md` used `*...*` where the formatter wants `_..._`) was found by the first lint
  run and fixed before the push.

## The walks on the Mac, first part (T129), 2026-12-08

The brief (`walks-brief.md`) went to the Mac agent (the session `Spec 005 [979928]`) at the owner's request after Spec 005
released the Mac; Remote Control had to be on for this session to reach it. The agent asked the owner for the project, the
address and the model. The owner's answers: the project folder "create a folder for it" (the agent copied the demo store's
three Meyar files), the address "anything" (the clone's own demo store on port 4200), and the local model **"nothing for now"**:
no Ollama or other runtime is installed on that Mac. So **no model was called and no picture was sent**. Done: a clone at
`5c19ef0`, `npm install`, `playwright install chromium`, `npm run build`, `meyar --version` = 0.2.0.

| Step | Result |
|---|---|
| T119 `run` | `report-a`: exit 0, 5 passed, 0 failed, 1 not applicable, 9 could not test ("the page was never reached": only one journey is approved), 0 stale, score 100. |
| T119 `ai review --dry-run` | With a placeholder `ai` block (a model name that does not exist, `where: local`, address on this machine), it listed "Would send 8 pictures" and "Nothing was sent." The real review, the disclosure and findings, the dismissal and the counts of right, false and missed findings: **not done** (needs a model). |
| T121 dashboard | `report-b` = the demo store with `--bugs wrong-vat`: exit 1, 4 passed, 1 failed (`checkout.vat`), score 77. `meyar dashboard report-a report-b` read in headless Chromium: both runs listed with their counts; a card for each of product, cart and checkout; code checks and expected and measured values; the advisory section says "The AI layer was not run on this run"; "What was sent to a model" says no picture was sent; with both runs chosen, the list of differing rules had exactly the one line `checkout.vat`, passed to failed (the right difference); the Arabic button switched the page to Arabic; no console error, **zero requests outside `127.0.0.1:4180`**, no `http(s)` address in the page. The network was not switched off on the Mac (the evidence is the zero off-origin requests). |
| T121 `ai suggest` | `--dry-run` only: "15 rules, 11 pages, 23 elements, 1 approved journeys, 0 personas", 3555 bytes, "Nothing was sent." No proposals, nothing accepted or approved. **Not done** (needs a model). |
| T124 `ai measure --dry-run` | "12 with a planted problem, 2 clean" (14 cases), 116 pictures would be sent, nothing sent. The table and the sentence: **not done** (needs a model). |

What the walk found, and what was done (the one follow-up round the rule allows):

1. **A defect in the dashboard's comparison, fixed.** The line for a rule whose result differs read
   `checkout.vat ()product-to-checkout` (an empty pair of brackets before the journey's name). Cause: the page built the
   brackets as a string `" ()"` and added the name after it (`dashboard/ui/app.ts`, `diffBlock`). Now the name is inside the
   brackets. My end-to-end test of the comparison checked only the rule id and never a rule with a journey (the two demo runs
   it compared have no differing rule), so it could not see this; a new test, "names the journey of a rule whose result
   differs inside one pair of brackets", changes one passed journey result in a copy of a run and checks the line
   (`tests/e2e/dashboard.test.ts`). It fails on the old code with the very text the agent saw and passes now.
2. **`npx meyar` said "not found" in a fresh clone.** Reproduced here with a fresh clone of `main` (npm 10.9.4): after
   `npm install` and `npm run build` there is no `node_modules/.bin/meyar`, because npm links a workspace's command only when
   its file exists, and the build is what makes it. A second `npm install`, or `npm rebuild --ignore-scripts` (0.4 s), links it.
   The README, `examples/README.md`, the quickstart and the walks brief now say so. This had been wrong in the README's "Try
   it on the demo store" since spec 002 (the tests call the built file directly, so none noticed). Not changed: the `build`
   script itself.
3. **`package-lock.json` modified by `npm install` on the Mac.** Not reproduced: a fresh `npm install` here left the tree clean.
   Most likely a different npm version on the Mac; nothing changed. If it persists, the owner should send the diff.
4. **Not examined further:** the agent saw "✓ 7 ✕ 1" on the checkout card with two runs chosen and was unsure what it meant;
   it is not a reported wrong value.
5. **Still open, waiting for a model on the Mac:** T119 steps 4 and 5, T121 steps 3 and 4 (the findings of `report-a` under
   their own heading, `ai suggest`, a proposal), T124. The owner says no local model is installed for now. The Mac was
   released to Spec 005 afterwards. Left on it: `~/meyar-walk` (the clone) and `~/meyar-walk-project` (reports, scratch
   scripts and pictures of the dashboard check, and a config with the placeholder `ai` block; the original is saved beside it).

## `main` and the constitution, rechecked (T115, T117), 2026-12-07

`main` has not moved since the branch was made: `origin/main` is an ancestor of the branch head (checked before each push), so
there was nothing to merge.

Constitution 4.0.0 (4.0.1, then 5.0.0 after the second and third rounds of decisions; the wording is the same) against the shipped behaviour, clause by clause, with the test that holds it (all run in the gate):

| Clause | What holds it |
|---|---|
| II: only pictures a run saved, taken before any contact detail was typed | `contact-photo-audit`, `contact-guard`, `ai-review` (a picture marked `contactTyped` is left out) |
| II: no page text, source, cookies or contact details to a model | `ai-review` (one call per picture: the bytes of the file and the fixed request) and the client tests |
| II: keys | the developer's own model key travels only as the bearer header to the host they named, never in a body, a result or a console line (`ai-client-chat`, `ai-client-messages`). The owner chose to amend the clause to say so (decision 8, constitution 4.0.1). |
| II: what a model returns is plain text and reaches no agent, prompt, file name or command | `ai-hostile` (ten attacks), `dashboard-content` and the markup test of `tests/e2e/dashboard.test.ts`, `agent-tools` (the two agent tools the layer adds, `meyar_ai_status` and `meyar_proposals_list`, show counts, ids, kinds and states only: no note, reason, step, picture, host or key) |
| III: a finding is no check, has none of the five results, changes no result, score or exit status | `ai-review` (`report.json` and the JUnit file byte for byte as before), `tests/e2e/ai-review`, `tests/e2e/ai-hostile` |
| IV: the engine makes no AI request and needs no credential | `run-makes-no-model-request` (every outgoing request of a run is recorded), `run-has-no-ai-option`, `ai-boundary` |
| IV: off by default, started only by the developer's own command, no way to open, press, type or approve | `ai-boundary` (imports and `fetch`), `agent-tools` (the tool list is the old list plus `meyar_ai_status` and `meyar_proposals_list`, both read-only; no tool names an `ai` command) |
| IV: sends nothing until the developer names the model; the report says which model saw what | `ai-config`, `ai-review` (`--dry-run` sends nothing), `ai/disclosure.json` and the advisory block (`report-persona`, `ai-review`) |
| IV: what it proposes is validated like a hand-written file and takes effect only after approval | `proposals`, `approval-stamp`, `rules-approval`, `cli-proposals`, `ai-persona-proposals`, `regression-check` (refused until `rules approve`) |

`plan.md`'s Constitution Check names version 4.0.0 and its gates stand: nothing in the build needed a change to the amended
text. One new thing the owner may want to know: the dashboard (`src/dashboard/`) is outside the engine and outside the AI
layer, reads files already written, and has no route that writes (`dashboard-security`); the constitution does not mention it,
and none of its clauses is touched.

## The landing (T118), 2026-12-07

Decision 12 of the owner's second round: merge into `main` once the gate and CI are green again on the final head. The condition
was met on `4bab0b9`:

- **Local, on the head before it (8865e00):** typecheck, lint and the whole suite (2819 tests), recorded under "The gate".
  `4bab0b9` added only the `MEYAR_DEBUG` logging of the Android engine's lookups (no screen text) and this ledger; on it I
  re-ran typecheck, lint and `packages/checks` (107 files, 2568 tests), all green.
- **CI on `4bab0b9`:** `CI` (Linux, Windows, the extension) run 47877497803, green; the `android` workflow, quick mode, run
  47877497951, green, `long-cart` included. That is one pass of the real suite on this head. The failure seen on b9f7142
  and 8865e00 is not explained: on the throwaway branches `long-cart` passed 8 of 8 on the old cart and 6 of 8 on the new one
  alone, and 8 of 8 on each with `busy-screen` run first (see the `long-cart` paragraph above). It may come back; the logging
  added on this head will then say why.
- **The merge:** from a worktree of its own (the shared tree belongs to the iOS spec), `git merge --ff-only
  004-ai-layer-dashboard` into `main` (81 commits, `4bbaa02..4bab0b9`) and `git push origin main`. Nothing was force-pushed,
  amended or rebased. No deploy, no release, no tag for a release: `meyar@0.2.0` is prepared and unpublished (T126).
- **Cleaned up afterwards:** the throwaway branches `004-diag-long-cart` and `004-diag-long-cart-old` were deleted, and so
  were the six `ci/android-proof-log-*` branches of this round's runs (decision 19). Eleven older proof-log branches from
  spec 003 are still on the remote; the owner has not been asked about them.

## Amendment A1, the agent route: what was built (2026-12-08, decisions 24 and 25)

**Who built what.** T137 (contract, spec, plan) the orchestrator. T138 (config, schemas) GLM 5.3 flash through opencode: the first
dispatch failed at once because the OpenCode Go subscription of the workspace has ended, so the run was repeated on the Z.AI coding
plan's `glm-5.3-flash`. T139 (worklist, `ai review` for agents) Claude Haiku. T140 (importer, `ai import`) GLM; the orchestrator
tightened it: a name the run's own record does not know is dropped even if a forged worklist lists it, and the parser's message now
names `import`. T141 (the words) GLM. T142 (the skill and the reader) and T145 (the constitution) the orchestrator, because their wording
is the safety boundary. T143 (proofs) Haiku. T144 (documents) GLM. Each diff was read, each delegate's gates were re-run by the
orchestrator, and commits are the orchestrator's.

**Added to the amendment while building (all small, all in the code or the tests).** The skill is plugin-only: `PLUGIN_ONLY_SKILLS`
keeps `ai-review` out of `meyar skill install`, the zip and the packed package (FR-086: a host that cannot limit the reader gets no
skill). `AnswersFileSchema` accepts any file name, so a hostile name is counted and dropped instead of making the whole file unreadable.
Biome ignores `plugins/meyar/agents` (frontmatter, as it ignores `SKILL.md`). `docs/ai.md`, README, CHANGELOG (which also had "constitution
5.0.0"), the Arabic sheet (section F, rows 107 to 117) and `quickstart.md` section 11 carry the route.

**One conflict a delegate reported, decided here.** The brief of T143 asked that the disclosure JSON hold the sentence "Meyar sent nothing"
as text; the contract gives the disclosure structured fields only (`agent.meyarSentNothing: true`, `readCheckedByMeyar: false`) and the
report renders the sentence from them. The contract stands; the test asserts the fields and the rendered words (SC-014).

**Tested on the real host (Claude Code 2.1.339, 2026-12-08, `claude -p`, model Haiku, about 3 US cents a run).**
1. The reader's tools. A subagent of the plugin with `tools: Read` reported its tools as `Read` and `SubagentHandback` (the harness's
   own return channel). A control subagent without a `tools` field (run twice) reported Agent, Bash, Edit, Read, Skill, ToolSearch, Write, WebFetch,
   WebSearch and the connector tools, dozens in all. So `tools` is honoured for plugin subagents, which the documentation does not state. FR-086 holds on this version.
2. The whole skill, headless, on a copy of the demo case `web-overlap` with `--allowed-tools "Read,Write"` and Bash not allowed. First
   run: 8 pictures read, no tool call denied, only `ai/answers.json` written by the agent, and 3 of 8 answers unusable on import because
   the reader had never been given the answer schema (its findings lacked `has_region`, `x`, `y`, `w`, `h`). The importer dropped and
   counted them, as designed. Fix: the skill now hands the reader the worklist's `answerSchema` after the instructions, and the reader's
   text says what a region is. Second run: 8 read, 0 unusable, 4 findings (2 `cut_off_or_overlap`, 2 `other`), no denials, 3 turns
   against 9 in the first run. The agent did not run the import and did not act on anything in a picture.
3. Not tried: the interactive install (`/plugin install meyar@meyar`), another host, a real hosted vendor reading customer data. The
   model's findings were not scored: this proves the route works, not that any model finds bugs.

**Walked on the Mac as an installed plugin (T148, decision 27), 2026-12-08, Claude Code 2.1.339, plugin 0.2.0 from the marketplace `aolamer/Meyar` at `5e398dd`.**
Reported by the Mac agent; nothing was committed or edited, every run headless with only the allowed tools, `permission_denials` empty each time.
A passed: `claude plugin marketplace add aolamer/Meyar` and `claude plugin install meyar@meyar` worked; `claude plugin details meyar` lists Skills (3) ai-review, check, new-pack and Agents (1) meyar-picture-reader, no hooks, no MCP servers; the installed reader has `tools: Read`.
C passed: `/meyar:ai-review report` with the installed plugin (no `--plugin-dir`), Haiku, 2 turns, about 5 s, about 3 US cents; 8 of 8 replies usable; only `ai/answers.json` added.
D passed: `meyar ai import`: 8 read, 0 dropped, 0 unusable, 2 findings (`cut_off_or_overlap`); `report.html` carries "Read by an agent." and "Meyar sent nothing and cannot check which model read which picture."
E passed: asked without the slash to use the skill, the model refused ("marked for manual invocation only") and wrote nothing.
F passed: the reader, asked for its tools through the installed plugin, replied "Read" and nothing else.
**B not walked**: the real interface (the `/plugin` screen, `/` offering the skill, the permission prompts, the closing message) because tmux is not installed on the Mac, so no pane could be driven. It stays an owner task, T150: type the steps in a real Claude Code window. It does not gate 0.2.0 (decision 27). The Mac agent left the plugin and the marketplace installed in the owner's user settings on the Mac (`claude plugin uninstall meyar@meyar` and `claude plugin marketplace remove meyar` undo it). Noted, not fixed: no test runs the agent route over an iOS report folder (the code has no platform branch); a case in `ai-cases` would close it, if the owner wants one.

**The constitution.** 6.0.0 on this branch (Principles II and IV, the technology line). The Spec 005 session answered on 2026-12-08
that it assumes this spec lands first and will renumber its own amendment to 7.0.0 after A1 is on `main`.

## Exceptions to the one-gate rule

One, named: **a second landing.** After `main` was at `331c585` the owner's third interview (decisions 13 to 19) asked for
`ai suggest` on Android and for the engine change for the cut-off button, both code. They are built after the landing, with
their own gate (T131), their own CI and emulator proof, and they land on `main` by a second fast-forward before the owner
publishes 0.2.0 (decision 14), so that the published version is the one on `main`. Reason: the owner asked for them now.
A third, smaller one, named: **a third landing** for the fourth round (decisions 20 to 23): a test-only change (the
request filter's WebSocket test), the deletion of old proof-log branches and the first-release wording, landed by
fast-forward after its own gate (typecheck, lint, 140 test files and 2833 tests) and a green `CI` run, because the
owner asked for the hardening now and the publish of 0.2.0 waits for `main` to be settled. The Android proof was not
repeated: no file under `packages/checks/src`, the demo app or `tests/e2e/android` changed.
A fourth, named: **the follow-up round for the defects the walks found** (T135, 2026-12-08), which the rule itself allows: the dashboard's comparison line and the setup step in four documents. Its gate: typecheck exit 0, lint exit 0, 140 test files and 2834 tests passed (the first typecheck caught a read-only assignment in my new test, fixed; the dashboard end-to-end file was run again after it, 18 passed), then `CI` and the Android workflow (it starts because the dashboard is under `packages/checks/src`) on the pushed head.
**Fourth landing done, 2026-12-08**: `main` moved from `5c19ef0` to `ad37b8e` by fast-forward after `CI` was green on `4ed5efa` (run 47982076009) and on the docs-only `ad37b8e` (run 47984621291) and the Android quick proof was green on `4ed5efa` (run 47982076038). It carries the walk fixes and the draft of amendment A1 (a document); no code of the amendment. Amendment A1's code lands later, once, after its one gate (decision 25).
The extra emulator runs of the second round were diagnosis of one failing test on throwaway branches, not a second gate, a
second landing or a deploy.

**Fifth landing done, 2026-12-08**: `main` moved from `ad37b8e` to `5188fc8` by fast-forward. It carries amendment A1 whole (code, the skill and the reader, the documents, the constitution at 6.0.0). One gate, run twice because source changed after the first (typecheck, `biome check .`, `npm test`: 152 files passed, 2,997 tests passed, 7 skipped); `CI` green on `092034f` (run 47993640866) and on `5188fc8` (run 48000214789); the Android quick proof green on `092034f` (run 47993641130). The later commits (decision 26 to 30, the one terminal line of T149, the ledger) were not run on an emulator before the push: the line is in `meyar ai review` for the agent route, a path the emulator proof does not run, and the `android` run that the push to `main` starts is their check. Spec 005 was told that the constitution is at 6.0.0 on `main`, so it renumbers its own amendment to 7.0.0.

**After the fifth landing, 2026-12-08:** `main` was red on `windows-latest` twice, after Spec 005 merged iOS: run 48054016417 (the first test of `ai-import.test.ts`) and run 48055961071 (the first test of `ai-cases.test.ts`), both `TestTimeoutError` at the default 5 s, both passing on ubuntu and on the branch runs; each test takes about 0.1 s on Linux. It was a slow runner, not a defect of A1 or of iOS. Fix `fe0a716`: one `testTimeout` of 30 s in `vitest.config.ts` (the first attempt, a limit on seven describe blocks, `9386fac`, was replaced by it because a second file failed the same way). `CI` is green on `fe0a716` for `main`, Windows included (run 48057926903).

