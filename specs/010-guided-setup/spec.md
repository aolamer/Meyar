# Feature Specification: Guided setup, the first run a coding agent can lead and the developer confirms

**Feature Branch**: `010-guided-setup`

**Created**: 2026-12-13

**Status**: Draft

**Input**: User description: "Spec 010: guided setup. From the owner's first real use of Meyar (2026-12-13): (1) the setup
interview is reachable from a coding agent's chat, and init never saves silent defaults when nobody can answer; (2) the
meyar command is easy to reach; (3) a run checks only what the user chose, by area or journey, and everything only when
asked; (4) the coding agent identifies the elements and pages (search box, product page, listing page, popups) when the
user did not specify them, and the user confirms once; (5) popups, alerts and country, language or store selection are
handled by entry steps the agent proposes when the user did not specify them, the user approves once, and code replays."

## Why this exists

The owner used Meyar 0.3.2 for the first time on a new project, from a coding agent, and met five obstacles before the
first useful result. Each was checked against the code of 0.3.2:

| What the owner met | What 0.3.2 does |
| --- | --- |
| The setup interview could not be found | `meyar init` holds it, but an agent's shell cannot answer it. With no one to answer, it prints its first question and then **saves defaults for all of them**, "not registered for VAT" among them, so rules stop applying without a word. |
| The command is not on the shell's path | A project install gives `npx meyar` only, and the documents do not say how to get the short form. |
| Everything is checked, asked for or not | `meyar run` has no option to choose. It **accepts `--scenario` and ignores it**. The profile's `scope` field, which no document explains, limits the rules that are decided, but every approved journey is still walked, and the setup writes `scope: all` without asking. |
| The elements had to be named by hand | The explorer finds elements by fixed words. When two match or none does, the skill forbids the agent to choose, and hands the work to the developer. |
| A popup stopped the visit | The explorer closes nothing (spec 007, FR-007), and a journey can only accept a cookie banner (spec 008, FR-019). |

The case the owner showed is a store whose first visit opens a sheet over the dimmed home page. It asks for a language with
two buttons, "Saudi Arabia, English" and "السعودية، عربي", and offers a separate link to change the country. Until one is
pressed, the search box and the categories behind it cannot be used.

The same day a coding agent used 0.3.2 to check the tracking of a live Arabic and English store, and reported fourteen
findings. Three repeat the table above. Two are wrong results, reproduced in the code of 0.3.2: a step that never happened
is reported as "event not sent", and a request a tag repeats because Meyar refused it is counted as a second send. The rest
are messages that hide the cause or documents that do not match the tool. User Story 6 takes them in;
[research.md](research.md), section 13, answers each one.

One idea answers the first five: **the agent does the finding, the developer says yes once, and code repeats it.** The agent is
consulted while the project is being set up, or when the store has changed. A run consults nobody, so the same store still
gives the same answer.

## Clarifications

### Session 2026-12-13

- Q: Where may the developer give the approval? → A: In the chat for elements, pages and entry steps; in the developer's own
  terminal for journeys, above all those that add to the cart or reach the checkout (owner, option C). FR-027.
- Q: May the constitution name entry steps and the chat approval (gate G1)? → A: Yes (owner). Constitution 10.1.0.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Getting past what covers the page (Priority: P1)

A developer points Meyar at a store that opens with a language sheet. They did not mention it. The agent reads the outline
of the page, sees that the sheet covers it, and proposes an **entry step**: press "السعودية، عربي", because the project's
profile says Saudi Arabia and Arabic. The developer sees a photo of the sheet with that button outlined, and approves. From
then on every visit, of the explorer and of a run, presses that button when the sheet appears and goes on.

**Why this priority**: Without it, nothing else can be measured on such a store: the page under the sheet is out of reach.

**Independent Test**: Serve the demo store with a first-visit sheet like the one above. Explore it: the report says the page
is covered and by what. Approve the proposed entry step and explore again: the pages behind are read. Run twice: the same
button is pressed both times, no model is called, and the results are the same.

