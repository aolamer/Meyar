<!--
Sync Impact Report
==================
Version change: 13.0.0 → 14.0.0 (MAJOR, 2026-12-14, spec 011, "research reads": in research mode, a page's own script may send a
`POST` that matches a list of read requests shipped with the tool, and every request of a visit goes through one egress point
that checks the address of each connection when it is made. MAJOR because it widens what a visit may send to a site that never
chose it, under Principle II. The visit still presses, types and submits nothing. The owner approved it on 2026-12-14, as gate G1
of the spec, after choosing A, A, A on its three questions.)

Modified principles (14.0.0):
- II. Stay in Bounds and Protect People: the research clause gains the read list, its limits, and the egress point.
Added sections: none
Removed sections: none
Removed requirements: none
Sources: specs/011-research-reads/spec.md (FR-001 to FR-013 and the draft amendment at its end), spec 009 risks R1 and R3
Deferred placeholders: none

Previous version change: 12.0.0 → 13.0.0 (MAJOR, 2026-12-13, spec 010, User Story 8: after a handover in an order test, the person's payment may go on
to the payment gateway's and the bank's own pages in that window. MAJOR because it widens where a window of the tool may go, under Principle
II. It changes nothing for a run, nor for an order the tool places itself. The owner approved it on 2026-12-13, as gate G6 of the plan.)

Modified principles (13.0.0):
- II. Stay in Bounds and Protect People: the first bullet gains the payment's pages after a handover, where nothing is read or kept.
Added sections: none
Removed sections: none
Removed requirements: none
Sources: specs/010-guided-setup/contracts/safety.md (gate G6, W-S7), research.md section 25
Deferred placeholders: none

Previous version change: 11.0.0 → 12.0.0 (MAJOR, 2026-12-13, spec 010, User Stories 8 to 10, "order tests": the tool may walk to the payment step
and hand over to a person, may place an order itself in a sandbox that the store's own pages prove, and may place one on the developer's
live store within limits that the store enforces too. MAJOR because it weakens Principle I on purpose, in three named cases. Outside an
order test every limit stays. The owner approved it on 2026-12-13, as gate G5 of the plan: "yes to all 3".)

Modified principles (12.0.0):
- I. Never Buy by Accident: the first two bullets except order tests; the bullet on watched journeys (11.0.0) is replaced by three,
  handover, sandbox and live store within limits, and one for what holds in all of them; the one step that orders; the rationale.
- II. Stay in Bounds and Protect People: in an order test, a test account's sign-in and a code that a gateway publishes for tests.
Modified sections: the quality gate before a release reads "no order recorded outside an order test".
Added sections: none
Removed sections: none
Removed requirements: "There is no test mode"
Sources: specs/010-guided-setup/spec.md (FR-058 to FR-066, FR-074 to FR-085), contracts/safety.md, contracts/orders.md, research.md 21, 23
Deferred placeholders: none

Previous version change: 10.1.0 → 11.0.0 (MAJOR, 2026-12-13, spec 010, User Story 8: a person may complete a purchase themselves, on a store
confirmed to take test orders only, in a window the tool opened to watch. The tool itself still never buys, orders or pays, in any mode.
MAJOR because Principle I is non-negotiable and the tool no longer closes the network at the payment step of that one window. The owner
approved it on 2026-12-13, as gate G4 of the plan.)

Modified principles (11.0.0):
- I. Never Buy by Accident: one new bullet, the watched journey, with its limits. Every other bullet is unchanged.
Added sections: none
Removed sections: none
Removed requirements: none
Sources: specs/010-guided-setup/spec.md (FR-058 to FR-066), contracts/safety.md (W-S1 to W-S10), research.md section 21
Deferred placeholders: none

