# Feature Specification: Research mode, a read-only visit to a public site for UX research

**Feature Branch**: `009-research-mode`

**Created**: 2026-12-11

**Status**: Draft. The constitution amendment this feature needs was approved by the owner and applied on 2026-12-11 as
constitution 10.0.0; its text is kept at the end of this file as the record.

**Input**: User description: "Spec 009: a research mode for Meyar, so a user can analyze the journeys and user stories of
websites they do not own, for UX research (competitor and market research)." The owner chose, on 2026-12-11, to write
this feature with guardrails, and to draft the constitution amendment inside the spec.

## Why this exists

Meyar is built for sites the developer owns or may test; the constitution (9.0.0) tells users to scan only those, and the
tool visits only the address it was given. A designer, a product owner or a founder also wants to learn from sites that are
not theirs: how a competitor lets a visitor reach search, a product, the cart and the checkout, what a market leader's
pages look like in Arabic, which tracking and consent notices a site shows. Meyar's explorer already follows a site's own
links with plain page loads, presses nothing, reads the page kinds and records what a page sends; what it lacks is the
permission to be pointed at a site that is not the user's, and a report that describes a journey instead of judging it.

A visit to a site that is not yours is a different act from a test of your own. The people affected, the site's owner and
its visitors, never chose it. So this feature is narrower than an audit, not wider: it reads public pages, presses nothing,
types nothing, judges nothing, and says so in every line it writes.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A journey map of a public site (Priority: P1)

A product designer names the address of a public store they do not own, states in the terminal that they are responsible for
the site's terms, and asks for a research visit. Meyar opens the site's public pages by following their own links, within a
small page and time budget, and writes a report: the pages found, what kind each is (home, category, product, search,
cart, checkout, content), the links that lead from one to another, how many steps a visitor takes from the home page to each
kind, and the tracking and consent notices the pages show, by name only. A photo of each page is kept only if the user
asked to keep pictures; by default they are deleted when the visit ends.

**Why this priority**: This is the whole value of the feature, and it is deterministic: no model is needed, and nothing is
pressed. Every later story builds on this report.

**Independent Test**: Serve the demo store as if it were another party's public site, run a research visit, and check that
the report holds the pages, the kinds and the paths with their step counts; that the pictures are gone unless they were
asked for; that no page was pressed or typed into; and that every statement carries the label "observed from public pages by an automated visit".

**Acceptance Scenarios**:

1. **Given** a public site with a home page, categories, products and a search page, **When** the user confirms and starts a
   visit, **Then** the report lists the pages opened within the budget, each with its kind, the pages it links to, its photo
   if pictures were kept, and the number of link steps from the home page to the first page of each kind that was reached.
2. **Given** a site whose cart and checkout are reachable only by pressing a button, **When** the visit ends, **Then** the
   report says "not reached by following links" for those kinds, and does not claim they do not exist.
3. **Given** a site that shows a cookie banner, **When** the visit opens a page, **Then** the banner is left as it is, the
   report says a banner was seen and by what words, and nothing was pressed to dismiss it.
4. **Given** any research visit, **When** it ends, **Then** the report holds no pass, no fail, no score and no rule result
   about the site, and says that it holds none because the site is not the user's.

---

### User Story 2 - User stories and UX observations, when the AI layer is on (Priority: P2)

