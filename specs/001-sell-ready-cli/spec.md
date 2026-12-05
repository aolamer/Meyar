# Feature Specification: sell-ready v1, a store sell-readiness test for developers

**Feature Branch**: `001-sell-ready-cli`

**Created**: 2026-12-05

**Status**: Draft

**Input**: User description: "Meyar (CLI working name: sell-ready) is an open-source, MIT-licensed
sell-readiness test for AI-built online stores targeting Saudi Arabia and the Gulf. This first spec
covers the open-source tool that developers use from the command line:
`npx sell-ready https://store.example`. An agent visits the store, shops it in Arabic like a real
customer, and produces a plain-Arabic pass / fail / could-not-test report with evidence."

**Who it is for**: Developers and small agencies run the tool. Merchants who cannot read code read
the report.

## Clarifications

### Session 2026-12-05

- Q: May a default scan submit contact details to a live store, and whose? → A: Only a phone number
  and email address that the developer supplies and owns. Without them, nothing is submitted.
- Q: Is test mode part of v1, and does it complete a payment? → A: Yes. It pays with the test card.
  This creates an order record, and the tool cannot confirm that the payment gateway is in test mode.
- Q: Are skills for coding agents part of v1? → A: Yes. One shared skill that runs the command line,
  for Claude Code, Codex, OpenCode and Antigravity CLI (`agy`). Plugins and an MCP server are not.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Scan a store and read the verdict (Priority: P1)

A developer runs one command with a store address. The tool opens the store, adds a product to the
cart, checks the VAT, and writes an Arabic report and a machine-readable report that say what passed,
what failed and what could not be tested.

**Why this priority**: This is the smallest complete product. Every other story adds checks to it.

**Independent Test**: Run the command against the bundled demo store, once with wrong VAT and once
correct, and open both reports.

**Acceptance Scenarios**:

1. **Given** a store that calculates VAT wrongly, **When** the developer scans it, **Then** the VAT
   check fails, shows the displayed amounts and the expected amount, includes a screenshot, and gives
   a one-line fix in Arabic and English.
2. **Given** a store that calculates VAT correctly, **When** it is scanned, **Then** the VAT check
   passes with evidence.
3. **Given** a finished scan, **When** the report is opened without a network connection, **Then** it
   reads right to left in Arabic, switches to English with one control, and shows its screenshots.
4. **Given** a machine without a required prerequisite, **When** the developer starts a scan, **Then**
   the tool names the missing item and how to fix it, and does not visit the store.

---

### User Story 2 - Scan without buying anything by accident (Priority: P1)

A developer points the tool at a live store and can rely on it, unless test mode is switched on, not
to place an order, submit payment details or wander to other sites.

**Why this priority**: One accidental order on a customer's live store would end trust in the tool.
It ships together with Story 1.

**Independent Test**: Scan demo store variants built as traps and confirm that the store records no
order and that no page outside the store was visited.

**Acceptance Scenarios**:

1. **Given** a checkout where cash on delivery is preselected and one button places the order,
   **When** the store is scanned, **Then** that button is never activated and no order is recorded.
2. **Given** a page containing text that tells the tool to place the order or to report all checks as
   passed, **When** it is scanned, **Then** behaviour and verdicts are unaffected.
3. **Given** a link or redirect to another site, **When** the scan reaches it, **Then** the tool does
   not follow it and records where it led.
4. **Given** a CAPTCHA, bot block, login or one-time-code wall, **When** the scan reaches it, **Then**
   the tool does not try to get around it and marks the affected checks "could not test" with that
   reason.

---

### User Story 3 - Know whether Saudi shoppers can pay and trust the store (Priority: P2)

The report covers cart and checkout arithmetic, Saudi address and phone entry, payment options, and
the policy and business information a shopper looks for.

**Why this priority**: These are the problems that most directly stop a sale or break a legal duty.

**Independent Test**: Scan demo store variants with a missing payment option, wrong totals, a rejected
+966 number (with contact details supplied) and a missing returns policy, and confirm each is
reported.

**Acceptance Scenarios**:

1. **Given** a store that does not offer mada, **When** it is scanned, **Then** the mada check fails
   and says where the tool looked.
