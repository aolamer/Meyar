# Feature Specification: Tracking and API checks

**Feature Branch**: `008-tracking-and-api-checks`

**Created**: 2026-12-10

**Status**: Draft

**Builds on**:

- `specs/002-qa-toolkit`: journeys and their approval, the safety layers of a web run (the request filter and the
  payment latch), the five results, the report and its comparison with the previous run.
- `specs/003-android-app-testing`, `specs/005-ios-app-testing` and `specs/006-production-app-runs`: the app surface,
  the declared backend and the production levels.
- `specs/007-store-explorer`: the explorer, its two passes and its proposals.

Where this spec says "as a run does", the requirement that holds for a web run in spec 002 holds here.

**Input**: The owner described two ways a project would use Meyar:

1. "for live project start using meyar, they run the explorer once, and run it for validation, then on each new
   feature or deployment they run the new feature test on frontend and check backend apis for frontend to make, and
   run full testing optionaly"
2. "martech expert have list of ga4 or media platforms triggered events with specific events and parameters, run the
   test vs each deployment or weekly to make sure all events fire properly"

A gap analysis of the current main (`b64ecb4`) followed. Then the owner asked: "start /speckit-specify for spec 008 and
010 together at once". This spec holds both: spec 008 as proposed (the web: the store's own calls and tracking events)
and spec 010 as proposed (apps: the analytics debug log). The planned spec 009 (more journey steps) stays separate,
except for the consent step, which this spec needs.

**The problem.**

- **The store's own calls.** A web run checks what the page shows. It does not see the calls the page makes to the
  store's backend while a journey runs. A product page can look right while its delivery estimate call fails. Meyar
  keeps a list of the requests it refused, and nothing else.
- **Tracking.** A martech expert keeps a list of the events GA4 and the ad platforms must receive, with their
  parameters. Today they check it by hand in each platform's debugger, after each deployment. Meyar does not read a
  tracking event at all, on the web or in an app.

**What the owner decided (2026-12-10).**

- On a live store, tracking requests are recorded and then blocked by default. A run never adds sessions, carts or
  conversions to the store's analytics or ad accounts.
- A journey may accept the cookie-consent banner, so tags that wait for consent can fire.
- Meyar may read an app's analytics debug log in the emulator and the Simulator. This needs a constitution amendment
  (FR-041).

## Clarifications

### Session 2026-12-10

- Q: On a live store, are tracking requests sent or blocked? A: They are recorded and then blocked by default
  (owner, 2026-12-10). FR-012.
- Q: May a journey accept the cookie-consent banner? A: Yes (owner, 2026-12-10). FR-019.
- Q: May Meyar read an app's analytics debug log? A: Yes (owner, 2026-12-10), with the constitution amended first.
  FR-033 and FR-041.
- Q: Does "check backend APIs" mean that Meyar calls the store's APIs itself? A: No. Meyar watches the calls the page
  makes during approved journeys and never sends a request the page did not send. This was the recommendation of the
  gap analysis, and the owner's next message did not change it. FR-001.
- The analysis (2026-12-11) changed six details: a fail always carries a measured value (FR-018); "network open"
  means tracking requests could be recorded (FR-018, story 2); "before consent" fails only when the journey later
  found and pressed the banner (FR-021); store text is kept in a file of its own (FR-027); the proposal is measured
  after both exploration passes (story 6, SC-008); and `fill contact` is a step kind (FR-016).
- The plan (2026-12-11) changed four details, listed in `plan.md` under "Spec changes this plan needs", P1 to P4: which
  step an unload beacon belongs to, named calls in a `calls` part of the map, the demo store's tracking sink, and the
  names of the two commands.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The store's own calls during a journey (Priority: P1)

A developer deploys a feature. Their CI runs `meyar run` against the staging store, walking the approved journeys.
While each step runs, Meyar records the calls the page makes to the store's own site: the address pattern, the method,
the status, the time taken, and whether the call failed. It also counts the errors the page writes to the browser's
console. Rules read these numbers. The pack ships two: no store call fails during a journey, and the page writes no
console error. The developer names the calls they care about in the store map, for example the delivery estimate on
the product page, and a rule checks that the call was made and answered.

**Why this priority**: Owner scenario 1 names the backend APIs as part of every deployment check. A failing call is a
real defect that the screen often hides. Watching costs no extra request to the store, so it is safe on any stage.

