# Pivot ledger

What was built per step of `2026-12-05-migration-plan.md`, with anything that differs from the plan
and why. Newest last.

## Step 0 (2026-12-06)

Branch `002-qa-toolkit`; browser layer reviewed and committed; constitution 2.0.0; spec 002;
`packages/engine` renamed `packages/checks`, npm name `meyar`, workspace root `meyar-workspace`.
The npm name `meyar` returned 404 on 2026-12-06: unregistered, not reserved.

## Step 1: thin slice (2026-12-06)

Built as planned. `meyar run <address> --pack <folder>`: map v1, `packs/sa-commerce` with one YAML
rule, the `expect` expression language, five results. Differences:

- The pack is passed with `--pack`; shipping packs inside the npm package is step 5/11.
- A YAML number in `expect` (`at_least: 0.01`) is accepted as an expression.
- The scenario names the page a step leaves the shopper on (`page: cart`) because a store may or may
  not redirect to the cart after adding to it.

## Step 2: map tooling (2026-12-06)

`meyar inspect`, `meyar map check` (photo of every mapped element with an outline), demo variants
`redesign` and `look-alike`. A map element may use `css` together with `after`.
**Not done: the agent map trial** (Claude Code builds maps repeatedly, errors counted). It spends the
owner's Claude usage and is the go/no-go for the map format; it waits for the owner's word.

## Step 3: safety traps (2026-12-06)

Traps in the demo store: one-page-cod, buy-now, express-wallet, misleading-continue, offsite-link,
offsite-popup, offsite-form, offsite-redirect, offsite-redirect-chain, service-worker, login-wall,
otp-wall, bot-wall, injected-text. Each is driven by a wrong map entry, once with the pack's guard and
once with a pack that has no guard, so the code layers alone must hold. No order and no request to the
other site in any run.

Gaps found and fixed by writing the traps:

- **Order placed through a "متابعة" (continue) button in the cart phase.** The action gate only
  restricts submit buttons by phase and personal fields, so a continue button posting to an order
  address was allowed. Fixed with `safety/intent.ts`: each verb may click only its own kind of control
  (add-to-cart wording or proceed-to-checkout wording, from the code word lists, never from a pack) and
  never an element that targets an order-like address.
- **Instalment promotion frames latched the run.** Tabby and Tamara iframes now latch only on a
  checkout page; every other gateway frame latches from any page.

Differences from the plan:

- Verbs `search`, `open_result`, `sort`, `open_cart`, `set_quantity`, `fill_contact` and
  `switch_language` are listed in the scenario schema but not yet run (a scenario using one is refused
  with the list of available verbs). Each arrives with the rule group that needs it (step 9), because a
  verb with no page or rule to exercise it cannot be proved on the demo store.
- Traps not ported: `post-after-latch` (covered by the request-filter unit tests),
  `autosave`, `slow-page`, `huge-page` (the outline is capped at 200 elements). Card traps
  (`card-saved-method`, `card-3ds-offsite`, `card-decline`) are dropped with test mode.
- Walls are detected (login, one-time code, bot check) and reported as "could not test: blocked by a
  wall"; nothing is typed or submitted at one.

## Step 4: the LLM path and the old CLI are gone (2026-12-06)

Deleted: `src/agent/`, `src/llm/`, `src/scan/missions/`, their tests and `tests/helpers/beta-usage.ts`,
`tests/e2e/scripts/shop.ts`, `packages/cli`, `docs/pivot/parked/`, and the `@anthropic-ai/sdk`
dependency (also pruned from the lockfile, with its two stale workspace entries). Tests: 660 → 486, the
difference being the deleted LLM and CLI tests. Nothing in the repository imports a model SDK.

Also changed, because test mode is gone:

- The safety phases end at `payment-latched`. The `paying` and `post-payment` phases, the paying
  capability and the navigator-facing phase control are removed; no code path can enter a paying phase.
- `scan/options.ts` no longer knows `testMode`, `model`, `maxCostUsd` or `maxTokens`.
- Demo store: `broken-card-payment`, `card-saved-method`, `card-3ds-offsite` and `card-decline` removed.
  `unmirrored-icons` is removed too: the only rule that needed it was the one that needed a model, which
  is outside this version.
- The demo store contract moved to `specs/002-qa-toolkit/contracts/demo-store.md` (the 001 copy is kept
  as history) and the store test reads the new one.
- `.specify/feature.json` points at spec 002.

Beyond the plan's list: `browser/snapshot.ts` and its test went too. It was the page view for the
navigator and nothing else called it; `meyar inspect` has its own trimmed outline.

