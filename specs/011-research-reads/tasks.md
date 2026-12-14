# Tasks: Research reads, a narrow read-only POST and an egress proxy for research mode

**Input**: Design documents from `/specs/011-research-reads/`: plan.md, spec.md, research.md, data-model.md, contracts/
(`read-list.md`, `egress.md`, `cli-and-report.md`), quickstart.md.

**Branch**: `011-research-reads`. Constitution **14.0.0** is applied on it (G1 passed on 2026-12-14).

**Tests**: Included. Principle VII asks for a trap for each limit, and the spec names its proofs (SC-001 to SC-007). A test is
written first and must fail before its code is written.

**Standing rule**: until every agent task is done there is no full gate, no merge to `main` and no release. Exceptions are named
in `ledger.md`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run beside its neighbours (other files, nothing unfinished needed within its phase).
- Paths that start with a folder of `packages/checks/src/`, such as `research/` or `cli/`, are under it. All others are from the
  root. In brackets: the requirements a task answers, then what it depends on.

## Phase 1: Setup

- [ ] T001 Create `specs/011-research-reads/ledger.md`: the owner's answers (A, A, A) and G1 (14.0.0, 2026-12-14), the choices
  the plan made that the owner may overrule (the list's first entries, 16 KiB, 20 per page, 200 per visit, a query reading
  `cart` refused, `--no-read-posts` as an addition of this spec), and a table for exceptions to the standing rule
- [ ] T002 [P] Keep a 0.4.0 research file as a fixture: copy one research file written by 0.4.0 from the test fixtures (or
  write one with the 0.4.0 schema) to `packages/checks/tests/fixtures/research-0-4-0/research.json`, read by T031 [SC-006]

## Phase 2: Foundation (blocks every story)

- [ ] T003 `safety/request-filter.ts`: `GuardedRequest` gains optional `body: string | null` and `contentType: string | null`,
  read from Playwright's `Request` (`postData()` as text, null when absent or binary; `headerValue("content-type")`) only for a
  method other than `GET` and `HEAD`, before the guard is asked; also for the CDP `PausedRequest` path. Other guards ignore them.
  Test in `packages/checks/tests/request-filter-body.test.ts`: a guard receives the body and type of a `POST`, none for a `GET`
  [FR-001, research 1]
- [ ] T004 [P] `research/read-list.ts` with `packages/checks/tests/research-read-list.test.ts` written first: the entries of
  research.md 2 as data (`id`, `label` en/ar, `hosts`, `paths`, `body`); the action words in English and Arabic; a GraphQL
  check that parses each document (a small reader for the operation keywords, braces, strings and comments: no new
  dependency) and accepts only `query` operations or the shorthand, refuses `mutation`, `subscription`, a persisted query by
  hash only, more than 200 fields or depth over 15; `matchRead({host, ownSite, path, body}) → {entry} | {refused: reason}`.
  Cases: each entry's read accepted; each action word in address and in body refused (en and ar); a query reading `cart`
  refused; a mixed document refused; a body of 16 KiB + 1 refused as `body_unreadable` [FR-002, FR-004, contracts/read-list.md]
- [ ] T005 [P] `research/egress.ts` with `packages/checks/tests/research-egress.test.ts` written first: a per-visit HTTP proxy
  on `127.0.0.1` port 0, `CONNECT` and absolute-form `http:` requests, a random token required in `Proxy-Authorization`
  (407 without it); one `dial(host, port)` that resolves once per host, checks every answer with the policy, pins them, and
  connects to a pinned address through an injectable `connect` (default `net.connect`); IP literals checked, never resolved;
  a log of host, port, address or refusal; `close()`. Cases: the four rebinding patterns of research.md 7, 100 tries each, 0
  connections to a private address; a non-public literal refused; no token refused; the port closed after `close()` and when
  `close()` follows an error [FR-008, FR-009, FR-011, contracts/egress.md]
- [ ] T006 The research harness in `tests/e2e/helpers.ts`: the fixture resolver and a dial map (the fixture's public-looking
  address to `127.0.0.1:<port>`) passed to the egress point, no `--host-resolver-rules` for a research visit; `checkResponse`
  accepts the egress point's address. Spec 009's research e2e tests stay green on it, with the egress point in place
  [research 6, 7] (after T005)

## Phase 3: US1, a catalogue page that loads its products by POST is read (P1)

