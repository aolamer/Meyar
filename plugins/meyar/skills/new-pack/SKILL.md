---
name: new-pack
description: "Add a rule, a scenario or a whole country pack to Meyar as YAML files, with no engine change, and prove it with meyar pack check and a planted bug."
license: MIT
compatibility: Needs Node 22.12 or later. Writing a pack needs no browser; proving a rule against a store does.
metadata:
  meyar-version: "0.3.3"
---

# Add a rule, a scenario or a pack to Meyar

A Meyar pack is a folder of YAML files. A rule is one file. Adding a rule, a scenario or a country needs
**no change to the engine**: if you find yourself wanting one, stop and say what the rule needs that the
YAML cannot say (a new kind of element or reading is engine work, and the maintainers decide it).

## Ground rules

1. **A rule describes a fact a store can be wrong about; it never prescribes code.** There is no `fix` field.
2. **A legal claim needs a source.** A rule with `legal: true` must have `source:` a plain https address
   of the law or the regulator's guidance. Never write one from memory, never paraphrase a duty you
   have not read, and say in the pull request that a person who knows the law must review it.
3. **Arabic wording is checked by a native reader.** Write both `ar` and `en` for every title. Say which
   one you wrote first and ask for the other to be reviewed.
4. **A rule that needs a model to decide is not a Meyar rule.** Everything is code: numbers, words, counts,
   order, direction, presence. If it needs judgment, it waits for the judgment layer, which does not exist.
5. **A rule is not done until a planted bug fails it and the clean store passes it** (step 6). Rules with
   no way to fail are not shipped.
6. **Never include a real store's data, a real person's phone or address, or a secret** in a pack, an
   example, a test or a pull request.
7. The developer starts the AI layer themselves; there is no command or tool for an agent to run it, and an agent that wants it run says so in words.
8. **Tracking events are not in a rule pack.** Each project plans its own events in `meyar.tracking.yaml`, which
   is described in `docs/tracking.md` in the Meyar repository. A pack's `tracking.yaml` only describes the
   platforms' requests: where they are sent, and the names that identify a shopper. Do not put events in it.

## Running Meyar

Use `meyar` on the PATH or `npx --yes @aolamer/meyar@0.3.3`; from a checkout, `node packages/checks/dist/cli/main.js`
after `npm run build`. `meyar pack check <folder|id>` checks a pack's files with no store and no browser.

## Steps

1. **Read a real pack first.** `packs/sa-commerce/` in the repository, or `meyar pack check sa-commerce
   --json` for the list of elements and rules. Copy the shape of the nearest rule; do not invent a new one.
2. **Decide the group and the id.** Rule ids are `group.name` in lower case (`checkout.vat`,
   `trust.returns`). The file is `rules/<id>.yaml`, one rule per file, named after the rule.
3. **Define the elements** the rule reads in `elements.yaml` (type, the words it must carry, whether it
   matches many nodes). Reuse an element that exists. See `references/pack-format.md`.
4. **Write the rule** in `rules/<id>.yaml`: `needs`, `measure`, `expect`, `severity`, `applies_to`. See
   `references/pack-format.md`, including the expression language. A rule that should also run on an Android app
   lists `platforms: [web, android]` under `applies_to`; a rule with no platform list is for the web only.
5. **Run `meyar pack check <folder>`** after each file. It names the file, the rule and the line of
   anything wrong. Fix what it says; do not work round it.
6. **Prove it** (in the Meyar repository): add the planted bug to the demo store, a row in
   `specs/002-qa-toolkit/contracts/demo-store.md`, and a case in `tests/e2e/rule-groups.test.ts` that fails the
   rule on the bug (with the value it measures) and passes it on the clean store. A pack outside the
   repository proves a rule against a store or a fixture page you control and says so in its README.
7. **A scenario** (a journey a rule needs) goes in `scenarios/<id>.yaml` with the verbs `open`, `search`,
   `sort`, `add_to_cart`, `checkout`, `fill_contact`. No verb pays or places an order; there is none to add.
   A scenario is a template: the developer's own pages fill its `{slots}`, and the developer approves it.
8. **A country pack** is a new folder under `packs/` with its own `pack.yaml` (countries, currency,
   constants such as a tax rate), `elements.yaml`, `rules/` and `scenarios/`. Do not copy Saudi rules
   into it unless the same law applies; each rule states its own source.

## Finish

Say what you added, which file holds each rule, what the planted bug measures, what the owner must review
(legal sources, Arabic wording), and run `meyar pack check` one last time and show its output.