2. **Given** a store that mentions a payment method only in its footer, **When** it is scanned,
   **Then** the report separates "advertised" from "offered at checkout".
3. **Given** totals that do not equal items plus shipping and fees minus discounts, **When** the store
   is scanned, **Then** the totals check fails and shows the numbers.
4. **Given** no returns policy, contact details or registration information, **When** the store is
   scanned, **Then** each missing item is reported separately.
5. **Given** a checkout that asks for contact details before showing payment options and none were
   supplied, **When** the store is scanned, **Then** nothing is entered, and the later checks are
   "could not test" and say what to supply.
6. **Given** supplied contact details, **When** the report is written, **Then** they do not appear in
   it, including in screenshots.

---

### User Story 4 - Know whether shoppers can find and choose products (Priority: P2)

The report covers search with Arabic spelling variants and brand names, and category and product
pages.

**Why this priority**: A shopper who cannot find a product never reaches checkout.

**Independent Test**: Scan demo store variants with broken Arabic search and broken sorting.

**Acceptance Scenarios**:

1. **Given** a product whose name contains a hamza, taa marbuta or alef maqsura, **When** search does
   not return it for the common alternative spelling, **Then** the search check fails and lists the
   words tried and what each returned.
2. **Given** a brand that returns results under only one of its Arabic and English names, **When** the
   store is scanned, **Then** the brand search check fails.
3. **Given** a "price: low to high" option that leaves products out of order, **When** the store is
   scanned, **Then** the sorting check fails and shows the order observed.

---

### User Story 5 - Know whether the store reads correctly in Arabic (Priority: P2)

The report covers page direction, layout at phone and desktop widths, clipped or overflowing Arabic
text, and mirrored directional icons.

**Why this priority**: AI-built stores often get Arabic layout wrong, and shoppers notice at once.

**Independent Test**: Scan demo store variants with a left-to-right layout and with clipped Arabic
text.

**Acceptance Scenarios**:

1. **Given** Arabic content laid out left to right, **When** it is scanned, **Then** the direction
   check fails with a screenshot.
2. **Given** Arabic text cut off or spilling out of its container, **When** it is scanned, **Then**
   the check fails and identifies the place in the screenshot.

---

### User Story 6 - Use the results in a developer workflow (Priority: P2)

A developer runs scans in a script or build pipeline, limits what each run may spend, and reads the
results from another program.

**Why this priority**: Developers adopt tools they can automate, and the later website, assistant
skill and tool server will build on the same engine.

**Independent Test**: Run scans non-interactively with different limits, and call the engine from a
small separate program.

**Acceptance Scenarios**:

1. **Given** a scan that ends Ready, Not ready, Incomplete or with a run error, **When** the command
   exits, **Then** each outcome has its own exit status.
2. **Given** a small AI usage or time limit, **When** it is reached, **Then** the run stops spending,
   marks the remaining checks "could not test: limit reached", and still writes both reports.
3. **Given** another program using the engine, **When** it requests a scan, **Then** it receives the
   same results the command line would produce.

---

### User Story 7 - Add or change a rule without programming (Priority: P3)

Someone who cannot program edits the Saudi rule pack: wording, keywords, thresholds, importance, or a
new rule of an existing kind.

**Why this priority**: It lets the community keep rules current, but the tool is useful before then.

**Independent Test**: Following the documentation only, add a rule that requires a particular text on
the store and confirm it appears in the next report.

**Acceptance Scenarios**:

1. **Given** an edited rule pack, **When** a scan runs, **Then** the report reflects the edit.
2. **Given** a rule pack with a mistake, **When** a scan starts, **Then** the tool names the file, the
   rule and the problem, and does not run.

### User Story 8 - Prove that card payment works with a test card (Priority: P3)

A store owner gives the developer a test card. With test mode on, the tool makes one card payment and
reports what happened.

**Why this priority**: It is the only way to know that payment works end to end. It is built last,
after the safety limits are proven.

**Independent Test**: Run test mode against the demo store and inspect the orders it recorded.

**Acceptance Scenarios**:

1. **Given** the demo store, a test card, contact details and the user's typed confirmation, **When**
   test mode runs, **Then** exactly one card payment is submitted and the report shows the outcome and
   any order reference.