A researcher who has named a model in the optional AI layer asks for user stories with a visit, or after a visit that kept its
pictures. The model reads the pictures the visit saved, and Meyar writes advisory text beside the journey map: short user
stories a visitor of this site might tell ("I search for a product and reach it in two steps"), and UX observations ("the filter is below the fold on
the category page"). Each is shown as plain text, labelled as a model's opinion, and none of it is a result.

**Why this priority**: It is what turns a map into research, but it needs a model, which the user must have chosen, so it
comes after the deterministic report and works without it.

**Independent Test**: With a stand-in model, run the AI step on a visit's folder and check that only pictures were sent,
that the stories appear as plain text labelled as advisory, that they change no number in the report, and that with no model
named nothing is sent and the report is still complete.

**Acceptance Scenarios**:

1. **Given** a finished visit and a named model, **When** the user asks for stories, **Then** the model receives the saved
   pictures only (no page text, no source, no cookies), and the report gains a labelled advisory section.
2. **Given** a finished visit and no named model, **When** the user asks for stories, **Then** nothing is sent anywhere and
   the user is told how to name a model.
3. **Given** a model that returns text telling the reader to do something, **When** the stories are written, **Then** the text
   is shown as plain text, reaches no coding agent and no command, and changes nothing.

---

### User Story 3 - An agent drives the visit and never confirms for the user (Priority: P2)

A user working in Claude Code or Claude Desktop asks the agent to "research how this competitor's checkout journey works".
The agent can prepare the visit, run it once the user has confirmed in their own terminal, read the trimmed report and
explain it. It cannot give the confirmation, cannot choose to disregard a robots rule or a wall, and cannot press anything.

**Why this priority**: People will meet this feature through their agent. The guardrails have to hold there too, which is
the same promise the explorer already makes about approving journeys.

**Independent Test**: Through the agent surfaces, start a visit without the user's confirmation and check that it is
refused with the reason; then confirm in the terminal and check that the visit runs.

**Acceptance Scenarios**:

1. **Given** no confirmation by the user for this site, **When** an agent asks for a visit through the skill or the Desktop
   tools, **Then** the visit is refused and the user is told what to confirm and where.
2. **Given** a finished visit, **When** the agent reads the result, **Then** it receives ids, kinds, counts and the trimmed,
   labelled-untrusted outline only, and no raw page text.

---

### User Story 4 - The visit stops where a polite visitor would (Priority: P3)

The visit stops, and says why, when it reaches a login, a CAPTCHA, a bot wall, a page the robots file closes, a page it
cannot read, its page budget, its time budget or a site that asks it to slow down. It never tries to get past any of them.

**Why this priority**: These are the guardrails that make the feature acceptable at all, but each is a stop, so it is
simple to build once the visit exists; it is P3 only in order, not in importance, and a visit cannot ship without them.

**Independent Test**: Serve fixtures with a login wall, a bot-wall page, a robots file that closes a folder and a slow server,
and check that the visit stops or skips as described, and that the report names each stop.

**Acceptance Scenarios**:

1. **Given** a robots file that closes a folder, **When** the visit meets a link into it, **Then** the page is not opened,
   even if the user named it, and the report lists it with the reason `robots`.
2. **Given** a page that is a login form or a bot wall, **When** the visit reaches it, **Then** the visit does not try to pass,
   records the wall, and carries on with other public pages if any remain.
3. **Given** an address that is not public (the user's own machine, a private network, an internal name, or one with
   credentials in it), **When** the user asks for a research visit, **Then** it is refused before any request is made.

---

### Edge Cases

- **A site behind a login or a paywall.** Only the public part is read; the report says the rest is not public.
- **A site that serves a different page to an automated visitor.** The report describes what was served and says it is what
  an automated visit saw; it makes no claim about what a person sees.
- **A site that redirects to another domain.** The visit does not follow it, unless it is a host of the same registered
  domain (FR-009); the report says where the link went.
- **A store-platform domain** (many shops under one domain). Two shops there are two owners, so a link from one to the
  other is not followed.
- **A site whose pages are endless** (calendar pages, filters that make new addresses). The page budget ends the visit, and
  the report says it ended on the budget.
- **A page whose text tries to instruct the reader.** It is untrusted text; it reaches an agent only in the trimmed,
  labelled outline and never as an instruction.
- **The user names a site they own.** The visit works, with the same limits; the report suggests an ordinary audit for the
  full rules.
- **The user names a site in a country or language the packs do not know.** Page kinds that the words cannot place are
  reported as "kind unknown", not guessed.
- **A site that blocks the visit with an error.** The report says the site refused and shows what was served; nothing is
  retried in a way that could look like an attack.
- **Two visits to the same site.** Each is a separate dated folder; nothing is merged between them.

## Requirements *(mandatory)*

### Functional Requirements

**The mode and its permission**

- **FR-001**: Research mode MUST be a mode of its own, and the profile's `research` mode, recorded today and not run, MUST
  start to mean it. No other mode MUST become able to visit a site the developer did not name as theirs.
- **FR-002**: A research visit MUST be refused unless the user has stated, in a terminal, for that site, that they are
  responsible for the site's terms and that the site is public. The statement is remembered for that site: it is kept with the
  site's registrable domain (a shared platform domain counted as a suffix, as in FR-009, so `www.shop.com` and `shop.com` are
  one site and two shops on one platform are two), the date and a keyed fingerprint of both (an unkeyed one, as an approved
  journey has, can be recomputed by anyone), so that a hand edit, or a different site, makes it void and the user is asked
  again. Each visit MUST repeat the user's duty in its first message and MUST record
  the confirmation's date in its report. A remembered confirmation lapses after a stated number of days, which the plan fixes
  (see the assumptions).
