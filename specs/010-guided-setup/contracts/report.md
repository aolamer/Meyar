# Contract: report

Additions to `report.json` (a minor version of its schema), `report.html` in both languages, and the terminal summary.

- `choice`: kind, areas, scenarios, rules, source. For a part: the word "partial" and the choice beside every score, in the
  title and in the JUnit suite name.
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
coupon code is not shown. A journey with nothing to judge says "nothing was checked" and is outside the score.

**Chains (US7).** Each link is a result of its own, `tracking.<chain>.<event>`, with `chain`: the chain's id, the link's place and, on
a fail, the field's name. Never a value. The terminal and the HTML report show a chain as one line of links. The prompt for a
failed link says which event lost which field, and that a mark kept only in the browser is often lost at the payment page.

**Watched journeys (US8).** A report of its own, `watched.json` and `watched.html` in `meyar-watched/`, which ignores itself in git.
It holds when it was made, how it ended (`completed`, `closed`, `time_limit`, `left_site`), `order_completed_by_word` (`yes`, `no`,
`not_answered`), the results of the plan's events and chains, and this sentence in both languages: "A person completed this
journey. Meyar only watched." No score, no comparison, no picture.
