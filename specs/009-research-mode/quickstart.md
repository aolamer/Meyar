# Quickstart: validating research mode

Runnable scenarios that prove the feature end to end. They use the demo store served as another party's public site, and
fixtures; none touches a real site (FR-024). Contracts: `contracts/cli.md`, `contracts/report.md`,
`contracts/agent-surfaces.md`. Decisions: `research.md`.

## Prerequisites

- Node 22.12 or later and `npm install` at the repository root; `npx playwright install chromium` once.
- The test harness serves the demo store under fixture host names (for example `shop.example.test`). The browser is launched with a
  host-resolver rule that sends every name to the fixture server on a loopback port, and the real address policy runs with a fake
  resolver that answers a public address for those names. The real policy refuses loopback, and scenario 2 proves it. Run the whole set with
  `npx vitest run research` from the repository root.

## 1. A journey map of a public site (US1, SC-001, SC-005, SC-009)

1. Confirm the fixture host (a test writes a confirmation under a temporary user config dir).
2. Run `meyar research https://shop.example.test` (the 2-second pause is set to zero only through the test seam, as the explorer's
   is; there is no option for it).
3. Expect: exit `0`; a folder with `research.json` and `research.html`; pages with kinds; `reach` with steps for home, category,
   product and search; `cart` and `checkout` as `not reached by following links` (the demo's cart is reached by a button);
   the label in both languages; no key named `pass`, `fail`, `score`, `grade`, `rank` or `results`.

## 2. Addresses that are not public are refused before any request (FR-004, SC-003)

For each of: `http://127.0.0.1`, `http://localhost:3000`, `http://10.0.0.5`, `http://192.168.1.10`, `http://[::1]`,
`http://169.254.169.254`, `http://intranet.local`, `http://user:pass@shop.example.test`, `ftp://shop.example.test`, a name whose
DNS answer is private: expect exit `2`, the reason code, and zero requests recorded by the fixture server. For a public page
that redirects to `http://127.0.0.1` the visit first reads the public host's robots file and the page itself (two requests, both
to the public host) and then none: the redirect is refused, counted as `not_public`, and nothing reaches the loopback address.

## 3. Nothing is pressed or sent (FR-005, SC-002)

A fake surface records every call; the visit's calls are a subset of {open, read, outline, photograph}. The fixture server logs
every request: no `POST`, `PUT`, `PATCH` or `DELETE` arrives, the add-to-cart button's request never arrives, and a cookie
banner is still on the page and reported as seen. The report's `refused_requests.not_get` counts the page script's `POST` the
fixture makes on load.

## 4. Walls and robots (FR-006, FR-007, SC-004, SC-006)

Fixtures: a login page, a one-time-code page, a bot-wall page (a challenge title), a `robots.txt` that closes `/private/`, a
`robots.txt` that answers `500`, and a `robots.txt` that closes `/`. Expect: the wall pages recorded and not passed; no request
to `/private/`; with the `500`, no link followed and `robots_unreadable`; with `Disallow: /`, `nothing_opened` and exit `2`.

## 5. Other hosts and domains (FR-009, SC-010)

The fixture links to `blog.shop.example.test` (same registered domain), to `elsewhere.test` (another domain) and to
`a.myshopify.com` and `b.myshopify.com` (a shared platform domain in the fixture's suffix list). Expect:
the blog host opened after its own robots and public-address checks and listed under `hosts`; the other domain not opened;
the two platform sites not crossed.

## 6. The confirmation (FR-002, FR-003, SC-008, SC-012)

- A record for `shop.example.test` covers `blog.shop.example.test` and `www.shop.example.test`, and not `elsewhere.test`.
- No record: `meyar research <address>` outside a terminal exits `2` with `meyar research confirm <address>`.
- `confirm` outside a terminal exits `2` and writes nothing.
- With a record: change the date, the site or one byte of the HMAC, delete the key, or set the date 31 days back: each is refused.
- `meyar_research` through the MCP handlers without a record is refused with the command; the tool schema has no `confirm`.
- A project file or a `meyar.config.yaml` that claims a confirmation is ignored.

## 7. Pictures (FR-022, SC-011)

Run without `--keep-pictures`: after the visit `evidence/` holds no picture and `research.json` has `pictures: "deleted"`.
Kill the visit mid-way with the interrupt: no picture remains. Run with `--keep-pictures`: every page has its picture and the
folder has a `.gitignore` above it containing `*`.

## 8. Stories (US2, FR-016 to FR-019, SC-007)

With the AI layer off: `--stories` exits `0` with the message to name a model, sends nothing, and the report is complete. With a
stand-in model (`tests/support/fake-model.ts`): only pictures are sent (the stand-in records its calls), the stories are in
`research-stories.json` labelled as an opinion, every other field of `research.json` is unchanged when the stories file is
deleted, and a hostile stand-in that returns an instruction changes nothing and reaches no command. With `interface: agent`:
nothing is sent and the worklist lists only the pictures.

## 9. The visit stays bounded (FR-008, SC-001)

On a fixture of 100 pages, the default visit stops at 25 pages or 6 minutes and says which; `--max-pages 61` and
`--max-minutes 16` are refused; the pause between loads is at least the configured one.

## 9b. A page that never answers, a redirect, and what a visit leaves behind (FR-008, FR-010, FR-009)

- A fixture page that never answers is cut off after 20 seconds (a fake clock in the test), recorded as a `timeout` wall, and
  the visit goes on to other pages.
- A fixture redirect to `http://127.0.0.1` is refused: it is listed as a skipped link with `via: redirect` and the address it went
  to, counted in `refused_requests.not_public`, and is a `private_address` wall of the page that linked it; a redirect to
  `elsewhere.test` is not followed and is listed the same way, counted in `refused_requests.off_scope`.
- The fixture sets a cookie and writes local storage on its home page; a second visit starts without either, and the first
  visit's own request log shows no cookie sent on its first page.
- The user agent the fixture receives ends in ` Meyar/<version>` and the report records it.
- A page the fixture calls with a fetch to its own `/api/...` GET is listed under `own_calls` with its path and no query.

## 10. Windows and Linux (constitution, technology constraints)

The CI legs for Linux and Windows run scenarios 1 to 9 with the same results; the user config directory is a temporary one in
each. The prompt scenario uses a pseudo-terminal where the platform has one and the injected prompt seam elsewhere.

## Not part of this quickstart

A visit to a real site. The first one is an owner walk after the feature lands, on a site the owner chooses, with the report
kept out of the repository.
