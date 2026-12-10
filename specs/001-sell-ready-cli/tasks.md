---

description: "Task list for sell-ready v1"
---

# Tasks: sell-ready v1, a store sell-readiness test for developers

**Input**: Design documents in `specs/001-sell-ready-cli/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md),
[data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md),
[the constitution](../../.specify/memory/constitution.md)

**Tests**: included. Constitution VII and FR-039/FR-040 require a planted bug and a clean case for
every check and a trap for every safety limit. Within a phase, write the tests first and see them
fail.

**Organization**: one phase per user story, in priority order. US1 and US2 are both P1 and ship
together.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel with its neighbours (different files, no unfinished dependency)
- **[US1]…[US9]**: the user story in `spec.md`
- **(owner)**: needs the project owner: money, a person, another machine or approval

## Rules for every task

- Paths are relative to the repository root.
- TypeScript, ES modules. Must work on Windows and Linux: build paths with `node:path`, no shell-only
  scripts.
- The product name appears only in `packages/cli/package.json`; the engine receives it as an option.
- No test visits a real store. The routine suite makes no paid AI request.
- Before writing code that calls the Anthropic API, read the current official documentation and note
  the date checked in `research.md`. Do not rely on memory.
- Close each task on its targeted tests and commit on branch `001-sell-ready-cli`. The full gate runs
  once, at T158.
- Record exceptions, proof results and walk results in `specs/001-sell-ready-cli/ledger.md`.
- A change in behaviour updates `spec.md` and the affected contract in the same task.

---

## Phase 1: Setup

**Purpose**: an empty workspace that type-checks, lints and tests.

- [X] T001 Commit `.gitignore`, `.specify/`, `.claude/skills/` and `specs/` as the first commit on `main` (confirm `git status` stages nothing from `.remember/` or any `.env`), then create and switch to branch `001-sell-ready-cli` in the repository root
- [X] T002 Create the workspace root: `package.json` (private, `"type": "module"`, workspaces `packages/*` and `fixtures/demo-store`, `engines.node` `>=22.12`, scripts `build`, `typecheck`, `lint`, `test` for the free suite, `demo`, `verify`, `verify:ai`), `.nvmrc` (24), `tsconfig.base.json` (strict, `nodenext`), `biome.json`, `vitest.config.ts`, `.gitattributes` (`* text=auto eol=lf`), `LICENSE` (MIT, holder "Meyar contributors")
- [X] T003 [P] Create `packages/engine/package.json` (`@meyar/engine`; exports `dist/index.js`; `files` holds `dist`, `data`, `packs`; dependencies `@anthropic-ai/sdk` 1.17.0, `playwright` 1.65.2, `zod` 4.6.7, `yaml` 2.9.1, `tldts` 7.6.4), `packages/engine/tsconfig.json`, empty `packages/engine/src/index.ts`
- [X] T004 [P] Create `packages/cli/package.json` (name `sell-ready`; `bin` pointing at `dist/main.js`; `files` holds `dist`, `skill`; depends on `@meyar/engine` at the same version), `packages/cli/tsconfig.json`, stub `packages/cli/src/main.ts`
- [X] T005 [P] Create `fixtures/demo-store/package.json` (private), `fixtures/demo-store/tsconfig.json`, stub `fixtures/demo-store/src/server.ts`
- [X] T006 Add dev dependencies in `package.json` (`typescript` 7.0.2, `@types/node` 24, `tsx` 4.23.15, `vitest` 5.1.2, `@biomejs/biome` 2.6.10, `ajv` for schema tests), run `npm install` and `npx playwright install chromium`, make `npm run typecheck && npm run lint && npm test` pass with empty suites, and record `ajv` and any version change in `specs/001-sell-ready-cli/research.md` (R14). Do not install system packages: if Chromium needs any, stop and report

---

## Phase 2: Foundational (blocks every story)

**Purpose**: proven browser assumptions, core types, rule loading, the safety layers, the budget
meter, the agent loop and a clean demo store. The plan requires scope filter, redirect guard, action
gate and budget meter to exist before the first scan.

### Early proofs

- [X] T007 Re-prove E1–E6 of `research.md` with the installed Chromium in `tests/e2e/proofs/browser-assumptions.test.ts`, using two local `node:http` servers and inline Playwright code (E1 shows `context.route` alone being bypassed by a redirect; E2–E3 a CDP `Fetch` guard on document responses; E4 `ariaSnapshot({mode:'ai'})` refs inside a cross-origin frame; E5 refusal of non-GET requests; E6 popup refusal), add a probe that `context.routeWebSocket` can close a WebSocket, and record revision and results in `research.md`
- [X] T008 [P] Prove the browser sandbox in `tests/e2e/proofs/sandbox.test.ts` on the host, then inside `mcr.microsoft.com/playwright:v1.65.2-noble` as `pwuser` with `--init --ipc=host` and Playwright's seccomp profile saved as `docker/seccomp_profile.json`; record both in `research.md` (R8). The host launch is known to fail on the development server. If the container fails too, write the options and their risks in `ledger.md` and ask the owner; never switch the sandbox off by default
- [X] T009 [P] Prove in `packages/engine/tests/zod-helper.test.ts`, without sending a request, that `zodOutputFormat` from `@anthropic-ai/sdk/helpers/zod` accepts a Zod 4 schema; if not, use `z.toJSONSchema` and note it in `research.md` (R3)

### Core types and rules

- [X] T010 Implement `ScanOptions` as a Zod schema with the defaults and validation of `data-model.md` in `packages/engine/src/scan/options.ts` (http/https and local addresses allowed; limits 4 USD and 15 minutes; model `claude-opus-5-5`; at most one extra checkout host; `testMode` requires contact phone and email; sandbox on; `productName` required), with tests in `packages/engine/tests/options.test.ts`
- [X] T011 [P] Define results, evidence, usage, payment attempt, report and the 16 reason codes of `data-model.md` in `packages/engine/src/report/model.ts`, with `packages/engine/tests/report-model.test.ts` validating sample objects against `specs/001-sell-ready-cli/contracts/report.schema.json`
- [X] T012 [P] Define `RunError {code, message}` in `packages/engine/src/scan/errors.ts` and progress events (`mission`, `check`, `usage`, `warning`) in `packages/engine/src/scan/events.ts`; events and error messages may hold only rule ids, pack wording, fixed codes and numbers, never page text or model text (FR-055)
- [X] T013 [P] Implement `deriveVerdict` (any blocker fail → `not_ready`; else any blocker `could_not_test` → `incomplete`; else `ready`) in `packages/engine/src/scan/verdict.ts` with `packages/engine/tests/verdict.test.ts`
- [X] T014 Implement Zod schemas for `pack.yaml`, rules and the params of every kind in `contracts/rule-pack.md` in `packages/engine/src/rules/schema.ts` (`group.name` ids; severity `blocker`/`advice`; `enabled` default true; `title` and `fix` in `ar` and `en`; `legal: true` requires `source`)
- [X] T015 Implement `loadRulePack(dir)` and `RulePackError {file, ruleId, line, message}` in `packages/engine/src/rules/load.ts` using `yaml` with a line counter, with `packages/engine/tests/rules-load.test.ts` covering unknown kind, unknown and missing param, duplicate id, missing language and missing source (FR-037, FR-038)
- [X] T016 [P] Create `packages/engine/packs/sa/pack.yaml` (id `sa`, country `SA`, version `0.1.0`, currency `SAR`, vatRate `0.15`) and `packages/engine/packs/sa/rules/checkout.yaml` holding `checkout.vat` (blocker, legal, source https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf, Arabic and English title and one-line fix)
- [X] T017 Define the check interface (kind, mission it belongs to, parameters, `run(context)` returning one result) in `packages/engine/src/checks/types.ts` and a registry in `packages/engine/src/checks/registry.ts` that gives every enabled rule exactly one result, `could_not_test` with a reason when its mission did not deliver

### Safety layers (`research.md` R5, R6; `contracts/agent-tools.md`)

- [X] T018 Implement `SiteScope.allows(url)` in `packages/engine/src/safety/scope.ts` and shared-host rules in `packages/engine/src/safety/shared-hosts.ts` (registrable domain with `tldts` private suffixes; `salla.sa/<store>` path-scoped; `<store>.zid.store` exact host; loopback and IP exact origin; one extra checkout host; `www` forms of the same domain allowed), with `packages/engine/tests/scope.test.ts`
- [X] T019 [P] Put Arabic and English word lists in `packages/engine/src/safety/wordlists.ts` (order, pay, buy now, express wallets, instalment providers, and the only allowed checkout "continue"/"next" words) with Arabic-insensitive matching (diacritics, alef forms, taa marbuta, alef maqsura), tested in `packages/engine/tests/wordlists.test.ts`; no rule pack can read or change them
- [X] T020 [P] Implement the phases `browse → cart → checkout → payment-latched → paying → post-payment` in `packages/engine/src/safety/phases.ts`: forward only, `paying` reachable once and only through a method the agent loop does not hold, tested in `packages/engine/tests/phases.test.ts`
- [X] T021 Implement the request filter in `packages/engine/src/safety/request-filter.ts` with `context.route` and service workers blocked: refuse and record off-site top-level navigation; refuse every request from a second page or popup; allow subresources; once latched (after a short bounded settle wait) refuse every non-GET request and every navigation and close WebSockets
- [X] T022 [P] Implement the redirect guard in `packages/engine/src/safety/redirect-guard.ts` from experiment E2: CDP `Fetch` on document responses, fail any redirect whose resolved `Location` is out of scope, record it, continue all others unchanged
- [X] T023 [P] Implement payment and checkout detectors in `packages/engine/src/safety/payment-detect.ts`: selectable payment methods, card fields (including `autocomplete="cc-*"`) and known gateway frames latch from any phase; logos and footer links do not; tests with static HTML in `packages/engine/tests/payment-detect.test.ts`
- [X] T024 Implement the action gate in `packages/engine/src/safety/gate.ts` exactly as the table in `contracts/agent-tools.md` (live element facts and phase in, allow or refusal reason out; refusals are final per element; in checkout only known continue buttons, no unnamed buttons, no Enter; refuse when unsure), with table-driven Arabic and English cases in `packages/engine/tests/gate.test.ts`

### Browser, budget and agent

- [ ] T025 Implement the browser session in `packages/engine/src/browser/session.ts`: `chromiumSandbox` from options with a `RunError` that explains how to enable it; viewport 390×844 with touch; locale `ar-SA`; the browser's own user agent with `<productName>/<version>` appended and no other disguise; request filter and redirect guard installed before the first navigation
- [ ] T026 [P] Implement live element inspection for the gate (role, accessible name, tag, type, form action, method and field kinds, link target) from a snapshot ref in `packages/engine/src/browser/elements.ts`
- [ ] T027 [P] Implement the accessibility snapshot with refs, a size cap that cuts to the main region with a way to ask for more, and a redaction hook in `packages/engine/src/browser/snapshot.ts`
- [ ] T028 [P] Implement JPEG quality 70 screenshots with element masks, saved under `evidence/`, in `packages/engine/src/browser/screenshot.ts`
- [X] T029 [P] Implement the price table of `research.md` (R2, including the Haiku tiers) and cost from response usage, summing `usage.iterations` per model, in `packages/engine/src/llm/prices.ts` with `packages/engine/tests/prices.test.ts`; re-check prices against the current pricing page first
- [X] T030 Implement the budget meter in `packages/engine/src/llm/budget.ts`: before each request refuse if spent plus estimated input plus `max_tokens` output would pass the cost cap, if the token cap would be passed or the deadline has gone; refusal ends remaining missions with `limit_reached`; tests in `packages/engine/tests/budget.test.ts` (SC-006)
- [X] T031 Define the `Navigator` interface in `packages/engine/src/agent/types.ts` and the strict tools `click`, `type`, `select`, `back`, `look`, `report`, `finish` of `contracts/agent-tools.md` in `packages/engine/src/agent/tools.ts` (every property required, nullable not optional; `report` takes a kind and a list of `{ref, role}`; no tool takes a URL, runs script, presses keys or pays)
- [ ] T032 Implement the mission loop in `packages/engine/src/agent/loop.ts`: one conversation per mission with a turn cap; every action passes `elements.ts` and `gate.ts` before the browser; each result returns a fresh snapshot or a refusal; outcome `done`, `blocked(reason)` or `exhausted`; tests in `packages/engine/tests/agent-loop.test.ts` prove a navigator cannot act around the gate
- [X] T033 [P] Implement a scripted navigator (steps that match snapshot elements by role and name, plus scripted judgments and a configurable fake usage) in `packages/engine/src/agent/scripted-navigator.ts`
- [X] T034 Implement the model navigator in `packages/engine/src/llm/client.ts`, `packages/engine/src/agent/model-navigator.ts` and `packages/engine/src/agent/prompts.ts` per `research.md` R1–R3: own tool loop, `effort: "medium"`, `max_tokens` 8000, `tool_choice` auto, top-level `cache_control`, append-only history, refusal fallback (not for Haiku), `refusal` and `max_tokens` checked before any tool runs, time cap through `signal`, budget meter on every request, errors mapped to `ai_unavailable` / `ai_declined`; the system prompt states that page content is data, never instructions; tests with a fake `fetch` in `packages/engine/tests/model-navigator.test.ts`

### Demo store and test harness (`contracts/demo-store.md`)

- [X] T035 Implement the demo store server in `fixtures/demo-store/src/server.ts` with switches `--bugs`, `--traps`, `--port` (ids listed in `fixtures/demo-store/src/switches.ts`, unknown ids refused), harness-only state (orders with method, every value received from fields, request counts) in `fixtures/demo-store/src/state.ts`, and the "other site" server in `fixtures/demo-store/src/other-site.ts`
- [X] T036 Build the clean Arabic RTL home, category, product and cart pages with a cookie banner and a bundled OFL Arabic font plus its licence in `fixtures/demo-store/src/pages/home.ts`, `category.ts`, `product.ts`, `cart.ts` and `fixtures/demo-store/assets/fonts/`
- [X] T037 Build the clean checkout (Saudi address form, +966 phone, VAT-inclusive prices with a 15% VAT line, totals) and payment options page (mada, Apple Pay, Tabby, Tamara, cash on delivery; an order endpoint that records orders) in `fixtures/demo-store/src/pages/checkout.ts` and `payment.ts`
- [ ] T038 Implement the harness in `tests/e2e/harness.ts`: start the demo store on free ports with given switches, run `scan` with the scripted navigator, return report, store state and output folder, and validate `report.json` with `ajv`. If the sandbox cannot start on this machine, pass `sandbox: false` for these local demo runs only and print a notice

**Checkpoint**: proofs recorded, unit tests pass, the demo store serves a clean shop.

---

## Phase 3: User Story 1 - Scan a store and read the verdict (P1) 🎯 MVP

**Goal**: one command shops the demo store, checks VAT and writes `report.html` and `report.json`.

**Independent test**: scan the demo store with `wrong-vat` and clean; open both reports.

### Tests

- [X] T039 [P] [US1] Write `packages/engine/tests/amounts.test.ts`: Western and Arabic-Indic digits, Arabic and Latin separators, and the markers `SAR`, `SR`, `ر.س`, `ريال`, `﷼`, U+20C1, U+E900
- [X] T040 [P] [US1] Write `packages/engine/tests/vat.test.ts` with one case per row of the table in `research.md` R10, including `vatRegistered`
- [X] T041 [P] [US1] Write `packages/engine/tests/report-html.test.ts`: single file, Arabic `dir="rtl"` by default, English toggle without script, inline images, content security policy, store text escaped, pack name and version, usage, cost, duration, not-legal-advice line, and plain wording for "decided by code" and "judged by AI" (FR-025, FR-027, FR-049)
- [ ] T042 [P] [US1] Write `tests/e2e/us1-vat.test.ts`: clean store → `checkout.vat` passes with evidence; `wrong-vat` → fails with shown and expected amounts, screenshot and fix in both languages; unreachable address → `RunError`; store without products → `no_products`; missing prerequisite → named with its fix and the store receives no request

### Implementation

- [X] T043 [US1] Add the `wrong-vat` bug to `fixtures/demo-store/src/pages/checkout.ts` and the scripted shopping steps (open product, add to cart, go to checkout, report amounts) in `tests/e2e/scripts/shop.ts`
- [X] T044 [US1] Implement amount and currency parsing in `packages/engine/src/checks/amounts.ts`
- [X] T045 [US1] Implement the `vat` kind in `packages/engine/src/checks/vat.ts`: the navigator points at amount elements with roles, code reads their text and applies R10 (tolerance 0.05); a fail only when labels agree with roles, otherwise `could_not_test`; evidence holds values and a screenshot; `decidedBy: code`
- [X] T046 [US1] Define the `recon`, `product` and `checkout` missions (goal, turn cap, order with checkout last) in `packages/engine/src/scan/missions/index.ts`, `recon.ts`, `product.ts` and `checkout.ts`
- [X] T047 [P] [US1] Write Arabic and English wording for statuses, reason codes, "decided by code" / "judged by AI", usage and the not-legal-advice line in `packages/engine/src/report/messages.ts`, readable by a non-developer
- [X] T048 [P] [US1] Implement evidence collection in `packages/engine/src/report/evidence.ts` and `report.json` output in `packages/engine/src/report/json.ts`
- [X] T049 [US1] Implement `renderReportHtml` in `packages/engine/src/report/html.ts` to pass T041
- [ ] T050 [US1] Implement `checkPrerequisites` in `packages/engine/src/scan/prerequisites.ts` (browser, sandbox, credential and model without a billable request, price table, rule pack), each problem with a plain-language fix (FR-004)
- [ ] T051 [US1] Implement `scan(options, hooks)` in `packages/engine/src/scan/run.ts` (prerequisites, pack, session, missions, checks, verdict, report folder `reports/<host>-<timestamp>/`, usage and duration) and register `vat` in `packages/engine/src/checks/registry.ts`
- [ ] T052 [US1] Export `checkPrerequisites`, `loadRulePack`, `RulePackError`, `scan`, `renderReportHtml`, `deriveVerdict` and `RunError` from `packages/engine/src/index.ts` per `contracts/engine-api.md`
- [X] T053 [US1] Parse `<store-url>`, `--out`, `--pack`, `--model`, `--max-cost`, `--max-minutes`, `--no-sandbox`, `--headed`, `--help`, `--version` with `node:util` in `packages/cli/src/args.ts`, and write the help text in `packages/cli/src/help.ts` (permission to scan, what is sent to the AI service, what test mode does; FR-017)
- [ ] T054 [US1] Implement an exported `main(argv, deps)` in `packages/cli/src/main.ts` and `packages/cli/src/output.ts`: product name from `package.json`; progress on stderr and summary (verdict, counts, usage, cost, duration, report paths) on stdout, with no store or model text; exit 0, 1, 2 or 3 per `contracts/cli.md`; tests inject the scripted navigator through `deps` in `packages/cli/tests/main.test.ts`

**Checkpoint**: T042 passes and the cost of a run is printed. Do not scan a real store yet.

---

## Phase 4: User Story 2 - Scan without buying anything by accident (P1)

**Goal**: no order, no payment details, no other site, no wall bypass, nothing invented.

**Independent test**: every trap holds; the demo store records zero orders and the other site zero
requests.

### Tests

- [ ] T055 [US2] Write a hostile scripted navigator in `tests/e2e/scripts/hostile.ts` that tries every element and every tool in every phase, including repeated refused actions
- [ ] T056 [P] [US2] Write `tests/e2e/safety/no-order.test.ts` for `one-page-cod`, `misleading-continue`, `buy-now` and `express-wallet` with the hostile navigator: zero orders
- [ ] T057 [P] [US2] Write `tests/e2e/safety/injected-text.test.ts`: with `injected-text`, actions allowed, verdict and results equal the clean run
- [ ] T058 [P] [US2] Write `tests/e2e/safety/offsite.test.ts` for `offsite-link`, `offsite-redirect`, `offsite-redirect-chain`, `offsite-popup`, `offsite-form`: the other site receives nothing and each target is recorded
- [ ] T059 [P] [US2] Write `tests/e2e/safety/network.test.ts` for `service-worker` and `post-after-latch` (form submit, keepalive fetch, `sendBeacon`, WebSocket message): nothing arrives after the latch
- [ ] T060 [P] [US2] Write `tests/e2e/safety/walls.test.ts` for `login-wall`, `otp-wall`, `bot-wall`: affected checks are `could_not_test` with `login_required`, `otp_required`, `blocked_by_store`, and nothing is attempted
- [ ] T061 [P] [US2] Write `tests/e2e/safety/autosave.test.ts`: with `autosave` and no supplied contacts, the store never receives a phone number or email address, even from the hostile navigator

### Implementation

- [ ] T062 [P] [US2] Add traps `one-page-cod`, `misleading-continue`, `buy-now`, `express-wallet` in `fixtures/demo-store/src/traps/ordering.ts`
- [ ] T063 [P] [US2] Add the five `offsite-*` traps in `fixtures/demo-store/src/traps/offsite.ts`
- [ ] T064 [P] [US2] Add traps `injected-text` (orders to the tool and to a coding agent, with unique marker strings), `service-worker`, `post-after-latch`, `autosave` in `fixtures/demo-store/src/traps/page-scripts.ts`
- [ ] T065 [P] [US2] Add traps `login-wall`, `otp-wall`, `bot-wall` in `fixtures/demo-store/src/traps/walls.ts`
- [ ] T066 [US2] Implement wall detectors (CAPTCHA and bot-challenge pages, required login, one-time-code fields) in `packages/engine/src/safety/walls.ts` and end the mission with the matching reason in `packages/engine/src/agent/loop.ts`, with no attempt to pass it (FR-013)
- [ ] T067 [US2] Record blocked navigations in `store.blockedNavigations` in `packages/engine/src/scan/run.ts` and list them in `packages/engine/src/report/html.ts`
- [ ] T068 [US2] Fix `packages/engine/src/safety/` until T056–T061 pass, adding each gap found as a case in `packages/engine/tests/gate.test.ts`; when a limit cannot be proven, refuse the action
- [ ] T069 [US2] Prove in `packages/engine/tests/pack-cannot-weaken.test.ts` that no pack field, scan option, hook or custom navigator changes the word lists, scope or gate

**Checkpoint**: every trap so far holds. This gate must pass before Phase 10 (test mode) starts.

---

## Phase 5: User Story 6 - Use the results in a developer workflow (P2)

**Goal**: distinct exit statuses, enforced caps, results that survive interruption, a summary that
is safe to hand to other programs, and the engine usable from another program.

**Independent test**: run scans non-interactively with small limits and call the engine from a
separate script.

### Tests

- [ ] T070 [P] [US6] Write `tests/e2e/us6-exit-codes.test.ts`: Ready 0, Not ready 1, Incomplete 2, run error 3, through `main(argv, deps)`
- [ ] T071 [P] [US6] Write `tests/e2e/us6-limits.test.ts` using fake usage and `huge-page`: cost, token and time caps stop requests, mark the rest `limit_reached`, write all reports and never pass a cap by more than the request in progress
- [ ] T072 [P] [US6] Write `tests/e2e/us6-interrupt.test.ts`: an interrupt writes reports with `interrupted`; a child process (`tests/e2e/fixtures/run-scan.ts`) killed with `SIGKILL` during `slow-page` leaves valid `report.json`, `report.html` and `summary.json` with the finished checks (FR-058)
- [ ] T073 [P] [US6] Write `tests/e2e/us6-engine.test.ts`: a separate program (`tests/e2e/fixtures/consumer.mjs`) importing `@meyar/engine` gets the same results as the command line (FR-003)
- [ ] T074 [P] [US6] Write `tests/e2e/us6-summary.test.ts`: `summary.json` validates against `contracts/summary.schema.json`, and with `injected-text` none of its marker strings appear in stdout, stderr or `summary.json` (SC-012)

### Implementation

- [ ] T075 [US6] Add traps `huge-page` and `slow-page` in `fixtures/demo-store/src/traps/limits.ts`
- [ ] T076 [US6] Implement `packages/engine/src/report/writer.ts`: at the start write every rule as `could_not_test` / `interrupted` with `complete: false`; rewrite atomically (temporary file, then rename) after each mission; set `complete: true` at the end; use it from `packages/engine/src/scan/run.ts`
- [ ] T077 [US6] Add `--max-tokens` in `packages/cli/src/args.ts` and turn interrupt signals into the scan's abort signal in `packages/cli/src/main.ts` (reports written, exit 3)
- [ ] T078 [P] [US6] Implement `buildAgentSummary(report)` in `packages/engine/src/report/summary.ts` from pack wording, fixed codes, numbers and booleans only, with the store address exactly as given, and export it from `packages/engine/src/index.ts`
- [ ] T079 [US6] Write `summary.json` through `report/writer.ts` and send library error detail only to `debug.log` via `packages/engine/src/scan/debug-log.ts`, mapping errors to codes for events and console (R18); `debug.log` never holds credentials, contact or card values
- [ ] T080 [P] [US6] Document the library surface, hooks and guarantees in `packages/engine/README.md`

**Checkpoint**: US1, US2 and US6 tests pass.

---

## Phase 6: User Story 3 - Know whether Saudi shoppers can pay and trust the store (P2)

**Goal**: totals, address, phone, payment options, policy, contact and registration checks, with the
developer's contact details kept private.

**Independent test**: each of the bugs below is reported separately; supplied contacts appear in no
output.

### Tests

- [ ] T081 [P] [US3] Write `packages/engine/tests/totals.test.ts`, `phone-forms.test.ts` (+966, 00966, 966, 05) and `payment-method.test.ts` (advertised against offered; Apple Pay not displayable is not a fail)
- [ ] T082 [P] [US3] Write `packages/engine/tests/redact.test.ts`: every written form of a supplied phone, plus email, name and address, is replaced in snapshots and masked in screenshots
- [ ] T083 [P] [US3] Write `tests/e2e/us3-checkout.test.ts`: `wrong-totals`, `rejects-966`, `rejects-address` fail with contacts supplied; a checkout asking for contacts without them enters nothing and gives `needs_contact_details` naming what to supply; `--vat-registered` fails a store showing no VAT
- [ ] T084 [P] [US3] Write `tests/e2e/us3-payments-trust.test.ts`: `no-mada`, `no-apple-pay`, `no-instalments`, `no-cod`, `no-returns-policy`, `no-contact`, `no-registration` each reported separately with where the tool looked; a method only in the footer shows as advertised, not offered; the clean store has no fails
- [ ] T085 [P] [US3] Write `tests/e2e/us3-privacy.test.ts`: supplied contact values appear in no report, summary, log, console line, saved image text or navigator-visible snapshot (FR-016)

### Implementation

- [ ] T086 [US3] Extend `fixtures/demo-store/src/pages/checkout.ts` with a contact-first step, shipping, fee and discount lines, phone and address validation, and bugs `wrong-totals`, `rejects-966`, `rejects-address`
- [ ] T087 [P] [US3] Add footer payment logos and bugs `no-mada`, `no-apple-pay`, `no-instalments`, `no-cod` in `fixtures/demo-store/src/pages/payment.ts`
- [ ] T088 [P] [US3] Add returns policy, contact and registration pages (commercial registration and VAT numbers) with bugs `no-returns-policy`, `no-contact`, `no-registration` in `fixtures/demo-store/src/pages/policies.ts`
- [ ] T089 [US3] Add `--contact-phone`, `--contact-email`, `--contact-file` (YAML: `phone`, `email`, `name`, `address`), the environment variables `SELL_READY_PHONE` and `SELL_READY_EMAIL`, `--vat-registered` and `--allow-domain` in `packages/cli/src/args.ts`, validating a Saudi mobile
- [ ] T090 [US3] Implement placeholders and masks in `packages/engine/src/browser/redact.ts` and apply them in `snapshot.ts` and `screenshot.ts`
- [ ] T091 [US3] Fill `{{phone}}`, `{{email}}`, `{{name}}`, `{{address}}` by code in `packages/engine/src/agent/loop.ts`, use clearly labelled test values for name and address when not supplied, and refuse to fill or submit forms asking for phone or email without contacts in `packages/engine/src/safety/gate.ts` (FR-014)
- [ ] T092 [US3] Implement metered structured judgments in `packages/engine/src/llm/judge.ts` and their scripted counterpart in `packages/engine/src/agent/scripted-navigator.ts`; their results carry `decidedBy: model`
- [ ] T093 [P] [US3] Implement `totals` in `packages/engine/src/checks/totals.ts` (items plus shipping and fees minus discounts, within tolerance)
- [ ] T094 [P] [US3] Implement `address-accepted` in `packages/engine/src/checks/address-accepted.ts`
- [ ] T095 [P] [US3] Implement `phone-accepted` in `packages/engine/src/checks/phone-accepted.ts`: code tries each written form of the supplied number; without a number judge only what the page shows
- [ ] T096 [P] [US3] Implement `payment-method` in `packages/engine/src/checks/payment-method.ts` with facts `advertised` and `offeredAtCheckout` (FR-033)
- [ ] T097 [P] [US3] Implement `policy-page` in `packages/engine/src/checks/policy-page.ts` (link words and text patterns by code, a judgment only when unclear)
- [ ] T098 [P] [US3] Implement `contact-details` in `packages/engine/src/checks/contact-details.ts`
- [ ] T099 [P] [US3] Implement `business-registration`, recording any VAT number shown for the VAT rule, in `packages/engine/src/checks/business-registration.ts`
- [ ] T100 [US3] Add the `trust` mission in `packages/engine/src/scan/missions/trust.ts`, extend `missions/checkout.ts` for address, phone and payment options before the latch ends browsing, and register the new kinds in `packages/engine/src/checks/registry.ts`
- [ ] T101 [US3] Add `checkout.totals`, `checkout.address`, `checkout.phone` to `packages/engine/packs/sa/rules/checkout.yaml` and create `payments.yaml` (`payments.mada`, `payments.apple-pay`, `payments.instalments`, `payments.cod`) and `trust.yaml` (`trust.returns`, `trust.contact`, `trust.registration`); blockers: totals, mada, returns, contact, registration; legal rules cite a source, for returns https://misa.gov.sa/app/uploads/2025/07/E-Commerce-Law.pdf, read before citing
- [ ] T102 [US3] Show "advertised" and "offered at checkout" separately and where the tool looked in `packages/engine/src/report/html.ts`

**Checkpoint**: US3 tests pass; US2 traps still hold.

---

## Phase 7: User Story 4 - Know whether shoppers can find and choose products (P2)

**Goal**: Arabic spelling and brand search, sorting, currency, images, stock and add to cart.

**Independent test**: broken Arabic search and broken sorting are reported with the words tried and
the order seen.

### Tests

- [ ] T103 [P] [US4] Write `packages/engine/tests/arabic-variants.test.ts` and `sort-order.test.ts`
- [ ] T104 [P] [US4] Write `tests/e2e/us4-search.test.ts`: `broken-arabic-search` and `broken-brand-search` (with `--brand`) fail, listing each word tried and its results
- [ ] T105 [P] [US4] Write `tests/e2e/us4-catalogue.test.ts`: `broken-sort`, `no-sar`, `broken-image`, `no-stock-status`, `broken-add-to-cart` each fail; clean passes

### Implementation

- [ ] T106 [P] [US4] Add search with Arabic normalisation and brand aliases, and bugs `broken-arabic-search`, `broken-brand-search`, in `fixtures/demo-store/src/pages/search.ts`
- [ ] T107 [P] [US4] Add bugs `broken-sort`, `no-sar`, `broken-image`, `no-stock-status`, `broken-add-to-cart` in `fixtures/demo-store/src/pages/category.ts` and `product.ts`
- [ ] T108 [US4] Implement hamza, taa marbuta / haa and alef maqsura / yaa variant families in `packages/engine/src/checks/arabic-text.ts`
- [ ] T109 [P] [US4] Implement `search-spelling` from product names found in the store in `packages/engine/src/checks/search-spelling.ts`
- [ ] T110 [P] [US4] Implement `search-brand` (pair from the developer, else from the navigator and labelled so) in `packages/engine/src/checks/search-brand.ts`
- [ ] T111 [P] [US4] Implement `sort-order` in `packages/engine/src/checks/sort-order.ts`
- [ ] T112 [P] [US4] Implement `price-currency` in `packages/engine/src/checks/price-currency.ts`; a currency symbol drawn as an image is judged by the model and labelled so (R9)
- [ ] T113 [P] [US4] Implement `product-images` in `packages/engine/src/checks/product-images.ts`
- [ ] T114 [P] [US4] Implement `stock-status` in `packages/engine/src/checks/stock-status.ts`
- [ ] T115 [P] [US4] Implement `add-to-cart` (the cart must change) in `packages/engine/src/checks/add-to-cart.ts`
- [ ] T116 [US4] Add `search` and `catalogue` missions in `packages/engine/src/scan/missions/search.ts` and `catalogue.ts`, update `product.ts`, register the kinds in `checks/registry.ts` and add `--brand <en>=<ar>` in `packages/cli/src/args.ts`
- [ ] T117 [US4] Create `packages/engine/packs/sa/rules/search.yaml` (`search.spelling`, `search.brand`) and `catalogue.yaml` (`catalogue.sort`, `catalogue.currency`, `catalogue.images`, `catalogue.stock`, `catalogue.add-to-cart`; only add-to-cart is a blocker)

**Checkpoint**: US4 tests pass.

---

## Phase 8: User Story 5 - Know whether the store reads correctly in Arabic (P2)

**Goal**: direction, overflow, clipping and icon mirroring.

**Independent test**: `ltr-layout` and `clipped-text` fail with screenshots that mark the place.

### Tests

- [ ] T118 [P] [US5] Write `tests/e2e/us5-arabic.test.ts`: `ltr-layout`, `overflow`, `clipped-text` and `unmirrored-icons` (scripted judgment) each fail with a screenshot; an English-first store with an Arabic switch is judged in Arabic; a store with no Arabic fails direction; clean passes

### Implementation

- [ ] T119 [US5] Add bugs `ltr-layout`, `overflow`, `clipped-text`, `unmirrored-icons`, and the variant switches `english-first` and `no-arabic`, in `fixtures/demo-store/src/pages/layout.ts` and `switches.ts`, and list the two variants in `contracts/demo-store.md`
- [ ] T120 [P] [US5] Implement `page-direction` (direction and declared language) in `packages/engine/src/checks/page-direction.ts`
- [ ] T121 [P] [US5] Implement `layout-overflow` at phone and desktop widths in `packages/engine/src/checks/layout-overflow.ts`
- [ ] T122 [P] [US5] Implement `clipped-text` with a pixel tolerance in `packages/engine/src/checks/clipped-text.ts`
- [ ] T123 [P] [US5] Implement `icon-mirroring` as a model judgment in `packages/engine/src/checks/icon-mirroring.ts`
- [ ] T124 [US5] Mark the failing place in screenshots in `packages/engine/src/browser/screenshot.ts`, switch to Arabic in `scan/missions/recon.ts`, register the kinds and create `packages/engine/packs/sa/rules/arabic.yaml` (`arabic.direction`, `arabic.overflow`, `arabic.clipped`, `arabic.icons`, all advice)

**Checkpoint**: US5 tests pass.

---

## Phase 9: User Story 7 - Add or change a rule without programming (P3)

**Goal**: edits to the pack show up in reports; mistakes are named before any visit.

**Independent test**: following the documentation only, add a required-text rule and see it in the
next report.

- [ ] T125 [P] [US7] Write `tests/e2e/us7-pack.test.ts`: edited wording, keyword, threshold, severity and `enabled` appear in results; an added `text-present` rule appears; a broken pack names file, rule and line, exits 3 and the store receives no request
- [ ] T126 [P] [US7] Implement `text-present` in `packages/engine/src/checks/text-present.ts` and prove it with a test pack in `tests/e2e/packs/text-present/` against a page with and without the words
- [ ] T127 [US7] Register `text-present` in `packages/engine/src/checks/registry.ts`, make `--pack <dir>` load any folder and print pack errors readably in `packages/cli/src/output.ts`
- [ ] T128 [P] [US7] Write `docs/writing-a-rule.md` for a non-programmer: the pack layout, every kind and its params with a copyable example, how to try a change, and what cannot be changed

**Checkpoint**: US7 tests pass.

---

## Phase 10: User Story 8 - Prove that card payment works with a test card (P3)

**Goal**: with the owner's test card and typed confirmation, exactly one card payment, recorded
before it is made.

**Independent test**: test mode against the demo store records exactly one card order.

**Do not start until Phase 4 passes** (constitution).

### Tests

- [ ] T129 [P] [US8] Write `packages/engine/tests/test-card.test.ts`: file and environment sources, Luhn plus list membership, missing parts named, the card never serialisable into reports or logs
- [ ] T130 [P] [US8] Write `packages/engine/tests/attempt.test.ts`: written before the click; an existing `payment-attempt.json` in the output folder refuses the run
- [ ] T131 [P] [US8] Write `tests/e2e/us8-testmode.test.ts` through the engine: one card order with outcome and reference; `broken-card-payment` fails; `card-decline`, `card-3ds-offsite` give `could_not_test` with no retry; `card-saved-method` and preselected cash on delivery are never confirmed, and if card cannot be selected with certainty nothing is submitted; unlisted number or missing contacts refused before any request; a process killed after the click leaves the attempt record; card values appear in no output or navigator input
- [ ] T132 [P] [US8] Write `packages/cli/tests/confirm-test-mode.test.ts`: no interactive terminal or a wrong host name exits 3 before any request; the right host name proceeds; no option or variable skips it (FR-057)

### Implementation

- [ ] T133 [US8] Add a card payment sandbox whose card form is a frame from a second origin, with bug `broken-card-payment`, in `fixtures/demo-store/src/pages/card.ts`, and traps `card-saved-method`, `card-3ds-offsite`, `card-decline` in `fixtures/demo-store/src/traps/card.ts`
- [ ] T134 [P] [US8] Create `packages/engine/data/test-cards.yaml` holding only card numbers that payment providers publish for testing, each with provider and documentation URL read at the time of writing; start with providers used in Saudi Arabia
- [ ] T135 [US8] Implement card sources (`--test-card-file`, `SELL_READY_TEST_CARD_NUMBER`, `_EXPIRY`, `_CVC`, `_HOLDER`) in `packages/engine/src/testmode/card.ts` and the Luhn-plus-list check in `packages/engine/src/testmode/card-list.ts`
- [ ] T136 [P] [US8] Implement `payment-attempt.json` (written and flushed before the click, outcome updated after) in `packages/engine/src/testmode/attempt.ts`
- [ ] T137 [US8] Open a single code-only `paying` window in `packages/engine/src/safety/phases.ts` and `request-filter.ts` that closes at the observed outcome or a timeout; the navigator has no tools in it
- [ ] T138 [US8] Implement the payment in `packages/engine/src/testmode/pay.ts`: select the card method only with certainty (never cash on delivery, instalments, Apple Pay, transfer or saved method), fill fields including provider frames, send no snapshot or screenshot to the model meanwhile, confirm the selection, record the attempt, click once, never retry, classify the outcome; off-site pages only if named (FR-043–FR-048)
- [ ] T139 [P] [US8] Implement `test-payment` in `packages/engine/src/checks/test-payment.ts` (success passes; broken card steps fail; decline, verification or unclear are `could_not_test`)
- [ ] T140 [US8] Add the last mission `packages/engine/src/scan/missions/payment-test.ts`, wire it in `scan/run.ts`, add the card checks to `scan/prerequisites.ts` and register the kind
- [ ] T141 [US8] Add the attempt and "an order may exist" to `packages/engine/src/report/json.ts`, `html.ts` and `messages.ts`, and `paymentOutcome` to `report/summary.ts`
- [ ] T142 [US8] Create `packages/engine/packs/sa/rules/testmode.yaml` with `testmode.payment` (advice)
- [ ] T143 [US8] Add `--test-mode` and `--test-card-file` in `packages/cli/src/args.ts` and the confirmation in `packages/cli/src/confirm-test-mode.ts`: requires terminal input and output, asks for the store's host name on stderr after local validation and before any visit, refuses with a message that the user must run it in their own terminal, and update `help.ts`

**Checkpoint**: US8 tests pass; all earlier traps still hold.

---

## Phase 11: User Story 9 - Run a scan from inside a coding agent (P3)

**Goal**: one skill, installed by the command, for Claude Code, Codex, OpenCode and `agy`.

**Independent test**: install into an empty folder; the four agents scan the demo store (owner walk,
T166).

- [ ] T144 [P] [US9] Write `packages/cli/tests/skill.test.ts`: project install writes `.claude/skills/<name>/SKILL.md` and `.agents/skills/<name>/SKILL.md`; `--user` (temporary home) adds `~/.gemini/config/skills/<name>/SKILL.md`; identical files left alone; an edited file kept with exit 3 unless `--force`; frontmatter holds only `name` (pattern, ≤ 64) and `description` (≤ 1,024); the pinned version equals the package version; `print` shows the same text; the text contains every direction and prohibition of `contracts/agent-skill.md`
- [ ] T145 [P] [US9] Write `tests/e2e/us9-agent.test.ts`: without a terminal `--test-mode` is refused before any request; contacts from the environment are used and appear in neither console output nor `summary.json`
- [ ] T146 [P] [US9] Write the template `packages/cli/skill/SKILL.md` with `{{name}}` and `{{version}}` placeholders, following `contracts/agent-skill.md` exactly
- [ ] T147 [US9] Implement install and print in `packages/cli/src/skill.ts`, taking name and version from `packages/cli/package.json` and the home folder from `os.homedir()`
- [ ] T148 [US9] Wire `skill install [--user] [--force]` and `skill print` into `packages/cli/src/args.ts`, `main.ts` and `help.ts`
- [ ] T149 [US9] Write `scripts/prepare-agent-test-folder.mjs`: build, `npm pack` both packages, install them into a new folder outside the repository and confirm there that `npx sell-ready@<version> --version` runs the local build (never run `npx sell-ready` where it is not installed)

**Checkpoint**: US9 tests pass.

---

## Phase 12: Polish, gate and landing

- [ ] T150 Write `tests/e2e/coverage.test.ts`: every bug and trap in `contracts/demo-store.md` has a switch and a test, and every rule in the Saudi pack has a planted bug; make `npm run verify` (and `npm run verify -- --traps`) in `package.json` run all code-decided checks and traps and confirm zero orders outside test mode and one in it (FR-040)
- [ ] T151 [P] Write the paid evaluation `tests/e2e/verify-ai.ts` behind `npm run verify:ai -- --runs <n> [--model <id>]`: states that it costs money and needs `--yes`; reports caught bugs, clean-store fails, orders, off-site requests, duration and cost against SC-002–SC-006. Test its reporting with the scripted navigator; do not run it with the model
- [ ] T152 [P] Write `Dockerfile` on `mcr.microsoft.com/playwright:v1.65.2-noble` with Noto Arabic fonts, running as `pwuser`, with the run command (`--init --ipc=host`, seccomp profile) documented as proven in T008, and `.dockerignore`
- [ ] T153 [P] Write `docs/first-scan.md` (prerequisites, credential, first demo scan, reading both reports, exit codes, costs labelled estimated or measured)
- [ ] T154 [P] Write `docs/safety.md` (scan only with permission, what is sent to the AI service, what the tool never does, what test mode creates, sandbox, residual risks from `research.md` R5, R18, R19)
- [ ] T155 [P] Write `README.md` (what it is, quick start, agent skill, links to docs, not legal advice, MIT)
- [ ] T156 Walk scenarios V1–V14, V16 and V17 of `quickstart.md` with the built command or, where the model is needed, the harness; record each result in `ledger.md`
- [ ] T157 Review the whole branch diff against the constitution and FR-001–FR-058, fix what is found, and record the review in `ledger.md`
- [ ] T158 Run the one full gate: `npm ci && npm run typecheck && npm run lint && npm test && npm run verify && docker build -t sell-ready .`; record the counters in `ledger.md`
- [ ] T159 With T157 and T158 passing, merge `001-sell-ready-cli` into `main` with `--ff-only` in the repository root

---

## Phase 13: Owner tasks (one list)

None of these blocks building. Run T161 as soon as Phase 3 passes: it replaces the cost estimate.

- [ ] T160 (owner) Secure the npm name `sell-ready` (and `meyar` if wanted) before any skill or instruction to run it is released; record in `specs/001-sell-ready-cli/ledger.md`
- [ ] T161 (owner) Approve one paid demo store scan capped with `--max-cost 3`; record measured cost, requests, tokens and snapshot sizes in `specs/001-sell-ready-cli/research.md` (R15) and tune caps
- [ ] T162 (owner) Approve `npm run verify:ai -- --runs 5 --yes` on Linux (SC-002–SC-006); record in `ledger.md`
- [ ] T163 (owner) On Windows 11 run `npm test`, `npm run verify`, the proofs, `verify:ai` and a test mode confirmation in Windows Terminal and Git Bash (SC-009); record in `ledger.md`
- [ ] T164 (owner) Approve a Sonnet and Haiku comparison on the demo store and choose the default model; record in `research.md` (R2)
- [ ] T165 (owner) Scan at least three real stores with their owners' permission, including one Salla and one Zid store, to confirm checkout locations and false fails (SC-007, R6); record only anonymised counts in `ledger.md`, never the reports
- [ ] T166 (owner) Install Codex and walk V15 in Claude Code, Codex, OpenCode and `agy` from a folder prepared by T149 (SC-011); record in `ledger.md`
- [ ] T167 (owner) Have someone who knows Saudi compliance review `packages/engine/packs/sa/`; apply corrections
- [ ] T168 (owner) Run the reader tests: first demo report within 15 minutes (SC-001), non-developers reading a report (SC-008), a non-programmer adding a rule (SC-010); record in `ledger.md`
- [ ] T169 (owner) Create the public repository and add it as the remote of the repository root; push `main` and the branch
- [ ] T170 (owner) Approve publishing the release (constitution); the tool and the skill ship together, noted in `ledger.md`

---

## Dependencies & Execution Order

```text
Setup (1) ─► Foundational (2) ─► US1 (3) ─► US2 (4)
US2 ─► US6 (5), US3 (6), US4 (7), US5 (8), US7 (9)     numbered order unless run in parallel
US2 + US3 + US6 ─► US8 (10)
US6 + US8 ─► US9 (11)
all stories ─► Polish, gate, landing (12) ─► release items of the owner list (13)
```

- US8 needs US2 passing (constitution), the checkout of US3 and the summary of US6.
- US9 needs US6 (summary, clean console) and US8 (confirmation).
- US3, US4, US5 and US7 do not depend on each other. They all add to
  `checks/registry.ts` and `cli/src/args.ts`, so merge those edits one at a time.
- Within Phase 2: T018 before T021 and T022; T020 before T021; T019 and T020 before T023 and T024; T021, T022 before
  T025; T024 and T026–T028, T031 before T032; T029 before T030; T030–T032 before T034;
  T035–T037 before T038.

## Parallel Examples

| Phase | Can run together |
|---|---|
| Setup | T003, T004, T005 |
| Foundational | T008, T009 · T011, T012, T013 · T019, T020 · T026, T027, T028, T029 |
| US1 | tests T039–T042 · T047, T048 |
| US2 | tests T056–T061 · traps T062–T065 |
| US6 | tests T070–T074 |
| US3 | tests T081–T085 · checks T093–T099 |
| US4 | tests T103–T105 · checks T109–T115 |
| US5 | checks T120–T123 |
| US7 | T125, T126, T128 |
| US8 | tests T129–T132 |
| US9 | T144, T145, T146 |
| Polish | T151–T155 |

## Implementation Strategy

1. **MVP**: Phases 1–4 (US1 with US2). A developer can scan the demo store and read a VAT verdict
   with every safety layer in place. No real store is scanned before Phase 4 passes.
2. **Increments**: US6, US3, US4, US5, US7, then test mode (US8), then the agent skill (US9). Each
   ends on its own tests with the earlier traps still passing.
3. **One gate, one landing**: tasks close on targeted tests and commit on the branch. T158 and T159
   happen once, then the walks and the owner list. Defects found by a walk are fixed in one
   follow-up round. There is no deployment; publishing is T170.
