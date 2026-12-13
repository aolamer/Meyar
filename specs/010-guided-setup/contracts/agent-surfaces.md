# Contract: agent surfaces

## The `check` skill (Claude Code and the skills for other agents)

Changed steps:

1. **Profile missing**: run `init --questions --json`, ask the developer each open question in the chat in their language with
   the suggestion, then run `init` with the options. Never answer for them, never use `--defaults` unless they ask for it.
2. **What to check**: ask, or take it from their words ("check the search"). Never use `--all` unless they said everything.
3. **Explore.** If the page is covered, run `inspect --cover` and propose an entry step: country and language from the profile
   (its one country; its first language, which the interview asks as the main one); ask when it does not settle the choice,
   and always when the cover offers a store or a city.
4. **Picks**: for each tied or missing element, inspect, pick, give a reason, write the picks file, run `setup propose`.
5. **Show the list once**: uncertain lines first, with the photos' page. Ask for one yes or corrections.
6. After a yes to that list in this conversation, run `setup accept --chat <fingerprint>`. A yes to something else, or silence,
   is not one. A changed list is shown again.
7. Journeys: as today, the developer approves in their own terminal.
8. **What only a journey reaches** (added 2026-12-13, the walk of T132): explore again, so the approved journeys are walked, then
   one more short list with only the new lines, accepted as in 5 and 6. Without it the search, cart and checkout rules end as
   "could not test", since nothing behind a press can be found before the journeys are approved.

Ground rules changed: "do not pick between candidates" becomes "pick, and say it is your pick"; the files it may write gain
the picks file. All others stay.

A short second skill, `setup`, is the name a new user finds (FR-004). It holds steps 1 to 8 up to the first run and then hands
over to `check`. Skills carry no command that approves a journey.

## Claude Desktop tools

| Tool | Does | Writes |
|---|---|---|
| `meyar_setup_questions` (new) | The questions with suggestions | nothing |
| `meyar_setup_save_profile` (new) | Writes the profile from answers given in the chat; refuses with open questions | the profile |
| `meyar_setup_propose` (new) | `setup propose` with picks as input; returns the list, its photos and the fingerprint | the proposal |
| `meyar_setup_accept` (new) | `setup accept --chat`; needs the fingerprint | map, entry file |
| `meyar_run` (changed) | `areas`, `scenarios`, `rules`, or `all: true`; with none, returns the list and runs nothing | the report |
| `meyar_inspect` (changed) | `cover: true` | nothing |
| `meyar_draft_journey` (new, US7) | Checks a drafted journey | the proposal |
| `meyar_orders_check` (new, US9) | `orders check`: what is still missing | nothing |
| `meyar_orders_run` (new, US9) | An approved order journey in a sandbox that proves itself. No live store | the report |

**Pictures.** `meyar_map_check` (since 0.3.3) and `meyar_setup_propose` give their pictures to the agent, so they go to the model the developer
talks to. Their descriptions and the documents say so openly. The commands in a terminal give none: they write the picture page, for the
developer to open.

Twenty-three tools in all, with the sixteen of 0.3.3. The description of `meyar_setup_accept` says it may be called
only after the developer said yes to this list.

## Paste mode (Claude on the web, ChatGPT)

The same questions, then the `init` line to run; the same picks file to save. The developer runs every command.

## Any scenario, from the developer's words (US7)

- The check skill, the paste-mode files and the desktop tools offer it by name: "Tell me what a shopper does, and I will write it as a
  journey." The agent asks at most two questions: where it starts, and what must be true at the end.
- It drafts the journey from the steps of contracts/journeys.md, never invents a step, proposes missing elements through the one list
  of US4, and writes the chain, the event or the project's rule that judges it.
- It tells the developer which part cannot be done, shows the steps, and gives the `approve` command. It never approves.
- Desktop tool `meyar_draft_journey`: the draft in, the tool's check out. Writes the proposal file only.

## Chains and watched journeys

- The check skill and the paste-mode files explain how to send a chain, and may write one into the project's tracking plan for the
  developer to read. The plan needs no approval; the journey that walks it does, in the terminal.
- No tool starts a watched journey. When the order's event is asked for, the agent gives the developer the `meyar watch` command,
  says that the person places the order, and reads the report afterwards. It never places the order by another way, such as its
  own browser tools.

## Order tests (US9, US10)

- The agent may draft the `orders` block and the journey, run `meyar orders check`, and start an approved order journey in a proven
  sandbox. It never asks for a password or a card, and tells the developer to set the environment variables themselves.
- For the live store it gives the command and explains what cannot be held back. It never starts, permits or settles one.
