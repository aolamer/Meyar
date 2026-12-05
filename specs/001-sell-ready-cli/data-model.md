# Data Model: sell-ready v1

Everything lives in memory during a run and in files afterwards. No database.

## ScanOptions (input)

| Field | Notes |
|---|---|
| `storeUrl` | required; `http` or `https`; local addresses allowed |
| `productName` | supplied by the caller (FR-007) |
| `packDir` | default: bundled `sa` pack |
| `outDir` | default `reports/<host>-<timestamp>/` |
| `model` | default `claude-opus-5-5`; must exist in the price table |
| `limits` | `maxCostUsd` (4), `maxMinutes` (15), `maxTokens` (none) |
| `contact` | optional `phone` (Saudi mobile), `email`, `name`, `address` |
| `extraCheckoutHost` | at most one |
| `vatRegistered` | default false |
| `brands` | list of `{ en, ar }` |
| `testMode` | optional `TestCard`; requires `contact.phone` and `contact.email`; the command also requires the typed confirmation |
| `sandbox` | default true |
| `headed` | default false; shows the browser window |

Validation happens before any store visit (FR-004, FR-037, FR-042, FR-044).

## TestCard

`number`, `expiry`, `cvc`, `holder`. Source: file or environment only. Must pass Luhn and match the
test-card list. Never serialized, logged or sent to the model.

## SiteScope

`kind`: `registrable-domain` | `exact-host` | `path-prefix` | `exact-origin`, plus its value and the
optional extra checkout host. `allows(url)` is the only way scope is decided.

## SafetyPhase

```text
browse ──► cart ──► checkout ──► payment-latched ──► paying ──► post-payment
                                       (test mode only: one transition to paying, ever)
```

- Phases only move to the right. Nothing the model or page says moves them left.
- Code detectors move to `checkout` and `payment-latched`; the model may also request a stricter phase.
- Payment controls (selectable methods, card fields, provider frames) latch from any phase. Logos and
  footer links do not.
- Actions are refused from the moment payment controls are detected. The network side of the latch
  applies once the page has settled (a short bounded wait), so that totals can finish loading.
- `paying` is entered by code only. The model has no tools in it. Submissions are let through while
  code selects the card, fills it and performs one pay action, until the outcome is seen or a timeout
  passes. `post-payment` observes only, with the latch closed again.

## Budget

| Field | Notes |
|---|---|
| `spentUsd`, `tokens` (input, cache write, cache read, output) | from response usage, per model |
| `startedAt`, `deadline` | time cap |
| `requests` | count |

Before a request: refuse if `spent + estimated input cost + max_tokens × output price > maxCostUsd`,
if the token cap would be passed, or if the deadline has gone. A refusal ends the remaining missions
with `limit_reached`.

## RulePack

`id`, `country`, `version`, `currency`, `vatRate`, `rules[]`. Format:
[contracts/rule-pack.md](contracts/rule-pack.md).

## Rule

| Field | Notes |
|---|---|
| `id` | unique, `group.name` |
| `group` | `arabic`, `search`, `catalogue`, `checkout`, `payments`, `trust`, `testmode` |
| `kind` | one of the implemented kinds |
| `severity` | `blocker` or `advice` |
| `enabled` | default true |
| `title`, `fix` | each with `ar` and `en` |
| `params` | validated per kind |
| `legal`, `source` | `source` required when `legal` is true |

## Mission

`recon`, `trust`, `search`, `catalogue`, `product`, `checkout`, `payment-test`. Each has a goal, a
turn cap, its own conversation and an outcome: `done`, `blocked(reason)` or `exhausted`. Checkout and
the payment test run last, because the latch ends further browsing.

## CheckResult

| Field | Notes |
|---|---|
| `ruleId`, `group`, `severity` | copied from the rule |
| `status` | `pass`, `fail`, `could_not_test` |
| `reason` | required when `could_not_test`, forbidden otherwise |
| `decidedBy` | `code` or `model`; required for pass and fail (FR-049) |
| `evidence[]` | at least one for pass and fail |
| `summary` | `ar`, `en`; what was observed |
| `fix` | `ar`, `en` from the rule |
| `facts` | per kind, for example amounts or words tried; payments carry `advertised`, `offeredAtCheckout` |

**Reason codes**: `blocked_by_store`, `login_required`, `otp_required`, `needs_contact_details`,
`off_site`, `not_found`, `no_products`, `not_observable`, `unsafe_to_continue`, `limit_reached`,
`ai_unavailable`, `ai_declined`, `payment_declined`, `verification_required`, `outcome_unclear`,
`interrupted`.

## Evidence

`type` (`screenshot` | `value` | `location`), `pageUrl`, `label`, and `file` or `value`. Store text is
data: escaped on output, never interpreted.

## Verdict

```text
any blocker fail                 → not_ready
else any blocker could_not_test  → incomplete
else                             → ready
```

Disabled rules do not appear. A run error produces no verdict.

## PaymentAttempt

`recordedAt` (written before the click), `submittedAt`, `outcome` (`succeeded`, `declined`,
`verification_required`, `broken`, `unclear`, `interrupted`), `orderReference`, `pageUrl`. Stored in
`payment-attempt.json` and copied into the report.

## ScanReport

Schema: [contracts/report.schema.json](contracts/report.schema.json). Written at the start with every
rule `could_not_test` / `interrupted`, updated after each mission, and marked `complete` at the end.

## AgentSummary

Derived from the report by code: rule wording, status, reason, `decidedBy`, numbers, usage and file
names. No store text, model text, contact detail or order reference. Schema:
[contracts/summary.schema.json](contracts/summary.schema.json).

## AgentSkill

One template filled with the product name and version, written to the folders in
[contracts/agent-skill.md](contracts/agent-skill.md).

## PlantedBug and Trap

`id`, the rule it must fail (or the safety property it must prove), and the demo store switch. See
[contracts/demo-store.md](contracts/demo-store.md).