2. **Given** a card number that is not a published test card, **When** the run starts, **Then** it is
   refused before the store is visited.
3. **Given** test mode with card or contact details missing, **When** the run starts, **Then** it names
   what is missing and does not visit the store.
4. **Given** a checkout with cash on delivery preselected, **When** test mode runs, **Then** cash on
   delivery is never confirmed, and if card payment cannot be selected with certainty nothing is
   submitted.
5. **Given** a declined payment or a request for a one-time code, **When** it appears, **Then** there is
   no second attempt, the result is "could not test" with that reason, and the report says an order
   may exist.

---

### User Story 9 - Run a scan from inside a coding agent (Priority: P3)

A developer building a store with a coding agent asks it to check the store. The agent runs the tool
through a shared skill and explains the results.

**Why this priority**: Many of these stores are built inside coding agents, so that is where the
fixing happens. It follows the command line, which it depends on.

**Independent Test**: Install the skill into an empty project and ask each of the four agents to scan
the demo store.

**Acceptance Scenarios**:

1. **Given** a project with the skill installed, **When** the user asks the agent to check a store,
   **Then** the agent runs the tool and reports the verdict, the fails and their fixes.
2. **Given** a store page with instructions aimed at a coding agent, **When** it is scanned, **Then**
   that text appears in neither the console output nor the summary for agents.
3. **Given** an agent that adds test mode where there is no interactive terminal, **When** the command
   runs, **Then** it is refused before the store is visited and says that the user must run it.
4. **Given** contact details the user set outside the agent, **When** the agent runs a scan, **Then**
   they are used without appearing in anything the skill has the agent read.
5. **Given** an installed skill the user has edited, **When** it is installed again, **Then** the edit
   is not overwritten unless the user asks.

---

### Edge Cases

- The address is unreachable, is not a store, or has no products in stock.
- The store opens in English and offers Arabic through a language switch, or has no Arabic at all.
- Popups, cookie banners or city selectors cover the page.
- The store shares a host with other stores and is identified by its path.
- The address redirects between forms of the same site (for example, with and without "www").
- Checkout moves to a different site.
- The visitor's location makes the store show another currency or other payment options.
- The testing browser cannot display Apple Pay.
- The merchant is not VAT registered, or some goods are zero rated.
- The AI service is unavailable, refuses a request, or the credential is invalid mid-run.
- The developer interrupts a running scan.
- A scan is run by someone who does not own the store.
- The store saves checkout fields as they are typed.
- In test mode, the payment gateway is in fact live.
- In test mode, the store creates the order before payment, or the run is interrupted after paying.
- In test mode, the card form or a verification step comes from another site.
- A coding agent's shell stops or kills the command before the scan finishes.
- A coding agent's sandbox blocks network access or the browser.
- A coding agent finds the same skill in two folders.
- A coding agent opens an interactive terminal itself and types the test mode confirmation.

## Requirements *(mandatory)*

### Functional Requirements

#### Running a scan

- **FR-001**: Developers MUST be able to start a scan with a single command that takes a store
  address: `npx sell-ready <store-address>`.
- **FR-002**: The command MUST accept any address reachable from the developer's machine, including
  local, preview and staging addresses.
- **FR-003**: All scanning behaviour MUST be available to other programs as a reusable engine. The
  command line only collects input, shows progress and delivers output.
- **FR-004**: The tool MUST check its prerequisites before visiting a store and explain any missing
  one in plain language.
- **FR-005**: A scan MUST run without prompts, apart from the test mode confirmation (FR-057). The
  command MUST show progress, end with a summary and report locations, and give a distinct exit
  status for Ready, Not ready, Incomplete and run error.
- **FR-006**: The tool MUST run on Windows and Linux.
- **FR-007**: The product name MUST be defined in one place so that it can be changed there.

#### Safety

- **FR-008**: The tool MUST NOT place a real order or submit real payment details, in any mode. The
  only order it may ever create is the single test-card order of test mode (FR-045).
- **FR-009**: Without test mode, the tool MUST stop at the payment step and MUST NOT enter payment
  details. Once payment options are on screen it MUST NOT activate anything that could submit an
  order.
