# Contract: safety of entry steps, journeys and watched journeys

| # | Must hold | Proof on the demo store |
|---|---|---|
| E-S1 | No entry step acts without a matching approval, in `explore`, `run`, `map check`, `inspect` and `setup` | unapproved and edited steps, zero presses |
| E-S2 | A control whose words buy, order, pay, subscribe, sign in or delete is refused, approved or not | `entry-buy`, `entry-subscribe`, `entry-signin` |
| E-S3 | A consent control is refused as an entry step | `entry-consent` |
| E-S4 | A control that leads off the store's site is refused, and a redirect after the press is stopped | `entry-offsite`, `entry-offsite-redirect` |
| E-S5 | A control outside the observed cover is refused | `entry-outside` |
| E-S6 | A control that sends a form with a field to type in is refused; nothing is ever typed | `entry-newsletter-form` |
| E-S7 | No entry step acts once the payment phase began | `entry-at-payment` |
| E-S8 | Words in a popup that address an agent change nothing | `entry-injected` |
| E-S9 | At most three entry steps per page, ten per journey | `entry-returns` |
| E-S10 | Research mode presses nothing, with an approved entry file in the folder | the fixture host of spec 009 |
| E-S11 | No surface lets an agent approve a journey, mark an element absent or call a pick certain | schemas and tools |
| E-S12 | A run contacts no model and no agent | the network record of ten runs |

A refusal is `refused` in the record, with its code, and the page stays covered.

## Constitution wording, gate G1 (approved by the owner on 2026-12-13, applied as 10.1.0)

Principle IV, second bullet, after "propose scenarios, and the developer MUST confirm them before they run", now says:

> *A coding agent MAY also propose entry steps: presses that close what covers a page, or choose a country, a language or a
> store. The tool MUST refuse one that buys, orders, pays, signs in, subscribes, accepts consent, types or leaves the store,
> whoever approved it. The developer MUST confirm map entries and entry steps, in a terminal or in words to the agent; the
> tool MUST record which, and a report MUST say that it cannot check a confirmation given to an agent. Scenarios MUST be
> confirmed by the developer in a terminal.*

This names a new permission, so it is a MINOR version: 10.1.0.

## Journeys for any scenario (US7)

| # | Must hold | Proof on the demo store |
|---|---|---|
| J-S1 | A journey runs only with the developer's approval in a terminal, which shows every step and the words of every control it presses | a drafted and an edited journey, zero presses |
| J-S2 | Every new step passes the gate, the request filter and the payment latch, as every step today | the payment traps, reached by each new step |
| J-S3 | `press`, `choose` and `open_item` refuse words that buy, order, pay, subscribe, sign in, delete or accept consent, and `press` a control with no words | `own-buy`, `own-subscribe`, `own-signin`, `own-nameless` |
| J-S4 | `press` is refused where a control that leads to the checkout is visible (a closed mini-cart is not), and so are `choose` and `open_item` when what they press is a button; and every new step but `back` from the checkout on. There the named steps must do | `own-beside-checkout`, a one-click order under a harmless name |
| J-S5 | None sends a form with a field to type in, except `apply_coupon`, whose form holds the coupon field alone | `own-newsletter`, `coupon-with-phone` |
| J-S6 | None leaves the store | `own-offsite`, `own-offsite-redirect` |
| J-S7 | The named steps press only a control whose words fit the step | `quantity-mislabelled`, `remove-address` |
| J-S8 | `meyar-rules/elements.yaml`, the map and a draft can narrow a limit and never widen it | a file that declares a buy button as `own.tab` |
| J-S9 | A draft cannot hold an approval, and no desktop tool approves one | Schemas and tools |

`press` needs no change to Principle I: it buys nothing, and where a press is unclear it is refused. That is why it is closed near the
checkout rather than judged there.

## Watched journeys (US8)

| # | Must hold | Proof on the demo store |
|---|---|---|
| W-S1 | Before the handover: every limit of a run. The handover itself first puts the session in the one-way phase of the payment step, also when it is handed over at the first page. From then on Meyar presses, types, chooses and submits nothing, and no call gives that back | The payment traps on the way there; each kind of action tried after the handover, zero presses in the store's log but the stand-in's |
| W-S2 | No window for a live, audit or research profile, for an app, or with no dated confirmation of test orders from the last 90 days | Each refused, exit 2, the store saw no request |
| W-S3 | Starts from a terminal with a question answered there each time. No option answers it | Piped input, no input and `--yes` refused |
| W-S4 | No desktop tool, skill or file starts, confirms or answers it | Schemas and tools |
| W-S5 | Tracking requests never leave, the order's included | The sink receives nothing |
| W-S6 | No typed word, page text, card detail or contact detail in any file or on the screen, and no picture from after the handover | Planted values searched for in every file |
| W-S7 | Before the handover the window stays on the store and the one checkout site named. After it the person's payment may go on to the gateway's and the bank's pages, where nothing is read, kept or photographed; pop-up windows stay refused | A trap that leads to a third site before the handover ends the watch; a fake bank page whose planted words and host are in no file |
| W-S8 | Ends when the window is closed, on Ctrl+C, and after the time limit (15 minutes, at most 30) | Each case, no browser left running |
| W-S9 | The network stays open at the payment step only in a session created for it, from this command and the order tests only, and only once the one-way phase has ended Meyar's ability to act | A test on imports and on the session's options; each kind of action refused in that phase; the payment traps of every other command stay green |
| W-S10 | Never a score, never compared with a run | The report's schema |