**Independent Test**: On the demo store with the planted bug "the delivery estimate call answers 500", run the
approved journeys. The rule fails, and the report names the step, the call's address pattern and the status. On the
clean demo store, the same run passes.

**Acceptance Scenarios**:

1. **Given** an approved journey that opens a product page, and a store call on that page that answers 500, **When**
   the run walks the journey, **Then** the rule "no store call fails" fails on that step, with the address pattern,
   method and status as evidence.
2. **Given** a named call in the map that the product page never makes, **When** the run reaches the product page,
   **Then** the rule for that call fails with "not made". If the step did not reach its page, the result is "could
   not test", never "fail".
3. **Given** any run, **When** it ends, **Then** Meyar has sent no request of its own to the store beyond the page
   loads and presses of the approved journeys.

---

### User Story 2 - A martech expert's tracking plan, checked on the web (Priority: P1)

A martech expert writes a tracking plan: one file that lists, for GA4 and each ad platform (Meta, TikTok, Snap, Google
Ads), the events the store must send, the parameters each must carry, and the journey step that should send it. For
example: `add_to_cart` to GA4 after the add-to-cart step, with `currency` equal to `SAR` and `value` equal to the price
Meyar measured on the product page. Meyar walks the approved journeys, records every tracking request, blocks it, and
checks each planned event. A store that sends its events to its own site, or to its own tagging server, names that
address in the plan with the format the requests use.

**Why this priority**: This is owner scenario 2. Comparing an event's value with the price on the page is a check no
platform debugger does, and it rests on what Meyar already measures.

**Independent Test**: On the demo store, which sends GA4-format and Meta-format events to its own tracking sink,
run with the example plan. Each planted bug fails exactly its event: an event never sent, `value` without VAT,
the wrong currency, a missing parameter. The clean store passes all six. No tracking request leaves the browser.

**Acceptance Scenarios**:

1. **Given** a plan event `add_to_cart` with `value` equal to the product price, **When** the store sends `value`
   without VAT, **Then** the check fails, showing the value sent and the price measured.
2. **Given** a plan event that the store never sends after its step, **When** the step reached its page, the network
   could record tracking requests for the whole wait and consent was in the state the plan asks for, **Then** the
   check fails with "not sent". Otherwise it is "could not test", with the reason.
3. **Given** a plan event Meyar can never reach, such as `purchase`, **When** the plan is loaded, **Then** Meyar says
   so before the run starts. The event's result is "could not test" with the reason "Meyar never places an order",
   never "fail".
4. **Given** a live store, **When** the run ends, **Then** the report says how many tracking requests were recorded
   and blocked, and the store's analytics received none of them.

---

### User Story 3 - Accepting the cookie banner, and nothing before consent (Priority: P2)

Many stores load their tags only after the shopper accepts cookies. A journey may now start with a consent step that
presses the banner's accept button, found through the map like any other element. Without that step, a plan can also
check the opposite: no ad-platform event is sent before consent.

**Why this priority**: Without consent, a consent-gated store sends nothing, and every plan event would be "could not
test". The check "nothing before consent" matters for the Saudi personal data protection law, though Meyar is not a
lawyer and the report says so.

**Independent Test**: On the demo store in its "consent required" variant, a journey with the consent step passes the
plan, and the same journey without it reports each event as "could not test: consent not given". On the planted bug
"a pixel fires before consent", the check "nothing before consent" fails.

**Acceptance Scenarios**:

1. **Given** a journey whose first step accepts consent, **When** the banner is on the page, **Then** Meyar presses
   the mapped accept button and records the press in the report.
2. **Given** a consent step, **When** the mapped element's label does not carry a consent word of the pack, or does
   carry an action word of the safety lists, **Then** the step is refused and the journey stops, as any refused step
   stops it.
3. **Given** a consent step, **When** no banner is shown, **Then** the step is recorded as "no banner" and the journey
   goes on.

---

### User Story 4 - Every deployment, or every week (Priority: P2)

The martech expert and the developer run the same checks on each deployment and on a weekly schedule, from CI. The
report's comparison with the previous run lists each event and each call whose result changed, so "the Meta
`AddToCart` stopped since last week" is one line.