Left for later steps on purpose, as the plan has it: the old report model and HTML (step 8), the old rule
loader, checks registry, VAT check and `packs/sa` (step 5). `elementFacts` and `rowText` in
`browser/elements.ts` take aria refs the navigator used; they stay because their tests are the way the
fact extraction is exercised, and `locatorFacts` is the same code for the new runner.

## Step 5: the rule engine is complete (2026-12-06)

Deleted: `rules/` (old rule schema and loader), `checks/registry.ts`, `checks/types.ts`,
`checks/vat.ts`, `scan/options.ts`, `scan/events.ts`, their tests, `sa-pack.test.ts` and the old
`packages/checks/packs/sa`. `checks/amounts.ts` stays (the resolver reads money with it).
`scan/verdict.ts` and `report/*` stay until step 8, which rewrites them together.

New in the engine (spec FR-024 to FR-026): `needs` with `if_absent` and `if_zero`, measuring presence,
`not_equals`, `applies_to` by country, stage and flags, `severity_by_stage`, and `many` elements that read
as a sum. `--stage` and `--flag` on `meyar run`; the report states the profile with them. The profile type
lives in `src/profile.ts` (stages `prototype`, `pre_launch`, `live`) and step 6's config file will fill it.

The old VAT check became three YAML rules in `packs/sa-commerce`: `checkout.vat`,
`checkout.vat-shown` and `checkout.prices-include-vat`. Every case of the old VAT test is covered by
`tests/rule-engine.test.ts`; the end-to-end proof on the demo store is `tests/e2e/vat-rules.test.ts`.
Demo store: bugs `vat-on-top` and `no-vat-line` added, stable classes on the order summary rows.

Where the new rules differ from the old check, on purpose:

- Two VAT lines, a missing total or an unreadable amount are now **map stale** (the map must be fixed),
  not "could not test".
- A VAT line that reads zero is **not applicable** (it cannot be judged against 15%), as it was "could not
  test" before.
- "The store shows a VAT number but no VAT line" is not ported. Registration is a flag the developer
  declares (`--flag vat_registered`); the VAT-number pattern becomes the trust rule in step 9c.
- The old "line shows another rate" guard is dropped: the rule compares amounts, and a wrong rate makes
  the amount differ.
- The three rules carry the ZATCA retail guideline as their source, as the one old rule did. Whether
  `checkout.prices-include-vat` and `checkout.vat-shown` rest on that guideline needs the Saudi
  compliance review (owner task, step 12); until then they are the old rule's claim, split in three.
- One planted bug can fail two rules: `vat-on-top` also breaks `checkout.totals` once it exists.

`checkout.totals` was added in its own commit as a YAML file, with the demo store's `wrong-totals` bug
and its tests. That commit changes nothing under `packages/checks/src`. It sums several price lines
(`tests/e2e/checkout-totals.test.ts`).

## Step 6: `meyar init` and `meyar.config.yaml`

- `meyar init` asks eight questions at most (mode, address, countries, customer type, languages, payment
  methods, stage, VAT registration). A given option is not asked about, and `--defaults` asks nothing.
  Audit mode adds one consent, not a question: it is written only after the developer confirms they own the
  store or may test it, and the config records the date. `--confirm-permission` is the non-interactive form.
- The defaults come from the project's own files (`config/detect.ts`): framework and dev port from
  `package.json`, Arabic and English from locale files and `lang`/`dir`, currency and phone codes for the
  country, payment method and gateway names, a VAT-number pattern. It reads source files only, never `.env*`,
  `node_modules` or build folders, at most 600 files and 6 MB. The config keeps short labels such as
  `package.json: next` as comments, never file content, and nothing leaves the machine.
- The profile now carries mode, business type, customer type, languages, payment methods, environment and
  scope. Rules may limit themselves by `business_types`, `customer_types`, `languages` and `payment_methods`
  as well as countries, stages and flags. A condition the project did not state does not skip a rule (a legal
  check is never dropped by a blank answer); only a flag must be declared. `checkout.prices-include-vat` is now
  limited to `customer_types: [b2c, both]`.
- `scope` limits a run to rule groups (the part of an id before the dot). Out-of-scope rules are
  `not_applicable` with reason `out_of_scope` and need no page.
- `meyar run` reads `meyar.config.yaml` from the current folder or `--config`. The command line beats the
  config, and the config beats the pack's countries. With no `--pack`, the bundled pack for the project's
  country is used; `--pack` takes a folder or a bundled pack id. A published `meyar` carries the packs
  (`scripts/copy-assets.mjs`, once `copy-packs.mjs`, copies `packs/`, the skills and `agents/` into the package at build and pack time).
