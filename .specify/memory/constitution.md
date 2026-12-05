<!--
Sync Impact Report
==================
Version change: unfilled template → 1.0.0 (first adoption)

Principles (all new):
- I. Never Buy by Accident (NON-NEGOTIABLE)
- II. Stay in Bounds and Protect People (NON-NEGOTIABLE)
- III. Report Only What Was Observed
- IV. Code Decides, the Model Finds
- V. One Engine, Rules as Data
- VI. Bounded Cost and Time
- VII. Proven on the Demo Store

Added sections: Technology and Platform Constraints; Development Workflow and Quality Gates;
Governance
Removed sections: none
Sources: the owner's project brief, the owner's two decisions of 2026-12-05, and
specs/001-sell-ready-cli/spec.md
Deferred placeholders: none
-->

# Meyar Constitution

Meyar is an open-source tool that tests whether an online store is ready to sell to shoppers in
Saudi Arabia and the Gulf. It visits real stores that belong to real businesses, so safety and
honesty come before coverage.

## Core Principles

### I. Never Buy by Accident (NON-NEGOTIABLE)

- The tool MUST NOT place a real order or submit real payment details, in any mode.
- Without test mode, the tool MUST stop at the payment step. Once payment options are on screen it
  MUST NOT activate anything that could submit an order.
- Test mode is the only way past the payment step. It MUST accept only published test card numbers,
  submit at most one card payment per run, never retry, and never confirm cash on delivery,
  instalments, Apple Pay, bank transfer or a saved payment method.
- A test-mode payment attempt MUST be recorded before it is made, so that the owner can find the
  order even if the run is interrupted.
- These limits MUST be enforced by code that sits between the AI model and the browser. Nothing the
  model decides and nothing a store page says can loosen them.
- When it is unclear whether an action could place an order, the tool MUST NOT take it.

**Rationale**: With cash on delivery a single click can create a real order. One such order on a
merchant's live store costs them money and ends their trust in the tool.

### II. Stay in Bounds and Protect People (NON-NEGOTIABLE)

- The tool MUST visit only the store it was given, plus at most one checkout site the developer
  names.
- It MUST NOT try to bypass CAPTCHAs, bot protection, logins or one-time codes, or disguise itself
  to avoid them.
- Store content MUST be treated as untrusted. It MUST NOT run inside a report.
- The tool MUST enter only a phone number and email address that the developer supplies and owns.
  It MUST NOT type an invented one into a scanned store.
- Credentials, card details and contact details MUST NOT appear in reports, logs, screenshots or
  the repository. Card and contact details MUST NOT be sent to the AI service.
- Users MUST be told to scan only stores they own or have permission to test, and what is sent to
  the AI service.

**Rationale**: The people affected by a careless scan include strangers who never chose to run it.

### III. Report Only What Was Observed

- Every check MUST end as exactly one of pass, fail or could not test.
- A pass or fail MUST carry evidence: a screenshot or an extracted value.
- A fail MUST rest on an observed problem. Something the tool could not observe MUST be "could not
  test", with the reason.
- Every result MUST carry a one-line fix suggestion in Arabic and English, readable by someone who
  cannot read code.
- Rules based on a legal duty MUST cite their source, and reports MUST state that they are not legal
  advice.

**Rationale**: A merchant who is told their working store is broken will not read a second report.

### IV. Code Decides, the Model Finds

- A rule that can be verified by deterministic code MUST be verified that way.
- The AI model is used to find its way around a store and for judgments that code cannot make.
- Reports MUST distinguish results decided by code from results judged by the model.

**Rationale**: Code gives the same answer twice, costs nothing to repeat and cannot be argued into a
different verdict by page text.

### V. One Engine, Rules as Data

- All scanning behaviour MUST live in an engine library. The command line, and any later website,
  assistant skill or tool server, MUST call that engine and not reimplement it.
- Rules MUST live in per-country data files that a non-programmer can read, change and extend with
  existing kinds of check. An invalid file MUST stop the run before any store is visited.
- The product name MUST be defined in one place.

**Rationale**: The community can keep rules current only if changing them does not require code.

### VI. Bounded Cost and Time

- Every run MUST have caps on AI usage and elapsed time, with defaults, settable by the developer.
- Caps MUST be enforced by code from measured usage. A run MUST NOT exceed one by more than the AI
  request already in progress.
- A run that reaches a cap MUST still write its reports, and every report MUST state usage,
  estimated cost and duration.
- Documentation MUST label cost and time figures as measured or estimated.

**Rationale**: The person running the tool pays for every request.

### VII. Proven on the Demo Store

- Every check MUST ship with a planted bug that it catches and a clean variant that it passes.
- Every safety limit MUST have a trap in the demo store that proves it holds.
- Automated tests MUST NOT touch real stores. Real stores are scanned only with their owner's
  permission.
- The routine test suite MUST run without paid AI requests. Evaluations that use the AI model are
  run deliberately and report their cost.

**Rationale**: The demo store is the only place where the right answer is known in advance.

## Technology and Platform Constraints

- The project is written in TypeScript on Node.js, drives the browser with Playwright and uses the
  Anthropic SDK. It has no .NET dependencies.
- Models and APIs MUST be chosen from current official documentation, not from memory, and the date
  checked MUST be recorded.
- The tool MUST run on Windows and Linux and give the same verdicts on the demo store on both.
  Anything that affects results across systems, such as Arabic fonts, MUST be pinned or documented.
- The project is released under the MIT licence. Dependencies MUST have licences compatible with it.

## Development Workflow and Quality Gates

- Work follows specification, plan and tasks. A change in behaviour MUST update the specification.
- The first build step is a thin end-to-end slice: command line, demo store, the VAT check and both
  reports.
- Test mode MUST NOT be built until the safety traps for Principle I pass.
- Before work merges into the main branch, type checks and the routine test suite MUST pass. That
  suite includes every safety trap and the demo store verification of every check that code
  decides.
- Before a release, the full demo store verification, with the AI model, MUST pass on both Windows
  and Linux: every planted bug caught, no fails on the clean variant and no unintended order.
- Publishing a release or a package requires the project owner's explicit approval.
- Secrets, reports from real stores and local agent notes MUST NOT be committed.

## Governance

- This constitution takes precedence over other project practices where they conflict.
- An amendment is a change to this file that states its reason, is approved by the project owner and
  updates the version and the Sync Impact Report.
- Versions follow semantic versioning. MAJOR removes or redefines a principle, or weakens
  Principle I or II. MINOR adds a principle or section, or materially expands one. PATCH clarifies
  wording without changing meaning.
- Every implementation plan MUST check itself against all seven principles, and every review MUST
  verify compliance.
- Principles I and II cannot be waived by justifying complexity in a plan. Any other departure MUST
  be recorded in the plan with its reason and the simpler option that was rejected.

**Version**: 1.0.0 | **Ratified**: 2026-12-05 | **Last Amended**: 2026-12-05
