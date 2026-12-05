# Ledger: sell-ready v1

Proof results, exceptions, walk results and review notes. Newest notes at the bottom of each section.

## Current run

- **Scope** (owner, 2026-12-05): build and stop after T054, delegating to Z.AI GLM 5.3 Flash through
  OpenCode.
- **Implementer**: OpenCode 1.18.25, `zai-coding-plan/glm-5.3-flash` (the provider the owner's
  delegate lanes use).
- **Isolation**: runs in a throwaway `mcr.microsoft.com/playwright:v1.65.2-noble` container that sees
  only the repository, with git history, session notes and agent folders hidden, and only the Z.AI
  Coding Plan credential.
- **Roles**: the implementer edits the working tree; the orchestrator reviews, re-runs the checks on
  the host and commits. T001 and T008 are done by the orchestrator.

## Batches

| Batch | Tasks | State | Commit |
|---|---|---|---|
| 0 | T001 | done (orchestrator) | `8d35cfc` |
| 1 | T002–T006 | done, reviewed | see git log "build: workspace" |
| 2a | T008 | done (orchestrator) | see git log "sandbox" |
| 2b | T007, T009 | done, reviewed | `5e28277` |
| 3 | T010–T017 | done, reviewed, 3 fixes by the orchestrator | see git log "core types" |
| 4 | T018, T019, T020 | done, reviewed, fixes by the orchestrator | see git log "safety scope" |
| H4 | T053 (Haiku) | done, reviewed, 1 test corrected | see git log "command line parsing" |
| 4b | T021–T023 | done, reviewed, fixes by the orchestrator | see git log "request filter" |
| H7 | T024 (Haiku) | done, reviewed, fixes by the orchestrator | see git log "action gate" |
| H1 | T035–T037 (Haiku) | done, reviewed, format and image titles fixed | see git log "demo store" |
| H3 | T029–T031, T033 (Haiku) | done, reviewed, 1 type error and 1 test fixed | see git log "model prices" |
| H2 | T039–T041, T044, T045, T047–T049 (Haiku) | done, reviewed, fixes by the orchestrator | see git log "VAT check" |
| H5 | T034 (Haiku) | done, reviewed, 1 fix | see git log "model navigator" |
| H6 | T043, T046 (Haiku) | done, reviewed | see git log "wrong-vat" |

## Review notes

- **Batch 1**: every file read; typecheck, lint and test re-run on the host (Node 22.22) after
  `npm ci`. Lockfile resolves only from registry.npmjs.org. Non-MIT-family licences: `lightningcss`
  (MPL-2.0, development only, through vitest) and `fast-sha256` (Unlicense). The orchestrator added
  `license` and `engines` fields to the packages. TypeScript 7 needs `"types": ["node"]`.
- **T008 sandbox**: on this server the browser sandbox works only in the container, as `pwuser` with
  `docker/seccomp_profile.json`; it fails on the bare host and with Docker's default seccomp. No
  owner decision needed: run real scans on this server through the container.
- **Batch 2b**: proofs read line by line; checks re-run on the host (15 tests pass). The implementer
  had reformatted `docker/seccomp_profile.json` to satisfy lint; the orchestrator restored the
  upstream bytes and excluded the file from lint instead. The T008 commit had not been linted.
- **Order change**: T038 (harness) calls `scan`, which T051 builds, so it moves to the last batch
  with T042 and T050–T054.
- **Batch 3**: options, report model, rule schema, loader, verdict, errors, events, pack and registry
  read; checks re-run on the host (66 tests pass). Fixed by the orchestrator, each with a failing
  test first: a store address with a user name or password was accepted (it would have reached the
  report); a pack with no enabled rule loaded, and a scan would have said Ready having checked
  nothing; YAML aliases were not resolved. Left open: a warning event's `code` is free text, and a
  check module that throws is not caught by the registry (the scan runner, T051, must handle it).
- **Batch 4, first try** (T018–T024 in one brief): the model used its whole 32,000-token output
  limit on reasoning and changed nothing, while reporting success. Re-sent in three smaller briefs
  with the limit raised to 96,000.
