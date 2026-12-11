# Research: Tracking and API checks

Decisions for [plan.md](plan.md). Each: the decision, why, and what else was weighed. Vendor facts are dated
2026-12-11 and cite their source. Facts marked UNVERIFIED are checked in the walks W1 and W2 before any parser relies on
them as more than a test case.

**Sources** (read 2026-12-11). [O] means official documentation. [R] means a third-party or reverse-engineered source,
chiefly the open-source tag debugger Omnibug's parsers (github.com/MisterPhilip/omnibug, last pushed 2025-06).
Google, Meta, TikTok and Snap do not document their browser hit formats, so most wire facts are [R]. That is why every
parser ignores unknown fields, and why a request it cannot read gives "could not test", never "fail".

## 1. Where the signals are recorded

**Decision**: one `SignalRecorder` per run session, fed from three places:

- **store calls**: the page's `request`, `requestfinished`, `requestfailed` and `response` events;
- **console errors**: the page's `console` (type error) and `pageerror` events;
- **tracking requests**: the request filter's route handler.

The two event sources only listen. They change no request.

**Rationale**: the filter (`safety/request-filter.ts`) already routes every request of the context, including those
after the payment latch, so a tracking request can be recorded and refused in one place. Page events give status and
timing for store calls without routing them a second time.

**Alternatives**: a second `context.route` for tracking. Playwright runs the last-registered handler first, so a second
route would have run before the filter's safety checks. Rejected: safety must decide first. A HAR recording was also
rejected: it keeps every body and header, which breaks the drop-at-parse rule (FR-026).

## 2. GA4 request format

**Decision**: the `ga4` parser reads:

- **Matching**: the path `/g/collect`. In the pack it is on `www.google-analytics.com`, `region1.google-analytics.com`
  (`*.google-analytics.com`) and `analytics.google.com`. A server-side GTM or tag-gateway host is declared by the plan,
  with the same path [R: Omnibug GoogleAnalytics4.js; tagmaster.dev/parameters/ga4].
- **Method**: POST in practice. Gtag tries fetch, then XHR, sendBeacon and an image. The parser reads the query and the
  body the same way.
- **One event**: its fields may be in the query.
- **Several events**: they are in the body, one line per event, each starting `en=`. The shared fields (`tid`, `cid`,
  `sid`, `cu`, `dl`, `gcs`, `gcd`, …) stay in the query and apply to each line [R: thyngster.com 2020; Omnibug].
- **Event name**: `en`.
- **Parameters**: `ep.<name>` is a string and `epn.<name>` a number. `up.`/`upn.` are user properties, read as
  parameters named `user.<name>`. `cu` is read as the parameter `currency`.
- **Items**: `pr1` to `prN`, one item each. Fields are joined with `~`, each a two-letter code followed by its value:
  `id` item_id, `nm` item_name, `br`, `ca` (and `c2` to `c5`), `va`, `pr` price, `qt` quantity, `cp`, `ds`, `ln`,
  `li`, `lp`. These are read into `items` as a list of objects with the GA4 field names [R: lukaswojcik.com; thyngster].
  Custom item fields (`k0`/`v0`) are UNVERIFIED, and ignored.
- **Consent**: `gcs` is `G1` followed by the ad_storage digit and the analytics_storage digit. `G1x1` means analytics
  granted, and `G1x0` denied [O: developers.google.com/tag-platform/security/concepts/consent-mode, for the meaning;
  R: measurebase.com, for the digits]. Missing `gcs`, or `G1--`, gives `unknown`. `gcd` is always sent, so it is
  not used.
- **Identifying**: `cid`, `uid`, `em` (`tv.1~em.<hash>`), `_fid`, and the gtag user-data names (`email`,
  `phone_number`, `sha256_email_address`, `sha256_phone_number`, `address.*`). `dl` and `dr` may carry a shopper's
  data in their query, but they are never planned, so they are reduced to their names.

**A refused hit** does not break the page: a blocked GA4 request is ordinary ad-blocker noise [R: trackjs.com].
Whether gtag retries is UNVERIFIED. The demo store's retrying tag and T025's timing test cover the cost either way.

**Alternatives**: reading `dataLayer` or `gtag()` calls inside the page. Rejected: what matters is what was sent,
after the tag container's own rules and consent. It would also need script injection into the store's page, which
Meyar has avoided so far.

## 3. Meta Pixel format

