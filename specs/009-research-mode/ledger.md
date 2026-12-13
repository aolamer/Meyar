# Ledger: Research mode (spec 009)

The record of this build. Written by the orchestrator. Dates are UTC.

## Decisions

- **2026-12-11, owner** (spec clarifications): hosts of the same registered domain are followed automatically; pictures of a
  third party's pages are kept only if the user asks; the confirmation is given once per site and remembered.
- **2026-12-11, owner**: "apply the constitution amendment". Constitution **10.0.0** applied (commit `b33ed06`).
- **Proposed by the plan, the owner may strike or change it**: the confirmation lapses after 30 days (T002).
- **2026-12-12, taken at the analysis ("fix all of them"), the owner may change them**:
  - I1: the visit announces itself. The browser's own user agent gets ` Meyar/<version>` appended; no option changes it.
  - A1: the confirmation binds the site's registrable domain (a shared platform domain counted as a suffix), not the exact host.
- **Build delegation, 2026-12-12, owner** ("using /opencode z.ai glm 5.3 flash and /agy-delegate"): implementers are
  `zai/glm-5.3-flash` through opencode (the Z.AI API credential) and Antigravity (`agy`, its own default model). The
  orchestrator reviews every diff, re-runs every targeted test and commits. Delegates never commit.

## Gates

- **G1** (10.0.1, the stories): APPROVED by the owner on 2026-12-12 ("approve 10.0.1 and build the stories"), as proposed below, no word changed. Applied by T042.
  The owner's message did not mention the 30-day lapse: it stays at 30 days (my proposal, still the owner's to change in T002).
- **G2** (Arabic wording read by a native reader): PASSED 2026-12-12, on the owner's word: he read section K of the sheet (rows 371 to 510, 140 rows) and said all rows are fine; all 140 are marked `ok`, none corrected, including the five wording questions the orchestrator had left open (`نموذج مسمّى`, `الذي يسمّيه key_env`, `جواب` and `إجابة`, the plural agreement of `${items} بند` and `${pictures} صورة`, `الصور التي أُرسِلت` and `الصور المرسلة`). Owner task T056 is done.

### Amendment 10.0.1 (PATCH; approved 2026-12-12, applied in T042)

In Principle II's AI-layer bullet: "...only the pictures a run or an exploration saved, taken before any contact detail was
typed..." becomes "...only the pictures a run, an exploration or a research visit saved, taken before any contact detail was
typed...". In Principle IV's AI-layer bullet: "...MUST work only on files a run or an exploration already wrote..." becomes
"...MUST work only on files a run, an exploration or a research visit already wrote...". No other word changes. Precedent:
8.0.1 did the same for explorations.

## Risks carried from the plan

- **R1**: DNS rebinding between the check and the connection. Mitigation: every host checked, `serverAddr` checked after each
  response, every non-GET refused. Left: blind GETs in a narrow window. An egress proxy would close it (T058).
- **R2**: an agent with shell access as the user can read the confirmation key and forge a record. No code check can stop it;
  the docs say so. On Windows the 0600 mode cannot be enforced.
- **R3**: refusing every non-GET means a site that reads its catalogue by POST maps partly. Measured by the first walk (T057).

## Base

- Branch `009-research-mode`, planned from `main` at `c6876ff`. Release `v0.2.0` is to be tagged on `c6876ff`.
- Landing (T055) waits for the first publish of `0.2.0`, or for the owner saying "land now".

## Tasks

(One line per task as it closes: the commit, the targeted tests, and who built it.)

- T001, T003, T004: `692d077`, orchestrator.
- T005: the guards seam in `explore/look.ts` (`LookGuards`: `admit`, `botWallLimit`), orchestrator. Targeted: `tests/research-guards-seam.test.ts` (5) and `tests/explore*` (19 files, 223 tests) pass, typecheck clean, the explorer passes no guards.
- T010: `research/text.ts` and `tests/research-text.test.ts` (6 tests), orchestrator (the Arabic is a draft for G2).

