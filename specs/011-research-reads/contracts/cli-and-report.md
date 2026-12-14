# Contract: the command, the tool and the report

## Command

`meyar research <address> [--no-read-posts] [--read-posts <n>]` (all of spec 009's options stay).

- `--no-read-posts`: every request that is not a `GET` or a `HEAD` is refused, as in 0.4.0.
- `--read-posts <n>`: the per-page cap, 0 to 20 (0 is `--no-read-posts`); more than 20 is refused with `invalid_options`.
- The first message adds one line, in the terminal language: "Read requests (POST) a page makes to show its products: allowed,
  up to N per page." or "... : refused (--no-read-posts)."

## Tool server

`meyar_research` gains `read_posts?: boolean` (default true) and `read_posts_per_page?: integer 0..20`. Nothing else.

## Report

- Per page, beside "The site's own calls (GET)": "Read requests (POST)" with host, path and the entry's label; "none" when
  none; "and N more" past 50.
- Totals: read requests sent; refusals by reason, each labelled in Arabic and English (`read_cap`: "a cap on read requests was
  reached"; `body_unreadable`: "a request body that could not be read"; `bypassed`: "a request that did not pass the egress
  point").
- One line under the visit's facts: "Every connection was checked by the egress point when it was made." (en, ar)
- Terminal summary and agent summary: the same totals.
- Schema 1, additions optional (data-model.md). A 0.4.0 research file loads unchanged; the fixtures keep one.
