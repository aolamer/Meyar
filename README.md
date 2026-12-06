# Meyar · معيار

**Deterministic QA checks for web projects built with AI coding tools, starting with Saudi e-commerce.**

معيار أداة مفتوحة المصدر تفحص متجرك الإلكتروني بقواعد ثابتة، لا بحكم نموذج لغوي: ضريبة القيمة المضافة، والمجاميع،
ومدى، وتخطيط الصفحة العربية، والبحث، ونماذج إتمام الشراء. تقرأ الصفحات كما يفعل المتسوّق، ولا تدفع ولا تُنشئ طلبًا أبدًا.

An AI coding tool can build a store in an afternoon and get the VAT wrong. Meyar opens the store the way a
shopper does, measures what it shows, and applies fixed, open rules to the measurements. **No model decides
a result**: the same store gives the same answers every time, and you can read the rule that failed.
Meyar never fixes your code; it tells you what it measured and what it expected, and your coding agent does the
fixing.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/how-it-works-still.svg">
    <img src="docs/media/how-it-works.svg" width="830" alt="Meyar in thirty seconds: set up the project, map where the VAT line is, approve the journeys, run it. checkout.vat fails because the page shows 12.45 SAR where 10.83 SAR was expected. The coding agent fixes it, and the second run scores 100.">
  </picture>
</p>

> **Status: 0.1.0, not yet published to npm.** Everything below runs from a checkout of this repository. The
> commands that say `meyar` become `npx meyar@0.1.0` once it is published.

## Try it on the demo store

The repository holds a small Arabic store with bugs you can switch on, which is also how the rules are tested.

```bash
npm install
npx playwright install chromium       # the browser Meyar drives, once
npm run build

# Terminal 1: a store whose VAT is wrong. No bug switched on gives a clean store.
npm run demo -- --bugs wrong-vat --port 4155

# Terminal 2: a scratch folder inside the checkout (git ignores it) with the demo store's profile and map.
mkdir scratch && cd scratch
cp ../fixtures/demo-store/meyar.config.yaml ../fixtures/demo-store/meyar.map.json .
npx meyar scenarios propose --pack sa-commerce       # which journeys Meyar could walk
npx meyar scenarios approve --from meyar.scenarios.proposed.yaml --yes
npx meyar run http://127.0.0.1:4155 --pack sa-commerce --report-dir meyar-report
```

```
FAIL            checkout.vat [blocker]  VAT is 15% and equals the total × 15 ÷ 115
                measured 12.45 SAR, expected 10.83 SAR (within 0.05)
...
13 passed, 1 failed, 1 not applicable, 0 could not test, 0 map stale · score 91
```

`meyar-report/report.html` opens offline, in Arabic or English, with a prompt you can copy to your coding
agent for each finding. `report.json` and `report.junit.xml` are there for scripts and CI. Exit code 1 means a
rule failed, 0 that none did, 2 that Meyar could not start.

## On your own project

Meyar needs three things about your store, none of which it guesses:

1. **A profile**, `meyar.config.yaml`, from `meyar init`: countries, stage, languages, payment methods, and
   whether you are VAT-registered. It asks at most eight questions, and detects most answers from your code.
2. **A store map**, `meyar.map.json`: for each thing a rule reads (the VAT line, the total, the add-to-cart
   button) where it is on your pages. `meyar inspect <page>` outlines a page to build it from, and
   `meyar map check` photographs every mapped element with an outline round it, so a wrong entry is seen
   before it is trusted. A mapped element that matches nothing, or the wrong kind of thing, gives
   **map stale**, never a pass.
3. **Approved journeys**, `meyar.scenarios.yaml`: the pages a run walks (open a product, add it to the cart,
   go to checkout). Meyar proposes them from the pack and your map; **you** approve them, and a journey you
   changed after approving is not run until you approve it again.

Building the map by hand is slow. That is what the agent surfaces are for.

