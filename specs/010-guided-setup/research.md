# Research: Guided setup

The decisions of the plan, each with what was rejected. Facts about 0.3.2 were read in its code or seen by running it on
2026-12-13.

## 1. An interview that nobody can answer

**Decision**: The question reader answers `null`, not an empty string, once its input has ended. The interview then stops,
writes nothing, exits 2 and lists the open questions. `--defaults` is the only way to take defaults unasked. Answers may
still be piped in. `meyar init --questions --json` prints every question, its choices and the detected suggestion, and the
option that answers it; a stopped interview prints the same list.

**Why**: The reader's own comment says "an empty answer takes the default" once input ended. That turned nine unasked
questions into nine answers. An empty line typed by a person still takes the default shown, because they saw it.

**Also**: The explorer's first-run interview has the same reader, so it gets the same rule. Approving journeys already reads
an empty answer as no.

**Rejected**: requiring a terminal (it would break scripted answers); letting the agent run the interview through a fake
terminal (fragile, and it hides the questions from the developer).

## 2. Facts nobody confirmed

**Decision**: The profile gains an optional `unconfirmed` list of field names. `--defaults` fills it with each field that took
its default. The report names them, and for each the rules that did not apply because of its value. Confirming a field, by
the interview or by deleting its name, removes it. A profile without the list is an earlier one: the report says the
profile does not record which facts were confirmed, once, and nothing else changes.

**Rejected**: refusing to run on an unconfirmed profile (it would punish a quick look); a comment in the file (code cannot
rely on it).

## 3. Choosing what to check

**Decision**: Three repeatable options, `--area`, `--scenario` and `--rule`, and `--all`. They add up. The saved choice is the
profile's existing `scope`: `all`, or a list of areas.

- An **area** is a group the pack names in `pack.yaml` (`areas:`), each with a title in both languages and the rule prefixes
  it holds. A pack with no `areas` has one area per prefix. `tracking` exists when the project has a tracking plan.
- **Which journeys are walked**: those that reach a page on which a chosen rule reads something. `needsByPage` already
  computes the pages. Rules read from all traffic (failed calls, console errors) take every approved journey, and the list
  says so beside that area.
- **A journey chosen by name** decides the rules it can feed.
- **Neither an option nor a saved choice**: no page opens. In a terminal the developer is asked; elsewhere the list is
  printed and the exit code is 2.
- **`scope: all` in an old profile** was written by the setup without asking. It is still honoured, because automated jobs
  rely on it, and the run prints "everything, as `scope: all` in the profile says". The new setup asks.

**`--scenario`** was accepted and ignored by `run`. It now works there. Options that a command does not act on are refused by
name, through one table of which option belongs to which command, with a test over every pair.

**Rejected**: one option `--only <name>` for all three kinds (an area and a journey can share a name); a second saved field
beside `scope` (two truths); a smallest set of journeys that covers the rules (it would change which evidence is shown when
a journey is added).

## 4. What "covered" means

**Decision**: Two tests, both by asking the page which element is on top at a point, with no model.

- **A page is covered** when the topmost elements at the points of a fixed grid over the screen belong, at half the points or
  more, to one layer: an open dialog, an element marked modal, or one fixed above the page, its backdrop included.
- **An element is covered** when the topmost element at its centre, once scrolled into view, is neither it, nor inside it, nor
  around it. A thin banner at the bottom therefore covers a button under it without covering the page.

Only a press is stopped by a cover. Text behind a dimmed layer can still be read, and its reading stands, so a popup does not
by itself turn results into "could not test".

**Limits, to be written in the documents**: a popup inside another site's frame is seen as a cover, and cannot be read or
pressed. It ends as a cover with no entry step possible.

**Rejected**: lists of popup names and classes (they age, and differ per store); waiting for a press to fail (15 seconds each,
and it cannot say what was in the way).

## 5. When entry steps act

**Decision**: After each page load, after each step, and before each press whose element is covered. On the first page of a
clean visit only, Meyar waits up to 3 seconds for an approved step's cover, since such sheets open late. Because the cover is
tested before the press, the interrupted step was never carried out, and continuing it is safe (FR-031). At most three entry
steps act per page and ten per journey, inside the run's time cap. A cover that returns after it was closed is reported.

