# Feature Specification: Research reads, a narrow read-only POST and an egress proxy for research mode

**Feature Branch**: `011-research-reads`

**Created**: 2026-12-14

**Status**: Draft. The constitution amendment it needs was approved by the owner on 2026-12-14 (gate G1) and applied as
14.0.0; its draft is kept at the end of this file as the record.

**Input**: User description: "Spec 011: research reads. From spec 009's known limits and the owner's decision of 2026-12-13
(spec 010 ledger): (1) a research visit may send a narrow, read-only POST, a search, listing or catalogue request a public
site makes to show its products, while every POST that could change anything (cart, sign-in, forms, orders, account,
newsletter, contact) stays refused and is counted; (2) an egress proxy through which every request of a research visit
passes, which checks the address that actually answers against the public-address policy, closes the DNS window of the
robots check, and enforces the GET-and-narrow-POST rule in one place. Needs a constitution amendment the owner approves
before the build."

## Why this exists

A research visit (spec 009) reads a public site that is not the user's. It sends only reads: every request that is not a
`GET` or a `HEAD` is refused before it leaves, and the report counts it as `not_get`. Two limits were left open, and the
owner decided on 2026-12-13 to close both in one small spec after spec 010 (spec 009, T058; spec 010 ledger).

1. **A site that reads its catalogue with `POST`.** Many store pages fetch their products, filters and search results with
   a `POST` that only asks for data: a search service, a GraphQL query, a listing request. The visit refuses it, so the
   page shows partly or empty, and the journey map misses the products, the listing or the search results. The report
   says how many requests were refused, not what the page would have shown.
2. **The DNS window.** The visit checks that a host resolves only to public addresses, then the browser, or the tool's own
   robots request, resolves the name again when it connects. A hostile name server can answer "public" the first time and
   "private" the second, and point a request at the user's own network. The browser's pages are checked after they
   answer, but a blind request in that window is not. Spec 009 named an egress proxy as the fix (risk R1).

The visit's promise does not change: it presses nothing, types nothing, submits nothing and judges nothing. What changes is
that a page's own script may ask the site for data the page needs to show itself, when the request is provably a read, and
that every connection of a visit goes to an address that was checked at the moment of connecting.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A catalogue page that loads its products by POST is read (Priority: P1)

A designer runs `meyar research <address>` on a public store whose category and search pages load their products through
a search service with `POST`. Today the map shows those pages empty. With this feature, the visit lets through the page's
own read requests that match the narrow list, the page shows its products, the map reads the page's kind and products, and
the report lists each read request that was let through, by host and path, beside the `GET` calls it already lists.

**Why this priority**: it is the limit a real visit meets first (spec 009, R3), and the reason a journey map of such a store
is wrong today.

**Independent Test**: on the demo store's foreign site, a category page that loads its products only by a read `POST` is
visited; the report shows its products and its kind, and lists the `POST` it let through. Without the feature the same page
shows no products.

**Acceptance Scenarios**:

1. **Given** a public page whose script asks a search service for products with a `POST` that matches the list, **When** a
   research visit opens it, **Then** the request goes out, the page shows its products, the map records the page's kind and
   products, and the report lists the request as a read `POST`, by host and path.
2. **Given** a GraphQL request on the site's own host that holds only a query, **When** the page sends it, **Then** it goes
   out and is listed; **given** one that holds a mutation, a subscription, or only a stored-query identifier that cannot be
   read, **Then** it is refused and counted.
3. **Given** a page that sends a `POST` to its cart, sign-in, account, newsletter, contact, order or any address not on the
   list, **When** the visit opens it, **Then** the request never reaches the site, it is counted as refused, and the report
   says how many requests that could change the site were refused, as today.
4. **Given** a read `POST` whose address the site's robots file closes, **When** the page sends it, **Then** it is refused
   and counted.

---

### User Story 2 - Every connection goes to an address checked when it is made (Priority: P1)

A user runs a research visit on a site whose name server answers with a public address first and a private one later.
With this feature, every request of the visit, the browser's and the tool's own robots request alike, leaves through one
egress point that resolves the name, checks every answer against the public-address policy, and connects to the address it
checked. A private, loopback, link-local or reserved answer is refused at that moment, whenever it comes.

**Why this priority**: it closes a safety gap in a mode that visits sites the user does not control. It is a promise of
Principle II, not a convenience.

**Independent Test**: with a test name server that answers public then private, a visit is run against the demo store's
foreign site; no connection reaches the private address, the refusal is counted as `not_public`, and the visit's report
says so. The same test fails on today's code for the robots request.

**Acceptance Scenarios**:

1. **Given** a host that resolves to a public address at the first check and to a private one at the connection, **When**
   the visit or its robots request connects, **Then** the connection is refused and counted as `not_public`, and nothing
   reaches the private address.
2. **Given** the egress point cannot start, **When** a visit begins, **Then** the visit does not start, and says why: no
   request of a visit is ever sent without it.
3. **Given** any request of the visit, a page load, a script's call, an image, a font, the robots file, **When** it is
   sent, **Then** it passes the egress point; a request that tries to leave another way fails.
4. **Given** a visit ends, by its budget, a wall, an error or the user stopping it, **Then** the egress point closes with
   it, and nothing else on the machine can use it while it runs.

---

### User Story 3 - The report says what was let through (Priority: P2)

A product owner reads a research report. Beside the site's own `GET` calls, it lists the read `POST`s that were let
through, which list entry each matched, how many were refused and why, and that every connection was checked when it was
made. A report written before this feature still loads, and says nothing about `POST`s it did not record.

**Why this priority**: the report is how a user knows what the visit sent to a site that is not theirs. Without it the new
permission is invisible.

**Independent Test**: a visit of the demo store's foreign site writes a report whose page, terminal summary and agent
summary name the read `POST`s and the refusals; a 0.4.0 research report opens unchanged.

**Acceptance Scenarios**:

1. **Given** a visit that let read `POST`s through, **When** the report is written, **Then** each page lists them by host
   and path with the list entry each matched, and the totals sit beside the refusals, in Arabic and in English.
2. **Given** a visit that let none through, **When** the report is written, **Then** it says "no read POST was sent".
3. **Given** a research report written by 0.4.0, **When** this version reads it, **Then** it loads unchanged.

---

### Edge Cases

- **A `POST` with no body, or one that cannot be read** (compressed, binary, multipart, or larger than the cap): refused and
  counted. A request whose read-only nature cannot be proven is not a read.
- **A GraphQL document with a query and a mutation together**: refused. Only a document that holds queries and nothing else
  is a read.
- **A stored ("persisted") GraphQL query sent by its identifier only**: refused, since what it does cannot be read from the
  request.
