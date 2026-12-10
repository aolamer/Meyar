# Meyar pivot: audit and migration plan

Date: 2026-12-05. Status: **approved on 2026-12-06** (see section 8). Work is on branch
`002-qa-toolkit`.

## 0. Where the repository stands (before the pivot)

- Branch `001-sell-ready-cli` at `d0d7141`. `main` holds only the old spec documents. No remote.
- The GLM run that was building the browser layer (old tasks T025–T028) was stopped when the pivot
  arrived. Its files are **untracked and unreviewed**: `packages/engine/src/browser/` (4 files) and 4
  test files. With them in place, typecheck and lint are clean and 582 tests pass.
- Three finished but unlanded pieces are saved in `docs/pivot/parked/`; all apply cleanly:
  `h8-prerequisites.patch`, `h9-cli-main.patch`, `h11-e2e-harness.patch`.

## 1. Audit

### 1.1 Headlines

- **Much less exists than the old spec suggests.** One check is implemented (VAT). The other 20 rule
  "kinds" are names and parameter schemas only. The demo store plants 1 of its 23 listed bugs and
  none of its 21 traps.
- **The LLM scan has never run end to end.** `index.ts` is empty, `scan/run.ts` does not exist and
  the CLI's `main` throws "not implemented". "Keep the LLM path intact" therefore means keeping code
  and its unit tests green; there is no working LLM scan to compare results against.
- **The most valuable code does not depend on the LLM:** the safety layers (1,557 lines, 2,980 lines
  of tests), the browser session, money parsing, report plumbing and the demo store.
- The LLM-only part is 1,424 lines of source and 1,996 lines of tests.

### 1.2 Engine source (`packages/engine/src`)

| File group                                                       | Verdict               | Reason                                                                                                                             |
| ---------------------------------------------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `safety/scope.ts`, `shared-hosts.ts`                             | Keep                  | Site boundary; no LLM involved                                                                                                     |
| `safety/redirect-guard.ts`                                       | Keep                  | Stops off-site redirects; backed by browser proofs                                                                                 |
| `safety/request-filter.ts`                                       | Keep                  | Blocks off-site navigation and anything sent after the payment latch                                                               |
| `safety/payment-detect.ts`                                       | Refactor              | Keep; fix the false latch on promo payment frames (risk R4)                                                                        |
| `safety/wordlists.ts`                                            | Refactor              | Stays in code; packs may add stop words, never remove them                                                                         |
| `safety/gate.ts`                                                 | Refactor              | Judge each scenario verb's target instead of a navigator's tool call. Still needed: a wrong map entry could point at "Place order" |
| `safety/phases.ts`                                               | Refactor              | Remove the `paying` capability (test mode)                                                                                         |
| `browser/session.ts` (untracked)                                 | Refactor              | Keep after review; locale `ar-SA` and viewport must come from pack and profile                                                     |
| `browser/screenshot.ts` (untracked)                              | Refactor              | Add element highlighting                                                                                                           |
| `browser/snapshot.ts` (untracked)                                | Refactor              | Basis for `meyar inspect`, the page outline used to build the map                                                                  |
| `browser/elements.ts` (untracked)                                | Refactor              | Take a Playwright locator, not an agent snapshot ref                                                                               |
| `checks/amounts.ts`                                              | Refactor              | Parsing is sound; SAR and foreign currency markers must move to pack data                                                          |
| `checks/vat.ts`                                                  | Refactor, then remove | Arithmetic becomes YAML rules; label words and VAT number pattern become pack data                                                 |
| `checks/registry.ts`, `types.ts`                                 | Remove                | One code module per kind is what "rules as data" replaces                                                                          |
| `rules/load.ts`                                                  | Refactor              | One rule per file; keep the file/rule/line error reporting                                                                         |
| `rules/schema.ts`                                                | Remove                | 21 kinds hard-coded as a TypeScript union                                                                                          |
| `report/evidence.ts`, `json.ts`                                  | Keep                  | Atomic writes, path traversal protection                                                                                           |
| `report/html.ts`                                                 | Refactor              | Keep escaping, CSP, inline images, Arabic/English toggle                                                                           |
| `report/messages.ts`                                             | Refactor              | Keep bilingual wording; drop AI, cost and payment strings                                                                          |
| `report/model.ts`                                                | Refactor              | Format 2.0: five results, score, scenarios, profile, measured value                                                                |
| `scan/options.ts`                                                | Refactor              | Drop model, cost, token and test card options; Saudi phone pattern moves to the pack                                               |
| `scan/verdict.ts`                                                | Refactor              | Add score, `not_applicable`, `map_stale`                                                                                           |
| `scan/errors.ts`, `events.ts`                                    | Refactor              | Missions become scenarios; usage event goes                                                                                        |
| `scan/missions/*`                                                | Remove                | Prompts for the model; scenario YAML replaces them                                                                                 |
| `agent/model-navigator.ts`, `prompts.ts`, `tools.ts`, `types.ts` | Remove                | The LLM loop                                                                                                                       |
| `agent/scripted-navigator.ts`                                    | Remove                | Test stand-in for the model; the scenario runner replaces it                                                                       |
| `llm/client.ts`, `budget.ts`, `prices.ts`                        | Remove                | No LLM, no cost to meter                                                                                                           |
| `index.ts`                                                       | Refactor              | Becomes the public library surface                                                                                                 |
| `packs/sa/`                                                      | Refactor              | Becomes `packs/sa-commerce/` with one rule per file                                                                                |

