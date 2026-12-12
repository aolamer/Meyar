# Implementation Plan: Research mode

**Branch**: `009-research-mode` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/009-research-mode/spec.md`

## Summary

A read-only visit to a public site the user does not own, for UX research. `meyar research <address>` opens the site's public
pages by following its own links, within a small page and time budget, presses and types nothing, sends nothing but page loads
that cannot change the site, and writes a journey map: the pages, their kinds, the paths, the link steps to each kind, the
walls met, the tracking and consent notices by name, and no verdict. With the optional AI layer on and a model named,
advisory user stories are written from the pictures, which are deleted at the end unless the user asks to keep them. The
visit is allowed by constitution 10.0.0 (applied 2026-12-11) and by a confirmation that only a person can give, in a
terminal, once per site, remembered outside every project.

The approach is to reuse the explorer's crawl, classifier, recorders and wall detection through a new `research/` folder, and to
tighten them: a public-address policy on every request, a request filter that refuses everything that is not a read, a robots
rule with no exceptions, a keyed and expiring confirmation, and a report whose schema has no place for a verdict. The decisions
and their rejected alternatives are in [research.md](research.md).

## Technical Context

**Language/Version**: TypeScript on Node.js 22.12 or later, ESM (as the package).

**Primary Dependencies**: Playwright (the browser, already a dependency), `tldts` (the public suffix list, already used by
`safety/scope.ts`), `zod` and `yaml` (as everywhere). **No new dependency**: the address ranges, the HMAC and the prompt use
Node's own `node:net`, `node:dns`, `node:crypto` and `node:readline`.

**Storage**: Files. A visit folder under `meyar-research/` (the record, the report, the path record, pictures while they live);
a user-level state file and key for confirmations, outside every project. No database.

**Testing**: vitest. Unit tests for the policy, the confirmation, the reach count and the schema; component tests with a fake
surface and a fake DNS; end-to-end tests on the demo store served as a fixture host through a test-only seam; the stand-in
model of `tests/support/fake-model.ts` for stories. No test visits a real site.

**Target Platform**: Windows and Linux, as the rest; macOS works where Node does. The prompt needs a terminal; where a CI leg
has none, a pseudo-terminal or the injected prompt seam is used.

**Project Type**: A library with a CLI, an MCP server, skills and a plugin, in one package (`packages/checks`), as the
other features.

**Performance Goals**: A visit of 25 pages whose pages answer in under 2 seconds, in under 5 minutes (SC-001), with the 2-second pause
accounting for under a minute of it.

**Constraints**: 25 pages and 6 minutes by default, 60 and 15 at most; a pause of at least 1 second, 2 by default; one page at a
time; no concurrency; the visit refuses, and does not clamp, a value above a ceiling.

**Scale/Scope**: One site per visit, up to 60 pages, a report of a few hundred KB without pictures.

## Constitution Check

*GATE: must pass before Phase 0 research; re-checked after Phase 1 design.* Constitution 10.0.0.

| Principle | Check | Result |
|---|---|---|
| **I. Never Buy by Accident** | A visit never presses, types or submits (research.md 4) and refuses every non-read request (3). It has no journey verbs and loads no journeys. When unclear whether a request could change the site it is refused, which is the principle's own rule. | Pass |
| **II. Stay in Bounds and Protect People** | This is the clause 10.0.0 added. Public pages only; every address and host checked public, on every request and redirect (2); the confirmation only a person can give, outside the project (7); robots with no exception, the start included (6); walls stop a page (5); pace and budgets (14); no disguise, no stored cookies (3); tracking blocked as always; the label on every statement (report contract). Reports of a third party are not committed: the folder ignores itself (9). Page text is untrusted: a title and a few labels, escaped (report contract), and only a trimmed outline reaches an agent. | Pass |
| **III. Report Only What Was Observed** | The report states the profile (or `null`) and that it is not legal advice. There are no checks, so no five results; the schema forbids a verdict. Everything is something the visit opened; a kind not reached says "not reached by following links" and never "absent" (10). The AI stories are advisory text shown apart, labelled as an opinion, and change nothing else (11). | Pass |
| **IV. Code Decides; an Agent Only Maps** | The engine makes no AI request. An agent can drive the tools and cannot confirm, approve or press (13). The stories step is the optional AI layer: off by default, started by the developer's own command, pictures only, a model the developer named. **One gap**: the layer's rules say it works on files "a run or an exploration" wrote, and a research visit is neither. See gate G1. | Pass, with G1 |
| **V. One Engine, Rules as Data** | The visit lives in the library (`research/`); the CLI, the MCP server and the skill call it (13). Page kinds come from the pack's `explore.yaml` words. An invalid pack stops a visit before any request. | Pass |
| **VI. Bounded Time** | A time cap and a page cap with defaults and ceilings (14); a visit that reaches either still writes its report and says it ended on the budget. | Pass |
| **VII. Proven on the Demo Store** | Every limit gets a trap on the demo store served as a fixture host: loopback and private addresses, a login page, a bot wall, a robots file that closes, a robots file that errors, a page `POST`, an off-domain link, a shared-platform pair, a cookie banner, a hostile story. No test visits a real site. A research rule has no planted bug because it has no rules. | Pass |
| **Technology and platform** | TypeScript on Node, Playwright, no new dependency, no SDK; the model is reached by the existing client. Windows and Linux give the same results (quickstart 10). | Pass |

### Gates that must be met before the work they guard

- **G1, before the stories task**: a PATCH clarification of the constitution (10.0.1), as 8.0.1 did for explorations: in the
  AI-layer bullets of Principles II and IV, "a run or an exploration" becomes "a run, an exploration or a research visit". It
  changes no meaning beyond naming the third thing the layer may read. It needs the owner's approval; until then the
  stories task does not start. The rest of the feature does not depend on it.
- **G2, before the first real visit**: the Arabic wording of the label, the confirmation statement and the refusals read by a
  native reader (the README already asks this of all Arabic wording).

## Project Structure

### Documentation (this feature)

```text
specs/009-research-mode/
├── spec.md
├── plan.md                  # this file
├── research.md              # the decisions and what was rejected
├── data-model.md            # entities, fields, the folder layout
├── quickstart.md            # the runnable scenarios
├── contracts/
│   ├── cli.md               # meyar research and meyar research confirm
│   ├── report.md            # research.json, research-stories.json, research.html
│   └── agent-surfaces.md    # two MCP tools, the skill, paste mode
├── checklists/requirements.md
└── tasks.md                 # /speckit-tasks, not made here
```

### Source code (repository root)

```text
packages/checks/src/
├── research/                       # NEW: the visit
│   ├── visit.ts                    #   runResearch: the whole visit, calls lookAround with the guards
│   ├── address-policy.ts           #   PublicAddressPolicy: ranges, names, DNS, the serverAddr check
│   ├── filter.ts                   #   the research request filter: public-only, reads only, tracking blocked
│   ├── robots.ts                   #   strict robots use per host (no start-page exception, unreadable closes)
│   ├── confirmation.ts             #   the user-level record, the key, the HMAC, the lapse, the prompt
│   ├── reach.ts                    #   steps from the start page to each kind
│   ├── pictures.ts                 #   keep or delete, on every way a visit ends
│   ├── report.ts                   #   research.json (strict schema), research.html (ar and en)
│   ├── folder.ts                   #   the visit folder, the self-ignoring .gitignore
│   └── text.ts                     #   messages and the label, ar and en
├── ai/stories.ts                   # NEW: the stories step (pattern of ai/choose.ts); after gate G1
├── explore/look.ts                 # CHANGED: lookAround takes a small guards object; the explorer passes today's behaviour
├── cli/args.ts, cli/main.ts        # CHANGED: the research command and its confirm form
├── mcp/tools.ts, mcp/policy.ts     # CHANGED: meyar_research, meyar_research_report (sixteen tools)
└── profile.ts, config/init.ts      # CHANGED: the words for mode research point to meyar research

