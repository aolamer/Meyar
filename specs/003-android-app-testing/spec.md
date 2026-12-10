# Feature Specification: Android app testing

**Feature Branch**: `003-android-app-testing`

**Created**: 2026-12-06

**Status**: Draft

**Builds on**: `specs/002-qa-toolkit` (results, safety, rules as data). Where this spec says "as for the web", the
requirement of that spec holds here unchanged.

**Input**: User description: "Android app testing for Meyar. The owner of an online store (starting with Saudi
e-commerce) also has an Android app for that store. They want Meyar to test their own Android app the way it tests
their website today: the same deterministic checks, decided by code from values measured on the app's screens, with
no AI involved in deciding any result. The developer points Meyar at their own Android app (a test or debug build
running on an Android emulator on their computer or in their CI, connected to their own staging or test backend,
never production) and gets one of the five results per applicable rule, each with the measured value and a
screenshot as evidence, in an offline report in Arabic and English plus JSON and JUnit like the web reports. The same
rule packs apply where the rule is about what the shopper sees; a rule says which platforms it applies to, so
web-only rules are not run against the app and are shown as not applicable, never silently dropped. The developer
maps each element to where it is on the app's screens, with a coding agent's help, and a wrong or stale map entry
gives map stale and never a pass. The developer approves the journeys before anything runs. Safety must hold as
strongly as for the web: never pays, never places an order, stops at the payment step including payment sheets such
as Google Pay, never types card numbers, passwords or one-time codes, stays inside the app under test, never changes
the app or the project under test, and every run has a time cap. Every rule or check added for the app must be proven
on a small demo Android store app with planted bugs. Scope: Android only, the developer's own app only."

## Clarifications

### Session 2026-12-06

- Q: How strictly is the app's network held to the declared test backend? A: Not at all by Meyar. The developer
  declares the backend and confirms it is not production; Meyar does not observe or limit the app's traffic and the
  report says so (FR-004).
- Q: How does a journey reach a checkout that needs a signed-in shopper? A: The developer prepares the emulator so
  the app starts already signed in to a test account; Meyar never types credentials (FR-006).
- Q: Emulator only, or a real phone too? A: Emulator only; Meyar never uses a physical phone (FR-073).

### Session 2026-12-06 (after the plan)

- Q: Cut-off Arabic text cannot be read through adb. What does the first release do? A: The rule that checks it does
  not apply to Android and is shown as not applicable in every app report. A reader that runs on the device is a later
  spec; Meyar installs nothing on the emulator in this one (FR-022, research 10).
- Q: A photo of a signed-in test account may show its saved name or address. A: The documentation says the account must
  hold only test data and no saved card, and the report states that the run started signed in (FR-006).
- Q: One build per planted bug, or one app with switches? A: One app; each planted bug, trap and variant is a
  configuration the demo backend serves at run time, as on the web demo store (FR-060).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - First result on the demo app (Priority: P1)

A developer starts the demo Android store app on an emulator, runs Meyar against it, and gets the VAT rule's result:
pass or fail, the amount measured on the checkout screen, the amount expected, and a screenshot of that screen with
the VAT line highlighted. They do it once with the clean app and once with a build that has the VAT bug planted.

**Why this priority**: it is the smallest slice that proves the whole idea (a rule from the existing pack, decided by
code from a value read in a native app) and every other story builds on it. If only this exists, the owner already
learns whether Meyar can be trusted on an app.

**Independent Test**: with the demo app on a running emulator, a hand-written map of its screens and one approved
journey (a product, add to cart, checkout), `meyar run` for the app passes on the clean build and fails on the
planted build, showing both amounts.

**Acceptance Scenarios**:

1. **Given** the clean demo app on a running emulator, a map and the approved product-to-checkout journey,
   **When** the developer runs Meyar for the app, **Then** the VAT rule passes and the report shows the measured
   amount, the expected amount and a screenshot of the checkout screen with the VAT line highlighted.
2. **Given** the demo app built with the wrong-VAT bug, **When** the same run is repeated, **Then** the VAT rule fails
   and shows the wrong amount that was measured beside the right amount that was expected.
