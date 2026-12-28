# Changelog

## 0.5.1 (2026-12-28)

### Fixed

- **Links that are not pages are left out of what Meyar reads from a page.** `data:` and `vbscript:` links are now
  skipped, as `javascript:`, `mailto:` and `tel:` links were. Meyar already refused to press them; now they are not
  listed either.

### In the project

- The twelve open CodeQL alerts and the one Dependabot alert are closed. Apart from the links above they were in the demo
  store, the tests and a development dependency (`hono`), none of which is in the published package.
- The tests that say a run opens no connection to a model read the socket's host wrongly and could not fail. They read
  it now, and they pass.

## 0.5.0 (2026-12-15)

### Changed: a research visit reads what a page loads by `POST`

- **A visit may now send some `POST`s.** A page's own search and catalogue requests are let through when they are on
  the read list built into Meyar (GraphQL queries, Algolia, Typesense, Meilisearch, Elasticsearch-style and Coveo
  search), so shops that load their products this way are mapped. Every other `POST`, and every `PUT`, `PATCH` and
  `DELETE`, is still refused and counted. At most 20 a page and 200 a visit. The list judges the shape of a request, not
  what a site does with it: `--no-read-posts` (tool: `read_posts: false`) refuses every `POST`, as 0.4.0 did, and
  `--read-posts` and `--read-posts-per-visit` lower the caps.
- The report lists each read by host, path and kind, never its content, and counts each refusal.

### New: every connection is checked when it is made

- A visit's connections, the browser's and the robots reader's, go through a proxy on your own machine that connects
  only to addresses it checked against the public-address policy. This closes the DNS window of 0.4.0's robots check.
- **Fixed:** 0.3.x and 0.4.0 said a visit also checked the address that had actually answered each browser request.
  That check was in the code but was never called. The proxy above now does this work.
- **A `research.json` written by this version may not load in 0.4.0**, which refuses fields it does not know. Every
  file of 0.4.0 loads here unchanged.

### Fixed: an iOS run on a slow Mac

- A journey's first step keeps asking for up to 40 seconds, not 15, while the helper still finishes an earlier call. On
  a slow Mac a journey could lose its first step to this. Asking again is safe: the helper had not started the call, and
  a call it did start is still never sent twice.
- `meyar explore --platform ios` reads the app's start screen once the app is in front. A launch can return before it
  is, and the exploration then stopped, saying the start screen could not be read.

## 0.4.0 (2026-12-14)

Meyar finds its way through a store with you: it asks in the chat, gets past what covers the page, checks only what you
chose, walks any scenario you approve, and can test an order to its end.

### Changed: a plain `meyar run` needs a choice

- **`meyar run` checks only what you chose.** Give `--area`, `--scenario` or `--rule`, each as often as you need, or `--all`.
  Without a choice a run uses `scope` in `meyar.config.yaml`, or asks in a terminal. With neither, as in a CI job, it
  prints the list, checks nothing and exits 2. **To keep what 0.3.3 did, add `scope: all` to your profile, or `--all` to the
  command.** `meyar run --list` prints the areas and their journeys.
- A choice in the command replaces the saved one, so `--all` is everything. In 0.3.3 it kept to a `scope` of some groups.
- A report of a part says `partial` beside its score and lists what was not chosen.
- **Files written for this version may not load in 0.3.3.** The profile, the map, the journeys, the tracking plan and a pack
  have new optional fields, and 0.3.3 refuses a field it does not know. Every file of 0.3.3 loads here unchanged. When
  a team shares a project, upgrade everyone and the CI job together.

### New: setting up, in the chat or the terminal

- **The setup interview works in a coding agent's chat.** The `setup` skill asks one question at a time, with what it found
  in your project as the suggestion. `meyar init --questions` gives the same questions to any agent. A report lists the facts
  that came from a default and that nobody confirmed.
- **The agent finds the elements, and you say yes once.** `meyar setup propose` checks each pick on the live page (it is
  there, it is one, it is of the right kind), photographs it, and puts everything in one list. `meyar setup accept` writes the
  list. `meyar setup status` says what is missing and which command comes next.