**Added on 2026-12-13 (T054)**: A store may answer a choice with its home page. Meyar then opens the page again that the
shopper was on, once, with the language or country the store has put into the address. Otherwise the rules would read the home
page under another page's name and call the map stale. Opening an address presses and sends nothing. When the page cannot be
opened again, it counts as covered. Without an approved step Meyar does not wait for a popup, so a late one hides a page in
one run and not in the next; what it hides is always `covered`, never a failure.

**Changed on 2026-12-13 (the walk, T131)**: That last rule now holds for runs only. On a first visit nobody has a step yet, so the
explorer never reported a sheet that opened after 800 ms, and FR-024 was not met. `explore`, `inspect` and `setup` now watch the
first page of a visit for up to 3 seconds, whether or not a step exists.

**Rejected**: pressing Escape or beside the sheet (it may choose for the shopper, and nothing is named that the developer
could approve); removing the layer from the page (the store under test would no longer be the store).

## 6. What an entry step is, and where it lives

**Decision**: A file of its own, `meyar.entry.yaml`. Each step has a kind (`close`, `country`, `language`, `store`), what it
expects to see, one to four actions (`press`, or `choose` an option of a list), the value chosen, an optional language and
pages, and an approval with a fingerprint of all of it. Approvals reuse `approval/stamp.ts`.

**A journey's language**: a journey gains an optional `language`. Without it, the first language of the profile counts. The
fingerprint includes it only when present, so approvals given before stay valid. A language step with no match for the
journey's language does not act: the page counts as covered.

**Rejected**: in the map (the map says where things are and is accepted, not pressed); as the first steps of each journey
(every journey would need a new approval for each popup, and the explorer, which walks no journey at first, could not pass).

## 7. Safety of a press on a popup

**Decision**: A new press intent, `entry`, beside the four that exist. All must hold, or the press is refused:

1. The control is inside the observed cover.
2. Its words hold no action word of the safety lists (buy, order, pay, subscribe, sign in, delete and so on) and no consent
   word of the pack.
3. It does not send a form that holds a field to type in.
4. Its link, if any, stays on the store's site.
5. The payment phase has not begun.

A close button often has no readable name (an ×). It is allowed for `close` only, shown to the developer as uncertain, and
never certain by itself. The redirect guard and the request filter stay in force, so a press that leads away is stopped
there too. Names are checked when the step is proposed and again at each press, because a store may change the words.

**Rejected**: letting an approval widen the list (an approval can be a mistake; Principle I's reasoning is the same for the
map).

## 8. How the agent's picks enter

**Decision**: `meyar setup propose <address> --from <picks file>`. The agent writes picks (elements, pages, entry steps, each
with a reason of at most 200 characters) to a file. The tool opens the pages, checks each pick as it checks a map entry,
photographs it, merges it with the explorer's proposal, and writes `meyar.setup.proposed.yaml` and a page with the photos.
`meyar setup accept` writes the map and the entry file. `meyar map accept` stays for those who use it.

**Certain** is decided by code: one match, right kind, carries a word the pack expects, no look-alike, and the explorer does
not disagree. Everything else is uncertain and comes first in the list. An agent cannot call its own pick certain.

**The agent's source** is `meyar inspect`, which prints the trimmed outline. It gains a `--cover` form that outlines only the
covering layer, so a sheet at the end of a long page is not cut off by the outline's limit.

**Rejected**: the optional AI layer (`meyar ai choose`): it sends pictures to a model the developer must name, and the owner's
wish is the agent already in the conversation. It stays as it is.

## 9. A yes in the chat

**Decision**: The proposal has a fingerprint, printed with the list. `meyar setup accept --chat <fingerprint>` records the
approval as given in the chat. It fails when the proposal changed since it was shown. Without `--chat` it asks in the
terminal. The stamp keeps the date, `how` (chat or terminal) and the fingerprint. Reports list chat approvals with the
sentence that Meyar cannot check who gave them. `meyar scenarios approve` gets no such option.

**What a false yes could do**: press a control inside a popup that passes section 7, or read a wrong element. It cannot buy,
order, sign in, subscribe, accept consent, type, or leave the site. That bound is why the owner's option C is acceptable for
these and not for journeys.

**For a map**, the stamp covers the accepted elements and pages. A map edited by hand afterwards still works, as today; the
report says it was changed since.

## 10. Reaching the command