**Goal**: the page's own read `POST`s go out; every other one is refused and counted. **Independent test**: the foreign site's
`/category/post` page shows its products only with the feature.

- [ ] T007 [P] [US1] The foreign site in `fixtures/demo-store/src/foreign.ts`: `/category/post` (products only through a
  GraphQL query on `/graphql`), `/search/post` (products only through an Algolia-shaped `POST` to a fixture vendor host mapped
  by the harness, and a Typesense `/multi_search`); a refusals page whose script sends a cart `POST`, a newsletter `POST`, a
  GraphQL mutation, a mixed document, a persisted query by hash, a 17 KiB body, a binary body, a query reading `cart`, a `POST`
  to a path robots closes, and 21 reads; the endpoints answer and the request log records method and path. Fixture test in
  `fixtures/demo-store/tests/foreign-posts.test.ts`; the store without `foreign` serves none [FR-019]
- [ ] T008 [US1] e2e first, `tests/e2e/research-reads.test.ts`: the map of `/category/post` and `/search/post` holds their
  products and kinds; with `--no-read-posts` it holds none; the request log shows no `PUT`, `PATCH`, `DELETE` and no `POST`
  but the allowed reads; each refusal case counted under its reason [SC-001, SC-002] (after T006, T007)
- [ ] T009 [US1] `research/filter.ts`: the read decision of contracts/read-list.md, in its order (switch, caps, body, action
  words, entry, robots of the host for the path through the keeper, public address); counts `read_cap` and `body_unreadable`
  beside `not_get` and `not_public`; per page `read_posts` records `{host, folded path, entry}` (at most 50, then a count),
  drained with the own calls; options `readPosts: {allowed, perPage, perVisit}`. Unit cases in
  `packages/checks/tests/research-filter-reads.test.ts` [FR-001 to FR-006] (after T003, T004)
- [ ] T010 [US1] `research/visit.ts`: pass the robots keeper and the options to the guard, keep the per-page records with the
  page's own calls; T008 passes [FR-005, FR-014] (after T009)

## Phase 4: US2, every connection goes to an address checked when it is made (P1)

**Goal**: one egress point for the browser and the robots requests; nothing leaves another way. **Independent test**: a
rebinding resolver reaches no private address through either.