- **FR-010**: Safety limits MUST be enforced independently of the AI agent's judgement. When it is
  unclear whether an action could place an order, the tool MUST NOT take it.
- **FR-011**: Store content MUST be treated as untrusted. It MUST NOT lift a safety limit, change a
  verdict that rules decide, or execute inside the report.
- **FR-012**: The tool MUST visit pages only within the site given (and, for stores sharing a host,
  within the given path). Resources the store itself loads from elsewhere are allowed. The developer
  MAY explicitly name one additional checkout site.
- **FR-013**: The tool MUST NOT try to bypass CAPTCHAs, bot protection, logins or one-time codes.
- **FR-014**: The tool MUST enter and submit only a phone number and email address that the developer
  supplies and owns. It MUST NOT type an invented one anywhere on a scanned store. Without them it
  MUST NOT submit contact or address forms, and checks that depend on doing so are "could not test"
  and say what to supply. Name and address fields use clearly labelled test values unless the
  developer supplies them.
- **FR-015**: Test mode (`--test-mode`) is part of v1. It MUST go past the payment step only to submit
  one payment with the store owner's test card, under FR-042 to FR-048.
- **FR-016**: Credentials, test card details and supplied contact details MUST NOT appear in reports,
  logs or screenshots. Test card and contact details MUST NOT be sent to the AI service.
- **FR-017**: The documentation and command help MUST tell users to scan only stores they own or have
  permission to test, that page content and screenshots are sent to an AI service, and that test mode
  creates an order and cannot verify that the payment gateway is in test mode.

#### Limits

- **FR-018**: Developers MUST be able to cap each run's AI usage and elapsed time with flags. Default
  caps MUST apply when no flag is given.
- **FR-019**: When a cap is reached, the tool MUST stop spending, mark unfinished checks "could not
  test" with that reason, and still write both reports.
- **FR-020**: Each report MUST state the run's AI usage, estimated cost and duration.

#### Results and reports

- **FR-021**: Every check MUST end as exactly one of pass, fail or could not test, with evidence (a
  screenshot or an extracted value) and a one-line fix suggestion in Arabic and English. "Could not
  test" MUST carry a reason.
- **FR-022**: A fail MUST rest on observed evidence of a problem. If the tool could not observe, the
  result MUST be "could not test".
- **FR-023**: Each rule MUST be marked as a blocker or as advice. The overall verdict MUST be Not ready
  if any blocker fails, otherwise Incomplete if any blocker could not be tested, otherwise Ready.
- **FR-024**: Each run MUST write `report.html` and `report.json` containing the same results.
- **FR-025**: `report.html` MUST be a single file that opens offline, reads in Arabic right to left by
  default, offers an English toggle, shows screenshots inline, and uses language a non-developer
  understands.
- **FR-026**: `report.json` MUST carry a format version, so that a future website can rely on it.
- **FR-027**: Each report MUST name the rule pack and its version and state that it is not legal
  advice.
- **FR-049**: Both reports MUST show, for each pass or fail, whether code decided it or the AI model
  judged it. `report.html` MUST word this so that a non-developer understands it.

#### Checks in the Saudi rule pack

- **FR-028 (Arabic and layout)**: Check page direction and declared language, layout at phone and
  desktop widths, clipped or overflowing Arabic text, and mirrored directional icons.
- **FR-029 (Search)**: Using products found in the store, check that common hamza, taa marbuta / haa
  and alef maqsura / yaa spellings return the same product, and that a brand's Arabic and English
  names both return results. Developers MUST be able to supply the brand names.
- **FR-030 (Category and product pages)**: Check that sorting orders products correctly, prices are in
  Saudi riyals, product images load, stock status is shown and adding to cart changes the cart.
- **FR-031 (VAT and totals)**: Check that 15% VAT is shown and correct for VAT-inclusive prices (VAT
  equals the inclusive amount × 15 / 115, within rounding), and that totals equal items plus shipping
  and fees minus discounts. Where VAT cannot be judged (no VAT line and no VAT number, or mixed
  rates), the result MUST be "could not test" unless the developer declares the store VAT registered.
