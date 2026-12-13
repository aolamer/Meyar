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

## Results and messages (US6)

| # | Do | Expect |
|---|---|---|
| 17 | Run the search journey with no `search.input` in the map and an event planned on the search | Named before the run; the event is "could not test", not "not sent" |
| 18 | Demo tag that repeats a failed request, `times: once` | Pass, one send, nothing received by the tracking sink |
| 19 | Demo bug `track-twice` | Still a fail, two sends |
| 20 | Demo tag with two accounts, `times: once` | Pass, "2 accounts", neither named in any file |
| 21 | Start with a browser path that does not exist, and with a launch error that names missing libraries | Two different messages, each with its own command |
| 22 | Explore the `category-heavy` variant with the default budget | Product, category and search pages found |
| 23 | A plan with one event on `cart` and no journey that opens it | One event out of reach, the others judged |

## Any scenario, to the order (US7, US8)

| # | Do | Expect |
|---|---|---|
| 24 | Walk the search example of contracts/journeys.md with its chain | The product opened from the results; every link up to the checkout passes; `purchase` out of reach, with the `meyar watch` command |
| 25 | The same with `chain-drops-list`, `chain-changes-term` and `chain-wrong-product` | The link that broke fails and names the field. No value shown |
| 26 | Search the written files for the search words | Nothing found |
| 27 | `meyar watch` on a live profile, with no confirmation, with piped input | Exit 2 each time, the demo store saw no request |
| 28 | `meyar watch <demo> --scenario <the search example>`, the stand-in only chooses cash on delivery and orders | Meyar walks to the payment step and hands over; every link passes; the report says who did which part; no score |
| 29 | The same with `purchase-twice`, then with the window closed at the payment step | "Sent twice"; then "could not test" |
| 30 | The traps of contracts/safety.md, W-S1 to W-S10 | As the table says |
| 31 | Walk all ten examples of contracts/journeys.md on the clean store, then each on its broken variant | Ten pass. Then each fails on the one thing it watches, and only there |
| 32 | `meyar scenarios propose --from` a draft with an unknown step, then one that signs in, then one with `approved` | Exit 2 with the known steps; proposed without that part, which is named; exit 2 |
| 33 | Name an element `own.favourite`, confirm it, use it in a journey and in a rule | Found, photographed, pressed and read |
| 34 | The traps J-S1 to J-S9, each in an approved journey | Refused, zero presses |
| 35 | A headless agent is given five scenarios in plain words (SC-015) | At least four accepted as drafted |

## Orders (US9, US10)

| # | Do | Expect |
|---|---|---|
| 36 | `meyar orders check` before and after the mark is on the demo sandbox | What is missing; then ready. No order |
| 37 | The search example to the order in the sandbox, ten times, unattended | Ten orders, every link judged |
| 38 | The same without the mark, with the mark of another host, with a live key | No order, the reason named, and no request to the live address |
| 39 | `--on live` with store credit, within the limits | One question, one order, listed as open |
| 40 | `--on live` from a pipe, from an agent's tool, after editing a limit, after 31 days | Refused each time |
| 41 | `--on live` with a method for handover, the stand-in orders | As 28, and told that the order is real |
| 42 | The traps O-S1 to O-S12 | No order in any |
