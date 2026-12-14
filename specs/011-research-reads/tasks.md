# Tasks: Research reads, a narrow read-only POST and an egress proxy for research mode

**Input**: Design documents from `/specs/011-research-reads/`: plan.md, spec.md, research.md, data-model.md, contracts/
(`read-list.md`, `egress.md`, `cli-and-report.md`), quickstart.md.

**Branch**: `011-research-reads`. Constitution **14.0.0** is applied on it (G1 passed on 2026-12-14).

**Tests**: Included. Principle VII asks for a trap for each limit, and the spec names its proofs (SC-001 to SC-007). A test is
written first and must fail before its code is written.

**Standing rule**: until every agent task is done there is no full gate, no merge to `main` and no release. Exceptions are named
in `ledger.md`.

**Analysis of 2026-12-14**: nine findings were applied (F1, U1, A1, I1, I2, C1, C2, D1, P1). The egress point is wired into the
visit in the foundation, so US1 and US2 can each be proven on their own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run beside its neighbours (other files, nothing unfinished needed within its phase).
- Paths that start with a folder of `packages/checks/src/`, such as `research/` or `cli/`, are under it. All others are from the
  root. In brackets: the requirements a task answers, then what it depends on.

## Phase 1: Setup

- [X] T001 Create `specs/011-research-reads/ledger.md`: the owner's answers (A, A, A) and G1 (14.0.0, 2026-12-14), the nine
  analysis findings applied, the choices the plan made that the owner may overrule (the list's first entries, the content
  types, 16 KiB, 20 per page, 200 per visit, a query whose root field names an action refused, `--no-read-posts` as an addition
  of this spec), and a table for exceptions to the standing rule
- [X] T002 [P] Keep a 0.4.0 research file as a fixture: copy one research file written by 0.4.0 from the test fixtures (or
  write one with the 0.4.0 schema) to `packages/checks/tests/fixtures/research-0-4-0/research.json`, read by T016 [SC-006]

## Phase 2: Foundation (blocks every story)

- [ ] T003 `safety/request-filter.ts`: `GuardedRequest` gains optional `body: string | null` and `contentType: string | null`,
  read from Playwright's `Request` (`postData()` as text, null when absent or binary; `headerValue("content-type")`) only for a
  method other than `GET` and `HEAD`, before the guard is asked; also for the CDP `PausedRequest` path. Other guards ignore them.
  Test in `packages/checks/tests/request-filter-body.test.ts`: a guard receives the body and type of a `POST`, none for a `GET`
  [FR-001, research 1]
- [ ] T004 [P] `research/read-list.ts` with `packages/checks/tests/research-read-list.test.ts` written first: the entries of
  research.md 2 as data (`id`, `label` en/ar, `hosts`, `paths`, `body`); the content types of FR-004; the action words matched
  as whole tokens (never substrings), in the places research.md 2 names: address path segments and query names, GraphQL
  operation names and root fields, search parameter names; never field selections, sort or filter keys; a GraphQL reader
  (operation keywords, braces, strings, comments: no new dependency) that accepts only `query` operations or the shorthand,
  refuses `mutation`, `subscription`, a persisted query by hash only, more than 200 fields or depth over 15;
  `matchRead({host, ownSite, path, contentType, body}) → {entry} | {refused: reason}`. Cases: each entry's read accepted; a
  Shopify-like and a Magento-like product query selecting `rating`, `review_count`, `orderBy`, `sort_order`, `display` and an
  Arabic `عنوان` field accepted; each action word in a path, an operation name or a root field refused (en and ar); `addToCart`
  as a root field refused; a mixed document refused; an unlisted content type and a body of 16 KiB + 1 refused as
  `body_unreadable` [FR-002, FR-004, contracts/read-list.md]