**Decision**: The documents lead with `npm install -g @aolamer/meyar` (gives `meyar`) and `npm install --save-dev` (gives
`npx meyar`). One function decides the form that printed next commands use, from how the process was started: the project's
own copy prints `npx meyar`, a one-off prints the full scoped name and version, a copy on the path prints `meyar`.

**Rejected**: a `bin` folder in the Claude Code plugin. The official reference (read 2026-12-13,
https://code.claude.com/docs/en/plugins-reference.md) says its files are put on the path of the agent's shell, and also that
claude.ai and Cowork do not install a plugin that has that folder. Whether it works on Windows is not documented. Losing two
surfaces for a shorter word is a bad trade. FR-009 is a SHOULD, and the skill names the exact command. Also rejected:
anything that edits a shell start-up file.

## 11. Browser prompts

**Decision**: Message boxes are already dismissed, silently; now they are counted and recorded by type, not by text. Location
and notification permission are never granted to the browser context, which refuses them; a test proves it, and the page's
request is recorded.

## 12. Versions

**Decision**: One release, 0.4.0, from one landing. The two defects (sections 1 and 3) are the first tasks and touch little, so
they can be taken to a 0.3.3 patch if the owner asks. New optional fields keep `version: 1` of each file; a file that uses
them is refused by 0.3.2, which names the unknown field, and the change log says so.

## 13. The agent's fourteen findings

Reported on 2026-12-13 from a checkout of 0.3.2 on Node 20, for a live store. Some lines arrived cut short.

| # | Finding | What the code of 0.3.2 shows | Answer |
|---|---|---|---|
| 1 | Node 20 is accepted with a warning | True: `engines` only warns, and nothing checks at start | FR-043 |
| 2 | The browser's failure message is generic | True: every error but the sandbox's becomes "failed to start", and the real one is dropped | FR-042 |
| 3 | `meyar` is not on the path | True | US5 |
| 4 | Explore did not reach product, search or checkout | Links are opened in the order found. Nothing prefers a kind still missing | FR-044. Checkout needs an approved journey, by design |
| 5 | Explore records no addresses | **Not so**: `explore.json` has `pages[].address`. The reference does not say it | The reference names the field |
| 6 | `slots` works in pack templates only | True, by design: a template is filled in, a journey is approved as it stands. The message does not help | FR-049 |
| 7 | A title is text here and a pair there | True, same cause | FR-049 |
| 8 | One unmapped page stops the whole plan | True: it counts as a mistake in the plan | FR-046 |
| 9 | `product.price` does not exist | True, and worse: the documents' own example uses it, and no map entry can supply it, since the pack does not define it | Section 17 |
| 10 | A search that never ran reads as "times sent: 0" | **A false fail, reproduced** | Section 14 |
| 11 | "Sent 2, expected 1" while requests are blocked | **The counting is reproduced**: the same request twice counts as two sends. Whether that store's tag repeats, or it sends to two accounts, is not known | Sections 15, 16 |
| 12 | Parameters have short names (`dl`, `dt`) | True: they pass through as sent | FR-048 |
| 13 | The score was 36 because rules "could not test" | **Not the cause**: the score counts only passes and fails. Findings 10 and 11 may have lowered it | `--area tracking` (US3) gives a tracking score |
| 14 | Writing packs does not mention the tracking plan | True | FR-050 |

## 14. A step that never landed

**Decision**: The judge gets each step's outcome. An event planned on a step that did not end as done is "could not test": `step_stale`
with the element, or the outcome's own reason (refused, wall, failed, time cap). An event that **was** sent during such a step
is not used either way.

**Why**: The visit opens before the step runs, so that events sent by a press belong to it. A step that fails leaves a visit
with no page, which an event planned on a step still matched. `docs/tracking.md` already promises that "not sent" needs a step
that reached its page.

**Rejected**: opening the visit after the step (it would lose the events of the press).

## 15. A refused request that comes back

**Decision**: A tracking request that may not leave is **answered by Meyar itself** instead of failed: an empty success, or a
one-pixel picture where the page asked for one, with the cross-origin headers the page needs. Both layers that stop requests do
it. Nothing leaves the machine, as before, and it is recorded as not delivered.

**Why**: A failed request invites a retry or a second way of sending. An answered one lets the tag behave as it does for a
shopper, which is what the plan describes.

**Rejected**: counting identical requests as one. A store that sends the same event twice is the very defect `times: once` is
for, and it would be hidden.

**To measure**: whether a known tag repeats a failed request. It is not needed for the decision, and no test loads a third
party's tag: the demo store's own tag repeats on failure.

## 16. Two accounts

**Decision**: The parser names the receiving account of a request when its format has one (GA4 `tid`, the pixel id of others).
`times` is judged for each account, and the worst decides. The account is held in memory for counting and never written: the
report has the number of accounts only.

**Rejected**: judging only the first account (it hides a duplicate in the second).

## 17. An example that works

**Decision**: The pack defines `product.price`, a money element on the product page, with its guards and an explorer hint, so
the documented example holds. A test loads every example in the documents against the shipped pack. A message about an unknown
element lists the closest elements of the pack.

**Rejected**: changing the example only. Comparing an event's value with the price shown is the check the plan is most useful
for.

## 18. Which page next

**Decision**: The queue keeps the order found, within three groups: kinds with no page yet and an address that looks like one;
addresses that tell nothing; kinds already found. Within the group that tells nothing, address shapes not opened before go
first. The order is a pure function of the links found, so two explorations of an unchanged store open the same pages.

**Rejected**: a larger budget (slower for everyone, and still first come, first served).

## 19. What must follow: chains

**Decision**: The plan names a **chain**: a first event, the later ones, what is followed, and the details that each must carry. No event
or field is built in, so a banner, a coupon or a campaign is a chain like the search. Each link
is judged by itself. The store's tags do the carrying; Meyar only checks it.

**Why**: Google's pages, read on 2026-12-13, show `item_list_id` on the list, the click and the order, and speak of connecting "to
the original list as being responsible for a later purchase" (Ecommerce scopes). None states the rule by which GA4 would do it
alone, or that it needs no repeating. An event that carries the details itself is right under any rule, and is all that a check
in the browser can see.

**For the guide**: `view_search_results` with `search_term`; `select_item` with `item_list_id` and `index`; the same fields on the same
product in `add_to_cart` and `purchase`. The place to keep them is the cart line and the order, not the browser, which may lose
them at the payment page. Up to 27 custom fields may be sent for each product, and a standard property registers 10 as
item-scoped dimensions. Contact details typed into a search are removed first.

**Rejected**: a fixed rule in the pack (the fields and events are the project's choice); judging the whole chain as one check (it
would not say which event lost the field).

**Measured on 2026-12-13**, with Google's own `gtag.js` on a local page, a made-up property and every request held back: a custom
field of a product is a pair, its name under `k` and its value under `v`, counted `0` to `9` and then `A` to `Q`, which makes the 27 that
Google allows. A `~` inside a value is doubled. Promotion fields have codes of their own.

```text
pr1=idSKU1~nmOne~pr57.5~qt1~lisearch_results~lnSearch results~lp2~piP1~pnPromo~cnC~csS~k0search_term~v0coffee~~beans~k1origin_kind~v1search
```

(`pi` promotion_id, `pn` promotion_name, `cn` creative_name, `cs` creative_slot.) Events sent close together share one request, a line
each in the body. `transaction_id` and `coupon` of an order are `ep.` fields of the event.

**A defect found on the way**: the parser of 0.3.3 splits at every `~`, so a product name that holds one is cut, and its rest is read as
another field. It also keeps `kA` and later as fields of that name. Both are put right with the custom fields (T077).

## 20. General steps instead of one for each scenario

**Decision**: `open_item` takes the list as an argument, `choose` the control, and `press` any control the project named. The first
draft of this story had a verb `open_result` for the search alone; the owner pointed out the same day that the search is an example.

**Why `open_item` presses**: opening the product by its address, as journeys do today, sends no click event, so no chain could start.

**Why named steps stay beside `press`**: a coupon, a quantity and a removal act near the checkout, where `press` is closed. Their word
lists say what the control must be. `press` only knows what it must not be, which is enough for a tab or a favourite and not
enough beside a one-click order button.

**Rejected**:
- *A verb for each scenario.* The list never ends, and each needs a release.
- *Steps in free text that a model carries out during the run.* Principle IV, and no two runs would be the same.
- *Recording a developer's clicks.* It ties the journey to today's page and would keep what was typed. It could come later as a way
  to write a draft.
- *Choosing an item by name.* Results and recommendations change with the stock, and a place in the list does not.
- *Conditions and loops in a journey.* Two journeys say the same and each has one clear result.

## 21. The order

**Decision**: Meyar walks the approved journey to the payment step and hands the window over; the person places the order, and Meyar
only records. The ability to act ends for good, and the network of that one window stays open (section 24).

**Changed on 2026-12-13**: the first draft had the person walk all of it, because a session in which Meyar can never press is simpler
to prove. The owner asked what Meyar then adds, and was right: the person would repeat by hand what a run already does. The price is
one more thing to prove, the order of the two steps of the handover (W-S1, W-S9).

**Rejected**:
- *Reading the order's event from the confirmation page opened again.* Many stores send it once for each order, or show the page
  once.
- *Trusting DebugView alone.* It shows the event. It does not compare it with the click and the cart.

**The person's word**: Meyar cannot tell an order without an event from an order not placed. So it asks, and marks the answer as
theirs. A page in the map for the confirmation was rejected: it would need a map entry on a page no run can check.

## 22. Elements a pack cannot know

**Decision**: `meyar-rules/elements.yaml`, beside the project's own rules, with ids under `own.`. Today an entry of the map that the
pack does not define only marks its page, and is never read or pressed.

**Why there**: rules of the project already live in that folder, and a rule needs elements to read. A value before and after a step is
already comparable in a rule when the two pages have two names, as the rule on Arabic spelling does with two results pages, so
no new kind of check is needed.

**Rejected**: allowing undefined ids in the map (a typing mistake would become an element); asking every project to write a pack.

## 23. Orders Meyar places itself

**Decision**: Three cases (contracts/orders.md): a sandbox that proves itself, a handover, and a live store within limits that the store
enforces too.

**Why proof and not a setting**: until now the answer was "never", since the same code and map would one wrong entry later meet a real
store. A setting does not change that, as an agent writes the files. A mark on the store's own pages does: the live store does not have
it. The gateway's test key is a second proof that nobody on the project's side can write by mistake.

**The live store is not looked at** (the owner, 2026-12-13). The plan had one read of its home page before a sandbox order, to find a mark that
went live. The mark is made for one host instead, so a copy proves nothing elsewhere and no third site is opened.

**Why only published test cards**: on a live gateway they are refused, so even with every other guard broken no money moves. Moyasar's
documents say that in test mode any other card fails; Tap publishes its own list (both read on 2026-12-13). HyperPay's pages could
not be read that day, and Stripe's only in part.

**Why store credit on a live store**: Meyar's own limit depends on reading the total rightly. A balance does not. Cards ask a person for a
code, and cash on delivery has no ceiling and may ship.

**Rejected**:
- *A saved card with a limit.* The limit would be Meyar's alone.
- *Cancelling the order automatically.* Another press on a live store, each store does it differently, and a failed one would be hidden.
  The open list keeps it in sight.
- *Permission in the profile.* An agent can write it.
- *Live orders from CI.* The permission is a person's, on one machine.

**Evidence of test mode**, read in the gateways' own documents and measured on a local page on 2026-12-13 (T106):

| Gateway | In the page | Card fields | Test cards | For Meyar |
|---|---|---|---|---|
| Moyasar (form 1.14.0) | `publishable_api_key` in the page's script, `pk_test_` or `pk_live_`; the form refuses a key of another shape | In the store's own page, no frame (measured): `cc-number`, `cc-exp`, `cc-csc` | Published, declined ones too; "any card that is not listed below will result in a failed payment" | May be automated |
| Tap (card form 1.0.2) | `publicKey` in the page's script, and in the address of its frame (measured) | In a frame, `https://sdk.tap.company/v2/card/index.html` (measured): `cc-number`, `cc-exp`, `cc-csc` | Published, with the cards that need no 3-D Secure; the result follows the expiry date | May be automated |
| Paymob | A key for each mode; its public skill shows `pk_test_...`, and its documents do not give the form of the key | In a frame on Paymob's host, `ksa.checkout.paymob.com` for Saudi Arabia (read in its script 1.2.10). Not measured: the form needs a secret made by the store's server | Published, three that succeed, none that is declined | Handover |
| HyperPay | Its documents answered 503 on two tries. Other sites name a test host, and they are not its own | Not known | Not read from its own documents | Handover |

Sources: `docs.moyasar.com` (test cards; test and live environments), `developers.tap.company/reference/testing-cards` (changed 2026-10-28) and
`/docs/card-sdk-web-v2`, `developers.paymob.com/paymob-docs/need-help/setup-guides/test-credentials` (changed 2026-06-01) and `/checkout-experiences/pixel-embedded`. The measurement
loaded each form with a test key that the gateway prints in its own documents; nothing was paid or sent.

The key is read from the page's script or the gateway's frame and from the requests to the gateway, and all that are seen must agree. A live key anywhere refuses. The key
itself is not written down. Tap's frame has a second, hidden number field with no `cc-number`, so a field is found by its `autocomplete`, and one that is not alone is refused.

**3-D Secure in a sandbox**: both send the shopper away from the store to it. For an order by Meyar the gateway's host is the one
checkout site the developer may name, and cards published as needing no 3-D Secure are tried first.

**Apple Pay** is left out of the examples: Apple says that other browsers than Safari finish it on an iPhone, by scanning a code, without
naming them, and nothing was tried.

## 24. What happens to the network at the payment step

**The problem, found in the code**: when payment options appear, the phase becomes `payment-latched` and the request filter closes the
network. Neither can be undone, on purpose. Closing it for a moment and opening it again would also break the payment page: its first
requests were refused, and a page that was reached by sending a form, as the demo store's is, cannot be loaded again safely.

**Decision**: The phase stays exactly as it is and remains the proof that Meyar cannot act: the gate refuses every action in it, and it
never goes back. What changes is the network half. A session is created with what follows at the payment step: `close`, the default and
the only value a run, the explorer and `map check` can ask for; or `keep`, which only `watch/` and `orders/` can. With `keep` nothing is
refused at that moment, so nothing has to be opened again.

**Tried on the demo store on 2026-12-13**, with a patch that was then removed:

| | Phase | The gate, asked for a harmless press | Going back to an earlier phase | A stand-in orders with cash on delivery |
|---|---|---|---|---|
| `close` (0.3.3) | `payment-latched` | refused | refused | 0 orders |
| `keep` | `payment-latched` | refused | refused | 1 order |

**For an order by Meyar** the gate stays shut too. `orders/place.ts` holds the one press and its checks, and nothing else can call it.

**Rejected**: opening the network again and loading the page anew (above); a new window with the old one's cookies (it loses what the
page keeps in memory and in the session's storage); a phase after `payment-latched` (every check that asks for that phase would need
to be right about the new one).