- **What covers the page no longer stops a run.** A popup, a banner, or a choice of country, language or store becomes an
  entry step in `meyar.entry.yaml`. You approve it once, and every run repeats it. An entry step types nothing and cannot buy,
  sign in or leave the store. The report lists each step it took. `meyar inspect <address> --cover` shows only the cover.
- Printed commands use the form you started Meyar with: `meyar`, `npx meyar`, or the full name and version.

### New: any scenario as a journey

- **Nine steps**: `open_item`, `choose`, `open_cart`, `set_quantity`, `remove_from_cart`, `apply_coupon`, `press`,
  `switch_language` and `back`. A project can name elements of its own (`own.<name>`). Web only.
- `meyar scenarios propose --from <file>` checks a journey your agent drafted from your words. You approve it in your own
  terminal, as before. A step in the wrong shape is refused with its line and the shape to write.
- After `switch_language`, the rules for pages in the first language read nothing, so an English page does not fail them.
- A journey that stopped before its end is named beside the score, with the step and the reason, on the page and in the terminal.
- The pack ships two more journeys: `search-to-cart` and `three-of-one-product`. See `docs/journeys.md`.

### New: events that follow each other

- A tracking plan can say what an event's products hold, and name a **chain**: a first event, the ones after it, and what
  must be carried from one to the next. An example is the search term of the product that was bought. Each link is one
  check, and a failed link names the event and the detail. See `docs/tracking.md`.

### New: orders

- **`meyar watch`** walks an approved journey to the payment step, then hands the window to you. You place a test order, and
  Meyar judges the events of the confirmation page. It presses nothing after the handover, takes no picture, and keeps
  nothing you typed.
- **`meyar orders run --on sandbox`** places test orders with nobody watching, on a UAT or development store that carries
  Meyar's mark. It types only the card numbers that gateways publish for tests: Moyasar, Tap, HyperPay and Paymob.
- **`meyar orders run --on live`** is for your real store, in your own terminal only. Meyar places an order itself only by
  store credit or gift card, within the limits you wrote, after a permission that holds for 30 days. Every other method is
  handed to you. These are real orders: read `docs/orders.md` first.
- No other command can place an order, and no agent can start, permit or settle one on a live store.
- **Proven on the demo store only.** No order test has run yet on a real store, or against a real gateway's test mode. Start
  with `meyar watch` on a test store, and read the report beside the order in your own system.

### Fixed

- A product name with a `~` in a GA4 event was cut at that sign, and its rest was read as another detail.
- A store that never answered a page request could keep any command open for ever, with no report. Closing has a time limit now.

### In the project

- The constitution is 13.0.0. It says what an order test may do, and that every other command still never pays or orders.
- The desktop extension has twenty-three tools, seven more than in 0.3.3.

## 0.3.3 (2026-12-13)

Corrections, most of them from the first use of 0.3.2 in a real project. Two of them are about results that were wrong:
0.3.2 could fail a tracking event of a store that had done nothing wrong. If you have a tracking plan, run it again.

### Results that were wrong

- **A tracking event whose step was never done was reported as not sent.** When a journey stopped at a step, for example
  because the map has no search box, the event planned on that step failed. It is `could not test` now, with the reason
  `step_not_reached`, and the report names the step, the element it needed and why it stopped.
- **A tag that sends again when a request fails was counted twice.** Meyar stopped a tracking request by failing it, so such
  a tag sent a second time, and `times: once` failed. Meyar now answers the request itself with an empty success. As before,
  nothing leaves your machine, and a store that really sends an event twice still fails. The report's number of recorded
  requests is lower for a store with such a tag.
- **The example in `docs/tracking.md` could not work.** It compares a value with `product.price`, which the pack did not have,
  and a run never read an element that only the tracking plan named. The pack has the element, `meyar explore` proposes it,
  and a run reads it. An element that has no place in your map is reported as `not_mapped`, by name.

### Changed: commands that stop where they went on before

