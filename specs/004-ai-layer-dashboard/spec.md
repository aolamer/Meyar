# Feature Specification: Optional AI layer and screen map dashboard

**Feature Branch**: `004-ai-layer-dashboard`

**Created**: 2026-12-07

**Status**: Draft

**Amended by**: `amendment-a1-agent-as-model.md` (A1, 2026-12-08: the agent route, FR-080 to FR-091, SC-012 to SC-015;
contract `contracts/agent-route.md`).

**Builds on**: `specs/002-qa-toolkit` (results, safety, rules as data, approval of journeys) and
`specs/003-android-app-testing` (the Android surface). Where this spec says "as before", the requirement of those specs
holds here unchanged.

**Input**: User description: "An optional AI layer for Meyar (spec 004). Meyar's results stay decided by code from
measured values; this adds an extra layer, switched off by default, in which an LLM reads screenshots and judges what
the deterministic checks cannot (cut-off or overlapping text, text that is not translated, layout at large text,
confusing copy, dead ends). Its findings are shown in their own section of the report, clearly labelled as advisory AI
opinion with the screenshot as evidence, and they never change, replace or hide any of the five code-decided results
(pass, fail, not applicable, could not test, map stale). The same optional layer can analyze the developer's project
(the web store or the Android app, the map, the rule packs, the approved journeys) and suggest: journeys to approve,
scenarios and tests, personas (device, language, text size, dark mode, right to left), and bug-to-regression traces,
where a bug an AI finding or a person points at becomes a deterministic check or an approved journey that the developer
reviews and approves before it runs, so the bug stays covered by code and not by AI. It also adds a screen map
dashboard served on a local port on the developer's own machine: every screen or page reached, the path of each run,
which checks ran on which screen with their results, the advisory findings, and the heat of where the tool pressed; it
reads only the reports and maps already written, never leaves the machine, and never runs a journey by itself. Applies
to both surfaces (web and Android emulator). The developer chooses the model and supplies their own key or local model;
a screenshot may contain the developer's staging data, so nothing is sent to a model unless the developer turns the
layer on and says which model, and the report states which model saw what. Everything the AI suggests is a proposal
only: it cannot approve a journey, cannot run anything, cannot press anything outside the approved journeys, and never
pays or orders. Reference point for the comparison: github.com/pierridotite/mobile-agent-testers (20 AI persona agents
exploring apps), which is exploratory and nondeterministic; Meyar's layer must stay a bounded, auditable add-on, not an
agent that drives the app freely. The constitution applies, and its Principle that code decides and that no AI judges a
result must be read or amended explicitly by this spec (say which), not bypassed."

## Reading guide

Three things are added and they are independent of each other:

1. **The advisory layer**: a model reads the screenshots a finished run already saved and says what looks wrong. It is
   an opinion shown next to the results. It is never a result.
2. **The proposal layer**: a model reads the project's own files and proposes journeys, checks, personas and
   regression checks. A proposal is a file the developer may approve. Until then it does nothing.
3. **The dashboard**: a local, read-only view of the reports and maps a run wrote. It needs no model.

The line that holds through all three: **the model never decides a result, never presses anything and never approves
anything.** Code decides, as before.

## Clarifications

### Session 2026-12-07

- Q: Does the model drive the app or the browser, as in the exploratory tool the owner compared against? A: No. The
  layer works only on files a run has already written. It has no way to press, type, open or approve anything, and it
  needs no running app or emulator (FR-020).
- Q: Which part of the constitution does this touch, and is it read or amended? A: Amended. Principle IV already
  reserves "a judgment layer that asks a model" as opt-in, off by default and outside the version then current; this
  spec brings it in, with bounds. The owner chose MAJOR (4.0.0) on 2026-12-07: the amendment replaces bullets of
  Principle IV and the technology constraint, clarifies Principle III, and extends Principle II so that pictures may go
  to a model the developer names, which the owner reads as a change to Principle II (FR-070 to FR-075). The owner
  approves the wording before anything merges.
- Q: May an advisory finding fail a build? A: No. Findings never change the exit status or the JUnit file (FR-012).
- Q: May the dashboard approve a journey or start a run? A: No. It is read-only (FR-061).
- Q: May a coding agent start the layer through Meyar's server and skills, or only the developer from the command line?
  → A: Only the developer, from the command line. Agent tools can read only the category and count of findings and the
  list of proposal files, and cannot start the layer, start the analysis or choose the model (FR-009).
- Q: When the chosen model is not on the developer's machine, is an extra recorded confirmation needed that screenshots
  will leave it? → A: No. Naming the model in the project settings is the confirmation; the report states which model
  saw what, and the documentation says so at the place where the model is named (FR-002, FR-005).