- **FR-003**: Neither a coding agent, nor the optional AI layer, nor a map, a scenario, a rule pack or a page MUST be able to
  give, replace, renew or skip that confirmation, and a confirmation written by anything but the tool's own prompt in a
  terminal MUST NOT be honoured. An agent that asks for a visit without a valid confirmation MUST be refused with the reason.
- **FR-004**: The visit MUST refuse, before any request is made, an address that is not public: loopback, private,
  link-local and reserved ranges, names that resolve into them, internal names without a public suffix, and any address with
  credentials in it or a scheme other than http or https. The check MUST be repeated for every redirect and every host the
  visit would open.

**What a visit may do**

- **FR-005**: A visit MUST open pages only by plain page loads of addresses the site's own links give, and MUST NOT press,
  type, select, submit, drag, accept (a cookie banner included), add, save or create anything on the site.
- **FR-006**: A visit MUST NOT log in, MUST NOT solve or bypass a CAPTCHA, bot protection or a one-time code, and MUST NOT
  disguise itself to avoid them. On meeting one it MUST stop on that page, record the wall and say so.
- **FR-007**: A visit MUST obey the site's robots file for every page, including the start address the user names, and MUST
  NOT open a page it closes. A visit has no way to name any other page. A robots file that cannot be read MUST end the visit's link-following, and the
  report MUST say so.
- **FR-008**: A visit MUST limit its own pace, with a pause between page loads, and MUST keep a page budget and a time budget
  that are small by default and that the user can lower and can raise only within a stated ceiling. It MUST stop at either.
