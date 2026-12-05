# Research: sell-ready v1

**Checked**: 2026-12-05. Re-check model, price and API facts before relying on them later.

## Evidence from local experiments

Run on Linux with Playwright 1.65.2 driving Chromium headless shell revision 1223. The matching
revision (1255) was not installed, so every result below must be re-proven by an automated test in
the first safety task. No files were written; both probes used local servers only.

| # | Probe | Result |
|---|---|---|
| E1 | `context.route` filter, same-site link that redirects to another host | **The other host was reached.** Playwright does not call the handler for redirect targets |
| E2 | CDP `Fetch` interception of document responses, failing off-site `Location` | Other host never reached: single redirect, two-hop chain and 307 POST |
| E3 | Same, for in-site redirects | URL, cookies, and the 307 method and body preserved |
| E4 | `page.ariaSnapshot({ mode: 'ai' })` + `page.getByRef()` | Works, including fields inside a cross-origin frame |
| E5 | Route filter refusing non-GET requests | Form POST, `fetch` with `keepalive` and `sendBeacon` never reached the server |
| E6 | `window.open` to another host with a route filter | Request seen and refused |

An earlier variant of E2 (`route.fetch` with `maxRedirects: 0`) also blocked redirects but sends
pages through Node's network stack, which bot protection may treat as a bot. Rejected for E2.

### Re-proven 2026-12-05 (`tests/e2e/proofs/browser-assumptions.test.ts`)

Re-proven on Linux with Playwright 1.65.2 driving **Chromium 159.0.8154.6, headless shell revision
1255** (the matching revision is now installed), against two `node:http` servers on 127.0.0.1; a
different port counts as the other site. Every experiment asserts what the servers actually received.

| # | Result |
|---|---|
| E1 | Confirmed: the other site received the request. `context.route` is not called for redirect targets, so the filter cannot refuse it |
| E2 | Confirmed: with the CDP `Fetch` guard the other site received nothing, for a single redirect, a two-hop chain and a 307 answering a form POST |
| E3 | Confirmed: in-site redirects keep the URL and cookies; a 307 keeps the POST method and body |
| E4 | Confirmed: `ariaSnapshot({ mode: 'ai' })` gives refs (`e…` on the page, `f…` inside frames) and `getByRef` fills and submits fields inside a cross-origin iframe |
| E5 | Confirmed: a form POST, a keepalive `fetch` and `navigator.sendBeacon` were all refused and never reached the server |
| E6 | Confirmed: the `window.open` request was seen by `context.route` and refused; the other site received nothing |
| WS | New proof: `context.routeWebSocket` refuses a WebSocket so the server never sees the upgrade, and closing the server-side route sends a real close frame (opcode 8) to the server |

Notes for the safety layers: the `routeWebSocket` predicate receives the `ws://` origin, so scope
checks must compare WebSocket origins, not `http://` ones; a document navigation aborted by the
request filter destroys the page's execution context, so code must reload before running script
again; the WebSocket close handshake needs a server reply to the close frame before the socket ends.

Not yet probed: Windows behaviour. The Chromium sandbox is proven in R8.

## R1. How the agent runs

- **Decision**: our own tool-use loop on the Messages API.
- **Rationale**: the safety gate, budget meter and recording sit between every model decision and the
  browser.
- **Alternatives**: SDK tool runner (beta, less control between turns); Managed Agents (session
  history, including store screenshots, kept by the provider; runtime billed); Claude Agent SDK
  (generic tools, harder to bound); computer use (coordinates are harder to vet before acting).

## R2. Model and request settings

- **Decision**: `claude-opus-5-5` by default, `--model` to change. `output_config.effort: "medium"`
  set explicitly and constant within a conversation. `max_tokens` 8000 for navigation turns.
- **Rationale**: it is the documented starting recommendation. Its default effort is `medium` and
  thinking cannot be disabled.
- **Alternatives**: Sonnet 5.5 and Haiku 5.5 are compared on the demo store before release; the owner
  picks the default from measurements.

Re-checked on 2026-12-05 against the pricing page: the 1-hour cache write column and the three
models that only appear after a service fallback were added. The other prices are unchanged.

| Model | Input | Output | 5-min cache write | 1-hour cache write | Cache read |
|---|---|---|---|---|---|
| `claude-opus-5-5` | 4 | 20 | 5 | 8 | 0.20 |
| `claude-sonnet-5-5` | 2 | 10 | 2.50 | 4 | 0.10 |
| `claude-haiku-5-5` (prompt ≤ 100K) | 0.10 | 0.50 | 0.125 | 0.20 | 0.01 |
| `claude-haiku-5-5` (prompt > 100K) | 0.50 | 2.50 | 0.625 | 1 | 0.05 |
| `claude-opus-5`, `claude-opus-4-8` (fallback only) | 5 | 25 | 6.25 | 10 | 0.50 |
| `claude-sonnet-5` (fallback only) | 2 | 10 | 2.50 | 4 | 0.20 |