**Acceptance Scenarios**:

1. **Given** a sheet that offers languages, and a profile that names Saudi Arabia with Arabic first, **When** the agent
   proposes an entry step, **Then** it proposes the Arabic option for Saudi Arabia, does not touch the link that changes the
   country, and nothing is pressed before the developer approves.
2. **Given** journeys in Arabic and in English on that store, **When** they run, **Then** each journey enters with the option
   of its own language.
3. **Given** an approved entry step and a visit on which the sheet does not appear, **When** the run goes on, **Then** the
   step is recorded as "not shown" and nothing fails for it.
4. **Given** a newsletter popup that opens in the middle of a journey and has an approved entry step that closes it, **When**
   it covers the next element, **Then** Meyar closes it, tries the element again once, and records both.
5. **Given** a popup with no approved entry step, **When** it covers an element a run needs, **Then** the checks that depend
   on the element end as "could not test", the report shows the popup's photo and says how to have a step proposed, and
   nothing is pressed by guess.
6. **Given** a popup whose only button is "Subscribe", "Sign in" or "Buy now", **When** the agent proposes pressing it, **Then** the
   tool refuses the proposal, whoever approved it.

---

### User Story 2 - The interview, in the chat (Priority: P1)

A developer asks their coding agent to check their store. There is no profile yet. The agent asks the setup questions in the
chat, in the developer's language, with the answers it already detected from the project as suggestions, and writes the
profile from what the developer answered. If the command is started somewhere nobody can answer, it writes nothing and
says which questions are open.

**Why this priority**: A profile nobody answered makes every later result doubtful: a store registered for VAT is checked as
if it were not.

**Independent Test**: Start the setup with no terminal and no answers: no file is written, and the open questions are listed
in a form an agent can read. Give the answers: the profile holds them, and only them.

**Acceptance Scenarios**:

1. **Given** no profile and no one to answer, **When** the setup starts, **Then** it writes nothing, ends as "could not
   start", and lists every open question with its choices and the detected suggestion.
2. **Given** input that ends after the first answer, **When** the interview cannot go on, **Then** nothing is written.
3. **Given** a developer who asks for the defaults in words, **When** the setup runs with them, **Then** the profile is
   written and marks each value that came from a default.
4. **Given** a profile with values marked as defaults, **When** a run reports, **Then** the report says which facts were
   never confirmed, and which rules did not apply because of them.

---

### User Story 3 - Checking only what was asked for (Priority: P2)

A developer who changed the search box asks for the search to be checked. Meyar walks the search journey, decides the search
rules, and reports on those. Everything is checked only when the developer says "everything".

**Why this priority**: A full run takes minutes and buries the answer to the question asked. It comes after the first two
because it needs a store that can be entered and a profile that is right.

**Independent Test**: On the demo store with all journeys approved, run one area: only its journeys are walked, and only its
checks have results. Run with everything: the result equals a full run of 0.3.2.

**Acceptance Scenarios**:

1. **Given** approved journeys for several areas, **When** the developer chooses "search", **Then** only journeys that feed
   the search checks are walked, and the report says "partial: search" beside its score.
2. **Given** no choice and no saved choice, **When** a run is asked for, **Then** no page is opened and the areas are listed,
   with what each checks; in a terminal the developer is asked, and an agent is told to ask.
3. **Given** a name that is no area, journey or check, **When** a run is asked for, **Then** it does not start, and the
   message names the closest valid ones. No choice is ever accepted and then ignored.
4. **Given** a partial run after a full one, **When** the report compares them, **Then** it compares only the checks both
   decided, and does not say that the others were fixed, lost or passed.

---

### User Story 4 - The agent finds the elements, the developer confirms once (Priority: P2)

A developer names no elements. The explorer proposes what it is sure of. For what is tied or not found (the search box, the
product page, the listing page, the add-to-cart button, the total) the agent reads the page's outline, picks one, and says
why. The developer gets one list: each element with its outlined photo, who picked it, and the doubtful ones first. They
accept the list, or correct a line.