- [ ] T011 [US2] e2e first, `tests/e2e/research-egress.test.ts`: the four rebinding patterns through a whole visit, 100 tries
  each for the browser and for the robots request (`not_public` counted, the fixture's private listener receives nothing); a
  page that reaches a direct address through a test-only host rule is `bypassed`; an egress point that cannot start ends the
  visit with `egress_unavailable` before any request; the port is closed after a normal end, a budget end, an error and an abort
  [SC-003, FR-011, FR-012] (after T006)
- [ ] T012 [US2] `browser/session.ts` and `research/visit.ts`: a research session launches with Playwright's `proxy`
  (`server`, token), `--proxy-bypass-list=<-loopback>` and `--force-webrtc-ip-handling-policy=disable_non_proxied_udp`; the
  visit starts the egress point before the session and before the first robots request, and closes it in its `finally`;
  `egress_unavailable` added to the visit's refusals and its message, en and ar [FR-008, FR-011, research 5] (after T005)
- [ ] T013 [US2] `research/robots.ts` (and `explore/robots.ts` only through an injected fetch): a research visit's robots
  requests use a fetch over `node:https`/`node:http` whose `lookup` returns the egress point's pinned answer from `dial`; the
  explorer's own fetch is unchanged [FR-008, research 4] (after T005)
- [ ] T014 [US2] `research/visit.ts`: in a research visit `checkResponse` accepts only the egress point's address and port and
  counts every other answer as `bypassed`; T011 passes [FR-012, FR-013, research 6] (after T012, T013)
- [ ] T015 [US2] Timing in `tests/e2e/research-egress-time.test.ts`: the same visit of the foreign site with and without the
  egress point (a test-only seam), at most 15% slower, median of 5 [SC-005] (after T014)

## Phase 5: US3, the report says what was let through (P2)

**Goal**: the reads, the refusals and the egress line, in every output; old files load. **Independent test**: the foreign
site's report shows them; the 0.4.0 file opens.

- [ ] T016 [P] [US3] `research/schema.ts`: the optional additions of data-model.md (`read_posts` at the top and per page,
  `read_posts_more`, `refused_requests.read_cap`, `body_unreadable`, `bypassed`, `egress`); test in
  `packages/checks/tests/research-schema-reads.test.ts` that the 0.4.0 fixture of T002 loads and a new file round-trips [FR-017,
  SC-006]
- [ ] T017 [US3] `research/report.ts` and `research/text.ts`: per page "Read requests (POST)" with host, path and the entry's
  label, "none", "and N more"; the totals with each refusal's label en and ar (contracts/cli-and-report.md); the egress line; the
  terminal and agent summaries; no body or value anywhere. Golden-style tests in
  `packages/checks/tests/research-report-reads.test.ts` [FR-014 to FR-016, FR-018] (after T016)
- [ ] T018 [US3] e2e in `tests/e2e/research-reads.test.ts` (extends T008): the report's counts equal the fixture log's on every
  case; a visit with none says "no read POST was sent" [SC-004] (after T010, T017)

## Phase 6: The command and the tool (US1, US3)

- [ ] T019 [P] [US1] `cli/research.ts`: `--no-read-posts`, `--read-posts <n>` (0 to 20; above is `invalid_options`); the first
  message's line, en and ar; tests in `packages/checks/tests/cli-research-reads.test.ts` [FR-006, FR-007, contracts/cli-and-report.md]
- [ ] T020 [P] [US1] `mcp/tools.ts`: `meyar_research` gains `read_posts?: boolean` and `read_posts_per_page?: 0..20`; no field
  can widen the list; the tool-list test updated in `packages/checks/tests/mcp-tools.test.ts` [FR-007, Principle IV]

## Phase 7: Docs, agent surfaces, the one gate and the one landing

- [ ] T021 [P] `docs/research.md`: "What a visit may send" (the entries by name, what each accepts, the caps, the off switch,
  that the list describes a request's shape and not what a site does), the egress point and its two layers; "Known limits"
  drops the DNS window and the `POST` catalogue and adds the remaining ones (research.md 10) [FR-021]
- [ ] T022 [P] `plugins/meyar/skills/research/SKILL.md`, `agents/chatgpt.md` (under 8000 characters), `agents/claude-project.md`,
  the tool's description in `mcp/tools.ts`: the same in their words; the agent-surfaces test green [FR-021]
- [ ] T023 [P] `CHANGELOG.md` `## Unreleased`: what a visit may now send, the egress point, the off switch, and that a research
  file of this version may not load in 0.4.0 [FR-017]
- [ ] T024 FR-022 check: every run, explore and order-test e2e is green with nothing changed in their seams; a test in
  `packages/checks/tests/research-only.test.ts` that a run's and an exploration's sessions get no proxy and no body-reading guard
- [ ] T025 The one gate: `npm run release:check` in a clean checkout (a real `npm ci`), exit code recorded in `ledger.md` with the
  counts; CI on the branch read job by job (`npm run ci:status -- <sha>`); fixes in one follow-up round
- [ ] T026 The one landing: fast-forward `main` to the branch, `git ls-remote` equals HEAD, CI on `main` green; recorded in
  `ledger.md`. No release in this spec unless the owner asks for one

## Phase 8: The owner's list

- [ ] T027 OWNER (SC-007): one research visit of a public store that loads its catalogue by `POST`; record in `ledger.md` which page
  now shows its products and which list entry it used
- [ ] T028 OWNER: the choices of T001 the owner may overrule (the entries, the caps, the `cart` field rule, the off switch)
- [ ] T029 OWNER: a native reader reads the new Arabic lines (the first message, the report's labels, the refusal reasons)

## Dependencies

- Phase 2 blocks every story: T003 and T004 before T009; T005 before T006, T012, T013.
- US1 (Phase 3) needs T003, T004, T006. US2 (Phase 4) needs T005, T006. US3 (Phase 5) needs US1's records (T010) for T018.
- Phase 6 can start once T009 exists. Phase 7 comes last; T025 and T026 only when T001 to T024 are done.

## In parallel

- Phase 2: T004 and T005 (different files), then T003; T006 after T005.
- US1: T007 beside T009.
- US2 and US1 after Phase 2: T012 and T013 beside T009 and T010 (different files except `visit.ts`: T010 before T012 edits it).
- Phase 7: T021, T022, T023 together.

## Implementation strategy

1. Phase 2, then US1 to its e2e (T008): the catalogue page is read, every write refused. That is the MVP.
2. US2: the egress point in the visit; spec 009's tests and T011 green.
3. US3, the command and the tool, the docs.
4. One gate, one landing (the standing rule), then the owner's list.
