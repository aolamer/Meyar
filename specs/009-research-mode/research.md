# Research: Research mode

Decisions the plan rests on, each with what was chosen, why, and what was rejected. Section numbers are cited by the plan,
the contracts and the tasks. Facts about the code were read on 2026-12-11 at `main` `c6876ff`.

## 1. Reuse the explorer's crawl; do not fork it

**Decision**: A new folder `packages/checks/src/research/` holds the visit. It calls the explorer's existing `lookAround`
crawl (`explore/look.ts`), the page classifier (`explore/classify.ts`), the path recorder, the screenshot saver, the signal
recorder and `detectWall` (`run/walls.ts`), and gives them a stricter set of guards. The explorer's own behaviour does not change.

**Why**: The crawl already follows only the site's own links with plain page loads, opens a page once, classifies by the pack's
words, honours a robots file, keeps a page and time budget, records tracking requests it always refuses, and presses nothing on
the web. A second crawler would be a second place for a safety rule to drift.

**Rejected**: A `--research` flag inside `runExplore`. The explorer has a rule that research must not have (the start address
and `first` pages open even where robots closes them) and writes a proposal (a map, journeys) that a research visit must not
write. Flags in one function would make a safety property depend on a branch.

## 2. The public-address policy

**Decision**: A `PublicAddressPolicy` decides whether a host may be contacted. It refuses, with a reason code:
- a scheme other than `http` or `https`, an address with a user name or a password, a port other than 80 and 443;
- an IP literal in a loopback, private (10/8, 172.16/12, 192.168/16, fc00::/7), link-local (169.254/16, fe80::/10), carrier-grade
  NAT (100.64/10), multicast, reserved or unspecified range, and IPv4-mapped IPv6 forms of those;
- `localhost`, `*.localhost`, `*.local`, `*.internal`, `*.lan`, `*.home.arpa`, and any host without a public suffix;
- a host whose DNS answer (A and AAAA, all of them) contains any such address.

It is checked: on the address the user gives, before any request; on every top-level navigation target; on every redirect
hop; and on the host of every sub-request the page makes (a script, an image, a frame, a fetch), with a per-visit cache of
answers. After each response, `response.serverAddr()` is checked as well, and a private answer ends the visit with the wall
`private_address`.

**Why**: The visit runs in the user's browser on the user's machine. A hostile public page can name `http://192.168.1.1/` or a
host that resolves into the user's network, and the explorer's request filter lets sub-requests through to any host (it scopes
only top-level navigations, `safety/request-filter.ts`). On the user's own site that is acceptable; on someone else's it is
the route by which a stranger's page makes the user's machine probe the user's network.

**Residual risk (R1)**: Chromium resolves a host again when it connects, so a DNS answer can change between the check and the
connection (DNS rebinding). The `serverAddr` check catches it after the fact for a read, and the visit refuses every
non-GET request (section 3), so the harm is bounded to blind GETs. Pinning the vetted address with an in-process egress proxy
would close it; it is recorded as a hardening task and not done here, because it is a second network stack.

**Test seam**: The demo store runs on `127.0.0.1`, which the real policy must refuse. Tests inject a policy through the same
`MainDeps` seam that sets the explorer's pause to zero, which maps one fixture host name onto a loopback address and nothing
else. The refusal cases run against the real policy with no browser (`research-address-policy.test.ts`).

**Rejected**: Reusing `scope.allows` alone, which lets `localhost` and IP hosts through as an exact-origin scope on purpose.

## 3. The request filter in research mode