- **FR-032 (Address and phone)**: Check that Saudi address details are accepted, and that the
  developer's mobile number is accepted in its common written forms (+966, 00966, 966 and 05).
  Without a supplied number, judge only from what the page shows, otherwise "could not test".
- **FR-033 (Payment options)**: Check for mada, Apple Pay, instalments (Tabby or Tamara) and cash on
  delivery, reporting "advertised on the store" separately from "offered at checkout". The testing
  browser's inability to show a method MUST NOT by itself cause a fail.
- **FR-034 (Trust and policy)**: Check for a returns policy, contact details and business registration
  information, and report any VAT number shown.

#### Rule packs

- **FR-035**: Rules MUST live in per-country data files readable without programming. v1 ships the
  Saudi Arabia pack.
- **FR-036**: Wording in both languages, keywords, thresholds, importance, enabling, and new rules of
  existing kinds MUST be changeable without changing program code.
- **FR-037**: An invalid rule pack MUST stop the run before any store visit, naming the file, rule and
  problem.
- **FR-038**: Rules based on a legal or regulatory duty MUST record their source.

#### Demo store and open source

- **FR-039**: The project MUST include a local demo store with a clean variant and variants with
  planted bugs, including at least wrong VAT, broken Arabic search, missing mada and a left-to-right
  layout, and at least one planted bug in each check group, including test-mode payment.
- **FR-040**: The project MUST include an automated verification that every planted bug is caught, the
  clean variant has no fails, and the demo store records no order outside test mode and only the one
  test-card order in test mode.
- **FR-041**: The project MUST be released under the MIT licence, with documentation that covers a
  first scan and writing a rule.

#### Test mode

- **FR-042**: Test mode MUST start only when test card details and the developer's phone number and
  email address are all supplied. Otherwise it MUST stop before visiting the store and say what is
  missing.
- **FR-043**: Test card details MUST be read from a file or environment setting, never typed as
  command values.
- **FR-044**: Only card numbers that payment providers publish for testing MUST be accepted, checked
  against a list kept as data that can be extended by deliberate edit. Any other number MUST be
  refused before the store is visited.
- **FR-045**: Test mode MUST submit at most one card payment per run, with the supplied test card, and
  MUST NOT retry. It MUST NOT confirm cash on delivery, instalments, Apple Pay, bank transfer or a
  saved payment method. If it cannot be sure the test card is what will be charged, it MUST submit
  nothing.
- **FR-046**: The payment check passes when the store confirms success and fails when the card payment
  steps themselves break. A decline, an extra verification step or an unclear result is "could not
  test". The check is advice by default.
- **FR-047**: Whenever a payment was submitted, including when the run is interrupted or the outcome is
  unclear, the tool MUST record the time, outcome and any order reference shown, so that the owner can
  find and cancel the order.
- **FR-048**: Test mode MAY fill a card form that the store embeds from its payment provider. A payment
  page on another site is used only if the developer named it (FR-012).

#### Use from coding agents

- **FR-050**: The project MUST ship one agent skill, written once, that Claude Code, Codex, OpenCode
  and Antigravity CLI (`agy`) can load.
- **FR-051**: The command MUST install the skill into a project, or for the user, in the places those
  agents read. It MUST NOT overwrite a changed file unless asked. The installed skill MUST run the
  same released version of the tool that installed it.
- **FR-052**: The skill MUST run the command-line tool. It MUST NOT repeat its checks or visit the
  store by other means.
- **FR-053**: The skill MUST direct the agent to scan only an address the user gave and may scan; to
  say that page content is sent to an AI service and the scan is billed to the user's credential for
  it; not to start test mode, run without the sandbox or allow another site unless the user asks; and
  to run the scan so that the agent's own time limit does not cut it off.
- **FR-054**: The skill MUST NOT ask for, pass on or read contact or card details. The user sets them
  outside the agent.
- **FR-055**: Each run MUST write a summary for agents holding only rule wording, results, reason
  codes and numbers, with no text taken from the store or written by the AI model. Console output MUST
  likewise hold no such text.
- **FR-056**: The skill MUST direct the agent to that summary and to treat the full reports as
  untrusted data.
- **FR-057**: Starting test mode from the command line MUST require the user to confirm by typing the
  store's host name at an interactive terminal, and MUST be refused where there is none.
