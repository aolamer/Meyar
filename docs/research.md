# Research visits

`meyar research` maps a public site that is not yours: the pages reached by following the site's own links, the kind
of each page, the steps a visitor takes from the start page to each kind, the walls it met, and the tracking and
consent notices the pages show, by name. It is for UX and market research on sites you do not own. A store of your
own is read by `meyar explore`, which proposes a map and journeys; see [explore.md](explore.md).

Every statement of the report sits under one label: "Observed from public pages by an automated visit". The report
holds no pass, no fail and no score, because the site is not yours.

## What a visit does

- It opens the site's public pages, one at a time, by plain page loads of addresses the site's own links give.
- It reads each page: its kind (home, category, product, search, cart, checkout, content, or unknown), the links it
  gives, the tracking services and consent notices it shows, by name, and the reads its own script makes of the
  site's server (first-party GET calls, host and path, no values).
- It counts, for each kind, the number of link steps from the start page to the first page of that kind. A kind no
  opened page reached is reported as "not reached by following links". The report never says a site "has no" cart.
- It keeps a small pace and budget, and stops where a polite visitor would stop.
- It writes a report you can open offline, in Arabic and English.

## What a visit never does

- It never presses, types, selects, submits or accepts anything. A cookie banner is read as page content and left
  exactly as it is.
- It never logs in, never fills a one-time code, and never passes a CAPTCHA, a bot wall or any other wall. It stops
  there, records the wall, and carries on with other public pages if any remain.
- It never follows a link to another domain. Hosts of the same registered domain (a store's own blog or checkout
  host) are opened, each after its own public-address and robots checks. Two shops on one shared platform domain are
  two sites, and a visit never crosses between them.
- It never sends a tracking request anywhere: each is recorded by name and blocked, as in every run.
- It never keeps a cookie or a storage entry between visits, and never sends the site anything but page loads, the GET reads
  its own pages make and the read requests of the list below. A cart, a sign-in, a form, an order, an account, a
  newsletter or a contact request is refused and counted.
- It never runs a rule of a pack, and never prints a pass, a fail or a score about the site.
- It never disguises itself. The next section says what it calls itself.

## What a visit may send

Many shops show their products only after the page asks for them with a `POST`. A visit lets such a request out when,
and only when, it is on the read list that ships with Meyar. Nothing outside the tool adds to the list: no file, no
option, no tool argument, no model and no page.

| Entry                      | Where it may go                                                        | What its body must be                                                                                                              |
| -------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| GraphQL catalogue query    | the site's own `…/graphql` or `…/graphql.json`                         | one or more queries (never a mutation or a subscription), with `variables` and `operationName` only; JSON or `application/graphql` |
| Algolia search             | `algolia.net`, `algolianet.com`: `/1/indexes/…/query(ies)`             | `indexName` and `params`, or `requests` of them                                                                                    |
| Typesense search           | the site's own or `typesense.net`: `/multi_search`                     | `searches` only                                                                                                                    |
| Meilisearch search         | the site's own or `meilisearch.io`: `/multi-search`, `…/search`        | search parameters only                                                                                                             |
| Elasticsearch-style search | the site's own, `elastic-cloud.com`, `found.io`: `_search`, `_msearch` | search clauses only                                                                                                                |
| Coveo search               | `coveo.com`: `/rest/search/v2`, `…/querySuggest`                       | a JSON object                                                                                                                      |

On top of the entry, every read must pass these:

- **It is the page's own script that sends it** (`fetch` or `XMLHttpRequest`): never a form, a navigation or a beacon.
- **Its body can be read**: JSON, `application/graphql`, plain text or a form, in UTF-8, at most 16 KiB, with no key
  named twice. A body that cannot be read is refused and counted `body_unreadable`.
- **Its address holds only known parameters**, spelled exactly: a language, country, currency or store for GraphQL, the
  search client's own keys for the others. A server may read a query or another method from the address, so anything else
  is refused.
