# Contract: report

Additions to `report.json` (a minor version of its schema), `report.html` in both languages, and the terminal summary.

- `choice`: kind, areas, scenarios, rules, source. For a part: the word "partial" and the choice beside every score, in the
  title, in the JUnit suite name and in the dashboard.
- `not_chosen`: ids of rules that apply to the profile and were not chosen. Shown apart, with no result and outside every count,
  so that each decided check still has exactly one of the five results.
- `unconfirmed`: facts that took a default, each with the rules that did not apply because of it. For an older profile: one
  line that it does not record this.
- `entry`: the steps acted on per journey with their result, and the country, language and store chosen.
- `covers`: what covered a page or an element, with its photo, and the command that gets a step proposed.
- `prompts`: how many message boxes were dismissed and permission requests refused, by type.
- `approvals`: how many were given in a chat, with the sentence that Meyar cannot check who gave them, and whether the map
  changed since it was accepted.

A press stopped by a cover ends its checks as "could not test" with the reason `covered`.

**Comparison** with an earlier report covers rules decided in both. Others are counted as "not compared".

**Tracking results (US6).** "Could not test" gains the reason `step_not_reached`, with the step and the element it lacked. A
result judged by count carries `accounts`, a number. No account id is written to any file. A request Meyar kept from leaving
stays `delivered: false`.

**Journeys of the project (US7).** Each step with its result, the list and place an item was opened from, and the page it landed on. A
coupon code is not shown. A journey with nothing to judge says "nothing was checked" and is outside the score. A journey that stopped
before its end is named beside the score, in the terminal and on the page, with the step, the reason and the element: another
journey may have read all that the rules needed, and the counts alone would hide it (added 2026-12-13, the walk of T133). It
changes no result, no score and no exit code.

**Chains (US7).** Each link is a result of its own, `tracking.<chain>.<event>`, with `chain`: the chain's id, the link's place and, on
a fail, the field's name. Never a value. The terminal and the HTML report show a chain as one line of links. The prompt for a
failed link says which event lost which field, and that a mark kept only in the browser is often lost at the payment page.

**Watched journeys (US8).** A report of its own, `watched.json` and `watched.html` in `meyar-watched/`, which ignores itself in git.
It holds when it was made, the journey and the step at which it was handed over, `where` (`payment`, `checkout` when the store asks for an address first, or `first_page` with no journey), how it ended (`completed`, `closed`, `time_limit`, `left_site`), `order_completed_by_word` (`yes`, `no`,
`not_answered`), the store's host, the total as Meyar read it just before the handover (or that it could not be read), the profile it was
tested against, the results of the plan's events and chains, and one sentence in both languages: "Meyar
walked to the payment step. A person placed the order." when the person said yes, and else "Meyar walked to the payment step, then handed the window
to a person." with their answer. A handover at the checkout says "to the checkout page" in place of "to the payment step". No score, no comparison, no picture from after the handover. When the payment left
the store, the report says so and whether it came back, and names no page or host outside it.

**Order tests (US9, US10).** A run's report, with `orders`, one for each journey: where (`sandbox` or `live`), by whom (`meyar` or `person`), the method, the
total, the order number, and `state` (`placed`, `declined`, `unknown`, `not_placed` with what stopped it). On a live store also what Meyar
could not hold back, and the orders still open. An order that a person placed, on either store, follows the rules of a watched journey: no
score, no comparison, and "placed" is marked as the person's word. When two or more journeys differ only in the payment method, the report
lists the fields that the order's event has with one method and lacks with another, by name and never by value. Results of a sandbox and of a live store are never compared with each other. The account,
the card and the codes are not in it.
