# Contract: engine library (`@meyar/engine`)

| Export | Behaviour |
|---|---|
| `checkPrerequisites(options)` | Returns problems (browser, sandbox, credential, model, pack, test card) without visiting the store. The credential and model check makes no billable request |
| `loadRulePack(dir)` | Returns the pack or throws `RulePackError { file, ruleId, line, message }` |
| `scan(options, hooks?)` | Runs one scan and resolves to `{ report, outDir }`. Writes the report folder |
| `renderReportHtml(report, evidence)` | Returns the self-contained HTML |
| `deriveVerdict(results)` | The rule in [data-model.md](../data-model.md) |
| `buildAgentSummary(report)` | The object of [summary.schema.json](summary.schema.json), free of store and model text |

`options` is `ScanOptions`; `report` matches [report.schema.json](report.schema.json).

**Hooks**: `onEvent(event)` for progress (`mission`, `check`, `usage`, `warning`; events and error
messages carry no store text), `signal` to
interrupt (reports are still written, unfinished checks are `interrupted`), and `navigator` to replace
the model, which the free test suite uses.

**Errors**: `scan` rejects with `RunError { code, message }` only when no meaningful report exists:
invalid options, failed prerequisite, invalid pack, unreachable store.

**Guarantees**: every caller gets the same safety limits. No option, hook or custom navigator can
switch them off; a navigator can only request actions through the same gate. Asking the user to
confirm test mode is the command's job; a program calling the engine with test mode is responsible for
it.