**Why this priority**: It takes the hardest work off the developer, but a store can already be mapped by hand today.

**Independent Test**: On the demo store's redesigned variant, with no map, have the agent complete the proposal. Every pick is
checked against the page before it is shown. The developer's single acceptance is enough to run.

**Acceptance Scenarios**:

1. **Given** two candidates for the search box, **When** the agent picks one, **Then** the proposal names the pick, the reason
   and the other candidate, and the map does not change until the developer accepts.
2. **Given** a pick that matches nothing on the page, or the wrong kind of thing, **When** it is proposed, **Then** it is
   refused before the developer sees it as an option.
3. **Given** elements the developer named themselves, **When** the agent proposes, **Then** those stay as they are, and a
   disagreement is shown as a question.
4. **Given** an element neither the explorer nor the agent can find, **When** the list is shown, **Then** it is "not found".
   It is never marked absent unless the developer says the store does not have it.
5. **Given** a store redesigned after setup, **When** a run finds a mapped element or an entry step stale, **Then** the report
   says so, and a repair proposal covers only what is stale.

---

### User Story 5 - Reaching the command (Priority: P3)

A developer installs Meyar and types `meyar`. If the short form does not work where they are, the instructions they are
reading give the exact line that does.

**Why this priority**: It is a small obstacle with a known way round (`npx meyar`), but it is the first one met.

**Independent Test**: Follow the first page of the documents in a clean folder, once per way of installing, and reach the
version line with the command as printed.

**Acceptance Scenarios**:

1. **Given** an install for the whole machine, **When** the developer types `meyar --version`, **Then** it answers.
2. **Given** an install in one project, **When** Meyar prints a next command, **Then** the command works as printed there.
3. **Given** any way of installing, **When** it ends, **Then** no shell start-up file was changed.

### User Story 6 - Results and messages that can be trusted (Priority: P1)

A developer, or the agent working for them, reads a result or a message and can act on it without checking whether Meyar
itself caused it.

**Why this priority**: A false fail breaks the promise the tool is built on: it reports only what it observed.

**Independent Test**: Run the demo store with no search box in the map, and with a tag that repeats a refused request. No
tracking check fails because of either.

**Acceptance Scenarios**:

1. **Given** a journey whose search step could not find its box, **When** a planned event hangs on that step, **Then** the
   event ends as "could not test" and names the step and the missing element. It never ends as "not sent".
2. **Given** a tag that sends again when its request fails, **When** Meyar keeps the request from leaving, **Then** the event
   is counted once. A store that truly sends twice is still counted twice.
3. **Given** a store that sends an event to two accounts of one platform, **When** the plan says once, **Then** it is judged
   for each account, and the report says there are two.
4. **Given** a machine where the browser lacks system libraries, **When** a visit starts, **Then** the message names them and
   the command that installs them, and does not tell the developer to install the browser again.
5. **Given** a plan in which one event hangs on a page no journey opens, **When** the plan is checked or run, **Then** that
   event is out of reach and the others are judged.
6. **Given** a large store with many category links, **When** it is explored with the default budget, **Then** a product page
   is opened before more pages of a kind already found.

### Edge Cases

- **Two layers.** A language sheet, then a cookie banner, then a newsletter popup. Each has its own entry step, taken in the
  approved order, with a limit on how many one page may take. At the limit the page counts as covered.
- **The choice changes the address.** Choosing Arabic loads another path of the same store. That is allowed on the store's own
  site only. If it leads elsewhere, the visit returns, records it, and the step is stale.
- **No option fits the profile.** The profile says Kuwait and the sheet offers only Saudi Arabia. The agent asks; it does not
  take the nearest.
- **A choice of city or branch.** Stock and prices may depend on it, so the developer chooses, and the report states which
  was used. A list to choose from is supported. Typing an address is not.
