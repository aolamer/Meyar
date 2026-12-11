# Contract: commands, options, the step, the MCP tool

## `meyar run` (changed)

| Option | Meaning |
|---|---|
| `--tracking <file>` | the plan; default the profile's `tracking.plan`, else `meyar.tracking.yaml` when it exists, else no plan |
| `--no-tracking` | ignore the plan for this run (store calls are still recorded) |

With a plan, the run first prints the out-of-reach list (one line per reason code, with counts), then runs as today.
Exit codes are unchanged: 0 no failed check, 1 a check failed (a planned event or a signal rule counts), 2 could not
start (an invalid plan is a 2, before any page).

## `meyar tracking check [--tracking <file>] [--pack <id|folder>] [--scenarios <file>] [--json]` (new)

Validates the plan against the pack and the approved journeys, and opens nothing. Prints, per event: `ok`, or the
out-of-reach reason, or the error. Exit 0 when valid (even with events out of reach), 2 when invalid. `--json` prints
the same as an object: `{ valid, events: [{ id, state, reason }] }`.

## `meyar tracking propose <report-or-exploration-folder> [--out <file>]` (new)

Writes `meyar.tracking.proposed.yaml` (or `--out`) from the tracking events recorded in the folder. It refuses to
write over `meyar.tracking.yaml`. Exit 0 when written, 2 when the folder holds no recorded events, with that message.

## `meyar explore` (changed)

Records tracking requests while looking around and walking, always refused (FR-003), and writes them to its report
for `tracking propose`. It proposes `consent.accept` when a banner is seen. Nothing else changes.

## The consent step (new)

```yaml
steps:
  - open: /
    page: home
  - consent: accept
  - open: /product/dates-sukkari
    page: product
```

| Form | Meaning |
|---|---|
| `consent: accept` | find `consent.accept` on the current page and press it through the action gate |
| `page:` | optional, as other steps |

Outcomes: `done` (pressed), `done` with the note `no banner` (not found), `refused` (the gate refused the label),
`stale` (found but changed before the press). Journey approval and the fingerprint cover it, as every step.

## Profile `tracking:` block

```yaml
tracking:
  send: false        # true is refused on stage live and in audit mode
  wait_seconds: 5    # 1 to 30
  plan: meyar.tracking.yaml
```

`meyar init` does not ask about it. `send: true` on a live stage stops the run with exit 2:
"Tracking requests are always blocked on a live store. Remove `send: true`, or change the stage."

## MCP

One new tool, `meyar_tracking_check`, with the same input as the command and an output of ids, states and reason codes only.
`run_checks` and `read_report` return the new counts (`tracking.recorded`, `tracking.blocked`) and results by id. They
never return patterns or parameter values (FR-027).

## Skills

The `meyar` skill gains a section "Tracking plan": where the file is, how to write an event, what is out of reach, and
that a plan needs no approval but its journeys do. The `review` skill reads tracking results by id.