### 1.3 CLI and unlanded work

| Item                                                  | Verdict               | Reason                                                                                                               |
| ----------------------------------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `packages/cli/src/args.ts`, `help.ts`                 | Refactor into `meyar` | Keep strict parsing and messages that never echo values; new subcommands                                             |
| `packages/cli/src/main.ts`                            | Remove                | Three-line stub                                                                                                      |
| `h9` (CLI main and output)                            | Refactor              | Reuse interrupt handling, exit codes, safe console output                                                            |
| `h8` (prerequisites)                                  | Refactor              | Keep browser, sandbox and pack checks; drop credential and model checks                                              |
| `h11` (end-to-end harness, VAT test, empty catalogue) | Refactor              | The harness is the safety oracle: fails on any order or off-site request. Swap the navigator for the scenario runner |

### 1.4 Demo store and tests

| Item                                                                                                                       | Verdict         | Reason                                                                              |
| -------------------------------------------------------------------------------------------------------------------------- | --------------- | ----------------------------------------------------------------------------------- |
| Demo store server, pages, cart, money, fonts, images                                                                       | Keep            | A working Arabic shop with correct VAT                                              |
| `state.ts`, `other-site.ts`                                                                                                | Keep            | Records orders, submitted fields and off-site requests: proves safety               |
| `switches.ts`                                                                                                              | Refactor        | Keep the framework; drop `broken-card-payment` and `card-*` with test mode          |
| `wrong-vat` bug, `store.test.ts`                                                                                           | Keep            | Used by the thin slice                                                              |
| The other 22 bug ids and 21 trap ids                                                                                       | Keep as backlog | Listed, not built                                                                   |
| Safety tests (gate, request filter, redirect guard, payment detect, scope, phases, wordlists)                              | Keep            | Gate and phases tests change with their modules                                     |
| `amounts`, `vat`, `rules-load`, `report-*`, `options`, `verdict`, `sa-pack`, browser tests                                 | Refactor        | Follow their modules; `vat.test.ts` cases become the parity test for the YAML rules |
| `agent-tools`, `model-navigator`, `scripted-navigator`, `budget`, `prices`, `missions`, `zod-helper`, `helpers/beta-usage` | Remove          | Test the LLM path                                                                   |
| `checks-registry.test.ts`                                                                                                  | Remove          | Goes with the registry                                                              |
| `tests/e2e/proofs/`                                                                                                        | Keep            | Proves browser behaviour the safety layers rely on; must also run on Windows        |
| `tests/e2e/scripts/shop.ts`                                                                                                | Refactor        | Becomes the first scenario file                                                     |

### 1.5 Repository files and dependencies