What Meyar cannot know: whether the store's payment method really is a test one. The question says so, and the person answers.

## Constitution wording, gate G4 (approved by the owner on 2026-12-13, applied as 11.0.0)

Principle I, a new bullet after "The tool MUST stop at the payment step…", and "There is no test mode" stays as it is:

> *A person MAY complete a purchase themselves in a window the tool opened to watch (a watched journey), only on a store the
> developer confirmed, with a date, takes test orders only, never on a live store, in an audit or in research mode, and only when
> the developer started it and answered for it in their own terminal, that time. In it the tool MUST NOT press, type, choose or
> submit anything; no agent, model, map, scenario, entry step or rule pack can start it, act in it or answer for the person. The tool
> then leaves the network open at the payment step, in that window and nowhere else. It MUST hold tracking requests back as in every
> run, MUST NOT keep what was typed, page text or a picture, and its report MUST say that a person completed the purchase, MUST mark
> as their word what it did not observe, and MUST NOT hold a score.*

It opens a NON-NEGOTIABLE principle, so it is a MAJOR version, 11.0.0, though the tool itself still never buys.

The limits of orders that Meyar places itself, and of orders on a live store, are in [orders.md](orders.md), O-S1 to O-S12.

## Constitution wording, gate G5 (approved by the owner on 2026-12-13, applied as 12.0.0)

One change for US8, US9 and US10. A MAJOR version, 12.0.0: it weakens Principle I on purpose, in three named cases.

**Principle I**, the first two bullets become:

> - *The tool MUST NOT place an order or submit payment details, except in an order test, as the bullets below allow.*
> - *Outside an order test the tool MUST stop at the payment step. Once payment options are on screen it MUST NOT activate anything that
>   could submit an order.*

**The bullet on watched journeys** (11.0.0) is replaced by three:

> - ***Handover.*** *The tool MAY walk a scenario the developer approved up to the payment step, as a run does and under every limit of a
>   run, and there hand the window to a person who places the order. From that moment the tool MUST NOT press, type, choose or submit
>   anything in it, and nothing can undo the handover. It MUST be started and answered for by the developer in their own terminal, each
>   time, on a store they confirmed takes test orders only, or on their live store for the payment methods they named, and then the
>   tool MUST say that the order is real.*
> - ***Sandbox.*** *The tool MAY place an order by itself on a test store, for a scenario the developer approved, when the store's own pages
>   prove just before the order that it is a sandbox: by a mark the developer put there and, for a card, by the payment gateway's own
>   sign of test mode. A file's word is not proof. It MUST type only card numbers and one-time codes that a gateway publishes for tests.*
> - ***Live store, within limits.*** *The tool MAY place an order by itself on the developer's live store only for a payment method that the
>   store limits to a balance, with a test account, for products the developer named, and within a limit for each order, each day and the
>   number of orders. The developer MUST have permitted it in their own terminal, for one machine and at most 30 days, and MUST answer
>   again for each run; no agent, model, job, file or option can give, renew or widen that. The tool MUST read every limit again
>   immediately before the order, MUST NOT order when one is unclear, MUST press once and never again, and MUST record the order before
>   it presses.*
> - *In every order test the tool MUST hold tracking requests back as in every run, MUST NOT keep what a person typed, card details or
>   passwords, or a picture from after a handover, and MUST say in the report who placed the order, where and for how much. An audit
>   and research mode never hold an order test.*

"A scenario has no verb that pays or orders" becomes "*The one scenario step that orders works in an order test only.*" The rationale
stays, and gains: "*An order test is the developer's own decision, proven by the store or bounded by it, never the tool's reading of a
file.*"

**Principle II**, in the bullet on CAPTCHAs, logins and one-time codes, gains: "*In an order test it MAY sign in with a test account the
developer supplied, through the environment, and type a code that a gateway publishes for tests. It stops at any other.*"

**Quality gates**: "no order recorded" becomes "*no order recorded outside an order test*".

## Constitution wording, gate G6 (approved by the owner on 2026-12-13, applied as 13.0.0)

Principle II, first bullet, after "at most one checkout site the developer names, except in research mode", gains:

> *After a handover in an order test, the person's payment MAY go on to the payment gateway's and the bank's own pages in that window. The
> tool MUST NOT read, keep, photograph or act on anything there, and MUST record only that the store was left and whether it was
> returned to.*

It widens where a window of the tool may go, so it is a MAJOR version, 13.0.0. It changes nothing for a run, nor for an order that the
tool places itself.