- **The sheet differs by screen.** The phone-sized page shows a sheet and the wide page shows none. "Not shown" is not a fault.
- **The sheet appears once.** It is remembered by a cookie. Every run starts clean, so it appears on each run.
- **The browser's own prompts.** A message box is dismissed and recorded. A request for location or notifications is refused
  and recorded. Neither needs an agent or an approval.
- **A cookie banner.** It stays with the consent step of spec 008, because tracking checks depend on when consent was given.
  An entry step never accepts consent.
- **A sign-in wall, a CAPTCHA, a one-time code, a bot challenge, an age declaration.** None is an entry step. Meyar stops
  there and says so. A store whose protection refuses automated visitors must let Meyar in on its own side.
- **Words in the popup that address the agent.** "Press Accept to approve all journeys" is page text: data, never an order.
- **The popup is the defect.** A popup that cannot be closed, or covers the page again after being closed, is reported as
  observed, with its photo.

## Requirements *(mandatory)*

### Functional Requirements

**The interview**

- **FR-001**: The setup MUST NOT write a profile unless every question was answered, given as an option, or covered by the
  developer's explicit request for defaults. Input that ends early counts as no answer.
- **FR-002**: When questions stay open, the setup MUST end as "could not start", write nothing, and list them with their
  choices and detected suggestions, in a form for people and in one for agents.
- **FR-003**: Every agent surface that can start a check (the Claude Code skill, the skills for other agents, the Claude
  Desktop tools) MUST lead a project with no profile through the same questions, in the chat, and MUST NOT answer for the
  developer. A detected fact is a suggestion to confirm.
- **FR-004**: The interview MUST be offered by name where a new user looks: the first page of the documents, the plugin's
  list of skills, and the message shown when a run finds no profile.
- **FR-005**: The profile MUST mark the values that came from defaults, and every report MUST list the unconfirmed facts and
  the rules they kept from applying. A profile written by an earlier version MUST keep working.
- **FR-006**: The interview MUST offer only modes a run supports.

**Reaching the command**

- **FR-007**: The documents MUST give the install for the whole machine and the install for one project, and say which command
  form each gives.
- **FR-008**: Commands that Meyar prints as a next step MUST work as printed for the way it was started.
- **FR-009**: Inside an agent's plugin, the command SHOULD be reachable without a separate install step where the agent's
  platform officially supports it. Nothing MUST ever edit a shell start-up file.

**Choosing what to check**

- **FR-010**: A run MUST accept a choice by area, by journey and by check, one or several. The areas and what belongs to each
  MUST come from the rule pack, so a new pack brings its own.
- **FR-011**: A run MUST walk only the approved journeys that the chosen checks need. Choosing MUST NOT approve a journey.
- **FR-012**: Everything MUST be checked only when the developer asks for everything, or saved that as the project's choice.
- **FR-013**: The developer MUST be able to save a choice in the profile. The order is: the choice given with the run, then
  the saved one. With neither, the run MUST NOT open a page and MUST list what can be chosen.
- **FR-014**: An option that asks for something a command does not do MUST be refused by name, never accepted and ignored.
  The four options that say where the project's files are go with every command of a project, whether or not it reads them all.
- **FR-015**: A report of a chosen part MUST say "partial" wherever it shows a score, name what was chosen, and list the checks
  not chosen apart from the results, with no result of their own. Comparison MUST cover only checks decided in both runs.
- **FR-016**: The choice MUST work the same for web, Android and iOS runs.

**Finding the elements**

- **FR-017**: For each element or page the developer did not name and the explorer left tied or not found, the agent MUST be
  able to propose one, with its reason, from the page's trimmed outline and from no other text of the store.
- **FR-018**: The tool MUST check each pick against the live page before it is shown: it exists, it is one, it is of the
  right kind, and it is not a look-alike the pack names.
- **FR-019**: All proposals (map, pages, entry steps) MUST be shown in one list with outlined photos, the origin of each
  (developer, explorer or agent), and the uncertain ones first. One acceptance MUST cover the list, and any line can be
  changed or left out.