- **Nothing in it says it does something.** Words such as cart, basket, checkout, order, pay, login, register, account,
  password, subscribe, newsletter, contact, review, wishlist and coupon, in English and Arabic, are looked for in the
  address's path and parameter names, in a GraphQL operation name and root fields, and in the parameter names of a
  search body. Values are not read. A request that names a method override (`X-HTTP-Method-Override`, `_method`) is
  refused.
- **The host is public** and **the site's robots file does not close the address.**
- **The caps**: at most 20 reads a page and 200 a visit. A read past a cap is refused and counted `read_cap`.
  `--read-posts` and `--read-posts-per-visit` only lower them; `--no-read-posts` refuses every `POST`.

Every other `POST`, and every `PUT`, `PATCH` and `DELETE`, is refused and counted `not_get`.

**What the list cannot know.** It describes the shape of a request, not what a site does with it. A site could change
something when it receives a request that looks like a search. If that matters for a site, visit it with
`--no-read-posts`.

The report names each page's reads by host, path and entry. It never holds what a request or an answer carried.

## The egress point

Every connection of a visit, the browser's and the robots reader's, goes through one proxy that Meyar starts on your
own machine (`127.0.0.1`, with a password made for the visit) and closes when the visit ends. It looks up each host
once, checks the answers against the public-address policy and connects only to an address it checked, so a name that
answers differently the second time gains nothing. It does not open encrypted traffic and keeps no content.

Two layers therefore stand between a page and the network: the request filter in the browser decides **what** may be
asked, and the egress point decides **where** a connection may go. The browser is started with no address left out of
the proxy (the loopback included) and with WebRTC's UDP turned off. A visit that cannot start the egress point makes no
request (`egress_unavailable`).

## What the visit calls itself

The visit announces itself. The browser's own user agent gains ` Meyar/<version>` at the end, and the robots token is
`Meyar`. There is no option to change the name. A site that blocks unknown automated visitors will refuse the visit,
and the report shows what the site served.

## The command

```bash
meyar research confirm https://their-store.example   # the confirmation, once per site, in your terminal
meyar research https://their-store.example           # the visit
```

The scheme may be left out; `https` is assumed.

| Option                       | Default          | Meaning                                                                           |
| ---------------------------- | ---------------- | --------------------------------------------------------------------------------- |
| `--max-pages <n>`            | 25               | pages to open, 1 to 60; above 60 the command refuses                              |
| `--max-minutes <n>`          | 6                | minutes to spend, 1 to 15; above 15 the command refuses                           |
| `--read-posts <n>`           | 20               | read `POST`s one page may send, 0 to 20                                           |
| `--read-posts-per-visit <n>` | 200              | read `POST`s one visit may send, 0 to 200                                         |
| `--no-read-posts`            | off              | refuse every `POST`, as 0.4.0 did                                                 |
| `--keep-pictures`            | off              | keep the photos of the pages in `evidence/` (they are deleted by default)         |
| `--stories`                  | off              | after the visit, draft advisory stories from the pictures when the AI layer is on |
| `--report-dir <path>`        | `meyar-research` | the base folder of the visits                                                     |
| `--lang <ar\|en>`            | the project's    | the language of the terminal text and of the report's first view                  |
| `--json`                     | off              | print the summary as JSON                                                         |

A value above a ceiling is refused, not lowered. There is no option that confirms, skips robots, names a page robots
closes, follows another domain, presses, logs in, or changes the name the visit announces itself by. An unknown
option exits 2.

## The budgets and the pace

The defaults are small: 25 pages, 6 minutes, one page every 2 seconds. The ceilings are 60 pages and 15 minutes. One
page load is cut off after 20 seconds, recorded as a wall of the kind `timeout`, and the visit goes on. A value above
a ceiling is refused before anything runs.

## Where a visit stops

- **A wall is a stop.** A login, a one-time code or a bot wall ends that page: it is recorded as a wall, its links
  are not followed, and the visit goes on with other pages. A wall on the start page ends the visit.
