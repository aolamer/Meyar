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

**Added the same day** (owner, "add this to spec 010"): "a product clicked from search and added to cart based on this search
term and bought because of the search, how can a developer track this scenario, could the purchase events be supervised by the
user for completing the journey?" And then: "search to cart is an example, Meyar should support such dynamic journeys for other
scenarios as well", and "enable sandbox payment methods on UAT or development environment, and for production for specific
payment methods it could be handover in addition to automated within the limits". User Stories 7 to 10.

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
- Q: Where does following a sale from the search to the order belong? → A: In this specification (owner). User Stories 7 and 8.
- Q: Must the person walk the whole journey to check the order? → A: No (owner). Meyar walks to the payment step and hands over. The
  approved wording of Principle I says that Meyar presses nothing in that window at all, so it needed one more change, which the owner
  approved (gate G5). Constitution 12.0.0.
- Q: May a card paid by a person after a handover go on to the bank's own page (gate G6)? → A: Yes (owner). Nothing is read or kept there.
  Constitution 13.0.0.
- Q: May a sandbox test open the live store once, to see that the mark is not there? → A: No (owner). The mark is made for one host instead.
- Q: How long does the confirmation that a store takes test orders only hold? → A: 90 days (owner).
- Q: May a desktop tool give pictures of the store to the agent? → A: Yes, and it says so openly (owner).
- Q: Which gateways first? → A: Moyasar, Tap, HyperPay and Paymob (owner).
- Q: May Meyar place orders itself? → A: Yes, with sandbox payment methods on a UAT or development store. On a live store a person
  orders by handover for the methods named, and Meyar also by itself, within limits, for those who still need it (owner). All in
  this specification (owner: "make everything in spec 10"). User Stories 9 and 10. Gate G5: yes to all three (owner).
- Q: Is User Story 7 about the search? → A: No (owner). The search is one example. It covers any scenario a shopper can walk without
  signing in or paying.
- Q: May a person complete a purchase on a test store while Meyar watches (gate G4)? → A: Yes (owner). Constitution 11.0.0.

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

### User Story 7 - Any scenario as a journey, and what must follow it (Priority: P2)

A developer says what a shopper does, in their own words: "clicked a product in the search, added it because of that", "added from
you may also like", "came through the Ramadan banner", "used a coupon", "switched to English half way". The agent writes it as a
journey, made of general steps, and writes down what must hold: which event, which detail must follow the product from one event
to the next, which number on the page must change. The developer reads the steps and approves them once in their terminal. From
then on code walks it, the same way each time.

Sales that begin with a search are the first example, not the feature. The same steps and the same **chain** serve a
recommendation, a banner, a filter, a coupon or a campaign link, with nothing new to build.

**Why this priority**: Every store has journeys of its own, and nobody can list them in advance. In 0.3.3 a journey has seven steps,
each for one purpose, so most scenarios cannot be written at all. And a detail dropped between two events breaks the report a
store spends its money by, while each event alone looks right.

**Independent Test**: On the demo store, the ten scenarios of [contracts/journeys.md](contracts/journeys.md) are walked from journey
files alone. Each passes on the clean store, and each fails on a variant in which the one thing it watches is broken.

**Acceptance Scenarios**:

1. **Given** a scenario the pack does not know, **When** the developer describes it and the agent drafts it, **Then** the tool
   checks the draft and proposes a journey made only of known steps, and nothing of it runs before the developer approved it.
2. **Given** an approved journey that opens an item of a list, **When** it runs, **Then** the item is reached by pressing it as a
   shopper does, not by its address, whichever list it is.
3. **Given** a chain whose later event lacks a detail the first one had, **When** the run ends, **Then** that link fails and names
   the event and the detail. It never shows the shopper's words.
4. **Given** a cart that held another product, **When** a chain follows one product, **Then** only that product decides it.
5. **Given** a control the pack has no name for, **When** a scenario needs it, **Then** the project names it, the developer confirms
   it on a photo as any element, and a journey can use it.
6. **Given** a journey that applies a coupon, **When** the total on the page does not go down, **Then** the project's own check
   fails with both amounts.
7. **Given** a scenario with a part no journey may do, such as signing in or paying, **When** it is proposed, **Then** the proposal
   names that part and the reason, and keeps the rest.
8. **Given** a chain that ends with the order, **When** a run ends, **Then** the links up to the checkout are judged, and the order's
   link is out of reach, with the way to check it.
9. **Given** a control whose words mean buying, or whose meaning is unclear near the checkout, **When** an approved journey asks to
   press it, **Then** it is refused.