- **`meyar init` writes nothing when nobody can answer.** Run by a coding agent or a script with no terminal, it took the
  default of every question and saved a profile nobody had given. It now exits 2 and lists each open question with the
  option that answers it. `--defaults` still takes the defaults. `meyar explore` stops the same way.
- **An option that a command does not act on is refused, by name, with exit 2.** `meyar run --scenario <id>` was accepted
  and walked every journey. If a script of yours passes such an option, remove it: it never did anything.
- The desktop tool `meyar_inspect` refuses `maxMinutes` for an app, which it ignored before.

### Fixed

- **The message when the browser does not start names the cause**: Chromium is not installed, system libraries are missing
  (with their names), the sandbox, or the browser's own first line. Each comes with the command to run. Before, every cause
  said that Chromium may not be installed.
- **An older Node.js is named at once**, with the version that Meyar needs. Before, it ended in an error of a library.
- Answers piped into `meyar init` all at once are all read. Before, some were lost.
- The words for `no_occurrence` said that the store had sent no event. It means that no approved journey reached the event's
  step or page, and it says so now.

### In the project

- A test loads every YAML and JSON example of the documents against the shipped pack.
- The constitution is 10.1.0: map entries and entry steps may be confirmed in a chat with a coding agent, and a report says
  that such an approval cannot be checked. Journeys are approved in the developer's terminal only. Nothing in this version
  uses it yet: it is for spec 010, guided setup, whose other parts are not built.

## 0.3.2 (2026-12-12)

The tool is the same as in 0.3.1. This version gives the package its page on npm. Published on 2026-12-12 from the tag
`v0.3.2`, with signed provenance; it is the first release whose run waited for the owner's approval in GitHub.

### Fixed

- **The package's page on npm had no README, no license file and no keywords.** npm publishes the folder
  `packages/checks`, and the README and the license live at the repository's root, so 0.2.1 and 0.3.1 carried neither.
  The package now carries both: the README is the repository's own, with its links and pictures made absolute (to GitHub,
  at the version's tag), because npm reads a relative link from the package's folder. `package.json` gained `keywords`,
  `homepage`, `bugs` and `author`. A test packs the folder and fails without them.
- The README now ships inside the package, so its status line is written for the reader of that version's page: it
  names the version and says it is published. In this repository that line is ahead from the landing of a version until
  the owner approves its release.

### In the project

- **A release needs a green `ci` run on its commit**, a patch release included: the release workflow reads the runs of the
  tagged commit and stops unless every one is finished and green. 0.2.1 was tagged on a commit whose Claude Desktop
  extension build was red, and a patch release ran no check of its own.
- **`npm run ci:status -- <commit>`** reads a commit's gate job by job and exits non-zero unless every job passed, and
  **`npm run release:check`** runs, in one command, everything the gate runs plus the extension and a dry-run publish.
- **The `ci` workflow runs on a push to every branch**, not only on `main` and the spec branches.
- A test pins the extension's entry path to the package's name and bin, so a rename fails locally.

## 0.3.1 (2026-12-12)

This is the version that carries research mode to npm, published on 2026-12-12 with signed provenance from the release
workflow at the tag `v0.3.1`, the first version published by npm's trusted publisher, with no token. 0.3.0 was tagged but never published: its release run failed in the
demo store verification, before the publish step. The Claude Desktop extension could not start, because its manifest still
pointed at `node_modules/meyar/` after the package became `@aolamer/meyar`; and two tests of `meyar research` expected
paths with forward slashes, which Windows prints with backslashes. Both are fixed here, in the extension manifest and in
the test; nothing else differs from 0.3.0.

Spec 009 adds research mode: a read-only visit to a public site the user does not own, for UX and market research.
Nothing else in the rules, the rule pack `sa-commerce` (still 0.2.0) or iOS and Android support changed in this version.

### Added