- [ ] T005 [P] `research/egress.ts` with `packages/checks/tests/research-egress.test.ts` written first: a per-visit HTTP proxy
  on `127.0.0.1` port 0, `CONNECT` and absolute-form `http:` requests, a random token required in `Proxy-Authorization` (407
  without it); one `dial(host, port)` that pins the addresses the public-address policy checked for the host (the policy keeps
  them, so the policy and the proxy share one lookup; research 4) and connects to a pinned address through an injectable
  `connect` (default `net.connect`); IP literals checked, never resolved; a log of host, port, address or refusal; `close()`.
  Cases: the four rebinding patterns of research.md 7, 100 tries each at the dial, 0 connections to a private address; a
  non-public literal refused; no token refused; the proxy answers a `CONNECT` only with a tunnel and never with TLS of its own;
  the port closed after `close()` and when `close()` follows an error [FR-008 to FR-011, SC-003, contracts/egress.md]
- [X] T006 Spike, before T007 to T009 are built: a throwaway script in the job's temp folder (not committed) launches Chromium
  with Playwright's `proxy` through the T005 proxy and logs `response.serverAddr()` for an `http:` and an `https:` page of the
  demo store. Record the answer in `ledger.md`. If the proxy's address is reported for both, T009 uses it (research 6);
  otherwise T009 detects a bypass from the proxy's connection log (a response whose request never reached the proxy) [A1]
  (after T005)
- [ ] T007 `browser/session.ts` and `research/visit.ts`: a research session launches with Playwright's `proxy` (`server`,
  token), `--proxy-bypass-list=<-loopback>` and `--force-webrtc-ip-handling-policy=disable_non_proxied_udp`; the visit starts
  the egress point before the session and before the first robots request, and closes it in its `finally`; `egress_unavailable`
  added to the visit's refusals and its message, en and ar. No option in `ResearchOptions`, the command or the tool server can
  skip the egress point [FR-008, FR-011, research 5] (after T005)
- [ ] T008 `research/robots.ts` (and `explore/robots.ts` only through an injected fetch): a research visit's robots requests use
  a fetch over `node:https`/`node:http` whose `lookup` returns the egress point's pinned answer from `dial`; the explorer's own
  fetch is unchanged [FR-008, research 4] (after T005)
- [ ] T009 `research/visit.ts`: in a research visit the response check follows T006's answer (the egress point's address only,
  or the proxy's log), and counts every other answer as `bypassed` [FR-012, FR-013, research 6] (after T006, T007)
- [ ] T010 The research harness in `tests/e2e/helpers.ts`: the fixture resolver and a dial map (the fixture's public-looking
  address to `127.0.0.1:<port>`) passed to the egress point, no `--host-resolver-rules` for a research visit; the response check
  of T009. Spec 009's research e2e tests stay green on it [research 6, 7] (after T007 to T009)

## Phase 3: US1, a catalogue page that loads its products by POST is read (P1)

**Goal**: the page's own read `POST`s go out; every other one is refused and counted. **Independent test**: the foreign site's
`/category/post` page shows its products only with the feature.

- [ ] T011 [P] [US1] The foreign site in `fixtures/demo-store/src/foreign.ts`: `/category/post` (products only through a
  GraphQL query on `/graphql` that selects `rating`, `review_count` and sorts with `orderBy`), `/search/post` (products only
  through an Algolia-shaped `POST` sent as a form content type to a fixture vendor host under `algolia.net` that the harness
  resolves, and a Typesense `/multi_search`); `/redirect/post` (an allowed GraphQL endpoint that answers 307 to another path,
  and one that answers 303 to a page); a refusals page whose script sends a cart `POST`, a newsletter `POST`, a GraphQL
  mutation, an `addToCart` root field, a mixed document, a persisted query by hash, a 17 KiB body, a binary body, an unlisted
  content type, a `POST` to a path robots closes, and 21 reads. The endpoints answer and the request log records method and
  path. Fixture test in `fixtures/demo-store/tests/foreign-posts.test.ts`; the store without `foreign` serves none [FR-019]