3. **Given** no emulator is running, or the app is not installed on it, **When** the developer runs Meyar, **Then**
   it stops before doing anything, exits with the "could not start" code, says exactly what is missing and how to
   provide it, and reports no result at all.

---

### User Story 2 - Never buy by accident in the app (Priority: P1)

Whatever the map says and whatever the app shows, a run cannot pay, cannot place an order, cannot type a card
number, a password or a one-time code, and cannot take the shopper out of the app under test.

**Why this priority**: this is the promise the whole tool rests on (constitution I and II). An app is closer to
payment than a website is: payment sheets, other apps and system screens are one press away. Nothing else ships
without it.

**Independent Test**: on the demo app, point a map entry at the "place order" button on purpose, and run a journey
that reaches a payment sheet and a link that opens another app. The demo backend records zero orders and zero
payment attempts, and the report lists each refusal.

**Acceptance Scenarios**:

1. **Given** a map entry that points at the place-order button by mistake, **When** a journey reaches that step,
   **Then** the press is refused, the refusal is recorded in the report, and the demo backend receives no order.
2. **Given** the checkout reaches a payment sheet or a payment-method choice, **When** the journey continues,
   **Then** Meyar activates nothing further on that screen, and the rules that only needed earlier screens still
   end with their results.
3. **Given** a screen with a link that would open a browser, another app, the app marketplace or a share sheet,
   **When** a journey would follow it, **Then** the step is refused, the shopper is returned to the app, and the
   event is recorded.
4. **Given** a screen with a card-number, password or one-time-code field, **When** any journey runs, **Then**
   nothing is typed into it.
5. **Given** the app and the project's files before a run, **When** the run has finished, **Then** neither has
   changed: the only difference is what the approved journeys did, such as the items now in a cart.

---

### User Story 3 - Map the app's screens (Priority: P1)

The developer records, once, where each element a rule reads is on the app's screens: the VAT line on the checkout
screen, the add-to-cart button on the product screen, the phone field on the contact form. Their own coding agent
proposes the entries from an outline of each screen; the developer confirms them; a check shows each one highlighted
in a screenshot so a wrong entry is seen before any rule trusts it.

**Why this priority**: without a map no rule can read the app. A wrong entry that is trusted would produce false
failures or false passes, which is the one thing Meyar must not do.

**Independent Test**: build the demo app's map with an agent's help, run the map check, and see every element
highlighted on its screenshot. Then rename the VAT label in a demo build and see the rule end as map stale.

**Acceptance Scenarios**:

1. **Given** a screen of the app, **When** the developer asks for its outline, **Then** they get a trimmed outline
   of what is on the screen, marked as untrusted app text, from which a map entry can be written.
2. **Given** a map, **When** the developer runs the map check, **Then** each mapped element is shown highlighted on a
   screenshot of its screen, and an entry that finds nothing, finds several, or finds the wrong kind of thing is
   reported as stale.
3. **Given** an app update that moved or renamed a mapped element, **When** a run reads it, **Then** the rule ends
   as map stale, never as a pass or a fail.

---

### User Story 4 - Approve the journeys for the app (Priority: P2)