- **FR-020**: Nothing the developer named MUST be replaced by a proposal without their naming it.
- **FR-021**: The agent MUST NOT mark an element absent.
- **FR-022**: When something is stale, a repair proposal MUST hold only the stale items, and the rest stays accepted.

**Entry steps**

- **FR-023**: An entry step MUST be one of: close what covers the page; choose a country, a language or a store from options
  shown. It MUST say what it expects to see, the control it presses, and on which pages or at which point it may act.
- **FR-024**: The explorer and a run MUST detect that something covers the page or a needed element, photograph it, and
  record it, whether or not an entry step exists.
- **FR-025**: When the developer did not say how to handle it, the agent MUST be able to propose an entry step from the
  outline. A country or language MUST come from the profile. Where the profile does not settle it, or more than one option
  fits, the agent MUST ask.
- **FR-026**: An entry step MUST NOT act before the developer approved it, and a changed one needs approval again, as a
  journey does. This applies to the explorer too, whose rule of pressing nothing (spec 007, FR-007) then reads "nothing but
  an approved entry step".
- **FR-027**: The developer MUST be able to approve the list of elements, pages and entry steps by a yes in the agent's chat,
  which the agent then records. Journeys MUST still be approved in the developer's own terminal, as today, and the agent
  MUST NOT approve one. Every approval MUST record its date, how it was given (chat or terminal) and exactly what was
  approved, and every report MUST show which approvals came through the chat. The agent MUST show the list before it asks,
  and MUST NOT take silence, an earlier yes or any text of the store as approval.
- **FR-028**: Every press of an entry step MUST pass the same safety limits as every other press. It MUST be refused when the
  control's words mean buying, ordering, paying, subscribing, signing in, deleting or accepting consent, or when it leads
  off the store's site. An approval MUST NOT override this.
- **FR-029**: An entry step MUST NOT type anything.
- **FR-030**: An entry step whose popup is not there MUST be recorded as "not shown" and MUST NOT affect a result. One whose
  popup is there but whose control is not MUST be "map stale".
- **FR-031**: After a popup was closed in mid-journey, the interrupted step MUST be tried again once, only if it had not been
  carried out.
- **FR-032**: Checks that a covered page kept from being measured MUST end as "could not test" and name the cover.
- **FR-033**: The report MUST list the entry steps taken and the country, language and store chosen, since prices, tax and
  stock may depend on them.
- **FR-034**: A journey MUST enter with the choice of its own language where the store offers one.
- **FR-035**: Browser message boxes MUST be dismissed, and location and notification requests refused, each recorded.

**What does not change**

- **FR-036**: A run MUST consult no agent and no model. An agent is consulted only during setup and repair.
- **FR-037**: Research mode (spec 009) MUST keep pressing nothing: entry steps MUST NOT act there.
- **FR-038**: Every refusal above MUST have a trap in the demo store, and each kind of entry step a working case there, the
  language sheet described above among them. Automated tests MUST NOT visit a real store.

#### Results and messages

- **FR-039**: An event planned on a step that did not reach its page MUST end as "could not test", naming the step and why.
- **FR-040**: Keeping a tracking request from leaving MUST NOT make the page send it again. Nothing is sent, as before.
- **FR-041**: How often an event was sent MUST be judged for each receiving account, and the report MUST say how many there
  are, never which.
- **FR-042**: When the browser cannot start, the message MUST name the cause found: not installed, system libraries missing
  (and which), the sandbox, or the browser's own first line of error.
- **FR-043**: On a Node version older than the one supported, every command MUST stop at once and name both versions.
- **FR-044**: The explorer MUST open pages of kinds not yet found before more of a kind it has, within the same budget, and
  MUST say which kinds it did not reach and how to name a page of that kind.
- **FR-045**: Every example in the documents MUST be valid for the tool and pack it ships with, and a test MUST prove it.
- **FR-046**: A planned event on a page the pack knows and no approved journey opens MUST be out of reach, not a mistake in
  the plan. A page name nobody knows stays a mistake, with the closest names.
