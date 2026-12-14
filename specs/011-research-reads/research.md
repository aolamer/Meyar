# Research: Research reads (spec 011)

Each section: the decision, why, and what was rejected. Nothing here touches a real site: every case is proven on the
demo store's foreign site (constitution VII).

## 1. Where the read rule lives: the research guard, with the body

**Decision**: the read list is checked in the research guard (`research/filter.ts`), the caller-supplied guard of the
safety request filter. `GuardedRequest` gains an optional `body` (the request's post data as text, or null when there is
none or it is binary) and `headers` it needs (`content-type` only). The filter reads them from Playwright's `Request`
(`postData()`, `headerValue('content-type')`) before it calls the guard. Other guards ignore the new fields.

**Why**: the filter already sees every request with its method before it leaves, and spec 009's tests already prove it.
The owner chose no decryption (FR-010), so the browser layer is the only place that can read a method and a body.

**Rejected**: a second route handler for `POST` only (two places to keep in step); reading the body in the egress point
(needs decryption, rejected by the owner).

## 2. The first entries of the read list

**Decision**: the list ships in `research/read-list.ts` as data, each entry with an id, a label (en, ar), where it may go
(the site's own hosts, or named vendor hosts), a path pattern, and a body check. The first entries:

| id | where | path | body |
|----|-------|------|------|
| `graphql-query` | the site's own hosts | ends in `/graphql` or `/graphql.json`, or `/api/<version>/graphql.json` | JSON `{query, variables?, operationName?}` (or a JSON array of them), or an `application/graphql` text; every document parses and holds only `query` operations (or the shorthand `{ ... }`); no `mutation`, no `subscription` |
| `algolia-search` | `*.algolia.net`, `*.algolianet.com` | `/1/indexes/*/queries`, `/1/indexes/<name>/query` | JSON with `requests[]` of `{indexName, params?}` or `{params}`; nothing else at the top level |
| `typesense-search` | the site's own hosts, `*.typesense.net` | `/multi_search` | JSON `{searches: [...]}` |
| `meilisearch-search` | the site's own hosts, `*.meilisearch.io` | `/multi-search`, `/indexes/<name>/search` | JSON object of search parameters |
| `elastic-search` | the site's own hosts, `*.elastic-cloud.com`, `*.found.io` | `/_search`, `/<index>/_search`, `/_msearch`, `/<index>/_msearch` | JSON (or NDJSON for `_msearch`) whose keys are search keys only |
| `coveo-search` | `*.coveo.com` | `/rest/search/v2`, `/rest/search/v2/querySuggest` | JSON object |

On every entry, the action-word check applies before the entry's own, only where a request says what it does (finding U1
of the analysis, 2026-12-14): the address's path segments and query parameter names; a GraphQL operation's name and its root
fields; a search service's parameter names. Field selections, sort and filter keys, and string values (a category name, a
search term) are not looked at: a catalogue query asks for `rating`, `review_count` or `orderBy` as a matter of course. Words
are matched as whole tokens after splitting on case, `_`, `-`, `/` and `.` (`addToCart` gives `add`, `to`, `cart`; `sort_order`
gives `sort`, `order` as a sort key, which is not a place looked at; `display` is one token and holds no action). The action words are the spec's list (FR-002) in
English and Arabic: cart, basket, bag, checkout, order, pay, payment, login, signin, sign-in, logout, register, signup,
account, password, subscribe, newsletter, contact, review, rating, wishlist, favorite, coupon, voucher, address, and
their Arabic forms (سلة، الدفع، طلب، تسجيل، دخول، حساب، كلمة المرور، اشتراك، النشرة، تواصل، تقييم، المفضلة، قسيمة،
and `address` only in an address, never in a body, because the Arabic word also means "title"). A GraphQL query whose root
field names an action (`cart`, `customer`, `checkout`) is refused even when it only reads: a stricter rule that costs a few
reads, never a write.

**Content types** (FR-004): `application/json`, `application/graphql`, `application/x-www-form-urlencoded` (Algolia sends its
JSON that way to avoid a preflight) and `text/plain`; any other, or none, is `body_unreadable`.