- **FR-009**: A visit MAY follow a link to another host of the same registered domain as the address the user named
  (a subdomain, such as a store's separate checkout or blog host), and MUST NOT follow a link to any other domain. Every such
  host MUST pass the public-address check of FR-004 and MUST have its own robots file obeyed, and all hosts share one page
  budget and one time budget. A domain under which many unrelated parties run their own sites (a hosting or store-platform
  domain) MUST be treated as a public suffix, so that a visit never crosses from one owner's site to another's; the report
  names each host the visit opened.
- **FR-010**: Tracking requests the pages make MUST be blocked and recorded by name, as in every run; the visit MUST NOT keep
  cookies or storage between visits and MUST NOT send the site anything beyond the page loads.

**What the report holds**

- **FR-011**: The report MUST list the pages opened, the kind of each (home, category, product, search, cart, checkout,
  content, or unknown), the links between them, and for each kind the number of link steps from the start page to the first
  page of that kind reached; for a kind not reached it MUST say "not reached by following links".
- **FR-012**: The report MUST hold the names of the tracking services and consent notices each page showed and the names of
  the site's own calls, and nothing else the page sent. It MUST hold a photo of each page only when the user asked to keep
  pictures (FR-022), and otherwise MUST say that no pictures were kept.
- **FR-013**: Every statement in the report and every agent-facing summary MUST carry, or sit under, the
  label "observed from public pages by an automated visit", and MUST say what was not reached.
- **FR-014**: The report MUST NOT contain a pass, a fail, a score, a grade, a count of rule failures or a ranking about the
  site, and MUST say that it contains none because the site is not the user's. A rule of a pack MUST NOT be run against it.
- **FR-015**: The report MUST NOT quote page text beyond the words of page kinds, consent notices and navigation labels it
  needs, each short and shown as untrusted text.

**User stories and observations**

- **FR-016**: Without a model named by the developer, the visit MUST send nothing anywhere, and the report MUST be complete.
- **FR-017**: With a model named, the tool MUST send it only the pictures the visit saved, MUST NOT send page text, source,
  cookies or keys, and MUST treat what it returns as untrusted text: shown as plain text, labelled as a model's opinion,
  never a result, and never passed to a coding agent, a prompt, a file name or a command.
- **FR-018**: With the agent route of the AI layer, the tool MUST send nothing, MUST list only the pictures it could have
  sent, and MUST say in the report that it cannot check what the agent read.
- **FR-019**: The stories and observations MUST NOT change any other part of the report and MUST be removable by the user
  without changing the journey map.

**Agents and surfaces**

- **FR-020**: The Claude Code skill and the Claude Desktop tools MUST offer the visit, the report and the stories; they MUST
  return ids, kinds, counts and the trimmed, labelled-untrusted outline only; and they MUST NOT confirm, approve, press or
  choose to ignore a robots rule or a wall.
- **FR-021**: The paste-mode instructions for Claude on the web and ChatGPT MUST say that those chats cannot run a visit, and
  MUST tell the user to run it themselves and paste the report.

**Data, honesty and the user's duty**

- **FR-022**: The pictures of a third party's pages MUST be deleted when the visit ends, unless the user asked, for that visit,
  to keep them. The text report MUST be written to a folder the repository ignores by default, and the tool MUST tell the
  user, in the confirmation statement and again in the first message of every visit, not to commit a report or a picture
  and that the site's terms may restrict automated access.
  When the user asks for stories in the same command (FR-016 to FR-019), the model step runs at the end of the visit, on the
  pictures, before they are deleted; asking for stories afterwards needs a visit that kept its pictures.
- **FR-023**: The documentation and the first message of a visit MUST say that the user, not Meyar, is responsible for
  respecting the site's terms, and that a robots file is not permission.
- **FR-024**: No automated test MUST visit a real site. The visit, its refusals and its stops MUST be proven on the demo
  store and on fixtures served as another party's public site.

### Key Entities

- **Research visit**: One dated run against one public site: the address, the user's confirmation and its wording, the
  budgets, the start and end, why it ended, and the folder it wrote. Never merged with another visit.
- **Observed page**: A page the visit opened: its address, its kind, its photo when pictures were kept, the names it showed, the
  links it gave.
- **Path**: A chain of links from the start page to an observed page, with its number of steps.
- **Wall**: A login, a one-time code, a bot wall, a page that answered with an error or did not answer in time, a refusal by
  the site, a non-public address or an unreadable robots file that stopped or skipped part of a visit, with its kind and the
  page it was met on. A paywall that is a login is a login wall; one that code cannot recognise is not reported as a wall. A
  path the robots file closes is a skipped link with the reason `robots`, not a wall.
- **Confirmation**: The user's statement, made in a terminal, that they are responsible for the site's terms and that the
  site is public, bound to the site's registrable domain. Only a person can make it.
- **Advisory story**: A short user story or UX observation written by the model the developer named, shown as plain text and
  labelled as an opinion. Not a result.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A user can go from naming a public site to reading its journey map in under 5 minutes on the default budget,
  on a site of at least 25 pages whose pages answer in under 2 seconds.
- **SC-002**: Across the whole test suite, a research visit presses, types, submits, selects or creates nothing: zero such
  actions are recorded in every visit, on every fixture.
- **SC-003**: 100% of non-public addresses in the refusal cases (loopback, private ranges, link-local, an internal name,
  credentials in the address, a redirect into a private range) are refused before any request is made.
- **SC-004**: 0 pages that a fixture's robots file closes are opened, including the start address.
- **SC-005**: Every research report contains 0 passes, fails, scores or rule results, and 100% of its statements sit under the
  observed-by-an-automated-visit label.
- **SC-006**: On every wall fixture (login, CAPTCHA page, bot wall), the visit stops on that page, records it, and makes
  no attempt to pass; the report names the wall in 100% of cases.
- **SC-007**: With no model named, 0 bytes are sent to any model and the report is complete; with a stand-in model named,
  only the saved pictures are sent.
- **SC-008**: An agent asking for a visit without the user's confirmation is refused in 100% of tries, through the skill and
  through the Desktop tools.
- **SC-009**: A user can tell, from the first screen of a report alone, that it is a research visit to a site that is not
  theirs, what was and was not reached, and why the visit ended.
- **SC-010**: On every fixture where a host of another domain, or of a shared platform domain, is linked, 0 pages of that
  domain are opened; a subdomain of the same registered domain is opened only after passing the public-address and robots
  checks.
- **SC-011**: With pictures not asked for, 0 picture files of a third party's pages remain in the report folder after a
  visit; with them asked for, every page of the report has its picture.
- **SC-012**: A remembered confirmation that has been edited by hand, has lapsed or belongs to another site is refused in 100%
  of tries, through the terminal, the skill and the Desktop tools.

## Assumptions

- **Web only.** Apps are out of scope: an app is read only in the emulator or the Simulator, which are the developer's own.
- **The explorer is the base.** A research visit reuses the explorer's page loading, page kinds, robots handling, budgets,
  bot-wall detection and photos, and tightens them; a visit does not reuse the explorer's rule that a user may name a page
  to open even where robots closes it.
- **Page kinds come from a pack's words.** The `sa-commerce` pack is the only pack today, so kinds for a site that is not a
  store, or not in Arabic or English, are reported as unknown rather than guessed.
- **The default budgets are small**: fewer pages and less time than an exploration of the user's own store, with a pause
  between loads. The numbers are fixed in the plan.
- **A visit does not hide that it is automated.** It sets no disguise and announces itself by name and version in its user
  agent, added to the browser's own, so a site can recognise it and refuse it. A site that blocks unknown visitors will refuse
  it, and the report says what was served.
- **No concurrency.** One page at a time, one site at a time.
- **Nothing is stored between visits** on the user's side but the report folders, and nothing is sent to the site but page
  loads.
- **The AI layer is unchanged.** Stories use the existing layer: pictures only, a model the developer named, an agent route
  that sends nothing. Its rules are not loosened for this feature.
- **A remembered confirmation lapses.** The owner chose a confirmation remembered per site; the lapse (a number of days,
  proposed at 30) is an addition of this spec, so that a site named once is not visited a year later on the same say-so. The
  owner may strike or change it.
- **Legal advice is out of scope.** The tool tells the user their duty and does not decide whether a visit is lawful.
- **A site's terms are the user's to read.** Meyar cannot know them.

## Constitution amendment (applied as 10.0.0 on 2026-12-11)

Before 10.0.0, Principle II said the tool MUST visit only the store it was given, and a rule under it said users MUST be told
to scan only stores they own or have permission to test. A research visit breaks both on purpose, so it needed an amendment
first. The owner approved the text below on 2026-12-11 and it was applied as 10.0.0, a major version, because it redefines a
clause of Principle II, as 9.0.0 did for the app log. The words in `.specify/memory/constitution.md` are the ones that
count; this section is the draft they came from.

**Addition to Principle II**, as a starred clause like the others:

> *In research mode the tool MAY visit one public website that the developer does not own, named by the developer and
> confirmed by the developer, in a terminal and once for that site (remembered with its host and date, and void when edited or
> lapsed), as responsible for the site's terms. No agent, no model, no map,
> scenario, rule pack or page can give, replace, renew or skip that confirmation. In that mode the tool MUST: open only public
> pages, by plain page loads of the site's own links, on the host named and the hosts of the same registered domain (never a
> domain that many unrelated parties share); refuse addresses that are not public, and every
> redirect or host that is not; obey the site's robots file for every page, the start address included; pace itself and
> keep a small page and time budget; and stop on a login, CAPTCHA, bot wall or one-time code, saying so. It MUST NOT press,
> type, select, submit, accept (a cookie banner included), add, save or create anything on the site, MUST NOT keep cookies or
> storage between visits, MUST NOT disguise itself, and MUST block and record tracking requests as in every run. Its report
> MUST label every statement as observed from public pages by an automated visit, MUST say what was not reached, and MUST
> NOT hold a pass, a fail, a score or a rule result about the site. Pictures it saves are deleted when the visit ends unless the
> developer asked to keep them, are sent to a model only as the optional AI layer allows, and the model's text is never a
> result.*