### User Story 8 - Meyar walks to the payment step, a person places the order (Priority: P3)

Meyar never buys. The developer may, on their own test store. They start a **watched journey** in their terminal and confirm that the
store takes test orders only. A window opens, and Meyar walks the approved journey in it, from the first page to the payment step,
as in any run. There it **hands over**: from that moment it can press and type nothing, and the developer chooses the test payment and
places the order. Meyar goes on recording the tracking events, holds them back as in every run, and then judges the whole
chain, from the first click to the order: sent, once, with the details it carries.

The person's part is the one step Meyar may not take, about a minute. A scenario that needs a person earlier, such as signing in, can be
handed over at its first page instead.

**Why this priority**: The order is the event a store cares about most and the only one a run cannot reach. It comes last because it
needs a person, and a change to the first principle of the constitution. Orders that Meyar places itself are User
Story 9, and orders on a live store User Story 10.

**Independent Test**: On the demo store, a scripted stand-in for the person only chooses cash on delivery and places the order, after
Meyar walked the search example to the payment step. The chain passes on the clean store, and fails with a tag that sends the
order twice and with one that drops the list.

**Acceptance Scenarios**:

1. **Given** a store whose stage is live, or with no dated confirmation that it takes test orders only, **When** a watched
   journey is asked for, **Then** no window opens and the message says why.
2. **Given** an approved journey, **When** it is watched, **Then** Meyar walks it to the payment step under every limit of a run, and
   says clearly in the window and the terminal that it is the person's turn.
3. **Given** the window was handed over, **When** anything asks Meyar to press, type, choose or submit in it, **Then** it is refused,
   and nothing can take the window back.
4. **Given** a journey that stopped before the payment step, **When** it ends, **Then** nothing is handed over and the report names the
   step, as a run does.
5. **Given** the person completed the order and the event was sent twice for it, **When** it ends, **Then** the order's link
   fails with "sent twice".
6. **Given** the person closed the window before the order, **When** it ends, **Then** the order's link is "could not test". It is
   never "not sent".
7. **Given** a watched journey ended, **When** the report is written, **Then** it says which part Meyar walked and which a person did,
   it has no score, and it holds no card detail, contact detail or search word, and no picture from after the handover.
8. **Given** a coding agent, **When** it wants a purchase checked, **Then** it can give the developer the command, and cannot
   start or confirm it.

### User Story 9 - Meyar places the order itself in a sandbox (Priority: P3)

A team has a UAT or development store whose payment gateway is in test mode. They name the sandbox payment methods, put Meyar's mark on
that store, and approve a journey that ends with an order. Meyar then walks it to the end with nobody present, after every
release if they like: signs in with the test account, pays with the gateway's published test card, and judges the order's event with
the rest of the chain.

**Why this priority**: It turns the one check that needs a person into one that runs by itself, where no money can move.

**Independent Test**: On the demo store with its mark and a fake gateway in test mode, the search example runs to the order ten times
unattended and passes. Without the mark, or with a live key, no order is placed.

**Acceptance Scenarios**:

1. **Given** a marked sandbox and a gateway that shows test mode, **When** an approved order journey runs, **Then** one order is placed and
   every link of the chain is judged, the order's included.
2. **Given** a store that a file calls a sandbox but that does not carry the mark, **When** it runs, **Then** it stops before the order.
3. **Given** a gateway with a live key, **When** the payment step is reached, **Then** no card is typed.
4. **Given** several payment methods, **When** the developer names them all, **Then** one journey each places one order each, and the
   report compares the order's event between methods.
5. **Given** a payment the gateway declines in a test, **When** it ends, **Then** an order's event that was still sent is a fail.

### User Story 10 - Testing orders on the live store, within limits (Priority: P4)

Some things are only true in production: the real gateway, the real tags. The developer names, for their live store, the payment methods
that a person completes by handover, and, if they still need it, those Meyar may use by itself: only with a test account, for a test
product, up to an amount, so many times a day. They confirm it in their terminal, and each run asks once more.

**Why this priority**: The most valuable proof and the most dangerous one. It comes last, after the same steps have been proven in a
sandbox.

**Independent Test**: On the demo store playing a live one, an order within the limits is placed once and listed as open. Each limit
broken by one unit, and each trap of [contracts/orders.md](contracts/orders.md), places none.

**Acceptance Scenarios**:

1. **Given** a method named for handover, **When** the journey reaches the payment step of the live store, **Then** a person completes it,
   told beforehand that the order is real.