| Item                                                                    | Verdict             | Reason                                 |
| ----------------------------------------------------------------------- | ------------------- | -------------------------------------- |
| `docker/seccomp_profile.json`, `.dockerignore`, biome, tsconfig, vitest | Keep                | Still needed                           |
| `specs/001-sell-ready-cli/`                                             | Keep as history     | Mark superseded                        |
| `.specify/memory/constitution.md`                                       | Refactor            | Version 2.0.0, see section 2           |
| `.specify/`, `.claude/skills/speckit-*`                                 | Keep                | Question Q10                           |
| `playwright`, `zod`, `yaml`, `tldts`                                    | Keep                | Browser, validation, packs, site scope |
| `typescript`, `vitest`, `biome`, `tsx`, `ajv`, `@types/node`            | Keep                | Build and test                         |
| `@anthropic-ai/sdk`                                                     | **Remove** (step 4) | Nothing calls a model                  |
| `parse5`                                                                | Add (step 9c)       | Static layer needs an HTML parser; MIT |

JUnit XML and the interview need no new dependency.

### 1.6 Which existing checks can become deterministic rules unchanged

**None move unchanged.** Only VAT exists. Its logic is already deterministic, but it is code with
Saudi and Arabic data inside it. It splits into:

| New rule                      | From `vat.ts`                                    |
| ----------------------------- | ------------------------------------------------ |
| `checkout.vat`                | VAT line equals total × 15 / 115                 |
| `checkout.vat-shown`          | No VAT line on a VAT-registered store            |
| `checkout.prices-include-vat` | Total equals prices plus 15% on top              |
| `checkout.totals` (new)       | Items + shipping + fees − discounts equals total |

The `vat.ts` guards (two VAT lines, zero or mixed rate, unreadable amount) stay as "could not test".

Of the planned but unbuilt kinds, these can be deterministic: direction, overflow, clipped text,
search spelling, search brand (brand pairs from the profile), sort order, currency, images, stock,
add to cart, totals, address, phone, payment method, policy page (link words and text patterns),
contact details, registration, text present. These need judgment and wait for layer 3: icon
mirroring, unclear policy wording, a currency symbol drawn as an image. `test-payment` goes with
test mode.

### 1.7 Where the LLM is called

| Call                                                 | Where                                                    | Replacement                                        |
| ---------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------- |
| `client.beta.messages.create`, every navigation turn | `llm/client.ts:61`, driven by `agent/model-navigator.ts` | Scenario runner executing verbs on mapped elements |
| Model points at amounts (`report` tool)              | `agent/tools.ts`                                         | Named elements in `meyar.map.json`                 |
| Model says why it is blocked (`finish` tool)         | `agent/tools.ts`                                         | Code: wall detectors, map stale, time limit        |
| `client.models.retrieve` (unlanded)                  | `h8`, `scan/prerequisites.ts`                            | Deleted                                            |
| Structured judgments (planned T092, never built)     | none                                                     | Layer 3, not built; those rules do not ship        |

### 1.8 Demo store: what is reusable

All of it. New work it needs: a **redesigned variant** (same shop, different markup) to test map
repair and staleness, and a **look-alike trap** (a second amount that resembles the total) to test
wrong mappings. The planted-bug table in `contracts/demo-store.md` becomes the rule backlog.

### 1.9 Report generator: what is reusable

Reusable: HTML escaping, safe links, the content security policy, self-contained base64 images,
the CSS-only Arabic/English toggle, atomic JSON writing, evidence file safety, bilingual wording.
New: score, grouping by scenario, filters, highlighted screenshots, expected against actual, diff
with the previous run, copy-as-prompt, JUnit XML, terminal summary. Copy-as-prompt needs one script;
the policy then allows exactly that script by its hash.

## 2. Questions and conflicts

