# Contract: safety of entry steps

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