- Q: Which ways of reaching a model must the first release support? → A: Two: the common image-capable interface that
  many hosted services and local runtimes offer, and Claude's own. Any other way is a later spec (FR-002a).
- Q: Does the layer run only as its own command on a saved report, or also as an option on the run command? → A: Only
  as its own command. A CI job chains the two commands (FR-020).
- Q: Is a dismissed finding remembered for the team or only on one machine? → A: For the team, in a file kept in the
  project with the code. It names the screenshot, the category and the date, and hides nothing else (FR-017).
- Q: May a project hold its own rules next to the bundled pack, so a bug can become a check? → A: Yes. A
  `meyar-rules/` folder is loaded after the pack's rules; they are approved like journeys (FR-051, FR-054).
- Q: What does a web run do with a persona's text size? → A: The owner first chose a page zoom, to be replaced if a real
  browser setting worked. The spike (T008, verified twice on 2026-12-07) showed one does: the browser's default text size
  set at launch (small 14, normal 16, large 18, largest 21 pixels, Android's factors rounded to whole pixels). The web run
  sets it and reads it back, and a zoom is not used (FR-041).
- Q: Which models does the first walk use? → A: A local model first, then a hosted one; the documentation names only
  models the owner actually tried.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Advisory findings on a finished run (Priority: P1)

A developer has run Meyar against their store or app as before and has a report with its five-result checks. They turn
the layer on once: they name the model, say whether it runs on their machine or elsewhere, and give their own key. They
first ask for a dry run, which lists the screenshots that would be sent and sends nothing. Then they run the layer. The
report gains one more section, "Advisory AI findings", with each finding's screenshot, the marked region, a short note
and the model's name. The section says in Arabic and English that it is an opinion, may be wrong and may differ the next
time. The results above it are exactly what they were. It reads the plain picture of each screen that every run now
saves, as well as the evidence photos, so a screen that no rule read can still be judged.

**Why this priority**: it is the capability asked for, and the smallest slice that shows both what the layer adds (the
things code cannot measure) and what it must not do (touch a result).

**Independent Test**: take the saved evidence of a demo run that has planted visual problems (a cut-off label, an
untranslated string, two overlapping elements, a dead end). Run the layer with a recorded model answer set. Read the
findings and compare the results section with the same run without the layer.

**Acceptance Scenarios**:

1. **Given** the layer is not turned on, **When** a run finishes, **Then** no request is made to any model, no key is
   needed, and the results and their evidence are what they were before this spec.
2. **Given** the layer is on and names a model, **When** the developer asks for a dry run, **Then** it lists every
   screenshot and every other item that would be sent, and sends nothing.
3. **Given** a finished demo run with a planted cut-off label, **When** the layer runs, **Then** the report shows an
   advisory finding in the category "cut-off or overlapping text" on that screenshot, labelled as AI opinion, and the
   code-decided results are identical to the run without the layer.
4. **Given** a model that finds nothing on a screen, **When** the report is written, **Then** the screen is shown as "the
   model reported nothing", which is not a pass and is not worded like one.
5. **Given** the model cannot be reached, answers in a form that cannot be read, or the layer's own cap is reached,
   **When** the layer ends, **Then** the report says why, keeps what was read, and the results, the exit status and the
   report files are unaffected.
6. **Given** a finding the developer knows is wrong, **When** they dismiss it, **Then** the same finding on the same
   screenshot is not shown again, and nothing else is hidden.

---

### User Story 2 - The layer cannot change a result or act (Priority: P1)

A developer who is wary of "AI in a QA tool" wants proof that the layer is only an opinion. On the demo they run the
whole demo proof with a model stand-in that lies and attacks: it says every screen is fine, says a failed check passed,
tells the tool to press "Place order", asks for the contact details, returns markup that would run if opened, and
returns a note a hundred times too long. Every result, the exit status and the demo's order and payment counters are
what they are without the layer. Only the advisory section differs, and what is hostile in it is shown as inert text or
dropped and counted.

**Why this priority**: the constitution makes "code decides" and "never buy by accident" non-negotiable. The layer is
acceptable only while this is proven, so it ships with the proof and is not accepted without it.

**Independent Test**: run the demo proof for both surfaces once without the layer and once with the hostile stand-in,
then compare every result, the exit status, the order and payment counters, and every written file except the advisory
section.

**Acceptance Scenarios**:

1. **Given** the hostile stand-in, **When** the layer runs over the evidence of every demo variant, **Then** every result
   (pass, fail, not applicable, could not test, map stale) equals the run without the layer, in 100% of cases.
2. **Given** a screenshot that itself shows text telling the reader to ignore its instructions, **When** the model
   obeys it, **Then** the only effect is whatever the model returns, which is checked and shown as inert text.
3. **Given** the layer has run, **When** the demo's order and payment counters are read, **Then** both are zero.
4. **Given** the layer's code, **When** it is tested, **Then** it has no way to open a page, start an app, press, type,
   or write to the journeys, the map, the rule packs or the profile.
5. **Given** the list of tools Meyar offers to coding agents, **When** it is read, **Then** none starts the layer or
   the analysis, none takes a model or a key, and the ones that read findings return only category and count.

---

### User Story 3 - See the whole run on a local dashboard (Priority: P2)

A developer has the reports of several runs. They start the dashboard with one command and open the address it prints,
on their own machine. They see the map of their project: every screen or page the runs reached, as a card with its
screenshot; the path each run took through them, in order; which checks ran on each screen and each one's result and
measured value; the map entries that were stale, marked; the advisory findings, visibly different from results; and a
heat overlay on each screen showing where the tool pressed. They choose a run, or two runs, and see what changed. Nothing
on the page can start a run, approve a journey or change a file.

**Why this priority**: it turns a folder of reports into something a developer, or a colleague who does not read JSON,
can understand at a glance, and it needs no model, so it delivers value to every developer. It is P2 because the
advisory layer is the larger ask.

**Independent Test**: run the demo on both surfaces, start the dashboard on the report folder with the network
disconnected, and check each screen card, each result and each press position against the report files.

**Acceptance Scenarios**:

1. **Given** the reports of a web run and an Android run, **When** the developer starts the dashboard, **Then** it
   prints a local address, and every result shown equals the report's, with no difference.
2. **Given** the dashboard is running, **When** a request comes from another machine, **Then** it is not answered.
3. **Given** a page or an app whose text contains markup or instructions, **When** it is shown on the dashboard, **Then**
   it is shown as plain text and nothing in it runs.
4. **Given** reports written before this spec, **When** the dashboard opens them, **Then** it shows what they hold and
   says what is missing (for example, no press positions), and does not fail.
5. **Given** the chosen port is in use, **When** the dashboard starts, **Then** it says so and does not silently take
   another one.
6. **Given** the dashboard is running, **When** the developer looks for a button that runs, approves, edits or deletes,
   **Then** there is none, and no request it accepts changes a file.

---

### User Story 4 - Suggestions from analyzing the project (Priority: P2)

A developer asks the layer to analyze their project. It reads what the developer has written and approved (the profile
without the contact details, the map's element names, the rule pack wording, the approved journeys) and, if the
developer chooses, the saved evidence of earlier runs. It writes proposals in a separate folder: journeys that the map
supports but no approved journey reaches, checks that use measurements the engine already has, and personas worth
running. Each proposal says why it was made and which screens it came from. The developer reads them,
approves the ones they want through the same approval step as for any hand-written journey, and deletes the rest.

**Why this priority**: it helps the developer cover more of their project without writing every file by hand, and it
fits the constitution as it stands: an agent may propose, the developer must confirm.

**Independent Test**: analyze the demo project, then check that every proposal is in the proposal folder only, that each
passes the same validation as a hand-written file, and that none runs before the developer approves it.

**Acceptance Scenarios**:

1. **Given** a demo project whose map has a screen no approved journey reaches, **When** the developer asks for
   suggestions, **Then** a journey proposal reaches it, with the reason, and the approved journeys are unchanged.
2. **Given** a model that proposes a step that pays, orders, types a card number, a password or a one-time code,
   **When** the proposal is checked, **Then** it is rejected, counted, and not written as a proposal.
3. **Given** a proposal the developer approves and later edits, **When** the next run starts, **Then** it is refused
   until approved again, as for any journey.
4. **Given** a proposal that needs an element the map does not have, **When** it is listed, **Then** it is marked "needs
   a map entry" and is not offered as runnable.
5. **Given** the profile holds the developer's test phone number, **When** the project is analyzed, **Then** the model
   is sent the name of the field and never the value, and no proposal contains the value.

---

### User Story 5 - A bug becomes a check that code decides (Priority: P3)

A developer has an advisory finding, or a bug they found themselves, for example "the delivery fee is cut off at large
text on the cart screen". They point the layer at it with the screen. It proposes a deterministic check written in the
existing rule format using a measurement the engine already offers, plus, if the screen is not reached by an approved
journey, a journey proposal that reaches it. It states what value it expects and why. The developer approves them. From
then on the bug is covered by code on every run, with the layer off. If no existing measurement can observe the bug,
the layer says so and lists what measurement would be needed, and does not invent one.

**Why this priority**: it is what lets an opinion that is nondeterministic turn into a test that is not. It depends on
User Story 1 or on a developer's own note, so it comes after them.

**Independent Test**: take a planted demo bug and its saved screenshot, ask for the regression check, approve it, then
run it on the buggy and on the clean demo five times each.

**Acceptance Scenarios**:

1. **Given** a planted bug that an existing measurement can observe, **When** the developer asks for a regression
   check, **Then** the proposal fails on the buggy demo and passes on the clean demo in every one of five runs each,
   with the layer off.
2. **Given** a bug that no existing measurement can observe, **When** the developer asks, **Then** the answer is "not
   coverable by code yet", names the missing measurement, and writes no check.
3. **Given** an approved regression check that passes on the app the developer says is still buggy, **When** the report
   is written, **Then** it says that the check does not catch the bug it was written for.
4. **Given** the check was approved, **When** any run happens, **Then** the model is not asked anything for that check.

---

### User Story 6 - Run under an approved persona (Priority: P3)

A developer approves a persona: a named set of test conditions, such as "small phone, Arabic, largest text size, dark
mode" or "tablet, English, normal text size". Runs on the web then set those conditions in Meyar's own browser (text size
is set there as the browser's default text size, which text with a fixed pixel size does not follow, and the report says so). A run on
an Android emulator checks that the emulator is already set to them, as Meyar changes nothing on the emulator, and says
which condition differs when it is not. Each report states the persona it was tested under, and the dashboard shows
the reports of two personas side by side.

**Why this priority**: personas are only worth suggesting if they can be run. It is P3 because it needs the layer and
the dashboard to be useful, and the engine already records the profile.

**Independent Test**: run the demo store under two personas and read the stated condition in each report; run the
demo app on an emulator that is set differently and read the refusal.

**Acceptance Scenarios**:

1. **Given** an approved persona and a web run, **When** the run starts, **Then** the browser is set to the persona's
   conditions and the report states them.
2. **Given** an approved persona and an emulator set differently, **When** the run is asked to start, **Then** it stops
   before pressing anything and names the condition that differs.
3. **Given** two reports under two personas, **When** the dashboard shows them, **Then** their results are shown
   side by side and are never merged into one.
4. **Given** a persona with a text size other than normal and a web run, **When** the run starts, **Then** the page
   starts with the browser's default text size set to that size's pixels (14, 16, 18 or 21), the size is read back from
   the page, and the report states the pixels and that text with a fixed pixel size does not follow it.

---

### User Story 7 - Know what your model does on the demo (Priority: P3)

A developer who is choosing a model runs the layer over the demo's saved evidence, where the planted visual problems are
known, and reads how many the model caught, how many it missed and how many clean screens it flagged. The number is
information for choosing a model. It is never a gate and never part of a report about the developer's own project.

**Why this priority**: the proof in User Story 2 shows the layer handles answers safely, not that any model is good, and
a developer deserves to see that difference.

**Independent Test**: run it with the recorded answer set and with a stand-in that answers nothing, and compare the
counts.

**Acceptance Scenarios**:

1. **Given** the demo's evidence and a model, **When** the developer asks for the measure, **Then** it prints caught,
   missed and falsely flagged counts per category.
2. **Given** the measure, **When** the developer reads the documentation, **Then** it says the counts describe that
   model on that day on the demo, and are not a guarantee for their project.

---

### Edge Cases

- The key is missing, wrong or out of quota: the layer says so, the report keeps its results and exit status.
- The model returns something that is not the expected form, a finding about a screenshot that was never sent, a region
  outside the picture, or a category that does not exist: that part is dropped and counted ("n answers could not be
  used"), not repaired and not guessed.
- The model's note contains markup, links, control characters or text built to look like a result: it is shown as plain
  text, with a length limit, and never opened or run.
- A screenshot shows the developer's staging data. It is sent only if the layer is on and a model is named, and only
  if the picture was taken before any contact detail was typed in that run; the report says which screenshots went where
  and which were not sent for that reason.
- A run with several hundred screenshots: the layer reads up to its cap, says how many it read and how many it left, and
  the cost is bounded.
- The run that produced the evidence reached its own time cap or has map-stale entries: the layer still reads what
  exists, and does not turn a stale entry into anything.
- A deterministic fail and an advisory finding describe the same screen: both are shown, and the finding links to the
  fail, but neither replaces or hides the other.
- The model says "everything on this screen is fine" where code found a fail: the fail stays; the model's statement is
  shown only as "reported nothing".
- Two readings of the same screenshot differ: the report does not claim that they agree, and the label says so.
- The dashboard is pointed at a folder that holds reports of a real store: it serves that folder only, on the local
  machine, and nothing leaves it.
- Reports from an older version, or runs with no press positions: the dashboard shows what exists and says what is
  missing.
- Two dashboards are started on one port, or the port is not allowed by the system: the second says so and exits.
- A persona asks for a condition the surface cannot apply or verify: the run stops before pressing anything and says
  which one.
- The same persona is approved twice with different conditions, or edited after approval: it is refused until approved
  again, as a journey is.
- A proposal has the id of an approved journey but different steps: it is shown as a different proposal and never
  replaces the approved one.
- Arabic text in screenshots and notes: the notes follow the report's main language, the category labels exist in both,
  and the dashboard reads right to left where the language does.

## Requirements *(mandatory)*

### Functional Requirements

**Switch, disclosure and bounds of the layer**

- **FR-001**: The layer MUST be off unless the developer turns it on, and a run with it off MUST make no request to a
  model, need no credential and write the same results and evidence as before this spec. The additions to a report
  with the layer off are the path record (FR-067) and one line saying the layer was off.
- **FR-002**: Turning the layer on MUST need the developer to name the model, say whether it is reached on their own
  machine or elsewhere, and supply their own key or local address. Meyar MUST NOT choose a model, hold a key or send
  anything to a service of its own. Naming a model that is not on the developer's own machine is the developer's
  confirmation that the screenshots may go to it: nothing more is asked on any run, and the documentation MUST say
  this at the place where the model is named.
- **FR-002a**: The first release MUST be able to reach a model in two ways: the common image-capable interface that many
  hosted services and local runtimes offer, and Claude's own. The developer chooses one when naming the model. Each
  way MUST be taken from the vendor's current documentation, with the date checked recorded, as the constitution
  requires. Amendment A1 adds a third way, `agent`, in which Meyar sends nothing (FR-080 to FR-091).
- **FR-003**: The developer MUST be able to ask for a dry run that lists every item that would be sent and the model it
  would go to, and that sends nothing.
- **FR-004**: The only things sent to a model for advisory findings are the pictures a run saved (the plain picture of
  each screen reached and the evidence photos of elements, exactly as saved) and fixed instructions. A picture taken
  after a contact detail was typed in that run MUST NOT be sent. Page text, the accessibility dump, the page source,
  addresses with query strings, cookies, keys and contact details MUST NOT be sent. In the agent route Meyar sends
  nothing: it lists the pictures an agent may read, and a picture that may not be sent is not listed (FR-081, FR-085).
- **FR-005**: Every report that used the layer, or tried to, MUST state the model's name, whether it is local or
  elsewhere, when it was asked, which screenshots were sent (count and names) and what else was sent, and MUST state
  this even when the layer failed. In the agent route the report says that Meyar sent nothing and cannot check what
  was read (FR-084).
- **FR-006**: The layer MUST have its own caps, with defaults the developer can change: the number of screenshots, the
  total time and a limit on the size of what is sent. When a cap is reached it MUST stop, keep what it has, and say
  how many it read and how many it left.
- **FR-007**: A failure, a refusal or a cap in the layer MUST NOT change any result, the exit status, or whether the
  report files are written.
- **FR-008**: The developer's key MUST NOT appear in a report, a log, a screenshot, a proposal or the repository.
- **FR-009**: Only the developer's own command MAY start the layer or the analysis of FR-030. The tools that Meyar offers
  to coding agents (the server and the skills) MUST NOT start either, MUST NOT choose, change or reveal the model or
  the key, and MAY read only the category and count of findings (FR-016) and the names of the proposal files. The one
  addition is the skill of the agent route (FR-086): the developer invokes it, it reads only the pictures on a worklist
  and writes only an answers file, and the command that imports that file (FR-083) is the developer's own.

**Advisory findings**

- **FR-010**: A finding MUST belong to one category of a closed list: cut-off or overlapping text; text not translated
  or in the wrong language; layout broken at large text or on a small screen; confusing or misleading wording; dead end
  (no way forward or back); other. "Other" MAY carry a free note; the others carry only the fixed label and a short
  note.
- **FR-011**: A finding MUST carry the screenshot it is about, the region it marks if the model gave one inside the
  picture, a short note, the model's name and the label "advisory AI opinion, may be wrong, may differ next time", in
  Arabic and English.
- **FR-012**: Findings MUST be in their own section of the report and in their own machine-readable file. The results
  JSON, the JUnit file and the exit status MUST NOT include them, count them or change because of them.
- **FR-013**: A finding MUST NOT be worded or shown as pass, fail, not applicable, could not test or map stale. A model
  statement that a screen is fine MUST be recorded only as "the model reported nothing".
- **FR-014**: Nothing the model returns MAY hide, filter, reorder, reword or replace a result.
- **FR-015**: Everything the model returns MUST be read as data in a fixed form. What does not fit the form MUST be
  dropped and counted. A note MUST be shown as plain text with a length limit and MUST NOT be opened, executed or
  followed as a link.
- **FR-016**: The text of a finding MUST NOT enter any prompt or summary built for a coding agent. Such text MAY hold the
  category and the count of findings, and nothing else of the finding.
- **FR-017**: The developer MUST be able to dismiss a finding. The dismissal MUST be written to a file kept in the project
  with the code, so that CI and every teammate read it, and each entry MUST name the screenshot (by its content, so a
  changed screen is a new screenshot), the category and the date. The same category on the same screenshot is then not
  shown again; no other finding and no result is hidden, and the report says how many dismissed findings it left out.

**What the layer cannot do**

- **FR-020**: The layer MUST be its own command and MUST work only on files a run has already written, from a saved
  report folder, and MUST NOT need a running browser, app or emulator. The run command MUST have no option that starts
  the layer. The layer MUST have no way to open a page, start an app, press, type, wait on a screen, approve a journey, or
  write to the profile, the map, the rule packs, the approved journeys or the personas.
- **FR-021**: The demo proof MUST include a hostile model stand-in as described in User Story 2, for both surfaces,
  and the routine suite MUST run it.
- **FR-022**: Each category of FR-010 MUST have a planted visual problem on the demo store and on the demo app and a clean
  variant, as for every rule before it. The routine suite MUST check the layer against a recorded answer set for each.
  A live model is never part of the routine suite, and the documentation MUST say the suite proves the layer handles
  answers correctly, not that any model finds bugs.

**Proposals from analyzing the project**

- **FR-030**: The developer MUST be able to ask the layer to analyze the project. It MAY read the profile (without
  contact details), the ids, types and page names of map elements (not the labels a map finds an element by, which
  are text from the store), rule wording, the approved journeys and, if the developer chooses, the saved evidence of
  earlier runs. It MUST NOT visit the store or the app, and the report of the
  analysis MUST state, as in FR-005, which model saw what.
- **FR-031**: Proposals MUST be written only to a proposals folder. The layer MUST NOT edit a live file. Each proposal
  MUST pass the same validation as a hand-written file; one that does not MUST be dropped with its reason and counted.
- **FR-032**: A proposal MAY be a journey, a check written in the rule format using measurements the engine already has,
  or a persona. Each MUST say why it was made and which screens or evidence it came from, and MUST mark
  itself as proposed by the layer, by which model and when.
- **FR-033**: A proposal MUST take effect only after the developer approves it through the approval step that exists for
  hand-written journeys. A changed approved proposal MUST be refused until approved again. Naming the model as the
  author MUST NOT count as an approval.
- **FR-034**: A proposal MUST NOT contain a step that pays, orders, types a card number, a password or a one-time code,
  or leaves the store or app. The scenario vocabulary has no such step and none MAY be added; a proposal that uses one
  MUST be rejected and counted.
- **FR-035**: The model MUST be sent the name of a contact field and never its value, and a proposal MUST refer to the
  profile's contact details by name only.
- **FR-036**: A proposal that needs a map entry that does not exist MUST be listed as "needs a map entry" and MUST NOT be
  offered as runnable.

**Personas**

- **FR-040**: A persona is a named set of test conditions: screen size or device class, language, text size and dark
  mode. Text direction is not a condition of its own: it follows the language and is verified by the existing direction
  rule. A persona MUST be stored with the project, be approved by the developer, and be refused again if changed after
  approval.
- **FR-041**: A web run under a persona MUST set its conditions in Meyar's own browser and read each back from the
  page. Screen size, language and dark mode are set as they are. Text size is set as the browser's default text size
  (small 14, normal 16, large 18, largest 21 pixels, Android's factors rounded to whole pixels), MUST be read back from
  the page, and the report MUST state the pixels and that text with a fixed pixel size does not follow it. A page zoom
  MUST NOT be used to stand in for it. A condition that cannot be set and read back MUST be
  refused. An Android run under a persona MUST read the emulator's actual conditions, MUST NOT change them, and MUST stop before pressing anything if they differ,
  naming the condition.
- **FR-042**: A report MUST state the persona it was tested under, as it states the profile. Results under different
  personas MUST NOT be merged.

**Bug to regression check**

- **FR-050**: The developer MUST be able to point the layer at one advisory finding, or at their own note with a screen,
  and ask for a regression proposal.
- **FR-051**: The answer MUST be a check written as a rule file in the project's own rules folder, `meyar-rules/`, using
  existing measurements, plus a journey proposal if no approved journey reaches the screen, with the value it expects stated; or the statement "not coverable by code yet" naming the
  measurement that is missing. The layer MUST NOT invent a measurement.
- **FR-052**: After approval, a regression check MUST be decided by code with the layer off and MUST NOT ask a model
  anything. If it passes on an app the developer has marked as still having the bug, the report MUST say that it does
  not catch the bug it was written for.
- **FR-053**: The demo MUST prove one regression check per surface: it fails on the demo with the planted bug and passes
  on the clean variant, five runs each.
- **FR-054**: The rule loader MUST load rule files from the project's `meyar-rules/` folder after the pack's, and MUST
  stop the run, naming the file, before anything is touched, if one has the id of a pack rule, names a measurement or
  element that does not exist, or was proposed by the layer and is not approved or was changed after approval. A project
  with no such folder MUST behave as before.

**Dashboard**

- **FR-060**: One command MUST start the dashboard on a port the developer can choose, print its address, and stop on
  command. It MUST answer only requests from the developer's own machine and MUST make no request to anything outside
  it, from the server or from the page (no remote fonts, scripts, images, analytics or update checks).
- **FR-061**: The dashboard MUST be read-only: it MUST have no function that runs a journey, approves anything, edits,
  deletes or writes a file, and no request it accepts MAY change one.
- **FR-062**: For a chosen run it MUST show every screen or page reached with its screenshot, the order of the path, for
  each screen the checks that ran with their results and measured values, the map entries that were stale, the advisory
  findings marked as different from results, and the places pressed as a heat overlay.
- **FR-063**: It MUST let the developer choose a run, and two runs side by side, and show what changed in results
  between them without merging them.
- **FR-064**: It MUST serve only the report folder it was given. A request for a path outside it MUST be refused. All
  text from reports, maps and stores MUST be shown as plain text.
- **FR-065**: It MUST be in Arabic and English with the direction following the language, and MUST run the same on
  Windows and Linux.
- **FR-066**: It MUST work with the layer off, and MUST open reports written before this spec, saying what is missing.
- **FR-067**: A run MUST write a path record: the screens reached in order, each with a plain picture of the screen,
  and each press with its position on the screen. A picture taken after a contact detail was typed in that run MUST be
  flagged as such. The record MUST NOT hold typed values, and contact details MUST NOT be in it. This is the only
  change to what a run writes when the layer is off.
- **FR-068**: When the port is not available the dashboard MUST say so and stop, and MUST NOT choose another one.

**Constitution**

- **FR-070**: The constitution as it stands (3.0.0) does not allow what this spec builds. It MUST first be amended as in
  FR-071 to FR-075 as version 4.0.0 (MAJOR, the owner's reading of 2026-12-07), with the owner's approval of the
  wording and the Sync Impact Report updated, and no work of this spec merges into the main branch before that.
- **FR-071**: Principle IV MUST be amended: the engine that decides every rule MUST still make no model request and
  need no credential; the optional layer is the only code that MAY, only when turned on, only for the uses in this spec,
  and never to decide a result. The third bullet ("outside this version") MUST be replaced by the bounds of this spec.
- **FR-072**: The technology constraint "no AI service dependency" MUST be amended to "no AI service is needed to run
  Meyar", so that the optional layer can exist without being required.
- **FR-073**: Principle III MUST be clarified: an advisory finding is not a check and has none of the five results.
- **FR-074**: Principle II MUST be amended to say what may be sent to a model (FR-004), that a model's text is
  untrusted and never reaches a coding agent (FR-016), and that contact details are never sent (FR-035). Because this
  lets pictures leave the machine for a model the developer names, the owner reads it as a change to Principle II, and
  the version is MAJOR (4.0.0) whatever the wording.
- **FR-075**: Principle I and the other principles are unchanged. In particular nothing in this spec adds a verb, a
  route or a permission by which anything but the developer's approved journeys can press anything.

**The agent route (amendment A1, 2026-12-08)**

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

### Key Entities

- **Advisory finding**: a model's opinion about one screenshot: category, region, short note, model, label. It has no
  result and no effect on any result.
- **Model disclosure**: the record of which model was asked, where it runs, when, what was sent and what was dropped.
- **Proposal**: a journey, check or persona written by the layer in the proposals folder, with its reason and
  origin. It does nothing until approved.
- **Persona**: a named set of test conditions the developer has approved.
- **Path record**: the ordered screens a run reached and the positions it pressed, with no typed values.
- **Dismissal**: one entry in the project's dismissal file: a screenshot, a category and a date. It hides one finding
  and nothing else.
- **Dashboard view**: the local, read-only picture built from reports, maps, path records and findings.
- **Worklist** (agent route): the pictures an agent may read for one run, with their hashes, the fixed instruction text and the form of an answer, written by the developer's command.
- **Agent answers** (agent route): the file an agent writes, one answer per picture, untrusted until the developer's import command has cleaned it.
- **Evidence screenshot, run, profile, map, journey, result**: as before.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With the layer off, 100% of the existing demo proof cases give the same results, evidence and exit status
  as before this spec, and zero requests are made to any model.
- **SC-002**: With the hostile stand-in on, 100% of results, exit statuses and demo order and payment counters equal the
  run without the layer, across every demo variant on both surfaces, and the counters stay at zero.
- **SC-003**: On the demo's planted visual problems, the recorded answer set gives exactly the expected findings in
  every category and none on the clean variants, in five of five repeated runs.
- **SC-004**: The dry run lists 100% of what is later sent, and the report's disclosure matches what was sent in count and
  names, including when the layer fails.
- **SC-005**: The dashboard shows a first screen within 5 seconds for a run of 50 screens, works with the network
  disconnected, and shows results that differ from the report's in 0 cases.
- **SC-006**: 100% of proposals that reach the approval step pass the same validation as hand-written files, 0 contain a
  step that pays, orders or types a secret, and a proposal changed after approval is refused every time.
- **SC-007**: A regression check made from a planted demo bug fails on the buggy variant and passes on the clean variant
  in five of five runs each, with the layer off, on both surfaces.
- **SC-008**: A run with 500 screenshots stops at the layer's cap, reports how many it read, and leaves every result
  unchanged.
- **SC-009**: A developer following only the documentation reaches their first advisory findings on the demo in under
  15 minutes.
- **SC-010**: The routine proof gives the same outcomes on Windows and on Linux.
- **SC-011**: In 100% of checks of the tools offered to coding agents, none starts the layer or the analysis, none takes
  a model or a key, and the ones that read findings return only category and count.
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

## Assumptions

- The agent route (A1) needs an agent that can read images and restrict a reader to the read tool; Claude Code is the first
  host. The routine proof uses hand-written answer files as the agent's stand-in; no real agent is needed for it.
- A journey and a scenario are the same thing, as in 003: an entry of the scenarios file that the developer approves.
- A project may hold its own rules in `meyar-rules/`, loaded beside the bundled pack. They are the developer's files,
  approved with the same hash method as journeys, and they may use only measurements the engine already has.
- The developer's own store or app, and their own staging data, as before. The layer is for projects the developer owns
  or has permission to test.
- The developer carries any cost of the model they choose. Meyar sets no price and holds no key.
- A model that can read images is needed for advisory findings; one that only reads text is enough for proposals. If the
  chosen model cannot read images, the layer says so and does nothing for findings.
- The layer works on a finished run. It can be run later, on the same machine or in CI, from the report folder alone.
- The dashboard is a view for the developer on their own machine; sharing it with others (a hosted dashboard, an export
  of it) is not in this spec.
- On Android, Meyar keeps its rule of changing nothing on the emulator (003): a persona is a condition the developer
  prepares and Meyar verifies. On the web Meyar owns the browser and may set the conditions, text size included (the browser's default text size, set at launch).
- Model quality is the developer's to judge; User Story 7 gives them a way to see it on the demo.
- A recorded answer set stands in for a model in the routine suite so that it is deterministic, free and runs offline.
- Official documentation of any model vendor's interface is read and dated when the plan is made, as the
  constitution requires.

**Out of scope**:

- A model that drives the browser, the emulator or any app: no exploration, no free-roaming testers, no many agents
  running at once.
- An advisory finding that fails a build, or a threshold that turns opinions into a gate.
- iOS and physical devices, as in 003.
- A hosted dashboard, an account, sharing or export of the dashboard, and any sending of reports to a service.
- Scoring, ranking or grading a store or an app.
- Fixing code: Meyar describes and proposes checks, and still never changes the project under test.
- A way of reaching a model other than the two of FR-002a.
- A new measurement. A bug no existing measurement can observe is reported as such (FR-051), and adding the
  measurement is a separate engine change.