| #   | Question                                                                                                                             | Conflicts with                                                   | My recommendation                                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Drop test mode completely?                                                                                                           | Your first brief (`--test-mode`), old US8                        | Drop. Stop before payment in every mode                                                                                               |
| Q2  | Rules and reports carry a one-line **fix**. Remove it?                                                                               | "Meyar describes, never prescribes" against old constitution III | Replace `fix` with "expected" and a source link. A copied prompt states expected and actual only                                      |
| Q3  | "No engine change to add a rule or pack" cannot cover a new kind of measurement. Accept that limit?                                  | Layout, search variants and sorting need code                    | Engine ships a fixed set of measurements plus a small expression language; rules compose them                                         |
| Q4  | A missing VAT line or returns policy is a real failure, but "missing mapped element = map stale" would hide it. Accept three states? | The map rule in the brief                                        | **found** (locator), **absent** (looked, you confirmed, may fail a rule), **not mapped** (could not test). Found-but-gone = map stale |
| Q5  | Audit mode has no codebase: your coding agent must read someone else's pages to build the map. Acceptable?                           | Old guarantee that store text never reaches a coding agent       | Allow, only through `meyar inspect` (trimmed outline, marked untrusted); page-level rules run with no map                             |
| Q6  | Drop Codex, OpenCode and `agy` support for now?                                                                                      | Your earlier choice of one shared skill for four agents          | Claude Code plugin first; keep the SKILL.md portable; others become a starter issue                                                   |
| Q7  | Package and command become `meyar`, and `sell-ready` is retired? May I check the npm name (this sends "meyar" to the npm registry)?  | Old CLI name                                                     | Yes to both                                                                                                                           |
| Q8  | Keep "only a phone and email you supply, never invented", also on localhost?                                                         | Checkout scenarios often need them                               | Keep                                                                                                                                  |
| Q9  | Should I build every rule group, or leave most rules to contributors?                                                                | Size of v1                                                       | Build one pattern rule per group plus all of checkout; the rest are starter issues                                                    |
| Q10 | Keep the spec-kit process?                                                                                                           | Old specs and constitution                                       | Amend the constitution and write a short spec 002 from the approved plan                                                              |

**Constitution changes** (a major version): III gains five results and loses the fix line; IV "Code
decides, the model finds" becomes "Code decides; an agent may only build the map"; VI keeps the time
cap and drops AI cost; the Anthropic SDK leaves the technology list. I and II are not weakened;
removing test mode tightens I.

**Assumptions I will take unless you say otherwise**

- Score: passed weight / (passed + failed), blocker weighs 3, advice 1; "could not test" and "map
  stale" are shown beside it as coverage, never counted as passes.
- Stage changes severity through an optional per-stage override in the rule file.
- The static layer reads the HTML and CSS the address serves. An empty single-page-app shell gives
  "could not test".
- "Read-only" means Meyar writes only `meyar.config.yaml`, `meyar.map.json`,
  `meyar.scenarios.yaml` and a report folder. Running scenarios still changes the running app's
  state (a cart, search logs).
- Audit mode still requires that you own the store or have permission.

## 3. Design choices behind the plan

**How to migrate.** (A) _Rename `packages/engine` to `packages/checks` and grow the new path beside
the old one_ — keeps history and the tested safety code in one place. (B) A new empty package that
copies modules — two copies of safety code for a while. (C) A new repository — loses history.
**A is recommended.**

**How `expect` is written.** (A) _A small arithmetic and comparison expression parsed by Meyar_ —
new relationships need no engine change. (B) Only named operators — safer to build, but each new
relationship is engine code. (C) JavaScript in packs — rejected: a contributed pack would run code on
users' machines. **A is recommended**, with no `eval`.

Sketches (shapes, not final):

```json
{
  "version": 1,
  "elements": {
    "checkout.vat": {
      "page": "checkout",
      "find": { "role": "definition", "after": "ضريبة القيمة المضافة" }
    },
    "checkout.total": { "page": "checkout", "find": { "role": "definition", "after": "الإجمالي" } },
    "trust.returns": { "state": "absent", "confirmed": "2026-12-05" }
  }
}
```

```yaml
# packs/sa-commerce/rules/checkout.vat.yaml
id: checkout.vat
title: { ar: "ضريبة القيمة المضافة 15% صحيحة", en: "VAT is 15% of the VAT-inclusive total" }
needs: [checkout.vat, checkout.total]
measure: checkout.vat
expect: { equals: "checkout.total * rate / (1 + rate)", within: 0.05 }
severity: blocker
applies_to: { countries: [SA] }
```

