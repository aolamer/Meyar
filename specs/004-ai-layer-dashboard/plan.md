# Implementation Plan: Optional AI layer and screen map dashboard

**Branch**: `004-ai-layer-dashboard` | **Date**: 2026-12-07 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/004-ai-layer-dashboard/spec.md`

## Summary

Meyar keeps deciding every result by code. This feature adds three things next to the engine, none of which can
change a result: an **optional layer** in which a model reads the pictures a finished run saved and gives opinions,
**proposals** that a model drafts and the developer approves like any hand-written file, and a **local read-only
dashboard** of what a run reached and pressed. The approach, from [research.md](research.md):

1. **Next to the engine, never in it.** Two new directories, `src/ai/` and `src/dashboard/`, in the same package. Tests
   (not convention) keep the engine free of model requests: `src/ai/` imports nothing that can drive a page or an app,
   nothing outside it and `src/cli/` imports it, and the model's `fetch` lives in one folder (the engine's own static fetch
   stays where it is and the layer may not import it).
2. **Files in, files out.** The layer is its own command on a saved report folder. It needs no browser, app or
   emulator, writes `ai/findings.json` and `ai/disclosure.json`, and replaces one marked block of `report.html`.
   `report.json`, `report.junit.xml` and the exit status are never touched.
3. **One picture, one call, plain HTTP.** Two adapters (Claude's own interface and the common one), no SDK, no new
   dependency, a plain schema, the schema also in the instructions, and every answer validated in code as data.
4. **A run now writes a path record.** One plain picture of each screen reached (taken before any contact detail is
   typed) and the position of each press, in a new `path.json`. It feeds the dashboard and the layer, and it is the only
   change to what a run writes when the layer is off.
5. **Proposals are drafts in a fixed form.** The model fills a small draft; code builds the journey, rule or persona file
   and validates it with the loader of its kind; the file lands in `meyar-proposals/`; the developer accepts and approves
   it with the stamp that journeys already use.
6. **A read-only dashboard.** Plain Node `http` on loopback, GET only, strict content-security policy, text as text.

The constitution needs an amendment first (MAJOR 4.0.0, the owner's decision of 2026-12-07; research section 12), and the
owner approves the wording before any code merges (spec FR-070).

## Technical Context

**Language/Version**: TypeScript on Node.js 22.12 or later, as the package today. The dashboard page is TypeScript
compiled for the browser by a second `tsconfig`.

**Primary Dependencies**: none new. Node built-ins only: `fetch`, `node:http`, `node:crypto`, `node:fs`. Existing:
`playwright`, `zod`, `yaml`, `pngjs`, `parse5`, `tldts`. No model SDK.

**Storage**: files only (data model section 1): `path.json`, `ai/*.json`, `meyar-proposals/`, `meyar.personas.yaml`,
`meyar.dismissed.yaml`, `meyar-rules/`.

**Testing**: vitest. The routine suite (Linux and Windows) uses stand-ins for the model and never opens a socket to one.
The emulator job (Linux CI, gated) runs the Android half. A live model is a manual step and never a gate.

**Target Platform**: the CLI and the dashboard run on Windows and Linux with no display. The dashboard is reached from the
same machine only.

**Project Type**: library and CLI in the existing monorepo, plus fixtures (demo store, demo app) that gain planted visual
problems.

**Performance Goals**: first screen of the dashboard within 5 seconds for a run of 50 screens (SC-005); one picture per
call with a 60-second limit; the layer's caps bound a run (SC-008).

**Constraints**: the layer makes no request unless the developer turned it on and named the model; one picture and the
fixed instructions per call, nothing else; no key in any file or output; findings text never reaches a coding agent;
the server binds loopback only and answers no write; every file written atomically.

**Scale/Scope**: defaults 40 pictures, 10 minutes, 1500 KB per picture, at most 5 findings per picture, notes of 240
characters; up to 500 pictures are handled (the layer stops at its cap); a dashboard over a few runs of up to 50 screens.
Five categories, two surfaces, so 10 planted visual problems, each with its clean variant.

## Constitution Check

*GATE: passed before Phase 0 with the readings below; re-checked after Phase 1 design (second table).*

Version checked: constitution **5.0.0** (amendment A1 makes it 6.0.0, see the addendum below) (4.0.0 amended on 2026-12-07 with the owner's approval, task T004, research section 12 holds
the reasoning; 4.0.1 the same day: the wording about keys, see `ledger.md`; 5.0.0 the same day: the owner counted that wording as
weakening Principle II, a MAJOR change, with no change of wording). The feature was not allowed by 3.0.0, so the rows below that say "departure" describe what the amendment
changed and now rest on the amended text.

| Principle | Result | How the plan meets it |
|---|---|---|
| **I. Never Buy by Accident** | **Pass** | No new verb, route or permission. `src/ai/` cannot import a driver (boundary test), has no way to press, and runs on files. Agent tools cannot start it. A proposal with a step that pays or orders is rejected by the scenario loader because the verb does not exist. The path record adds a read of a position, not an action. The hostile stand-in proves it (SC-002). |
| **II. Stay in Bounds and Protect People** | **Pass, extended** | Nothing visits anything new: the layer reads files and calls the model the developer named. Only pictures taken before any contact detail was typed are sent, and the disclosure lists them; page text, source, cookies, keys and contact values are never sent. A model's text is untrusted: plain text for people, never into an agent prompt, a file name or a command. The dashboard answers loopback only. The extension adds duties to II and removes none (reading in research 12). |
| **III. Report Only What Was Observed** | **Pass, clarified** | An advisory finding is not a check and has none of the five results; it sits in its own section and file, labelled; "the model reported nothing" is never a pass. Results, score, JUnit and exit status are not touched. |
| **IV. Code Decides; an Agent Only Maps** | **Departure, amended with the owner's approval** | 3.0.0 says "the library MUST make no AI requests". The amendment moves the line to "the engine", allows an optional layer outside it with the bounds of the spec, and the second bullet (an agent maps and proposes, the developer confirms) stays. The layer never decides a rule. Without approval this feature cannot merge. |
| **V. One Engine, Rules as Data** | **Pass** | The layer's logic is in the library; the command line, the skills and the server call it. Personas, proposals and the project's own rules are YAML data. Adding a rule needs no engine change; the one small engine addition is loading `meyar-rules/` beside the pack (research 7). An invalid file stops a run before anything is touched. |
| **VI. Bounded Time** | **Pass** | The layer has its own caps on pictures, minutes and bytes, a 60-second limit per call, and writes what it has and says why when a cap is reached. A run's cap is unchanged. The dashboard is a server the developer stops; `--for` bounds it. |
| **VII. Proven on the Demo Store** | **Pass** | Ten planted visual problems with clean variants; a recorded answer set for each; a hostile stand-in; boundary and security tests as the traps; the regression check proven on the buggy and the clean demo five times each. The proof shows the layer is safe, not that a model is good, and the documentation says so. |
| Technology and Platform | **Departure, amended** | "No AI service dependency" becomes "no AI service is needed to run Meyar". No SDK, no new dependency. Same results on both systems are proven for everything but the emulator by the routine suite. |
| Development Workflow | **Pass** | Routine suite includes the boundary and security tests; each step leaves the repository working; the path-record change lands alone behind the goldens; no release without the owner. |

### Second check, after design

The design added: one method on the `Surface` seam (`pressPoint`) that returns a number and cannot press; an `ai/` folder
with a closed list of import targets; a `meyar-rules/` overlay; a stamp for personas and rules that reuses the hash method of
journeys; a marked block in `report.html`. None loosens Principle I or II. The seam change is the one place where shared
safety code is touched, so it lands first, alone, behind the existing suite and the goldens. Result: **same as the first
table**. The two departures (IV and the technology line) remain the owner's decision.

## Project Structure

### Documentation (this feature)

```text
specs/004-ai-layer-dashboard/
├── plan.md                         # this file
├── research.md                     # decisions, sources with dates, unknowns, the amendment draft
├── data-model.md                   # entities, files, states
├── quickstart.md                   # how to prove it
├── contracts/
│   ├── config-and-cli.md           # the ai block, commands, exit codes, agent tools
│   ├── files.md                    # path.json, findings, disclosure, proposals, personas, rules
│   ├── model-interface.md          # the one call, the two adapters, the schema, the cleaning
│   ├── dashboard.md                # the server, its defences, the page
│   └── demo-and-proof.md           # planted problems, stand-ins, attacks, boundary tests
├── checklists/requirements.md
└── tasks.md                        # not created here: /speckit-tasks
```

### Source code (repository root)

```text
packages/checks/src/
├── ai/                              NEW  nothing here can drive a page or an app
│   ├── config.ts                    the `ai` block: schema, ranges, local-means-loopback
│   ├── client/                      the only place in the layer with `fetch`
│   │   ├── client.ts                ModelClient, AskRequest, AskResult
│   │   ├── messages.ts              Claude's own interface
│   │   ├── chat.ts                  the common interface (with its fallbacks)
│   │   └── errors.ts                status and vendor error type, never the request
│   ├── instructions.ts              the fixed system text and its sha256
│   ├── schema.ts                    the review and draft schemas
│   ├── clean.ts                     answer validation and note cleaning
│   ├── review.ts                    pictures in, findings and disclosure out, caps
│   ├── findings.ts                  findings.json and the advisory block
│   ├── disclosure.ts                disclosure.json
│   ├── dismiss.ts                   meyar.dismissed.yaml
│   ├── suggest.ts                   analysis of the project into drafts
│   ├── regress.ts                   a finding or a note into a check draft
│   ├── proposals.ts                 drafts to files, validation, accept, drop
│   └── measure.ts                   the demo measure
├── dashboard/                       NEW
│   ├── server.ts                    http on loopback, routes, defences
│   ├── runs.ts                      reads report folders into the API shapes
│   └── ui/                          the page (TypeScript for the browser, own tsconfig)
├── run/                             CHANGED  screen picture and press point at the existing hooks; path.json
├── surface/surface.ts, web.ts       CHANGED  `pressPoint(handle)`; nothing else
├── android/session.ts, device.ts    CHANGED  `pressPoint`; night-mode read (read-only)
├── report/                          CHANGED  the advisory block; persona in the header; no other field
├── scenarios/                       CHANGED  approval helpers shared by personas and rules
├── pack/load.ts                     CHANGED  `meyar-rules/` overlay; the `proposed_by` stamp check
├── personas/                        NEW  schema, load, hash, approval status
├── config/schema.ts                 CHANGED  the optional `ai` block (read by `ai` commands only)
├── mcp/tools.ts                     CHANGED  `meyar_ai_status`, `meyar_proposals_list` (read-only)
└── cli/                             CHANGED  `ai`, `proposals`, `personas approve`, `rules approve`, `dashboard`, `run --persona`
packages/checks/tsconfig.ui.json     NEW  the page, for the browser
fixtures/demo-store/src/             CHANGED  five new visual switches and pages; clean variants
fixtures/demo-app/app/…              CHANGED  the same switches in the app (runtime switches, one APK)
fixtures/ai/cases/                   NEW  recorded report folders and ordered answers
packages/checks/tests/               NEW  ai-*.test.ts, dashboard-*.test.ts, support/fake-model.ts
tests/e2e/ai-*.test.ts               NEW  web proofs; tests/e2e/android/ai-*.test.ts the emulator proofs
docs/ai.md, docs/dashboard.md        NEW  setup, privacy statement, what the layer is not
README.md, docs/android.md           CHANGED  pointers; the layer's bounds in one paragraph
packages/checks/skills, agents       CHANGED  one sentence: the developer starts the layer
.github/workflows/android.yml        CHANGED  runs the new emulator tests (no new job)
```

**Structure Decision**: the existing monorepo and the existing package. The layer and the dashboard are two folders the
engine does not import, and the only shared code touched is the seam (one read-only method), the pack loader (an
overlay) and the report writer (one marked block).

## Build order (for /speckit-tasks)

Order keeps the repository working at each step and puts the riskiest and the cheapest-to-prove facts first.

1. **Put the amendment (research 12) in front of the owner** (the numbered text of the constitution changes only on their
   approval) and run the **spike** (research 13): U1 to U7, with the vendor facts re-read and dated. Nothing else depends on a guess.
2. **The seam and the path record, alone**: `pressPoint`, plain screen pictures, `contactTyped`, `path.json`, the advisory
   block with its "off" line. The existing suite and goldens pass unchanged (SC-001). This is the only step that touches
   shared safety code.
3. **The dashboard**: server, defences, API, page, the heat and the side-by-side. It needs only step 2 and no model.
4. **The layer, with stand-ins**: `ai` config, the client and its two adapters, instructions, schema, cleaning, review,
   disclosure, dry run, caps, dismissals, the agent tools, the boundary tests, the hostile stand-in. Proven first on synthetic
   pictures and recorded answers.
5. **The planted visual problems** on the demo store and the demo app, the recorded cases, and the web end-to-end proofs;
   then the emulator proofs.
6. **Personas**: schema, approval, web conditions, Android verification, the night-mode read, the persona in the report.
7. **Proposals**: drafts to files, validation, accept and drop, approval for personas and rules, the project rules overlay,
   `suggest`.
8. **Regress**: finding or note to a check draft, "not coverable by code yet", the five-run proof on both surfaces.
9. **Measure**, documentation, skills text, README, CI additions.
10. **The owner's approval of the amendment, the numbered constitution text, the ledger, and the owner's walks**
    (their own project, Windows, the Arabic strings), as in 003.

Stories map onto this: US1 needs 1, 2, 4, 5; US2 is built with 4 and proved with 5; US3 is 3; US4 is 7; US5 is 8 and needs 7;
US6 is 6; US7 is 9.

## Amendment A1 (the agent route), plan addendum, 2026-12-08

**What is built**: a third interface `agent` in the `ai` block; `ai/worklist.ts` (the pictures an agent may read) and
`ai/import.ts` (the cleaned import) beside `ai/review.ts`, which keeps its planning and its cleaning unchanged; the `ai
import` command; file version 1.1 for the files of this route; the report and dashboard wording; a skill and a
read-only reader in `plugins/meyar`. Contract: `contracts/agent-route.md`. Nothing in the engine, in `meyar run` or in
the MCP server changes.

| Principle | Result | How the addendum meets it |
|---|---|---|
| **I** | **Pass** | No verb, route or permission. The skill and the reader cannot press: the reader has the read tool only. |
| **II** | **Departure, amended (MAJOR)** | Meyar sends nothing in this route and lists only pictures it would send; it cannot check what an agent reads. The amendment says so in the constitution and in every report. |
| **III** | **Pass** | The findings are the same advisory file, labelled "read by an agent"; no result is touched. |
| **IV** | **Departure, amended** | The optional layer may take its opinion from an agent the developer invokes; started only by the developer's commands and invocation; cleaned and bounded as before. |
| **V** | **Pass** | One cleaning, one findings builder, one disclosure builder; the new code is import and planning only. |
| **VI** | **Pass** | No wait: the worklist is capped by pictures and bytes; the import reads files only. |
| **VII** | **Pass** | Hand-written answer files for the demo's cases; hostile answer files (SC-012); boundary tests extended. |
| Technology | **Departure, amended** | "over plain HTTP, with no SDK" gains "or reads the answers of an agent the developer invokes, from a file". No dependency. |
| Workflow | **Pass** | One gate at the end of the build (the owner's rule for this spec). |

**Vendor facts, read 2026-12-08, then re-read verbatim the same day and tested on the real host** (Claude Code 2.1.339;
`code.claude.com/docs/en/{skills,sub-agents,plugins,plugins-reference,tools-reference}`; the pages show no date). Verbatim:
"Inherits every tool available to subagents if omitted." (the `tools` field); "plugin subagents don't support the `hooks`,
`mcpServers`, or `permissionMode` frontmatter fields" (`tools` is not on that list, and the pages do not say it is honoured
either, so it was tested: below); `disable-model-invocation: true` "Claude can't invoke the skill on its own" and "prevents
the skill from being preloaded into subagents"; `allowed-tools` only lets Claude use the listed tools "without prompting"
(it is not a limit, and the skill sets none); a plugin agent is namespaced `plugin:agent`. The tested fact: a subagent of the
plugin with `tools: Read` lists exactly `Read` (and the harness's own `SubagentHandback`) as its tools, while a control subagent
with no `tools` field lists Agent, Bash, Edit, Read, Skill, ToolSearch, Write and the connector tools (ledger, "Amendment A1").
Earlier summary of the same facts: a plugin may ship a subagent in `agents/`; its `tools`
field limits it (verbatim: a comma-separated string or a YAML list; omitted means every tool); plugin subagents ignore
`hooks`, `mcpServers` and `permissionMode` and are not said to ignore `tools`; `disable-model-invocation: true` stops
Claude from loading a skill by itself; `allowed-tools` pre-approves and is not relied on as a limit; the read tool returns
PNG, JPEG, GIF and WebP as visual content. These make FR-086 feasible on Claude Code.

## Spec changes this plan needs (approved by the owner on 2026-12-07 and applied to spec.md; change 3 was altered by the owner's answer)

| # | Where | Change | Reason |
|---|---|---|---|
| 1 | FR-004, FR-067, Story 1 | The pictures the layer reads and the dashboard shows are the plain screen pictures a run now saves, as well as the element photos; saving them is the one addition to every run | the element photos exist only for elements a rule reads, with an outline; a dead end or an unread screen has none (research 2) |
| 2 | FR-040, FR-041 | Text direction is not a persona condition; it follows the language and is verified by the existing direction rule | it cannot be set in either surface (research 8) |
| 3 | FR-041, Story 6 | Web text size is the browser's default text size set at launch (14, 16, 18, 21 px), read back from the page, and the report says fixed-pixel text does not follow it; a condition that cannot be set and read back is still refused | the owner chose zoom unless a real setting worked; the spike found one (research 8) |
| 4 | FR-051, Assumptions | A project can hold its own rules in `meyar-rules/`, loaded beside the pack | a run loads one pack and the bundled one cannot be extended (research 7) |
| 5 | FR-030 | What an analysis sends: element ids, element types and page names, not "names and descriptions" | the labels a map finds an element by are text from the store (research 7; Principle II) |

## Decisions of the owner (2026-12-07)

1. **The amendment** (research 12): **MAJOR 4.0.0.** The wording still needs the owner's approval, and nothing merges before.
2. **The `meyar-rules/` overlay** (change 4): **accepted.** The check half of User Story 5 stays.
3. **Web text size** (change 3): the owner chose whole-page zoom unless a real setting worked; **the spike showed one does**
   (a launch argument, research 8), so the web run sets the browser's default text size and the zoom is not used.
4. **The five spec changes**: **approved** and applied to `spec.md` (change 3 as in item 3).
5. **Which models the documentation names as tried** (U6): none yet; the owner walks a local model first, then a hosted
   one (T119, T120), and the documentation names only those.
6. **Consent** to send pictures to a hosted model: naming it in the settings and starting the command (no extra flag).
7. **The design files** are committed on the branch and the branch is pushed.

## Risks

| Risk | Likelihood | What holds it |
|---|---|---|
| The seam change alters a press or a result | low, serious | it adds a read of a position only, lands alone behind the full suite and the goldens, and `path.json` failure changes nothing |
| An existing photo shows a typed contact value | unknown | spike U1; `contactTyped` and the layer's guard make the layer safe either way |
| A model's note carries an attack to a person or an agent | certain, over time | data validation, plain text everywhere, no note reaches an agent, ten attacks in the suite |
| Vendor interfaces change | certain, over time | one adapter file each; dated facts; the constant for the version in one place; the adapters' tests use recorded vendor errors |
| A hosted model costs the developer more than they expected | medium | the caps, the dry run, `max_images`, the disclosure; the documentation names the cost as theirs |
| The dashboard is mistaken for something that can run or approve | low | no write route, no button; the page says it is read-only |
| The planted visual problems render differently on Windows and Linux | medium | fonts pinned as the other Arabic tests do; the Android half runs on one emulator image |
| Local models cannot do structured output well | likely | the fallback chain, the schema in the prompt, validation in code, "answers unusable" counted not hidden |
| The routine proof gives false comfort about model quality | certain | the spec and the documentation say what the proof does and does not show; `ai measure` exists for the developer |

## Complexity Tracking

Principles I and II cannot be waived here, and none is. These are departures from other parts of the constitution, and
choices that add more than the simplest design.

| Departure | Why it is needed | Simpler option rejected because |
|---|---|---|
| Amend Principle IV and the technology line | the feature is the judgment layer the constitution reserved for later | building it without amending would break "the library makes no AI requests" |
| One method on the shared `Surface` seam | the dashboard's heat needs where a press landed | recording presses outside the runner needs a second format per surface and gives no positions on the web |
| `meyar-rules/` overlay in the pack loader | a regression check needs a home that survives pack updates | forking the bundled pack leaves the developer without updates |
| Two model adapters | the spec's second clarification asks for Claude's own and the common one | one adapter leaves Claude-key holders or local-model users out |
| A second `tsconfig` for the page | the dashboard's script is code and should be typed and linted | a plain JavaScript string in a TypeScript file is neither |