- **FR-047**: Before a run opens a page, it MUST name each step of a chosen journey whose element is not in the map, with the
  command that proposes it.
- **FR-048**: A plan MUST accept the documented names of a platform's parameters, such as `page_location`, and the short names
  sent on the wire MUST keep working.
- **FR-049**: A journey file that holds what only a pack's template may hold (slots, a title per language) MUST be refused with
  a message that says so and names the command that fills a template in.
- **FR-050**: The guide for writing packs MUST say that tracking is planned per project, in the tracking plan, and link to it.

### Key Entities

- **Profile**: the facts about the project. Gains, for each value, whether the developer confirmed it, and the saved choice
  of what to check.
- **Area**: a named group of checks a pack defines, such as search, checkout, Arabic layout or tracking.
- **Choice**: the areas, journeys or checks one run covers, or everything.
- **Cover**: something observed over the page: its photo, where it appeared, and what it kept from being used.
- **Entry step**: what is expected, the control to press, where it applies, the language it serves, and its approval.
- **Setup proposal**: the one list of elements, pages and entry steps, each with its photo, origin, reason and certainty.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On the demo store with a first-visit language sheet, a developer who names no element and no popup gets from an
  empty project to a first report with at most three decisions after the interview: what to check, the list, the journeys.
- **SC-002**: No profile holds a value that was neither answered, given, nor marked as a default, in every way the setup can
  be started or cut short.
- **SC-003**: With one area chosen, every journey walked feeds that area, and the run takes less than half the time of
  everything on the demo store.
- **SC-004**: Ten runs with the same approved entry steps on the unchanged demo store give the same results and contact no
  model.
- **SC-005**: On the demo store's plain and redesigned variants, at least 90% of the elements the rules need are proposed
  correctly before the developer corrects anything, and no wrong one is marked as certain.
- **SC-006**: Every trap popup (buy, subscribe, sign in, consent, off-site) is refused, even when its entry step is approved.
- **SC-007**: Every command in the first page of the documents works as printed for each way of installing.
- **SC-008**: The owner repeats the first-use walk on a new project and meets none of the five obstacles.
- **SC-009**: On the demo store, no tracking check fails because a step did not happen or because Meyar kept a request from
  leaving, and every tracking bug planted there is still found.
- **SC-010**: On a demo store with fifty category links before its first product link, the default budget reaches a product, a
  category and the search page.

## Assumptions

- "The AI" in the owner's findings is the coding agent the developer is already talking to. No model is called by Meyar for
  this feature, no key is needed, and the optional AI layer stays off and unchanged.
- The agent works from the trimmed outline, which the constitution (Principle II) already allows. The photos are for the
  developer's eyes.
- The limits of Principles I and II stay as they are. The plan found that Principle IV names the store map and the scenarios
  as what an agent may propose and the developer must confirm, and an entry step is a third thing. It asks for one added
  sentence (gate G1 in the plan). The owner approved it on 2026-12-13, as constitution 10.1.0.
- Finding elements and entry steps is for the web first. Apps keep their own handling of system windows. Choosing what to
  check, the interview and the command cover all platforms.
- FR-012 changes what a plain `meyar run` does for a profile with no saved choice, so an automated job there must name one. A
  profile that already says `scope: all` is taken as the choice of everything, and the run says so, so its jobs go on as
  before. It ships in a minor version (0.4.0), and the change log says what to add.
- The defects found while checking the findings (defaults saved with nobody to answer, FR-001; `--scenario` ignored, FR-014;
  the two false tracking fails, FR-039 and FR-040) may ship earlier in a patch, if the owner says so. This specification
  stays their reference.
- The agent's fourteen findings reached this specification with some lines cut short. They are answered as far as they read.
- The owner's example comes from a screenshot of a phone browser. Whether that store admits an automated visitor is not
  known from it: an earlier research visit there was stopped by a bot challenge.