**Decision**: the `meta` parser reads:

- **Matching**: `www.facebook.com/tr` and `facebook.com/tr` (with or without the final slash), excluding
  `ev=microdata` [R: Omnibug].
- **Method**: officially an image GET with the fields in the query
  [O: developers.facebook.com/docs/meta-pixel/advanced].
  When the address is too long, `fbevents.js` posts a form into a hidden iframe instead [R: Omnibug issue 332]. That
  POST is a subframe navigation of the page, so the filter's tracking branch sees it before the subframe rules, and
  reads its form body.
- **One event per request**. `ev` is the event name.
- **Parameters**: `cd[<name>]`, for example `cd[value]`, `cd[currency]`, `cd[content_ids]`, `cd[content_type]` and
  `cd[num_items]`. `cd[contents]` is a JSON string, read as a list [O].
- **Identifying**: every `ud[...]` (advanced matching, hashed by the pixel: `em`, `ph`, `fn`, `ln`, `ge`, `db`, `ct`,
  `st`, `zp`, `country`, `external_id`) [O: advanced matching], and `fbp`, `fbc` and `udff[...]` (UNVERIFIED, redacted
  anyway).
- **The Conversions API Gateway** sits on a subdomain of the store's own domain, at no documented path [O]. A plan
  declares it as an endpoint, or marks its events `server_side`.

## 4. TikTok and Snap formats

**Decision, TikTok** (`tiktok` parser), all [R: Omnibug TikTok.js; pixeldebugger.com], as TikTok documents no wire
format:

- **Matching**: `analytics.tiktok.com`, paths `/api/v2/pixel` and `/api/v1/` to `/api/v9/` `track` or `pixel`.
- **The body**: a JSON POST, one event or a list in `events` or `batch`. `/api/v2/pixel/act` and the paths ending
  `inter` or `perf` carry no event, and parse to none without being unreadable.
- **The event**: `event` is the name, and the parameters are `properties.*` (`value`, `currency`, `contents`).
- **Identifying**: `context.user.*`, every field whose name holds `email`, `phone` or `external_id`, and
  `context.page.url` and `context.page.referrer` (names only). Where the hashed identity fields sit is UNVERIFIED, so
  the whole `context.user` object is dropped.

**Decision, Snap** (`snap` parser), all [R: Omnibug; eventwatcher.dev]:

- **Matching**: `tr.snapchat.com`, `tr6.snapchat.com` and `tr-shadow.snapchat.com`, path `/p`. `/gateway/p` is
  UNVERIFIED and added in the pack as a path; a miss gives "unreadable", not a failure.
- **Two body forms**, both read:
  - a form body: `ev`, with parameters `e_pr` price, `e_cur` currency, `e_iids` item ids, `e_ni`, `e_ic`, `e_ss`,
    `e_tid`, `e_desc`, read under those names;
  - a JSON body with a list of requests, each with `ev`.
- **Identifying**: `u_hem`, `u_hpn`, `u_scsid`, `client_dedup_id`.

## 5. Google Ads conversions

**Decision**: the `google_ads` parser reads:

- **Matching**: `www.googleadservices.com/pagead/conversion/<id>/` [O: support.google.com/google-ads/answer/13258081];
  `www.google.com/pagead/1p-conversion/<id>/` (on some browsers) [O]; and
  `googleads.g.doubleclick.net/pagead/viewthroughconversion/<id>/` [R].