**Why this priority**: Tags break silently when a theme, a tag container or a consent tool changes. A weekly run finds
that before the next campaign report does.

**Independent Test**: Two runs on the demo store, the second with one event broken. The comparison names that event,
and only it, as changed from pass to fail. The CI example with a weekly schedule is checked by the examples' own test.

**Acceptance Scenarios**:

1. **Given** a previous report, **When** a planned event changes from pass to fail, **Then** the comparison lists it
   with both results.
2. **Given** the CI example, **When** it is copied into a project, **Then** it runs on each push to main and once a
   week, and exit code 1 fails the job when a check fails.

---

### User Story 5 - Tracking events in an Android or iOS app (Priority: P2)

A developer installs a debug build of their app in the emulator or the Simulator. Meyar switches on the analytics
debug log for that app only, walks the approved journeys, reads the events the log shows, and checks them against the
same tracking plan. An app cannot hold events back as a browser can, so the report says the events were sent to the
analytics account the build is set up for.

**Why this priority**: The owner's scenario covers apps, and many Saudi stores sell mostly through apps. It comes after
the web because it needs a constitution amendment and a debug build.

**Independent Test**: The demo Android app and the demo iOS app write events in the analytics debug-log format. A
journey on each, with a plan of four events, passes on the clean app and fails exactly the planted event on each bug.

**Acceptance Scenarios**:

1. **Given** a debug build and an approved journey, **When** the run walks it, **Then** each planted event is read from
   the log, with its parameters, and checked.
2. **Given** a build whose debug log shows nothing, **When** the run ends, **Then** every plan event is "could not
   test: the app's analytics log showed nothing", and the report says how to turn the log on for that build.
3. **Given** an app run, **When** the report is written, **Then** it says that the app's events were sent, not held
   back, and to which kind of backend the run was declared.

---

### User Story 6 - A first tracking plan from what was seen (Priority: P3)

A martech expert has no plan file yet. After an exploration or a run, Meyar proposes a plan from the events it
recorded: each event, the step or page where it was seen, and the names of its parameters, with no values. The expert
edits it and keeps it as the plan.

**Why this priority**: Writing a plan from nothing is slow, just as writing the map by hand was. It is useful, but the
checks work without it.

**Independent Test**: Explore the demo store in both passes, with the cart allowed and the example journeys approved,
then ask for a proposed plan. It lists every event the demo store sent during the exploration, each with its parameter
names and the step where it was seen, and no parameter values.

**Acceptance Scenarios**:

1. **Given** a run that recorded events, **When** the developer asks for a proposed plan, **Then** Meyar writes it to
   a proposal file and changes no existing plan.
2. **Given** the proposal, **When** it is read, **Then** it holds parameter names only, never a value that was sent.

---

### User Story 7 - The owner's own store and apps (Priority: P2)

The owner checks matgrk.goibrand.com and the iBrand apps. The web store sends no tag from the browser on its home,
category and product pages when no consent was given, and it posts to its own address `/_storefront/client-log`. The
plan names that address and its format.

**Why this priority**: The demo store proves correctness. Only a real store proves that the plan's endpoints and
formats are flexible enough.

**Independent Test**: An owner walk on matgrk.goibrand.com with a plan the owner writes, and an owner walk on an
iBrand app debug build. Each event is pass, fail or "could not test" with a reason, and no tracking request reaches
the store's analytics from the web walk.

**Acceptance Scenarios**:

1. **Given** the matgrk plan, **When** the walk runs on the live store, **Then** every request to the named endpoint is
   recorded and blocked, and the report lists what was seen.

---

### Edge Cases

- **Several events in one request.** One GA4 request can carry several events. Each is read and checked on its own.
- **Events sent while leaving a page.** A tag often sends as the page unloads. Such a request counts for the step that
  opened the page it was sent from (plan, P1).
- **Late events.** A tag may send a few seconds after the page loads. Each step waits a bounded time for planned
  events (FR-017), and the time cap still holds.
- **Sent twice.** An event sent twice for one step is recorded twice. A plan may say how many times it should be sent,
  for example once. Otherwise any number of one or more passes.
- **After the payment latch.** Once payment options are on screen, Meyar refuses every request that is not a plain
  read. Tracking requests are refused in any case, so they are still recorded: an event sent on the payment step can
  still be checked (FR-014).