- [ ] T012 [US1] e2e first, `tests/e2e/research-reads.test.ts`: the map of `/category/post` and `/search/post` holds their
  products and kinds; with `--no-read-posts` it holds none; the request log shows no `PUT`, `PATCH`, `DELETE` and no `POST` but
  the allowed reads; each refusal case counted under its reason; on `/redirect/post` the repeated `POST` of the 307 is judged
  again (allowed only if the new path matches an entry) and the 303's follow-up goes out only as a checked `GET` [SC-001,
  SC-002, spec edge case "answered with a redirect"] (after T010, T011)
- [ ] T013 [US1] `research/filter.ts`: the read decision of contracts/read-list.md, in its order (switch, caps, content type and
  body, action words, entry, robots of the host for the path through the keeper, public address); counts `read_cap` and
  `body_unreadable` beside `not_get` and `not_public`; per page `read_posts` records `{host, folded path, entry}` (at most 50,
  then a count), drained with the own calls; options `readPosts: {allowed, perPage, perVisit}`. The guard returns only a
  verdict and never sends, repeats or changes a request (a unit case proves the request object is untouched). Unit cases in
  `packages/checks/tests/research-filter-reads.test.ts` [FR-001 to FR-006, FR-003] (after T003, T004)
- [ ] T014 [US1] `research/visit.ts`: pass the robots keeper and the options to the guard, keep the per-page records with the
  page's own calls; T012 passes [FR-005, FR-014] (after T013)

## Phase 4: US2, every connection goes to an address checked when it is made (P1)

**Goal**: one egress point for the browser and the robots requests; nothing leaves another way. **Independent test**: a
rebinding resolver reaches no private address through either.

- [ ] T015 [US2] e2e first, `tests/e2e/research-egress.test.ts`: the four rebinding patterns through a whole visit, 3 tries each
  for the browser and for the robots request (the 100 tries are T005's, at the dial; SC-003), `not_public` counted, the fixture's
  private listener receives nothing; a page that reaches a direct address through a test-only host rule is `bypassed`; a page
  that opens an `RTCPeerConnection` to a fixture STUN listener on UDP, which must receive nothing (if a headless Chromium cannot
  start the attempt at all, the test asserts the launch flag instead, and `ledger.md` names the gap); an egress point that
  cannot start ends the visit with `egress_unavailable` before any request; the port is closed after a normal end, a budget end,
  an error and an abort [SC-003, FR-011, FR-012] (after T010)
- [ ] T016 [US2] Timing in `tests/e2e/research-egress-time.test.ts`: the same visit of the foreign site with and without the
  egress point, at most 15% slower, median of 5. The "without" run uses a seam that exists only in the visit's test
  dependencies (`deps`), never in `ResearchOptions`, the command or the tool server; T026 proves it cannot be reached from
  them [SC-005, D1] (after T010)

## Phase 5: US3, the report says what was let through (P2)

**Goal**: the reads, the refusals and the egress line, in every output; old files load. **Independent test**: the foreign
site's report shows them; the 0.4.0 file opens.

- [ ] T017 [P] [US3] `research/schema.ts`: the optional additions of data-model.md (`read_posts` at the top and per page,
  `read_posts_more`, `refused_requests.read_cap`, `body_unreadable`, `bypassed`, `egress`); test in
  `packages/checks/tests/research-schema-reads.test.ts` that the 0.4.0 fixture of T002 loads and a new file round-trips [FR-017,
  SC-006]
- [ ] T018 [US3] `research/report.ts` and `research/text.ts`: per page "Read requests (POST)" with host, path and the entry's
  label, "none", "and N more"; the totals with each refusal's label en and ar (contracts/cli-and-report.md); the egress line; the
  terminal and agent summaries; no body or value anywhere. Golden-style tests in
  `packages/checks/tests/research-report-reads.test.ts` [FR-014 to FR-016, FR-018] (after T017)
- [ ] T019 [US3] e2e in `tests/e2e/research-reads.test.ts` (extends T012): the report's counts equal the fixture log's on every
  case; a visit with none says "no read POST was sent" [SC-004] (after T014, T018)

## Phase 6: The command and the tool (US1, US3)

- [ ] T020 [P] [US1] `cli/research.ts`: `--no-read-posts`, `--read-posts <n>` (per page, 0 to 20) and
  `--read-posts-per-visit <n>` (0 to 200); a value above the default is `invalid_options`; 0 in either is `--no-read-posts`; the
  first message's line, en and ar; tests in `packages/checks/tests/cli-research-reads.test.ts` [FR-006, FR-007,
  contracts/cli-and-report.md]
