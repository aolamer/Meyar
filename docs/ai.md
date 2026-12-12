# The optional AI layer

The AI layer lets a model you choose read only the pictures a run, an exploration or a research visit saved, and write
advisory notes or proposals for you to decide. It is optional. It is off until you turn it on.

## What it is, and what it is not

The AI layer is optional, and it is off until you name a model in the `ai` block of `meyar.config.yaml`, set `enabled: true`, and run one of the `meyar ai` commands or `meyar research <address> --stories`. It works only on files a run, an exploration or a research visit already wrote. Every result is decided by code from measured values, and a model's opinion never changes, hides or replaces one of the five results: pass, fail, not applicable, could not test and map stale. The model proposes and you decide: its findings and research stories are shown as advisory, and what it proposes (journeys, checks and personas) is written to a file that you must accept and approve before a run uses it. A model never presses, pays or orders anything, because a proposed journey runs only after you accept and approve it, and no verb Meyar has pays or places an order. It never runs by itself: `meyar run` has no `ai` option, and only a command you type starts the layer.

The layer reaches a model in one of three ways: `chat` and `messages` send each picture over HTTP to a model you name, and `agent` leaves the reading to a coding agent you run yourself, with Meyar sending nothing (see [The agent route](#the-agent-route-claude-code-only)).

No model has been walked on a real project yet. Which models were tried is recorded in
[`specs/004-ai-layer-dashboard/ledger.md`](../specs/004-ai-layer-dashboard/ledger.md) after those walks, and this page names none until then.

## Privacy and cost

A screenshot can hold your staging data: a test account, an unreleased price, a name typed into a form. The layer sends
only the pictures a run, an exploration or a research visit saved (for a run, the evidence photos and the plain screen
pictures), one picture per request.

- Nothing is sent unless `enabled: true` is set in the block.
- `where: local` keeps the pictures on this machine. The address must be this machine.
- `where: hosted` sends them to a service. Naming a hosted model in the block is your confirmation that the screenshots go to that service. No other confirmation exists.
- A picture taken after a contact detail was typed is never sent. The report lists it as `contact_typed`. A normal run takes each picture before the contact fields are filled, so this is rare.
- `meyar ai suggest` and `meyar ai regress` send names the project already has: rule ids and titles, page names, element ids and types, approved journeys and persona ids. They send no contact details, no addresses, no page text and no key.
- The cost of a hosted model is yours. Meyar does not estimate or print a price. `max_images` and `max_minutes` bound how much is sent in one run.
- The report says which model saw what. `ai/disclosure.json` lists the model, where it runs, its host, and the name and sha256 of each picture sent. The advisory block of `report.html` names the model and says whether it is local.

`meyar ai review <report-dir> --dry-run` lists the pictures that would be sent and the model, and sends nothing.

## The `ai` block

```yaml
ai:
  enabled: true
  interface: chat # chat, messages or agent
  model: <the name the service gives the model>
  where: local # local or hosted
  base_url: <the address of the service>
  key_env: MEYAR_AI_KEY # the NAME of an environment variable
  max_images: 40
  max_minutes: 10
  max_image_kb: 1500
  notes_in: en
```

| Key            | Required                                            | Default                                                                         | Accepted                                                                                                                                                                                                         |
| -------------- | --------------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled`      | to use the layer                                    | off                                                                             | `true`. Absent or `false` means off.                                                                                                                                                                             |
| `interface`    | yes                                                 | none                                                                            | `chat`, `messages` or `agent`                                                                                                                                                                                    |
| `model`        | yes                                                 | none                                                                            | 1 to 100 characters, no control characters. The name the service gives the model.                                                                                                                                |
| `where`        | yes                                                 | none                                                                            | `local` or `hosted`. With `agent` it is only your declaration; Meyar cannot check it.                                                                                                                            |
| `base_url`     | for `chat`; for `messages` only when `where: local` | for `messages`, the vendor's own address                                        | `http` or `https`, with no user name, password, query or fragment. `local` accepts only this machine (`localhost`, any `127.x.x.x`, `[::1]`). `hosted` needs `https`. Refused with `agent`: Meyar sends nothing. |
| `key_env`      | with `where: hosted`                                | none                                                                            | the name of an environment variable, such as `MEYAR_AI_KEY`. Refused with `agent`: Meyar sends nothing.                                                                                                          |
| `max_images`   | no                                                  | 40                                                                              | 1 to 500                                                                                                                                                                                                         |
| `max_minutes`  | no                                                  | 10                                                                              | 1 to 60                                                                                                                                                                                                          |
| `max_image_kb` | no                                                  | 1500                                                                            | 50 to 5000                                                                                                                                                                                                       |
| `notes_in`     | no                                                  | the first entry of `languages` in the config when it is `ar` or `en`, else `en` | `ar` or `en`                                                                                                                                                                                                     |

Any other key is refused, and so is any key whose name looks like a secret (`key`, `api_key`, `token`, `secret`,
`password`, `authorization`, `bearer`; case, `-` and `_` do not count). The key itself never goes in the file. The
block names the variable that holds it, and the key is read from that variable when a command makes its call. An empty
or unset variable stops the command with exit 2 before anything is sent.

The two interfaces that send over HTTP:

- `chat` sends a chat-completions request to `base_url` followed by `/chat/completions`. Most local runtimes and many hosted services accept it; the service's own documentation gives the address, and `base_url` includes `/v1` where that service uses it.
- `messages` sends Anthropic's Messages API to `base_url` followed by `/v1/messages`. Without `base_url` it uses the vendor's own address.
- `agent` sends nothing over HTTP: a coding agent you run reads the pictures. It is Claude Code only, and [The agent route](#the-agent-route-claude-code-only) below is its page.

The vendor's page lists the current vision-capable model names: <https://platform.claude.com/docs/en/models/overview>.
This page does not copy that list.

## The commands

Every command below is typed by you, from the project folder. The commands that call a model read `meyar.config.yaml`
unless `--config` gives another file.

### `meyar ai review`

```bash
meyar ai review meyar-report --dry-run    # lists the pictures and the model; sends nothing
meyar ai review meyar-report              # reads the pictures and writes the findings
```

It reads the pictures the run saved and writes `ai/disclosure.json` and `ai/findings.json` in the report folder. Its
output names the model, the pictures read and left, the findings per category, the answers that could not be used, the
number dismissed, and the files written. With `interface: agent` it makes no request: it writes `ai/worklist.json` and
nothing else, and [the agent route](#the-agent-route-claude-code-only) takes it from there.

Options: `--config <file>`, `--max-images <n>` (1 to 500), `--max-minutes <n>` (1 to 60), `--dismissed <file>`
(default `meyar.dismissed.yaml`), `--dry-run`. A cap given by a flag replaces the one in the block for that run. A cap
that is reached stops the reading early; the pictures not read are counted as left, with the reason "a cap was reached".

Findings appear in two places. The advisory block of `report.html` shows them under the label "The AI layer was not
used" when the layer is off, and as advisory findings with each picture when it ran. A report written before this
layer has no block, so the findings go to `ai/findings.html` instead. The dashboard shows them under their own heading,
"AI opinion (advisory, not a result)". A picture the model read and found nothing wrong with is shown as "the model
reported nothing", which is not a check.

| Category in `findings.json` | Shown as               | Means                                                                 |
| --------------------------- | ---------------------- | --------------------------------------------------------------------- |
| `cut_off_or_overlap`        | Cut off or overlapping | text cut at its box edge, or two things drawn over each other         |
| `not_translated`            | Not translated         | a label in the wrong language on a screen                             |
| `layout_breaks`             | Layout breaks          | the layout falls apart at a width                                     |
| `confusing_wording`         | Confusing wording      | a message a shopper cannot act on                                     |
| `dead_end`                  | Dead end               | a screen with no way forward or back                                  |
| `other`                     | Other                  | anything else; a finding is never moved into it from another category |

### `meyar ai import`

```bash
meyar ai import meyar-report
```

The last step of the agent route (see [The agent route](#the-agent-route-claude-code-only)). It reads `ai/worklist.json`
and `ai/answers.json` from the report folder, cleans each answer with the same code as the HTTP routes, drops and counts
every answer it must not keep (an answer for a picture not on the list, for a picture that changed since the worklist was
made, a repeated answer, or one that cannot be used), and writes `ai/findings.json` and `ai/disclosure.json`, version
"1.1". It is your command, and it sends nothing: it makes no request and reads no key. Its output names the model as you
declared it, the pictures read and not listed, the findings per category, and every answer dropped, by reason.

Options: `--config <file>` (default `meyar.config.yaml`), `--dismissed <file>` (default `meyar.dismissed.yaml`).

### `meyar ai dismiss`

```bash
meyar ai dismiss meyar-report f1
```

Dismisses a finding the team has seen. The id is the `id` in `ai/findings.json` (`f1`, `f2` and so on). The dismissal
is written to `meyar.dismissed.yaml` (or the file given by `--dismissed`) by picture and category, not by id. The
finding then leaves the report and is counted as "dismissed by the team". The picture is still read on the next
review, so a new problem on the same picture is still found.

### `meyar ai suggest`

```bash
meyar ai suggest --dry-run    # lists the names that would be sent
meyar ai suggest              # writes proposals of journeys and personas
meyar ai suggest --platform android   # the same, over the android part of the map
meyar ai suggest --platform ios       # the same, over the ios part of the map
```

Reads the project's own names (see privacy above) and writes its proposals into `meyar-proposals/`, one file each,
and `meyar-proposals/analysis.json`. Each proposal is unapproved. You look at it with `meyar proposals show <id>`,
copy it into its live file with `meyar proposals accept <id>`, and then approve it: `meyar scenarios approve <id>` for a
journey, `meyar personas approve <id>` for a persona. Options: `--config`, `--map`, `--scenarios`, `--pack`,
`--max-minutes`, `--dry-run`, `--platform`. By default it reads the web part of the map. With `--platform android` or `--platform ios` it
reads the app's part instead: its screens and elements, the deep links of its slots (which are never sent, only their
names), its approved journeys of that platform, and the verbs of an app run (no `search`). A journey it proposes opens a deep
link the map already has and carries `platform: android` (or `ios`); approve it with
`meyar scenarios approve <id> --platform android` (or `ios`). A proposal edited by hand to open any other link is refused by
`meyar proposals accept`. A persona is proposed as on the web: an Android or an iOS run reads the emulator or the Simulator and stops if it
differs from the persona, and never changes it.

### `meyar ai regress`

```bash
meyar ai regress meyar-report f1                                   # a bug a finding shows
meyar ai regress meyar-report --note "the fee is cut off" --picture screen-2.png   # a bug you name
```

Asks for one check for one bug, and writes its proposal into `meyar-proposals/`. Options: `--config`, `--map`,
`--scenarios`, `--pack`, `--max-minutes`, `--dry-run`, `--note <text>` and `--picture <file>`. The bug is a finding of the report
(its id), or your own words (`--note`, 1 to 240 characters, with `--picture` naming the report's picture it shows,
as a plain file name under `evidence/`). A check is a rule in `meyar-rules/rules/regress.<id>.yaml`, and it carries a
`regression` note with `bug_present: true`. Accept it with `meyar proposals accept <id>`, then approve it with
`meyar rules approve regress.<id>`. Until it is approved, a run stops before it touches the store and names the file.

The surface is the one the report was made on (the `platform` in the report folder's `path.json`). For a report of an
Android run, the check is read against the `android` part of your map, applies to Android only, and once
approved it runs in Android runs.

A bug that no existing measurement can see is answered "Not coverable by code yet. Missing: ...", with the measurement
it would need. No file is written in that case. When a check built from a regression note passes while `bug_present`
is `true`, the report says it "does not catch the bug it was written for". Changing `bug_present` does not need a new
approval.

### `meyar ai choose`

```bash
meyar ai choose <exploration-folder> --dry-run    # lists the photos that would be sent; sends nothing
meyar ai choose <exploration-folder>              # asks the model about each photo and writes the opinions
```

Reads an exploration folder (its `explore.json`, its `path.json` and the pictures in `evidence/`) and gives the model's
opinion on the explorer's candidates. For each element with two or more candidates it asks about each candidate's photo,
one photo per request: is the outlined element the element named in the question? A request holds the element's id, its
type and the titles of the rules that need it. It never holds page text: no candidate's text, no page title, no hint and
no address. A photo is sent only when its page's screen was recorded in `path.json` with no contact detail typed on it.
A photo of a page with no such screen, and a photo taken after a contact detail was typed, is never sent.

A `yes` means the model found the outlined element to be the one the question names. When exactly one candidate of an
element gets `yes`, the layer writes an opinion: a map-element proposal in `meyar-proposals/`, with the candidate's page
and find, the explorer's own choice where it made one, and each answer with its picture's sha256. No `yes`, or two,
gives no opinion. An opinion is advisory and changes nothing by itself. Only `meyar proposals accept <id>`, typed on the
command line by you, writes the element into `meyar.map.json`, by the same rules as `meyar map accept`, and keeps the
previous map as `meyar.map.previous.json`.

With `interface: agent` it makes no request. It writes `ai/worklist.json` into the exploration folder for your coding
agent to read, as `meyar ai review` does for a report, and sends nothing. Then `meyar ai import <exploration-folder>`
keeps only the answers for listed photos whose files have not changed, and writes the opinions the same way.

Options: `--config <file>` (default `meyar.config.yaml`), `--max-images <n>` (1 to 500), `--max-minutes <n>` (1 to 60),
`--dry-run`. The rule pack the config names must be the one the exploration was made with; otherwise the command stops
and sends nothing.

### `meyar research --stories`

```bash
meyar research <address> --stories                  # draft advisory stories from the visit's pictures, then delete them
meyar research <address> --stories --keep-pictures  # keep the pictures too (required for interface: agent)
```

Reads only the pictures a research visit saved (see [research.md](research.md)). `--stories` works only when the
project's optional AI layer is on and a model is named in `meyar.config.yaml`. When the layer is off or no model is
named, the visit still runs, the report is complete, nothing is sent anywhere, and a message says to name a model.

With a model named (`interface: chat` or `messages`), after the visit Meyar sends ONE picture per page (up to the
layer's `max_images`, bounded also by `max_minutes` and `max_image_kb`) with a fixed text holding only the page id and
Meyar's own page-kind word — never page text, source, cookies, keys, a title or an address. What comes back is untrusted
plain text: at most 3 short items per picture, each a `story` (a visitor goal) or an `observation` (a UX note), cut at
400 characters. They are written to `research-stories.json` next to the visit's report and shown in `research.html` in
its own section, labelled "A model's opinion, not a result". It is never a result and is never read as an instruction.
Deleting `research-stories.json` changes nothing else in the visit's record. The pictures are deleted when the visit
ends unless `--keep-pictures` is passed.

With `interface: agent`, Meyar sends nothing; it writes `research-worklist.json` listing only the pictures. Because the
agent reads them after the visit, this route needs `--keep-pictures`: without it nothing is prepared and the pictures
are deleted as always. The report says Meyar cannot check what the agent read or which model read it. Importing an
agent's answers back is not built in this release.

### `meyar ai measure`

```bash
meyar ai measure --dry-run    # lists the cases and the pictures; sends nothing
meyar ai measure              # runs the model over the cases and prints the counts
```

Runs the layer over a folder of labelled cases and counts, per category, the problems planted in the case and whether
the model caught them, missed them, or flagged a problem that was not planted. It reads the cases folder
(`fixtures/ai/cases` by default, or `--cases <folder>`) and the settings file, and writes nothing. Options: `--config`,
`--cases <folder>`, `--max-minutes`, `--dry-run`. It is never a gate:
a finished measure exits 0 whatever the counts. Its counts describe that model on that day, on those cases; they are
not a guarantee for any other screen.

### Approvals: `meyar scenarios approve`, `meyar personas approve`, `meyar rules approve`

Each approval shows what it approves and asks `yes/no`. Only `yes`, `y` or `نعم` approves. An approval is stamped with
the day and a hash of the item's content, so an item changed after approval is refused until it is approved again.
`--yes` approves without asking: for personas and rules, the named items; for journeys, every new or unapproved
journey. `meyar scenarios approve` also takes `--from <file>` for a proposal file. Approval is the only way a model's
proposal becomes part of a run.

### Personas: `meyar.personas.yaml` and the `--persona` option

A persona sets the screen, the language, the text size and the dark mode a run uses. It is written in
`meyar.personas.yaml`, and proposed personas go there unapproved:

```yaml
version: 1
personas:
  - id: small-phone-ar-largest
    title: Small phone, Arabic, largest text, dark mode
    screen: phone-small
    language: ar
    text_size: largest
    dark_mode: true
```

`screen` is `phone-small` (360 by 640 at 2x), `phone` (360 by 800 at 3x), `tablet` (800 by 1280 at 2x), or an explicit
`width`, `height` and `scale`. `language` is `ar` or `en`. `text_size` is `small`, `normal`, `large` or `largest`.

Approve it with `meyar personas approve <id>`, then run with `meyar run <store-url> --persona <id>`. A run refuses a persona that is
missing, not approved, or changed since its approval, and says that no journey was started.

- On the web, the browser's screen, language and dark mode are set, and the default text size of the browser is set to
  14, 16, 18 or 21 pixels for `small`, `normal`, `large` and `largest`. Meyar reads the size back from the browser and
  states it in the report. Text with a fixed pixel size does not follow it.
- On Android, Meyar reads the emulator's size, language, font scale and dark mode, and never changes them. A difference
  stops the run before any press, and the message names each condition that differs. A dark mode of `auto` is refused,
  because the theme then follows the hour. Set the emulator yourself, for example `adb shell cmd uimode night yes`, and
  run again.

## The agent route (Claude Code only)

The third way to reach a model needs no key and no local model runtime: a coding agent you run is the model that reads
the pictures. It works in Claude Code only, through the skill and the reader that ship in the `meyar` plugin. Four
steps, all started by you:

1. **Prepare.** Set `interface: agent` in the `ai` block (`base_url` and `key_env` are refused: Meyar sends nothing) and
   run `meyar ai review <report-dir>`. It makes no request and writes `ai/worklist.json`: the pictures your agent may
   read, each with its sha256 and size, the fixed instructions and their sha256, the form of an answer, and the pictures
   left out with their reason (`contact_typed`, too large, unreadable, over the cap). `--dry-run` prints the same and
   writes nothing. The time cap does not apply: nothing waits.
2. **Read, with the skill.** In Claude Code, invoke `/meyar:ai-review <report-dir>` yourself. The skill cannot be
   started by an agent (`disable-model-invocation`); it hands each picture on the worklist, one per call, to a reader
   agent that has the read tool and no other tool, and writes only `ai/answers.json`.
3. **Import.** Run `meyar ai import <report-dir>` (see [its section](#meyar-ai-import) above).
4. **Look at the report.** The advisory block of `report.html` (or `ai/findings.html`) shows the findings, labelled
   "Read by an agent.", and the report says what Meyar can and cannot vouch for.

> **What Meyar cannot see.** With the agent route Meyar sends nothing, and it cannot see what your agent sends. The
> pictures go wherever your agent's model runs: for a hosted agent, that is its vendor. Do not use this route for pictures
> whose data you may not share with that vendor. The model name in the report is what you declared; Meyar cannot check
> which model read which picture.
>
> **What is checked.** Meyar lists only the pictures it would have sent over HTTP (never one taken after a contact detail was
> typed, never one over the size limit or the cap). When you import, it keeps an answer only for a listed picture whose file has
> not changed, cleans it with the same code as the HTTP routes, and counts every answer it drops. A hostile picture
> can still try to instruct your agent: the reader has no tool but reading and the skill treats picture text as data, but
> the reader's answer passes through the agent that writes the file, and that agent has tools. This lowers the risk and does
> not remove it.
>
> **What this route does not cover.** It reads pictures only. `meyar ai suggest`, `meyar ai regress` and `meyar ai measure`
> need a model over HTTP and refuse `agent`. For a research visit (`meyar research <address> --stories --keep-pictures`),
> `interface: agent` writes `research-worklist.json` listing only the pictures and sends nothing (without `--keep-pictures`
> nothing is prepared and the pictures are deleted as always); the report says Meyar cannot check what the agent read or
> which model read it, and importing an agent's answers back is not built in this release. This route does not test the
> `chat` or `messages` adapters. Another coding agent (Codex and others) cannot be given a reader that is limited to
> reading, so no skill is shipped for it; use a model over HTTP.

## What stops a hostile model

A model can answer anything. The layer is built so that a bad answer changes nothing that matters. Each answer is
read as JSON of one shape, and anything else is dropped and counted. A category outside the list drops that finding
only. A note is cleaned: control characters and direction-override characters are removed, whitespace is folded, and
it is cut at 240 characters (120 for every category but "other"); markup is never interpreted. No more than five
findings are kept for one picture. A region that is not inside the picture is dropped, and its finding is kept. No model
text reaches a result, a rule or a file outside the proposals folder without your approval, and no model text reaches
a file name, a path, a command or a URL. The routine suite runs ten attacks against the review, and after each one it
checks that the report, the exit status, the project files and the store's counters equal those of the run without the
layer.

With the agent route the same cleaning applies to every answer, and the answers dropped (an answer for a picture not on
the list, for a picture that changed since the worklist was made, or a repeated answer for one picture) are counted in
the disclosure and the report. For research stories (`research-stories.json`), the same cleaning strips control and
direction-override characters, keeps at most 3 items per picture cut at 400 characters, and treats every item as
untrusted plain text that is never a result and never an instruction.

## Coding agents

The MCP server (`meyar mcp`, see [agents/README.md](../agents/README.md)) offers a coding agent no way to start the
layer. Two of its tools touch the layer, and both only read and take no input. `meyar_ai_status` says whether the layer
is on and what the last review of `meyar-report` found: the count per category, the number dismissed, the model's name and
the number of pictures it was sent. `meyar_proposals_list` lists the proposals by id, kind and state, and the map entries
each one needs. Neither returns a note, a reason, a step, a picture, an address or a key. An agent that wants a review run
says so in words, and you run it. The agent route changes none of them: the MCP tools are unchanged, and none reads the
worklist or writes an answer.

## What the proof shows, and what it does not

The routine proof shows that the layer is safe: the hostile answers change no result, no file and no counter, a run
with the block enabled makes no request to a model, and the key's value is in no request but the model's own call. It
does not show that any model finds bugs. `meyar ai measure` is how you see what your model does on the demo's cases, and its
counts describe that model on that day. The owner's walks with a real model are recorded in the ledger of the spec.

## Exit codes

| Command      | 0                                                                        | 2                                                                                                                                                                                                                                                                              | 3                                                                       |
| ------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| `ai review`  | finished, including "the model reported nothing" and "a cap was reached" | the layer is off, the settings are invalid, the key variable is empty, the folder is not a report, or the report has no picture the layer can read                                                                                                                             | pictures were sent and none of the answers could be used                |
| `ai import`  | finished                                                                 | the layer is off, the settings are not `interface: agent`, the dismissals file is not valid, the folder is not a report, there is no worklist, the model or the instructions changed since the worklist was made, or the answers file is missing, over 1 MiB, invalid or empty | answers were looked at and none was usable                              |
| `ai dismiss` | dismissed, or already dismissed                                          | the report has no findings file, no finding has that id, or the dismissals file is not valid                                                                                                                                                                                   | not used                                                                |
| `ai suggest` | finished                                                                 | the layer is off, the settings are invalid, the key variable is empty, or the map has no page                                                                                                                                                                                  | the model's answer could not be used (`analysis.json` is still written) |
| `ai regress` | finished, including "not coverable by code yet"                          | as `ai suggest`, or the bug cannot be found in the report                                                                                                                                                                                                                      | the model's answer could not be used                                    |
| `ai measure` | finished, whatever the counts                                            | the layer is off, the settings are invalid, or the cases folder has no valid case                                                                                                                                                                                              | not used                                                                |
| `ai choose`  | finished, including when no element gets an opinion                      | the layer is off, the settings are invalid, the key variable is empty, the folder is not an exploration, or the config's rule pack is not the one the exploration was made with                                                                                                | photos were sent and none of the answers could be used                  |

A `--dry-run` that lists what would be sent exits 0 when the layer is on. The terminal prints counts, names and the fixed
sentences of the commands, and no text a model wrote.
