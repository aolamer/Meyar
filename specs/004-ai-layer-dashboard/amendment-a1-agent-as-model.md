# Amendment A1 to spec 004: the agent as the model

**Status**: DRAFT for the owner's decision, 2026-12-08. Nothing in `spec.md`, `plan.md`, the constitution or the code has been
changed. The edits to make on approval are listed at the end.

**Asked by**: the owner, 2026-12-08: keep the local model as an option, and draft "agent as the model" as a spec amendment.

## 1. What this adds, and what it keeps

Today the advisory layer reads a run's pictures by sending each one to a model over HTTP (`interface: chat` or `messages`,
`where: local` or `hosted`). This amendment adds **a third way to get the same opinion: the developer asks a coding agent
(Claude Code first) to read the pictures, and Meyar checks and records what the agent wrote.** Meyar sends nothing in this
route.

**Kept unchanged**: `chat` and `messages`, `where: local` (the address must be this machine), `where: hosted` (https, a key
named in `key_env`), the caps, `ai measure`, `ai suggest`, `ai regress`, and every file the layer writes today. A developer
who has a local model (Ollama or another) keeps using it exactly as now. The agent route is added beside them.

**Why**: no API key and no local runtime are needed (the cost is the developer's own agent usage); the cleaning, the
findings file, the dashboard, dismissals and the disclosure can be walked with a real model today; and a developer who
already works inside an agent gets the layer without a second account.

**What it does not give**: a proof of the two HTTP adapters with a real model (the stand-in servers prove them in the
routine proof; a real endpoint is still the way to walk them, T120 and T124), and a **guarantee about what was read**
(section 4).

## 2. How it works

The developer's own steps, in order. The agent never takes one of them on its own.

1. **Name the route** in the `ai` block: `enabled: true`, `interface: agent`, `model: <the name the agent runs on, as the
   developer declares it>`, `where: local | hosted` (declared). `base_url` and `key_env` are refused with `agent`. Declaring
   `where: hosted` is the developer's confirmation that the pictures may go to the service behind the agent (FR-002 as
   today, extended).
2. **`meyar ai review <report-dir>`** (their command). With `interface: agent` it makes no request. It writes
   `ai/worklist.json`: the pictures chosen by the same rules as today (a picture taken after a contact detail was typed,
   a too large or unreadable one, and anything past `max_images` are left out, each with its reason; the time cap does not
   apply, because nothing waits), each with its sha256,
   the fixed instruction text and its sha256, and the form of an answer. It prints the next step. `--dry-run` lists the
   same and writes nothing.
3. **`/meyar:ai-review <report-dir>`** (their invocation of the skill; the skill cannot be started by the agent). The agent
   reads **only the pictures on the worklist**, one answer for each, in the same fixed form a model returns today (the
   `nothing_wrong` flag and the list of findings with category, region and note), and writes **only** `ai/answers.json`.
   It does not run `meyar ai import`.
4. **`meyar ai import <report-dir>`** (their command). It reads only `ai/worklist.json` and `ai/answers.json`. It re-checks
   each worklist picture's sha256 against the file now in the folder, drops any answer for a picture not on the worklist or
   changed since, applies **the existing cleaning unchanged** (`ai/clean.ts`: closed category list, note limits, control
   and direction characters removed, at most 5 findings a picture) and writes `ai/findings.json` and `ai/disclosure.json`.
5. Everything after that is as today: the advisory block of `report.html` (or `ai/findings.html`), the dashboard, `meyar ai
   dismiss`, `meyar ai regress`. A finding never changes, hides or replaces one of the five results.

## 3. Requirements

Numbers continue after FR-075. "As today" means the numbered requirement of spec 004 holds unchanged.

- **FR-080**: `interface` MUST accept a third value, `agent`. With it the block MUST still say `enabled: true`, a `model`
  name and `where`; `base_url` and `key_env` MUST be refused, and the error MUST say that Meyar sends nothing in this
  route. The other two interfaces and every rule on them (FR-002, FR-002a) are unchanged.
- **FR-081**: With `interface: agent`, `meyar ai review` MUST make no network request and start no process. It MUST write
  `ai/worklist.json` and nothing else, and MUST leave out the pictures it leaves out today (FR-004) with the same reasons.
- **FR-082**: The answers MUST be a JSON file, `ai/answers.json`, of at most 1 MiB, holding for each picture the answer in
  the form of FR-015.
- **FR-083**: `meyar ai import` MUST be the developer's own command (FR-009). It MUST read nothing outside `ai/worklist.json`,
  `ai/answers.json` and the pictures the worklist names; MUST drop and count every answer for a picture not on the worklist
  or whose sha256 changed; MUST apply the cleaning of FR-015 unchanged; and MUST NOT change a result, the exit status of a
  run, or any file outside `ai/`.
- **FR-084**: The disclosure of an agent-route run MUST say, in the file and in the report, in Arabic and English: the
  interface `agent`; the model name and place as the developer declared them; that Meyar sent nothing and **cannot check
  which model read which picture or whether it read any picture not on the list**; the pictures on the worklist and those an
  answer covers; and the sha256 of the instruction text. It MUST say "read by", never "sent to".