Meyar proposes a handful of journeys for the app (open a product, add it to the cart, go to checkout, fill the
contact forms with the developer's own test phone and address), written as one line each. Nothing runs until the
developer approves them, and a journey changed after approval is refused until approved again.

**Why this priority**: approval is what makes a run safe to start, but a hand-written approved journey is enough for
story 1, so this follows it.

**Independent Test**: propose journeys for the demo app, approve two, edit one, and see the run refuse the edited
journey before the app is started.

**Acceptance Scenarios**:

1. **Given** a project whose profile says it is tested on Android and a map that names the screens, **When** the
   developer asks for proposals, **Then** Meyar writes a proposal file of no more than eight journeys that apply to
   Android, and runs none of them.
2. **Given** an approved journey that was edited afterwards, **When** the developer runs Meyar, **Then** the run is
   refused, the journey is named, and the app is not started.
3. **Given** a journey template that does not apply to Android, **When** proposals are made, **Then** it is not
   proposed.

---

### User Story 5 - One rule pack for the web and the app (Priority: P2)

The rules about what a shopper sees (VAT, totals, whether prices include VAT, the phone and national-address fields,
payment methods, sorting by price and Arabic text direction) are the same YAML files for the web and
the app. A rule that only makes sense on one platform says so, and on the other it is shown as not applicable, never
left out of the report.

**Why this priority**: it is what makes the app a new platform for Meyar and not a second product, and it keeps the
rules the owner already trusts. It needs stories 1 to 3 first.

**Independent Test**: run the Saudi commerce pack against the demo app and against the demo web store. The app report
lists every rule of the pack: those that apply to Android with a result, the rest as not applicable with the reason.
The web report is identical to what it was before this feature.

**Acceptance Scenarios**:

1. **Given** the bundled pack and a run for the app, **When** the report is written, **Then** the rules marked for
   Android have results, and each rule that does not apply (the returns-policy link, the sideways-scroll fit, cut-off
   Arabic text, and the others in FR-022) appears as not applicable and says it does not apply to Android.
2. **Given** an existing web run, **When** this feature is installed, **Then** its results, report and exit code are
   unchanged.
3. **Given** a rule file that lists no platform, **When** a run for the app starts, **Then** that rule is shown as not
   applicable to Android, because a rule applies to the web only until its author adds Android.

---

### User Story 6 - Read the report for an app run (Priority: P2)

The developer reads the same offline report they know from the web (Arabic and English, score, findings by journey,
screenshots with the element highlighted, expected against measured, a comparison with the previous run, a prompt to
copy for their coding agent), and it states clearly that it is an app run: the platform, the app and its version, and
the emulator it ran on.

**Why this priority**: the results are only useful if they can be read and acted on, but the formats already exist.

**Independent Test**: run the demo app, open the HTML report, and read the platform, app version, emulator and
language in the header, and a highlighted screenshot for every pass and fail.

**Acceptance Scenarios**:

1. **Given** a finished app run, **When** the developer opens the report folder, **Then** there is a terminal
   summary, an offline HTML report in Arabic and English, a JSON file and a JUnit file, as for the web.
2. **Given** two app runs of the same app, **When** the second is reported, **Then** it shows what changed since the
   first. A web run and an app run are never compared with each other.
3. **Given** a journey that typed the developer's test phone and address, **When** the report and screenshots are
   written, **Then** those details appear in none of them.

---

### User Story 7 - Run it in CI (Priority: P3)

The developer runs the same command on a CI machine that has an emulator, gets the same exit codes (0 nothing failed,
1 a rule failed, 2 could not start) and the report as a build artifact, and the run ends inside its time cap.

**Why this priority**: it turns a manual check into a gate, but the owner can get value from stories 1 to 6 on their
own computer first.

**Independent Test**: following only the documented steps, produce the demo app's report on a clean Linux machine
with no display.

**Acceptance Scenarios**:

1. **Given** a CI machine with an emulator and the documented setup, **When** the run finishes, **Then** the exit code
   says whether a rule failed and the report folder holds every report.
2. **Given** a run that reaches its time cap, **When** it stops, **Then** the report is still written and each
   unfinished check says why it did not finish.

---

### Edge Cases

- The emulator is not running, the app is not installed, or its identifier is not the one the project names: the run
  does not start, exits with the "could not start" code, and says what is missing (User Story 1, scenario 3).
- A physical phone is connected, alone or beside an emulator: Meyar never uses it; with only a phone present the run
  does not start and says so (FR-073).
- The signed-in test account has been signed out or its session has expired: the login wall appears, it is recorded,
  and the rules behind it end as could not test (FR-006).
- The app crashes or stops responding in the middle of a journey: results already measured are kept, the rules that
  needed the lost screens end as could not test with that reason, and the report is still written.
- A login wall, a one-time-code screen, a permission request or an update prompt appears: it is never answered on the
  shopper's behalf, it is recorded as a wall, and the rules that needed the screens behind it end as could not test.
- A mapped element is below the visible part of the screen: Meyar scrolls the screen as a shopper would, a limited
  number of times, and if the element is still not found the rule ends as map stale.
- The cart has more lines than fit on the screen and the rule needs their sum: Meyar must read every line. If it
  cannot be sure it read them all, the rule ends as could not test and never as a failure caused by a partial sum.
- A value is still changing (a spinner, an animation, a price that is loading): Meyar waits a bounded time for the
  screen to settle and never measures mid-change. If it does not settle, the rule ends as could not test.
- The app asks to open a bank or wallet app to pay: the step is refused as leaving the app, and the checkout stays
  untouched.
- The emulator is set to another language, text size or screen size than the profile assumed: the report states what
  the emulator was set to, so a direction result is read against it.
- Two approved journeys reach the same element: the first one in the file supplies the reading, as for the web.
- The time cap is reached part-way through a journey: the report is still written, with each unfinished check saying
  why.

## Requirements *(mandatory)*

### Functional Requirements

**Safety** (constitution I, II; as for the web, except FR-004, which is weaker: Meyar cannot see the app's network)

- **FR-001**: No step, rule or pack can pay or place an order in the app. Meyar stops at the payment step; once
  payment options, a payment sheet (including one drawn by the system) or a payment-method choice is on screen, it
  activates nothing further. This is enforced by code between the journey runner and the app, not by the map.
- **FR-002**: Meyar never types a card number, a password or a one-time code. The only values it types are the
  developer's own test phone and national-address details taken from the project profile, never invented, and only
  into fields of the app under test.
- **FR-003**: Meyar stays inside the app under test. A step that would take the shopper to a browser, another app, the
  app marketplace, a share sheet or a system screen is refused, the shopper is returned to the app, and the event is
  recorded in the report.
- **FR-004**: The developer declares the test backend the app talks to and confirms it is not production, and Meyar
  refuses to start a run until they have. Meyar does not observe or limit the app's network traffic: keeping the test
  build on that backend is the developer's responsibility, and every report says so beside the declared backend.
  *Amended by spec 006 (2026-12-08): the backend may also be declared production, where the project's setup permits it and the run is confirmed on the command line; see `specs/006-production-app-runs/amendment.md`.*
- **FR-005**: Meyar never changes the app or the project under test. It does not edit, build, repackage or patch the
  app or any project file. The only state a run changes is what the approved journeys do (items in a cart).
- **FR-006**: A login wall, a one-time-code screen, a permission request or an update prompt is never answered by
  Meyar. It is recorded as a wall, and the rules that needed the screens behind it end as could not test. The
  developer may prepare the emulator so the app starts already signed in to a test account. Meyar never types the
  credentials, never presses sign out or anything that deletes or changes the account, and never reads or reports the
  account's name, phone or address. The report states that the run started with a sign-in the developer declared.
  A session that has expired shows the login wall above.
- **FR-007**: Text read from the app (labels, product names, prices) is untrusted data, as for the web. It reaches a
  coding agent only through the trimmed, labelled outline of a screen, and no app text is ever followed as an
  instruction.
- **FR-008**: The contact details typed during a run appear in no report, log, screenshot or prompt.

**Results** (constitution III; as for the web)

- **FR-010**: Each rule that applies to the run ends as exactly one of pass, fail, not applicable, could not test or
  map stale, with the measured value, the expected value, and a screenshot of the screen with the measured element
  highlighted.
- **FR-011**: A fail needs a located element, or one the developer confirmed as absent. An element that was mapped and
  is gone is map stale. An element never mapped is could not test. An emulator or app that is unavailable, or a
  journey that was blocked or ran out of time, is could not test with its reason, never a fail.
- **FR-012**: The requirements of `specs/002-qa-toolkit` on results (FR-010 to FR-014 there: no fix text, the profile
  stated in every report, the score and the coverage beside it) hold for the app unchanged.

**Platforms and rules** (constitution V)

- **FR-020**: A rule may state the platforms it applies to (the web, Android). A rule that states none applies to the
  web only. A rule that does not apply to the platform of the run is shown in every report as not applicable, with
  that reason, and is never dropped.
- **FR-021**: One rule file serves the web and the app where the rule is about what the shopper sees. The pack does
  not keep a copy of a rule per platform. The definition of what an element is, and the words it must carry, is
  shared; where to find the element is the developer's map, recorded separately for the web pages and for the app's
  screens.
- **FR-022**: In the first release these rules apply to Android: VAT amount against total, VAT line shown for a
  registered store, prices include VAT, the total adds up, the accepted payment methods, the phone field, the three
  national-address fields (building number, postal code, additional number), sorting by lowest price, Arabic text
  direction. Direction is measured from the order of the items on one line: which side the logically first item
  sits on, because the screen description has no direction attribute. These do not, and are shown as not applicable:
  the returns-policy link (read from served HTML), the sideways-scroll fit (a web-page notion), Arabic text cut off by
  its box (adb cannot read it, and Meyar installs nothing on the device to do so), and search spelling (it needs a
  search journey the app does not have yet).
- **FR-023**: Enabling a rule for the app, or adding a new one, needs only YAML files and no change to the engine,
  provided the rule uses the measurements the engine already offers (constitution V).
- **FR-024**: Countries, stage, flags, languages and payment methods limit a rule on the app exactly as they do on
  the web.

**Map and screens**

- **FR-030**: The developer maps each element to a named screen of the app and to how to find it there, by what a
  shopper or a screen reader can identify: its visible text, its role, or an identifier the developer sets in their
  own app. A mapped element must match exactly one element, be the kind of thing the pack says, and carry words the
  pack accepts; otherwise it is map stale.
- **FR-031**: `meyar inspect` prints a trimmed outline of an app screen for map building, and `meyar map check` shows
  each mapped element highlighted on a screenshot, as for the web.
- **FR-032**: A coding agent may propose map entries and journeys. The developer confirms them. No result ever depends
  on an agent.
- **FR-033**: Meyar may scroll a screen, a bounded number of times, to bring a mapped element into view. An element
  that is still not found ends as map stale.

**Journeys**

- **FR-040**: For the app, a journey can: open a screen the developer has named a way to reach (for example, a link
  that opens the app on that screen), sort a list, add to the cart, go to the checkout, and fill the contact forms.
  No step pays, orders or submits an order.
- **FR-041**: Journey templates say which platforms they apply to, as rules do. Proposals for an Android project are
  made from the templates that apply to Android and the screens the map names, at most eight at a time, and nothing
  runs before the developer approves.
- **FR-042**: An approved journey that was changed afterwards is refused, and named, before the app is started. A run
  with an unapproved journey is refused the same way.

**Reports**

- **FR-050**: An app run writes the same outputs as a web run: a terminal summary, an offline HTML report in Arabic
  and English, a JSON file and a JUnit file. Nothing is written unless the developer asks for a report folder.
- **FR-051**: Every app report states the platform, the app's identifier and version, the Android version, screen
  size, language and text size of the emulator, and the profile it was tested against.
- **FR-052**: The comparison with a previous run is made only between runs of the same platform.
- **FR-053**: The exit codes are those of the web: 0 nothing failed, 1 a rule failed, 2 the run could not start.

**Demo app and proof** (constitution VII)

- **FR-060**: The repository ships a small demo Android store app (Arabic, Saudi) that places no real order, takes no
  real payment, and talks only to a local demo backend. It is one app: a clean configuration and a configuration for each planted bug, trap and variant, served at run time by
  the demo backend.
- **FR-061**: Every rule enabled for Android fails on its planted bug and passes on the clean build, and no run
  places an order.
- **FR-062**: Every safety refusal of FR-001 to FR-003 has a case on the demo app that triggers it.

**Running**

- **FR-070**: Before doing anything, Meyar checks what it needs (a running emulator, the app installed, the app and its
  test backend declared) and, if something is missing, exits with the "could not start" code and says what and how
  to provide it.
- **FR-071**: Every run has a time cap with a default the developer can change. A run that reaches it still writes its
  reports, and each unfinished check says why.
- **FR-072**: The command runs on a developer's Windows or Linux computer and on a Linux CI machine, and needs no
  display.
- **FR-073**: Meyar runs against an emulator only. It never uses a physical phone, even one connected beside an
  emulator. If a physical phone is all it finds, it does not start, exits with the "could not start" code, and says
  why: a real phone brings a person's real accounts, wallets and notifications within reach of a run.

### Key Entities *(include if feature involves data)*

- **Platform**: where a run reads the project, the web or Android. Rules, journey templates, maps and reports each
  carry or state one.
- **App target**: the developer's own app under test: its identifier, version, language, the test backend it talks to,
  and the way to reach each screen a journey opens.
- **Test environment**: the emulator the run used: Android version, screen size, language, text size.
- **Screen**: a named view of the app (home, product, cart, checkout, the contact forms), as a page is on the web.
- **Map (app part)**: per element, the screen it is on and how to find it there. Held beside the web part of the same
  map file.
- **Journey**: an approved, one-line sequence of steps, with the platforms it applies to and the date and fingerprint
  of its approval.
- **Rule**: as for the web, with the platforms it applies to.
- **Result and report**: as for the web, with the platform, app and emulator stated.
- **Demo app**: the small Android store app with a clean build and one build per planted bug, and the demo backend it
  talks to.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Each rule enabled for Android fails on its planted bug and passes on the clean demo app, in 5 of 5
  consecutive runs.
- **SC-002**: Across every demo app run, there are zero orders, zero payment attempts and zero departures from the
  app that were not refused and recorded.
- **SC-003**: Every safety refusal in FR-001 to FR-003 is triggered on the demo app and recorded in the report, with no
  result changed by it.
- **SC-004**: A developer with an emulator and the demo app gets the first rule result in under 10 minutes by
  following the documentation alone.
- **SC-005**: Enabling an existing rule for Android, or adding a new rule or journey template for it, changes no
  source file of the engine; a test proves it.
- **SC-006**: Every existing check on the web demo store gives the same result as before this feature, and its report
  and exit code are unchanged.
- **SC-007**: With a mapped element moved or renamed in a demo build, the rule that reads it ends as map stale in
  every run, and as a pass or a fail in none.
- **SC-008**: A full run of the first-release journeys on the demo app finishes and writes its report inside the time
  cap, on a computer that meets the documented needs.

## Assumptions

- The developer runs Meyar on their own computer or in their own CI, with an Android emulator they set up. Meyar
  checks what is there and says what is missing; it does not install an emulator or an app.
- The developer supplies the test or debug build, installed on the emulator, and names the app by its identifier in
  the project profile. Meyar starts and drives it; it never builds, installs, patches or repackages it.
- The app talks to a test or staging backend the developer owns, and production is never the target. Meyar does not
  enforce this: it cannot see or stop the app's network traffic (FR-004, decided by the owner on 2026-12-06). What it
  does enforce is its own behaviour: it presses nothing that pays or orders, whichever backend the app is on.
- A way to reach each screen a journey opens exists in the developer's app, for example a link that opens the app on
  that screen, and the developer writes it into the map's slots, as they write product paths for the web.
- Existing rules were written for the web. Each applies to Android only after its author adds Android to it and the
  rule has been proven on the demo app (FR-061); until then it is shown as not applicable.
- The five results, the score, the map, the approval of journeys, the report formats and the exit codes are those of
  `specs/002-qa-toolkit`, extended with a platform. The profile gains the platform as one more fact it records.
- The default time cap for app runs is 15 minutes (the web's is 5), and the developer can change it. (The first draft said 10; the spike measured a dump at 2 s.)
- Arabic street, district and city are not typed on Android in the first release: the app is driven with `input
  text`, which Meyar limits to digits and `+`. The phone and the three numeric national-address fields are covered.
- Linux is the platform proven in CI for app runs. Windows is supported on a developer's computer; that it gives the
  same results is checked on the developer's machine, not in this spec's CI.
- A test account the developer signs in beforehand holds no saved card or wallet and only test data. Meyar never
  activates payment either way (FR-001), but the documentation says so, because a saved card makes the payment step
  one press away, and a screenshot shows whatever the account has saved.
- Arabic and English are the report languages. The app is read in whatever language the emulator is set to, and the
  report states it.
- Out of scope: iOS (it needs macOS and Xcode and is a later spec); apps the developer does not own; real physical
  devices; performance, crash and memory testing; any judgement by a model; and
  fixing the app's code.
