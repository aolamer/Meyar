# Data model: Research mode

Entities of the spec, with their fields and rules. Field names are the ones the files hold (`research.json` is the
machine-readable record; its full shape is in `contracts/report.md`). No page text is a field except the short labels named below.

## Research visit

One dated run against one public site. Never merged with another visit.

| Field | Meaning |
|---|---|
| `schema` | `1` |
| `tool_version` | the Meyar version that ran it |
| `address` | the start address as given, normalised, with no user name, password, fragment or tracking parameter |
| `host` | its host |
| `scope` | the registrable domain the visit stayed in, and whether it was a shared platform domain (so a suffix) |
| `confirmation` | `{date, valid_until}` of the user's confirmation; never the key or the HMAC |
| `started`, `ended` | ISO times |
| `ended_because` | one of `done`, `budget_pages`, `budget_time`, `wall`, `robots_unreadable`, `nothing_opened`, `interrupted`, `site_refused` |
| `budgets` | `{pages, minutes, pause_ms, page_timeout_ms}` as used, and the ceilings |
| `user_agent` | the user agent sent, always ending in ` Meyar/<version>` |
| `profile` | the project's profile name when the visit ran inside a project that has one, else `null` (Principle III) |
| `own_site_hint` | `true` when the project's own target is on the same registrable domain, so the report suggests an ordinary audit |
| `pictures` | `kept` or `deleted` |
| `label` | the sentence that every statement sits under: "observed from public pages by an automated visit" (ar and en) |
| `verdict` | absent. The schema has no field named `pass`, `fail`, `score`, `grade`, `rank` or `results`, and a test checks it |

**States**: `refused` (no request made; nothing written beyond the refusal line) → `running` → `ended`. A visit that wrote
a folder always has `ended_because`.

## Observed page

A page the visit opened, within the budget.

| Field | Meaning |
|---|---|
| `id` | `p1`, `p2`, … in the order opened |
| `address` | normalised, query parameters that only vary the page removed as the explorer does |
| `host` | one of the hosts of the scope |
| `kind` | `home`, `category`, `product`, `search`, `cart`, `checkout`, `content` or `unknown` |
| `kind_basis` | the pack's rule that placed it (a path word, a role, a content hint), as an id; never page text |
| `steps_from_start` | the least number of link steps from the start page; `0` for the start page |
| `links_to` | ids of observed pages it links to |
| `links_out` | counts of links not followed, by reason: `off_site`, `robots`, `variant`, `action`, `file`, `never`, `budget` |
| `wall` | a Wall, or absent |
| `refused_requests` | count of requests the filter refused on this page, by reason |
| `tracking` | names of tracking services seen (as the pack names them), and the events' names the explorer records; never parameters' values |
| `own_calls` | the site's own first-party GET calls the page made (fetch or XHR), as `{host, path}` with the query dropped and numeric or identifier segments shown as `:id`; at most 50 per page, with a count of the rest |
| `consent` | whether a banner was seen, and the label of its buttons as the pack's words match them (a short, escaped label) |
| `picture` | a file name under `evidence/` when pictures were kept, else absent |
| `title` | the page's title, at most 120 characters, escaped; shown as untrusted text |

## Kind reach

One per page kind: `{kind, reached: boolean, first_page, steps}`; `reached: false` prints "not reached by following links".

## Wall

`{kind: login | otp | bot | system | timeout | site_refused | private_address | robots_unreadable, page, host}`. Each kind has a sentence saying that pages behind it were not read and that the rest of the site may not be public.

## Skipped link

`{from, address, reason, via}`, where `via` is `link` or `redirect` (a redirect to another domain is recorded with the address it went to); the list is capped (as the explorer's is) and the rest counted.

## Host opened

`{host, robots: found | missing | unreadable, pages}`. Every host of the scope that the visit contacted for a page is listed; hosts
contacted only for sub-requests (a CDN) are listed separately in `subresource_hosts` as names, since the page loaded them.

## Confirmation (user-level, outside every project)

Held in `<user config dir>/meyar/research-confirmations.json`; the key is in `research.key` beside it.

| Field | Meaning |
|---|---|
| `site` | the confirmed site: its registrable domain |
| `date` | when it was confirmed, `YYYY-MM-DD` |
| `tool_version` | the version that wrote it |
| `mac` | HMAC-SHA-256 of `site|date` |

Rules: valid only if `mac` verifies under the key, `site` equals the visit's site, and the date is within 30 days. A record
that fails any of them is ignored, as if absent. A confirmation is made only by the interactive prompt of `meyar research
confirm`. Nothing else in the tool writes this file.

## Advisory story

`{id, kind: story | observation, page, text}` in `research-stories.json`, with `model` (the name the developer gave), the
instruction hash and what was sent (the number of pictures). `text` is at most 400 characters, escaped, shown as plain text,
and never read by the tool as a value. The file carries the label "a model's opinion, not a result".

## Folder layout

```text
meyar-research/
├── .gitignore                    # a single "*", written by the tool on the first visit
└── <host>-<YYYY-MM-DD>[-n]/
    ├── research.json             # the record (contracts/report.md)
    ├── research.html             # the report, ar and en, offline
    ├── research-stories.json     # only when stories were made
    ├── path.json                 # the path record, as the explorer writes it
    └── evidence/                 # photos; deleted at the end unless --keep-pictures
```

Nothing from the visit's browser (cookies, storage, cache) outlives it.