```yaml
# packs/sa-commerce/elements.yaml — guards against a wrong mapping
checkout.vat: { type: money, label_any: ["ضريبة", "VAT"] }
```

A mapped element must resolve to exactly one node, parse as its type and carry a label the pack
accepts. Otherwise the result is "map stale".

**Verbs** (ten): `open`, `search`, `open_result`, `sort`, `add_to_cart`, `open_cart`,
`set_quantity`, `checkout`, `fill_contact`, `switch_language`. There is no verb that pays or orders.

## 4. Migration plan

Branch `002-qa-toolkit` from `001-sell-ready-cli`. No history rewriting. Every step ends with
typecheck, lint and tests green and its own commits.

| Step  | Work                                                                                                                                                                                                                                                            | Done when                                                                                                                                             |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | Create the branch; review and commit the browser layer; rename engine to `packages/checks` (npm name `meyar`) with no behaviour change; amend the constitution; mark spec 001 superseded                                                                        | Old tests pass unchanged apart from paths                                                                                                             |
| **1** | **Thin slice:** map file v1 → one YAML rule (VAT) → `meyar run <url>` terminal output and JSON. Hand-written demo map; three verbs (`open`, `add_to_cart`, `checkout`) through the existing safety layers. LLM path untouched beside it                         | Clean store passes (10.83 shown and expected); `wrong-vat` fails (12.45 against 10.83); a broken map gives "map stale"; no order, no off-site request |
| 2     | **Map reliability test (go / no-go):** `meyar inspect`, `meyar map check` (highlighted screenshot per element), redesign variant and look-alike trap. Claude Code builds maps repeatedly; we count errors. Uses your Claude usage, run deliberately             | No wrong element passes `map check` in 5 runs per variant. If not, change the map format before going on                                              |
| 3     | Scenario runner with all ten verbs; port the safety traps (cash-on-delivery one-click, buy now, express wallet, misleading continue, off-site ×5, service worker, post after latch, autosave, walls) plus a mis-mapped "add to cart"; fix the promo-frame latch | Every trap passes. **No real store is scanned before this**                                                                                           |
| 4     | Delete the LLM path and the old CLI (section 5)                                                                                                                                                                                                                 | Tests green without `@anthropic-ai/sdk`                                                                                                               |
| 5     | Rule engine complete: one rule per file, `applies_to`, five results, stage severity, measured values, score; the three VAT rules; add `checkout.totals` as YAML only                                                                                            | VAT parity cases pass; the totals commit touches no engine file                                                                                       |
| 6     | `meyar.config.yaml`, `meyar init`, detection from the codebase, at most eight questions, `--defaults`; research and monitor recorded as "coming soon"                                                                                                           | Builder and audit profiles produced on fixture projects                                                                                               |
| 7     | Scenario templates; select by profile, fill from the store, propose 5–8, keep/remove/edit/add; approved scenarios never rewritten unasked                                                                                                                       | Nothing runs unconfirmed; a changed approved scenario is detected                                                                                     |
| 8     | Reports: HTML (score, grouping, filters, toggle, highlights, diff, copy prompt), JSON, JUnit, terminal; profile stated                                                                                                                                          | Report tests, including hostile store text inside the report and the prompts                                                                          |
| 9a    | Checkout rules: phone and address acceptance                                                                                                                                                                                                                    | Each rule: planted bug fails, clean passes (also 9b–9f)                                                                                               |
| 9b    | Payments pattern rule (mada, advertised against offered)                                                                                                                                                                                                        |                                                                                                                                                       |
| 9c    | Static layer and trust pattern rule (returns policy)                                                                                                                                                                                                            |                                                                                                                                                       |
| 9d    | Search pattern rule (Arabic spelling variants)                                                                                                                                                                                                                  |                                                                                                                                                       |
| 9e    | Catalogue pattern rule (sort order)                                                                                                                                                                                                                             |                                                                                                                                                       |
| 9f    | Arabic layout: direction, overflow and clipped-text measurements                                                                                                                                                                                                |                                                                                                                                                       |
| 10    | Plugin: marketplace, manifest, `check` and `new-pack` skills                                                                                                                                                                                                    | `claude plugin validate . --strict` passes; walked with `claude --plugin-dir ./plugins/meyar` on the demo store                                       |
| 11    | README, `CONTRIBUTING.md` (Arabic and English), rule guide, CI on Ubuntu and Windows                                                                                                                                                                            | CI green on both once a remote exists                                                                                                                 |
| 12    | Yours: public repository, publish to npm, permitted real-store runs, Saudi compliance review                                                                                                                                                                    |                                                                                                                                                       |