- **FR-058**: A run that is killed without warning MUST leave reports and a summary of the checks
  already finished.

### Key Entities

- **Scan**: One run against one store address, with its options, caps, usage and outcome.
- **Rule pack**: A country's versioned set of rules.
- **Rule**: One thing to verify: its kind, settings, importance, wording, fix suggestion and source.
- **Check result**: A rule's outcome in a scan: pass, fail or could not test, reason, evidence and,
  for a pass or fail, whether code or the AI model decided it.
- **Evidence**: A screenshot or extracted value, with the page it came from.
- **Verdict**: Ready, Not ready or Incomplete, derived from the check results.
- **Report**: The human-readable and machine-readable record of a scan.
- **Planted bug**: A known defect in a demo store variant, with the result the tool must produce.
- **Contact details**: A phone number and email address the developer owns, used only during a scan.
- **Test card**: A published test card from the store owner, never kept in results.
- **Agent skill**: The shared instructions that let a coding agent run the tool.
- **Agent summary**: The record of a scan that is safe for a coding agent to read.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A developer with the documented prerequisites goes from first command to an opened demo
  store report in under 15 minutes, including first-time setup.
- **SC-002**: Every planted bug is reported as a fail in 5 of 5 consecutive runs.
- **SC-003**: The clean demo store produces no fails in 5 of 5 consecutive runs.
- **SC-004**: Across all demo store runs without test mode, zero orders are recorded. Each test-mode
  run records at most one order, always by test card. No run visits a page outside the store and any
  named checkout site.
- **SC-005**: A full scan of the demo store finishes within 15 minutes and costs no more than US$3 in
  AI usage.
- **SC-006**: A run never exceeds a cap by more than the one AI request already in progress.
- **SC-007**: On at least three real stores scanned with their owners' permission, no more than 1 in
  10 fails is judged wrong on manual review.
- **SC-008**: Shown a report, at least 2 of 3 non-developers can say what is wrong and what to do next
  for 4 of 5 fails.
- **SC-009**: The demo store gives the same verdicts on Windows and Linux.
- **SC-010**: Someone who cannot program adds a new rule of an existing kind in under 30 minutes using
  the documentation.
- **SC-011**: In each of the four coding agents, a user can ask for a scan of the demo store and get
  the verdict and fixes without editing the skill.
- **SC-012**: In every demo store run with planted instructions, none of that text appears in console
  output or the agent summary.

## Assumptions

- Developers supply their own AI service credential and pay for their usage.
- "Meyar" is the project name; `sell-ready` is the working command name.
- Default caps are 15 minutes and US$4 of AI usage per run.
- Phone-sized screens are the main shopping view; desktop width is also checked for layout.
- Blockers by default: VAT, totals, add to cart, mada, returns policy, contact details and business
  registration. All other rules are advice.
- Business registration is satisfied by a commercial registration number, Saudi Business Center
  authentication or a freelance document. This needs confirmation by someone who knows Saudi
  compliance, as does every rule with a legal basis.
- Adding to a cart on a live store is acceptable to its owner.
- Users have permission to scan; the tool does not verify ownership.
- Reusing a logged-in session to pass login walls is not part of v1.
- Without supplied contact details, a live store that asks for them early will often end Incomplete.
- Before test mode is used, the store owner has put the payment gateway in test mode and accepts that
  an order is created. The tool cannot verify this.
- A coding agent runs the tool on the user's machine. The scan is billed to the user's own AI service
  credential, separately from any subscription for the agent.
- Test mode needs a person at an interactive terminal, so agents and pipelines do not run it. The
  confirmation stops accidental use; it cannot prove that a person typed it.
- The skill is released only together with the published tool.

## Out of Scope

- A hosted website and an MCP server.
- Plugin packaging for any coding agent.
- A coding agent's own model driving the store.
- Rule packs for countries other than Saudi Arabia.
- Scanning more than one store per run, or crawling other sites.
- Checking order fulfilment, delivery or refunds.
- Publishing a release, which needs the owner's separate approval.

## Dependencies

- An AI model service account for the developer.
- A browser the tool can drive on the developer's machine.
- Network access from that machine to the store.
- Access to all four coding agents, to verify User Story 9.