- **The event name**: the conversion `label` (the plan's `name` is the label), with the account `AW-<id>` from the
  path. When present, `data=event=<name>;…` also gives the gtag event name, as the parameter `event`.
- **Parameters**: `value`, `currency_code` (read as `currency`) and `oid` [O for the names; R for their meanings].
- **Identifying**: `em` (enhanced conversions, `tv.1~em.<hash>~ph.<hash>…`) [O], and `gclid`.

## 6. First-party and tagging-server endpoints

**Decision**: two generic formats, `json` and `query`, with `event_field` and `params_field` as dot paths, and a `ga4`
endpoint may name any host, including `self`. A server-side GTM container on the store's own domain is declared as
`format: ga4` with its host and path.

**Rationale**: matgrk posts to its own `/_storefront/client-log` (seen 2026-12-10, before this spec). Tagging servers
take the GA4 format at a custom address. Both are then data, not code (Principle V).

**Alternatives**: a format per store platform (Salla, Zid). Rejected for now. No such format was seen, and `json`
covers a plain body. A format is added when a walk finds one `json` cannot read.

## 7. Named calls in the map

**Decision**: a new `calls` part of the web map (spec change P2), not elements with a new find kind.

**Rationale**: elements are found on screen, and `map check`, `map accept`, the explorer and the outline all assume
that. A call has no screen presence. A separate part leaves them all unchanged, and a rule still names `call.<name>`
like an element, so the evaluator needs only a new source of observations.

**Alternatives**: a new `find: { call: … }`. Rejected: every consumer of `find` would need a branch.

## 8. The answer shape

**Decision**: a JSON Schema subset (`type`, `required`, `properties`, `items`, depth 6) checked by about 80 lines
written here. Other keywords are refused at load.

**Rationale**: no new dependency (the package has none for JSON Schema). The subset covers "the fields the frontend
reads are there with the right type", which is the owner's question. The report gives paths, never values.

**Alternatives**: Ajv (a new dependency, and much more than needed); zod schemas in the project (code the developer
would have to write in TypeScript; Meyar files are data).

## 9. The consent step through the action gate

**Decision**:

- `consent: accept` resolves `consent.accept` as any mapped element is resolved, so `label_any` (the consent words)
  and `label_none` are the resolver's guards.
- It then clicks through `clickMapped` with a new intent `consent`. The gate's intent check refuses a label carrying a
  word of any action list (buy, order, pay, subscribe, sign in, delete).
- Not found on the page gives the outcome `done`, with the note `no banner`.
- The step does not advance the payment phase.

**Rationale**: the gate is the one place that decides whether a press is safe (Principle I). Using its existing path
keeps every trap valid. Words are pack data, so another country's pack can bring its own consent words.

**Alternatives**: a fixed list of known consent tools (OneTrust, Cookiebot) with their selectors. Rejected as the
default: it ties the engine to vendors. A developer may still map the accept button by a known tool's selector
(section 9a).

### 9a. Consent banners and their words

The GA4 consent signal is decided by `gcs` (research 2). For the accept button:

- **Known tools' selectors**: OneTrust `#onetrust-accept-btn-handler` [R]; CookieYes `.cky-btn-accept` [O:
  cookieyes.com]; Cookiebot `#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll` (UNVERIFIED). These go in docs
  as examples of a `css` find, so a developer can map `consent.accept` exactly.
- **The pack's words**, for the resolver and the explorer:
  - Arabic `label_any`: قبول, قبول الكل, موافق, أوافق, السماح بالكل;
  - English `label_any`: Accept, Accept all, Allow all, Agree, I agree, OK;
  - `label_none`: رفض, رفض الكل, إعدادات, تخصيص, إدارة, Reject, Decline, Settings, Manage, Customize.

  No source was found for the labels of Salla's and Zid's built-in banners, or of GCC stores' Arabic banners
  (UNVERIFIED). Walk W1 checks them, and the Arabic review sheet lists the words (T049).

## 10. Which step a request belongs to

**Decision**: each request is assigned to the visit of the document that sent it. A visit is opened when a step's
navigation commits a new main-frame document, or when a step lands on a page with no navigation (a press that
changes the page in place). Requests from a document whose visit has ended still count for it. This is the unload
beacon (spec change P1).

**Rationale**: GA4's `page_view` and `user_engagement`, and Meta's `PageView`, are about the page that sends them. A
request's `frame()` still names the old document while it unloads, so the assignment is exact on the web. On apps,
log lines carry a time and are assigned to the visit open at that time.

**Alternatives**: assignment by time on the web too. Rejected: an unload beacon sent during the next step's
navigation would land on the wrong step.

## 11. Caps

**Decision**: per visit, at most 200 store calls and 200 tracking events. Per run, 2,000 of each. Beyond that, counts
only, and the report says how many were dropped. A planned event on a capped visit is "could not test"
(`signals_capped`) unless it was already judged.