- **The store sends its events to its own server.** Tagging servers and first-party endpoints are read when the plan
  names their address and format. What a server forwards to the platforms afterwards cannot be seen from the browser,
  and the plan check says so for an event marked server-side.
- **Identifying data.** A request may carry a hashed email, a phone, a user id or a client id. FR-026 applies.
- **Unknown format.** A request goes to a planned address in a format Meyar cannot read. It is recorded as
  "unreadable", and the events planned on it are "could not test".
- **Third-party scripts fail to load.** A tag script is blocked by the store's own settings or fails to load. Its
  events are "not sent" only if tracking requests could be recorded and the script was requested. Otherwise they are
  "could not test".
- **A call to the store that the page aborts.** A call the page itself cancels is not a failure. A call that gets no
  answer before the step's wait ends is recorded as "no answer".
- **Calls the run refused.** A store call that Meyar's own safety layers refused is never counted as a store failure.
- **Bot wall.** The run stops at a wall as it does today. The checks of steps not reached are "could not test".
- **App log noise.** Other apps on the emulator write to the log. Only the app under test's lines are read.
- **A plan for a platform the run cannot read.** For example a Meta event in an app plan, when only the Firebase log
  can be read. Those events are "could not test" with the reason, and the plan check lists them before the run.

## Requirements *(mandatory)*

### Functional Requirements

**Watching, never calling**

- **FR-001**: Meyar MUST NOT send any request to the store, to a tracking platform or to any API that the page or the
  app did not send itself. This spec adds observation only.
- **FR-002**: During a web run, Meyar MUST record each request the page makes, with the journey step it belongs to.
  A request belongs to the step that brought the shopper to the page that sent it. A beacon sent as a page unloads
  counts for the step that opened that page (plan, P1).
- **FR-003**: Recording MUST hold for `meyar run`. While the explorer looks around (spec 007), Meyar MUST record
  tracking requests only, block them, and use them only for a proposed plan (FR-030).

**The store's own calls (web)**

- **FR-004**: For each call the page makes to the store's own site from a script, Meyar MUST record the method, the
  address pattern (the path, and the names of the query parameters without their values), the status, the time to the
  answer, and whether it failed with no answer.
- **FR-005**: Meyar MUST count the errors the page writes to the browser's console during each step.
- **FR-006**: The engine MUST offer new measurements that rules read, as data (Principle V):
  - the number of failed store calls in a step (status 400 or above, or no answer);
  - whether a named call was made in a step, and its status;
  - the time to the answer of a named call;
  - the number of console errors in a step.
- **FR-007**: The developer MUST be able to name a store call in the store map, by method and address pattern, so
  that a rule can read it as it reads an element. Named calls live in a `calls` part of the web map, with ids
  `call.<name>` (plan, P2).
- **FR-008**: The `sa-commerce` pack MUST ship two rules: no store call fails during a journey, and no console error
  during a journey. Each MUST have a planted bug and a clean variant in the demo store (Principle VII). Their severity
  is advice.
- **FR-009**: A developer MAY describe the shape of a named call's answer in a file of their own (the fields it must
  have, and their types). When they do, a rule MUST be able to check that the answer has that shape. The report MUST
  show which fields were missing or of the wrong type, never the values of the answer.
- **FR-010**: Calls refused by Meyar's own safety layers, and calls the page cancelled itself, MUST NOT count as
  failed store calls.

**Tracking requests (web)**

- **FR-011**: Meyar MUST recognise tracking requests to:
  - GA4, including requests that carry several events;
  - the Meta pixel;
  - the TikTok pixel;
  - the Snap pixel;
  - Google Ads conversions;
  - an address the tracking plan names, with the format the plan says its requests use (GA4's, or the event name and
    parameters as fields of a JSON body or of the query).

  The addresses of the five platforms MUST be data, so that a pack can add an address without an engine change.
- **FR-012**: Every tracking request MUST be recorded and then blocked by default, so that it never reaches its
  destination. On a live store (stage `live`) and in audit mode, this MUST hold, and no option, file or flag may
  change it. On another stage, the developer MAY choose in the profile to let tracking requests through, for
  example to watch them in a platform's own debug view. The report MUST say which was the case.
