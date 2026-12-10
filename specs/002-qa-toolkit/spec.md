# Specification: Meyar QA toolkit

**Branch**: `002-qa-toolkit` | **Created**: 2026-12-06 | **Status**: Approved plan, in build
**Supersedes**: `specs/001-sell-ready-cli`. **Plan**: `docs/pivot/2026-12-05-migration-plan.md`

## Summary

Meyar is an open-source QA toolkit for people building web projects with AI coding tools. Generic QA
tools check "does it work". Meyar checks "is it correct for this business and country", starting with
Saudi e-commerce. It is a deterministic checks library, rule packs as YAML data, and agent skills.
The library makes no AI requests. Meyar reports problems and never fixes code.

## Users and modes

- **Builder**: a developer testing their own project, usually on a local or preview address.
- **Audit**: someone testing a store they own or have permission to test, usually live.
- **Research** and **monitor**: shown as "coming soon"; the choice is only recorded.

A mode changes the target, whether results are a verdict or an observation, and the report template.
Nothing else.

## Stories

1. **First result** (P1): `meyar run <address>` against the demo store reports the VAT rule as pass or
   fail with the measured and expected amounts, using a store map and a YAML rule.
2. **Never buy by accident** (P1): no scenario can place an order, submit payment details or leave
   the store, even when the map points at the wrong element.
3. **Know the project** (P1): `meyar init` builds a profile (mode, countries, business type, customer
   type, languages, payment methods, scope, stage, environment) in at most eight questions, from
   what it detects in the codebase; `--defaults` skips it.
4. **Map the store** (P1): named elements (`cart.vat`, `search.box`) are recorded in `meyar.map.json`
   by the user's own coding agent; a moved element gives "map stale", never a false failure.
5. **Approve scenarios** (P2): templates matching the profile are filled from the store and proposed as
   5–8 one-line journeys; nothing runs before the user confirms; approved scenarios are never
   changed without asking.
6. **Read the report** (P2): one offline HTML file, plus JSON, JUnit XML and a terminal summary, with
   score, findings by scenario, filters, Arabic and English, highlighted screenshots, expected against
   actual, a diff with the previous run and copy-as-prompt buttons.
7. **Extend** (P2): add a rule, a scenario template or a country pack by adding YAML files only.
8. **Use from an agent** (P2): Claude Code (plugin), Codex, OpenCode and `agy` (portable skill),
   Claude Desktop (MCP bundle), Claude on the web and ChatGPT (paste mode).

## Requirements

**Safety** (constitution I, II)
- FR-001 No verb, rule or pack can pay or place an order. Every action on a mapped element passes the
  action gate, the request filter, the redirect guard and payment detection.
- FR-002 Only the given address is visited; off-site navigation and redirects are refused and recorded.
- FR-003 Only the developer's own phone and email are typed; never invented values.
- FR-004 Store text reaches an agent only through the trimmed, labelled page outline; prompts and
  summaries hold rule wording and parsed numbers.

**Results** (constitution III)
- FR-010 Each rule ends as pass, fail, not applicable, could not test or map stale, with a measured
  value, expected value and evidence.
- FR-011 A fail needs a located element, or one the developer confirmed as absent. Found but gone
  is "map stale". Never mapped is "could not test".
- FR-012 Rules carry no fix text; they state what was expected and may cite a source.
- FR-013 Every report states the profile, the pack and its version, and that it is not legal advice.
- FR-014 Score is passed weight over passed plus failed weight (blocker 3, advice 1). Could not test
  and map stale are shown beside it as coverage.

**Data** (constitution V)
- FR-020 A rule file holds `id`, `title`, `needs`, `measure`, `expect`, `severity`, `applies_to`; one
  rule per file; errors name file, rule and line.
- FR-021 A pack holds `pack.yaml`, `elements.yaml` (types and label guards), `rules/`, `scenarios/`.
- FR-022 Stage may raise or lower a rule's severity through a per-stage override.
- FR-023 `expect` is a small arithmetic and comparison language parsed by Meyar; no code from a pack
  ever runs.
- FR-024 A rule lists what it `needs`. For each element it may say what the developer's confirmation
  that the element is absent means (`if_absent`: `fail`, `zero` or `not_applicable`) and what a zero
  reading means (`if_zero`: `not_applicable`). It measures the value of one element, or whether the
  element is on the page (`as: present`, 1 or 0). `expect` compares with `equals`, `not_equals`,
  `at_least` or `at_most`.
- FR-025 `applies_to` limits a rule by country, stage and project flags (facts the developer declares,
  such as `vat_registered`; a rule never guesses them from a store). A project that did not state its
  stage matches no rule limited to a stage. `severity_by_stage` changes a rule's severity in the stages
  it names (FR-022).
- FR-026 An element definition may be `many`: every matching node must pass the guards and a money
  element reads as the sum of its nodes (the lines of a cart). Without it, the element must match
  exactly one node.

**Scenarios and map**
- FR-030 About ten verbs: `open`, `search`, `open_result`, `sort`, `add_to_cart`, `set_quantity`,
  `open_cart`, `checkout`, `fill_contact`, `switch_language`.
- FR-031 A mapped element must resolve to exactly one node, parse as its type and carry a label the
  pack accepts.
- FR-032 `meyar inspect` prints a trimmed outline of a page for map building; `meyar map check`
  shows each element highlighted.

**Layers**: static (served HTML and CSS, no browser), browser (deterministic Playwright). The judgment
layer is out of scope.

**Platform**: TypeScript on Node 22.12 or later, Playwright, Windows and Linux, MIT, no AI SDK.

## Out of scope

Test mode and card payments; a judgment layer that asks a model; research and monitor modes; a
remote (HTTPS) MCP server; a hosted website; publishing to npm (owner approval).

## Success criteria

- SC-001 Every rule's planted bug fails it and the clean store passes it, 5 of 5 runs.
- SC-002 Across all demo runs, zero orders and zero off-site requests.
- SC-003 No wrong element is accepted by `meyar map check` in the map trial (plan step 2).
- SC-004 A new rule file is added with no change to any file under `src/`.
- SC-005 Same results on Windows and Linux on the demo store.
