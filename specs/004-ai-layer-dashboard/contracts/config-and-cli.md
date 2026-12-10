# Contract: settings, commands and agent tools

## 1. The `ai` block of `meyar.config.yaml`

```yaml
ai:
  enabled: true
  interface: chat            # chat (the common one) or messages (Claude's own)
  model: llava:13b           # as the service names it; Meyar never picks one
  where: local               # local or hosted; local is accepted only for this machine
  base_url: http://127.0.0.1:11434/v1
  key_env: MEYAR_AI_KEY      # the name of a variable; omit when the local model takes none
  max_images: 40
  max_minutes: 10
  max_image_kb: 1500
  notes_in: ar
```

Rules, all checked when the file is loaded and before any request:

- Without `enabled: true` no layer command sends anything; it says that the layer is off and stops with exit 2.
- Unknown keys are refused. A key (the value) in the file is refused: only `key_env` is accepted, and the loader
  rejects any field that looks like a secret.
- `where: local` with an address that is not this machine is refused. `where: hosted` is the developer's confirmation
  that screenshots go to that service (clarification 2, FR-002); no other confirmation exists.
- `max_*` outside the ranges of the data model is refused.
- The block is read by the layer commands only. `meyar run`, `scenarios`, `inspect` and `map check` never read it.

## 2. Commands (the developer's own command line)

| Command | Does | Needs the layer on | Sends to a model |
|---|---|---|---|
| `meyar ai review <report-dir>` | reads the pictures a run saved and writes findings | yes | yes |
| `meyar ai review <report-dir> --dry-run` | lists what would be sent and to which model | yes | **never** |
| `meyar ai dismiss <report-dir> <finding-id>` | adds an entry to `meyar.dismissed.yaml` | no | no |
| `meyar ai suggest` | reads the project and the optional report folders, writes proposals | yes | yes |
| `meyar ai suggest --dry-run` | lists what would be sent | yes | **never** |
| `meyar ai regress <report-dir> <finding-id>` or `--note "…" --picture <name>` | writes one check proposal (and a journey proposal if needed) | yes | yes |
| `meyar ai measure` | runs the layer over the demo's evidence and prints caught, missed, falsely flagged | yes | yes |
| `meyar proposals list` | names, kinds and states of the proposal files | no | no |
| `meyar proposals show <id>` | prints one proposal | no | no |
| `meyar proposals accept <id>` | copies it into its live file, unapproved | no | no |
| `meyar proposals drop <id>` | deletes the proposal file | no | no |
| `meyar scenarios approve <id>` | existing: stamps a journey | no | no |
| `meyar personas approve <id>` | new, the same stamp for a persona | no | no |
| `meyar rules approve <id>` | new, the same stamp for a project rule | no | no |
| `meyar run --persona <id>` | existing run, under an approved persona | no | no |
| `meyar dashboard <report-dir>…` | starts the dashboard | no | no |

Flags common to the `ai` commands: `--config`, `--max-images`, `--max-minutes` (never above the config's own caps by
default; a flag may lower a cap, and raise it only up to the ranges of section 1). `ai review` and `ai dismiss` also take
`--dismissed <file>` (default `meyar.dismissed.yaml` in the current folder): the file the review reads and the dismiss writes.
For `ai review` the ranges are `--max-images` 1 to 500 and `--max-minutes` 1 to 60; `--dry-run`, `--max-images` and
`--dismissed` are refused by every other command.

`meyar run` has **no** `ai` option and no flag that starts any command above. A CI job chains the commands:

```text
meyar run … --report-dir meyar-report ; meyar ai review meyar-report
```

### Exit codes of the layer commands

| Code | Meaning |
|---|---|
| 0 | the command finished its work, including "the model reported nothing" and "the cap was reached" |
| 2 | the layer is off, the settings are invalid, the key variable is empty, or a path is not a report folder |
| 3 | nothing could be sent or read (model unreachable, every answer unusable). The disclosure is still written. |

No code of a layer command is ever returned by `meyar run`, and `meyar ai review` never changes the exit code of an
earlier `meyar run` or reads it.

## 3. Tools offered to coding agents (the server and the skills)

Existing tools are unchanged. Two read-only tools are added; nothing else is.

| Tool | Returns | Never returns |
|---|---|---|
| `meyar_ai_status` | no input; whether the layer is off or on, and for the project's `meyar-report` folder (the one `meyar_run` writes): the number of findings per category, the number dismissed, the disclosure's model name and image count | a note, a region, a picture, the model's address path, the key variable's value |
| `meyar_proposals_list` | for each proposal file: id, kind, state, `needs_map_entry` names | the reason text, the payload, the model's words |

The tool list is checked by a test (SC-011): no tool name or option can start `ai review`, `ai suggest`, `ai regress`
or `ai measure`, none takes a model, an address or a key, and the two above return only the fields listed.

A coding agent that wants the developer to run the layer says so in words. Skills and the agent text files carry that
sentence and no command to run it unattended.

## 4. What the terminal prints

`ai review` prints, in this order: the model and where it runs, the number of pictures read and left, the number of
findings per category, the number of answers that could not be used, the number dismissed, and the paths written. It
prints no note text. `--dry-run` prints the list of pictures (name, size, sha256 prefix) and the model, then
`Nothing was sent.` as its last line.