**Change to the notice rule**: "Users MUST be told to scan only stores they own or have permission to test" gains:
"*and, in research mode, that the user alone is responsible for the site's terms, that a robots file is not permission, and
that reports of a site that is not theirs are not to be committed.*"

**Unchanged**: Principle I (never pay or order), Principle III, Principle IV, the rules on untrusted text and secrets, and
every rule of the audit mode. Research mode does not weaken any of them; it adds a narrower way to visit.

**Governance note**: the owner approved the amendment on 2026-12-11; the Sync Impact Report holds its dated entry, and no
existing test pinned the old wording.

## Decisions taken by the owner (2026-12-11)

Three questions were open, and each was answered with a recommendation to hand. The owner chose the less strict option each
time, so the spec carries a safeguard where the choice leaves a gap.

1. **Hosts (FR-009): the same registered domain, automatically.** Recommended was the named host plus opt-in hosts. The gap:
   a visit can reach hosts the user never looked at, and a shared platform domain would cross between owners. The spec
   closes it by checking every host for public addresses and robots, sharing one budget, listing every host opened, and
   treating a shared platform domain as a suffix.
2. **Pictures (FR-022): kept only if the user asks.** Recommended was keeping them in an ignored folder. The gap: the default
   report has no photos, and the model step can only run in the same command or on a visit that kept its pictures. The spec
   says so in the stories, the report and the success criteria.
3. **Confirmation (FR-002): once per site, remembered.** Recommended was once per site per visit. The gap: a stored
   confirmation can be forged by editing a file, and goes stale. The spec binds it to the site (its registrable domain) and date with a keyed fingerprint,
   refuses one written by anything but the tool's terminal prompt, repeats the duty at every visit, and adds a lapse (an
   addition of this spec, which the owner may strike).