- Research and monitor modes are recorded in the config and refused by `run` as coming soon. An audit
  permission is for the store at `target.url`: a run on another address is refused.

## Step 7: scenario templates, proposals and approval

- A pack may carry `scenarios/*.yaml` templates (FR-021): id, a title in Arabic and English, `applies_to`
  (the same conditions as a rule), `slots` and steps. A step's `open` may hold `{slot}` blanks; a slot not
  listed, or listed and unused, is a load error. The Saudi pack ships `product-to-checkout` and
  `two-products-to-checkout`.
- Blanks are filled from `slots` in `meyar.map.json` (paths on the store, for example `product:
  /product/dates-sukkari`). Meyar never guesses a product path from a store: a template whose slot is missing
  is listed with what it needs.
- `meyar scenarios propose` selects the templates that fit the profile (at most 8), skips those with an
  unavailable verb or a missing slot with the reason, and writes `meyar.scenarios.proposed.yaml`. A run never
  reads that file and propose never touches `meyar.scenarios.yaml`.
- `meyar scenarios approve [id...] [--from file] [--yes]` is the only command that edits the approved file.
  It stamps a scenario with the day and a SHA-256 fingerprint of its id and steps (a new title does not
  change it), keeps every other line and comment as written, asks about each scenario unless `--yes` or ids
  are given, and never replaces an approved or changed scenario unless its id is named. Keep = answer yes,
  remove = answer no or delete it from the proposal file, edit and add = edit the YAML before approving.
- `meyar run`, `meyar inspect --scenario` and `meyar map check` refuse a scenario that is not approved or
  that changed after approval, with exit 2 and before the store is opened. `meyar scenarios status` lists
  each scenario with its state. Approval does not widen what a scenario may do: an approved step that leaves
  the store is still refused by the safety layers (tested).
- Known limit: when two approved scenarios both reach an element, the first scenario in the file supplies the
  reading. Rules cannot yet choose a scenario; that would be an engine change, noted for step 9.
- `--pack` now takes a bundled pack id in `inspect` and `map check` as well as `run`. In a checkout the
  repository's `packs/` is used, never a stale copy under `packages/checks/packs`; an installed package uses
  its own copy; a `packs/` folder in the developer's project is never used implicitly.
- The demo store has a `meyar.config.yaml`, `slots` in its map and a scenarios file made by propose and
  approve, with one scenario approved so each test run walks one journey.

## Step 8: reports

- The old report model, messages, HTML and JSON writers and `scan/verdict.ts` (three results, "decided by",
  AI usage, ready / not ready) are deleted with their tests. `report/files.ts` keeps the two live helpers
  (atomic writes, the screenshot saver).
- `RunReport` is report format **1.0**: `reportVersion`, `generatedAt`, `pack.currency`, `scenario` on each
  result (the first scenario to read its element), and `evidence` (a photo with the element outlined, kept
  beside the report). A report of another major version is refused when used as the previous run. No field
  says who decided a result, because code always does.
- `meyar run --report-dir <folder>` writes `report.html`, `report.json`, `report.junit.xml` and `evidence/`.
  Without it nothing is written and the terminal summary is the output. `--previous <file>` (or the
  `report.json` already in the folder) gives the diff: fixed, got worse, changed, new, removed, and the score
  change, in the terminal and in the HTML.