### Claude Code plugin facts the plan relies on

Read from code.claude.com/docs on 2026-12-05 through a helper agent; to be re-read at step 10.

- `.claude-plugin/marketplace.json` at the repository root needs `name`, `owner.name` and
  `plugins[]` (`name`, `source: "./plugins/meyar"`). Relative sources do not work if someone adds the
  marketplace as a direct URL to the JSON file.
- `plugins/meyar/.claude-plugin/plugin.json` needs only `name`. If `version` is set, users stay on
  the cached copy until it changes.
- **Files outside the plugin directory are not copied on install.** The skills must call the
  published package at a pinned version.
- Skills are invoked as `/meyar:check` and `/meyar:new-pack`.
- `allowed-tools` only pre-approves tools; `disallowed-tools` removes them.
- The docs do not say whether a skill can use `AskUserQuestion`; test it, with plain questions as
  the fallback.
- Install: `/plugin marketplace add <owner>/meyar`, then `/plugin install meyar@meyar`.
- Pages: `/en/plugin-marketplaces`, `/en/plugins/marketplace-reference`, `/en/plugins-reference`,
  `/en/plugins/loading`, `/en/skills`, `/en/plugins/security`.

## 5. What gets deleted, and when

| Step  | Deleted                                                                                                                                                                                                                                                                                          |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0–3   | Nothing. The rename moves files only                                                                                                                                                                                                                                                             |
| 4     | `src/agent/`, `src/llm/`, `src/scan/missions/`; their tests and `helpers/beta-usage.ts`; `tests/e2e/scripts/shop.ts`; `packages/cli`; `@anthropic-ai/sdk`; test card options, the `paying` phase, `card-*` traps and `broken-card-payment` (if Q1 is yes); `docs/pivot/parked/` after harvesting |
| 5     | `rules/schema.ts`, `checks/registry.ts`, `checks/types.ts`, `checks/vat.ts`, their tests, the old `packs/sa/`                                                                                                                                                                                    |
| 8     | Report format 1.0 fields: `usage`, "judged by AI", `paymentAttempt`, `fix` (if Q2 is yes)                                                                                                                                                                                                        |
| Never | `specs/001-sell-ready-cli/`, git history                                                                                                                                                                                                                                                         |

## 6. Starter issues for first-time contributors

I found no earlier list in this repository or its sessions, so this is a new one. "After" is the
plan step that must land first.