2. **Given** an automatic method, a valid permission and a total within the limit, **When** it runs, **Then** one order is placed and
   its number is in the report and in the list of open orders.
3. **Given** a total above the limit, or one that changed just before the press, **When** the order would be placed, **Then** it is not.
4. **Given** an order still open after a day, **When** another automatic one is asked for, **Then** it is refused until the developer says
   the first was settled.
5. **Given** a coding agent or a CI job, **When** it asks for an order on the live store, **Then** it is refused.
6. **Given** a limit that was edited after the permission, **When** a run starts, **Then** the permission is void.

### Edge Cases

- **The press gets no answer.** The order may exist. It is listed as "state unknown", and nothing is pressed again.
- **The sandbox sends real messages, or is joined to the real stock.** Meyar cannot know. The documents tell the developer to check.
- **The mark was copied to another address, the live store's included.** It is made for one host and proves nothing on another. A sandbox
  test never opens the live store, so Meyar does not report the copy; a run on the live store stops when it finds one.
- **The balance ends in mid-month.** The store refuses the method: "could not test", naming the method.
- **The shopper comes back from the bank.** A mark kept in the browser may be lost on the way to a payment page and back. The
  chain finds it: the order's event lacks the details the cart event had.
- **The same product, reached twice.** Clicked in the results, then opened from a category and added there. The last click before
  the cart is the one followed.
- **A list that changes.** Recommendations and results differ from day to day. A journey names a place in the list, not a product, and
  the report says which page it landed on. When the list is shorter, the step is "map stale" and nothing after it is judged.
- **The item is sold out.** The product page has no add-to-cart control: the journey stops there as "could not test", not as a fault.
- **A scenario with nothing to judge.** It is walked and reported step by step, with "nothing was checked", and adds no score.
- **A favourite that asks to sign in.** The journey stops at the sign-in page and says so.
- **The agent misunderstood the scenario.** The developer sees the steps as text, with the words of each control, before approving.
  A changed journey needs approval again.
- **The order's event is sent by the store's server.** Meyar sees the browser only. The link is out of reach, as the plan
  declares, in a watched journey too.
- **The confirmation page is loaded again.** A second event with the same order number counts as a second send.
- **The payment page is on another site.** Until the handover the window may go to the one checkout site the developer named and no other.
  After it the person's payment may go on to the gateway's and the bank's pages. Meyar reads and keeps nothing there.
- **No screen.** A watched journey needs a window. On a server without one it stops at once and says so.
- **"Because of the search."** A chain shows that the product bought was the one clicked in that list, not why it was bought.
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

#### Any scenario as a journey, and what must follow it

- **FR-051**: A journey MUST be able to open an item of any list shown (results, a category, recommendations, banners, favourites, the
  cart) by pressing it, by its place, under the same safety limits and the same approval as every press.
- **FR-052**: A tracking plan MUST be able to say what an event's products hold: a detail is there, or has a given value.
- **FR-053**: A tracking plan MUST be able to name a chain: a first event, the later ones in order, what is followed (one product,
  all products, or the journey alone), and the details each later event must carry unchanged. No event, list or detail is built in.
- **FR-054**: Each link of a chain MUST be one check with exactly one result. A link that fails MUST name the event and the detail
  that is missing or different, and MUST NOT show the values.
- **FR-055**: A chain that follows a product MUST be decided by that product only, from the last first event before the next one.
- **FR-056**: A link whose event a run cannot reach MUST be out of reach with its reason. For an order the report MUST name the
  watched journey as the way to check it.
- **FR-057**: The documents MUST show how a developer sends details that follow a product: which events, where to keep them until the
  order, and that contact details a shopper typed into the search must be removed. They MUST say what a chain does not prove.
- **FR-067**: The steps of a journey MUST be general. Besides those of today: open an item of a list, choose an option, open the
  cart, set a quantity, remove from the cart, apply a coupon, switch the language, go back, and press a control the project named.
  A new scenario made of them MUST need no change to Meyar.
- **FR-068**: A project MUST be able to name elements of its own, confirm them like any other, and use them in journeys, in its own
  checks and in the tracking plan.
- **FR-069**: An agent MUST be able to draft a journey from the developer's words. The tool MUST check every step, element and page
  of the draft without opening the store, and MUST say which part of the scenario no journey can do, and why.
- **FR-070**: A drafted journey MUST NOT run before the developer approved it in their own terminal, where they see every step and
  the words of every control it presses.