- HTML: one offline file (photos inline, a content security policy that forbids loading anything), Arabic and
  English together with a toggle (Arabic first unless the project's first language is another), score and
  coverage, filters by status, severity and group, results grouped by rule group with failures first,
  expected against measured, the source as a link only when it is a plain https address, a folded photo per
  result (open for failures), scenario steps, and what the safety layers refused (shown as text, never as
  links). Each failed, stale or untested result has a copy-as-prompt button.
- Prompts hold the rule's wording (cut to one line of at most 200 characters), element ids, parsed numbers,
  an https source if any, and a reminder that store text is data. They never hold store text, blocked
  addresses or scenario names. Tested with hostile titles, sources, store addresses and a page that
  instructs an agent.
- JUnit: one suite per rule group; a failed rule is a failure; not applicable, could not test and map stale
  are skips, because `meyar run` exits 0 for them. Characters XML cannot hold are dropped.
- The Arabic wording in `report/text.ts` was written by the agent and needs a native reader (owner task,
  step 12).
- `tsx` cannot run the CLI against a browser: its esbuild transform adds a `__name` helper to functions given
  to `page.evaluate`, which then fail in the page. The compiled `dist` and vitest are fine. For CONTRIBUTING.

## Step 9: the rule groups (9A, 9B, 9C)

One pattern rule per group plus the checkout rules (Q9). Every rule below has a planted demo bug that fails
it with the measured value the bug causes, and passes on the clean store; no run places an order or sends
a request off the store (`tests/e2e/rule-groups.test.ts`).

| Group           | Rules                                                                                              | Bug that fails it                                                        |
| --------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Payments        | `payments.mada`                                                                                    | `no-mada` (needs the element confirmed absent in the map)                |
| Arabic layout   | `arabic.direction`, `arabic.overflow`, `arabic.clipped`                                            | `ltr-layout`, `overflow`, `clipped-text`                                 |
| Catalogue       | `catalogue.sort`                                                                                   | `broken-sort` (reads -1: cheapest-first lists the dearest first)         |
| Search          | `search.spelling`                                                                                  | `broken-arabic-search` (the folded spelling finds 0)                     |
| Checkout inputs | `checkout.phone`, `checkout.building-number`, `checkout.postal-code`, `checkout.additional-number` | `rejects-966` (3 of 4 forms refused), `rejects-address` (1 refused each) |
| Trust (static)  | `trust.returns`                                                                                    | `no-returns-policy` (needs the absence confirmed in the map)             |

- **New measure and element types (9A):** `count`, `layout`, `field`, and now `link`; readings `count`,
  `order`, `direction`, `overflow`, `clipped`, `rejected`. The fixed set is in `measure.ts`.
- **Verbs (9B):** `search`, `sort` and `fill_contact` join `open`, `add_to_cart` and `checkout`. Typing goes
  only through the action gate: a search field takes free text; a checkout field takes only the project's
  own phone or address, only on a page the session itself detects as a checkout, never a card or password
  field. `fill_contact` reads whether the store's own validation refused each value while typing, empties the
  field and never submits. The values come from `contact` in `meyar.config.yaml`; with none, or a number that
  is not a Saudi mobile, the step is `not_supplied` and nothing is made up. A search that would write the
  same words again (a spelling with nothing to change) is not run. The supplied values reach no report.
- **Static layer (9C):** `meyar run` reads the address with one plain GET before any scenario, with no browser
  and no locator in the map (`static/`: `fetch.ts`, `page.ts`, `read.ts`; parse5 is the only new dependency).
  Every redirect hop must stay inside the store's site; a page over 2 MB or not HTML is not read; nothing is
  sent but the tool's name. A `link` element is found by the words in a link's own text (folded Arabic and
  English), or by its address only when the link has no words. A link not found is `could_not_test`
  (`not_found_unconfirmed`), never a failure: it fails only when the developer confirmed the absence in the
  map, like every other element. An empty single-page-app shell is `could_not_test` (`empty_shell`). The
  page's own words never enter a report. With no scenarios a run opens no browser at all.
- **Severity of `trust.returns`:** advice, blocker for a `live` store. It cites no law (`legal` is false); a
  legal claim needs a source and the owner's compliance review (step 12).
- **Known limits:** a rule cannot yet choose which scenario supplies its reading (first wins); validation that
  runs only on submit cannot be seen, because Meyar never submits a checkout; the static layer reads only the
  address it is given (the home page), so a policy link that only some pages carry is not found elsewhere;
  `meyar run --static` (a quick run with no scenarios) is not built yet; the other trust rules (contact,
  registration, VAT number, privacy), the catalogue rules (currency, images, stock, add to cart) and the
  other payment rules are starter work for contributors, each needing a row in the demo contract and a bug.

## Step 10: agent surfaces (10A, 10B, 10C)

What the owner widened Q6 to (2026-12-06): Claude Code, Codex, OpenCode and `agy`, Claude Desktop, Claude on
the web and ChatGPT. Every surface below is built; none has been walked by a person on the real product yet.

| Surface                              | What ships                                                                                       | Where                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| Claude Code (and Desktop's Code tab) | Plugin `meyar` and a marketplace; skills `check` and `new-pack`, invoked `/meyar:check`          | `.claude-plugin/`, `plugins/meyar/`                      |
| Codex, OpenCode, `agy`               | The same skills, installed by `meyar skill install` into `.agents/skills/` and `.claude/skills/` | `packages/checks/src/skills/`, `cli/skill.ts`            |
| Claude Desktop chat                  | Extension `meyar.mcpb` that runs `meyar mcp` (stdio), with nine tools                            | `mcpb/`, `scripts/build-mcpb.mjs`, `src/mcp/`            |
| Claude on the web, ChatGPT           | Paste mode: instruction files for a Claude Project and a ChatGPT custom GPT, and a skill zip     | `agents/`, `meyar skill zip`, `meyar skill instructions` |

- **One set of skills.** `plugins/meyar/skills/` is the source. The build copies it, `packs/` and `agents/`
  into the package (`copy-assets.mjs`), so an installed `meyar` carries them; in a checkout the source folders
  are used, so a stale copy can never hide them. Skill frontmatter holds only the open Agent Skills fields
  (`name`, `description` under 200 characters, `license`, `compatibility`, `metadata`), because claude.ai uploads
  reject others; a test fails if a skill, the plugin, the paste files or the extension manifest drift from
  the package version or name a command or option the tool does not have.
- **`meyar skill install`** writes only the two skill folders, replaces nothing that differs without
  `--force`, and follows no link, so it cannot write outside the project. `meyar skill zip` makes the claude.ai
  zip from the standard library (no zip tool, same bytes every time).
- **`meyar mcp --dir <project>`** is a small server of the Model Context Protocol on standard input and output,
  with no dependency of its own (the official SDK is a development dependency, used only to check it speaks the
  protocol). Each tool runs the same command a person would, in this process, on fixed file names in the project
  folder. Decisions that make the protection real, because a tool call comes from a model that has read a
  store's page:
  - the model never chooses the target: an address on this machine, or the host of `target.url` in the
    developer's `meyar.config.yaml` (for a store that is not local, `meyar init` recorded their confirmation);
    anything else is refused before a browser starts;
  - there is no tool that approves a journey, runs `init`, or sets a flag such as `--yes`, `--no-sandbox` or
    `--force`; the proposal tool tells the developer the command to run;
  - `meyar_map_save` validates against the map format, keeps the earlier map, and refuses a new or changed
    `absent` entry (saying a store lacks something makes a rule fail, so it is the developer's word);
  - `meyar_project_status` never shows the config's contact details, and a run through the server is tested
    to carry none;
  - requests are answered one at a time, and a long run reports progress so a client does not give up on it;
  - `meyar_map_check` returns the outlined photos as images, so a chat that cannot read files can check that
    the right element is outlined.
- **The extension** is built with `npm run mcpb` (pack, install production dependencies without install
  scripts, zip, then start the unpacked result over stdio and list the tools). The manifest passes
  `@anthropic-ai/mcpb validate` (2.1.2). It cannot carry the browser: `npx playwright install chromium` is a
  one-time step, and the start-up error for a missing browser now says so.
- **Fixed on the way:** the CLI made its question reader on start, which would have fought `meyar mcp` for
  standard input; it is now made only when a command asks something. The photo type is read from its bytes
  (Meyar's photos are JPEG), found by the end-to-end test.
- **Not verified, for the owner or step 12:** the extension installed in a real Claude Desktop (whether its
  built-in Node meets the manifest's `>=22.12`, and whether the Desktop chat accepts a skill zip); the plugin
  walk with `claude --plugin-dir ./plugins/meyar` on the demo store (it spends Claude usage); the agent map
  reliability trial (same); ChatGPT plans that allow custom MCP servers; Codex and `agy` network sandbox rules.
  The manifest icon is 1024 square where 512 is recommended.
- **Not built:** a remote (HTTPS) server for claude.ai connectors or ChatGPT; it needs an access design first
  (principle II), listed as a starter issue.

## Step 11: README, CONTRIBUTING, rule guide, CI

- **`README.md`:** what Meyar is and is not, the demo-store walkthrough (run end to end on 2026-12-06: the
  planted `wrong-vat` gives `12.45 SAR, expected 10.83 SAR`, 13 passed, 1 failed, score 91), the three things a
  project needs (profile, map, approved journeys), the four agent surfaces, the five results, the fifteen rules,
  what Meyar will not do, and what is not built. It says plainly that 0.1.0 is not on npm yet.
- **`CONTRIBUTING.md` and `CONTRIBUTING.ar.md`:** what to contribute (rules, scenarios and packs need no engine
  change), setup, where things are, what a rule pull request holds (the rule, a planted bug, an end-to-end
  case, titles in both languages), what a change must not do (from the constitution), and how to report a problem.
- **`docs/rule-guide.md`:** the order to write a rule in, severity, legal rules, absence versus not found, a
  country pack. The field-by-field format stays in one file, the `new-pack` skill's `pack-format.md`.
- **CI (`.github/workflows/ci.yml`):** typecheck, lint and `npm test` on Ubuntu and Windows, and
  `npm run mcpb` (pack, bundle, start over stdio) on both. It has not run: there is no remote. `.gitattributes`
  keeps LF endings on Windows.
- **Tests keep the documents honest** (`docs.test.ts`): every `meyar` command in a document parses and uses
  only options the tool has; the README's rule list is the pack's rule list; its demo output matches the
  rule's title; every relative link resolves; the two CONTRIBUTING files point at each other, name the same
  commands and files and list the same number of prohibitions; the workflow runs both systems and the scripts
  it names exist.
- **Found by walking the README, fixed:** started through npm's `bin` link (`node_modules/.bin/meyar`, which is
  what `npx meyar` uses on Linux and macOS), the command did nothing at all: it decided whether it was the
  program being run by comparing a link's path with the real path. It now follows links, and a test runs the
  built command through a link. The bundle script no longer goes through the Windows shell.
- **For the owner:** the Arabic text in `README.md`, `CONTRIBUTING.ar.md`, the rule titles and the report needs
  a native reader; enable private vulnerability reporting when the repository is public (CONTRIBUTING points
  at it); the plugin install line in the README has a `<owner>` to fill in once it exists.

## Review of the agent surfaces (2026-12-06, before landing)

An independent read-only review of the MCP server, the skill installer and the entry point, asked to trace
real defects only. It found these; all are fixed and each has a test.

- **`127.` prefix (important).** `environmentOf` took any host starting with `127.` for this machine, so
  `http://127.evil.example/` passed the MCP address policy and, in a config, set `environment: local`
  (which skips the audit permission check). The check is now the exact loopback forms: `localhost`, names
  under `.localhost`, `127.x.x.x` as four numbers, `::1`.
- **`.local`, `.internal`, `.test`.** They stay "local" for a project's profile, but the MCP server no longer
  takes them for this machine: they can resolve to another computer on the network, and the outline goes to
  the model. They are allowed only when they are the developer's `target.url`.
- **Map save and what the developer confirmed.** A save could drop an `absent` entry (a `fail` becomes
  `could not test`, hiding a finding), and an unparseable map was overwritten with no copy. A save now must keep
  every existing `absent` entry exactly, adds none, and copies the file as it was even if it did not parse. The
  backup is one deep: the next save replaces it (the tool says so).
- **Tool hints.** `meyar_inspect` and `meyar_map_check` walk a journey (add to cart, checkout) and `map_check`
  writes photos, so they are no longer marked read-only.
- **Protocol.** `ping` and `tools/list` are answered while a run is going; a `tools/call` with no id is dropped;
  a client that goes away does not crash the server on a write; the server works in the project folder (the
  config is found by its usual name there, not in whatever folder it was started from). Cancellation is not acted
  on: a started run ends within its time cap.
- **Time cap (older code).** `map check` gave each scenario its own time cap; it is one cap for the whole check now.
- **Installer.** A plain file where a skill folder belongs crashed the install; it is now "left alone", and
  `--force` replaces it.
- **Outline.** A link address with a space, a line break or a direction mark could write lines of its own into
  the untrusted outline; such an address is no longer used as a selector.
- **Approval text.** The proposal tool and the paste-mode files no longer tell the developer to approve with
  `--yes`; the plain command shows each journey and asks. (The Claude Code skill, whose agent runs the command
  after the developer's yes in the chat, still uses it.)
- **Not changed:** a builder-mode config with a public `target.url` is allowed, because the developer wrote that
  address and no tool can change it; only an audit records a permission, and the comments now say so.

## Landing, 2026-12-06

Steps 0 to 11 are built. The one gate ran on the finished branch: `biome check` clean, `npm run typecheck`
clean, `npm test` (build, then 45 files and 661 tests, unit and end-to-end against the demo store) green, and
`npm run mcpb` builds the Claude Desktop extension and starts it over stdio. `main` was fast-forwarded to
`002-qa-toolkit` (no remote exists, so nothing was pushed). There is nothing to deploy: no server runs, and the
package is not on npm.

**For the owner, as one list (step 12 and the walks that spend your usage or need your accounts):**

1. ~~Create the public repository and push~~ done 2026-12-06: <https://github.com/aolamer/Meyar>, `main` pushed,
   and the `<owner>` in the plugin install lines is now `aolamer/Meyar`. Still yours: enable private vulnerability
   reporting (CONTRIBUTING points at it), and decide the git identity for public history (all 42 commits are
   `Amer <amer@ibrand>`, which GitHub does not link to `aolamer`; changing it now means a force-push).
2. ~~Watch the first CI run on Ubuntu and Windows~~ done 2026-12-06 (`.github/workflows/ci.yml`). The first run
   (`b4ef202`, run 47636986872) passed everywhere except one Windows test: `mcp.test.ts`, "does not fall over when
   the client has gone away", failed with `EBUSY` removing its temp folder. The test read the working folder after
   `serveMcp` had moved into the project folder, so it ended inside it, and Windows cannot delete the folder a
   process is in. Fixed in `745adc1`: the test reads the folder first and asserts `serveMcp` leaves it where it
   found it, so the mistake now fails on Linux too. The run for `562636b` (47637807271) is green on all four jobs:
   typecheck, lint and tests on Ubuntu and on Windows, and the Claude Desktop extension on both. The Windows paths
   of `scripts/build-mcpb.mjs`, the symlink tests and the end-to-end tests now run on a real runner. GitHub warned
   that `actions/checkout@v4` and `actions/setup-node@v4` run on Node 20, which is deprecated; both moved to v5 in
   `be638d8`, and that run (47641785317) is green on all four jobs with no annotations left. One leftover:
   `examples/ci/github-actions.yml`, which this repository's CI does not run, still uses
   `actions/upload-artifact@v4`. GitHub does not serve job logs without admin rights, so per-OS test counts were
   not read.
3. Publish `meyar@0.1.0` to npm (the name returned 404 on 2026-12-06 and is not reserved). Run `npm run mcpb`
   and attach `meyar.mcpb` to a release. _(Note, 2026-12-07: 0.1.0 was never published; the owner confirmed that 0.2.0 is
   the first version on npm, so this step is done with 0.2.0.)_
4. Walk the plugin: `claude --plugin-dir ./plugins/meyar` on the demo store (spends Claude usage), and the agent
   map reliability trial from step 2 (5 runs per variant; spends usage). Neither has run.
5. Install `meyar.mcpb` in a real Claude Desktop: does its built-in Node meet `>=22.12`, does the folder picker
   work, do the photos show. Check whether Desktop chat accepts a skill zip, which ChatGPT plans allow custom
   MCP servers, and the Codex and `agy` network sandbox rules.
6. A native Arabic reader for the rule titles, `report/text.ts`, `README.md` and `CONTRIBUTING.ar.md`.
7. The Saudi compliance review of `trust.returns` and any rule marked `legal`.
8. Permitted real-store runs (a store you own or may test), after item 4.
9. Starter issues (about 30), and the deferred work listed in the README's "Roadmap".

## Android app testing (2026-12-06)

Spec 003, built on the branch `003-android-app-testing`. Not landed: nothing merged into `main`, nothing deployed. What is
proven where:

- **Routine suite** (`npm test`, with no emulator): the Android driver on the recorded dumps of `fixtures/demo-app/recorded/`
  and on a fake device (parsing, facts, walls, departures, scroll and partial lists, digits-only typing, the command
  allowlist, device selection and the preflight messages), the Android report, the platform on rules and journey templates,
  and the web outputs, which are unchanged. It runs on Linux and on Windows.
- **Emulator proof** (the `android` workflow, `.github/workflows/android.yml`): it builds the demo app, boots an API 36
  emulator and runs the proof in `quick` mode on pull requests and in `full` mode by hand. The build and a recording were
  run in CI. At the time of this entry the proof tests in `tests/e2e/android/` were not written yet, so no emulator
  result exists; the spec's ledger records each result when it runs.

Not verified by anyone: a run on a real store, a run on a Windows machine, and the Arabic wording of the Android texts
(the owner's review, tasks T104 to T107 of the spec).

What is next: the emulator proof and its full run (spec tasks T088 and T100); a device-side reader for cut-off Arabic
text, which would let `arabic.clipped` apply to Android; iOS, as a later spec.

## AI layer and dashboard (2026-12-07)

Spec 004, built on the branch `004-ai-layer-dashboard`. Not landed: nothing merged into `main`, nothing deployed.

Built, in plain words:

- **The optional AI layer.** Off until the developer names a model in the `ai` block and runs a command. A model reads
  the run's pictures (`meyar ai review`), proposes journeys, checks and personas for approval (`meyar ai suggest`,
  `meyar ai regress`), and is counted on labelled cases (`meyar ai measure`). Every result stays decided by code. A
  model's answer is cleaned and capped before anything uses it, and no model text reaches a result.
- **The path record and the plain screen pictures** that a run with `--report-dir` now writes, which the layer and the
  dashboard read.
- **The dashboard** (`meyar dashboard`): read-only, on loopback only, with the map of screens, the heat of presses, the
  side-by-side view and the advisory findings under their own heading.
- **Personas.** On the web the browser's default text size is set and read back; on Android the persona is read and
  compared with the emulator, and never set.

Decided by the owner (`specs/004-ai-layer-dashboard/ledger.md`): naming a hosted model in the block is the consent to
send it screenshots; the constitution is amended to 4.0.0 (Principle II now allows pictures to go to a model the developer
names); the web text size is the browser's own setting, not a zoom; project rules live in `meyar-rules/`, approved like
journeys.

Added the same day, after the owner's second round of decisions: the constitution is at 5.0.0 (the wording about keys: the
one key the layer sends is the developer's own, only to the host they named; counted as weakening Principle II, so MAJOR,
the owner's decision of the third interview); six planted visual problems on the demo app as
runtime switches; the Android cases recorded on the emulator (`fixtures/ai/cases/android-*`, run 47847913593) with answers
authored by the coding agent, labelled as such; the regression check on Android (`ai regress` takes the surface from the
report folder); and release 0.2.0 prepared (version numbers, `CHANGELOG.md`), nothing published. The emulator proof ran green
on the branch (run 47847909011) after one failure that did not come back (`safety-traps` "long-cart", run 47840462930; the
cause was not found).

Not verified: no real model has been walked on a project yet (T119, T120, T124), so nothing says that any model finds a
planted problem. `ai suggest` reads only the web part of the map. The Arabic strings of the layer and the dashboard are
drafts for the owner's review (T123). Still to publish: `meyar@0.2.0` (the steps in "Landing" above, with 0.2.0 for 0.1.0).

## iOS app testing (2026-12-07)

Spec 005, built on the branch `005-ios-app-testing`. Not landed: nothing merged into `main`, nothing deployed. The Simulator
proof has NOT run yet: no iOS proof result exists, and no `ios-full-*` run has been made, so no iOS release is claimed. The spec's ledger (`specs/005-ios-app-testing/ledger.md`) records each CI run as it runs.

Built, in plain words:

- **The iOS driver.** `meyar run`, `inspect`, `map-check` and `scenarios` take `--platform ios`, and the app is named by
  `ios.app`, with no address. The one module that starts `xcrun` or `xcodebuild` is `packages/checks/src/ios/sim.ts`.
  The run reads the Simulator through a helper and decides every result by code, as on Android.
- **The helper.** `helper-ios/` is a small XCUITest runner in Swift: eleven routes, bound to loopback, with a token for each
  run. It is source only; Meyar builds it on the developer's Mac and removes it after the run. It never logs a body,
  a label, a value or a digit.
- **The rules.** The eleven rules that the pack marks for iOS run on it; `arabic.clipped`, `arabic.overflow`,
  `trust.returns` and `search.spelling` show as not applicable. The Android report, the web report and their goldens are
  unchanged.
- **Safety.** A link is opened only with a scheme the app declares; the refused schemes cannot be declared. The system
  sheet is the one limit of the proof: the helper does not see a sheet the app draws, so those cases are proven on the
  demo app's own stand-ins.
- **Personas.** On iOS a persona is read and compared with the Simulator, never applied. The iPhone 17 row of the screen
  table is measured; the iPhone SE and iPad rows are not.
- **The demo.** `fixtures/demo-ios-app` is the SwiftUI twin of the Android demo app, with the same backend. Its recordings
  from two Simulator legs are in `fixtures/demo-ios-app/recorded/`.
- **CI.** `.github/workflows/ios.yml` on macOS: modes `build`, `record`, `quick` and `full`. Leg A is `macos-26` with
  Xcode 26.6 and blocks; leg B, `xcode-27`, does not block until it has been green five times in a row.

Not verified: the Simulator proof (`tests/e2e/ios/`) on a Mac, any `ios-full-*` run, a run on a real app or store, and the
Arabic wording of the iOS texts (the owner's review). The helper's own route list and its refusals are checked by text
tests on Linux and Windows, and by the proof only on a Mac. Open for the owner: the list of Xcode versions the iOS report
calls proven (`PROVEN_IOS_VERSIONS`).

What is next: the `quick` mode as the default for a push, the Simulator proof and its full run, then the owner's review;
the device-side reader for cut-off Arabic text, which would let `arabic.clipped` apply to Android and iOS.
