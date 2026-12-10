# Contract: the commands

Help lines are added to `HELP_TEXT` in `packages/checks/src/cli/args.ts`. The docs tests compare every command and flag
in the docs with them.

## `meyar explore`

```text
meyar explore <address> [options]                   find the pages and elements, and propose the map and the journeys
meyar explore --platform android|ios [options]      the same for the app: its start screen and the links you list
```

| Option | Values | Notes |
|---|---|---|
| `--pack <folder\|id>` | as for run | The pack must have `explore.yaml`, or the exit is 2. |
| `--config`, `--map`, `--scenarios` | as for run | `--map` is the accepted map it compares with. `--scenarios` holds the approved journeys it may walk. |
| `--out <folder>` | default `meyar-explore` | The exploration folder. |
| `--proposal-out <file>` | default `meyar.scenarios.proposed.yaml` | The proposed journeys. |
| `--interest <group>` | repeatable | Overrides `explore.interests`. |
| `--language <code>` | repeatable, exists | Overrides `explore.languages`. |
| `--cart <yes\|no>` | | Overrides `explore.cart`. |
| `--pages <n>` | 1 to 200 | Overrides `explore.pages`. |
| `--max-minutes <n>` | 1 to 60 for explore | Overrides `explore.max_minutes`. |
| `--first <path\|link>` | repeatable | Overrides `explore.first`. |
| `--never <path>` | repeatable | Overrides `explore.never`. |
| `--defaults` | exists for init | Asks nothing; uses the kept answers or the defaults. |
| `--platform`, `--serial`, `--udid`, `--confirm-production`, `--production-scope` | as for run | Apps only, under the rules of spec 006. |
| `--no-sandbox`, `--json` | as for run | |

The proposed map always goes to `meyar.map.proposed.json`, beside `--map`. The new options are refused on every other
command, with the existing pattern: "--cart goes with explore."

**Audit mode**: the address must be the store that the confirmed permission names, the same check `resolveRun` makes
for a run (FR-001). This also closes a gap: web `inspect` and `map check` do not check it today. This spec does not
change them; that is recorded as a follow-up.

**The first run for a project**: the interview runs when the config has no `explore:` block, the input is a terminal,
and `--defaults` is not given. It asks six questions, writes the `explore:` block into the config while keeping its
comments, and prints `Saved your answers in meyar.config.yaml (explore).` With no terminal it prints
`No questions asked: using the defaults (no explore section in meyar.config.yaml).`

**Terminal summary** (English, like every terminal line today):

```text
Explored http://127.0.0.1:4100 in 1m 42s: 14 pages opened (budget 30), 37 links not followed (action 6, robots 2, variant 21, kind full 8).
Presses: none.
Proposed: 15 elements, 6 slots, 4 journeys. Ties: 1. Not found: 2. Not looked for: 6 (cart not allowed).
Map: meyar.map.proposed.json   Journeys: meyar.scenarios.proposed.yaml   Report: meyar-explore/explore.html
Next: read the report, then `meyar map accept --all` and `meyar scenarios approve --from meyar.scenarios.proposed.yaml`.
```

A second pass adds `Walked 3 approved journeys. Presses: add to cart 1, checkout 1, sort 1, search 2.`

**Exit codes**:

- **0**: a proposal was written, including a partial one (budget, cap, wall after the first page).
- **2**: nothing was proposed:
  - an invalid option, config, map or pack;
  - a pack without `explore.yaml`;
  - an audit address that is not the permitted store;
  - a failure on the first page;
  - a wall on the first page. In this case the report alone is written, naming the wall, so the developer sees why.

## `meyar map accept`

```text
meyar map accept [<element-id>...] [--all] [--slots] [--from <file>] [--map <file>]
```

- `--from`: default `meyar.map.proposed.json`.
- `--all`: every new element. A different element is still replaced only when named.
- `--slots`: also writes the proposed slots. Without it, slots are written only when the map has none.
- Never adds, changes or removes an absent entry. A named id that is absent in the map is refused, with exit 2.
- Prints one line per element: `added`, `replaced`, `same` or `left (different: name it to replace)`.
- Writes atomically and keeps the previous map as `meyar.map.previous.json`.
- **Exit codes**: 0 when written, or when there was nothing to do; 2 on an invalid file or a refused id.

## `meyar ai choose` and `meyar ai import`

```text
meyar ai choose <exploration-folder> [--config <file>] [--dry-run] [--max-images <n>] [--max-minutes <n>]
meyar ai import <report-dir|exploration-folder> [--config <file>]
```

- **`ai choose`**: off by default, under the same settings rules as `ai review`.
  - `--dry-run` lists the photos it would send and sends nothing.
  - With `interface: agent` it writes `ai/worklist.json` and tells the developer to run `/meyar:ai-review`. The skill
    reads both kinds of worklist.
  - It writes one `map-element` proposal per element where exactly one candidate got `yes`, and prints the model line.
- **`ai import`**: tells an exploration folder (it has `explore.json`) from a report folder, and applies the matching
  checks.

## `meyar proposals accept <id>` (existing command, new kind)

For a `map-element` proposal, it writes the element into `meyar.map.json` under the rules of `map accept`, as if the
id had been named. The terminal names the model that proposed it. Only the command line can do this.