**Rationale**: a store with polling or a chat widget can make thousands of calls. The report must stay readable and
bounded (Principle VI's spirit for files).

## 12. The Firebase debug log

**Decision, Android**:

- **Switching on** [O: firebase.google.com/docs/analytics/debugview and …/android/events]:
  - `adb shell setprop debug.firebase.analytics.app <package>`;
  - `adb shell setprop log.tag.FA VERBOSE`;
  - `adb shell setprop log.tag.FA-SVC VERBOSE`.
- **Switching off**: `setprop debug.firebase.analytics.app .none.` [O], and the two log tags put back to their
  previous values (research 13).
- **Reading**: `adb logcat -v epoch --pid <pid> -s FA FA-SVC`.
- **Line forms** [R: github.com/kadiradanai/firebase-event-qa; possibly illustrative, so W2 records real lines]:
  - `I FA      : Logging event (FE): add_to_cart(_add), Bundle[{ga_event_origin(_o)=app, currency=SAR, value=57.5, items=[Bundle[{…}]]}]`
  - `V FA-SVC  : Logging event: origin=app,name=add_to_cart(_add),params=Bundle[{…}]`
- **Duplicates**: each event appears in both forms. The parser takes the `(FE)` line and drops the `FA-SVC` line with
  the same name within 1 second.
- **Names**: `name(short)`, so the plan's name is the long one. Parameters appear as `name(short)=value`.
- **Items**: `items=[Bundle[{…}], …]`. What sits inside each nested bundle is UNVERIFIED, so it is parsed as nested
  `key=value` pairs and tested on W2's real lines.
- **Release builds**: whether `debug.firebase.analytics.app` works on a release build is UNVERIFIED. The spec asks
  for a debug build, and a log that shows nothing is "could not test" with a hint (story 5, scenario 2).

**Decision, iOS**:

- **Launch arguments** [O]: `-FIRAnalyticsDebugEnabled`, `-FIRDebugEnabled` and `-FIRAnalyticsVerboseLoggingEnabled`,
  passed after the bundle id to `xcrun simctl launch` [R: an old Stack Overflow answer].
- **A fallback**: one report says the arguments work only from Xcode [R]. In that case, the session writes the app's
  user defaults `/google/firebase/debug_mode` and `/google/measurement/debug_mode` with
  `simctl spawn <udid> defaults write <bundle-id> …` before the launch, and deletes them in the `finally`. T043 tries
  the arguments first and the fallback second. W2 records which one worked. The fallback writes the app's own
  settings, which the README's "Meyar never installs or changes your app" does not allow without a word. So when the
  fallback is used, the report says that two debug settings were written to the app and deleted afterwards, and
  `docs/tracking.md` and the README's sentence are updated to name this one exception (M4). It is covered by the
  amendment's "MUST restore any setting it changed".
- **Reading**: `xcrun simctl spawn <udid> log stream --level debug --style ndjson --predicate 'subsystem ==
  "com.google.firebase" AND category == "[FirebaseAnalytics]" AND process == "<executable>"'`. The subsystem and the
  category come from FIRLogger and GULLogger's source [O-source: github.com/firebase/firebase-ios-sdk
  FIRLogger.m; github.com/google/GoogleUtilities GULLogger.m]. The predicate itself is untested.
- **Line form** [R: firebase-ios-sdk issue 14258]: `11.5.0 - [FirebaseAnalytics][I-ACS023051] Logging event: origin,
  name, params: app, screen_view (_vs), {` followed by `name (short) = value;` lines and `}`. The parser reads from
  `I-ACS023051` to the closing brace. How items appear is UNVERIFIED.

**Debug events reach the production property** [O: firebase.google.com/docs/analytics/debugview;
support.google.com/analytics/answer/7201382]. They are included in the BigQuery export, and are removed only by a
developer-traffic data filter. So an app run sends real, if marked, events. The report says so (FR-035), and
`docs/tracking.md` tells the developer to set up the GA4 developer-traffic filter, or to point the debug build at a
test Firebase project.

## 13. Restoring what a log session changed

**Decision**: the Android log session records each property's previous value before setting it, and restores it in a
`finally` that also runs on a time cap, a wall and a crash. Process exit and SIGINT run it too, as the session's other
cleanup does. The demo-app test checks that the properties read as before after each way a run can end.

**Rationale**: a developer's emulator must be left as found. The debug property otherwise stays set across reboots
of the emulator image (UNVERIFIED for every image; the restore makes it moot).

## 14. The constitution amendment (draft for the owner)

**Version**: 8.0.1 → **9.0.0** (MAJOR). Governance makes a change that weakens Principle II MAJOR. Reading an app's
debug log goes beyond "press and read only that app's own screens", as 8.0.0 did for production backends.

**Draft wording**, in Principle II's bullet for apps, after "MUST press and read only that app's own screens":