- **FR-071**: The general press MUST be refused when the control's words mean buying, ordering, paying, subscribing, signing in,
  deleting or accepting consent, when it has no words, when it sends a form with a field to type in, when it leaves the store, while
  a control that leads to the checkout is visible, and from the checkout on. Neither an approval nor a file of the project can override this.
- **FR-072**: Outside an order test, a journey MUST type nothing but search words, a coupon code written in the journey, the developer's own contact
  details, and a number from 1 to 10 in the cart's quantity field.
- **FR-073**: What a page shows MUST be checkable across the steps of one journey, by a check of the project, such as a total before
  and after a coupon, from the values of that journey alone. A journey with nothing to judge MUST say so.

#### A watched journey

A **handover** is the moment Meyar gives its window to a person and can never act in it again. A **watched journey** is a journey on a test
store that ends in a handover (`meyar watch`). An **order test** is any journey that ends with an order: a watched journey, an order by Meyar in
a sandbox, or one on a live store, by handover or within limits.

- **FR-058**: In a watched journey Meyar MUST walk the approved journey to the payment step under every limit of a run, and hand the
  window over there, or at its first page when no journey is named. The handover MUST first end Meyar's ability to act, at whichever page it
  happens. From the handover on it MUST NOT press, type, choose or submit
  anything. No journey, map, entry step, plan, agent or model may act in the window, and nothing MUST be able to undo a handover.
- **FR-059**: It MUST start only from the developer's own terminal, with a question answered there each time, for a store whose
  profile is not live, not an audit and not research, and holds a confirmation, at most 90 days old, that the store takes test orders only.
- **FR-060**: No agent surface MUST be able to start, confirm or answer it. A surface MAY show the command to the developer.
- **FR-061**: The window MUST show at all times whether it is Meyar's turn or the person's, and that Meyar is watching, and the developer MUST be able to end it by closing it.
  It MUST end by itself after a time limit.
- **FR-062**: Tracking requests MUST be recorded and kept from leaving as in every run, the order's event included.
- **FR-063**: After the handover it MUST NOT take a picture, and MUST NOT keep what was typed, page text, card details or contact details. It keeps
  what a run keeps of a tracking event: the details the plan names, with identifying ones never kept. The payment MAY go on to the
  gateway's and the bank's own pages. There it MUST read, keep and photograph nothing, and records only that the store was left and whether
  it was returned to.
- **FR-064**: Whether the order was completed MUST be asked of the person at the end, and the report MUST mark the answer as the
  person's word. The report MUST name the store, the total read before the handover and the profile. Without a yes, an event of the order that was not seen MUST end as "could not test".
- **FR-065**: Its results MUST stand apart from a run's: labelled with what Meyar walked and what a person completed, with no score, and never compared
  with or added to a run's results.
- **FR-066**: The network MUST stay open at the payment step only once Meyar's ability to act in that window has ended for good, and
  only in a watched journey or an order test. A test MUST prove both.

#### Order tests

- **FR-074**: A journey that ends with an order MUST be able to run by itself on a sandbox store, with the sandbox payment methods the
  developer named, and nobody present.
- **FR-075**: A store MUST be taken for a sandbox only on proof found on its pages just before the order: the mark the developer put
  there, made for that host, and, for a card, the gateway's own sign of test mode. What a file says MUST NOT be enough. A sandbox test MUST
  NOT open the live store, and a run on the live store MUST stop when that store carries a mark.
- **FR-076**: Meyar MUST type only card numbers and one-time codes that a gateway publishes for tests. There MUST be no way to give it
  another card.
- **FR-077**: On a live store, a person MUST be able to complete the order by handover for the methods the developer named.
- **FR-078**: On a live store, Meyar MUST place an order by itself only for a method the developer named and the store limits to a
  balance, with the test account, for the products named, within a limit for each order, each day and the number of orders.
- **FR-079**: All limits MUST be checked again immediately before the press, by reading the page. When one cannot be read or anything
  differs, Meyar MUST NOT press. It MUST press at most once and MUST NOT try again.
- **FR-080**: Automatic orders on a live store MUST need a permission given in the developer's terminal, for this machine, for at most 30
  days, void when a limit changes, and one more answer for each run. No agent, CI job, file or option can give either.
- **FR-081**: Meyar MUST keep a list of the orders it placed, written before each press, MUST count it against the day's limits, and MUST
  refuse a further automatic order on a live store while an earlier one is open for more than a day.
- **FR-082**: Meyar MUST be able to sign in with a test account whose name and password come from the environment. It MUST stop at a
  one-time code, a CAPTCHA or another site's sign-in. They MUST NOT appear in a file, a log, a picture, a prompt or an agent's answer.