- **`meyar research <address>`** (spec 009). It maps a public site that is not the user's: the pages reached by
  following the site's own links, the kind of each page, the steps from the start page to each kind, the walls met,
  and the tracking and consent notices by name. It presses nothing, types nothing, and holds no pass, fail or score:
  every statement sits under "Observed from public pages by an automated visit". The visit obeys the site's robots file
  for every page, the start address included; refuses addresses that are not public before any request; stops at a
  login, a one-time code, a bot wall and a slow-down answer (429 or 503, believed, never retried); and keeps a small
  budget (25 pages, 6 minutes, one page every 2 seconds; ceilings 60 and 15, above them refused). It exits 0 when a
  folder was written and 2 when a refusal or nothing read left none; it never exits 1.
- **The confirmation, `meyar research confirm <address>`**. A person, in a terminal, types the site's domain to say
  they alone are responsible for the site's terms. It is remembered once per site (the registrable domain, its
  subdomains included) for 30 days, in the user's own configuration folder, outside every project, signed with a key
  kept beside the record. A hand-edited, lapsed or foreign record is refused, and no agent, tool, map or file can give,
  renew or skip it.
- **The report** in `meyar-research/<host>-<date>/`: `research.html` (offline, Arabic and English, no verdict, what
  was and was not reached), `research.json` (the record, validated by a strict schema before it is written) and
  `path.json`. The base folder carries a `.gitignore` of `*`, so git ignores what a visit writes: never commit or
  publish it. Pictures of the pages are deleted when the visit ends, by any exit, unless `--keep-pictures` was given.
- **Two tools of the Claude Desktop server**, `meyar_research` and `meyar_research_report`, and a `research` skill for
  the coding agents; the server lists sixteen tools now. Neither tool can confirm, approve or press: a call without the
  user's own confirmation opens nothing and returns the command the user types in their terminal. The report tool
  returns ids, kinds, counts, steps, walls and a trimmed outline whose page titles are labelled untrusted.
- **Stories, `meyar research <address> --stories`** (constitution 10.0.1). With the optional AI layer on and a model you
  named, one picture per page (never page text, a title or an address) goes to that model, and the plain text it
  returns (at most 3 short stories or observations per picture) is written to `research-stories.json` and shown
  in the report under "A model's opinion, not a result". With `interface: agent` Meyar sends nothing and lists the
  pictures in `research-worklist.json` (this route needs `--keep-pictures`); importing an agent's answers back is not
  built yet. A tool call never starts the layer: `meyar_research` with `stories` and an API model is refused and gives
  the command to type in your terminal.
- **The visit announces itself.** The browser's own user agent gains ` Meyar/<version>` (the robots token matches), so
  a site can recognise the visit by name and refuse it. Sites that block unknown automated visitors will refuse it,
  and the report shows what was served. There is no option to change the name.

## 0.2.1 (2026-12-12)

This is the first version published on npm, as **`@aolamer/meyar`** (2026-12-12, with signed provenance from the release
workflow at the tag `v0.2.1`). 0.1.0 was only the number in the repository while it was built. 0.2.0 was tagged but never published: npm refused the name `meyar` as too similar to an existing
package (`keytar`), so the package is scoped and 0.2.1 carries nothing else but the new name. The command it installs is
still `meyar`; to run it without installing, type `npx @aolamer/meyar`.

This version adds the store explorer (`meyar explore`), the store's own calls and the tracking plan on the web and on apps,
an optional layer in which a model you choose reads the pictures of a run, and a dashboard that shows your reports. The
five results of a run are still decided by code and `meyar run` never reaches a model. Spec 008 adds two rules to the
`sa-commerce` pack (`signals.failed-calls`, `signals.console-errors`) and a result for each planned tracking event
(`tracking.<id>`); every other rule and measurement is as before.

### Added

- **Tracking and the store's own calls, on the web** (spec 008). A run records each call a page makes to the store's own
  server (method, path, names of query parameters, status, time), the console errors of each step, and each tracking request
  (GA4, Meta, TikTok, Snap, Google Ads, or an address the plan names). Tracking requests are blocked by default and never sent
  on a live store or in audit mode. `meyar.tracking.yaml` holds the plan; `meyar tracking check` validates it, and
  `meyar tracking propose <report-folder>` proposes one. A run writes `signals.json` beside `report.json` for the store's own
  text, which an agent is told not to open. Two rules ship in `sa-commerce`: `signals.failed-calls` and
  `signals.console-errors`. Named calls live in the `calls` part of the map, with an optional answer shape. See
  [`docs/tracking.md`](docs/tracking.md).