## 25. A card payment leaves the store

**Found on 2026-12-13**: Moyasar and Tap redirect the shopper to 3-D Secure, and with a real card that page is the bank's. Principle II
lets the tool visit the store and one checkout site that the developer names. A bank's host is not known beforehand, so a card paid by
a person after a handover would be stopped there.

**Decision (gate G6, approved by the owner on 2026-12-13)**: after a handover the person's payment may go on to the gateway's and the bank's pages, in that
window only. Meyar reads, keeps and photographs nothing there. Pop-up windows stay refused, and are named in the report.

**Rejected**: asking the developer to list the banks' hosts (nobody knows them); allowing it in a run (Meyar itself would be on a bank's
page).

## 26. Comparing a page with an earlier one

**Found in the code**: the values that rules read are gathered over all journeys, and the first journey to read an element supplies it. A
rule on "the total after the coupon is lower" could so compare the cart of one journey with that of another.

**Decision**: A rule whose elements are on more than one page is decided for each journey that reached all of them, from that journey's
own values, as the tracking plan already does. The worst result counts, and the report names the journey. A rule on one page stays
as it is. An element has one page in the map, so the total before and the total after are two elements of the project.

**Check**: the one pack rule that reads two pages (`search.spelling`) gives the same result on the demo store as before.

## 27. The permission and the list of orders

**Decision**: The signed state of research mode moves to `approval/signed-state.ts` with no change in behaviour, and both use it: a record
in the user's own configuration folder, signed with a key beside it, void when edited or lapsed. The list of orders is kept there too,
each line signed, with a lock file, so that two runs at once count one after the other. An order is counted before it is pressed.

**Rejected**: a file in the project (an agent or a colleague's copy could edit it); a service (nothing of Meyar's leaves the machine).