Previous version change: 10.0.1 → 10.1.0 (MINOR, 2026-12-13, spec 010, "guided setup": a coding agent may also propose entry steps, and the
developer may confirm map entries and entry steps in words to the agent. A new permission with its limits, under principle IV; Principles
I and II are unchanged and bind every entry step. The owner approved it on 2026-12-13, after choosing option C: elements, pages and entry
steps in the chat, journeys in the developer's own terminal.)

Modified principles (10.1.0):
- IV. Code Decides; an Agent Only Maps: the bullet on what an agent may propose gains entry steps (presses that close what covers a page,
  or choose a country, a language or a store), what the tool refuses whoever approved it, where each thing is confirmed, and that a report
  says it cannot check a confirmation given to an agent. Scenarios are confirmed by the developer in a terminal.
Added sections: none
Removed sections: none
Removed requirements: none
Sources: specs/010-guided-setup/spec.md (FR-017 to FR-029), contracts/safety.md, research.md sections 6 to 9
Deferred placeholders: none

Previous version change: 10.0.0 → 10.0.1 (PATCH, 2026-12-12, spec 009, "research mode: the stories": the optional AI layer may read the pictures a
research visit saved, as it reads those of a run or an exploration. A clarification, not a new rule: every limit of the layer is unchanged
(off by default, the developer's own command, pictures only and only before any contact detail was typed, only the model the developer
named, what a model returns is untrusted plain text and never a result). The owner approved it on 2026-12-12.)

Modified principles (10.0.1):
- II. Stay in Bounds and Protect People: in the AI-layer bullet, "only the pictures a run or an exploration saved" becomes "only the
  pictures a run, an exploration or a research visit saved".
- IV: in the AI-layer bullet, "files a run or an exploration already wrote" becomes "files a run, an exploration or a research visit
  already wrote".
Added sections: none
Removed sections: none
Removed requirements: none
Sources: specs/009-research-mode/spec.md (FR-016 to FR-019), the draft in ledger.md, precedent 8.0.1
Deferred placeholders: none

Previous version change: 9.0.0 → 10.0.0 (MAJOR, 2026-12-11, spec 009, "research mode": the tool may visit one public website that the
developer does not own, to read its journeys for UX research, under strict limits. Visiting a site that was not given as the
developer's own store redefines a promise of Principle II ("visit only the store it was given"), so Governance makes it MAJOR,
as for 3.0.0, 6.0.0, 7.0.0, 8.0.0 and 9.0.0. The owner approved it on 2026-12-11, after answering three questions: other hosts
of the same registered domain are followed automatically; the pictures of a third party's pages are kept only if the user asks;
the user's confirmation is made once per site and remembered, bound to the site's host and date.)

Modified principles (10.0.0):
- II. Stay in Bounds and Protect People: the first bullet gains "except in research mode"; a new starred bullet follows it. In
  research mode the tool MAY visit one public website that the developer does not own, named by the developer and confirmed in a
  terminal as the developer's responsibility; no agent, model, map, scenario, rule pack or page can give, replace, renew or skip
  the confirmation. The tool MUST open only public pages by plain page loads of the site's own links, on the host named and the
  hosts of the same registered domain (never a domain that many unrelated parties share); refuse addresses that are not public
  and every redirect or host that is not; obey the site's robots file for every page; pace itself within a small budget; and stop
  on a login, CAPTCHA, bot wall or one-time code. It MUST NOT press, type, select, submit, accept, add, save or create anything,
  keep cookies or storage between visits, or disguise itself. Its report MUST label every statement as observed from public pages
  by an automated visit and MUST NOT hold a pass, a fail, a score or a rule result about the site. The notice rule ("Users MUST be
  told to scan only stores they own or have permission to test") gains that, in research mode, the user alone is responsible for
  the site's terms, a robots file is not permission, and a report of a site that is not theirs is not to be committed.
  All earlier clauses are kept: Principle I is unchanged, the tool still never pays, orders, logs in or bypasses a CAPTCHA, and
  every rule of the other modes is as before.

Added sections: none
Removed sections: none
Removed requirements: none
Reason: a designer or a product owner learns from sites that are not theirs; the explorer can already read public pages and
press nothing, but the constitution forbade pointing it at them. The amendment allows that visit in one narrow mode and keeps
every protection of the people the visit affects, who never chose it.
Sources: specs/009-research-mode/spec.md (FR-001 to FR-024 and the draft amendment at its end), the owner's three decisions of
2026-12-11
Deferred placeholders: none

Previous version change: 8.0.1 → 9.0.0 (MAJOR, 2026-12-11, spec 008, "tracking and API checks": in the emulator or the Simulator, the
tool may switch on and read the analytics debug log of the app under test, to check the tracking events a journey sends. Reading
more than the app's own screens weakens a promise of Principle II, so Governance makes it MAJOR, as for 8.0.0. The owner approved it
on 2026-12-11, after answering four questions: Android and iOS together; the iOS fallback that writes the app's two debug settings
in the Simulator and deletes them after the run is allowed; the draft wording of research 14 as it stands; and physical devices stay
out of this amendment. The owner chose to lift the ban on physical devices in a later spec with its own amendment, which will also
extend the debug log to real phones.)

Modified principles (9.0.0):
- II. Stay in Bounds and Protect People: in the bullet for an app, after "MUST NOT use a physical device", a sentence that lets the
  tool, in the emulator or the Simulator, switch on and read the app's analytics debug log, under five MUSTs: only that app's
  analytics lines, each line dropped once read, only the parameters the developer's tracking plan names, no identifying data, and
  every changed setting restored on every way a run ends. The report says that the app's tracking events were sent. All earlier
  clauses are kept: the tool still does not observe or limit the app's network traffic, and still never uses a physical device.

Added sections: none
Removed sections: none
Removed requirements: none
Reason: a tracking plan can be checked in apps only through the analytics debug log; the web part of spec 008 needs no amendment
(blocking a tracking request is stricter than before, and watching the page's own calls is reading what the page does).
Sources: specs/008-tracking-and-api-checks/spec.md FR-031 to FR-037 and FR-041, research.md section 14, ledger.md (T002)
Deferred placeholders: none

Previous version change: 8.0.0 → 8.0.1 (PATCH, 2026-12-10, spec 007, "the store explorer": an exploration counts as a run for what the
optional AI layer may read. No meaning changes. The owner approved the wording on 2026-12-10.)

Modified principles (8.0.1):
- II. Stay in Bounds and Protect People: in the AI-layer bullet, "only the pictures a run saved" becomes "only the pictures a run or
  an exploration saved".
- IV. Code Decides; an Agent Only Maps: in the AI-layer bullet, "work only on files a run already wrote" becomes "work only on files a
  run or an exploration already wrote".

Added sections: none
Removed sections: none
Removed requirements: none
Reason: spec 007 adds `meyar explore`, which proposes the store map and writes photos of candidate elements. The owner chose (Q2 B)
that the optional AI layer may give its opinion on those photos. The words "a run" are made explicit rather than read broadly.
Sources: specs/007-store-explorer/research.md section 20, spec.md FR-033
Deferred placeholders: none

Previous version change: 7.0.0 → 8.0.0 (MAJOR, 2026-12-08, spec 006, "runs of a mobile app against production": Principle II no longer
requires that the backend of an Android or iOS run be a test backend. The developer may permit production runs of an app in the project's
setup, at a read-only level or a full level, and each such run is confirmed on the command line and says in its report that it ran on
production. This weakens a promise of Principle II, so Governance makes it MAJOR, as for 3.0.0, 6.0.0 and 7.0.0. Spec 005 landed first
and took 7.0.0, so this amendment is 8.0.0. The owner approved it on 2026-12-08, after answering four questions:
two levels offered by the interview; the interview saves the choice and every production run also needs --confirm-production;
no default answer; Android and iOS together.)

Modified principles (8.0.0):
- II. Stay in Bounds and Protect People: in the bullet for an app, "the developer declares the test backend and confirms it is not
  production" becomes: the developer declares the backend and confirms either that it is a test backend, or (only where the project's
  setup permits production runs, and only for a run confirmed on the command line) that it is production, at the read-only level or
  the full level; the report says which. At the read-only level the tool presses nothing that adds, saves or sends. The tool still
  does not observe or limit the app's network traffic, still never pays or orders, and the report says that it cannot see what the app
  sent. All earlier clauses are kept, and a test backend's behaviour is unchanged.

Added sections: none
Removed sections: none
Removed requirements: none
Reason: the owner's objective that Meyar can QA an application after a deployment, which may be to production; the earlier rule was a
default of caution, not a technical limit (the web already may run on a live store because the tool controls the browser).
Sources: specs/006-production-app-runs/amendment.md and contracts/production-runs.md
Deferred placeholders: none

Previous version change: 6.0.0 → 7.0.0 (MAJOR, 2026-12-08: Principle II is weakened for runs against an iOS app, as it was for Android in 3.0.0; the
Governance section counts this as a major change. Spec 005 was drafted as 4.0.0 → 5.0.0 and then 5.0.0 → 6.0.0; spec 004's amendment A1
landed first and took 6.0.0, as its section 5 and decision A1-6 provide, so this amendment is 7.0.0)

Modified principles:
- II. Stay in Bounds and Protect People: the exception for an Android app now covers an iOS app too. For a run against an
  Android app or an iOS app the store is the one app under test; the tool presses and reads only that app's own screens,
  refuses any step that leaves it, returns to it and records the event, and never uses a physical device. It does not observe
  or limit the app's network traffic; the developer declares the test backend and confirms it is not production. For an iOS
  app the tool may use one helper of its own inside the iOS Simulator, which carries out only what the tool's own checks on
  the Mac have allowed, and which is named in the documentation and in every report. All earlier bullets are kept.
- Technology and Platform Constraints: "run on Windows and Linux and give the same results on the demo store on both" now
  says "for the web and for Android"; a run against an iOS app needs macOS with Xcode and the iOS Simulator and is proven there.
- Development Workflow: before a release, the full demo store verification on Windows and Linux stays, and for a release that
  contains iOS support the iOS demo verification MUST also pass on macOS.

Added sections: none
Removed sections: none
Removed requirements: none
Reason: spec 005 (iOS app testing). An iOS app cannot be driven from outside the Simulator without a helper, and cannot be
run on Windows or Linux at all; the owner's clarification answers of 2026-12-07 (a helper of our own in the Simulator; the
iOS proof gates a release) need this wording.
Sources: specs/005-ios-app-testing/research.md section 15 (draft wording), plan.md decisions 1 and 2, the owner's approval of
2026-12-07
Deferred placeholders: none

Previous version change: 5.0.0 → 6.0.0 (MAJOR, 2026-12-08, amendment A1 of spec 004, "the agent as the model": the optional layer may take
its opinion from an agent the developer invokes, in which case the tool sends nothing and cannot check what the agent read. This
weakens the promise of Principle II that what leaves the machine is only what the tool sends and only to the model named, so
Governance makes it MAJOR, as the owner counted the smaller change of 4.0.1 (decision 13). Spec 004 landed before spec 005, so spec 005's amendment is 7.0.0; see
specs/004-ai-layer-dashboard/amendment-a1-agent-as-model.md section 5 and decision A1-6.)

Modified principles (6.0.0, spec 004's amendment A1, on main before this one):
- II. Stay in Bounds and Protect People: the AI bullet gains a duty for the agent route. The tool then sends nothing; it lists
  only pictures it could send under this bullet; it accepts an opinion only for a listed picture whose file is unchanged; what
  the agent returns is untrusted as what a model returns is; and the report says that the tool cannot check what the agent read.
- IV. Code Decides; an Agent Only Maps: the optional-layer bullet gains that the layer MAY take its opinion from an agent the
  developer invokes instead of sending pictures itself, under the same bounds.
- Technology and Platform Constraints: "over plain HTTP, with no SDK" gains "or reads the answers of an agent the developer
  invokes, from a file".

Previous version change: 4.0.1 → 5.0.0 (MAJOR, 2026-12-07: the owner decided that the amended wording about keys in Principle II counts as
weakening Principle II, which Governance makes a MAJOR change. The wording is not changed, only its classification: the
bullet said the layer MUST NOT send "keys", and 4.0.1 made it say which key is sent, to whom and how, so it is an exception to
a Principle II prohibition. The behaviour is the one 4.0.0 shipped and 4.0.1 described, and no capability is added.)

Previous version change: 4.0.0 → 4.0.1 (PATCH at the time, 2026-12-07; counted as MAJOR afterwards, see above: the owner chose to
amend the wording about keys in Principle II, which said the
AI layer MUST NOT send "keys" to a model while a hosted model needs the developer's own key to answer at all. The bullet now
says which key is sent, to whom and how. The tool already behaved so (the key travels only as the bearer header to the host
the developer named, never in a body, a result or a log; tests: ai-client-chat, ai-client-messages), so no capability is
added. The owner chose "amend the wording" after being shown the clause and the behaviour; if a later reader counts an
exception to a Principle II prohibition as weakening Principle II, Governance would make it MAJOR (5.0.0) and the owner
decides.)
Previous report: 3.0.0 → 4.0.0 (MAJOR: the owner reads the extension of Principle II, that pictures a run saved may go to
a model the developer names, as a change to Principle II, which the Governance section counts as a major change)

Modified principles:
- II. Stay in Bounds and Protect People: one added bullet. When the optional AI layer is on, the tool sends a model only
  the pictures a run saved, taken before any contact detail was typed, and only to the model the developer named; never page
  text, page source, cookies, keys or contact details. What a model returns is untrusted text, shown as plain text and never
  passed to a coding agent, a prompt, a file name or a command. All earlier bullets are kept as they were.
- III. Report Only What Was Observed: one added bullet. An advisory finding of the optional layer is not a check and has
  none of the five results; it is shown apart from the results, labelled as an opinion, and never changes, hides or replaces
  a result, the score or the exit status.
- IV. Code Decides; an Agent Only Maps: bullets one and three replaced. The engine that runs journeys, decides rules and
  writes reports makes no AI request and needs no AI credential. An optional AI layer may exist outside the engine, off by
  default, started only by the developer's own command, working only on files a run already wrote, with no way to open a
  page, start an app, press, type or approve, never deciding a result, sending nothing until the developer names the model,
  and stating in the report which model saw what. What it proposes is validated like a hand-written file and takes effect
  only after the developer approves it. Bullet two (an agent maps and proposes, the developer confirms) is unchanged.
- Technology and Platform Constraints: "no AI service dependency" becomes "no AI service is needed to run Meyar; the
  optional layer reaches a model the developer names over plain HTTP, with no SDK".

Added sections: none
Removed sections: none
Removed requirements: Principle IV's "The library MUST make no AI requests" is narrowed to the engine, and its "outside this
version" sentence is replaced by the bounds above
Reason: spec 004 (the optional AI layer and the screen map dashboard). Principle IV reserved a judgment layer for later; this
brings it in with bounds so that code still decides every result.
Sources: specs/004-ai-layer-dashboard/research.md section 12 (draft wording), the owner's decisions and approval of 2026-12-07
Deferred placeholders: none
Previous report: 2.0.0 → 3.0.0 (MAJOR: Principle II weakened for runs against an Android app; specs/003-android-app-testing/
research.md section 19, the owner's approval of 2026-12-07), and 1.0.0 → 2.0.0 (MAJOR: principles III, IV and VI redefined,
test mode removed; the owner's approval of 2026-12-06 and docs/pivot/2026-12-05-migration-plan.md)
-->

# Meyar Constitution

Meyar is an open-source QA toolkit for people who build with AI coding tools. It checks whether a
web project is correct for its business and country, starting with Saudi e-commerce. It drives
real pages, so safety and honesty come before coverage. Meyar reports problems; it never fixes
code.

## Core Principles

### I. Never Buy by Accident (NON-NEGOTIABLE)

- *The tool MUST NOT place an order or submit payment details, except in an order test, as the
  bullets below allow.*
- *Outside an order test the tool MUST stop at the payment step. Once payment options are on
  screen it MUST NOT activate anything that could submit an order.*
- ***Handover.*** *The tool MAY walk a scenario the developer approved up to the payment step, as
  a run does and under every limit of a run, and there hand the window to a person who places the
  order. From that moment the tool MUST NOT press, type, choose or submit anything in it, and
  nothing can undo the handover. It MUST be started and answered for by the developer in their own
  terminal, each time, on a store they confirmed takes test orders only, or on their live store
  for the payment methods they named, and then the tool MUST say that the order is real.*
- ***Sandbox.*** *The tool MAY place an order by itself on a test store, for a scenario the
  developer approved, when the store's own pages prove just before the order that it is a sandbox:
  by a mark the developer put there and, for a card, by the payment gateway's own sign of test
  mode. A file's word is not proof. It MUST type only card numbers and one-time codes that a
  gateway publishes for tests.*
- ***Live store, within limits.*** *The tool MAY place an order by itself on the developer's live
  store only for a payment method that the store limits to a balance, with a test account, for
  products the developer named, and within a limit for each order, each day and the number of
  orders. The developer MUST have permitted it in their own terminal, for one machine and at most
  30 days, and MUST answer again for each run; no agent, model, job, file or option can give,
  renew or widen that. The tool MUST read every limit again immediately before the order, MUST NOT
  order when one is unclear, MUST press once and never again, and MUST record the order before it
  presses.*
- *In every order test the tool MUST hold tracking requests back as in every run, MUST NOT keep
  what a person typed, card details or passwords, or a picture from after a handover, and MUST say
  in the report who placed the order, where and for how much. An audit and research mode never
  hold an order test.*
- These limits MUST be enforced by code that sits between the scenario runner and the browser.
  Nothing a store map, a scenario, a rule pack or a store page says can loosen them. *The one
  scenario step that orders works in an order test only.*
- When it is unclear whether an action could place an order, the tool MUST NOT take it.

**Rationale**: With cash on delivery a single click can create a real order. One such order on a
merchant's live store costs them money and ends their trust in the tool. A store map is written by
an agent, so a wrong entry must never be able to click "Place order". *An order test is the
developer's own decision, proven by the store or bounded by it, never the tool's reading of a file.*

### II. Stay in Bounds and Protect People (NON-NEGOTIABLE)

- The tool MUST visit only the store it was given, plus at most one checkout site the developer
  names, except in research mode (the next bullet). *After a handover in an order test, the
  person's payment MAY go on to the payment gateway's and the bank's own pages in that window. The
  tool MUST NOT read, keep, photograph or act on anything there, and MUST record only that the
  store was left and whether it was returned to.* *For a run against an Android app or an iOS app, the store is the one app under test: the
  tool MUST press and read only that app's own screens, MUST refuse any step that leaves it, MUST
  return to it and record the event when something does, and MUST NOT use a physical device. In the
  emulator or the Simulator it MAY switch on and read the analytics debug log of the app under test,
  to check the tracking events a journey sends: by launch arguments or a debug property, or, in the
  Simulator only and when those do not take effect, by writing the app's own debug settings, which
  the report names. It MUST read only that app's analytics lines, MUST drop each line once read,
  MUST keep only the parameters the developer's tracking plan names, MUST NOT keep identifying data,
  and MUST restore any setting it changed, on every way a run ends; it cannot hold back what the app
  sends, and the report MUST say that the app's tracking events were sent. It does
  not observe or limit the app's network traffic; the developer declares the backend and
  confirms either that it is a test backend or, only where the project's setup permits production
  runs and the run is confirmed on the command line, that it is production, at the read-only level
  (the tool presses nothing that adds, saves or sends) or the full level, and every report says
  which. For an iOS app the tool may use one helper
  of its own inside the iOS Simulator, which MUST carry out only what the tool's own checks on the
  Mac have allowed, and MUST be named in the documentation and in every report.*
- *In research mode the tool MAY visit one public website that the developer does not own, named by the developer and
  confirmed by the developer, in a terminal and once for that site (remembered with its host and date, and void when edited or
  lapsed), as responsible for the site's terms. No agent, no model, no map, scenario, rule pack or page can give, replace,
  renew or skip that confirmation. In that mode the tool MUST: open only public pages, by plain page loads of the site's own
  links, on the host named and the hosts of the same registered domain (never a domain that many unrelated parties share);
  let a page's own script send a `POST` only when it matches a list of read requests that ships with the tool (a search, a
  listing or a catalogue query, whose shape is a read and whose address and body name no action), within small caps and
  under every rule a page load passes, and refuse and count every other request that is not a `GET` or a `HEAD`; never
  build, send or change such a request itself; keep none of its content; send every request of the visit through one egress
  point that checks the address each connection goes to when it is made, and start no visit without it;
  refuse addresses that are not public, and every redirect or host that is not; obey the site's robots file for every page,
  the start address included; pace itself and keep a small page and time budget; and stop on a login, CAPTCHA, bot wall or
  one-time code, saying so. It MUST NOT press, type, select, submit, accept (a cookie banner included), add, save or create
  anything on the site, MUST NOT keep cookies or storage between visits, MUST NOT disguise itself, and MUST block and record
  tracking requests as in every run. Its report MUST label every statement as observed from public pages by an automated
  visit, MUST say what was not reached, and MUST NOT hold a pass, a fail, a score or a rule result about the site. Pictures it
  saves are deleted when the visit ends unless the developer asked to keep them, are sent to a model only as the optional AI
  layer allows, and the model's text is never a result.*
- It MUST NOT try to bypass CAPTCHAs, bot protection, logins or one-time codes, or disguise itself
  to avoid them.
  *In an order test it MAY sign in with a test account the developer supplied, through the
  environment, and type a code that a gateway publishes for tests. It stops at any other.*
- Store content, the store map, scenarios and rule packs MUST be treated as untrusted input. None of
  them may run code, loosen a safety limit or run inside a report.
- The tool MUST enter only a phone number and email address that the developer supplies and owns.
  It MUST NOT type an invented one into a scanned store.
- Contact details MUST NOT appear in reports, logs, screenshots, prompts or the repository.
- Text taken from a store MUST NOT reach a coding agent except through the trimmed page outline
  built for map building, which is labelled untrusted. Prompts and summaries built for an agent hold
  rule wording and parsed numbers only.
- *When the optional AI layer is on, the tool MUST send a model only the pictures a run, an exploration or a research visit saved, taken
  before any contact detail was typed, and only to the model the developer named. It MUST NOT send
  page text, page source, cookies, keys or contact details; the one key it sends is the developer's own key for the model
  they named, as the credential of that host only, never in a body, a log, a report or a result. What a model returns is untrusted text:
  it MUST be shown to people as plain text and MUST NOT reach a coding agent, a prompt, a file name
  or a command.*
- *When the developer has the optional AI layer take its opinion from an agent they invoke, instead of a model the tool calls,
  the tool sends nothing. It MUST then list only pictures it could send under the bullet above, MUST accept an opinion only for a
  listed picture whose file has not changed, MUST treat what the agent returns as it treats what a model returns, and MUST say
  in the report that it cannot check what the agent read or which model read it.*
- Users MUST be told to scan only stores they own or have permission to test. *In research mode they MUST also be told that
  they alone are responsible for the site's terms, that a robots file is not permission, and that a report or a picture of a
  site that is not theirs is not to be committed.*
- A rule pack MAY add words to a safety word list and MUST NOT remove or weaken one.

**Rationale**: The people affected by a careless scan include strangers who never chose to run it,
and a hostile page can try to instruct the coding agent that reads what the tool produces.

### III. Report Only What Was Observed

- Every check MUST end as exactly one of pass, fail, not applicable, could not test or map stale.
- A pass or fail MUST carry the measured value and evidence: a screenshot or an extracted value.
- A fail MUST rest on an observed problem. Something the tool could not observe MUST be "could not
  test" or, when a mapped element is no longer where the map says, "map stale". A missing mapped
  element MUST NOT produce a false failure. Only an element the developer confirmed as absent can
  make a rule fail for being absent.
- Meyar describes the problem and what was expected. It MUST NOT prescribe or apply code changes.
- Rules based on a legal duty MUST cite their source, and reports MUST state that they are not legal
  advice.
- Every report MUST state the profile it was tested against.
- An advisory finding of the optional AI layer is not a check and has none of the five results. It
  MUST be shown apart from the results, labelled as an opinion, and MUST NOT change, hide or replace
  a result, the score or the exit status.

**Rationale**: A developer who is told a working project is broken will not read a second report.

### IV. Code Decides; an Agent Only Maps

- Every rule MUST be decided by deterministic code from measured values.
- The engine that runs journeys, decides rules and writes reports MUST make no AI request and need
  no AI credential. A coding agent MAY build and repair the store map and propose scenarios, and the
  developer MUST confirm them before they run. A coding agent MAY also propose entry steps: presses that
  close what covers a page, or choose a country, a language or a store. The tool MUST refuse one that
  buys, orders, pays, signs in, subscribes, accepts consent, types or leaves the store, whoever approved
  it. The developer MUST confirm map entries and entry steps, in a terminal or in words to the agent; the
  tool MUST record which, and a report MUST say that it cannot check a confirmation given to an agent.
  Scenarios MUST be confirmed by the developer in a terminal.
- An optional AI layer MAY exist outside the engine. It MUST be off by default; MUST be started only
  by the developer's own command; MUST work only on files a run, an exploration or a research visit already wrote, with no way to open a
  page, start an app, press, type or approve; MUST NOT decide, change or hide a result; MUST send
  nothing until the developer names the model; and MUST state in the report which model saw what.
  It MAY take its opinion from an agent the developer invokes, in place of sending pictures itself: the tool then sends
  nothing, accepts findings only for pictures it listed, and states in the report that it cannot check what the agent read.
  What it proposes MUST be validated like a hand-written file and takes effect only after the
  developer approves it.

**Rationale**: Code gives the same answer twice, costs nothing to repeat and cannot be argued into a
different verdict by page text. An optional layer can read what code cannot measure, but only as an
opinion that people see labelled and that never changes a verdict.

### V. One Engine, Rules as Data

- All checking behaviour MUST live in one library. The command line, the skills, the MCP server and
  any later tool MUST call it and not reimplement it.
- Rules, scenario templates and element definitions MUST live in per-country packs as YAML, one rule
  per file, readable and changeable by a non-programmer. Adding a rule, a scenario or a country pack
  MUST NOT require an engine change, provided it uses the measurements the engine already offers.
- An invalid file MUST stop the run before any store is visited, naming the file, rule and line.
- The product name MUST be defined in one place.

**Rationale**: The community can keep rules current only if changing them does not require code.

### VI. Bounded Time

- Every run MUST have a time cap with a default, settable by the developer.
- A run that reaches the cap MUST still write its reports, and unfinished checks MUST say why.

**Rationale**: A browser run against a slow or hostile page must not hang a build.

### VII. Proven on the Demo Store

- Every rule MUST ship with a planted bug that it catches and a clean variant that it passes.
- Every safety limit MUST have a trap in the demo store that proves it holds.
- Automated tests MUST NOT touch real stores. Real stores are scanned only with their owner's
  permission, and not before the safety traps pass.
- The map MUST be tested against a redesigned variant and a look-alike element, so that a wrong
  mapping is caught.

**Rationale**: The demo store is the only place where the right answer is known in advance.

## Technology and Platform Constraints

- The project is written in TypeScript on Node.js and drives the browser with Playwright. It has no
  .NET dependencies, and no AI service is needed to run it; the optional AI layer reaches a model the
  developer names over plain HTTP, with no SDK, or reads the answers of an agent the developer invokes, from a file.
- Models and APIs of any vendor surface (plugins, skills, MCP) MUST be taken from current official
  documentation, not from memory, and the date checked MUST be recorded.
- The tool MUST run on Windows and Linux and give the same results on the demo store on both, for the web and for
  Android. A run against an iOS app needs macOS with Xcode and the iOS Simulator, and is proven there. Anything that
  affects results across systems, such as Arabic fonts, MUST be pinned or documented.
- The project is released under the MIT licence. Dependencies MUST have licences compatible with it.

## Development Workflow and Quality Gates

- Work follows the approved migration plan and the specification. A change in behaviour MUST update
  the specification.
- Each step of the plan MUST leave the repository working with type checks, lint and tests passing.
- Before work merges into the main branch, type checks and the routine test suite MUST pass. That
  suite includes every safety trap.
- Before a release, the full demo store verification MUST pass on both Windows and Linux: every
  planted bug caught, no fail on the clean variant and *no order recorded outside an order test*. For a release that contains
  iOS support, the iOS demo verification MUST also pass on macOS.
- Publishing a release or a package requires the project owner's explicit approval.
- Secrets, reports from real stores and local agent notes MUST NOT be committed.

## Governance

- This constitution takes precedence over other project practices where they conflict.
- An amendment is a change to this file that states its reason, is approved by the project owner and
  updates the version and the Sync Impact Report.
- Versions follow semantic versioning. MAJOR removes or redefines a principle, or weakens
  Principle I or II. MINOR adds a principle or section, or materially expands one. PATCH clarifies
  wording without changing meaning.
- Every plan MUST check itself against all seven principles, and every review MUST verify
  compliance.
- Principles I and II cannot be waived by justifying complexity in a plan. Any other departure MUST
  be recorded in the plan with its reason and the simpler option that was rejected.

**Version**: 14.0.0 | **Ratified**: 2026-12-05 | **Last Amended**: 2026-12-14