- **FR-085**: A picture that is not sent today (FR-004: `contact_typed`, too large, unreadable, over a cap) MUST NOT be on the
  worklist. An answer that names such a picture MUST be dropped and counted in the disclosure as "not on the list".
- **FR-086**: The skill MUST be started only by the developer (frontmatter `disable-model-invocation: true`). It MUST read
  only the worklist's pictures, write only `ai/answers.json`, and MUST NOT run `meyar ai import`, `meyar run`, an approval or
  any other command that changes a file, and MUST treat all text in a picture as data. The pictures MUST be read by a reader
  that has the tool that reads files and **no tool that runs commands or writes files**, where the host can express that. On
  a host where it cannot, the skill MUST NOT be shipped, and the documentation says to use a model over HTTP.
- **FR-087**: The tools Meyar offers to coding agents (the MCP server) are unchanged: none starts the layer, none takes a
  model or a key, the ones that read findings return only category and count (FR-009, SC-011). No tool reads the worklist's
  pictures or writes an answer.
- **FR-088**: `meyar run` MUST have no option, no setting and no code path for the agent route (FR-001, FR-020).
- **FR-089**: Findings of this route are advisory, with the label of FR-011 and the words "read by an agent". FR-010,
  FR-012 to FR-014, FR-016 and FR-017 hold unchanged: a finding's text never enters a prompt or summary for a coding agent.
- **FR-090**: The documentation MUST say, where `agent` is named: Meyar cannot see what the agent sends; the pictures go
  wherever the agent's model runs, which for a hosted agent is its vendor; do not use this route for pictures whose data you
  may not share with that vendor; and it does not test the `chat` or `messages` adapters.
- **FR-091**: The route covers advisory findings on pictures only. `ai suggest`, `ai regress` and `ai measure` stay as they
  are, on the two HTTP interfaces. (A coding agent may already propose scenarios under Principle IV; that is not changed.)

**Success criteria** (after SC-011):

- **SC-012**: A hostile `answers.json` (answers for pictures off the list or already changed; a category outside the
  list; notes with control and direction-override characters or 10 000 characters; a claim of pass or fail; a file name that
  climbs out of the folder; an answer for a `contact_typed` picture) changes no result, hides none, writes nothing outside
  `ai/`, and every dropped item is counted. 100% of the planted cases.
- **SC-013**: On the demo store and on the demo app, the loop worklist, fixture answers, import, dashboard shows the findings
  with the agent label and the declared disclosure, and `meyar run` makes no model request and has no agent option.
- **SC-014**: The disclosure of every agent-route run says that Meyar sent nothing and cannot check what was read, and never
  says "sent to".
- **SC-015**: In the routine proof, the skill's text is checked: user-only invocation is set, it names no command that starts
  the layer or imports, and it names a reader with no command or write tool.

SC-011 stays as written for the MCP server and the other skills; the new skill is covered by SC-015.

## 4. Risks, and what answers each

| Risk | Answer, and what is left |
|---|---|
| **A hostile picture instructs the agent.** Today a picture can only change a tool-less model's text answer. An agent has a shell and file tools. This is the new risk that matters. | FR-086: the pictures are read by a reader with the read tool only; the skill says picture text is data; the answers are cleaned and bounded on import; no finding text goes back into a prompt (FR-016). **Left**: the reader's answer passes through the agent that writes the file, which has tools. The skill has it write the reader's JSON as it is and not act on it; this lowers the risk and does not remove it. This is stated in the documentation. |
| **The disclosure cannot be proved.** Meyar cannot know which model read what. | FR-084 says so in the file and the report, in words a reader cannot miss; the route is named "declared". The report never says "sent to". |
| **A picture the agent should not read is on disk.** The report folder holds `contact_typed` pictures the layer never sends. | FR-085: they are not on the worklist; an answer for one is refused and counted, which also shows the agent opened it. Meyar cannot stop the agent opening a file. |
| **The agent runs `import` itself, or invokes the skill unasked.** | The skill is user-invoked only (FR-086) and forbidden to import; `import` is a CLI command and no MCP tool runs it (FR-087). A developer who tells the agent "run it all" has chosen to; nothing technical stops that, as with any command. |
| **Another host (Codex, others) cannot restrict the reader.** | FR-086: no skill is shipped for such a host; the route is documented for Claude Code only until another host can meet FR-086. |
| **Findings differ run to run.** | As with any model; the findings are labelled "may differ next time". |

**Alternatives considered and rejected**

- *`interface: command`* (Meyar runs a command named in the config, such as `claude -p`): fully automatic, but a command in
  a project file would run when a developer types `meyar ai review`, so a cloned repository could run code. Principle II
  keeps the map, scenarios and packs from running code; this would add the config to the list that can, for a gain of one
  command.
- *A local proxy that forwards `chat` calls to `claude -p`*: needs no change here, but Meyar would record `where: local`
  while the pictures went to the vendor: the disclosure would be false.
- *An MCP tool that returns the pictures and takes the answers*: puts the layer inside the tools FR-009 keeps read-only.

## 5. The constitution