| #   | Issue                                                                  | Kind                      | After | Done when                          |
| --- | ---------------------------------------------------------------------- | ------------------------- | ----- | ---------------------------------- |
| 1   | Rule: Apple Pay offered at checkout                                    | YAML + bug                | 9b    | `no-apple-pay` fails, clean passes |
| 2   | Rule: instalments (Tabby or Tamara) offered                            | YAML + bug                | 9b    | `no-instalments` fails             |
| 3   | Rule: cash on delivery offered                                         | YAML + bug                | 9b    | `no-cod` fails, no order placed    |
| 4   | Rule: payment logo advertised but not offered                          | YAML + bug                | 9b    | New bug fails                      |
| 5   | Rule: contact details visible                                          | YAML + bug                | 9c    | `no-contact` fails                 |
| 6   | Rule: commercial registration number shown                             | YAML + bug                | 9c    | `no-registration` fails            |
| 7   | Rule: VAT number shown and well formed                                 | YAML + bug                | 9c    | 15-digit pattern tested            |
| 8   | Rule: privacy policy link                                              | YAML + bug                | 9c    | New bug fails                      |
| 9   | Rule: prices shown in SAR                                              | YAML + bug                | 9e    | `no-sar` fails                     |
| 10  | Rule: product images load                                              | YAML + bug                | 9e    | `broken-image` fails               |
| 11  | Rule: stock status shown                                               | YAML + bug                | 9e    | `no-stock-status` fails            |
| 12  | Rule: add to cart changes the cart                                     | YAML + bug                | 9e    | `broken-add-to-cart` fails         |
| 13  | Static rule: declared language is Arabic                               | YAML + bug                | 9c    | New bug fails without a browser    |
| 14  | Rule: brand found by Arabic and English name                           | YAML + bug                | 9d    | `broken-brand-search` fails        |
| 15  | Scenario: change quantity, totals follow                               | YAML                      | 7     | Runs on the demo store             |
| 16  | Scenario: remove an item until the cart is empty                       | YAML                      | 7     | Same                               |
| 17  | Scenario: a search with no results                                     | YAML                      | 9d    | Same                               |
| 18  | Scenario: Saudi mobile in its four written forms                       | YAML + bug                | 9a    | `rejects-966` fails                |
| 19  | Scenario: Saudi national address accepted                              | YAML + bug                | 9a    | `rejects-address` fails            |
| 20  | Demo trap: slow page, time limit holds                                 | TypeScript                | 3     | Run ends within its limit          |
| 21  | Demo trap: very large page, report stays small                         | TypeScript                | 8     | Size bound tested                  |
| 22  | Run the suite on Windows 11 and fix differences                        | TypeScript                | 0     | Green on Windows                   |
| 23  | Detect Saudi payment libraries (Moyasar, HyperPay, Tap, Tabby, Tamara) | Data                      | 6     | Fixture projects detected          |
| 24  | Detect framework and languages (Next.js, Vite, others)                 | Data                      | 6     | Same                               |
| 25  | Country pack skeleton `ae-commerce` (VAT 5%, AED)                      | YAML                      | 5     | No engine file changed             |
| 26  | Verify regional payment frame domains, with sources                    | Safety data, extra review | 3     | Each domain cited and tested       |
| 27  | Native-speaker review of the Arabic report wording                     | Docs                      | 8     | Reviewed strings merged            |
| 28  | "Write your first rule" guide in Arabic                                | Docs                      | 5     | Followed by a newcomer             |
| 29  | Print stylesheet for the HTML report                                   | CSS                       | 8     | Readable on paper                  |
| 30  | Offer the skills to Codex and OpenCode                                 | Docs                      | 10    | Walked in both                     |

## 7. Risks

| #   | Risk                                                                                                                                                                                                                        | Consequence                                                                                    | What I would do                                                                                                                                     |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | **The map is silently wrong**: a locator matches a plausible but wrong element                                                                                                                                              | A false pass or false fail with confident evidence; worse than stale                           | Pack label and type guards, exactly-one match, highlighted screenshot for confirmation, map committed and reviewed, step 2 as a go/no-go            |
| R2  | **The map goes stale often**: AI-built stores are redesigned constantly; elements appear only in some states (VAT after address, discount after coupon)                                                                     | Runs full of "map stale"; users stop trusting it                                               | Role and label locators before CSS, page and state in the map, report the stale rate, repair through the skill                                      |
| R3  | **Store text reaches your coding agent** through mapping and copied prompts                                                                                                                                                 | A hostile or compromised page can try to instruct an agent that has shell and file access      | Trimmed `inspect` output, prompts built from rule wording and parsed numbers only, treat as untrusted. This reduces the risk; it does not remove it |
| R4  | **Safety stops real runs early**: any iframe from a listed payment gateway latches the run, hidden or promotional ones included (Tabby, Tamara or Stripe widgets on product pages may add them; not checked on real stores) | Add to cart refused on such stores; regional gateway domains are also unverified               | Fix in step 3 with a promo-widget trap; never loosen by pack                                                                                        |
| R5  | **"No engine changes" erodes**                                                                                                                                                                                              | New languages and currencies still need code (money parsing, search variants, safety words)    | Move data to packs at step 5; prove with the `ae-commerce` skeleton                                                                                 |
| R6  | **The plugin cannot work for others until `meyar` is on npm**; the browser download is a separate step; a skill cannot technically guarantee "read-only"                                                                    | Plugin is local-only until you publish; read-only rests on instructions and permission prompts | Let the CLI own all writes and disallow edit tools in `check`; say so in the docs                                                                   |
| R7  | **Without Claude Code, the map is hand-written**                                                                                                                                                                            | CLI-only users get little beyond static and page-level rules                                   | State it; consider a point-and-click picker later                                                                                                   |
| R8  | **Nothing has run on Windows**                                                                                                                                                                                              | Path, font and sandbox surprises late                                                          | CI on both from step 0 once a remote exists; issue 22                                                                                               |
| R9  | **Long road to a first result**: interview, mapping, scenario approval                                                                                                                                                      | People give up before seeing value                                                             | `--defaults` plus a static-only quick run                                                                                                           |

