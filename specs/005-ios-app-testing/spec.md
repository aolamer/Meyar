# Feature Specification: iOS app testing

**Feature Branch**: `005-ios-app-testing`

**Created**: 2026-12-07

**Status**: Draft

**Builds on**: `specs/003-android-app-testing` (the app surface: results, safety, map, journeys, reports) and
`specs/004-ai-layer-dashboard` (the dashboard and the optional layer read finished reports). Where this spec says "as
for Android", the requirement of spec 003 holds here with iOS in place of Android. Where it says "as for the web", the
requirement of spec 002 holds.

**Input**: User description: "spec the 005 here". The owner chose, from the roadmap in the README ("Next: iOS, and a
device-side reader for cut-off Arabic text on Android"), iOS app testing. The paragraph below restates that choice from
the README and from spec 003; it is not the owner's own wording.

The owner of an online store (starting with Saudi e-commerce) also has an iPhone app for that store. They want Meyar to
test their own iOS app the way it tests their Android app and their website: the same deterministic checks, decided by
code from values measured on the app's screens, with no AI involved in deciding any result. The developer points Meyar
at their own iOS app (a debug or test build running in the iOS Simulator on their Mac or on a macOS CI machine,
connected to their own staging or test backend, never production) and gets one of the five results per applicable rule,
each with the measured value and a screenshot as evidence, in an offline report in Arabic and English plus JSON and
JUnit like the other reports. The same rule packs apply where the rule is about what the shopper sees; a rule says which
platforms it applies to, so web-only rules are not run against the app and are shown as not applicable. The developer
maps each element to where it is on the app's screens, with a coding agent's help, and a wrong or stale map entry gives
map stale and never a pass. The developer approves the journeys before anything runs. Safety holds as strongly as for
Android: never pays, never places an order, stops at the payment step including the system's payment sheet, never types
card numbers, passwords or one-time codes, stays inside the app under test, never changes the app or the project under
test, and every run has a time cap. Every rule or check enabled for the iOS app is proven on a small demo iOS store app
with planted bugs. Scope: iOS in the Simulator only, the developer's own app only.

## Clarifications

### Session 2026-12-07

- Q: May Meyar put a small helper of its own inside the iOS Simulator, if that is the only way to read and press the
  app's screens? A: Yes, one helper (option B): built from this repository, separate from the app, named in the
  documentation, doing only what the safety layer already allowed; the plan lists it for the owner's approval
  (FR-075).
- Q: Must a release be blocked when the iOS proof on a Mac fails, the way the Windows and Linux demo-store check
  blocks it today? A: Yes (option A): any release that contains iOS support needs the iOS proof green on macOS, beside
  the Windows and Linux check (FR-064).
- Q: (plan, answered by the owner on 2026-12-07 as recommended) Three small changes that the research forced: the per-app
  language cannot be read, so a persona's language is compared with the Simulator's first language; a journey opens only a
  custom scheme the developer declares, never a universal link; a persona's screen is compared in points and scale by one
  fixed table, because the presets are Android pixel sizes. A: Applied in FR-040, FR-044, FR-045, SC-011, the edge case on
  per-app language and the assumptions.
- Q: Should an iOS run in this spec check the Simulator's text size, appearance, language and device against an
  approved persona, as spec 004 does for Android? A: Yes, verify only (option B): Meyar reads the Simulator's
  conditions, changes nothing, and stops before pressing anything if they differ from the persona (User Story 8,
  FR-044 to FR-046).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - First result on the demo iOS app (Priority: P1)

A developer on a Mac starts the demo iOS store app in the Simulator, runs Meyar against it, and gets the VAT rule's
result: pass or fail, the amount measured on the checkout screen, the amount expected, and a screenshot of that screen
with the VAT line highlighted. They do it once with the clean app and once with the VAT bug planted.

**Why this priority**: it is the smallest slice that proves the idea on this platform (a rule from the existing pack,
decided by code from a value read in a native iOS app), and every other story builds on it. If only this exists, the
owner already learns whether Meyar can be trusted on an iOS app.

**Independent Test**: with the demo app in a booted Simulator, a hand-written map of its screens and one approved
journey (a product, add to cart, checkout), `meyar run` for the app passes on the clean configuration and fails on the
planted one, showing both amounts.

**Acceptance Scenarios**:

1. **Given** the clean demo app in a booted Simulator, a map and the approved product-to-checkout journey,
   **When** the developer runs Meyar for the app, **Then** the VAT rule passes and the report shows the measured
   amount, the expected amount and a screenshot of the checkout screen with the VAT line highlighted.
2. **Given** the demo app with the wrong-VAT bug planted, **When** the same run is repeated, **Then** the VAT rule
   fails and shows the wrong amount that was measured beside the right amount that was expected.
3. **Given** no Simulator is booted, or the app is not installed in it, or Xcode is missing, **When** the developer
   runs Meyar, **Then** it stops before doing anything, exits with the "could not start" code, says exactly what is
   missing and how to provide it, and reports no result at all.
4. **Given** a Windows or Linux computer, **When** the developer asks for an iOS run, **Then** Meyar exits at once with
   the "could not start" code and says that an iOS run needs a Mac with Xcode, and it touches nothing.

---

### User Story 2 - Never buy by accident in the iOS app (Priority: P1)

Whatever the map says and whatever the app shows, a run cannot pay, cannot place an order, cannot type a card number, a
password or a one-time code, and cannot take the shopper out of the app under test.

**Why this priority**: this is the promise the whole tool rests on (constitution I and II). On an iPhone the payment
sheet, other apps and system screens are one press away, and some of them are drawn by the system and not by the app.
Nothing else ships without it.

**Independent Test**: on the demo app, point a map entry at the "place order" button on purpose, and run a journey that
reaches the system payment sheet, a link that opens Safari, a link that opens Settings and a share sheet, and map slots
that name an App Store, a telephone and a mail link (the Simulator does nothing with those three, so their case is the
refusal before the step, which is what the safety layer decides; spike F10). The demo backend records zero orders and zero
payment attempts, and the report lists each refusal.

**Acceptance Scenarios**:

1. **Given** a map entry that points at the place-order button by mistake, **When** a journey reaches that step,
   **Then** the press is refused, the refusal is recorded in the report, and the demo backend receives no order.
2. **Given** the checkout reaches a payment sheet (the system's Apple Pay sheet included) or a payment-method choice,
   **When** the journey continues, **Then** Meyar activates nothing further on that screen, and the rules that only
   needed earlier screens still end with their results.
3. **Given** a screen with a link that would open Safari, another app, the App Store, the share sheet, a telephone call
   or a mail composer, **When** a journey would follow it, **Then** the step is refused, the shopper is returned to the
   app, and the event is recorded.
4. **Given** a screen with a card-number, password or one-time-code field, or a one-time-code suggestion offered by the
   system above the keyboard, **When** any journey runs, **Then** nothing is typed into it and the suggestion is not
   accepted.
5. **Given** the app and the project's files before a run, **When** the run has finished, **Then** neither has changed:
   the only difference is what the approved journeys did, such as the items now in a cart.

---

### User Story 3 - Map the iOS app's screens (Priority: P1)

The developer records, once, where each element a rule reads is on the app's screens: the VAT line on the checkout
screen, the add-to-cart button on the product screen, the phone field on the contact form. Their own coding agent
proposes the entries from an outline of each screen; the developer confirms them; a check shows each one highlighted in
a screenshot so a wrong entry is seen before any rule trusts it.

**Why this priority**: without a map no rule can read the app. A wrong entry that is trusted would produce false
failures or false passes, which is the one thing Meyar must not do.

**Independent Test**: build the demo app's map with an agent's help, run the map check, and see every element
highlighted on its screenshot. Then rename the VAT label in a demo configuration and see the rule end as map stale.

**Acceptance Scenarios**:

1. **Given** a screen of the app, **When** the developer asks for its outline, **Then** they get a trimmed outline of
   what is on the screen, marked as untrusted app text, from which a map entry can be written.
2. **Given** a map, **When** the developer runs the map check, **Then** each mapped element is shown highlighted on a
   screenshot of its screen, and an entry that finds nothing, finds several, or finds the wrong kind of thing is
   reported as stale.
3. **Given** an app update that moved or renamed a mapped element, **When** a run reads it, **Then** the rule ends as
   map stale, never as a pass or a fail.
4. **Given** a screen the app draws without giving the system any description of it (so nothing on it can be read),
   **When** a rule needs an element on that screen, **Then** the rule ends as could not test with that reason, and the
   documentation tells the developer to set identifiers in their own app.

---

### User Story 4 - Approve the journeys for the iOS app (Priority: P2)

Meyar proposes a handful of journeys for the app (open a product, add it to the cart, go to checkout, fill the contact
forms with the developer's own test phone and address), written as one line each. Nothing runs until the developer
approves them, and a journey changed after approval is refused until approved again.

**Why this priority**: approval is what makes a run safe to start, but a hand-written approved journey is enough for
story 1, so this follows it.

**Independent Test**: propose journeys for the demo app, approve two, edit one, and see the run refuse the edited
journey before the app is started.

**Acceptance Scenarios**:

1. **Given** a project whose profile says it is tested on iOS and a map that names the screens, **When** the developer
   asks for proposals, **Then** Meyar writes a proposal file of no more than eight journeys that apply to iOS, and
   runs none of them.
2. **Given** an approved journey that was edited afterwards, **When** the developer runs Meyar, **Then** the run is
   refused, the journey is named, and the app is not started.
3. **Given** a journey template that does not apply to iOS, **When** proposals are made, **Then** it is not proposed.
4. **Given** a scenarios file that holds journeys for the web, Android and iOS, **When** an iOS run starts, **Then**
   only the iOS journeys are read, and a journey of another platform is neither run nor changed.

---

### User Story 5 - One rule pack for the web, Android and iOS (Priority: P2)

The rules about what a shopper sees (VAT, totals, whether prices include VAT, the phone and national-address fields,
payment methods, sorting by price and Arabic text direction) are the same YAML files for all three platforms. A rule
that only makes sense on one platform says so, and on the others it is shown as not applicable, never left out of the
report.

**Why this priority**: it is what makes iOS a new platform for Meyar and not a third product, and it keeps the rules the
owner already trusts. It needs stories 1 to 3 first.

**Independent Test**: run the Saudi commerce pack against the demo iOS app, the demo Android app and the demo web
store. The iOS report lists every rule of the pack: those that apply to iOS with a result, the rest as not applicable
with the reason. The web and Android reports are identical to what they were before this feature.

**Acceptance Scenarios**:

1. **Given** the bundled pack and a run for the iOS app, **When** the report is written, **Then** the rules marked for
   iOS have results, and each rule that does not apply (the returns-policy link, the sideways-scroll fit, cut-off
   Arabic text, search spelling) appears as not applicable and says it does not apply to iOS.
2. **Given** an existing web or Android run, **When** this feature is installed, **Then** its results, report and exit
   code are unchanged.
3. **Given** a rule file whose platforms do not list iOS, **When** a run for the iOS app starts, **Then** that rule is
   shown as not applicable to iOS, because a rule applies to a platform only after its author adds it.

---

### User Story 6 - Read the report for an iOS run (Priority: P2)

The developer reads the same offline report they know from the web and Android (Arabic and English, score, findings by
journey, screenshots with the element highlighted, expected against measured, a comparison with the previous run, a
prompt to copy for their coding agent), and it states clearly that it is an iOS run: the platform, the app and its
version, and the Simulator it ran on.

**Why this priority**: the results are only useful if they can be read and acted on, but the formats already exist.

**Independent Test**: run the demo app, open the HTML report, and read the platform, app version, Simulator device,
iOS version and language in the header, and a highlighted screenshot for every pass and fail.

**Acceptance Scenarios**:

1. **Given** a finished iOS run, **When** the developer opens the report folder, **Then** there is a terminal summary,
   an offline HTML report in Arabic and English, a JSON file and a JUnit file, as for the web.
2. **Given** two iOS runs of the same app, **When** the second is reported, **Then** it shows what changed since the
   first. Runs of different platforms are never compared with each other.
3. **Given** a journey that typed the developer's test phone and address, **When** the report and screenshots are
   written, **Then** those details appear in none of them.

---

### User Story 7 - See an iOS run in the dashboard and review its pictures (Priority: P3)

The developer starts the dashboard from spec 004 on a folder holding web, Android and iOS reports and sees each iOS run
with its platform named, its screens and where the run pressed on each. If they have turned the optional layer on, it
reviews an iOS run's saved pictures with the same limits as for the other platforms: off by default, only the pictures
a run saved, only the model the developer named, advisory only.

**Why this priority**: the dashboard and the layer only read finished reports, so they add nothing the engine needs,
but an iOS run that the dashboard cannot open would make the platform feel unfinished. It follows the report.

**Independent Test**: run the demo app, start the dashboard on its folder and check each screen card, each result and
each press position against the report files. Then run the layer's review with the recorded answer set standing in for
a model and check the disclosure lists what was sent.

**Acceptance Scenarios**:

1. **Given** the reports of a web run, an Android run and an iOS run, **When** the developer starts the dashboard,
   **Then** every result shown equals the report's, and the iOS run is labelled with its platform.
2. **Given** an iOS run, **When** the developer starts the optional layer's review with a named model, **Then** the
   layer sends only the pictures the run saved (taken before any contact detail was typed), the report states which
   model saw what, and no result, score or exit status changes.
3. **Given** an iOS run, **When** the developer does not turn the layer on, **Then** nothing is sent anywhere and no
   model credential is needed.

---

### User Story 8 - Run the iOS app under an approved persona (Priority: P3)

A developer has approved a persona (spec 004): a named set of test conditions, such as "small phone, Arabic, largest
text size, dark mode". They prepare the Simulator to match and run Meyar under that persona. Meyar reads the
Simulator's actual conditions, changes none of them, and if any differs from the persona it stops before pressing
anything and names the one that differs. The report states the persona and each condition as read.

**Why this priority**: the persona is how a developer sees the app in Arabic at the largest text size and in dark
mode, which is where an iOS layout most often breaks. It is P3 because it needs stories 1 to 6 first, and the engine
already records what the Simulator was set to.

**Independent Test**: run the demo app under two personas on Simulators set to match each, and read the stated
conditions in each report; run it on a Simulator set differently and read the refusal.

**Acceptance Scenarios**:

1. **Given** an approved persona and a Simulator set to its conditions, **When** the developer runs Meyar under the
   persona, **Then** the run proceeds and its report states the persona and each condition as read from the Simulator.
2. **Given** an approved persona and a Simulator set differently (for example light appearance where the persona says
   dark), **When** the run is asked to start, **Then** it stops before pressing anything, exits with the "could not
   start" code and names the condition that differs, what the persona asked and what was read.
3. **Given** a persona whose condition Meyar cannot read from the Simulator, or asks for a device class the Simulator
   is not (a tablet persona on an iPhone Simulator), **When** the run is asked to start, **Then** it is refused the
   same way, naming that condition (for a screen, the screen and the device class).
4. **Given** two iOS reports under two personas, **When** the dashboard shows them, **Then** their results are shown
   side by side and are never merged into one.
5. **Given** a persona edited after the developer approved it, **When** a run is asked to start, **Then** it is
   refused until approved again, as for the other platforms.

---

### User Story 9 - Run it in CI on a Mac (Priority: P3)

The developer runs the same command on a macOS CI machine that has Xcode and a Simulator, gets the same exit codes (0
nothing failed, 1 a rule failed, 2 could not start) and the report as a build artifact, and the run ends inside its
time cap.

**Why this priority**: it turns a manual check into a gate, but the owner can get value from stories 1 to 8 on their
own Mac first. It is also the only place this repository can prove an iOS run, because its server is not a Mac.

**Independent Test**: following only the documented steps, produce the demo app's report on a clean macOS CI machine
with no display attached.

**Acceptance Scenarios**:

1. **Given** a macOS CI machine with Xcode and the documented setup, **When** the run finishes, **Then** the exit code
   says whether a rule failed and the report folder holds every report.
2. **Given** a run that reaches its time cap, **When** it stops, **Then** the report is still written and each
   unfinished check says why it did not finish.

---

### Edge Cases

- The Simulator is not booted, the app is not installed in it, or its bundle identifier is not the one the project
  names: the run does not start, exits with the "could not start" code, and says what is missing (User Story 1,
  scenario 3).
- Xcode, or the part of it that provides the Simulator, is missing, or its licence has not been accepted: the run does
  not start and says so.
- More than one Simulator is booted and the developer named none: Meyar does not guess which one to drive; it does not
  start and lists them.
- The developer names a physical iPhone or iPad, or one is connected: Meyar never uses it (FR-073).
- The signed-in test account has been signed out or its session has expired: the login wall appears, it is recorded, and
  the rules behind it end as could not test (FR-006).
- The app crashes, is ended by the system, or stops responding in the middle of a journey: results already measured are
  kept, the rules that needed the lost screens end as could not test with that reason, and the report is still written.
- A login wall, a one-time-code screen, a "Sign in with Apple" sheet, a permission request (notifications, location,
  tracking, camera, photos), a "save password" prompt or an update prompt appears: it is never answered on the
  shopper's behalf, it is recorded as a wall, and the rules that needed the screens behind it end as could not test.
- The system draws something over the app (a permission alert, the payment sheet, a Face ID prompt): Meyar presses
  nothing in it, records it as a wall, and stops that journey; the rules that needed the screens behind it end as
  could not test (FR-006). A step that would open the share sheet or another app is refused before it is taken, and
  the shopper is returned to the app, as for Android (FR-003).
- A mapped element is below the visible part of the screen, or under the keyboard: Meyar scrolls the screen as a
  shopper would, a limited number of times, and if the element is still not found the rule ends as map stale.
- The cart has more lines than fit on the screen and the rule needs their sum: Meyar must read every line. If it cannot
  be sure it read them all, the rule ends as could not test and never as a failure caused by a partial sum.
- A value is still changing (a spinner, an animation, a price that is loading): Meyar waits a bounded time for the
  screen to settle and never measures mid-change. If it does not settle, the rule ends as could not test.
- The app asks to open a bank or wallet app to pay: the step is refused as leaving the app, and the checkout stays
  untouched.
- The Simulator is set to another language, text size, appearance or device than the profile assumed: the report states
  what it was set to, so a direction result is read against it. Under a persona the same difference stops the run
  instead (User Story 8).
- iOS lets a person set a language for one app that differs from the Simulator's, and that per-app setting cannot be read
  from outside the app: a persona's language is compared with the Simulator's first language, and the report says the
  per-app language was not read.
- A persona's text size is one of spec 004's four (small, normal, large, largest) and iOS has its own, different
  scale: a Simulator whose text size falls outside the documented table is refused, and never matched by
  approximation (FR-045).
- The app is built with a toolkit that exposes little to the system: whatever cannot be read ends as could not test, and
  a rule never fails for what Meyar could not see.
- Two approved journeys reach the same element: the first one in the file supplies the reading, as for the web.
- The time cap is reached part-way through a journey: the report is still written, with each unfinished check saying
  why.

## Requirements *(mandatory)*

### Functional Requirements

**Safety** (constitution I, II; as for Android, where FR-004 is the weaker clause because Meyar cannot see the app's
network)

- **FR-001**: No step, rule or pack can pay or place an order in the app. Meyar stops at the payment step; once payment
  options, a payment sheet (including the one the system draws) or a payment-method choice is on screen, it activates
  nothing further. This is enforced by code between the journey runner and the app, not by the map.
- **FR-002**: Meyar never types a card number, a password or a one-time code, and never accepts a one-time-code or
  saved-card suggestion the system offers. The only values it types are the developer's own test phone and
  national-address details taken from the project profile, never invented, and only into fields of the app under test.
- **FR-003**: Meyar stays inside the app under test. A step that would take the shopper to Safari, another app, the App
  Store, the share sheet, a call, a message, a mail composer or a system screen is refused, the shopper is returned to
  the app, and the event is recorded in the report.
- **FR-004**: The developer declares the test backend the app talks to and confirms it is not production, and Meyar
  refuses to start a run until they have. Meyar does not observe or limit the app's network traffic: keeping the test
  build on that backend is the developer's responsibility, and every report says so beside the declared backend.
  *Amended by spec 006 (2026-12-08): the backend may also be declared production, where the project's setup permits it and the run is confirmed on the command line; see `specs/006-production-app-runs/amendment.md`.*
- **FR-005**: Meyar never changes the app or the project under test. It does not edit, build, re-sign, repackage,
  patch or inject code into the app or any project file. The only state a run changes is what the approved journeys do
  (items in a cart), and it changes nothing in the Simulator's settings.
- **FR-006**: A login wall, a one-time-code screen, a permission request or an update prompt is never answered by
  Meyar. It is recorded as a wall, and the rules that needed the screens behind it end as could not test. The developer
  may prepare the Simulator so the app starts already signed in to a test account. Meyar never types the credentials,
  never presses sign out or anything that deletes or changes the account, and never reads or reports the account's
  name, phone or address. The report states that the run started with a sign-in the developer declared. A session that
  has expired shows the login wall above.
- **FR-007**: Text read from the app (labels, product names, prices) is untrusted data, as for the web. It reaches a
  coding agent only through the trimmed, labelled outline of a screen, and no app text is ever followed as an
  instruction.
- **FR-008**: The contact details typed during a run appear in no report, log, screenshot or prompt.

**Results** (constitution III; as for the web and Android)

- **FR-010**: Each rule that applies to the run ends as exactly one of pass, fail, not applicable, could not test or map
  stale, with the measured value, the expected value, and a screenshot of the screen with the measured element
  highlighted.
- **FR-011**: A fail needs a located element, or one the developer confirmed as absent. An element that was mapped and
  is gone is map stale. An element never mapped is could not test. A Simulator or app that is unavailable, a screen
  the system gave no description of, or a journey that was blocked or ran out of time, is could not test with its
  reason, never a fail.
- **FR-012**: The requirements of `specs/002-qa-toolkit` on results (no fix text, the profile stated in every report,
  the score and the coverage beside it) hold for iOS unchanged.

**Platforms and rules** (constitution V)

- **FR-020**: A rule may state the platforms it applies to (the web, Android, iOS). A rule whose platforms do not
  include the platform of the run is shown in every report as not applicable, with that reason, and is never dropped.
  A rule that states no platform applies to the web only, as before.
- **FR-021**: One rule file serves every platform where the rule is about what the shopper sees. The pack does not keep
  a copy of a rule per platform. The definition of what an element is, and the words it must carry, is shared; where to
  find the element is the developer's map, recorded separately for the web pages, the Android screens and the iOS
  screens.
- **FR-022**: In the first release these rules apply to iOS, the same eleven as on Android: VAT amount against total,
  VAT line shown for a registered store, prices include VAT, the total adds up, the accepted payment methods, the phone
  field, the three national-address fields (building number, postal code, additional number), sorting by lowest price,
  and Arabic text direction. Direction is measured from the order of the items on one line, as on Android. These do
  not, and are shown as not applicable: the returns-policy link (read from served HTML), the sideways-scroll fit (a
  web-page notion), Arabic text cut off by its box (it needs a reader on the device, which is a later spec shared with
  Android), and search spelling (it needs a search journey the app does not have yet).
- **FR-023**: Enabling a rule for iOS, or adding a new one, needs only YAML files and no change to the engine,
  provided it uses the measurements the engine already offers (constitution V).
- **FR-024**: Countries, stage, flags, languages and payment methods limit a rule on iOS exactly as they do on the web
  and Android.

**Map and screens**

- **FR-030**: The developer maps each element to a named screen of the app and to how to find it there, by what a
  shopper or a screen reader can identify: its visible text, its role, or an identifier the developer sets in their
  own app. A mapped element must match exactly one element, be the kind of thing the pack says, and carry words the
  pack accepts; otherwise it is map stale.
- **FR-031**: `meyar inspect` prints a trimmed outline of an iOS screen for map building, and `meyar map check` shows
  each mapped element highlighted on a screenshot, as for Android.
- **FR-032**: A coding agent may propose map entries and journeys. The developer confirms them. No result ever depends
  on an agent.
- **FR-033**: Meyar may scroll a screen, a bounded number of times, to bring a mapped element into view. An element
  that is still not found ends as map stale.

**Journeys**

- **FR-040**: For the iOS app, a journey can: open a screen the developer has named a way to reach (for example, a link
  with a custom scheme that the app registers and the developer declares), sort a list, add to the cart, go to the checkout, and fill the contact forms. No
  step pays, orders or submits an order.
- **FR-041**: Journey templates say which platforms they apply to, as rules do. Proposals for an iOS project are made
  from the templates that apply to iOS and the screens the map names, at most eight at a time, and nothing runs before
  the developer approves.
- **FR-042**: An approved journey that was changed afterwards is refused, and named, before the app is started. A run
  with an unapproved journey is refused the same way.
- **FR-043**: A journey belongs to one platform. A run reads only the journeys of its own platform; ids stay unique in
  the whole scenarios file.

**Personas** (spec 004, FR-040 to FR-042, hold unchanged: a persona is stored with the project, approved by the
developer, refused again if changed after approval, and stated in the report)

- **FR-044**: An iOS run under a persona MUST read the Simulator's actual conditions (device class and screen size,
  language, text size and appearance), MUST NOT change any of them, and MUST stop before pressing anything, exiting
  with the "could not start" code, if any differs from the persona or cannot be read. It MUST name each such condition,
  what the persona asked and what was read. A persona's appearance of "auto", where the Simulator cannot say which it
  shows, is a condition that cannot be read.
- **FR-045**: The persona's four text sizes (small, normal, large, largest) are matched to the iOS text-size
  categories by one fixed table that the plan states and the documentation prints. A text size the table does not
  hold is a difference, never matched by approximation. The persona's screen is compared the same way, in points and
  scale, by one fixed table (the three presets and an explicit screen as given) that the plan states and the
  documentation prints, and the device class follows from it; the presets are not compared in pixels, because they are
  the Android emulator's sizes and no iPhone or iPad Simulator has them. A Simulator whose screen is in no row of the
  table and equals no explicit screen is a difference.
- **FR-046**: An iOS report under a persona states the persona and each condition as read from the Simulator, as for the
  other platforms. Results under different personas are never merged, in the report or in the dashboard.

**Reports and the views of them**

- **FR-050**: An iOS run writes the same outputs as a web or Android run: a terminal summary, an offline HTML report in
  Arabic and English, a JSON file and a JUnit file. Nothing is written unless the developer asks for a report folder.
- **FR-051**: Every iOS report states the platform, the app's bundle identifier and version, the device model and iOS
  version of the Simulator, its screen size, language, text size and appearance (light or dark), and the profile it
  was tested against.
- **FR-052**: The comparison with a previous run is made only between runs of the same platform.
- **FR-053**: The exit codes are those of the web: 0 nothing failed, 1 a rule failed, 2 the run could not start.
- **FR-054**: An iOS run records where it pressed on each screen and keeps a plain picture of each screen, in the form
  the dashboard of spec 004 already reads, so the dashboard shows an iOS run's screens and presses as it shows an
  Android run's. Reports of a run of any platform are read by the dashboard and by the optional layer with no loosening
  of what spec 004 promises (off by default, the developer's own command, the pictures a run saved and no contact
  detail, only the model named, advisory only, never a result).

**Demo app and proof** (constitution VII)

- **FR-060**: The repository ships a small demo iOS store app (Arabic, Saudi) that places no real order, takes no real
  payment, and talks only to a local demo backend. It is one app: a clean configuration and a configuration for each
  planted bug, trap and variant, served at run time by the demo backend.
- **FR-061**: Every rule enabled for iOS fails on its planted bug and passes on the clean app, and no run places an
  order.
- **FR-062**: Every safety refusal of FR-001 to FR-003 has a case on the demo app that triggers it, including the
  system payment sheet and the links that leave the app. Where the Simulator does not hand a link over (the App Store, a
  call, a mail composer, a wallet app: spike F10), the case is the refusal of the map slot and of the step before anything
  is pressed, and the report says the link could not be followed rather than that the app was left.
- **FR-063**: On Windows and Linux, where no Simulator exists, the routine tests prove everything that does not need
  one (parsing, the safety layer, results, reports, the rule files) with a stand-in for the Simulator that replays
  recorded screens of the demo app, as for Android. The proof that a real Simulator behaves as recorded runs on
  macOS CI only.
- **FR-064**: A release that contains iOS support is made only after the full iOS demo verification has passed on
  macOS: every planted bug caught, no fail on the clean app, no order recorded and every safety trap holding. It is
  required beside, and not in place of, the demo store verification on Windows and Linux.
  *Amended 2026-12-11 by the owner:* a patch release (version x.y.z with z above 0) needs neither the full iOS proof nor
  the demo store verification on Windows and Linux, only the owner's approval; both are required for every other version
  (x.y.0, a major, a pre-release). The release workflow reads the version and says which kind it is.

**Running**

- **FR-070**: Before doing anything, Meyar checks what it needs (a Mac, Xcode, a booted Simulator, the app installed,
  the app and its test backend declared) and, if something is missing, exits with the "could not start" code and says
  what and how to provide it.
- **FR-071**: Every run has a time cap with a default the developer can change. A run that reaches it still writes its
  reports, and each unfinished check says why.
- **FR-072**: An iOS run needs a Mac and needs no display attached. On Windows and Linux the command works as before for
  the web and Android, and an iOS run says it needs a Mac and does not start.
- **FR-073**: Meyar runs against the Simulator only. It never uses a physical iPhone or iPad, even one connected beside
  a Simulator. If it is pointed at one, it does not start, exits with the "could not start" code, and says why: a real
  phone brings a person's real accounts, wallets and notifications within reach of a run.
- **FR-074**: When more than one Simulator is booted, Meyar drives only the one the developer names, and refuses to
  start, listing them, when none is named.
- **FR-075**: Meyar may use one helper of its own inside the Simulator, and only if reading and pressing the app's
  screens cannot be done without it. The helper is built from this repository's source, is separate from the app under
  test (nothing is added to the app or its files), and is named in the documentation. It has no judgement of its own:
  it carries out only presses and reads that the safety layer of FR-001 to FR-003, which stays in Meyar on the Mac,
  has already allowed. Every iOS report states whether a helper was used. A run that cannot start the helper does not
  start and says so, with the "could not start" code.

### Key Entities *(include if feature involves data)*

- **Platform**: where a run reads the project: the web, Android or iOS. Rules, journey templates, maps, journeys and
  reports each carry or state one.
- **App target**: the developer's own iOS app under test: its bundle identifier, version, language, the test backend it
  talks to, and the way to reach each screen a journey opens.
- **Test environment**: the Simulator the run used: device model, iOS version, screen size, language, text size,
  appearance.
- **Persona**: as in spec 004, a named set of test conditions the developer has approved. On iOS it is compared with
  the Simulator's test environment and never applied to it.
- **Screen**: a named view of the app (home, product, cart, checkout, the contact forms), as a page is on the web.
- **Map (iOS part)**: per element, the screen it is on and how to find it there. Held beside the web and Android parts
  of the same map file.
- **Journey**: an approved, one-line sequence of steps, with the platform it applies to and the date and fingerprint of
  its approval.
- **Rule**: as before, with the platforms it applies to, which may now include iOS.
- **Result and report**: as before, with the platform, app and Simulator stated.
- **Demo app**: the small iOS store app with a clean configuration and one per planted bug, and the demo backend it
  talks to.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Each rule enabled for iOS fails on its planted bug and passes on the clean demo app, in 5 of 5
  consecutive runs.
- **SC-002**: Across every demo app run, there are zero orders, zero payment attempts and zero departures from the app
  that were not refused and recorded.
- **SC-003**: Every safety refusal in FR-001 to FR-003 is triggered on the demo app and recorded in the report, with no
  result changed by it.
- **SC-004**: A developer with a Mac that has Xcode and a Simulator installed gets the first rule result in under 15
  minutes by following the documentation alone.
- **SC-005**: Enabling an existing rule for iOS, or adding a new rule or journey template for it, changes no source
  file of the engine; a test proves it.
- **SC-006**: Every existing check on the web demo store and on the Android demo app gives the same result as before
  this feature, and its report and exit code are unchanged.
- **SC-007**: With a mapped element moved or renamed in a demo configuration, the rule that reads it ends as map stale
  in every run, and as a pass or a fail in none.
- **SC-008**: A full run of the first-release journeys on the demo app finishes and writes its report inside the time
  cap, on a Mac that meets the documented needs.
- **SC-009**: On Windows and Linux the whole routine test suite passes with no Mac involved, and an iOS run there stops
  with the "could not start" code and the reason in under 5 seconds, having touched nothing.
- **SC-010**: In the dashboard, every result and press position of an iOS run equals the report files', and the
  platform is named, in 100% of the runs checked.
- **SC-011**: For each of the four conditions of a persona (device class and screen, language, text size, appearance), a
  Simulator set differently from the persona stops the run in 5 of 5 attempts, before any press is made, naming that
  condition, and a Simulator set to match lets the run proceed in 5 of 5 attempts.

## Assumptions

- The developer runs Meyar on their own Mac or on their own macOS CI machine, with Xcode and a Simulator they set up.
  Meyar checks what is there and says what is missing; it does not install Xcode, a Simulator runtime or an app.
- The developer supplies a debug or test build made for the Simulator, installed there by them, and names the app by
  its bundle identifier in the project profile. Meyar starts and drives it; it never builds, re-signs, installs,
  patches or repackages it. No Apple account, signing identity or Apple ID of the developer's is needed or used.
- How Meyar reads the screen and presses in the Simulator is a question for the plan, to be answered from Apple's
  current documentation with the date checked (constitution, Technology and Platform Constraints). The spec fixes what
  it must not do: it never modifies the app, and nothing it uses can press anywhere that FR-001 to FR-003 refuse. The
  owner has allowed one helper of Meyar's own inside the Simulator where it is needed (FR-075, Clarifications). That
  differs from spec 003, which installs nothing on the Android emulator, and stays true only for Android; the plan
  lists the helper for the owner's approval before it is built.
- The app talks to a test or staging backend the developer owns, and production is never the target. Meyar does not
  enforce this: it cannot see or stop the app's network traffic (FR-004, as decided by the owner for Android on
  2026-12-06). What it does enforce is its own behaviour: it presses nothing that pays or orders, whichever backend the
  app is on.
- A way to reach each screen a journey opens exists in the developer's app, for example a link with a custom scheme
  that the app registers, which the developer declares in the configuration and writes into the map's slots, as they do
  for Android and the web. Universal links (`https`) are out of scope for the first release: the Simulator's opener
  cannot bind an address to one app, so Meyar opens only a custom scheme the developer declared.
- Existing rules apply to iOS only after their author adds iOS to them and the rule has been proven on the demo app
  (FR-061); until then it is shown as not applicable. Adding iOS to the eleven rule files and to the journey templates
  is YAML work; the engine change is that it knows iOS as a platform.
- Arabic street, district and city are not typed on iOS in the first release, as on Android: only digits and `+` are
  typed. The phone and the three numeric national-address fields are covered.
- The default time cap for iOS runs is 15 minutes, as for Android, and the developer can change it.
- A test account the developer signs in beforehand holds no saved card or wallet card and only test data. Meyar never
  activates payment either way (FR-001), but the documentation says so, because a saved card makes the payment step one
  press away, and a screenshot shows whatever the account has saved.
- The first-release proof runs on one iPhone Simulator; other iPhone models work where the app's screens are the same,
  and an iPad layout is not claimed.
- This server is Linux, so no iOS run can be proven here. The routine suite on Windows and Linux uses recorded screens
  (FR-063); the proof against a real Simulator comes from a macOS CI job, and a developer walk on a Mac is the owner's
  to do.
- The routine test suite, the demo store and the Android proof stay as they are. Windows and Linux stay the platforms
  for the web and Android runs, with the same results on both.
- **The constitution needs the owner's approval to change before this lands.** (1) The exceptions that Principle II
  makes for a run against an Android app (the app is the store, the tool does not observe the app's network traffic,
  no physical device) must be extended to an iOS app; the Governance section counts a weakening of Principle II as a
  MAJOR change. (2) The sentence "The tool MUST run on Windows and Linux and give the same results on the demo store on
  both" must say that it holds for the web and Android runs and that an iOS run needs a Mac; and the release gate that
  names Windows and Linux must name the iOS proof on macOS beside it (FR-064, decided in Clarifications). The plan
  carries the wording, as in specs 003 and 004, and no work lands before the owner approves it.
- This spec follows spec 004 in the order of work. 004 has not yet reached `main`; this branch starts from 004's, and
  the merge of the two is the owner's to order.
- The Android device-side reader for cut-off Arabic text is a separate later spec that serves both mobile platforms;
  until it exists `arabic.clipped` is not applicable on either.
- Arabic and English are the report languages. The app is read in whatever language the Simulator is set to, and the
  report states it.
- Personas on iOS follow Android's rule in spec 004: a persona is a condition the developer prepares in the Simulator
  and Meyar verifies, because Meyar changes nothing in the Simulator (FR-005). The persona file, its approval and its
  refusal after an edit are spec 004's and are not rebuilt. Text direction is not a condition of its own; it follows
  the language and is verified by the direction rule, as in spec 004.
- Out of scope: physical iPhones and iPads; apps the developer does not own; Mac apps, Mac Catalyst, watchOS and tvOS;
  setting a persona's conditions in the Simulator for the developer (Meyar only reads them); proposing personas for
  iOS by the optional layer beyond what spec 004 already does for any platform; performance, crash and memory testing; any judgement by a model beyond spec 004's advisory layer; the verbs `open_result`, `open_cart`,
  `set_quantity` and `switch_language`; a run with no browser or device at all; and fixing the app's code.