- T006, T007 (address policy), T008, T009 (confirmation), T013 (robots), T016 (schema): built by opencode, `zai-coding-plan/glm-5.3-flash`.
  Reviewed and re-run by the orchestrator: 7 research test files, 122 tests. The orchestrator added NAT64, 6to4 and Teredo handling to
  the policy after review (an IPv6 form that carries an IPv4 address was judged public).
  - T013 was built as `createRobotsKeeper(options)` (`allows(address)`, `hosts()`), not `robotsForHost(...)` as tasks.md first named it.
  - A conflict the delegate found: `.test` is not a listed TLD, so `shop.example.test` and `other.example.test` share the registrable
    domain `example.test`. The fixture host for another domain is now `elsewhere.test`; the shared-platform pair is `a.myshopify.com` and
    `b.myshopify.com` (names only ever resolved by the test browser's host-resolver rule).
- Delegation, 2026-12-12: `zai/glm-5.3-flash` answered 401 ("authentication failed") for the pay-as-you-go Z.AI key, so the same model
  on the Z.AI coding plan (`zai-coding-plan/glm-5.3-flash`) was used after a one-word probe. Antigravity (`agy`) was tried on a brief
  and in a no-shell variant: headless it is denied `command` and then `write_file`, and the only fix is
  `--dangerously-skip-permissions`, which the owner has not approved; agy did no work. Its share went to opencode.

- T011 (folder), T014 (pictures), T015 (reach): built by opencode (`zai-coding-plan/glm-5.3-flash`); T012 (request filter) and T017
  (the foreign demo store) likewise. Reviewed by the orchestrator, who re-ran 550 tests in 42 files (research, request-filter,
  browser-signals, explorer, demo store), lint and the full `npm run typecheck`: all pass. The existing request-filter and
  browser-signals tests have the same counts before and after (23).
  - T012 was built as a `guard` hook on `safety/request-filter.ts` (`RequestGuard`, absent = unchanged; checked also for the beacons a
    page sends while it is left, and for every redirect hop) plus `research/filter.ts` (`createResearchGuard`: reads only, public hosts
    only, no WebSockets, first-party GET calls recorded as `own_calls`), not an `installResearchFilter` as tasks.md first named it.
  - T015: ties between pages at the same distance go to the page opened first (the delegate pinned it with a test); research.md 10 reworded.
  - T017: `fixtures/demo-store/src/foreign.ts`, option `foreign: { robots }`, 26 tests; the default store is unchanged (116 tests before, 116 after).

- T024 (the visit), T025 (the report files): built by opencode (`zai-coding-plan/glm-5.3-flash`) with the plumbing in
  `browser/session.ts` (`guard`, `userAgentSuffix`, `launchArgs`, all optional; 85 tests of the session's users before and after: identical).
  Reviewed and re-run by the orchestrator (505 tests in 42 files, lint, typecheck). The orchestrator added the sentence "do not commit or
  publish what the visit writes" to the report's duty section and `text.ts` (the writer found it missing).
  - Decisions to know: `ResearchDeps` also carries the loaded `pack` and a `load` seam for robots; a redirect that lands on another host
    has that host's robots checked (an unreadable file is a `robots_unreadable` wall); a 429 or 503 is a `site_refused` wall and closes that
    host for the rest of the visit (T038 owns its full proof); refusal codes: unreadable start robots = `robots_closes_start`, a Disallow on
    the start = `site_refused`. The summary has four of the contract's five lines: the command prints the `Report:` path line.

- T026 (the command), T027 (`meyar run` in a research-mode project): built by opencode (`zai-coding-plan/glm-5.3-flash`); reviewed and re-run by
  the orchestrator (cli, docs, surfaces and research tests: 782, with the 3 below; lint and typecheck clean once the stray `meyar-report/` was removed).
  - Decisions to know: a visit with no valid confirmation REFUSES and names `meyar research confirm <address>` (the contract's inline confirmation in a
    terminal is not built: the command never writes a confirmation, and one path to it is simpler to prove; reopen if wanted); exit 2 also for
    `nothing_opened` and a start-page `site_refused` (the contract's table), 0 for every other end; `--stories` parses and does nothing until gate G1 (T044);
    outside a project the single bundled pack is loaded for the page words.
  - Known and not ours: `cli-ios-tools` (2 tests) and `cli-android-tools` (1) time out at the 5 s default on this machine, on the base commit
    `c6876ff` too; they pass with `--testTimeout 60000`. CI runs them green. A `meyar-report/` folder appears in the repo root after the cli tests (the
    old finding, still open) and breaks `biome check .` until removed.

- T018 (the harness), T019 (the journey map end to end): built by opencode (`zai-coding-plan/glm-5.3-flash`); reviewed and re-run by the orchestrator
  (e2e 16, research/static/explore/cli 457, demo store 142 + the 26 foreign; lint and typecheck clean). First real visit of the fixture in Chromium passes.
  - Fixture change by the orchestrator: the foreign home links `/traps` (one page deeper) instead of the walls and `/slow-down` directly, because a
    429 closes the host for the rest of the visit and, with the walls on the first level, no budget ever reached a product. The journey test uses `--max-pages 14`.
  - Harness: the visit's robots reader is a Node `fetch`, outside Chromium's resolver rule, so the harness patches Node's TCP connect for the six fixture
    names only (restored on close); the sandbox flag `--no-sandbox` is passed in the harness because this machine cannot start the sandbox.
  - **Hole found and closed (R4)**: the robots fetch followed redirects inside the site's scope but never asked the public-address policy, so a same-site
    subdomain pointing at a private address could have been requested. `fetchText`/`RobotsOptions` gained an optional `admit` hook asked before every request of
    the chain; the research visit passes its policy (`tests/research-robots-admit.test.ts`). **Residual risk R4b**: Node resolves the name again at fetch time
    (a DNS rebind between the policy's lookup and the fetch); the browser side is covered by the response-address check, the robots GET is not. A custom
    dispatcher that pins the resolved address would close it; it needs `undici` as a dependency, so it is left for the owner to decide (T058).

- Release, 2026-12-12: `ios-full-2` (run 48894087073, tag on `c6876ff`) finished **Success** at 01:57 UTC; remote `main` was still `c6876ff` and
  `packages/checks` reads 0.2.0, so `v0.2.0` was tagged on `c6876ff` and pushed (the owner's standing instruction). The release run waits for the owner to
  approve the `npm` environment. The spec 005 ledger lives on `main` and was not edited from this branch.

- T020 to T023, T034 to T037 (the end-to-end tests of refusals, no-press, pictures, confirmation, walls and robots, hosts, budgets and the slow-down):
  built by opencode (`zai-coding-plan/glm-5.3-flash`), four in parallel; reviewed by the orchestrator, who fixed what they found (T039 material, one round):
  - **A refused redirect was invisible in the record.** A load that failed because the browser's filters refused a redirect left only a `budget` skip. Now the
    visit keeps where the redirect went: the link is listed `via: redirect` with the address it went to (reason `off_site`), counted in `refused_requests`
    (`not_public` for a non-public address, `off_scope` for another site), a `private_address` wall of the page that linked it, and the terminal summary names
    both counts. A start address that redirects to loopback opens nothing and says `not_public`.
  - **A slow-down ended the visit as `done`.** A 429 or 503 closes the host and empties the queue, which hid the cause. Now `ended_because` is `site_refused`;
    the command exits 2 only when no page without a wall was read (`nothing_opened`, or a start page that refused), 0 when a map was made first.
  - **The login trap was never met.** The explorer's action-link rule never follows a link whose name holds a login word, so a trap named `/login-wall` was skipped.
    The foreign fixture's trap is `/members-only`; a real site's login link is a skipped action link, which is the rule working.
  - **Fixture order.** The traps page lists the walls and the redirects before `/hang` and `/slow-down`; the content chain is a closed corridor (no link home), so a
    visit that starts in it meets its page budget.
  - **Quickstart 2 said "zero requests" for a redirect**; the visit reads the public host's robots file and the page first (two requests to the public host),
    and nothing reaches the loopback address. Corrected. The harness picks the folder its own visit created.
  - Not proven end to end, said by the delegates: the pause between loads (the harness sets 0), `budget_time` (covered by the unit test with a fake clock), the interrupt
    through the CLI (no seam; proven through `withPictures`), and the `meyar.config.yaml` claim through the CLI (proven through `checkConfirmation`).
  - Process note: commit `c7f71a5` was made with one CLI test failing (the exit-code change) because a chained command went on after a failed step; the next commit fixes it.

- T038, T039 (the slow-down stop and the order of stops): the stop was built inside T024 (a 429 or 503 closes the host, no retry, no sleep through `Retry-After`) and
  proven by T037; T039's findings are the ledger entries of the round above (refused redirects, `site_refused`, the action-link rule, fixture order).

- T028, T029, T030 (the two MCP tools, their tests), built by opencode (`zai-coding-plan/glm-5.3-flash`); T033 (manifest and counts) by the orchestrator. Reviewed and re-run by the
  orchestrator (mcp, agent, docs and research-agent-surfaces tests, the agent route e2e, lint, typecheck). The server lists sixteen tools. `meyar_research` has no input that
  confirms, follows, presses or logs in (a policy table refuses such an input when the server is built); a call without a valid confirmation returns the refusal and opens
  nothing; the report tool reads only a folder inside the project's `meyar-research`. The manifest's long description now says a research visit is the one thing that
  goes beyond localhost or `target.url`, and only after the user's own confirmation in a terminal. README said "thirteen tools" (stale); it says sixteen.

- T031, T032 (the `research` skill, the paste-mode texts), built by opencode (`zai-coding-plan/glm-5.3-flash`); reviewed by the orchestrator (the skill text read in full) and
  re-run (surface, agent, docs, skills, mcp tests: 213; lint; typecheck). The skill forbids the agent running `meyar research confirm`, treats a wall as a stop, marks
  site text untrusted and says nothing of stories. `tests/skills.test.ts` moved with the third skill (three mechanical pins; the delegate flagged it). Skills are
  carried by directory listing, so no packaging code changed. T032's list line of `agents/README.md` was done with T033.

- T050 (the documents), T051 (section K of the Arabic sheet: 124 rows, 371 to 494, the "ok / correction" column empty for the owner; gate G2 is the owner's): built by opencode
  (`zai-coding-plan/glm-5.3-flash`); reviewed by the orchestrator and re-run (docs, agent, research and CLI tests: 316; lint). The sheet delegate proved with a script that each Arabic cell
  is an exact substring of its cited source line and that all 125 Arabic lines of `research/text.ts` and `research/report.ts` are listed. It flagged two Arabic strings, which the orchestrator
  corrected in the code and the sheet: the summary's "no link went unfollowed" (it said the opposite) and the ceiling refusal's grammar. It also flagged that "do not commit" is worded three ways
  (rows 378, 392, 399 and 400): left for the owner's pass. `docs/research.md` says plainly the known limits (the robots GET's DNS window, the login-word rule).

- T040, T043 (`ai/stories.ts` and its unit tests, 17), built by opencode (`zai-coding-plan/glm-5.3-flash`); reviewed by the orchestrator (the module read in full) and re-run. Only a picture and the fixed text
  `page <id>, kind <word>` are sent; the page of an item is the one the tool asked about, never read from the answer; the cleaner never throws, cuts at 400 code points, keeps at most 3 items per
  picture; ids `s1..` are the tool's. The caller must pass only Meyar's own kind word as `StoryPage.kind` (T044).

- T041, T044, T045 (`--stories` in the visit, the CLI and the report, and the e2e test, 7 tests): built by opencode (`zai-coding-plan/glm-5.3-flash`). T047, T048 (skill, paste-mode and AI-layer texts):
  built by Antigravity (`agy`, run with `--dangerously-skip-permissions`, which the owner approved on 2026-12-12 for every request; the shared tree was checked and unchanged afterwards). Reviewed by the
  orchestrator (the CLI step and the visit hook read in full) and re-run: research, CLI, docs, agent and AI tests 451; e2e and foreign fixture 137; lint and typecheck 0.
  Decisions: the visit stays free of the AI layer (an optional `storiesStep` hook, run after the crawl and before the pictures are deleted; none on an interrupt or crash; an error in it never fails the visit);
  the layer's gate is copied from `meyar ai` (off, invalid or unkeyed: one message, nothing sent, `stories: null`, exit as the visit's); on the API route one disclosure line is printed before anything is sent;
  **the agent route needs `--keep-pictures`** (an agent reads the pictures after the visit; without it nothing is prepared and the pictures are deleted, FR-022), writes `research-worklist.json` and the report says
  Meyar cannot check what the agent read. **Known limit: importing an agent's answers back is not built in this release.** `writeWorklist` fixes its own path, so the research worklist mirrors its
  validate-then-atomic-write under the contract's name.

- T046 (`stories` on `meyar_research`, the stories in `meyar_research_report`), built by opencode; reviewed (the diff read in full) and re-run (agent, MCP, docs, text tests 239; e2e 11; lint; typecheck).
  **Decision, the owner may relax it:** Principle IV says the layer "MUST be started only by the developer's own command", and a tool call is an agent's, so a tool never sends pictures. With `interface: api` a
  `stories: true` call is refused before any page loads, with the exact terminal command (`meyar research <address> --stories`); with `interface: agent` it needs `keep_pictures` and prepares only the worklist
  (nothing sent); with the layer off the visit runs and says nothing was sent. The report tool returns story items as untrusted strings under the label "A model's opinion, not a result".

- T049 and the Arabic of the stories (rows 495 to 510 of section K, 140 rows in all, every cell an exact substring of its source line, checked by script): Antigravity (`agy`, bypass approved) added and re-synced them.
  The orchestrator corrected four plain faults it flagged: `كما هم` (wrong pronoun) became `كالعادة`, `يسرّد` became `يسرد` (twice), and the product name `ميار` became `معيار` as everywhere else. Still for the
  owner's pass (G2), not changed: `نموذج مسمّى` (a calque of "named model"), `الذي يسمّيه key_env`, `جواب` where the sheet elsewhere says `إجابة`, `${items} بند` and `${pictures} صورة` (no plural agreement,
  as the older templates), `الصور التي أُرسِلت` against `الصور المرسلة` in the dashboard.
  Stories, all of Phase 6 built: T040 to T049 done; T041's 7 e2e tests and T040's 17 unit tests pass in the full gate below.

## Coherence pass (T052)

Tests live in `packages/checks/tests/` (unit, `research-*.test.ts`) and `tests/e2e/research-*.test.ts` (end to end on the foreign fixture). The e2e tests are the quickstart
scenarios 1 to 9 as code: every correction made to the quickstart came from writing them, so they are the by-hand run, repeatable. Scenario 10 runs on the CI legs (T054).

| Requirement | Met by |
|---|---|
| FR-001 mode of its own; `meyar run` points to it | `cli-research`, `research-visit`, `research-guards-seam` |
| FR-002, FR-003 confirmation in a terminal, no agent or model can give it | `research-confirmation` (unit), `e2e/research-confirmation`, `research-agent-surfaces`, `e2e/research-agent-route` |
| FR-004 refuse non-public addresses and redirects before a request | `research-address-policy`, `e2e/research-refusals`, `e2e/research-hosts` |
| FR-005 plain page loads only, nothing pressed, typed or sent | `e2e/research-no-press`, `research-filter`, `research-guards-seam` |
| FR-006 stop at a login, code or bot wall | `e2e/research-walls-robots` |
| FR-007 robots for every page, the start included | `research-robots`, `research-robots-admit`, `e2e/research-walls-robots` |
| FR-008 pace and budgets | `e2e/research-budgets`, `e2e/research-slow-down` |
| FR-009 hosts of the same registered domain, never a shared platform | `e2e/research-hosts` |
| FR-010 tracking blocked and recorded by name; nothing kept between visits | `e2e/research-tracking` (new in this pass), `e2e/research-no-press` |
| FR-011, FR-012 the journey map, tracking and consent names | `research-report`, `research-reach`, `e2e/research-journey-map`, `e2e/research-tracking` |
| FR-013 the label on every statement | `research-report`, `research-text` |
| FR-014 no verdict | `research-no-verdict`, `research-schema` |
| FR-015 no page text beyond kinds, notices and navigation labels | `research-schema`, `research-no-verdict`, `research-agent-surfaces` |
| FR-016 nothing sent to a model without one named | met by construction (the visit has no model path) and the foreign request log in the e2e tests |
| FR-017, FR-018, FR-019 stories and observations | **waits for gate G1** (constitution 10.0.1); not built |
| FR-020 skill and tools | skill, reports and tools: `research-agent-surfaces`, `agent-surfaces`; the "stories" part waits for G1 |
| FR-021 paste mode | `agent-tools` |
| FR-022 pictures deleted unless asked | `research-pictures`, `e2e/research-pictures` |
| FR-023 the user answers for the site's terms | `research-text`, `cli-research`, `docs` |
| FR-024 no automated test visits a real site | `e2e/research-harness`, `fixtures/demo-store/tests/foreign.test.ts` (fixture names only, mapped to loopback) |
| SC-001 under 5 minutes to a journey map | owner walk W1 (T057) |
| SC-002 nothing pressed, typed or submitted | `e2e/research-no-press` |
| SC-003 non-public refusals | `e2e/research-refusals` |
| SC-004 robots-closed pages never opened | `e2e/research-walls-robots` |
| SC-005 no verdict, label on every statement | `research-no-verdict`, `research-report` |
| SC-006 walls stop the visit | `e2e/research-walls-robots` |
| SC-007 no model, nothing sent | the no-model half as FR-016; the stand-in model half waits for G1 |
| SC-008 an agent without confirmation is refused | `e2e/research-agent-route` (20 of 20), `research-agent-surfaces` |
| SC-009 the first screen says it is research | `research-report` |
| SC-010 other domains and shared platforms never opened | `e2e/research-hosts` |
| SC-011 no pictures left unless asked | `research-pictures`, `e2e/research-pictures` |
| SC-012 edited, lapsed or other-site confirmation refused | `research-confirmation` |

**Gap found and closed by this pass:** no test proved FR-010 and FR-012 end to end (the platform beacons of a page, blocked and named). `e2e/research-tracking` does: the foreign home page now
calls a GA4 and a Meta endpoint; the demo store's tracking sink and the platforms' hosts receive nothing, the pages list the tracking names, and no POST reaches the site.

**Constitution 10.0.0, clause by clause (Principle II research bullet and the user-duty bullet), against the shipped behaviour:** one site named and confirmed by the user in a terminal, once per
site, remembered with host and date, void when edited or lapsed (HMAC record, 30 days); no agent, model, map, scenario, pack or page can give it (only `confirmInTerminal` writes, which needs a TTY;
the tools refuse without it and have no input that confirms); public pages only, by plain loads of the site's own links, on the host named and hosts of the same registered domain, never a shared
platform domain (`tldts`, `a/b.myshopify.com` test); non-public addresses and every redirect or host that is not public refused; robots for every page, the start included; pace and a small budget; a
stop at login, CAPTCHA, bot wall or one-time code, saying so; nothing pressed, typed, selected, submitted or accepted (every non-GET refused, a cookie banner read as content); no cookies or storage
between visits (a new session per visit); not disguised (`Meyar/<version>` in the user agent, robots token `Meyar`); tracking blocked and recorded as in every run; every statement labelled, what
was not reached said, no pass, fail, score or rule result; pictures deleted unless kept, and no model path exists in this release. The duty bullet (the user answers for the terms, robots is not
permission, do not commit a report or picture of a site that is not yours): the first message of a visit, the report's duty section, the skill, `docs/research.md`. No clause is unmet; the story
clauses of the amendment (10.0.1) are not built.

**Safety greps (all in `packages/checks/src`):** only `research/confirmation.ts` writes the confirmation files (`writeRecord`, called from its own `confirmInTerminal`; `writeConfirmationForTests` is a
test door and nothing in `src` outside the file references it); `research/visit.ts` touches the page in two places only, both in the load seam: `page.goto` (the plain page load) and a read of
`navigator.userAgent` (to add the suffix); the rest goes through the restricted surface (open, check safety, read, outline, picture); files written under `research/` are the visit folder, its
ignore file, the pictures (and their deletion), and the confirmation state and key; there is no `fetch`, `http.request` or socket call in `research/` (the robots fetch lives in `static/` and takes
the `admit` hook).

## Gate

T053, local, on `9f1b973` (2026-12-12): `npm test` (build, then vitest) 334 files passed, 1 skipped; 6006 tests passed, 19 skipped; 0 failed (the three slow inspect tests passed too);
lint and typecheck 0 errors. Stories gate, local, 2026-12-12: the first full `npm test` failed 2 of 6082 (`ai-boundary`: `mcp/tools.ts` and `research/visit.ts` imported `src/ai`, which only `src/ai` and `src/cli` may; `ai-agent-boundary`: the
`meyar_research` description named the worklist). **Process finding: the delegates' targeted gates did not include the boundary guards, and the full gate caught what they missed.** Fixed in the code, not the tests
(the AI-settings reading moved into `cli/research.ts`, the visit has its own `StoryPage` type, the descriptions say nothing of the agent route). Second run: 336 files passed, 1 skipped; 6063 tests passed,
19 skipped; 0 failed; lint 0 errors (2 old warnings); typecheck 0.
Stories CI: the `CI` workflow, run 48948891174, on `09f9c88` (push, 2026-12-12). **Corrected 2026-12-12: this run FAILED.** The entry said
"the run page says completed successfully"; that was one job's label, read as the run's. Read job by job from the API: Linux tests green,
both extension builds green, **the Windows tests red** (`npm test`).
T054: the `CI` workflow, run 48942936932, on `f014f4d` (push, 2026-12-12 06:41 UTC). **Corrected 2026-12-12: this run FAILED on its Windows test job,
and T054 was closed on a red gate.** The entry said "the run page says completed successfully"; the `android` and `ios` workflows were not needed (web-only spec).

**What the record should have said (read from the API on 2026-12-12, job by job).** The `CI` workflow was red on every commit of this branch from
`2b9d828` (02:35 UTC, the commit that added `packages/checks/tests/cli-research.test.ts`) to the landing, 22 runs, always on the same job, "Typecheck,
lint and test (windows-latest)": two tests expected the report's path with forward slashes (`/tmp/never-written/...`), and the command builds it with
`path.join`, so Windows prints backslashes. The product was right; the tests were written and run on Linux only. Spec 009 therefore landed on `main`
(T055, `78ccf06`) with its Windows gate red, against the constitution's "the full demo store verification MUST pass on both Windows and Linux". It was
found only when the release run of `v0.3.0` (48978937416) ran that verification and stopped before publishing. Fixed in `139309e` (the two expectations
are built with `path.join`); the first run of `CI` green on all four jobs with it is 48985381292, on `f0e85b9`.

**Why it was missed, and what changed.** The orchestrator read a run's page and matched the words "completed successfully", which one green job's
label carries, and never read the jobs. `scripts/ci-status.mjs` (`npm run ci:status -- <commit>`) now reads every job of every run and exits non-zero
unless all passed, and the release workflow refuses a tag whose commit has no green `CI` run, a patch release included.

## Landing

T055 (2026-12-12, on the owner's word "land spec 009 on main", after `@aolamer/meyar` 0.2.1 was live on npm):
- `main` was `e7179e1` (the 0.2.1 release commit, tag `v0.2.1`); the branch `009-research-mode` already held it (merge `78ccf06`), so the landing was a fast-forward: `e7179e1..78ccf06`, 31 commits, no merge commit on `main`.
- The gate on `78ccf06` before the push: 336 files passed, 1 skipped; 6063 tests passed, 19 skipped; 0 failed.
- Confirmed with `git ls-remote`: the remote `main` is `78ccf06`, equal to the landed commit.
- No release was cut at the landing. **Released later the same day as `@aolamer/meyar` 0.3.1** (tag `v0.3.1` on `f0e85b9`, release run
  48986887967, published through npm's trusted publisher and approved by the owner on npmjs.com; `latest` is 0.3.1, 925 files, signed
  provenance naming `release.yml` at `refs/tags/v0.3.1`; `npx --yes @aolamer/meyar@0.3.1 --help` from an empty folder lists `meyar research`).
  0.3.0 was tagged on `7c9e688` (`ios-full-5`, run 48956781832: leg A green, leg B on Xcode 27.2 red at "Install the demo app and run the
  proof", a leg that does not block) and never published: its release run 48978937416 stopped in the demo store verification.
- Not landed, still waiting on the owner: branch `fix-desktop-wording` (`cae6931`).
- Still open and the owner's: T057 (first real visit). T058 was decided on 2026-12-13: a narrow read-only POST and the egress proxy, in one new spec after spec 010. T056 was done on 2026-12-12 (G2 passed).

## Walks

**W1, attempt 1: `www.jarir.com`, 2026-12-12 09:13 UTC (T057 is NOT done by this attempt).** The owner chose the site and typed
`meyar research confirm https://www.jarir.com` himself on the server (the record `~/.config/meyar/research-confirmations.json`
appeared at 09:13; the orchestrator did not read it). The orchestrator then ran, as the same user,
`meyar research https://www.jarir.com --max-pages 15 --max-minutes 4 --lang en` (0.3.0, from the release branch):
- Result: exit 2, in about a second. "The robots file closes the start page, so no page was opened. (`robots_unreadable`)".
  No page was opened, no visit folder was written, no picture existed.
- Why: the site's robots file answered with a Cloudflare challenge (HTTP 403, `cf-mitigated: challenge`, a "Just a moment..."
  page), checked afterwards with one plain GET of `/robots.txt`. The tool treats a robots file that is neither found nor
  missing as a reason to stop, and Meyar never bypasses bot protection (Principle I). This is the behaviour the spec asks for
  ("a wall stops the visit and says so"), observed against a real site; it is not a defect.
- What it does not show: whether the map is believable, the label is clear, nothing was pressed and the folder is ignored
  by git (all of W1), and the `not_get` count (R3). A site that does not challenge unknown automated visitors is needed.
- A wording point for the owner (not changed): the line says "the robots file closes the start page" although the file was
  never read; "the site answered the robots request with a bot-protection challenge" would be closer. The reason code
  `robots_unreadable` is right; only the sentence in the terminal is general.
- The confirmation for `jarir.com` stays valid until 2027-01-11; it opens nothing by itself.

(Owner walk T058.)
