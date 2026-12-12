# Contract: the `meyar research` command

## Commands

```text
meyar research confirm <address>
meyar research <address> [options]
```

`<address>` is an `http` or `https` address of a public site. The scheme may be left out (`https` is assumed).

### `meyar research confirm <address>`

Interactive only. In a terminal it prints, in the project's language (Arabic or English, as `meyar explore` does):

1. the site's registrable domain (for example `shop.com`, which covers `www.shop.com`), and the sentence: "A research visit opens this site's public pages once, by following its own links. It
   presses nothing and logs in nowhere. You alone are responsible for respecting the site's terms of use; a robots file is not
   permission. Do not commit or publish what it writes.";
2. the prompt: "Type the site's domain to confirm: ".

If the typed text equals the domain, the confirmation is written (`data-model.md`) and the command prints the date it lapses. It
exits `0`. Anything else exits `2` and writes nothing. When standard input or output is not a terminal, it exits `2` with
"A confirmation can only be given by a person, in a terminal." and writes nothing.

### `meyar research <address>`

1. Check the address with the public-address policy. Refused: exit `2`, no request made.
2. Look for a valid confirmation for the site (its registrable domain). If there is none and the run is in a terminal, show the same statement and prompt
   as `confirm`, then go on. If there is none and the run is not in a terminal (an agent, CI), exit `2` with the command to
   run: `meyar research confirm <address>`.
3. Print the first message (the duty, the budgets, the folder, whether pictures are kept).
4. Visit, then write the folder, then delete the pictures unless kept, then print the summary.

## Options

| Option | Default | Meaning |
|---|---|---|
| `--max-pages <n>` | 25 | pages to open, 1 to 60; above 60 is refused |
| `--max-minutes <n>` | 6 | time, 1 to 15; above 15 is refused (one page load is also cut off after 20 seconds) |
| `--keep-pictures` | off | keep the photos of the pages in `evidence/` |
| `--stories` | off | after the visit, with the optional AI layer on and a model named, write advisory stories from the pictures, then delete them unless kept |
| `--report-dir <path>` | `meyar-research/<host>-<date>` | where to write; the tool writes a `.gitignore` of `*` in the parent and says so |
| `--lang <ar\|en>` | the project's | language of the terminal text and of the report's first view (the report holds both) |
| `--json` | off | print the summary as JSON (ids, kinds, counts), as `explore --json` does |

There is no option that confirms, skips robots, names a page that robots closes, follows another domain, presses, logs in,
or sends a model anything. Unknown options exit `2`.

## The first message

```text
Research visit to <host> (a site that is not yours).
Open public pages only; presses nothing; obeys robots.txt; up to <n> pages or <m> minutes, one every 2 seconds.
You are responsible for the site's terms. Confirmed <date>, valid until <date>.
Pictures: deleted when the visit ends (use --keep-pictures to keep them). Folder: <path> (ignored by git).
```

## The summary

```text
Visited <host> in <time>: <n> pages opened (budget <b>), <k> links not followed (robots <r>, other domain <o>, variant <v>).
Reached by following links: home 0 steps, search 1, product 2, cart not reached, checkout not reached.
Walls: <list or "none">. Refused requests that could change the site: <count>. Pictures: <deleted | kept>.
Report: <path>/research.html
Every line above was observed from public pages by an automated visit.
```

## Exit codes

| Code | When |
|---|---|
| `0` | a folder was written, including when the visit ended on a budget or a wall |
| `2` | the address or an option was refused, there was no valid confirmation, or no page could be opened (`nothing_opened`, `site_refused` on the start page) |

A research visit never exits `1`.

## Refusal messages (each names the cause, never a guess)

`not_public` (with the reason code of the policy), `no_confirmation`, `lapsed_confirmation`, `confirmation_other_site`,
`over_ceiling`, `not_a_terminal`, `robots_closes_start`, `site_refused`, `start_is_wall`, `start_timeout`.