USD per million tokens. Any other model name is priced at the highest rate of every column.

Sources: [models](https://platform.claude.com/docs/en/about-claude/models/overview.md),
[pricing](https://platform.claude.com/docs/en/about-claude/pricing.md),
[effort](https://platform.claude.com/docs/en/build-with-claude/effort.md).

## R3. API features used

- **Strict tools** (`strict: true`, every property required, nullable instead of optional). Forced
  `tool_choice` is rejected by this model, so `auto` is used and a turn without a tool call is handled.
- **Structured outputs** for judgments: `zodOutputFormat` from `@anthropic-ai/sdk/helpers/zod` with
  `output_config.format`.
- **Prompt caching**: top-level `cache_control: { type: "ephemeral" }`; minimum prefix 512 tokens.
- **Append-only history**: `system` and `tools` are built once per conversation, assistant turns are
  sent back exactly as returned, and nothing earlier is edited. One short conversation per mission
  keeps context small without trimming.
- **Refusal fallback**: beta endpoint, `fallbacks: "default"`,
  `betas: ["server-side-fallback-2026-07-01"]`. Cost is summed from `usage.iterations`, each at its
  own model's price. History after a fallback follows the documented keep/drop table. Not sent for
  Haiku 5.5.
- **Stop reasons**: `refusal` and `max_tokens` are checked before any tool runs.
- **SDK**: TypeScript ≥ 5, default 2 retries, `signal` carries the time cap.
- **Checked 2026-12-05** against the vendor documentation and the types of `@anthropic-ai/sdk` 1.17.0: the
  beta create endpoint, `betas` (sent as the `anthropic-beta` header, which the SDK also fills with
  `structured-outputs-2025-12-15`), `fallbacks: "default"`, the `fallback` content block,
  `output_config.effort`, top-level `cache_control`, and the error classes (static members of `Anthropic`).
- **To confirm in the first slice**: that the Zod helper accepts Zod 4. The documented limits on strict
  tools were not read verbatim; the design stays well under any plausible limit (≤ 8 tools).

Sources: [strict tools](https://platform.claude.com/docs/en/agents-and-tools/tool-use/strict-tool-use.md),
[structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs.md),
[caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching.md),
[prefix checks](https://platform.claude.com/docs/en/build-with-claude/preserved-thinking/prefix-checks.md),
[fallback](https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback.md),
[TypeScript SDK](https://platform.claude.com/docs/en/api/sdks/typescript.md).

## R4. Observing and acting on pages

- **Decision**: the AI-mode accessibility snapshot with element references (E4). Screenshots only for
  visual judgment or when the snapshot is not enough. The model has no tool that takes a URL or runs
  script.
- **Rationale**: an element reference can be inspected by code before it is used.
- **Limit**: a snapshot is capped by size; over the cap it is cut to the main region with a way to ask
  for more. The cap is tuned in the first slice.
- **Image cost**: `ceil(w/28) × ceil(h/28)` tokens; a 390×844 screenshot is 434.

## R5. Enforcing safety

- **Decision**: four independent layers, all in code.
  1. **Narrow tools**: the model can only name an element and an intent.
  2. **Action gate**: before any click, selection or key press, code reads the element and applies the
     phase rules in [contracts/agent-tools.md](contracts/agent-tools.md). Phases only move toward
     stricter.
  3. **Request filter** (`context.route`, service workers blocked): refuses off-site top-level
     navigation and any request from a second page or popup. After the payment latch it refuses every
     non-GET request and every navigation, and closes WebSockets (E5, E6).
  4. **Redirect guard** (CDP `Fetch`, document responses): refuses off-site redirects (E1–E3). It
     watches the one page the tool drives; layer 3 refuses every other page.
- Word lists, gateway signatures and shared-host rules live in code. Rule packs cannot change them.
- **Alternatives**: trusting a model classifier (violates Principle I); a local proxy (cannot tell a
  navigation from a resource inside HTTPS).
- **Residual risk**: a store whose harmlessly labelled button creates an order before any payment
  control appears. The gate narrows this; it cannot prove it away for every store.

## R6. What counts as "the site given"

- **Decision**: the registrable domain (`tldts`, private suffixes honoured). Listed shared hosts are
  narrower: path-scoped (for example `salla.sa/<store>`) or exact-host (for example
  `<store>.zid.store`). Loopback and IP addresses are scoped to the exact origin. One extra checkout
  host with `--allow-domain`.
- **To confirm on real stores**: where Salla and Zid checkouts actually live.

## R7. How the browser identifies itself

- **Decision**: the browser's own user agent with the product name and version appended. Phone view is
  set by viewport and touch (390×844), not by posing as another device.
- **Rationale**: Principle II forbids disguise.
- **Consequence**: some stores may block a headless browser; those checks are "could not test".

## R8. Browser sandbox and platforms

- **Decision**: Chromium sandbox on. If it cannot start, the tool explains how to enable it and needs
  an explicit `--no-sandbox` to continue.
- **Observed** on the Linux development server (Ubuntu 24.04,
  `kernel.apparmor_restrict_unprivileged_userns=1`), headless shell revision 1223, outside a
  container: `chromiumSandbox: true` failed to launch, `false` launched. Experiments E1–E6 therefore
  ran without the sandbox (Playwright's default).
- **Proven** 2026-12-05 with Playwright 1.65.2 (`tests/e2e/proofs/sandbox.test.ts` with
  `MEYAR_REQUIRE_SANDBOX=1`), same server: fails on the host; fails in
  `mcr.microsoft.com/playwright:v1.65.2-noble` as `pwuser` with Docker's default seccomp; **passes**
  there with `--security-opt seccomp=docker/seccomp_profile.json --init --ipc=host`. The profile is
  Playwright's `utils/docker/seccomp_profile.json` at tag v1.65.2 (Docker's default plus `clone`,
  `setns` and `unshare` for user namespaces).
- Linux image: `mcr.microsoft.com/playwright:v1.65.2-noble` (tag confirmed to exist), run as `pwuser`
  with `--init --ipc=host` and Playwright's seccomp profile, plus Noto Arabic fonts.
- Node 24 LTS for development; `engines` allows ≥ 22.12. Windows 11 is Playwright's listed minimum.
  [requirements](https://playwright.dev/docs/intro), [Docker](https://playwright.dev/docs/docker)
- The demo store serves its own Arabic font (OFL licence) so layout verdicts match across systems.

## R9. Extracting and judging amounts

- **Decision**: the model points at the elements for line items, shipping, fees, discounts, VAT and
  total; code reads their text, parses it (Western and Arabic-Indic digits and separators) and does
  the arithmetic. A fail needs the labels to agree with the roles; otherwise "could not test".
- **Currency**: accept `SAR`, `SR`, `ر.س`, `ريال`, `﷼`, `⃁` (U+20C1, added in Unicode 17.0) and the
  private-use code point `U+E900` used by a community riyal font. A symbol drawn as an image is judged
  by the model and labelled so.
  [Unicode](https://blog.unicode.org/2025/03/support-for-new-saudi-riyal-currency.html),
  [riyal sign](https://en.wikipedia.org/wiki/Saudi_riyal_sign)

## R10. VAT rule

| Observed | Result |
|---|---|
| VAT line = total × 15/115 (± 0.05) and product prices are inclusive | pass |
| Product price + VAT = amount charged (prices shown without VAT) | fail |
| VAT line matches neither calculation | fail |
| No VAT line, no VAT number | could not test (fail with `--vat-registered`) |
| Mixed or zero rates | could not test |

## R11. Test mode

- Card fields and the single pay action are handled by code; the model never sees card data. Fields in
  provider frames are reachable (E4).
- Before the pay click the attempt is written to `payment-attempt.json`. An existing attempt file in
  the output folder refuses a second run into it.
- Accepted card numbers must pass the Luhn check **and** match the published-test-card list.
- A redirect to a verification page on another site is refused by the guard and ends "could not test".

## R12. Files and formats

- Rule packs: YAML validated with Zod; errors give file, rule and line.
- Report: `report.json` (versioned schema), `evidence/` images, and a self-contained `report.html`
  with no script at all (language toggle in CSS, strict content security policy).
- Screenshots: JPEG quality 70.

## R13. Testing

- Vitest. A scripted navigator replaces the model for the routine suite, which is free and runs on
  every change. `verify:ai` runs the demo store with the model, costs money and reports it.

## R14. Packages

| Package | Version | Licence | Use |
|---|---|---|---|
| `@anthropic-ai/sdk` | 1.17.0 | Apache-2.0 | model calls |
| `playwright` | 1.65.2 | Apache-2.0 | browser |
| `zod` | 4.6.7 | MIT | validation, schemas |
| `yaml` | 2.9.1 | ISC | rule packs |
| `tldts` | 7.6.4 | MIT | site scope |
| `typescript` | 7.0.2 | Apache-2.0 | type check and build |
| `@types/node` | 24.x | MIT | Node types, matching the runtime |
| `tsx` | 4.23.15 | MIT | run in development |
| `vitest` | 5.1.2 | MIT | tests |
| `@biomejs/biome` | 2.6.10 | MIT or Apache-2.0 | lint and format |
| `ajv` | 8.20.0 | MIT | validates report.json against the report schema in tests |

Argument parsing uses `node:util`; the demo store uses `node:http`.

## R15. Cost per scan (estimate, not measured)

Assumes 45–70 navigation requests with about 5K new tokens, 20K cached and 500 output each, plus about
10 judgments. Opus 5.5: about $2–3, difficult stores $6 or more. The demo store's small pages should
cost less. The first slice replaces this with measured numbers.

## R16. The agent skill

- **Decision**: one template in the CLI package. `skill install` writes the same `SKILL.md` into both
  folder families, with `name` and `description` only.

| Agent | Project folder read | User folder read | Installed on the dev server |
|---|---|---|---|
| Claude Code | `.claude/skills` | `~/.claude/skills` | 2.1.337 |
| Codex CLI | `.agents/skills` | `~/.agents/skills` | no |
| OpenCode | `.opencode/skills`, `.claude/skills`, `.agents/skills` | `~/.config/opencode/skills`, `~/.claude/skills`, `~/.agents/skills` | 1.18.25 |
| Antigravity CLI | `.agents/skills` | `~/.gemini/config/skills` and others | 1.5.22 |

- **Rationale**: no single folder is read by all four. Where an agent finds both copies they are
  identical.
- **Alternatives**: a ready-made file kept in the repository (hardcodes name and version, against
  FR-007, and could point `npx` at a name not yet published); per-tool plugins (out of scope); a
  link between folders (unreliable on Windows).
- **Not verified**: loading the skill in any of the four. Claude Code frontmatter details were read
  as a summary.
- **Supply chain**: the npm name `sell-ready` was unclaimed on 2026-12-05. Whoever holds it is what
  `npx sell-ready` runs, so the owner must hold it before any instruction to run it is released.
- **Testing before release**: checked offline with npm 10.9.4 and a throwaway package:
  `npx <name>@<version>` ran a build installed into the folder from a packed file; another version, or
  an empty folder, went to the registry.

Sources: [Claude Code](https://code.claude.com/docs/en/skills.md),
[Codex](https://learn.chatgpt.com/docs/build-skills.md),
[OpenCode](https://opencode.ai/docs/skills.md),
[Antigravity](https://antigravity.google/docs/skills).

## R17. Running inside an agent's limits

- **Observed in docs**: Claude Code runs a foreground shell command for 2 minutes by default and 10
  at most; background runs are possible, with limits in unattended sessions
  ([tools](https://code.claude.com/docs/en/tools-reference.md),
  [variables](https://code.claude.com/docs/en/env-vars.md)). Codex CLI has network access off by
  default ([approvals and sandbox](https://learn.chatgpt.com/docs/agent-approvals-security.md)).
  OpenCode and Antigravity limits were not checked.
- **Decision**: the skill asks for a background run, otherwise `--max-minutes 8`. The engine writes
  the full result list at the start, every rule `interrupted`, and updates it after each mission, so a
  killed run still leaves usable files (FR-058). A blocked network or browser gets a plain message.

## R18. Output a coding agent can safely read

- **Decision**: code builds `summary.json` from pack wording, fixed codes and numbers only
  ([schema](contracts/summary.schema.json)). Standard output and error follow the same rule: library
  error messages, which can quote page elements, are mapped to codes, and their detail goes only to
  `debug.log` in the report folder.
- **Rationale**: instructions hidden in store text cannot be reliably filtered, so none is passed on.
- **Limit**: an agent can still open the full report against the skill's instruction.

## R19. Confirming test mode

- **Decision**: the command requires an interactive terminal and the typed host name of the store. No
  option or environment variable skips it. The engine library takes test mode from its caller, and the
  automated tests use the engine.
- **Consequences**: no test mode from pipelines. Some Windows shells (mintty, as in Git Bash) may not
  count as a terminal; use Windows Terminal or PowerShell.
- **Limit**: an agent that opens a pseudo-terminal and types the name gets past it.
- **Alternatives**: a confirming flag or variable (an agent can set it); a consent file served by the
  store (heavier, worth revisiting if the limit matters).
