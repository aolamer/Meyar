# Data model: Research reads (spec 011)

## ReadListEntry (code, `research/read-list.ts`)

| field | meaning |
|-------|---------|
| `id` | stable name, shown in the report (`graphql-query`, `algolia-search`, ...) |
| `label` | `{en, ar}` |
| `hosts` | `"own"` (the visit's site: the named host and the hosts of its registered domain) and/or vendor host suffixes |
| `paths` | path patterns; identifiers folded as the report folds them |
| `body` | a pure function `(text) => "read" \| "not_read"`; never throws, never keeps the text |

Rules: no entry is loaded from a file, a profile, the confirmation, an agent or a page. Every entry has a demo-store case.

## GuardedRequest (extended, `safety/request-filter.ts`)

Adds optional `body: string | null` (text post data, null when absent or binary) and `contentType: string | null`.
Read only by the research guard; dropped after the decision.

## ReadDecision (in the research guard)

`{ verdict: "allowed", entry: id } | { verdict: "refused", reason }`, reason one of `not_get`, `not_public`,
`body_unreadable`, `read_cap`. Order of checks: scheme, method (`GET`/`HEAD` → today's path), off switch, caps, body
readable and under 16 KiB, action words in address and body, an entry that matches host + path + body, the robots file of
the host for the path, the public-address check.

## ReadPostRecord (report, per page)

`{host, path, entry}`; at most 50 per page, then `read_posts_more`. No body, no response, no value.

## Refusal counts (report)

`not_get`, `not_public`, `off_scope` (spec 009) plus optional `read_cap`, `body_unreadable`, `bypassed`.

## EgressPoint (per visit, `research/egress.ts`)

| part | meaning |
|------|---------|
| `server` | `http://127.0.0.1:<port>` |
| `token` | random per visit; required in `Proxy-Authorization` |
| `pins` | host → the checked addresses; set at the host's first connection; never refreshed |
| `dial(host, port)` | resolve once, check, pin, connect to a pinned address; refuse with `not_public` otherwise |
| `log` | each connection: host, port, address, or the refusal; counts only reach the report |

Lifecycle: started before the session opens (the visit does not start without it), closed in the visit's `finally`, on every
end (budget, wall, error, the user's stop, a signal). No state outlives the visit.

## Research file (schema 1, additions all optional)

- top: `read_posts: {allowed, per_page, per_visit}`, `egress: "checked"`
- page: `read_posts[]`, `read_posts_more`
- `refused_requests`: `read_cap?`, `body_unreadable?`, `bypassed?`