> , except that, in the emulator or the Simulator, it MAY switch on and read the analytics debug log of the app under
> test, to check the tracking events a journey sends. It MUST read only that app's analytics lines, MUST drop each line
> once read, MUST keep only the parameters the developer's tracking plan names, MUST NOT keep identifying data, and
> MUST restore any setting it changed. It does not observe or limit the app's network traffic, cannot hold back what
> the app sends, and the report MUST say that the app's tracking events were sent.

**Sync Impact Report entry**: Version change 8.0.1 → 9.0.0 (MAJOR, spec 008, "tracking and API checks"). Modified
principle: II, the app bullet, as above. Reason: the owner decided on 2026-12-10 that app debug logs are readable, so a
tracking plan can be checked in apps. Sources: specs/008-tracking-and-api-checks/spec.md FR-031 to FR-037 and FR-041,
research 14.

**What does not change**: the web part of this spec needs no amendment. Blocking a tracking request is stricter than
today. Watching the page's own calls is reading what the page does, and nothing more is sent.

The owner approves this wording before any app task starts (task T-gate). A narrower wording is possible, for example
Android only. The app tasks then shrink to match.

## 15. The demo store's tracking sink

**Decision**: a second local server, as `other-site.ts` is for the off-site traps. It answers the platforms' paths
with 204 and counts. The demo tags send to it with the real paths and formats. The test pack maps its host to the
formats.

**Rationale**: a trap must be able to count what got through (spec change P3). Real platform hosts are never
contacted in tests (FR-040). Parsers are additionally tested on documented sample requests, so the real hosts'
matching is tested without a network.

## 16. How a tracking request is refused

**Decision**: `route.abort("blockedbyclient")`, the error an ad blocker gives.

**Rationale**: tags already handle blocked trackers this way, because many shoppers use blockers. A 204 answer would
make the tag believe the hit was delivered, which changes nothing for the check but misstates what happened. The demo
store's retrying tag proves that the run does not slow down (Risks).

**Alternatives**: fulfil with 204 (rejected, as above); aborting with `failed` (a generic network error, which some
tags retry harder).

## 17. Score and severity of planned events

**Decision**: planned events are results with the plan's severity, advice by default, and count in the score.

**Rationale**: the spec's FR-028. With advice as the default, a plan does not move a store's blocker weight unless the
expert says an event is a blocker.

## 18. What reaches an agent

**Decision**: store text from signals (call patterns, parameter values the store sent, endpoint paths) is written
only to a new file, `signals.json`, and shown in `report.html` and the dashboard inside a "taken from the store
(untrusted)" frame. `signals.json` opens with a notice saying so. `report.json`, the MCP tools, the terminal summary
and the AI-layer prompts take ids, statuses, reason codes, numbers, and the plan's own names. The `check` skill and
`reading-a-report.md` say: never open `signals.json`. Trap T-S6 plants marker text and checks where it lands.

**Rationale**: Principle II says "Text taken from a store MUST NOT reach a coding agent except through the trimmed
page outline". The `check` skill tells the agent to read `report.json` (`plugins/meyar/skills/check/SKILL.md`), so
store text there would reach it. The analysis of 2026-12-11 (C1) found this.

**Alternatives**: keeping the text in `report.json` because it already holds `blockedNavigations` addresses. Rejected:
an existing leak is no reason for a larger one. Whether `blockedNavigations` should move too is recorded in the
ledger for the owner, outside this spec.

## 19. Explore records tracking, always blocked

**Decision**: the explorer installs the same tracking branch, always refusing and never sending, and writes the events
to its folder for `tracking propose`. It proposes `consent.accept` from the banner with the existing candidate
machinery, and presses nothing.

**Rationale**: until this spec, the explorer let tags send while looking around a live store. That counted as visits in
the store's analytics. Blocking them is stricter, and the recorded events seed the proposed plan (story 6).

## 20. The walks

- **W1**, matgrk.goibrand.com, stage `live`, audit mode, the owner's permission: a plan with the `client-log`
  endpoint as `json`, and the GA4 events the owner expects. Checks the `json` format on a real body, blocking on a
  live store, and the consent step, if a banner appears.
- **W2**, an iBrand app debug build on the emulator (and the Simulator if the Mac is free): checks the Firebase log
  parser on real lines.

Both are owner tasks after the landing. A defect a walk finds is fixed in one follow-up round.
