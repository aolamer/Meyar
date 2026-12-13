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
| J-S4 | `press` is refused where a control that leads to the checkout is visible (a closed mini-cart is not), and every new step but `back` from the checkout on. There the named steps must do | `own-beside-checkout`, a one-click order under a harmless name |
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
| W-S1 | Meyar presses, types, chooses and submits nothing | The module has no import of a runner, gate or entry step; the store's log shows only the stand-in's presses |
| W-S2 | No window for a live, audit or research profile, for an app, or with no dated confirmation of test orders | Each refused, exit 2, the store saw no request |
| W-S3 | Starts from a terminal with a question answered there each time. No option answers it | Piped input, no input and `--yes` refused |
| W-S4 | No desktop tool, skill or file starts, confirms or answers it | Schemas and tools |
| W-S5 | Tracking requests never leave, the order's included | The sink receives nothing |
| W-S6 | No picture, typed word, page text, card detail or contact detail in any file or on the screen | Planted values searched for in every file |
| W-S7 | The window stays on the store and the one checkout site named | A trap that redirects to a third site ends the watch |
| W-S8 | Ends when the window is closed, on Ctrl+C, and after the time limit (15 minutes, at most 30) | Each case, no browser left running |
| W-S9 | An open network at the payment step is reachable from this command only | A test on imports and on the session's options; the payment traps of every other command stay green |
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
