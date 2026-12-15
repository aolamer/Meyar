# Ledger: spec 011, research reads

## The owner's decisions

| Date | Decision | Source |
|------|----------|--------|
| 2026-12-13 | A spec of its own after 010: a narrow read-only `POST` in research mode, and the egress proxy with it (spec 009, T058) | Owner |
| 2026-12-14 | Q1: the read list ships with Meyar and nothing else adds to it (A). Q2: reads are on in every visit (A). Q3: the egress point checks addresses only, it decrypts nothing (A) | Owner: "1.a, 2.A, 3. A" |
| 2026-12-14 | G1: constitution 14.0.0 (MAJOR, Principle II's research clause) | Owner: "amendment approved" |

## Choices the agent made that the owner may overrule (T030)

- The first entries of the list: GraphQL queries on the site's own hosts; Algolia, Typesense, Meilisearch, Elasticsearch-style and Coveo searches.
- Accepted content types: JSON, GraphQL, form-encoded (Algolia labels its JSON so) and plain text.
- 16 KiB per body, 20 reads per page, 200 per visit; both caps can be lowered, never raised.
- Action words are matched whole, and only where a request says what it does (address path and query names, GraphQL operation name and root fields, search parameter names). A GraphQL query whose root field is `cart`, `customer` or `checkout` is refused though it only reads.
- `--no-read-posts` turns reads off for one visit: an addition of this spec.
- Stricter than the contract, added while building: a `POST` is let out only from a page's own `fetch` or XHR (never a form submission or a beacon); a method-override header or `_method` field refuses it; a GraphQL address with `query`, `mutation`, `extensions` or `operationName` in its query string is refused.

## Found while building

- **`checkResponse` was never wired in (2026-12-14).** Spec 009's plan, ledger (R1) and `docs/research.md` say the address that answered each page is checked. The function exists in `research/address-policy.ts` and only tests call it, in 0.3.x and 0.4.0. So the DNS window was wider than documented: a name that answered public to Meyar's check and private to the browser could have had its page read into the report. This spec closes it (the egress point pins the checked address, and T009 wires the response check). T022 corrects the docs and T024 says it in the changelog.
- **T006 (spike, 2026-12-14).** Through a proxy, Chromium reports the proxy's own address and port as the server for `http:` and `https:`, redirect follow-ups included. T009 uses that.
- **The egress check (T007 to T009).** `checkResponse` is removed with its tests: a response is now checked against the egress point's own address. A response the browser answers itself (tracking refused locally) names no server and is accepted; a page that names none is accepted only if the egress point's log shows its host.
- **T015, the proofs.** Twelve whole visits against the four rebinding patterns, for the start host and for a host the
  site leads to: nothing reached the private listener, and each name was resolved once. WebRTC was proved, not only the
  flag: the same page sends datagrams from a plain browser and none from a visit, so there is no gap to name. The bypass
  is made with `--proxy-server=direct://` as a test's launch argument (the headless shell ignores `--no-proxy-server`);
  the command and the tool never pass launch arguments from a caller.
- **T016, the cost.** Median of five: 7587 ms through the egress point, 7557 ms past it (+0.4%, limit 15%). The way past
  it is the existing `deps.openSession` and `deps.load` seams used by the test; no new seam was added.
- **A guard test changed** (found while running the whole unit suite for T023): `ai-boundary.test.ts` let HTTP servers
  live only under `src/dashboard`. `research/egress.ts` is named there as the second exception (it is the proxy the spec
  asks for: loopback only, the visit's token, closed with the visit). No other file is let in.
- **T008.** The robots file is read by a plain `GET` over the socket the egress point dialled, not by a `lookup` override: the same pinned address, with less in between.
- **A page is read once it falls quiet** (T014). Many shops fill a page after it has loaded, so the visit waits for the network to be idle, at most 3 s, before it reads. Not in the plan; without it a catalogue loaded by `POST` can be read empty.
- **An empty `POST`** with no content type is counted `not_get` (a write), not `body_unreadable`: there was no body to fail to read.
- **Totals.** `read_posts.sent` at the top of the file counts every read let out, a failed page's included, so it can be larger than the sum of the pages' lists.
- **The filter asks the guard twice.** The page route and the browser-level interception both see a request, so an allowed read would count twice. The filter now remembers each non-`GET` it let go and does not ask again for the same method, address and bytes. A redirect's repeated `POST` and follow-up `GET` are seen only at the browser level, and are judged there.

## Review before landing (2026-12-14)

The branch had been read by its author only, so one independent read-only review ran before `main`. It found five
defects, and each was reproduced by a failing test before it was fixed:

1. An approval the page route gave for a request the page then gave up could carry a different one past the guard
   (a form `POST` reached the site while only a JSON one had been asked about). The key now holds everything the guard
   reads.
2. The address of a read was not checked beyond four exact names: `?Query=`, `?%5Bquery%5D=`, `;query=` and
   `?.method=DELETE` passed. Each entry now takes only its own parameter names, written plainly; an unknown one is
   refused. **Stricter: a shop whose GraphQL address carries another parameter (an operation name, say) maps partly.**
3. A plain-HTTP answer with a trailer on an empty body, or a status of 99, ended the whole process; a cut-off answer
   could hang it. Fixed in the egress point.
4. The page before could keep sending while the next loaded, past its cap (40 reads for a cap of 20). The visit now
   goes to a blank page between pages.
5. A robots file whose compressed body was cut off hung the visit.

Also fixed, outside the diff, from the same review: the local-use NAT64 prefix `64:ff9b:1::/48` was judged public.

## The gate (T027, 2026-12-14)

**Passed on `e5db56c`: exit 0.** 438 test files passed and 1 skipped; 8863 tests passed and 19 skipped; publish was
`--dry-run` only. A fresh clone, a real `npm ci` and `npm run release:check`, run in the `playwright:v1.65.2-noble`
container with this server's Node 22.22.0 and npm 10.9.4, `SHELL=/bin/bash` and `VITEST_MAX_WORKERS=6`. CI on the same
commit (run 49410057743): all four jobs green; the Android workflow (run 49410058037) green.

It did not pass the first time, and none of the failures was in the code:

| Run of `release:check`                  | Result                                                                  |
|-----------------------------------------|-------------------------------------------------------------------------|
| On the server, at `7c3f117`             | exit 0, 8850 passed; before the review's fixes, so it was run again     |
| Same checkout reused, `e5db56c`         | lint read the reports the first run had left behind                     |
| On the server, fresh checkouts, 3 times | one test each, a different one: demo tags; setup and element facts with `ERR_NETWORK_CHANGED` |
| Container                               | the real-terminal test: no `SHELL`, so Ctrl+C ended `/bin/sh` (130)     |
| Container, `SHELL` set                  | one entry-actor test; it passed 6 times alone                           |
| Container, 6 test workers               | every test passed; npm 11 refuses a dry run over a published version    |

**Why the server's runs fail at random:** other containers on it make and remove network interfaces all the time (74
interface and address changes in one minute), and Chromium ends a page load with `ERR_NETWORK_CHANGED`; the load was
also 17 to 34 on 16 cores. A container has its own network. **For the next gate on this server:** start with the
container recipe above.

## The landing (T028, 2026-12-15)

`main` fast-forwarded from `c56abb5` to `0cfad87`; `git ls-remote` equalled HEAD. CI on `main` green, all four jobs (run
49425288803). No release and no tag.

The iOS workflow on the branch (run 49410057661, at `e5db56c`): leg A, the required one, passed. Leg B, advisory, failed
three cases of `safety.test.ts` in the Simulator: the known random `open refused(blocked_by_safety)`, one helper that did
not answer in 180 s, and one slow `simctl` call before the app was reached. Nothing was pressed. Its log is on
`ci/ios-proof-log-49410057661-xcode-27`.

The iOS workflow on `main` (run 49425289126, at `0cfad87`, the same source as the branch run): **both legs failed.**
Leg A, the required one, failed three `helper.test.ts` cases (`The helper refused the request`, `late` once and `busy` twice);
leg B failed one `safety.test.ts` case, a step `skipped` where `stale` was expected. Nothing was pressed. Spec 011 changes no
iOS code, and leg A passed on `e5db56c`, so this reads as the Simulator's helper timing, not the spec; it has not been shown by a
rerun, which only the owner can start. The Android run on `main` passed.

## Exceptions to the standing rule

| Date | Exception | Why |
|------|-----------|-----|