- **Tracking on apps** (spec 008, constitution 9.0.0). With a tracking plan, an Android run in the emulator and an iOS run
  in the Simulator read the app's Firebase Analytics debug log and judge `firebase` events as the web judges its own. On
  Android three debug properties are set and put back; on iOS the app is launched with the debug arguments and, only if
  they do not take effect, two debug settings are written to the app and deleted after the run. The app sends its own
  events (`delivery: app_sent`); the report says so. See [`docs/tracking.md`](docs/tracking.md#apps-and-the-debug-log).
- **The consent step, `consent: accept`** presses the cookie banner's accept button through the safety gate, with the pack's
  Arabic and English consent words. With no banner the journey goes on. Web only; apps refuse it. The `sa-commerce` pack
  adds the element `consent.accept`.
- **`meyar tracking check` and `propose`, and the MCP tool `meyar_tracking_check`**, which returns ids, states and reason codes
  only. `meyar run` takes `--tracking <file>` and `--no-tracking`.
- **The store explorer, `meyar explore <address>`** (spec 007). It opens the store's own pages one at a time, and presses
  nothing while it looks around. It proposes `meyar.map.proposed.json`, `meyar.scenarios.proposed.yaml` and a report in
  `meyar-explore/` (`explore.html`, `explore.json` and `evidence/`). A second run walks each approved journey once, under
  the run's safety layers, and counts each add-to-cart press. The first run asks six preference questions and keeps the
  answers in an `explore:` block of `meyar.config.yaml`. It exits 0 when it wrote a proposal and 2 when it proposed
  nothing. See [`docs/explore.md`](docs/explore.md).
- **The explorer on apps**: `meyar explore --platform android` or `--platform ios` reads the app's start screen and the
  deep links declared with `--first`, and taps nothing outside an approved journey. `--serial`, `--udid`,
  `--confirm-production` and `--production-scope` work as they do for an app run.
- **`meyar map accept [<element-id>...] [--all] [--slots]`** writes the proposed map into `meyar.map.json`. It adds new
  elements, replaces a different one only when its id is named, never writes an absent entry, and keeps the previous map
  as `meyar.map.previous.json`.
- **Two tools of the Claude Desktop server**, `meyar_explore` and `meyar_map_accept`. The server has thirteen tools with them, and fourteen with `meyar_tracking_check` below.
  Neither approves a journey.
- **`meyar ai choose`**: the optional AI layer's `yes`, `no` or `unsure` for each candidate photo of an element. It
  writes a `map-element` proposal, which only `meyar proposals accept`, on the command line, writes into the map.
- **The `sa-commerce` pack 0.2.0** adds `explore.yaml`: the words and page kinds the explorer reads.
- **The skip reason `language`** in the explorer's report: a link to a language that was not chosen is not followed.
- **Pages read by their contents** (walk W1). A page whose address matches no path of the pack is a product when it
  declares itself one (schema.org or `og:type`) and holds an add-to-cart button, and a category when it lists two
  prices or more and does not declare itself a product. The pack's `explore.yaml` gives these hints in a new
  `by_content` block (`has`, `min_prices`, `declares`, `declares_none`).

- **A release workflow** (`.github/workflows/release.yml`) publishes the package to npm from a `v<version>` tag, with
  npm's trusted publishing and a provenance statement, after the owner approves the run. It checks the version, main,
  the full iOS proof and the Linux and Windows verification first. See CONTRIBUTING.md, Publishing to npm.

- **Production runs of a mobile app, permitted by the developer.** An Android or iOS run may target a production
  backend where the project's setup permits it: an `apps.production` block (`none`, `read_only` or `full`), written
  by the setup interview or preset with `meyar init --apps`, and a `confirmed_production` date named instead of
  `confirmed_not_production` (exactly one of the two). Every production run also needs `--confirm-production` on the
  command line, typed by the developer; `--production-scope` can only lower the level of one run. A `read_only` run
  presses `open` and `sort` only, and refuses every other step before anything runs. The first terminal line, the
  report and the dashboard (`Production · read-only` / `Production · full`) state the backend, the level and the
  confirmation date; on production Meyar still never pays or orders, never submits a form, never types credentials,
  never uses a physical device, and every report still says that it does not observe or limit the app's network
  traffic. See [`docs/android.md`](docs/android.md) and [`docs/ios.md`](docs/ios.md).
- **The optional AI layer** (`meyar ai ...`). Off until you name a model in the `ai` block of `meyar.config.yaml`;
  naming a hosted model is your consent to send it your screenshots, and the report says which model saw what.
  - `meyar ai review <report-dir>` reads the pictures of a run and writes advisory findings beside the five results
    (cut-off or overlapping text, text that is not translated, a layout that breaks, confusing wording, a dead end).
    `--dry-run` shows what would be sent and sends nothing. `meyar ai dismiss` takes a finding you have seen out of the
    report; it is kept in `meyar.dismissed.yaml` by picture and category, and counted as dismissed by the team.
  - `meyar ai suggest` proposes journeys and personas from your map and approved journeys. `meyar ai regress`
    turns one bug, a finding or your own note, into one check or journey. Both write proposals only. `meyar proposals
    accept` adds one as NOT approved; a journey, a persona or a rule runs only after `meyar scenarios approve`,
    `meyar personas approve` or `meyar rules approve`.
  - `meyar ai measure` counts a model on labelled cases: the planted problems it found, the ones it missed, and what it
    flagged on a clean screen. The demo's cases are in `fixtures/ai/cases`, recorded from the demo store. Their answers are
    hand-written for a stand-in model and labelled so (see `fixtures/ai/README.md`); a real model's score is yours to
    measure.
  - Project rules live in `meyar-rules/`, approved like journeys. Read [`docs/ai.md`](docs/ai.md) before turning it on.
- **The agent route** (`interface: agent` in the `ai` block). A coding agent can be the model that reads the pictures,
  and Meyar sends nothing: `meyar ai review` writes `ai/worklist.json` (the pictures your agent may read, with their
  hashes, and the pictures left out with their reasons), the plugin-only skill `/meyar:ai-review` in Claude Code reads
  them with a reader that has the read tool only and writes `ai/answers.json`, and `meyar ai import` cleans the answers
  and writes the findings. `ai/findings.json` and `ai/disclosure.json` are version "1.1" on this route, and the report
  says that Meyar sent nothing and cannot check which model read which picture. It is Claude Code only, and the
  constitution is amended to 6.0.0 for it (amendment A1 of spec 004).
- **The path record.** A run with `--report-dir` writes `path.json` (the screens it reached, in order, and where it
  pressed) and a plain picture of each screen, on the web and on Android. The layer and the dashboard read them.
- **The dashboard**, `meyar dashboard <report-dir>...`. Read-only, loopback only, works with the network disconnected:
  the screens of a run as cards with their pictures and the checks that read each one, the path of the run, the heat of
  the presses, two runs side by side, and the advisory findings under their own heading. See
  [`docs/dashboard.md`](docs/dashboard.md).
- **Personas.** A persona (text size, language, dark mode, right to left) is read back before a run presses anything. On
  the web the browser's default text size is set and read; on Android Meyar only reads the emulator's setting and stops if
  it differs, and never changes it.
- **Six planted visual problems on the demo store and on the demo app** (`overlap`, `narrow-break`, `untranslated-label`,
  `dead-end`, `vague-error`, and on Android `clipped-label`), switched on from the test backend, so the layer can be
  measured on both surfaces.
- **The regression check on Android.** `ai regress` takes the surface from the report folder, so a bug found on an Android
  run becomes a check that applies to Android only.
- **`meyar ai suggest --platform android`.** Journeys and personas proposed from the app's part of the map, with the verbs
  of an Android run. A proposal that opens a deep link of the map is accepted and approved like a web one.

### Changed

- **Meyar describes itself as QA for Arabic-first web and app projects**, a complement to AI coding tools, with Saudi
  e-commerce as the first rule pack. The README, the package, the plugin, the Claude Desktop extension, the help text, the
  `check` skill and the paste-mode instructions for Claude on the web and ChatGPT say which rules apply to any project (Arabic layout, the page's own calls, tracking, consent) and which are the
  store part. No rule changed, and no pack for another kind of project exists yet.
- **A patch release needs no proof beyond the owner's approval.** The release workflow asks for the full iOS proof on leg A
  and the demo store verification on Windows and Linux for every version except `x.y.z` with `z` above 0 (spec 005, FR-064,
  amended).
- **`--from` is refused on commands that never read it.** It was silently ignored. Now the command says
  `--from goes with scenarios approve and map accept.`
- **`meyar inspect`'s outline names a search input `searchbox`**, a range `slider` and an image input `button`, as the
  element facts do. A role find copied from the outline now resolves.
- **The outline names a field by its accessible name** (aria-labelledby, aria-label, its label, then its title), and by
  its placeholder only when it has none. A role find written from the outline matched no element when a labelled field
  also had a placeholder (walk W1). A form field is never proposed as a text element.
- **The explorer opens a page once.** A start address that redirects to a page a link also names (`/` to `/ar`) opened
  that page twice and spent two pages of the budget (walk W1).
- **`meyar run` writes its report to `meyar-report/` when `--report-dir` is not given**, and `--no-report` writes none. It
  was written only with `--report-dir`. The folder holds text and photos taken from your store (`signals.json`,
  `report.html`): keep it out of version control. `--report-dir` and `--no-report` together are refused (exit 2).
- **The `sa-commerce` consent words** list "السماح للكل" as well as "السماح بالكل": the safety gate refused matgrk's allow-all
  button because only the second spelling was listed (walk W1).
- The constitution is at 6.0.0. Principle II now allows pictures to go to a model you name, and says which key the layer
  sends: your own, only to the host you named. Version 4.0.0 introduced the layer; 4.0.1 amended the wording about keys;
  5.0.0 counts that amendment as weakening Principle II (a MAJOR change under Governance). The wording is the same in all
  three; only the number changed. 6.0.0 is amendment A1 of spec 004, the agent route above: Principle II and Principle IV
  gain the agent route's duties, and the report says that Meyar cannot check what the agent read.
- On Android, a lookup that finds a tagged button cut off at the bottom of the display, so that its label (drawn in a child)
  has left the screen dump, swipes once more to see it whole instead of reading it as nameless. This was found while
  chasing an intermittent failure of one emulator test (the checkout button read as the wrong element once in a few runs);
  the mechanism is likely but was not proven on a failing run, and `MEYAR_DEBUG=1` now logs the lookups that would show it.
- On Android, Meyar reads at least four dumps of a screen before it calls the screen unsettled, however long they take.
  The limit was 10 s from the first dump, and one dump of an animated Flutter app took 4.7 s on an emulator, so a
  screen that was still drawing got two dumps, they differed, and `meyar inspect` printed "no element of the app is on
  the screen" for a screen the app was showing. It now says "the screen did not settle" (or "could not be read") in
  those cases, and `MEYAR_DEBUG=1` logs how long it waited. On a screen that keeps moving the wait is about 20 s instead
  of 10 s on such an emulator; a screen that holds still is read as fast as before. iOS is unchanged.
- On Android, a screen with a part that never holds still (a banner that turns over, a ticker) is read apart from that
  part instead of ending as one "did not settle". Found on the production home page of the iBrand app, where
  `arabic.direction` could not be tested twice: the carousel and the ticker made every pair of dumps differ. When at
  least three dumps were read, the last one was read, and at most half of the nodes changed, the nodes that held still
  are read and the moving ones are set aside: a value is measured only from nodes that were identical in each of the
  last four dumps, an element on the moving part and an element that is not found (it may be on that part) are still
  "could not test: not settled", and the page's direction is read from the rows that hold still. The safety read of
  the screen (payment, walls) now also runs on such a screen, on every node. `meyar inspect` lists the screen and says
  how many nodes kept changing, and marks an element on the moving part, or one that shows its words, with
  `(kept changing)`; a label in the outline is given without the moving words. A screen where most nodes change, and
  lists that must be read in full, are unchanged.
- On iOS, the same: a screen with a part that never holds still is read apart from that part, by the same rules and the
  same code as Android (the iOS surface settles with the part set aside, finds, counts, reads labels and the page's
  direction as Android does, swipes once at most, does not read a list in full, and does not say a store's message is
  missing on such a screen). One iOS-only change: a field on such a screen is left by a tap on a static text that was
  the same in three reads, never on the turning banner (the helper refuses a tap on an element that changed, S12, which
  would have ended the step). `meyar inspect --platform ios` says why an outline is empty ("did not settle", "could not
  be read") as the Android one does, and how many elements kept changing.
- On both platforms, a first dump taken while the screen was still drawing no longer stops a screen with a moving part
  from being read: when more than half of the nodes changed over the last four dumps, the last three are judged. Found
  on the production run of the iBrand home page after R38: the first dump (17 nodes, the app launching after the link)
  made 60 of 76 nodes look moving, and `arabic.direction` could not be tested a third time. And while the dumps still
  look like a screen being drawn, up to two more are taken before the screen is given up: on the fifth re-run the app
  relaunched and gave two dumps while it launched (17 and 4 nodes) before its home page (74, 75).
- `meyar map-check --platform android|ios` on a production backend is held to what a run is held to: it needs
  `--confirm-production` (and takes `--production-scope`), and at the read-only level it walks only the journeys that
  open and sort, names each journey it leaves out, and lists the elements only those reach as not reached. Until now it
  needed no flag, on the premise that it presses nothing, but it walks the approved journeys with their presses: on the
  iBrand production app it pressed add-to-cart twice and left a product in the guest basket.
- On Android and iOS, a step's page is no longer taken on its word. An element that could be on any screen (a `layout`
  element such as `layout.page`, or a find by a role alone) is read only when another entry of the same screen, with a
  find that names one element, is on the screen as it is; else its rules are "could not test", with the new reason
  `not_on_page`. Found on the fourth Arabic re-run on the iBrand production app: the link launched a freshly cleared
  app, its first-launch consent and notification screens were in front, the app's content area (`layout.page`) was
  under them, and their direction passed as the direction of home. An entry the pack does not define is a marker of
  its screen (nothing is read from it), and `meyar map-check` checks it as the run looks for it. The demo maps name
  `home.open_cart`. A map that names only `layout.page` on a page now gets "not on the page" for it until it names one
  more element of that page.
  The step limit of an Android run is 60 s, not 30 s: on a slow emulator one dump takes about 5 s, a screen with a moving
  part needs four, and a step that opens a link ran out of 30 s although nothing was stuck (iOS had made the same change).
- The tool version is 0.2.1 in `packages/checks`, the Claude Desktop extension, the plugin and the skills that quote it.
  The rule pack `sa-commerce` is 0.2.0: it adds `explore.yaml`, the element `consent.accept` and the two signal rules; no
  rule that was there before changed.

### Not built

- A device-side reader for cut-off Arabic text on Android, and iOS.
- A model's real score on the demo cases: `meyar ai measure` has run only against stand-in models in this repository.

### How it was published

The tag `ios-full-<n>` on the release commit and a green leg A, then the tag `v<version>`, then the owner's approval of the
`npm` environment in the release run (`.github/workflows/release.yml`); steps in CONTRIBUTING.md, "Releasing". The tag
`v0.2.0` failed at the publish step because npm refused the name `meyar`; `v0.2.1` published `@aolamer/meyar`, after the
owner approved the staged version on npmjs.com. `npm run mcpb` builds `meyar.mcpb` to attach to the release.