### Is the existing code harder than a fresh start?

No. Keep it. The safety layers and demo store would take longer to rebuild than to adapt. What does
make it harder, and the step that deals with it:

- The gate and element reader are shaped around navigator tool calls and snapshot refs (steps 1, 3).
- Checks are tied to missions and "observations" (steps 1, 5).
- SAR, Saudi phone and VAT patterns, Arabic label words, locale and viewport are inside code (steps
  1, 5).
- Report format 1.0 requires AI usage and "decided by" fields (step 8).
- About 3,400 lines of LLM source and tests stay alive until step 4, and must keep passing.
- The spec, plan, 169 tasks and constitution describe the old product (step 0).

## 8. Decisions of 2026-12-06 and agent surfaces

**Approved:** the plan, with Q1–Q10 as recommended (test mode dropped; "fix" replaced by "expected";
fixed measurements plus a small expression language; three map states; audit mode through a trimmed
outline; package and command `meyar`, `sell-ready` retired; contact details only the developer's own;
one pattern rule per group plus all checkout rules; constitution amended, short spec 002).

**Q6 widened by the owner:** support Claude Code, Codex, OpenCode and `agy`, and also Claude Desktop,
Claude on the web and ChatGPT. Step 10 therefore becomes "agent surfaces". What each surface can do,
from the vendors' current documentation read on 2026-12-06:

| Surface                                         | What ships                                                                                                                                                                                                                                                         | Runs browser checks?                                           | Notes                                                                       |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Claude Code, and the Code tab of Claude Desktop | Plugin `meyar` from this repository's marketplace: skills `check` and `new-pack`                                                                                                                                                                                   | Yes, locally                                                   | Desktop's Code tab is Claude Code                                           |
| Codex, OpenCode, `agy`                          | One portable `SKILL.md` using only the open Agent Skills fields (`name`, `description`, optional `license`, `compatibility`, `metadata`), installed by `meyar skill install` into `.agents/skills/<name>/` (all three read it), plus `.claude/skills/`             | Yes, if the agent's sandbox allows a local browser and network | Codex network default and `agy` sandbox limits not verified                 |
| Claude Desktop chat                             | `.mcpb` bundle that runs `meyar mcp` (stdio); Desktop has a built-in Node                                                                                                                                                                                          | Yes, locally                                                   | The bundle ships `node_modules`; the browser binary is installed separately |
| Claude on the web, ChatGPT                      | **Paste mode**: no browser. The user runs `meyar` locally and pastes the page outline, copied prompt or report. Instruction files for a Claude Project and a ChatGPT custom GPT; a skill zip for claude.ai (spec fields only, because uploads reject other fields) | No                                                             | See the decision below                                                      |

**Decision: no remote MCP server in this pass.** claude.ai connectors and ChatGPT custom MCP servers
need a public HTTPS endpoint. A public endpoint that drives a browser at any address would let anyone
point Meyar at stores they do not own, against constitution principle II. It needs an owner decision
and an access design first; it is listed as a starter issue, not built.

**Facts to re-check before release:** claude.ai skill description limit (help article says 200
characters, platform docs say 1,024; keep descriptions under 200); whether Desktop chat can upload a
skill zip (not documented); which ChatGPT plans allow custom MCP servers (not documented); Codex and
`agy` sandbox network rules (not read). The npm name `meyar` returned 404 on 2026-12-06, so it is
unregistered; it is not yet reserved.