packages/checks/tests/
├── research-address-policy.test.ts         # ranges, names, DNS, redirects (no browser)
├── research-confirmation.test.ts           # HMAC, lapse, host, key, terminal only
├── research-filter.test.ts                 # reads only, public only, tracking blocked
├── research-robots.test.ts                 # strict rules, per host, unreadable
├── research-reach.test.ts                  # steps and "not reached"
├── research-no-press.test.ts               # the fake surface sees only open, read, outline, photograph
├── research-no-verdict.test.ts             # the schema has no place for a verdict
├── research-pictures.test.ts               # deleted on every way out, kept on request
├── research-stories.test.ts                # the stand-in model, the hostile one, the agent route
├── research-agent-surfaces.test.ts         # the tools refuse without a confirmation and have no confirm input
(the end-to-end tests are in the repository's tests/e2e/research*.test.ts)

fixtures/demo-store/                # CHANGED: traps for a foreign site (login, bot wall, robots files, POST on load, links to other hosts)
plugins/meyar/skills/research/      # NEW skill
agents/*.md, mcpb/manifest.json     # CHANGED: the surfaces, the count of sixteen
docs/research.md                    # NEW: what it does, what it never does, the user's duty
README.md, CHANGELOG.md, CONTRIBUTING.md, .gitignore   # CHANGED
```

**Structure decision**: One new folder in the one package, as spec 007 did for the explorer and spec 008 for signals, so the
engine rule (Principle V) holds. The explorer's `lookAround` takes a guards object so that research mode narrows the crawl
without a branch inside the explorer's own run.

## Decisions, at a glance

| # | Decision | Section |
|---|---|---|
| D1 | Reuse the explorer's crawl with a guards object; do not fork or flag it | research.md 1 |
| D2 | A public-address policy on every address, redirect and sub-request, plus the `serverAddr` check | 2 |
| D3 | Refuse every non-GET request; record them; accept that some sites render partly | 3 |
| D4 | The visit calls open, read, outline and photograph only | 4 |
| D5 | A wall ends the page, not the visit; a wall on the start page ends it | 5 |
| D6 | Robots for every host and for the start address, no exceptions; unreadable closes | 6 |
| D7 | Confirmation by terminal prompt, kept outside the project with an HMAC key, 30 days, one site (registrable domain) | 7 |
| D8 | Pictures deleted on every way out unless asked to be kept | 8 |
| D9 | A self-ignoring `meyar-research/.gitignore` | 9 |
| D10 | Steps are a breadth-first count over opened pages; unreached is "not reached" | 10 |
| D11 | Stories follow the pattern of `ai/choose.ts`, in their own file | 11 |
| D12 | `meyar research` and `meyar research confirm`; exit 0 or 2 | 12 |
| D13 | Two MCP tools, one skill, paste-mode text | 13 |
| D14 | 25 pages, 6 minutes, 2 s default; 60, 15 ceilings; a page load cut off at 20 s; the user agent ends in `Meyar/<version>` | 14 |

## Risks

| # | Risk | Mitigation | Left over |
|---|---|---|---|
| R1 | DNS rebinding between the check and the connection | Check every host, check `serverAddr` after each response, refuse every non-GET | Blind GETs to a private host are possible in a narrow window; an egress proxy would close it, as a later hardening task |
| R2 | An agent with shell access reads the confirmation key and forges a record | The key is outside the project; the MCP tools cannot confirm; the skill forbids it; the docs say what it does and does not prove | A determined agent with the user's shell can; no code check can stop it. On Windows the 0600 mode cannot be enforced; the docs say so |
| R3 | Refusing every non-GET breaks sites that read their catalogue by POST | Count and report refused requests so the user sees it; the first owner walk measures how common it is | Such sites show partial maps; a narrower allowance is the owner's decision |
| R4 | A site blocks or throttles an automated visitor, or treats the visit as abusive | The 2-second pace, 25-page budget, robots, one page at a time, no retry loop (a refused page is reported once) | A site may still block, and it can recognise the visit by its user agent (`Meyar/<version>`, announced on purpose); the report says what was served |
| R5 | The user's duty is not read | The duty is in the first message, in the report, in the confirmation statement and in the docs; nothing in code can make a person read it | Responsibility stays the user's, as the constitution says |
| R6 | The label or the refusals are read as a verdict or as legal comfort | The schema has no verdict; the text says "not legal advice" and "robots is not permission"; a native reader reviews the Arabic (G2) | Wording quality depends on that review |
| R7 | A hostile page tries to instruct the agent or the model | Page text is a title and short labels, escaped and labelled; the stories step sends pictures only and its answer is plain text | A picture may carry text that tries to instruct the model; its answer cannot reach a command, as the layer already guarantees |

## Order of work, for `/speckit-tasks`

1. The guards seam in `lookAround`, proven to leave the explorer's output unchanged (its tests are the gate).
2. The address policy and the confirmation, with their unit tests, before any browser code.
3. The filter, robots and pictures; then the visit, the reach count and the report with its strict schema.
4. The demo-store traps and the end-to-end scenarios (quickstart 1 to 7, 9).
5. The command line; then the MCP tools, the skill, paste mode and the docs.
6. Gate G1, then the stories step and quickstart 8.
7. One gate, one landing, as the standing rule says; the owner's first real visit is an owner task.

## Complexity Tracking

No violation to justify. The one cost worth stating is the strict request filter (D3), which gives up some sites' catalogues
for the sake of a visit that cannot change a site; it is the simpler rule, and the broader one is not offered here.
