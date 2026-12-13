# Quickstart: proving guided setup

Needs a built checkout and the demo store. Nothing here visits a real site.

| # | Do | Expect |
|---|---|---|
| 1 | `meyar init < /dev/null` in an empty folder | Exit 2, the open questions, no file |
| 2 | Pipe two answers, then end the input | Exit 2, no file |
| 3 | `meyar init --defaults`, then a run | `unconfirmed` in the profile; the report names VAT registration and the rules it kept out |
| 4 | `meyar run <demo>` with a profile that has no `scope` | Exit 2, the list, the demo store saw no request |
| 5 | `meyar run <demo> --area search` | Only the search journey walked; "partial: search" beside the score |
| 6 | `meyar run <demo> --scenario arabic-pages` | Only that journey. In 0.3.2 this walked everything |
| 7 | `meyar run <demo> --all` | The same results as 0.3.2 on the same store |
| 8 | Demo with `--variant language-sheet`, `meyar explore` | The report says the page is covered, with a photo; zero presses |
| 9 | `meyar inspect <demo> --cover` | The two language buttons and the country link, and nothing behind them |
| 10 | `setup propose` with a step for the Arabic button, then `setup accept --chat <fingerprint>` | One list with photos; `meyar.entry.yaml` with `how: chat` |
| 11 | Change one character of the proposal, accept with the old fingerprint | Exit 2, nothing written |
| 12 | Explore and run again, ten times | The same button each time, the same results, no model contacted |
| 13 | Each trap in `contracts/safety.md`, with an approved step | `refused`, zero presses |
| 14 | `--variant newsletter-late`, approved close step | Closed once, the journey goes on, both recorded |
| 15 | `--variant redesign`, no map, an agent's picks file | At least 90% right, no wrong line marked certain |
| 16 | Research visit with an entry file in the folder | Zero presses |

**The owner's walk (SC-008)**: a new project, the agent of their choice, their own store. Not repeatable by a test.
