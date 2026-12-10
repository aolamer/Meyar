# Contract: command line

```text
npx sell-ready <store-url> [options]
npx sell-ready skill install [--user] [--force]    # see agent-skill.md
npx sell-ready skill print
```

| Option | Default | Meaning |
|---|---|---|
| `--out <dir>` | `reports/<host>-<timestamp>/` | report folder |
| `--pack <dir>` | bundled `sa` | rule pack |
| `--model <id>` | `claude-opus-5-5` | model |
| `--max-cost <usd>` | `4` | AI spend cap |
| `--max-minutes <n>` | `15` | time cap |
| `--max-tokens <n>` | none | total token cap |
| `--contact-phone <number>` | env `SELL_READY_PHONE` | a Saudi mobile you own |
| `--contact-email <address>` | env `SELL_READY_EMAIL` | an email you own |
| `--contact-file <path>` | none | name and address (optionally phone and email) |
| `--allow-domain <host>` | none | one extra checkout site; given once |
| `--vat-registered` | off | the store must show VAT |
| `--brand <en>=<ar>` | none | brand names to search; repeatable |
| `--test-mode` | off | make one test-card payment, after you type the store's host name; refused without an interactive terminal |
| `--test-card-file <path>` | env `SELL_READY_TEST_CARD_*` | test card; no card value is ever an option |
| `--no-sandbox` | off | run the browser without its sandbox |
| `--headed` | off | show the browser |
| `--help`, `--version` | | help states permission, what is sent to the AI service, and what test mode does |

Credentials follow the Anthropic SDK's own resolution (`ANTHROPIC_API_KEY` or an `ant auth login`
profile). The tool never takes a key as an option.

## Exit status

| Code | Meaning |
|---|---|
| 0 | Ready |
| 1 | Not ready |
| 2 | Incomplete |
| 3 | Run error: bad options, missing prerequisite, invalid pack, unreachable store, interrupted, test mode not confirmed, skill file not overwritten |

## Output

- Progress goes to standard error. The summary (verdict, counts, usage, cost, duration, report paths)
  goes to standard output. The only prompt is the test mode confirmation.
- Neither stream ever carries text taken from the store or written by the model.
- The report folder holds `report.html`, `report.json`, `summary.json`
  ([schema](summary.schema.json)), `evidence/`, `debug.log` (untrusted detail), and
  `payment-attempt.json` when a payment was attempted.
- Reports and summary exist from the start of a run and are updated after each mission.
- On interrupt or cap, reports are still written.
- A prerequisite or pack error names the problem and the fix, and the store is not visited.