- [ ] T021 [P] [US1] `mcp/tools.ts`: `meyar_research` gains `read_posts?: boolean`, `read_posts_per_page?: 0..20` and
  `read_posts_per_visit?: 0..200`; no field can widen the list or skip the egress point; the tool-list test updated in
  `packages/checks/tests/mcp-tools.test.ts` [FR-007, Principle IV]

## Phase 7: Docs, agent surfaces, the one gate and the one landing

- [ ] T022 [P] `docs/research.md`: "What a visit may send" (the entries by name, what each accepts, the content types, the
  caps, the off switch, where the action words are looked for, that the list describes a request's shape and not what a site
  does), the egress point and its two layers; "Known limits" drops the DNS window and the `POST` catalogue and adds the
  remaining ones (research.md 10) [FR-021]
- [ ] T023 [P] `plugins/meyar/skills/research/SKILL.md`, `agents/chatgpt.md` (under 8000 characters), `agents/claude-project.md`,
  the tool's description in `mcp/tools.ts`: the same in their words; the agent-surfaces test green [FR-021]
- [ ] T024 [P] `CHANGELOG.md` `## Unreleased`: what a visit may now send, the egress point, the off switch, and that a research
  file of this version may not load in 0.4.0 [FR-017]
- [ ] T025 FR-022 check: every run, explore and order-test e2e is green with nothing changed in their seams; a test in
  `packages/checks/tests/research-only.test.ts` that a run's and an exploration's sessions get no proxy and no body-reading guard
- [ ] T026 D1 check in `packages/checks/tests/research-egress-reach.test.ts`: the parsed command line, `ResearchOptions` and the
  `meyar_research` input schema hold no field that skips or replaces the egress point, and a visit built from each starts one
- [ ] T027 The one gate: `npm run release:check` in a clean checkout (a real `npm ci`), exit code recorded in `ledger.md` with the
  counts; CI on the branch read job by job (`npm run ci:status -- <sha>`); fixes in one follow-up round
- [ ] T028 The one landing: fast-forward `main` to the branch, `git ls-remote` equals HEAD, CI on `main` green; recorded in
  `ledger.md`. No release in this spec unless the owner asks for one

## Phase 8: The owner's list

- [ ] T029 OWNER (SC-007): one research visit of a public store that loads its catalogue by `POST`; record in `ledger.md` which page
  now shows its products and which list entry it used
- [ ] T030 OWNER: the choices of T001 the owner may overrule (the entries, the content types, the caps, the action-word rule, the
  off switch)
- [ ] T031 OWNER: a native reader reads the new Arabic lines (the first message, the report's labels, the refusal reasons)

## Dependencies

- Phase 2 blocks every story: T003 and T004 before T013; T005 before T006 to T008; T006 and T007 before T009; T010 last.
- US1 (Phase 3) needs T003, T004 and T010. US2 (Phase 4) needs T010 only. US3 (Phase 5) needs US1's records (T014) for T019.
- Phase 6 can start once T013 exists. Phase 7 comes last; T027 and T028 only when T001 to T026 are done.

## In parallel

- Phase 2: T003, T004 and T005 together; then T006, T007 and T008 together; then T009, then T010.
- US1 beside US2 once T010 is done: T011 and T013 beside T015 and T016. `research/visit.ts`: T014 is US1's only edit of it.
- Phase 6: T020 and T021 together. Phase 7: T022, T023 and T024 together.

## Implementation strategy

1. Phase 2: the read list, the egress point, and the visit running through it with spec 009's tests green.
2. US1 to its e2e (T012): the catalogue page is read, every write refused. That is the MVP.
3. US2's proofs, US3, the command and the tool, the docs.
4. One gate, one landing (the standing rule), then the owner's list.