**Decision**: A research visit installs a stricter filter than the explorer's:
- every request: the public-address policy (section 2);
- every request that is not `GET` or `HEAD`: refused, recorded by method and path name, and counted in the report ("the page
  made N requests that were not sent, because a research visit sends none that could change the site");
- a top-level navigation: only inside the visit's scope, the registrable domain of the address given, with a shared platform
  domain treated as a suffix (`safety/scope.ts` already does this with `tldts` and its private domains, and
  `safety/shared-hosts.ts`);
- a tracking request: recorded by name and refused, as in every run (the signal recorder, `send` off);
- service workers, second pages and websockets to out-of-scope hosts: refused, as the explorer does;
- no cookies and no storage kept after the visit: a fresh browser context, discarded at the end.

**Why**: FR-005 says a visit creates nothing on the site, and Principle I says that when it is unclear whether an action could
change something the tool does not take it. A page's own script may `POST` (a cart session, a view counter, a GraphQL query);
the filter cannot tell which. Refusing every non-read is the rule the constitution already states for the unclear case.

**Cost, stated**: Some sites read their catalogue with a `POST` (a GraphQL storefront). Such a page renders partly or not at
all, and the report says so, with the count of refused requests. The first real visit will show how common that is; if it is
common, a narrower allowance (a `POST` to the site's own host whose body is a GraphQL `query` and not a `mutation`) is a
decision for the owner, with its own amendment text, not something this plan adds.

**Rejected**: Allowing the first party's `POST`s. It makes the guarantee depend on guessing what a request does.

## 4. Nothing is pressed

**Decision**: The research visit never calls a surface method that presses, types, selects or submits. It calls open (a page
load), read and photograph only. The consent step, the search step and every journey verb are not available to it, and it
loads no approved journeys and no map. A cookie banner is read as page content (its words, by the pack's consent words) and
left alone.

**Why**: FR-005. Dismissing a banner writes a consent cookie on someone else's site. The explorer's web look pass already
presses nothing (`docs/explore.md`, "What it never does"); research mode narrows its second pass away entirely.

**Test**: A fake surface records every call; the visit's calls must be a subset of {open, read, outline, photograph}
(`research-no-press.test.ts`), the same idea as the explorer's existing no-press test.

## 5. Walls

**Decision**: `detectWall` (login, one-time code, bot wall, system) runs on every page opened. A wall ends the page, not the
visit: the page is recorded as a wall, no link of it is followed, and the visit goes on with other pages. A wall on the start
page ends the visit with the reason `wall`. Two further walls are added: `private_address` (section 2) and `robots_unreadable`
(section 6). A paywall is not detectable by code and is reported only when the page is a login by `detectWall`.

**Why**: FR-006. Stopping the whole visit at a footer link to a login would waste it; stopping the page is the polite reading.

## 6. Robots

**Decision**: A robots file is read for every host the visit opens (a subdomain has its own). The visit's robots token is
`Meyar`, falling back to `*`, as the explorer does, and the browser says the same name (section 14). A `404` allows everything; a file that cannot be read (a server error, a
timeout, a block page that is not a robots file) closes every link of that host, and the report says so. Unlike the
explorer, the start address is checked as well: a start page the file closes is not opened, and the visit ends with
`nothing_opened` and says why. There is no `first` list and no way to name a page the file closes.

**Why**: FR-007 says the start address included. The explorer's rule that the pages a developer names open anyway is right for
the developer's own store and wrong for a stranger's.

**Not claimed**: A robots file is a convention, not permission. The report and the first message say so (FR-023).

## 7. The remembered confirmation

**Decision**: `meyar research confirm <address>` shows a statement and asks the user to type the host to agree. It works only
in an interactive terminal (stdin and stdout are TTYs); anywhere else it refuses. The statement names the site's registrable domain (`tldts`, shared platform domains as a suffix, as
`safety/scope.ts` does), and the user types that domain. On success the tool writes a record to a user-level state file, outside every project: `<user config dir>/meyar/research-confirmations.json`
(`$XDG_CONFIG_HOME` or `~/.config` on Linux and macOS, `%APPDATA%` on Windows), mode 0600. The record holds the site, the date,
the visit-tool version and an HMAC-SHA-256 of `site|date` under a random 32-byte key kept beside it in
`research.key`, also 0600, created at the first confirmation. A visit honours a record only if the HMAC verifies, the site
equals the visit's site (the registrable domain of its start address), and the date is within 30 days. A different site, an edited date, a missing key or a lapsed date is
treated as no confirmation.

**Why**: FR-002 and FR-003. The approval stamps used for journeys (`approval/stamp.ts`) are unkeyed content hashes: they show
that an approved journey was changed afterwards, but anyone can compute one, so they do not show who approved. A confirmation
about a stranger's site needs more than that.

**What it does and does not protect (R2)**: The key lives outside the project, so a coding agent that edits the project's
files cannot forge a record, and a project that is committed carries no confirmation to a colleague. An agent that can run
shell commands as the user could read the key file and compute a record. That is the same power it would have to type into the
user's terminal, and no check in code can stop it. What stops it is the skill's rule, the agent's own permission prompts, and
the fact that the MCP tools have no way to confirm. The documentation says this plainly and does not call the HMAC proof.

**Binding to the site, not the host**: A visit follows hosts of one registrable domain (FR-009), so one confirmation covers
`www.shop.com`, `shop.com` and `blog.shop.com`, and not `other.com`. A hosting or platform domain is a suffix, so two shops
there are two sites.

**Windows (P1)**: A file mode of 0600 cannot be enforced on Windows. The key and the record sit in the user's `%APPDATA%`,
which only that user can read by default; the docs say the mode is not checked there and that the confirmation proves no more
there than on Linux (R2).

**Rejected**: A `research:` block in `meyar.config.yaml` (an agent edits it, and it is committed); a signed file with a
public algorithm and no key (a hash, forgeable); a per-visit prompt only (the owner chose once per site, remembered).

## 8. Pictures

**Decision**: Photos of pages go to `<visit folder>/evidence/` while the visit runs. When the visit ends, by any way (done,
budget, wall, interrupt, crash), a `finally` block deletes them unless `--keep-pictures` was given; the interrupt handler
(`interrupt.ts`) runs the same deletion. If `--stories` was given, the stories step runs first, on the pictures, then they are
deleted. `research.json` lists a picture file only when it was kept. The deletion is checked at the end: the visit lists the
folder and records `pictures: "deleted"` or `pictures: "kept"`.

**Why**: The owner's decision (FR-022): pictures of a third party's pages are kept only if asked. Stories can be written only
while the pictures exist, so asking for them with the visit is the path that works without keeping any.

**Rejected**: Keeping pictures and encrypting them (it changes who holds the risk, not the risk); deleting after the stories
only (a visit without `--stories` must delete too).

## 9. Where a visit writes, and the ignore file

**Decision**: The default folder is `meyar-research/<host>-<YYYY-MM-DD>[-n]/`. On the first visit the tool writes
`meyar-research/.gitignore` containing a single `*`, so that the folder ignores itself in any repository, with or without the
project's own ignore file. `--report-dir` may name another place, and the tool then writes the same `.gitignore` there and
says so.

**Why**: FR-022 and the constitution's rule that reports from real sites are never committed. A `.gitignore` inside the folder
cannot be forgotten, and does not depend on the user's project settings. This repository also gains `meyar-research/` in its
own `.gitignore`.

## 10. Journey steps and kinds

**Decision**: The links between observed pages form a graph; a breadth-first search from the start page gives, for each page
kind, the number of link steps to the first page of that kind that was opened (the least number, ties broken by the order
the links appear). A kind with no opened page is `not_reached`. The pages' kinds come from `classify.ts` with the pack's
`explore.yaml` words; a page the words cannot place is `unknown`. No kind is guessed.

**Why**: FR-011. A count over opened pages is observed; a count over links never opened would be a guess. The report says
"reached in N steps by following links", and never "the site has no cart".

## 11. Stories and observations

**Decision**: A new `ai/stories.ts` follows the pattern of `ai/choose.ts`: a JSON schema, an instruction text with its hash, a
disclosure of what is sent, a plan of the pictures (one per page, up to the layer's `max_images`), a call through the existing
client, a clean-up of the answer, and an `interface: agent` worklist path that sends nothing. The answer is a list of items
`{kind: "story" | "observation", page, text}` with a length cap, written to `research-stories.json` and shown in the report
under a heading that says it is a model's opinion. The text is escaped as plain text, never reaches an agent's prompt or a
file name, and changes no other field of `research.json`.

**Why**: FR-016 to FR-019. The layer already has the rules (pictures only, a named model, nothing else); a new use of it must
not need new rules.

**Rejected**: Sending page text to make stories better. The constitution forbids it.

## 12. The command and its place

**Decision**: `meyar research <address>` and `meyar research confirm <address>`, in `cli/args.ts` beside `explore`. The profile's
recorded `mode: research` stays a record; `meyar run` with that mode now says "use `meyar research`" in place of "coming
soon". Exit codes: `0` a report was written (also when the visit ended on a budget or a wall), `2` refused or nothing could be
opened. A visit never exits `1`, because it has no result to fail.

**Why**: One verb for one act, as `explore` is. A mode flag on `run` would suggest rules are run, and a research visit has none.

## 13. Agent surfaces

**Decision**: Two MCP tools: `meyar_research` (opens the network; takes an address, optional budgets, `keep_pictures`,
`stories`; takes no confirmation argument; refuses with the exact terminal command when there is no valid confirmation) and
`meyar_research_report` (read-only; returns ids, kinds, counts, reached steps, walls and the trimmed, labelled-untrusted
outline of pages). The server goes from fourteen tools to sixteen, which the README, the manifest, `agents/README.md` and the
surface tests count. A skill `research` is added to the plugin (`plugins/meyar/skills/research/`) and to `npx meyar skill
install`. The paste-mode instructions say a chat cannot visit and the user runs it.

**Why**: FR-020 and FR-021. The tools follow the policy of the others in `mcp/policy.ts`: no tool approves, none presses.

## 14. Budgets and pace

**Decision**: Defaults: 25 pages, 6 minutes, 2 seconds between page loads. Ceilings: 60 pages, 15 minutes; a value above a
ceiling is refused, not clamped. The pause is not configurable below 1 second. One page at a time, one visit at a time.

**Page timeout and the user agent (V1, I1)**: One page load may take at most 20 seconds, then the page is recorded as a
`timeout` wall and the visit goes on (a hanging page can no longer pass the time budget by a minute). The browser keeps its
own user agent, which already says it is a headless browser, and the visit adds ` Meyar/<version>` to it, so a site can
recognise the visit by name and refuse it, and the robots token matches. The effect: sites that block unknown automated
visitors will refuse it, and the report shows what was served (`ended_because: site_refused`). There is no option to change
the agent.

**Why**: The explorer's defaults are 30 pages and 10 minutes with a 1-second pause; FR-008 asks for smaller and slower for a
stranger's site. 25 pages at 2 seconds is under a minute of pausing, which keeps SC-001 (under 5 minutes) honest.

## 15. What does not change

The audit and builder modes, `meyar run`, `meyar explore`, the approval of journeys, the optional AI layer's rules, the
dashboard, the iOS and Android drivers, and the release workflow. The dashboard does not list research folders in this spec;
`research.html` is read on its own.

## 16. Open items for implementation, not for the owner

- The exact words of the refusal and confirmation messages (Arabic and English), written with `text/` like the explorer's.
- The wording of the "observed from public pages by an automated visit" label in Arabic, to be read by a native reader before
  the feature is announced (the README already asks for one for all Arabic wording).
- Whether `response.serverAddr()` is available on every response Chromium gives through Playwright 1.65 (it is documented;
  the task that uses it checks, and falls back to the check before the request if a response gives none).