| You use                        | Install                                                                     | What it does                                             |
| ------------------------------ | --------------------------------------------------------------------------- | -------------------------------------------------------- |
| **Claude Code**                | `/plugin marketplace add <owner>/meyar`, then `/plugin install meyar@meyar` | skills `/meyar:check` and `/meyar:new-pack`              |
| **Codex, OpenCode, agy**       | `npx meyar skill install` in your project                                   | the same skills, in `.agents/skills/`                    |
| **Claude Desktop**             | `npm run mcpb`, then install `meyar.mcpb`                                   | Claude drives Meyar through nine tools, on your computer |
| **Claude on the web, ChatGPT** | `npx meyar skill instructions claude-project` or `chatgpt`                  | paste mode: you run Meyar, the chat helps read it        |

Details, and what each surface will not do, are in [`agents/README.md`](agents/README.md). In every one of
them the agent maps and explains; **code decides every result**, and approving journeys stays yours.

## How a result is decided

Each rule says what to measure, on which element, and what it should be, and the engine does the rest. A rule
ends in one of five results:

| Result         | Meaning                                                                                                           |
| -------------- | ----------------------------------------------------------------------------------------------------------------- |
| pass           | measured, and it meets the expectation                                                                            |
| fail           | measured, and it does not: a finding, with the value and what was expected                                        |
| not applicable | the rule does not apply to this project's profile                                                                 |
| could not test | the page or journey did not give a reading (a step did not reach its page, a wall, a value you have not supplied) |
| map stale      | the map no longer points at what the rule needs                                                                   |

The score is the weight of what passed over what passed or failed (a blocker weighs 3, advice 1). The two
results that are not findings about your store are shown beside it as coverage, and never as failures.

## The rules so far

The `sa-commerce` pack holds fifteen rules, each proven against a planted bug in the demo store:

- **VAT and totals:** `checkout.vat`, `checkout.vat-shown`, `checkout.prices-include-vat`, `checkout.totals`
- **Checkout forms:** `checkout.phone`, `checkout.building-number`, `checkout.postal-code`,
  `checkout.additional-number`
- **Payments:** `payments.mada`
- **Trust:** `trust.returns`
- **Search and catalogue:** `search.spelling`, `catalogue.sort`
- **Arabic layout:** `arabic.direction`, `arabic.overflow`, `arabic.clipped`

More are wanted: the rest of the trust, catalogue and payment groups, and packs for other countries. A rule is
one YAML file and needs no engine change; see [`docs/rule-guide.md`](docs/rule-guide.md).

## What Meyar will not do

- **Pay or place an order.** No verb exists that does, no field takes a card number or a password, and the
  demo store's tests prove nothing was ordered. Contact details for checkout fields are the ones you put in
  your own config; Meyar never makes one up and never submits the form.
- **Leave the store.** Every request is checked against the store's own site, redirects included.
- **Touch your code.** It reads pages and writes only its map proposals, approvals and reports.
- **Follow instructions on a page.** Page text is data. It is labelled as such wherever an agent reads it,
  and prompts in reports are built from rule wording and numbers, never from page text.
- **Give legal advice.** Rules that rest on a legal duty cite their source; Meyar is not a lawyer.

Scan only a store you own or have permission to test.

## Contributing

Rules, scenarios and country packs are the contributions that matter most, and they need no engine change.
See [CONTRIBUTING.md](CONTRIBUTING.md) ([بالعربية](CONTRIBUTING.ar.md)) and
[`docs/rule-guide.md`](docs/rule-guide.md). The ground rules every change is held to are in
[`.specify/memory/constitution.md`](.specify/memory/constitution.md).

## Not built yet

`meyar run --static` (a run with no browser at all); the verbs `open_result`, `open_cart`, `set_quantity` and
`switch_language`; a remote server for claude.ai connectors and ChatGPT (it needs an access design first, so
that nobody can point it at a store they do not own); the research and monitor modes.

MIT licensed. Arabic wording in rules and reports wants a native reader's review before 1.0.