- **Batch 4 (T018–T020)**: tests written first. Review choices kept: a word-initial و/ف is a phrase
  boundary; the bare salla.sa host allows only the home page; zid stores get no `www` form. Fixed by
  the orchestrator, each with a failing test first: common order wording was not refused («تأكيد
  طلبك», «أكمل الطلب», "place my order" and others); «لتأكيد الطلب», "Place-Order" and some invisible
  characters slipped past; «متابعة الشراء» was accepted as a checkout step button; any holder of the
  phase controller could take the paying capability; an extra checkout host given with port 80
  allowed every port. Not covered by word lists: pronoun suffixes («ادفعها») and look-alike letters
  from other alphabets; the payment latch and request filter are the layers behind them.
- **Second implementer** (owner, 2026-12-05): Claude Haiku 5.5 runs in parallel through the Claude
  Code command line, each run in a throwaway copy of the committed tree, with file tools only and no
  shell (this server lacks the sandbox packages the delegate relay needs). The orchestrator runs the
  checks and brings changes over.

- **Batch 4b (T021–T023)**: read and re-run on the host. Fixed by the orchestrator, tests first: the
  first request after the latch was judged before the latch had closed, so a form sent at that moment
  reached the store; a redirect from a frame the guard could not place was let through (now only
  frames seen attached below the main one are exempt); buttons that only go on to payment, express
  wallet buttons on product pages, gift cards, one-time codes and passwords latched the phase; shipping
  headings, single city fields and pages about payment methods counted as the checkout. The
  implementer also made a lint-only change to the CLI help text (output identical).
- **H7 (T024)**: moved from the third GLM brief to Haiku. Fixed by the orchestrator, tests first:
  contact placeholders could be typed outside the checkout (a newsletter box); card and password
  fields accepted typing; a checkout form with a password field could be submitted. Kept: in checkout,
  links and non-continue buttons are refused.
- **H3**: the price table was checked against the pricing page by the orchestrator before the brief.
  The scan options do not restrict the model name; the budget meter refuses an unknown one.
- **H2**: fixed by the orchestrator, tests first: invisible characters written literally in source,
  "إجمالي" without the article was not read as a total, "VAT included" lines were not believed, and a
  total pointed at as the VAT line could fail a store. The VAT number is searched only in observed
  elements (revisit with T099); report fonts are not bundled.
- **H5**: a reply with no content would have put an empty turn into the history. A reply cut at
  `max_tokens` ends the mission as `outcome_unclear`, not `exhausted` (the interface has no such
  answer). Library error text is dropped until `debug.log` exists (T079).
- **H6**: wrong-VAT shows on checkout and payment pages, not the cart. Mission turn caps (12, 8, 12)
  are the implementer's choice.
- **Real stores, before any scan of one** (constitution: not before the Phase 4 traps): gateway frame
  matching latches on any frame of a listed gateway, including hidden or promotional ones (Stripe,
  Tabby, Tamara), and the gateway domain list is unverified for regional domains.
- **Flaky**: browser proof E6 failed once with `net::ERR_NETWORK_CHANGED` while a delegate container
  was starting; it passed on re-run.

## Proof results

- **T007** (`tests/e2e/proofs/browser-assumptions.test.ts`, 2026-12-05): E1–E6 and the WebSocket
  probes all behave as recorded in the research evidence table, on Chromium 159.0.8154.6 (headless
  shell revision 1255). Details and implementation notes in `research.md`, evidence section.
- **T009** (`packages/engine/tests/zod-helper.test.ts`, 2026-12-05): `zodOutputFormat` from
  `@anthropic-ai/sdk/helpers/zod` 1.17.0 accepts a top-level `zod` 4.6.7 schema and builds a
  `json_schema` output format; `parse` validates model content locally. No request sent and no
  `z.toJSONSchema` replacement needed. The "to confirm" item of R3 is settled.

## Needs the owner's eyes

- Commits use this machine's git identity. Check it is the address you want in a public history before
  the repository is pushed (T169).