- **FR-013**: A tracking request that is blocked MUST be answered in a way the tag accepts as a refused request, so
  that the page goes on as it would when a tracker is blocked. Blocking MUST NOT change what the shopper sees, as far
  as Meyar can tell.
- **FR-014**: Tracking requests MUST be recorded after the payment latch too, and refused, so that an event sent on the
  payment step can be checked. The latch MUST NOT be loosened for any other request.
- **FR-015**: Each recorded tracking event MUST hold the platform, the event name, the step, the time, and the
  parameters the plan names, read from the request. Parameters the plan does not name MUST be dropped as soon as the
  request is read, apart from their names.

**The tracking plan**

- **FR-016**: The tracking plan MUST be one file in the project, readable and changeable by a non-programmer. Each
  planned event MUST say:
  - the platform, or a named address and its format;
  - the event name;
  - the step that should send it: a page a journey reaches, or a step kind of a journey (open, search, sort, add to
    cart, checkout, fill contact, consent);
  - the parameters it must carry, and for each, nothing more (it must be present), or a fixed value, a type, a pattern,
    or a comparison with an element Meyar measures, with a tolerance (for example `value` equal to `product.price`
    within 0.01);
  - optionally, how many times it should be sent, and whether it should come before or only after consent;
  - its severity, blocker or advice (advice by default).
- **FR-017**: For each step that a planned event belongs to, Meyar MUST wait for planned events up to a bounded time
  (default 5 seconds, settable from 1 to 30), within the run's time cap.
- **FR-018**: Each planned event MUST end as one of the five results:
  - **pass**: it was sent after its step, with every planned parameter as planned;
  - **fail**: it was sent with a parameter not as planned (the report shows the value sent, unless it is identifying
    data, and what was expected); or it was not sent, when the step reached its page, Meyar could record tracking
    requests for the whole wait (true after the payment latch while requests are blocked, FR-014), and consent was as
    the plan asks. A fail carries a measured value: the value sent, or how many times the event was sent (Principle
    III);
  - **not applicable**: the plan says it does not apply to this profile (countries, stage, languages, payment
    methods), as a rule says;
  - **could not test**: its step was not reached, consent was not as the plan asks, the platform cannot be read on
    this surface, the request was unreadable, or the event is out of reach (FR-022);
  - **map stale**: the element the comparison names is no longer where the map says.
- **FR-019**: A journey MAY start with, or include, a consent step that presses the cookie banner's accept button. The
  button MUST be a mapped element (`consent.accept`), and the step MUST be refused when its label does not carry one of
  the pack's consent words, or carries an action word of the safety lists. A consent step on a page with no banner
  MUST be recorded as "no banner" and MUST NOT stop the journey. The consent step MUST go through journey approval like
  any other step.
- **FR-020**: The `sa-commerce` pack MUST carry consent words in Arabic and English (for example قبول, موافق, Accept,
  Allow all) and an element definition for `consent.accept`. The explorer (spec 007) MUST propose a candidate for
  `consent.accept` when a banner is on a page it opens, without pressing it.
- **FR-021**: A plan event marked "only after consent" MUST fail when it is sent before a consent step that, later
  in the same journey, found the banner and pressed its accept button. Sent in a journey with no consent step, or one
  whose consent step found no banner, it MUST NOT fail for coming before consent. `meyar tracking check` MUST say
  when no approved journey has a consent step later than its first page. Such an event is then out of reach for that
  check.
- **FR-022**: Before a run starts, Meyar MUST check the plan and list the events it can never reach, with the reason:
  - `purchase` and `refund`: Meyar never places an order;
  - `add_payment_info`, `add_shipping_info`, `generate_lead`, `sign_up`, `login` and form submissions: Meyar never
    submits a form or types credentials;
  - events the plan marks as sent from a server;
  - events whose step no approved journey has.

  These MUST be "could not test" with that reason, never "fail". The list MUST also be shown by `meyar tracking check`,
  which checks the plan without running (plan, P4).
- **FR-023**: An invalid plan MUST stop the run before any store is visited, naming the file, the event and the line
  (Principle V).
- **FR-024**: The plan MUST be validated like a hand-written file. A coding agent MAY write or edit a plan. A plan
  changes no safety limit and presses nothing, so it MUST NOT need an approval of its own.

**Reports and data protection**