- **A search service on another domain** (the site's search provider): allowed only when the service and the request's
  shape are on the list, and the address passes the public-address check like every other request.
- **A page that sends many read `POST`s** (filters, infinite scroll): each counts against a per-page and a per-visit cap; past
  it they are refused and counted, and the report says the cap was reached.
- **A `POST` the list allows, answered with a redirect**: the redirect is followed only as a `GET` that passes every check, as
  today.
- **A host whose name resolves to public and private addresses at once**: refused, as today.
- **A request the browser would send outside the egress point** (another protocol, a direct connection): it fails; the visit
  records it as refused.
- **A visit run by a coding agent through the tool server**: the same rules. No agent, model, map, scenario, rule pack or
  page can add an entry to the list or turn the egress point off.
- **The site changes a read into a write behind the same address**: the visit cannot see what a server does with a request.
  The list names requests whose shape is a read; the docs say that the list is a promise about what the visit sends, not
  about what the site does with it.

## Requirements *(mandatory)*

### Functional Requirements

**The narrow read `POST`**

- **FR-001**: A research visit MUST keep refusing, before it leaves, every request that is not a `GET` or a `HEAD`, except a
  `POST` that matches an entry of the read list (FR-002). `PUT`, `PATCH`, `DELETE`, `OPTIONS` and every other method stay
  refused in every case, and WebSockets stay refused.
- **FR-002**: The read list MUST ship with the tool and hold only: named search and catalogue services, each with the shape of
  its read request; and GraphQL documents that hold only queries, on the site's own hosts (the host named and the hosts of
  its registered domain). Nothing else can add to it: not the developer's profile or confirmation, not an agent, a model, a
  map, a scenario, a rule pack or a page. Adding an entry is a change to the tool, reviewed like a rule. An entry MUST name the
  host or service, the path and the shape of a request it accepts, and MUST NOT accept a request that names an action:
  cart, basket, checkout, order, pay, login, sign-in, register, account, password, subscribe, newsletter, contact, review,
  wishlist, coupon, and the like, in English and Arabic. An action is named where a request says what it does: a segment or
  query name of its address, a GraphQL operation's name or root field, a search parameter's name. Words are matched whole,
  never inside another word, and the fields a read asks to see (a product's rating, its review count, a sort order) are not
  actions.
- **FR-003**: A read `POST` MUST be sent by the page's own script. The visit MUST NOT build, send, change or repeat one
  itself, and MUST NOT type into a page to cause one: it still presses and types nothing (constitution, Principle II).
- **FR-004**: A read `POST` MUST have a text body the visit can read, under a size cap the plan fixes, with one of these
  content types: `application/json`, `application/graphql`, `application/x-www-form-urlencoded` or `text/plain` (a search
  service may label its JSON as a form). A body that cannot be read, of another content type, or that holds anything beyond
  the read the entry describes, MUST be refused.
- **FR-005**: A read `POST` MUST pass every rule a `GET` passes: the public-address check, the robots file of its host for
  its path, the tracking block, and the visit's off-scope rule.
- **FR-006**: A visit MUST keep a per-page and a per-visit cap on read `POST`s, small by default, each of which the user can
  lower (never raise);
  past either, they are refused and counted, and the report says the cap was reached.
- **FR-007**: Read `POST`s MUST be let through in every research visit, with no option to turn them on. The user MAY turn
  them off for a visit, which refuses every request that is not a `GET` or a `HEAD`, as 0.4.0 did. The visit's first
  message and the report MUST say whether read `POST`s were allowed.

**The egress point**

- **FR-008**: Every request of a research visit MUST leave through one egress point that the visit starts and owns: page
  loads, a page's scripts, images, fonts, styles, and the tool's own robots requests.
- **FR-009**: For every connection, the egress point MUST resolve the host name, check every answer against the
  public-address policy of spec 009 (FR-004), and connect only to an address it has just checked. A name with any answer
  that is not public MUST be refused, at whatever moment that answer comes. The refusal MUST be counted as `not_public`.
- **FR-010**: The egress point MUST check addresses only, and MUST NOT open the visit's encrypted traffic. The method rule and
  the read list (FR-001 to FR-006) MUST stay in the browser's own request filter, which sees every request, its method and
  its body before it leaves. The two layers are named in the docs: the filter decides what may be sent, the egress point
  decides where a connection may go.
- **FR-011**: The egress point MUST accept connections only from the visit that started it, only on the machine's loopback
  interface, and MUST close when the visit ends for any reason. If it cannot start, the visit MUST NOT start, and MUST say
  why.
- **FR-012**: A request of the visit that does not pass through the egress point MUST fail. A test MUST prove it for the
  browser's other ways out (another protocol, a direct connection).
- **FR-013**: The browser's checks of spec 009 MUST stay: the address that answered each page is checked after it answers,
  redirects are checked, every non-public host is refused. The egress point is an added layer, not a replacement.

**The report**

- **FR-014**: The report MUST list, for each page, the read `POST`s that were let through, by host and path (with
  identifiers folded, as the site's own `GET` calls are), with the list entry each matched, at most 50 per page and a count
  of the rest.
- **FR-015**: The report's totals MUST show the read `POST`s sent and every refusal by its reason (`not_get`, `not_public`,
  `off_scope`, and the new reasons this spec adds, such as a cap reached or a body that cannot be read), in Arabic and
  English, on the page, in the terminal and in the agent summary.
- **FR-016**: The report MUST state that every connection was checked by the egress point when it was made.
- **FR-017**: A research report of 0.4.0 or earlier MUST load unchanged. A report of this version MAY not load in 0.4.0; the
  changelog says so, as 0.4.0's did.
- **FR-018**: The report MUST NOT hold a request's body, a response's body, or any value a read `POST` sent or received.
  It holds names: the host, the path, the entry, the counts.

**Proof and docs**

- **FR-019**: The demo store's foreign site MUST gain the cases the tests need: a category page and a search page that load
  their products only by a read `POST` (a search-service request and a GraphQL query), and a page that sends `POST`s that
  must be refused (cart, newsletter, a GraphQL mutation, a stored query, an oversized body). Its request log MUST show which
  arrived.
- **FR-020**: A test name server MUST answer in the four rebinding patterns of research.md 7 (public then private, private
  then public, both at once, public then a failure), and the tests MUST show that no connection reaches a private address
  through the browser or the robots request.
- **FR-021**: `docs/research.md` MUST describe the read list, how to read the report's new lines, and what the list does not
  promise (what the site does with a request); its "Known limits" MUST drop the two limits this spec closes and name any it
  leaves. The `research` skill, the agent guides and the tool server's description MUST say the same in their words.
- **FR-022**: Runs, explorations, order tests and every other mode MUST be unchanged by this feature. The egress point and
  the read list apply to research visits only.

### Key Entities

- **Read list entry**: a host or service, a path pattern, the request shape it accepts (content type, the body's form), and
  a name the report shows. Shipped with the tool (FR-002).
- **Read `POST` record**: per page, the host, the folded path and the entry matched. No body.
- **Refusal counts**: the totals of spec 009 (`not_get`, `not_public`, `off_scope`), plus the reasons this spec adds.
- **Egress point**: the per-visit gate every connection of a visit passes. It lives as long as the visit and has no state
  that outlives it.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On the demo store's foreign site, the category and search pages that load products only by a read `POST` show
  every product they hold in the journey map (today: none), and their page kind is read correctly.
- **SC-002**: Across the whole test suite, the foreign site's request log shows no `PUT`, `PATCH` or `DELETE`, and no `POST`
  other than the read requests the list allows: 0 write requests arrive, in every case FR-019 names.
- **SC-003**: With a name server that turns private between the check and the connection, 0 connections reach a private
  address, in each of the four answer patterns: in 100 repeated tries each at the egress point itself, and in 3 whole visits
  each for the browser and for the robots request.
- **SC-004**: Every read `POST` that reached the site appears in the report, and the report's counts equal the request log's,
  on every test visit.
- **SC-005**: A visit of the demo store's foreign site takes no more than 15% longer with the egress point than without it.
- **SC-006**: Every research report written by 0.4.0 in the test fixtures loads unchanged.
- **SC-007** (owner): on the first real visit of a public store that loads its catalogue by `POST`, the map shows at least one
  category or search page with its products, where 0.4.0 showed it empty. Recorded in the ledger by the owner.

## Assumptions

- **Research mode only.** Runs, explorations and order tests visit the developer's own store, where the address risk is the
  developer's own network; they keep today's rules. A later spec may bring the egress point to them.
- **The visit still sends nothing it made.** Every request comes from the site's own pages. The visit types nothing, so a
  read `POST`'s body holds only what the page put in it; the report keeps none of it (FR-018).
- **A read is a request's shape, not a server's behaviour.** The visit cannot know what a site does with a request. The list
  accepts requests whose shape is a read (a search, a query); the docs say this plainly.
- **The first entries of the list** are chosen in the plan, from the search and catalogue services that public stores in the
  region use, and each is tested on the demo store. Adding one later is a code change, reviewed like a rule.
- **Caps and limits** (body size, the per-page and per-visit caps) are fixed in the plan, small by default.
- **The 0.4.0 report format** stays readable; the new fields are optional.
- **Proof stays on the demo store.** Automated tests never touch a real site (constitution). SC-007 is the owner's.

## Constitution amendment (approved and applied as 14.0.0 on 2026-12-14: gate G1)

Principle II's research clause says the tool opens pages "by plain page loads of the site's own links" and MUST NOT "submit
... anything on the site", and spec 009 (FR-010) adds that a visit sends nothing "beyond the page loads". A read `POST` that
a page's own script sends is not a submission the tool makes, but it is a request the visit lets out that 13.0.0 does not
name. Letting it out widens what a visit may send to a site that never chose the visit, so it weakens Principle II, and
Governance makes it **MAJOR: 13.0.0 → 14.0.0**.

**Addition to Principle II's research clause**, after "...on the host named and the hosts of the same registered domain (never
a domain that many unrelated parties share);":

> *let a page's own script send a `POST` only when it matches a list of read requests that ships with the tool (a search, a
> listing or a catalogue query, whose shape is a read and whose address and body name no action), within small caps and
> under every rule a page load passes, and refuse and count every other request that is not a `GET` or a `HEAD`; never
> build, send or change such a request itself; keep none of its content; send every request of the visit through one egress
> point that checks the address each connection goes to when it is made, and start no visit without it;*

Everything else in the clause, and every other
principle, is unchanged: the visit still presses, types, selects, submits, accepts, adds, saves and creates nothing, keeps
nothing between visits, and judges nothing.

## Clarifications

### Session 2026-12-14

- Q: Which `POST`s count as read-only (FR-002)? → A: only a list shipped with Meyar: named search and catalogue services with
  the shape of their read request, and GraphQL documents that hold only queries on the site's own hosts. (Option A.)
- Q: Are read `POST`s on by default (FR-007)? → A: on in every visit, each one listed in the report. (Option A.) A way to turn
  them off for one visit is an addition of this spec, so that a user can still make a visit exactly as 0.4.0 did.
- Q: Does the egress point open encrypted traffic (FR-010)? → A: no; it checks addresses only, and the method and list rules
  stay in the browser's request filter. (Option A.) The description asked for one place; the owner chose two layers and no
  decryption.

## Decisions for the owner

- **Gate G1, the amendment**: approved by the owner on 2026-12-14 ("amendment approved") and applied as 14.0.0.
