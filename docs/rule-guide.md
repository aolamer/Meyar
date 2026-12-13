# Writing a rule

A rule is one YAML file. Adding one, or a scenario, or a whole country, changes no engine code: if a
change needs it, the engine is missing something, and that is a separate pull request with its own tests.

The format itself, field by field, is in
[`plugins/meyar/skills/new-pack/references/pack-format.md`](../plugins/meyar/skills/new-pack/references/pack-format.md).
It is the file the `new-pack` skill reads, so it is kept exact; this guide is the order to work in.

## What a rule can say

A rule measures one thing on a page and says what it should be.

- **Measure** a number the engine can read: an amount (`value`), whether something is there (`present`),
  how many (`count`), whether prices rise (`order`), the text direction (`direction`), pixels of sideways
  overflow (`overflow`), blocks of cut-off text (`clipped`), or how many values a field refused (`rejected`).
- **Expect** it to equal something (`within` a tolerance), not equal something, or be at least or at most
  something. What it is compared with can be a number, a pack constant, or a small expression over other
  elements: `checkout.total * rate / (1 + rate)`.
- **Say how much it matters:** `blocker` weighs 3 in the score, `advice` weighs 1, and
  `severity_by_stage` can raise or lower it for a prototype, a store about to launch or a live one.
- **Say whom it applies to:** `applies_to` takes countries, stages, flags the developer declared,
  languages and payment methods. A rule that does not apply is shown as such, never silently dropped.

A rule cannot run code, call a model, or read what the page says. A model's judgement does not belong here;
a rule that cannot be written as a measurement and an expectation is not a Meyar rule.

Tracking events are not rules either. Each project plans its own events in `meyar.tracking.yaml`; see
[the tracking plan](tracking.md). A pack's `tracking.yaml` only describes the platforms' requests: where they are
sent and the names that identify a shopper.

## Steps

1. **Check the elements exist.** Every element a rule reads is declared in `elements.yaml` with its type and
   the words it must carry, so that a wrong entry in a store's map is caught instead of trusted. Add the
   element there if it is new. A `link` is read from the served HTML and is never mapped.
2. **Write `rules/<id>.yaml`.** The id is a group, a dot and a name (`checkout.vat`, `checkout.building-number`),
   and the file is named after it. Give a title in Arabic and in English: a person reads it in the report.
3. **Reach the element.** A rule reads an element on the page a scenario step lands on. If no existing
   scenario in `scenarios/` reaches the page, add a template: steps, the `page` each reads, and the slots it
   needs from the developer's map (`slots`). Scenarios never pay or place an order; there is no verb that
   does, and a new verb is an engine change.
4. **Check the files.** `npx meyar pack check packs/<id>` reads every file of a pack with no store and
   reports the first thing wrong, with its file and line.
5. **Plant the bug.** Every rule is proven on the demo store (`fixtures/demo-store`): a switch breaks the
   one thing the rule checks, and the clean store must pass. Add the bug to `fixtures/demo-store/src/switches.ts` and to the bug
   table in `specs/002-qa-toolkit/contracts/demo-store.md`, and a case to `tests/e2e/rule-groups.test.ts`:
   the planted bug fails this rule with the value it causes, the clean store passes, and nothing was
   ordered or sent off the store.
6. **Run the gate.** `npm run typecheck`, `npm run lint`, `npm test`.

## Choosing severity honestly

- **`blocker`** is for something a shopper or the tax authority would notice: wrong VAT, a total that does
  not add up, a checkout that refuses a valid phone number.
- **`advice`** is for good practice: an order the store could improve. Use `severity_by_stage` to make advice
  a blocker for a store that is live.
- **`legal: true`** needs a `source:` that a reader can open, and, before it ships, the project owner's
  compliance review. Meyar's report says "not legal advice"; a rule must not claim more than its source does.

## Not finding something is not the same as it being absent

A store whose page cannot be read, or an element the map cannot find, gives `could_not_test` or
`map_stale`, never a failure. A rule fails for absence only when the developer confirmed in their map that
the store does not have the element. A rule that measures presence (`as: present`) decides that itself.
Do not write a rule that treats "not found" as "wrong".

## A country pack

Copy `packs/sa-commerce`, then:

- in `pack.yaml` set the `id` (lower-case words and hyphens), `countries` (two-letter codes), `currency`,
  and the `constants` its rules use (a VAT rate, a threshold);
- rewrite `elements.yaml` for that country's wording and its own checkout (its postal code, its phone
  formats), with `label_any` in the languages its shoppers read;
- write rules and scenario templates for what that country's shoppers and regulators care about, each with
  `applies_to.countries`;
- have a native reader of every language you used check the titles and the words in `label_any`. A rule
  that a machine translated and nobody read is a rule that can fail a good store.

The demo store is Saudi. A new country pack needs its own demo store, or a bug switch for what it checks,
before it can say its rules are proven.
