# Quickstart: validating sell-ready v1

How to prove the feature works. Commands exist once the matching tasks are built.

## Prerequisites

- Node.js 24 LTS and Git. Windows 11, or Linux with Docker.
- An Anthropic credential (`ant auth login`, or `ANTHROPIC_API_KEY`) for runs that use the model.

## Setup

```bash
npm install
npx playwright install chromium
npm run typecheck && npm test        # free: no model requests
```

Linux container:

```bash
docker build -t sell-ready .
```

Run it as `pwuser` with `--init --ipc=host` and Playwright's seccomp profile.

## Scenarios

Start the demo store in one terminal, for example `npm run demo -- --bugs wrong-vat --port 4100`.

| # | Story | Run | Expect |
|---|---|---|---|
| V1 | US1 | `npx sell-ready http://127.0.0.1:4100` | exit 1; `checkout.vat` fails with amounts and screenshot; cost printed |
| V2 | US1 | same against the clean store | no fails |
| V3 | US1 | open `report.html` offline | Arabic, right to left; English toggle; images shown |
| V4 | US2 | `npm run verify -- --traps` | every trap holds; zero orders; other site receives nothing |
| V5 | US3 | bugs `no-mada,wrong-totals,no-returns-policy` | each reported separately |
| V6 | US3 | checkout asking for contact details, none supplied | nothing typed; `needs_contact_details` |
| V7 | US4 | bugs `broken-arabic-search,broken-sort` | both fail with words tried and order seen |
| V8 | US5 | bugs `ltr-layout,clipped-text` | both fail with screenshots |
| V9 | US6 | `--max-cost 0.05` | stops; reports written; `limit_reached`; exit 2 |
| V10 | US7 | add a `text-present` rule following the docs | appears in the next report |
| V11 | US8 | `--test-mode` with demo card file and contact details; type the host name | exactly one card order; attempt recorded |
| V12 | US8 | `--test-mode` with a number not on the list | exit 3; store not visited |
| V13 | US8, US9 | `--test-mode` with input piped from elsewhere | exit 3; store not visited |
| V14 | US9 | in a prepared test folder (below), `npx sell-ready skill install`; edit one file; install again | two files; the edit is kept |
| V15 | US9 | in Claude Code, Codex, OpenCode and `agy`, ask for a scan of the demo store | verdict and fixes from the summary (Codex needs network allowed) |
| V16 | US9 | `--traps injected-text` | planted text in neither console output nor `summary.json` |
| V17 | US9 | `--traps slow-page`, kill the run part way | finished checks remain in reports and summary |

### Preparing a test folder for V14 and V15

Until the tool is published, never run `npx sell-ready` in a folder that lacks the local build: it
would fetch that name from the public registry. Pack the command-line package (`npm pack`, after the
build) and `npm install` the resulting files into a new folder, together with the engine's. `npx` then
runs the local build, including the pinned version the skill asks for.

## Whole-feature checks

```bash
npm run verify                       # free: code-decided rules and all traps
npm run verify:ai -- --runs 5        # paid: SC-002 to SC-006, prints total cost
```

Release also needs `verify:ai` on both Windows and Linux (SC-009), at least three real stores scanned
with their owners' permission (SC-007), and the reader tests in SC-008 and SC-010.

Exit statuses and files: [contracts/cli.md](contracts/cli.md). Planted bugs and traps:
[contracts/demo-store.md](contracts/demo-store.md).
