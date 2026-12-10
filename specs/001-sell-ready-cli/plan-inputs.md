# Inputs for /speckit-plan

Kept out of `spec.md` because they say *how*, not *what*.

## Owner's constraints

- TypeScript on Node. Playwright for the browser. No .NET dependencies.
- An LLM agent drives navigation; use the Anthropic SDK. Check current SDK docs before choosing
  models or APIs.
- Deterministic code checks wherever a rule can be verified without an LLM. LLM for navigation and
  judgment only.
- Engine is a library; the CLI calls it.
- Developed on Windows, deployed to a Linux VPS (Docker). Must run on both.
- Build step 1 is a thin end-to-end slice: CLI → demo store → one check (VAT) → both reports.

## Checked on 2026-12-05 (re-check before relying on it)

- Opus 5.5 `claude-opus-5-5`: $4 in / $20 out / $5 5-minute cache write / $0.20 cache read per MTok.
  Sonnet 5.5 `claude-sonnet-5-5`: $2 / $10 / $2.50 / $0.10.
  Haiku 5.5 `claude-haiku-5-5`: $0.10 / $0.50 / $0.125 / $0.01 up to 100K prompt tokens,
  5x above.
- Opus 5.5: thinking cannot be disabled; effort defaults to `medium`; forced `tool_choice` is
  rejected; thinking blocks require append-only history.
- Image cost: ceil(width/28) × ceil(height/28) tokens.
- Packages: `@anthropic-ai/sdk` 1.17.0, `playwright` 1.65.2, `zod` 4.6.7, `yaml` 2.9.1,
  `tldts` 7.6.4, `typescript` 7.0.2, `tsx` 4.23.15, `vitest` 5.1.2, `@biomejs/biome` 2.6.10.
  Node 24 LTS.
- Playwright: `page.ariaSnapshot({ mode: 'ai' })` and `page.getByRef()` exist in 1.65.2. Windows 11+
  is the listed minimum. Docker image `mcr.microsoft.com/playwright:vX.Y.Z-noble` runs as root by
  default; use `pwuser` for untrusted sites. Confirm a tag matching the library version exists.
- npm names `sell-ready` and `meyar` returned 404 (unclaimed).

## Proposed in the 2026-12-05 plan (not yet approved)

- Own tool-use loop on the Messages API; code safety gate between the model and the browser; one
  short conversation per mission; model configurable, default `claude-opus-5-5`.
- npm workspaces: `packages/engine` (rule packs in `packs/sa/`), `packages/cli`,
  `fixtures/demo-store`.
- Arabic fonts must be added to the Linux image so layout results match across systems.
- Cost estimate per scan, unmeasured: Opus 5.5 $2–3 typical, $6+ on difficult stores.

## Decided by the owner on 2026-12-05

- Contact details: only a developer-supplied phone and email; nothing invented, nothing submitted
  without them.
- Test mode: in v1, pays with the test card.
- Agent skills: one shared skill in v1 for Claude Code, Codex, OpenCode and agy. No plugins, no MCP
  server.

## Notes for planning the safety and test-mode design

- Code, not the model, fills contact and card fields; mask them before any screenshot is saved or
  sent to the model.
- Card fields are often in a payment provider's cross-origin frame. 3-D Secure usually redirects
  elsewhere and should end as "could not test".
- The one-payment limit must survive crashes: record the attempt before clicking pay.
- Build test mode after the safety gate passes its trap fixtures.
