<!--
Sync Impact Report
==================
Version change: 2.0.0 → 3.0.0 (MAJOR: Principle II is weakened for runs against an Android app, which the Governance
section counts as a major change)

Modified principles:
- II. Stay in Bounds and Protect People: for a run against an Android app, "the store" is the one app under test. The tool
  presses and reads only that app's own screens, refuses any step that leaves it, returns to it and records the event, and
  does not use a physical device. It does not observe or limit the app's network traffic: the developer declares the test
  backend and confirms it is not production, and every report says so. The web guarantees are unchanged.

Added sections: none
Removed sections: none
Removed requirements: none (the web text of Principle II is kept as it was)
Reason: spec 003 (Android app testing). An app has no URL to allow and Meyar installs nothing on the device, so the web's
blocking of requests and redirects has no Android counterpart; the owner decided on 2026-12-06 that Meyar does not fence the
app's network.
Sources: specs/003-android-app-testing/research.md section 19 (draft wording), the owner's approval of 2026-12-07
Deferred placeholders: none
Previous report: 1.0.0 → 2.0.0 (MAJOR: principles III, IV and VI redefined, test mode removed; the owner's approval of
2026-12-06 and docs/pivot/2026-12-05-migration-plan.md)
-->

# Meyar Constitution

Meyar is an open-source QA toolkit for people who build with AI coding tools. It checks whether a
web project is correct for its business and country, starting with Saudi e-commerce. It drives
real pages, so safety and honesty come before coverage. Meyar reports problems; it never fixes
code.

## Core Principles

### I. Never Buy by Accident (NON-NEGOTIABLE)

- The tool MUST NOT place an order or submit payment details, in any mode. There is no test mode.
- The tool MUST stop at the payment step. Once payment options are on screen it MUST NOT activate
  anything that could submit an order.
- These limits MUST be enforced by code that sits between the scenario runner and the browser.
  Nothing a store map, a scenario, a rule pack or a store page says can loosen them. A scenario has
  no verb that pays or orders.
- When it is unclear whether an action could place an order, the tool MUST NOT take it.

**Rationale**: With cash on delivery a single click can create a real order. One such order on a
merchant's live store costs them money and ends their trust in the tool. A store map is written by
an agent, so a wrong entry must never be able to click "Place order".

### II. Stay in Bounds and Protect People (NON-NEGOTIABLE)

- The tool MUST visit only the store it was given, plus at most one checkout site the developer
  names. *For a run against an Android app, the store is the one app under test: the tool MUST press
  and read only that app's own screens, MUST refuse any step that leaves it, MUST return to it and
  record the event when something does, and MUST NOT use a physical device. It does not observe or
  limit the app's network traffic; the developer declares the test backend and confirms it is not
  production, and every report says so.*
- It MUST NOT try to bypass CAPTCHAs, bot protection, logins or one-time codes, or disguise itself
  to avoid them.
- Store content, the store map, scenarios and rule packs MUST be treated as untrusted input. None of
  them may run code, loosen a safety limit or run inside a report.
- The tool MUST enter only a phone number and email address that the developer supplies and owns.
  It MUST NOT type an invented one into a scanned store.
- Contact details MUST NOT appear in reports, logs, screenshots, prompts or the repository.
- Text taken from a store MUST NOT reach a coding agent except through the trimmed page outline
  built for map building, which is labelled untrusted. Prompts and summaries built for an agent hold
  rule wording and parsed numbers only.
- Users MUST be told to scan only stores they own or have permission to test.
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

**Rationale**: A developer who is told a working project is broken will not read a second report.

### IV. Code Decides; an Agent Only Maps

- Every rule MUST be decided by deterministic code from measured values.
- The library MUST make no AI requests and need no AI credential. A coding agent MAY build and
  repair the store map and propose scenarios, and the developer MUST confirm them before they run.
- A judgment layer that asks a model is opt-in, off by default and outside this version.

**Rationale**: Code gives the same answer twice, costs nothing to repeat and cannot be argued into a
different verdict by page text.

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
  .NET dependencies and no AI service dependency.
- Models and APIs of any vendor surface (plugins, skills, MCP) MUST be taken from current official
  documentation, not from memory, and the date checked MUST be recorded.
- The tool MUST run on Windows and Linux and give the same results on the demo store on both.
  Anything that affects results across systems, such as Arabic fonts, MUST be pinned or documented.
- The project is released under the MIT licence. Dependencies MUST have licences compatible with it.

## Development Workflow and Quality Gates

- Work follows the approved migration plan and the specification. A change in behaviour MUST update
  the specification.
- Each step of the plan MUST leave the repository working with type checks, lint and tests passing.
- Before work merges into the main branch, type checks and the routine test suite MUST pass. That
  suite includes every safety trap.
- Before a release, the full demo store verification MUST pass on both Windows and Linux: every
  planted bug caught, no fail on the clean variant and no order recorded.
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

**Version**: 3.0.0 | **Ratified**: 2026-12-05 | **Last Amended**: 2026-12-07
