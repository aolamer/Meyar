# Setting up Meyar for a project

This page covers the first set-up: how to install Meyar, how the questions are asked, which checks a run makes, and how
covers and entry steps are approved. The README's first page gives the commands. This page says what each one does.

Meyar needs Node 22.12 or later, and Chromium. Install Chromium once, on the machine that runs Meyar:

```bash
npx playwright install chromium
```

## Three ways to install

Pick one. Each gives its own command, and Meyar prints its next commands in that same form.

| Way              | Install                                 | Command you then type                |
| ---------------- | --------------------------------------- | ------------------------------------ |
| Whole machine    | `npm install -g @aolamer/meyar`         | `meyar`                              |
| One project      | `npm install --save-dev @aolamer/meyar` | `npx meyar`                          |
| Once, no install | nothing                                 | `npx --yes @aolamer/meyar@<version>` |

If you are not sure, take the first one: it works in every folder. Use the project
install when the project should pin its own version. Use the one-off form to try a version without installing it.
Type the scoped name, `@aolamer/meyar`. The unscoped name `meyar` is another package.

## The interview: `meyar init`

`meyar init` asks a few questions and writes `meyar.config.yaml`: the countries, the languages, the payment methods,
the stage, whether you are VAT-registered, and where the project runs. It looks at your project files first, and it
reads them only. Where it can detect an answer, it offers that answer as a suggestion. You confirm it or type another.

Any option you give is not asked about. For example:

```bash
meyar init --mode builder --url https://your-store.example --country SA --language ar --payment mada --vat-registered yes --stage pre_launch --customer b2c --scope all
```

Give the languages with the store's main one first. `--scope later` leaves the choice of what to check open: the profile
gets no `scope`, and each run asks.

### How an agent asks the questions in the chat

A coding agent does not answer for you. It asks each question in the chat, in your language, with the suggestion
Meyar found. The steps are:

1. The agent runs `meyar init --questions --json`. This writes nothing. It prints each open question with its choices,
   its suggestion, why it is suggested, and the option that answers it.
2. The agent asks you each question, and waits for your answer.
3. The agent runs `meyar init` with the answers you gave, as options.

The Claude Code plugin has a skill for this whole set-up, named `setup` (`/meyar:setup`). `meyar skill install` puts the same
skill in place for Codex, OpenCode and agy.

### When nobody can answer

If `meyar init` has no one to ask, it writes nothing. It prints the questions still open and exits with code 2. This
is what happens in a script, in CI, or in a chat where the agent has no answer to give. Run it again in your own
terminal, give the answers as options, or add `--defaults`.

`--defaults` takes the suggestion or default of every question you did not answer, and writes the file. Each value it
took is named in `unconfirmed` in `meyar.config.yaml`. Confirm one by running `meyar init --force` with its answer. With
`--defaults`, the scope is not chosen, so a plain run asks what to check.

## Choosing what a run checks

A run checks only what you choose. The choice is made in the command, or saved in the profile:

- `meyar run --list` prints the areas and the journeys to choose from. It checks nothing.
- `--area <id>` checks one area, such as `checkout`. Repeat it for more.
- `--scenario <id>` walks one approved journey. `--rule <id>` checks one rule.
- `--all` checks everything, also when the profile saves a smaller choice. It goes alone, without the other choices.

Without a choice, a run uses the `scope` in `meyar.config.yaml`. The profile's scope is `all`, or the list of areas
the interview saved. With neither, the run prints the list and checks nothing. A score marked `partial` covers only
what the run chose.

## Covers and entry steps

A **cover** is anything over the page that a shopper must deal with: a cookie banner, a country or language dialog, a
sheet, or a frame that holds another site's page.

To see only what covers a page, run:

```bash
meyar inspect https://your-store.example/product/coffee --cover
```

This outlines the cover, waits up to 3 seconds for one to open, and presses nothing.

An **entry step** is the press or the choice that gets past a cover, such as closing a newsletter or choosing a country.
Entry steps are kept in `meyar.entry.yaml`. Each one has an `id`, a `kind` (`close`, `country`, `language` or `store`),
a `value` for every kind but `close`, the `pages` it may act on, what it expects to see (`expect`), and up to four
actions in `do`. Each action is one press or one choice. An entry step never types. Only an approved step acts, and
`meyar setup accept` writes the approval.

```yaml
version: 1
steps:
  - id: close-newsletter
    kind: close
    pages: any
    expect:
      role: dialog
      name: Newsletter
    do:
      - press:
          role: button
          name: No thanks
```

A cookie banner is different. Accepting or refusing cookies is a choice about the shopper's data, so it is never an entry
step, and Meyar refuses one that tries. A journey says it openly, with its own `consent` step (see
[journeys](journeys.md)).

A cover inside a frame of another site cannot be pressed, because the frame belongs to that other site. A check that
needs the page under that cover is not measured. It ends as "could not test", and the report names the cover. That is
not a failure of your store.

## Setting up the one list

`meyar setup` writes the map and the entry steps from one list. It goes in four steps:

1. `meyar setup propose <address> --from meyar.picks.yaml` opens your pages and checks each pick against the live
   page. It merges what the explorer found, and prints one list with a fingerprint (`sha256:...`). It writes
   `meyar.setup.proposed.yaml`, and a page of photos in `meyar-setup/`. Lines Meyar can confirm are marked certain.
   You cannot mark a line certain yourself. A `word:` line is a word of the store that the journeys type, such as the
   word to search for; to use another one, leave it out and write yours in the map's `slots`.
2. You read the list, and say yes, or say what to change. A changed list is shown again.
3. A yes is recorded in one of two ways. In your terminal, `meyar setup accept` asks you. In the chat, the agent runs
   `meyar setup accept --chat <fingerprint>` once you have said yes there. Either way it writes the map and the entry
   file, and records the date, how the yes was given, and the fingerprint.
4. To leave one line out, add `--except <key>`. The key is shown in the list. The command refuses a list that changed
   since it was shown.

Expect two lists. The first holds what the pages show without a press. The search results, the cart and the checkout open
only after one, so once you have approved the journeys, run `meyar explore` again: it walks them, and
`meyar setup propose` then lists what it found there.

`meyar setup status` says what is found, what is missing or not yet approved, and the next command.

Setup never approves a journey. A journey is a list of steps the run walks. You approve each one in your own terminal
with `meyar scenarios approve`, after reading it in plain words.

## What only you can do

Some choices are yours alone. An agent must leave them out of every command it gives you:

- **Permission.** An audit of a store you do not run is allowed only when you own the store or may test it. You give
  that with `--confirm-permission`, typed in your terminal, after you have read what it means.
- **An app's production backend.** A run of an Android or iOS app against its production backend needs your
  `--confirm-production` flag, each time. The `--apps` answer in the interview does not give it.
- **Journeys.** Only you approve them, with `meyar scenarios approve`.

## In CI

CI checks what is committed. Commit `meyar.config.yaml`, `meyar.map.json` and `meyar.scenarios.yaml`, then run:

```bash
meyar run https://your-store.example --all
```

It walks the approved journeys against the address you give, checks every rule, and asks nothing with `--all`. It writes its
report to `meyar-report/`. Exit code 0 means no rule failed, 1 means a rule failed, and 2 means Meyar could not start.
CI does not run `init`, `setup`, `explore` or `scenarios approve`. Those are the developer's steps, done before the
commit.
