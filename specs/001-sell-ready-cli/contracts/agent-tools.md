# Contract: what the navigator may ask for, and what the gate allows

All tools are strict. Each result returns a fresh, redacted page snapshot or a refusal with its reason.

| Tool | Input | Notes |
|---|---|---|
| `click` | `ref`, `intent` | |
| `type` | `ref`, `value` | free text only in search fields; elsewhere a placeholder such as `{{phone}}`, which code fills |
| `select` | `ref`, `option` | |
| `back` | none | |
| `look` | `reason` | masked screenshot |
| `report` | `kind`, `refs` | points code at elements: amounts, sort control, policy link, and so on |
| `finish` | `outcome`, `reason` | `done` or a blocked reason |

There is no tool for opening a URL, running script, pressing arbitrary keys or paying.

## Gate rules

Applied to the live element, using its role, accessible name, type, form and target.

| Phase | Allowed | Refused |
|---|---|---|
| all | | order, pay and "buy now" wording (Arabic and English); express wallet and instalment buttons; off-site targets |
| browse | links, search, filters, sort, add to cart | other form submissions that carry personal data |
| cart | quantity, remove, proceed to checkout | |
| checkout | fields (with placeholders), radios, checkboxes, selects, and submit buttons whose wording is a known "continue" or "next" | every other submit button, unnamed buttons, the Enter key |
| payment-latched | `look`, `report`, `finish` | every action |

- A refusal is final for that element in that run.
- Without supplied contact details, a form that asks for phone or email is not filled or submitted
  (`needs_contact_details`).
- The pay action of test mode is not a tool. Code performs it once, only after it has selected the
  card method, filled the test card, confirmed the selection and recorded the attempt.

## Redaction

Supplied phone (all written forms), email, name and address are replaced by placeholders in every
snapshot, and the matching elements are masked in every screenshot. No snapshot or screenshot is
sent to the model while test card fields are filled.