- **FR-025**: The report MUST list, per step: the store calls with their status and time, the console error count, and
  the tracking events seen with their planned parameters. It MUST say how many tracking requests were blocked, and
  that none reached the platforms (or, when they were let through, that they did).
- **FR-026**: Identifying data MUST NOT appear in reports, logs, screenshots, prompts, proposals or the repository: a
  hashed or plain email or phone, a name, an address, a user id, a client or device id, and the pack's list of such
  parameter names, which a pack MAY extend and MUST NOT shorten. For these, only "present" or "absent" MUST be shown.
  Contact details from the profile MUST never be shown, as today.
- **FR-027**: Text values taken from the store's requests (event parameters, address patterns) MUST be shown to people
  only, labelled as taken from the store. They MUST be kept in a file of their own beside the report, which the skills
  tell an agent not to open. The report file an agent reads, the MCP tools, the terminal summary and the AI-layer
  prompts MUST carry ids, result codes and numbers only (Principle II).
- **FR-028**: Planned events and named calls MUST take part in the score like rules, with their severity, and in the
  comparison with the previous run: each one whose result changed MUST be listed with both results.
- **FR-029**: The dashboard (spec 004) MUST show, for each step card, the store calls, console errors and tracking
  events of that step.

**Proposals**

- **FR-030**: After a run or an exploration that recorded tracking events, `meyar tracking propose <folder>` MUST
  write a proposed plan (plan, P4): each event seen, its platform or address, the step or page where it was seen, and
  its parameter names, never a value. It MUST NOT change an existing plan.

**Apps: the analytics debug log**

- **FR-031**: On Android, in the emulator only, Meyar MUST switch on the Firebase Analytics debug log for the app under
  test only before the journeys, read the log lines of that app, and switch the log off again at the end, even when
  the run stops early.
- **FR-032**: On iOS, in the Simulator only, Meyar MUST start the app under test with the Firebase debug log on, and
  read that app's log lines only.
- **FR-033**: From the log, Meyar MUST read each event and its parameters, assign it to the step it belongs to, and
  check it against the same plan, with the same results as on the web. Log lines MUST be dropped as soon as they are
  read; only the planned parameters are kept, as on the web.
- **FR-034**: Platforms other than Firebase Analytics MUST be "could not test" on an app, with the reason, until a
  later spec reads them.
- **FR-035**: An app cannot hold events back. The report of an app run with tracking checks MUST say that the events
  were sent to the analytics account the build is set up for, and the kind of backend declared for the run (test, or
  production and its level, as spec 006 says).
- **FR-036**: Meyar MUST NOT read an app's network traffic. Reading the debug log MUST NOT be used to read any line
  that is not the analytics log of the app under test.
- **FR-037**: The demo Android app and the demo iOS app MUST write events in the Firebase debug-log format, with
  planted bugs (an event not sent, a wrong value, a missing parameter) and clean variants.

**Proof and documentation**

- **FR-038**: The demo store MUST send GA4-format and Meta-format events to a tracking sink, a second local server of
  the demo store that counts what reaches it (plan, P3), and to a first-party address in the plan's JSON format. It MUST
  hold, each with a clean variant: an event never sent, a value without VAT, a wrong currency, a missing parameter, a
  pixel sent before consent, a "consent required" variant, a store call that answers 500, and a console error.
- **FR-039**: The demo store MUST hold a trap that counts tracking requests that reached the tracking sink. It MUST
  stay at zero across the whole test suite, on Linux and on Windows (Principle VII).
- **FR-040**: Automated tests MUST NOT touch a real store, a real tracking platform or a real app backend. The
  real-store proof is an owner walk (SC-007).
- **FR-041**: Before the app part (FR-031 to FR-037) is built, the constitution MUST be amended so that, in an app run,
  Meyar may read the analytics debug log of the app under test in the emulator or the Simulator. The amendment MUST
  keep "does not observe the app's network traffic", and MUST say that identifying data from the log is never kept.
  The owner approves its wording before any app task starts.
- **FR-042**: The README, `docs/`, the skills and `agents/README.md` MUST describe the tracking plan, the store calls,
  blocking by default, the consent step and the events out of reach. The CI example MUST gain a weekly schedule. New
  Arabic texts MUST be added to the Arabic review sheet of spec 004.

### Key Entities

