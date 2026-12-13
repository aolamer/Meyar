# Contract: command line

Exit codes as everywhere: 0 nothing failed, 1 a rule failed, 2 could not start.

## `meyar init`

| Call | Result |
|---|---|
| In a terminal | Asks, then writes. An empty line takes the default shown |
| `--defaults` | Writes, and lists the defaults taken under `unconfirmed` |
| Input ends before the last answer | Writes nothing, exit 2, prints the open questions with the option that answers each |
| `--questions [--json]` | Writes nothing, exit 0, prints all questions, their choices and detected suggestions |
| `--scope <all, later or areas>` | Answers the new question "What should a plain run check?" `later` writes no scope, so each run asks |

The modes offered are those a run supports. `--json` with open questions:

```json
{ "status": "unanswered", "questions": [ { "id": "vatRegistered", "question": "…", "choices": ["yes","no"],
  "suggestion": "no", "why": "no VAT number found in the project", "option": "--vat-registered" } ] }
```

## `meyar run`

`--area <id>`, `--scenario <id>`, `--rule <id>` (each repeatable) and `--all`. `--all` with another is refused. Web, Android and
iOS alike. First lines of the output: what is checked, why (option, profile or answer), which journeys will be walked.

With no choice: in a terminal it asks; otherwise it prints the list and exits 2, before any browser or device is touched:

```
Nothing was chosen, so nothing was checked. Choose one or more:
  --area search       searching in other spellings            1 approved journey
  --area checkout     VAT, totals, mada, checkout fields      2 approved journeys
  --all               everything
Save a choice: scope in meyar.config.yaml.
```

`--list [--json]` prints the same and exits 0. Any option a command does not act on: exit 2, `--x has no effect on meyar y.`

## `meyar setup`

| Call | Result |
|---|---|
| `setup propose <address> [--from <picks>]` | Checks and photographs picks, merges the explorer's proposal, writes the proposal and `meyar-setup/setup.html`. Presses nothing but approved entry steps |
| `setup accept [<id>…] [--except <id>…]` | Shows the list in the terminal and asks once; writes the map and `meyar.entry.yaml`. A line that differs from the map needs its id |
| `setup accept --chat <fingerprint> …` | The same with no question, recorded as given in the chat. Exit 2 when the fingerprint is not the proposal's |
| `setup status [--json]` | What is found, missing, stale, not approved; the next command |

`--yes` does not exist here. No form of `setup` approves a journey.

## `meyar inspect <address> --cover`

Outlines only what covers the page, under the usual header that the text is untrusted. "Nothing covers the page." when so.

## `meyar scenarios propose --from <draft>` (US7)

Checks a drafted journey against the map, the pack and the project, opens nothing, and writes it to `meyar.scenarios.proposed.yaml`
beside the others. Prints each journey as one line of text with the words of each control, the elements still missing with the command
that finds them, the parts no journey can do, and the `approve` command. Exit 2 for an unknown step, an unknown element (with the
closest names) or a draft that holds an approval. `--json` for an agent.

## `meyar watch <address>` (US8)

| Call | Result |
|---|---|
| `--scenario <id>`, in a terminal, test store confirmed in the profile | Asks once: "Meyar walks to the payment step, then you place the order. Does this store take test orders only?" A yes opens the window, Meyar walks, and then says that it is your turn |
| Without `--scenario` | The same, handed over at the first page |
| The journey stops before the payment step | Nothing is handed over. The step and its reason, exit 2 |
| Not a terminal, `--yes`, live, audit, research, an app, no confirmation, no screen | Exit 2 with the reason. No page is opened |
| The window is closed, or the time is over | Asks "Did the store confirm the order?", writes the report. Exit 0, 1 or 2 as everywhere |

`--max-minutes` (15, at most 30), `--tracking`, `--config`, `--report-dir`, `--json`. It needs a tracking plan. The profile confirms
with `watch: { confirmed_test_orders: <date> }`, which the developer writes; the interview does not ask for it. It holds for 90 days. After
that, and for a date in the future, the command stops and says which line to renew.

## `meyar orders` (US9, US10)

`mark`, `check`, `allow`, `run`, `list` and `settle`, as in [orders.md](orders.md). `--on sandbox` or `--on live` has no default.
`orders run` also takes `--scenario <id>` (repeatable), `--tracking <file>`, `--no-tracking`, `--max-minutes`, `--report-dir` (default `meyar-orders/`), `--no-report`, `--previous`, `--json` and
`--no-sandbox` (the browser's own sandbox, not the store's). An agent has two desktop tools: `meyar_orders_check`, and `meyar_orders_run`, which always adds `--on sandbox` and has no field for a live store, a card or a password.

## Changed words

- `meyar explore` and `meyar run` without a profile name `meyar init` and, for an agent, `meyar init --questions --json`.
- Every printed next command uses the form of research 10.

## Messages (US6)

| When | Message names |
|---|---|
| Node is older than supported | Both versions. Exit 2, before anything else is loaded |
| The browser does not start | One cause: not installed (`npx playwright install chromium`), libraries missing (their names, `npx playwright install-deps chromium`), the sandbox (as today), or the first line of the browser's error, cut to 200 characters with no path of the home folder |
| A chosen journey needs an element the map lacks | The journey, the step, the element and the command that proposes it. The run goes on |
| `slots` or a title per language in a journey file | That it is a pack template, and `meyar scenarios propose` |
| An unknown element or page in a tracking plan | The closest names |
| Explore ends with kinds not reached | Each kind, and `--first <address>` |