- **FR-083**: Before each order on a live store, and in its report, Meyar MUST say what it cannot hold back: invoice, stock, loyalty
  points, messages, and events the store's server sends.
- **FR-084**: No command but the one for order tests MUST be able to order. Every limit of Principle I stays as it is for the others.
- **FR-085**: An order test MUST judge what a run judges, the order's event and chain links included, and its report MUST say where the
  order was placed, by whom, with which method and for how much.

### Key Entities

- **Profile**: the facts about the project. Gains, for each value, whether the developer confirmed it, and the saved choice
  of what to check.
- **Area**: a named group of checks a pack defines, such as search, checkout, Arabic layout or tracking.
- **Choice**: the areas, journeys or checks one run covers, or everything.
- **Cover**: something observed over the page: its photo, where it appeared, and what it kept from being used.
- **Entry step**: what is expected, the control to press, where it applies, the language it serves, and its approval.
- **Scenario**: what the developer says a shopper does. It becomes one journey and what must hold on it.
- **Project element**: a control or a value of this store that the pack has no name for.
- **Chain**: a first event, later ones, what is followed, and the details carried along.
- **Watched journey**: a journey Meyar walks to the payment step and a person completes on a test store while Meyar records the events: when, how it ended, the
  person's word on the order, and the links of the chains it decided.
- **Order test**: a journey that ends with an order, in a sandbox or on a live store, by Meyar or by a person.
- **Permission**: the developer's dated yes to automatic orders on a live store, bound to the limits and to one machine.
- **Open order**: one Meyar placed and the developer has not yet called settled.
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
- **SC-011**: On the demo store, every planted break of a chain (a detail dropped, changed, or put on the wrong product) is found
  and named, and the clean store passes ten times out of ten.
- **SC-012**: In every watched journey of the tests, Meyar makes no press and types nothing after the handover, the tracking sink receives
  nothing, and a search of every file written finds no card number, contact detail or search word.
- **SC-013**: The owner completes one test order on a test store of their own and gets a verdict on the order's event.
- **SC-017**: On the demo store's sandbox, ten unattended order journeys place exactly ten orders and judge every one of them.
- **SC-018**: Every trap of contracts/orders.md places no order, in every run of the suite, and no test orders anywhere but on the demo
  store.
- **SC-019**: The owner runs one unattended order on their own UAT store and gets a verdict on the order's event.
- **SC-014**: The ten example scenarios run on the demo store from files alone: no line of Meyar's own code names any of them. Each
  finds its planted bug.
- **SC-015**: A real agent, given five scenarios in plain words that are not among the examples, drafts at least four that the tool
  accepts without a correction by hand, and the part no journey can do is named in each that has one.
- **SC-016**: Every trap control (buy, order, pay, subscribe, sign in, no words, beside the checkout) is refused in an approved journey.

## Assumptions

- "The AI" in the owner's findings is the coding agent the developer is already talking to. No model is called by Meyar for
  this feature, no key is needed, and the optional AI layer stays off and unchanged.
- The agent works from the trimmed outline, which the constitution (Principle II) already allows. The photos are for the
  developer. Two desktop tools also give them to the agent, and say so (the owner's decision of 2026-12-13).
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
- User Stories 8 to 10 needed a second change to Principle I (gate G5). The owner approved it on 2026-12-13, as constitution 12.0.0.
- Which methods may be automatic on a live store (store credit and gift card) was the agent's proposal, because the store itself
  limits them to a balance. The owner approved it with gate G5.
- A gateway's pages say how its test keys look (Moyasar: `pk_test_`, read on 2026-12-13) but not how a page shows test mode. The
  evidence for each gateway is measured before it goes in the pack; one without evidence is for handover only.
- A test account that signs in with a code sent to a phone cannot be used by Meyar alone. A person can do it by a handover at the
  first page.
- "Dynamic" means that the developer makes up the scenario, not that a run decides on the way. A run still replays approved steps.
- Chains work for every platform whose requests Meyar reads, and for an app's debug log. The new steps and watched journeys are for
  the web first.
- Google's pages read on 2026-12-13 link a list to a later purchase but do not state the rule, so a chain asks that every event
  carries the details itself.
- A watched purchase needed a change to Principle I (gate G4). The owner approved it on 2026-12-13, as constitution 11.0.0.
- The agent's fourteen findings reached this specification with some lines cut short. They are answered as far as they read.
- The owner's example comes from a screenshot of a phone browser. Whether that store admits an automated visitor is not
  known from it: an earlier research visit there was stopped by a bot challenge.