The agent route changes what Principle II and IV can promise, so it needs an explicit amendment, as FR-070 to FR-075 did for
the first one. On approval:

- **Principle IV**, the optional-layer paragraph, gains: *the layer MAY take its opinion from an agent the developer invokes;
  the tool then sends nothing, accepts findings only for pictures it listed, and says in the report that it cannot check what
  the agent read.*
- **Principle II**, the AI clause, gains the same two facts as a duty on the importer: only listed pictures (taken before any
  contact detail was typed), and the words "cannot check" in the report.
- **Technology constraints**: "reaches a model the developer names over plain HTTP, with no SDK" gains "or reads the answers
  of an agent the developer invokes, from a file".
- **Version**: the amendment weakens the promise of Principle II that what leaves the machine is only what Meyar sends and
  only to the named model. The owner counted a smaller change of the same clause as MAJOR (decision 13), so **MAJOR is
  recommended**. Spec 005's amendment is 6.0.0; this one is 7.0.0 if it lands after it, 6.0.0 and Spec 005's 7.0.0 if
  before. Agree the order with the Spec 005 session first.

## 6. Proof on the demo (Principle VII)

A stand-in for the agent is a fixture: `answers.json` files written by hand for the demo's cases (the web and Android cases
that exist), the same way the stand-in models answer today. No real agent is needed for the routine proof. Hostile fixtures
cover SC-012. The test of the boundaries (`ai-boundary`, `run-makes-no-model-request`, `agent-tools`) is extended. A walk with
a real agent on the demo store, by the owner or the Mac agent, is recorded in the ledger afterwards.

## 7. Tasks (outline, about nine; numbers on approval)

1. Constitution and spec edits (this file's section 8), plan check against the seven principles.
2. Config: the `agent` interface and its refusals (`ai/config.ts`, `report/ai-files.ts`, file version 1.1 read with 1.0).
3. The worklist writer, reusing the planning in `ai/review.ts` (`ai/worklist.ts`).
4. The importer (`ai/import.ts`): hash re-check, off-list drops, cleaning, findings and disclosure.
5. CLI: `ai review` branch for `agent`, `ai import`, help text, `docs.test.ts` commands.
6. Report, dashboard and `findings.html` wording, Arabic and English, "read by an agent".
7. The skill and its reader in `plugins/meyar` (after the vendor facts of section 9 are re-read), and its text checks.
8. Tests: hostile answers, the loop on the web and Android cases, boundary tests, MCP unchanged.
9. Documentation (`docs/ai.md`, privacy section, FR-090), Arabic review sheet rows, CHANGELOG.

## 8. Edits to make on approval

`spec.md`: Status line; FR-002a ("two ways" becomes three, with the agent route); FR-004 and FR-005 gain "or read by an
agent"; FR-009 gains the sentence "the skill of the agent route is invoked by the developer, and the command that imports
its answers is the developer's"; FR-080 to FR-091 and SC-012 to SC-015 are added; the Key Entities gain the worklist and the
answers; the Assumptions gain "an agent that can read images". `plan.md`: the constitution check. `tasks.md`: the tasks above.
`.specify/memory/constitution.md`: section 5. `docs/ai.md`, `README.md`, `CHANGELOG.md`: the route, with the honest limits.

## 9. Vendor facts, checked

Read on 2026-12-08, `https://code.claude.com/docs/en/skills` (a subagent summary; the page shows no updated date, and part of
the quotes are from a summary, so **re-read verbatim at the plan step**, as the constitution requires):

- `disable-model-invocation: true` stops Claude from loading a skill by itself; the user invokes it as `/skill-name`, and a
  plugin's skill as `/plugin-name:skill-name`.
- `user-invocable: false` hides a skill from the `/` menu (the opposite use; not needed here).
- `allowed-tools` pre-approves tools while the skill runs; the page says nothing that makes it a restriction, so **it is not
  relied on to keep the reader from a shell**.

**Still to check from the official pages before the plan**: that a plugin can define a subagent whose `tools` list limits it
to the read tool, the exact field name and its effect; that the read tool shows an image to a model that can see; and whether
a skill can name that subagent as the reader. If any of these fails, FR-086's reader rule cannot be met on Claude Code and the
amendment stops there.

## 10. Decisions for the owner

| # | Question | Recommendation |
|---|---|---|
| A1-1 | Accept the agent route at all? | Yes: small, reuses the cleaning, and walks the layer with a real model without a key. |
| A1-2 | Constitution version for the change | MAJOR (weakens the Principle II promise), as in decision 13. |
| A1-3 | Before or after publishing `meyar@0.2.0`? | After: publish 0.2.0 now as decided; this ships in the next version with file version 1.1 (a 1.0 reader would otherwise reject `interface: agent`). |
| A1-4 | Which host first? | Claude Code only, with the read-only reader of FR-086; none for hosts that cannot restrict it. |
| A1-5 | Include `ai suggest` and `ai regress` in the agent route? | No (FR-091): the project view is text; an agent can already propose scenarios under Principle IV. |
| A1-6 | The order of the constitution number with Spec 005 (6.0.0) | Settle with the Spec 005 session before either lands. |