**Why**: GraphQL query documents are a syntactic read: the language marks writes as `mutation`. Shopify's storefront API,
Magento 2 and most headless stores read their catalogue that way on their own host. The search services named are the ones
that take a `POST` for a search (Algolia sends its JSON with a form content type to avoid a preflight; the check reads the
body, not the content type's name). Services that search with `GET` (Klevu, Constructor, Doofinder, Searchanise, Salla's
and Zid's storefront calls) pass today and need no entry. Each entry gets a demo-store case before it ships.

**Rejected**: WordPress `admin-ajax.php` and Next.js server actions (one address for reads and writes alike, decided by a
field that a page sets: not provable); persisted GraphQL queries by hash (what they do is not in the request); a list
the developer extends (the owner chose A).

## 3. Caps and limits

**Decision**: a body is read only when it is text and at most 16 KiB; a GraphQL document of more than 200 fields, or nested
deeper than 15, is refused (a shape that big is not a page's catalogue read). 20 read `POST`s per page and 200 per visit;
the user can lower both, `--read-posts <n>` per page and `--read-posts-per-visit <n>` (0 in either refuses all, as
`--no-read-posts`). Past a cap the request is
refused with `read_cap`.

**Why**: an infinite-scroll listing sends one request per screen; 20 covers a page well inside the page budget, and the
time budget already bounds a visit. The numbers are small on purpose, like spec 009's budgets.

## 4. The egress point: a local proxy with a pinned dial

**Decision**: `research/egress.ts` starts, per visit, an HTTP proxy server on `127.0.0.1`, port 0, that answers `CONNECT`
(for `https:`) and absolute-form requests (for `http:`). It requires a per-visit random token in `Proxy-Authorization`
(Playwright's `proxy: {server, username, password}`), so nothing else on the machine can use it. For every connection it
calls one function, `dial(host, port)`:

1. ask the public-address policy for the host's checked answers: the policy resolves a host once per visit and now keeps
   the answers with its verdict, so the guard, the links' checks and the egress point share one lookup (finding U2);
2. any non-public answer, or none, refuses the host;
3. pin those answers for the rest of the visit, and connect to one of them, never resolving again.

The same `dial` serves the tool's own robots requests: `loadRobots` for a research visit gets a fetch that connects through
`node:https`/`node:http` with `lookup` replaced by the pinned answer (no new dependency: undici's `ProxyAgent` is not a
dependency of the package). The proxy keeps a log of each connection: host, port, the address it went to, or the refusal.

**Why**: the window was between the check and the connection. Pinning makes them the same answer: the address the policy
judged is the one connected to, whatever the name server says later. One `dial` for the browser and the robots request is
the single egress point the spec asks for. A per-visit token and the loopback bind keep it the visit's own.

**Rejected**: resolving again at every connection and checking again (closes the window too, but a name can flip between
pages and make a visit's hosts inconsistent; pinning is simpler and stricter); a SOCKS proxy (Chromium's SOCKS5 does local
DNS unless `socks5h`, and Playwright's proxy option is simplest with HTTP); a system-wide firewall rule (needs root, and the
tool runs as the user).

## 5. Chromium through the proxy

**Decision**: the research session launches Chromium with Playwright's `proxy` option and these flags:
`--proxy-bypass-list=<-loopback>` (Chromium otherwise sends loopback addresses directly), and
`--force-webrtc-ip-handling-policy=disable_non_proxied_udp` (WebRTC must not open UDP that skips the proxy). QUIC is not
used through an HTTP proxy. The tests' `--host-resolver-rules` mapping goes away for research visits: the proxy resolves,
and the harness injects a resolver and a dial map instead (section 7).

**Why**: with a proxy, Chromium sends the host name to the proxy and resolves nothing itself for those requests, so the
proxy's answer is the only one used.

## 6. The response address check under the proxy

**Decision**: `checkResponse(serverAddr)` in a research visit accepts exactly the egress point's own address and port, and
refuses every other answer as `bypassed`. This rests on Chromium reporting the proxy as the server of a proxied response, for
`https:` too; task T006 checks it first, and if it does not hold, a bypass is detected from the proxy's connection log
instead (a response whose request never reached the proxy). The address checks that matter move to the proxy's dial; the browser's check
becomes a detector of a request that did not go through the proxy (FR-012).

**Why**: through a proxy, Chromium reports the proxy as the server, so spec 009's check would see `127.0.0.1` on every
response and refuse it. Turning it into a bypass detector keeps a second layer (FR-013) that means something.

## 7. Tests without a real network

**Decision**: the egress point takes two seams: `resolve` (the harness's fixture resolver, which answers a public-looking
address for fixture names) and `connect(address, port)` (the harness maps that address to the fixture server on
`127.0.0.1:<port>`; production uses `net.connect`). A rebinding resolver answers in four patterns (public then private;
private then public; public and private at once; public, then a failure). Each runs 100 times at the egress point's `dial`
(fast, a unit test) and 3 times through a whole visit, for the browser and for the robots request (SC-003); 800 whole visits
would make the e2e suite too slow for CI. A bypass test opens, from a page, a direct address the proxy never saw (a second
fixture port reached through a host-resolver rule given only to that test) and expects `bypassed`.

A WebRTC test opens an `RTCPeerConnection` to a fixture STUN listener on UDP that must receive nothing; if a headless Chromium
does not start the attempt at all, the test asserts the launch flag instead and the ledger names the gap.

The timing test's run without the egress point uses a seam in the visit's test dependencies only; nothing in the options, the
command or the tool server can reach it (finding D1, Principle II: "start no visit without it").

## 8. The report

**Decision**: the research file (schema 1, strict) gains optional fields: `read_posts: {allowed: boolean, per_page: n,
per_visit: n}` at the top; per page `read_posts: [{host, path, entry}]` (folded as `own_calls`, at most 50) and
`read_posts_more`; `refused_requests` gains optional `read_cap`, `body_unreadable`, `bypassed`; `egress: "checked"`. A 0.4.0
file has none of them and loads; a file of this version may not load in 0.4.0 (strict), which the changelog says, as
0.4.0's did. The `not_get` reason keeps its meaning: a request that is not a read, refused.

## 9. Turning it off

**Decision**: `meyar research <address> --no-read-posts`, and `read_posts: false` on the `meyar_research` tool. There is no
option that turns them on or widens the list. The first message says which, in the user's language.

## 10. What the docs say

`docs/research.md` gains "What a visit may send": the list, by name, with what each accepts; that the list describes the
shape of a request and not what a site does with it; the caps; the egress point and the two layers. "Known limits" drops the
DNS window and the `POST` catalogue, and adds: a site whose catalogue `POST` is not on the list still maps partly; WebRTC
and other non-HTTP traffic is closed, not proxied.
