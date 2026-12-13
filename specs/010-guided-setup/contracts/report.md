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