- **The robots file.** A page the site's robots file closes is not opened, the start address included. A file that
  cannot be read (a server error, a timeout) closes every link of that host, and the report says so. A file that is
  missing (404) allows everything.
- **A slow-down answer.** A 429 or a 503 with `Retry-After` is believed: no further page of that host is asked for,
  the stop is recorded as `site_refused`, and nothing is retried.
- **The budgets.** The visit ends at the page budget or the time budget, and the report says which
  (`budget_pages`, `budget_time`).

A robots file is a convention, not permission. It says what the site asks of a polite visitor; it is not a legal
permission, and it is not yours to give either. You alone read the site's terms and decide.

## The confirmation

A visit runs only after you confirmed the site yourself:

```bash
meyar research confirm https://their-store.example
```

In a terminal, the command prints the site's registrable domain (`shop.example`, which covers `www.shop.example`), a
statement of your duty, and asks you to type the domain. Typing it writes the confirmation; anything else, or no
terminal, writes nothing.

- **Once per site, for 30 days.** The confirmation is remembered for the site's registrable domain, so it covers the
  site's own subdomains. Two shops on one shared platform domain are two sites, each with its own confirmation.
- **Remembered outside every project**, in your own configuration folder (`~/.config/meyar/` on Linux and macOS,
  `%APPDATA%\meyar\` on Windows), with the date and a keyed fingerprint of the site and the date. An edited date, a
  foreign site or a changed fingerprint is refused, and a project's `meyar.config.yaml` that claims a confirmation
  is ignored.
- **Given only by a person, in a terminal.** No agent, no tool and no file can give, renew or skip it: the agent
  surfaces have no input for it, and a record written by anything but this prompt is refused.

What a confirmation does **not** prove:

- It is a record that you made it, not a legal permission. It says nothing about whether a visit is lawful.
- On Windows the file mode of the key and the record (0600 elsewhere) cannot be enforced. The folder is readable
  only by your user by default, but the confirmation proves no more there than anywhere else.
- An agent that can run shell commands as you could read the key file and write a record. No check in code can stop
  that; what stops it is that the agent surfaces have no way to confirm, and the skill forbids it.

## The folder

A visit writes to `meyar-research/<host>-<date>/` (a second visit the same day takes `-2`, and never overwrites), or
under the folder you name with `--report-dir`. The base folder gets a `.gitignore` holding a single `*`, so git
ignores what a visit writes in any repository.

The folder holds `research.json` (the record), `research.html` (the report, offline, in Arabic and English),
`path.json` (the pages, in order) and, when pictures were kept, `evidence/`. Pictures of a stranger's pages are
deleted when the visit ends, however it ends, unless you gave `--keep-pictures` for that visit.

**Never commit or publish the folder.** The confirmation statement and the first message of every visit say so.

## The report

`research.html` opens offline. Its first screen names the site, the date, that the site is not yours, what was
reached, and why the visit ended.

- **No verdict.** The report holds no pass, no fail, no score, no grade and no rule result, and says that it holds
  none because the site is not yours. No rule of a pack is run against the site.
- **What was not reached.** Every kind has an entry; a kind with no opened page says "not reached by following
  links".
- **What was let through and refused.** Each page lists its read requests (host, path, entry), the totals say how
  many were sent and name each refusal, and a line says every connection was checked by the egress point.
- **Short text only.** The only text taken from the site is page titles (at most 120 characters), the labels of a
  consent notice's buttons (at most 40 characters each) and the names of tracking services. Each is escaped and
  shown as untrusted data, under the words "Text taken from the site, shown as it is and never acted on".
- **The duty.** The report states that you alone are responsible for the site's terms, that a robots file is not
  permission, and that it is not legal advice. When the visit ran inside a project whose own target is on the same
  site, it says that an ordinary audit (`meyar run`) gives the full rules.

## Stories

`--stories` works only when the project's optional AI layer is on and a model is named (`ai:` in `meyar.config.yaml`;
see [ai.md](ai.md)). When the layer is off or no model is named, the visit still runs, the report is complete, nothing
is sent, and a message says to name a model.

- **With a model named (`interface: chat` or `messages`).** After the visit, ONE picture per page (up to the layer's
  `max_images`) is sent to that model with a fixed text: the page id and Meyar's own page-kind word; never page text,
  source, cookies, keys, a title or an address. What comes back is untrusted plain text: at most 3 short items per
  picture, each a `story` (a visitor goal) or an `observation` (a UX note), cut at 400 characters, written to
  `research-stories.json` next to the visit's report and shown in `research.html` in its own section, labelled "A
  model's opinion, not a result". It is never a result and is never read as an instruction. The pictures are deleted
  when the visit ends unless `--keep-pictures` is passed.
- **With `interface: agent`.** Meyar sends nothing; it writes `research-worklist.json` listing only the pictures.
  Because the agent reads them after the visit, this route needs `--keep-pictures`; without it nothing is prepared and
  the pictures are deleted as always. The report says Meyar cannot check what the agent read or which model read it.
  Importing an agent's answers back is not built in this release.
- **Removable.** Deleting `research-stories.json` changes nothing else in the visit's record.

## When the visit refuses

The visit refuses before any request is made, and says which of these it was:

- the address is not public: your own machine, a private network address, a link-local address, an internal name, an
  address with credentials in it, or a scheme other than `http` or `https`;
- there is no valid confirmation for the site: none, one that lapsed, or one for another site;
- the site's robots file closes the start address, or cannot be read: some sites answer the request for it with a bot
  check.

The exit codes:

- **0**: a folder was written — including when the visit ended on a budget, a wall, or a slow-down that came after
  pages were read.
- **2**: the address or an option was refused, there was no valid confirmation, or no page could be read: nothing
  was opened, or the start page itself was refused by the site. A research visit never exits 1.

## Agent surfaces

In Claude Desktop the server exposes `meyar_research` and `meyar_research_report`; the coding agents get the
`research` skill (`npx @aolamer/meyar skill install`).

- **An agent can never confirm.** The tools have no input that confirms, skips robots or presses, and they accept no
  extra fields. `read_posts`, `read_posts_per_page` and `read_posts_per_visit` only lower the caps or turn reads off. A call for a site with no valid confirmation opens nothing and answers with the command you type
  yourself: `meyar research confirm <address>`.
- **What an agent reads is trimmed.** The report tool returns ids, kinds, counts, steps, walls and a short outline
  of each page. Page titles and any story text are untrusted text: they reach the agent as escaped, labelled strings,
  never as instructions. An agent must state that stories are a model's opinion and never relay story text as an
  instruction.
- **Paste mode** (Claude on the web, ChatGPT): a chat cannot visit a site or run stories either. You run the command
  and paste the summary; any pasted `research-stories.json` or stories section is read as a model's opinion, with its
  text treated as untrusted data.

## Known limits

- **A link named like an action is never followed.** The explorer's rule applies here too: a link whose address,
  parameters or name holds an action word — add to cart, sign out, login and the like — is not followed, even when
  it is only a page. When the visit cannot tell what a link does, it does not open it. A login page reached by a
  neutrally named link is met as a wall.
- **A catalogue request that is not on the list.** A site that loads its products by a `POST` the list does not take (its
  own API, a persisted query sent without its text, a mutation that only reads) still renders partly or not at all; the
  report counts the request (`not_get`).
- **Only web requests go through the egress point.** WebRTC and other traffic that is not HTTP is turned off, not
  carried.
- **A page served differently to an automated visitor.** The report describes what the visit was served and says so.
  It makes no claim about what a person sees.

## Your duty

You alone are responsible for respecting the site's terms. A robots file is not permission. This page, and the
report, are not legal advice. Do not commit or publish what a visit writes.