- **Store call**: a request the page made to the store's own site during a step: method, address pattern, status,
  time to the answer, failed or not.
- **Named call**: a store call the developer names in the map's `calls` part (plan, P2), by method and address
  pattern, so that a rule can read it. It may have an answer shape.
- **Answer shape**: the developer's description of the fields a named call's answer must have, and their types.
- **Tracking request**: a request to a tracking platform or a named collection address. It holds one or more tracking
  events. It is blocked by default.
- **Tracking event**: one event read from a tracking request or an app's debug log: platform, name, step, time, and
  the planned parameters.
- **Tracking plan**: the project's list of planned events, each with its platform or address, step, parameters,
  count, consent condition and severity.
- **Planned-event check**: the result of one planned event in one run, one of the five results, with its evidence.
- **Consent step**: a journey step that presses the mapped accept button of the cookie banner.
- **Identifying parameter list**: pack data naming the parameters that are never shown or stored.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On the demo store, each planted tracking bug and each planted store-call bug fails exactly the check it
  plants, and the clean store passes every planned event and both pack rules.
- **SC-002**: Across the whole test suite, no tracking request reaches the demo store's tracking sink, and Meyar sends
  no request that the page did not send. Both counters stay at zero, on Linux and on Windows.
- **SC-003**: No identifying value of FR-026 appears in any file a run, an exploration or a proposal writes, checked by
  searching every output of the test suite for the planted identifying values. No planted store text appears in the
  report file an agent reads.
- **SC-004**: A plan holding the six unreachable events of FR-022 gives six "could not test" results with their
  reasons, and no "fail", and the plan check lists them before any run.
- **SC-005**: Two runs with one event broken in the second: the comparison lists that event, and only it, as changed.
- **SC-006**: Recording adds at most 10% to the duration of a run of the demo store's four journeys, apart from the
  waits for planned events that the plan sets.
- **SC-007**: In an owner walk on matgrk.goibrand.com, every request to the planned first-party address is recorded and
  blocked, each planned event ends with a result and a reason, and the store's analytics received no request from the
  walk. In an owner walk on an iBrand app debug build, the Firebase events of one journey are read and checked.
- **SC-008**: A martech expert with no plan file gets a proposed plan from the two passes of an exploration of the demo
  store (the cart allowed, the example journeys approved). It lists every event the demo store sent during them, as the
  demo store's own sink log shows in `send` mode, with their parameter names and no values.
- **SC-009**: On the demo Android app and the demo iOS app, each planted event bug fails exactly its event, and the
  clean apps pass.

## Assumptions

- **One spec, two surfaces.** The web part (stories 1 to 4, 6 and 7's web walk) is built and proven first. The app part
  (story 5) starts only after the owner approves the constitution amendment (FR-041).
- **Watching only.** Store calls are watched, never made (FR-001). Testing APIs directly, or their contracts before a
  frontend exists, is a different product and out of scope.
- **Blocking everywhere by default.** The owner decided "blocked by default on a live store". This spec also blocks
  by default on every other stage, as the safer default, and lets a developer choose to let requests through only off
  a live store (FR-012).
- **The consent step and the explorer.** The explorer still presses nothing. It proposes the accept button as a
  candidate. Only an approved journey presses it.
- **Scheduling.** A weekly run is a CI schedule. Meyar gains no scheduler of its own, and the "monitor mode" of the
  roadmap stays unbuilt.
- **Firebase first in apps.** Most stores' apps log GA4 through Firebase. The Meta, TikTok, Snap, AppsFlyer and Adjust
  SDKs print their debug logs only when the app's code turns them on, and are left to a later spec (FR-034).
- **Score.** Planned events and named calls count in the score with their severity. Plan events default to advice, so
  that adding a plan does not change a store's blocker score unless the expert says so.
- **What stays out of reach.** Events that need an order, a submitted form or a sign-in. Server-side tracking beyond
  the request the browser sends. These are reported as out of reach, never as failures.
- **Out of scope:**
  - the journey steps of the planned spec 009 (pressing any mapped element, choosing a quantity, opening a search
    result, switching language), and a filter to run some journeys only;
  - rejecting consent as a step (only accepting was decided);
  - reading a platform's own reports or debug view (that would leave the store);
  - Meyar calling an API, or sending an event itself;
  - reading an app's network traffic.
