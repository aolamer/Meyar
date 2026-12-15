# Meyar · معيار

**Deterministic QA checks for Arabic-first web and app projects, a complement to your AI coding tools. The first rule pack covers Saudi e-commerce.**

معيار أداة مفتوحة المصدر تفحص مشاريع الويب والتطبيقات العربية بقواعد ثابتة، لا بحكم نموذج لغوي، وتعمل بجانب أدوات البرمجة بالذكاء الاصطناعي: تخطيط الصفحة العربية، واستدعاءات الصفحة وأخطاء وحدة التحكم، والتتبّع والموافقة على الكوكيز. وتضيف حزمة المتاجر السعودية ضريبة القيمة المضافة، والمجاميع، ومدى، والبحث، ونماذج إتمام الشراء. تقرأ الصفحات كما يقرأها المستخدم، ولا تدفع ولا تُنشئ طلبًا ولا ترسل نموذجًا أبدًا.

An AI coding tool can build a store, a dashboard or an app in an afternoon and get the details wrong: a right-to-left
layout that breaks, a call that fails, a tracking event that never fires, a VAT line that is off. Meyar opens the
project the way a user does, measures what it shows, and applies fixed, open rules to the measurements. **No model decides
a result**: the same project gives the same answers every time, and you can read the rule that failed.
Meyar never fixes your code; it tells you what it measured and what it expected, and your coding agent does the
fixing.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/how-it-works-still.svg">
    <img src="docs/media/how-it-works.svg" width="830" alt="Meyar in thirty seconds: set up the project, map where the VAT line is, approve the journeys, run it. checkout.vat fails because the page shows 12.45 SAR where 10.83 SAR was expected. The coding agent fixes it, and the second run scores 100.">
  </picture>
</p>

> **Status: 0.5.0, published on npm as [`@aolamer/meyar`](https://www.npmjs.com/package/@aolamer/meyar)**, with signed
> provenance; [`CHANGELOG.md`](CHANGELOG.md) says what each version holds. In your own project:
> `npm install --save-dev @aolamer/meyar`, then `npx meyar`, or run it once with `npx @aolamer/meyar@0.5.0`. Type the
> scoped name: the unscoped name `meyar` is not this package. The commands below say `meyar` and run from a checkout of
> this repository, or from a project that has installed it.

## Install

Meyar is on npm as `@aolamer/meyar`. It needs Node 22.12 or later. Pick one way. Each prints its next commands in its
own form, so you can copy them as they are.

```bash
# The whole machine. The command is `meyar`.
npm install -g @aolamer/meyar
meyar init
```

```bash
# One project. The command is `npx meyar`.
npm install --save-dev @aolamer/meyar
npx meyar init
```

```bash
# Once, with no install. The command is the full name and version.
npx --yes @aolamer/meyar@0.5.0 init
```

`meyar init` asks at most a few questions in your terminal and writes `meyar.config.yaml`. The checks open your pages in
Chromium, which you install once: `npx playwright install chromium`.

**Or tell your coding agent "set up Meyar".** With the plugin, its `setup` skill (`/meyar:setup` in Claude Code) asks the
same questions in the chat, finds the elements of your store, and shows you one list to say yes to.
[`docs/setup.md`](docs/setup.md) explains each part.

## Try it on the demo store

The repository holds a small Arabic store with bugs you can switch on, which is also how the rules are tested.

```bash
npm install
npx playwright install chromium       # the browser Meyar drives, once
npm run build
npm rebuild --ignore-scripts           # links the `meyar` command: npm cannot link it before the build has made it

# Terminal 1: a store whose VAT is wrong. No bug switched on gives a clean store.
npm run demo -- --bugs wrong-vat --port 4155

# Terminal 2: a scratch folder inside the checkout (git ignores it) with the demo store's profile and map.
mkdir scratch && cd scratch
cp ../fixtures/demo-store/meyar.config.yaml ../fixtures/demo-store/meyar.map.json .
npx meyar scenarios propose --pack sa-commerce       # which journeys Meyar could walk
npx meyar scenarios approve --from meyar.scenarios.proposed.yaml --yes
npx meyar run http://127.0.0.1:4155 --pack sa-commerce
```

```
FAIL            checkout.vat [blocker]  VAT is 15% and equals the total × 15 ÷ 115
                measured 12.45 SAR, expected 10.83 SAR (within 0.05)
...
13 passed, 1 failed, 1 not applicable, 0 could not test, 0 map stale · score 91
```

Every run writes its report to `meyar-report/` (name another folder with `--report-dir <folder>`, or write none with
`--no-report`). `meyar-report/report.html` opens offline, in Arabic or English, with a prompt you can copy to your coding
agent for each finding. `report.json` and `report.junit.xml` are there for scripts and CI. Exit code 1 means a
rule failed, 0 that none did, 2 that Meyar could not start. The folder holds photos and text taken from your store
(`signals.json`, `report.html`): keep `meyar-report/` out of version control by adding it to your `.gitignore`.

## Choose what to check

A run checks only what you choose. Choose in the command:

- `--area <id>`: one area, such as `checkout`. `meyar run --list` prints the areas and their journeys.
- `--scenario <id>`: one journey. `--rule <id>`: one check. Repeat either one to choose more.
- `--all`: everything.

Without a choice, a run uses the `scope` saved in `meyar.config.yaml`, or asks in a terminal. With neither, it prints the list and checks nothing. The demo's profile saves `scope: all`, so the demo commands above need no choice.

A score marked `partial` covers only what the run chose. The checks it did not choose are listed apart and count in no score.

اختيار ما يُفحص: يفحص معيار ما تختاره فقط. اختر في الأمر: `--area <id>` لمنطقة واحدة مثل `checkout`، و`meyar run --list` يعرض المناطق ورحلاتها. و`--scenario <id>` لرحلة واحدة، و`--rule <id>` لفحص واحد، وكرّر أيًّا منهما لتختار أكثر. و`--all` يفحص كل شيء. بدون اختيار يستعمل معيار الخيار المحفوظ `scope` في `meyar.config.yaml`، أو يسألك في الطرفية؛ وإن لم يوجد أيٌّ منهما يعرض القائمة ولا يفحص شيئًا. ملف المشروع التجريبي يحفظ `scope: all`، فأوامره التجريبية لا تحتاج اختيارًا. النتيجة التي كُتب بجانبها «جزئي» تغطي ما اخترته فقط، والفحوص التي لم تُختر تُذكر منفصلة ولا تدخل في أي نتيجة.

## On your own project

Start with the explorer. `meyar explore` opens your store's own pages, presses nothing, and proposes a store map and
journeys. You read the proposal and accept what is right. The second pass walks the journeys you approve, and proposes
the pages behind them. See [`docs/explore.md`](docs/explore.md).

```bash
npx meyar explore https://your-store.example   # proposes meyar.map.proposed.json and meyar.scenarios.proposed.yaml
npx meyar map accept --all --slots             # writes the proposed map and its slots into meyar.map.json
npx meyar scenarios approve --from meyar.scenarios.proposed.yaml
npx meyar explore https://your-store.example   # walks each approved journey once, and proposes what they reach
npx meyar map accept --all
npx meyar run https://your-store.example --all
```

Meyar needs three things about your store, none of which it guesses:

1. **A profile**, `meyar.config.yaml`, from `meyar init`: countries, stage, languages, payment methods, and
   whether you are VAT-registered. It asks at most nine questions, and detects most answers from your code. The
   ninth is asked only when the project holds an Android or iOS app: which backend a mobile-app run may use
   (`meyar init --apps test` presets it — test, read_only or full; a production run also needs your
   `--confirm-production` flag, each time).
2. **A store map**, `meyar.map.json`: for each thing a rule reads (the VAT line, the total, the add-to-cart
   button) where it is on your pages. `meyar inspect <page>` outlines a page to build it from, and
   `meyar map check` photographs every mapped element with an outline round it, so a wrong entry is seen
   before it is trusted. A mapped element that matches nothing, or the wrong kind of thing, gives
   **map stale**, never a pass.
3. **Approved journeys**, `meyar.scenarios.yaml`: the pages a run walks (open a product, add it to the cart,
   go to checkout). Meyar proposes them from the pack and your map; **you** approve them, and a journey you
   changed after approving is not run until you approve it again. See [Scenarios](#scenarios-the-journeys-a-run-walks).

Building the map by hand is slow. That is what the agent surfaces are for.

| You use                        | Install                                                                     | What it does                                                  |
| ------------------------------ | --------------------------------------------------------------------------- | ------------------------------------------------------------- |
| **Claude Code**                | `/plugin marketplace add aolamer/Meyar`, then `/plugin install meyar@meyar` | skills `/meyar:check` and `/meyar:new-pack`                   |
| **Codex, OpenCode, agy**       | `npx @aolamer/meyar skill install` in your project                          | the same skills, in `.agents/skills/`                         |
| **Claude Desktop**             | `npm run mcpb`, then install `meyar.mcpb`                                   | Claude drives Meyar with twenty-three tools, on your computer |
| **Claude on the web, ChatGPT** | `npx @aolamer/meyar skill instructions claude-project` or `chatgpt`         | paste mode: you run Meyar, the chat helps read it             |

Details, and what each surface will not do, are in [`agents/README.md`](agents/README.md). In every one of
them the agent maps and explains; **code decides every result**, and approving journeys stays yours.

## Scenarios: the journeys a run walks

A rule reads a page, and a **scenario** is the short, fixed journey that gets a shopper to that page: open a
product, add it to the cart, go to the checkout. With no journey that reaches the checkout there is no VAT
line to measure, so those rules say _could not test_, never _pass_. A run walks only the journeys you approved.

The `sa-commerce` pack ships eight. `meyar scenarios propose` fills them in with your store's own paths, which
you give once under `slots` in `meyar.map.json` (`"slots": { "product": "/product/dates-sukkari", ... }`).

| Journey                    | What it walks                                                    | Rules it feeds                                                                                          |
| -------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `product-to-checkout`      | a product, add to cart, the checkout                             | `checkout.vat`, `checkout.vat-shown`, `checkout.prices-include-vat`, `checkout.totals`, `payments.mada` |
| `two-products-to-checkout` | two products, then the checkout                                  | the same, with two price lines on the order summary, where a total that adds them wrongly shows up      |
| `checkout-contact-forms`   | the same, then your test phone and address typed into the fields | `checkout.phone`, `checkout.building-number`, `checkout.postal-code`, `checkout.additional-number`      |
| `arabic-pages`             | the Arabic home page, nothing clicked                            | `arabic.direction`, `arabic.overflow`, `arabic.clipped`                                                 |
| `search-arabic-spelling`   | a search for a word, then for the same word spelled another way  | `search.spelling`                                                                                       |
| `sort-by-price`            | a category, sorted from the lowest price                         | `catalogue.sort`                                                                                        |
| `search-to-cart`           | a search, the first product it found, add to cart, the checkout  | the checkout's rules, and the chains of your tracking plan that start at the search                     |
| `three-of-one-product`     | a product, add to cart, its quantity set to three                | a rule of your own on the cart, or the cart's events in your tracking plan                              |

A journey is a list of steps. These are the steps there are, and none of them pays, orders or takes a card number:

| Step                                             | What Meyar does                                                                                                                                                                                                  |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `open: /path`                                    | go to a page of your store                                                                                                                                                                                       |
| `search: words`                                  | type in the store's search box and press Enter; `variant: spelling` writes the words another way                                                                                                                 |
| `sort: price_asc` or `price_desc`                | sort the list on the page                                                                                                                                                                                        |
| `add_to_cart: true`                              | press the add-to-cart button                                                                                                                                                                                     |
| `checkout`                                       | press the checkout button in the cart                                                                                                                                                                            |
| `fill_contact: phone` or `address`               | type your test phone, or national address, from `contact` in `meyar.config.yaml` into the checkout fields, then empty them again. It never submits the form                                                      |
| `consent: accept`                                | press the cookie banner's accept button, through the same safety gate as every press; with no banner the journey goes on. Web only                                                                               |
| `open_item: { list: <element>, place: 1 }`       | presses an item, 1 to 10, of any list: results, a category, recommendations, a banner row, a wishlist, the cart. A link that leaves the store, or whose words buy, sign in or delete, is not pressed. Web only   |
| `choose: { element: <element>, option: <text> }` | takes an option shown: a size, a colour, a filter, a city. An option the list does not have, or a control that sends a form with a field to type in, is not chosen. Web only                                     |
| `open_cart: true`                                | opens the cart, from its own link or button. Web only                                                                                                                                                            |
| `set_quantity: 3`                                | sets the quantity of the cart's line, 1 to 10: by its list or field, or by the plus and minus buttons, then presses update. Web only                                                                             |
| `remove_from_cart: true`                         | takes one item out of the cart. Its words must say remove or delete, and not name an account, an address or all items. Web only                                                                                  |
| `apply_coupon: MEYAR10`                          | types the code you wrote into the cart's coupon field and presses the button beside it. The code is in no report and no log. Web only                                                                            |
| `press: own.favourite`                           | presses any other control the project named: a tab, "show more", a favourite button, a filter. It is refused on any page where a link or a button to the checkout is visible, and a footer link counts. Web only |
| `switch_language: en`                            | presses the store's own language control, when its words name the language asked for: `en` or `ar`. Web only                                                                                                     |
| `back: true`                                     | goes back one page, to a page the journey reached before. It fails when the journey has no earlier page. Web only                                                                                                |

Any scenario is a list of these steps: how a draft becomes a journey, what the project's own elements are, and what no
journey can do are in [docs/journeys.md](docs/journeys.md).

### Approving them

```bash
npx meyar scenarios propose           # writes meyar.scenarios.proposed.yaml; nothing runs
# read it: edit a step, delete a journey, or add your own
npx meyar scenarios approve --from meyar.scenarios.proposed.yaml   # shows each journey and asks
npx meyar scenarios status            # approved, NOT APPROVED, or CHANGED
```

Approving copies a journey into `meyar.scenarios.yaml` with the date and a fingerprint of its steps. Change a
step later and a run refuses it ("changed after it was approved") until you approve it again. `--yes`
approves everything without asking: use it for a file you wrote yourself, not for one you have not read. Your
coding agent can propose journeys; it cannot approve them.

### Writing your own

A journey you write goes in `meyar.scenarios.yaml`, or in any file you give to `approve --from`. A step that
leaves the shopper on a page a rule reads names it with `page:`. A rule reads each element on the page its
entry in your map names, so the two must agree: the map says `checkout.vat` is on `checkout`, and the journey
puts the shopper on `checkout`. A bare `checkout` step reads the page `checkout`.

```yaml
version: 1
scenarios:
  - id: full-checkout
    title: Two products to the checkout, then the phone and address fields
    steps:
      - open: /product/dates-sukkari
        page: product
      - add_to_cart: true
        page: cart
      - open: /product/dates-medjool
        page: product
      - add_to_cart: true
        page: cart
      - checkout
      - fill_contact: phone
        page: checkout_phone
      - fill_contact: address
        page: checkout_address
```

That one walks the checkout once and reads every checkout rule in a single browser session. With
`arabic-pages`, `search-arabic-spelling` and `sort-by-price`, four journeys measure all fourteen applicable
rules of the pack. A rule whose page no approved journey reaches says _could not test_: that is a gap in the
journeys, not a finding about your store. The file is in [`examples/journeys/`](examples/journeys).

## Tracking: what your store's pages send

While a journey runs on the web, Meyar records the calls each page makes to your store's own server and the errors the
console shows, and it reads the tracking requests (GA4, Meta, TikTok, Snapchat, Google Ads, or your own address) against a
plan you write in `meyar.tracking.yaml`. Tracking requests are blocked by default, so none reaches a platform, and none is
ever sent on a live store. `meyar tracking check` validates the plan without running anything. See [`docs/tracking.md`](docs/tracking.md).

## Research: a site that is not yours

`meyar research` maps a public site you do not own: the pages reached by following the site's own links, the kind of
each page, the steps from the start page to each kind, the walls it met, and the tracking and consent notices by name.
It presses nothing, types nothing, and gives no verdict: the site is not yours. The visit runs only after you confirmed
the site yourself, and announces itself as `Meyar/<version>`, so a site that blocks unknown automated visitors will
refuse it.

```bash
meyar research confirm https://their-store.example    # once per site, in your terminal; remembered 30 days
meyar research https://their-store.example            # the map, written to meyar-research/ (ignored by git)
```

See [`docs/research.md`](docs/research.md).

## Examples

| I want to...                                           | Do this                                                                                  | Example                                           |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ------------------------------------------------- |
| see a whole project, and try Meyar safely              | run the demo store with a bug switched on, as [above](#try-it-on-the-demo-store)         | [`fixtures/demo-store/`](fixtures/demo-store)     |
| walk fewer pages in a run                              | write one journey that does the work of three                                            | [`examples/journeys/`](examples/journeys)         |
| add a check the store sets for itself                  | write a rule pack of your own: one YAML file for the rule, one for the number it uses    | [`examples/starter-pack/`](examples/starter-pack) |
| check that my store's tracking sends what my plan says | write a tracking plan: the events, the step or page of each, and their parameters        | [`examples/tracking/`](examples/tracking)         |
| stop a pull request that breaks the checkout           | run Meyar in CI; exit code 1 fails the job, and the report is kept                       | [`examples/ci/`](examples/ci)                     |
| have my coding agent map the store and run it          | install the skill for it (the table above)                                               | [`agents/README.md`](agents/README.md)            |
| check a store that is not mine, with permission        | `npx meyar init --mode audit --confirm-permission` records that you said you may test it | [`agents/README.md`](agents/README.md)            |
| map a store that is not mine, for UX research          | confirm the site in your terminal, then run a research visit                             | [`docs/research.md`](docs/research.md)            |
| place test orders on my own sandbox store              | set up the sandbox mark and test account, then run an order test                         | [`docs/orders.md`](docs/orders.md)                |

Each example is run by a test. [`examples/README.md`](examples/README.md) has the commands to try them on the
demo store.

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

The `sa-commerce` pack holds seventeen rules, each proven against a planted bug in the demo store. Three groups do not
depend on selling anything and apply to any Arabic-first web page or app: **Arabic layout**, **the page's own calls and
console errors**, and **tracking and consent** (see [Tracking](#tracking-what-your-stores-pages-send)). The VAT, checkout,
payment, trust, search and catalogue rules are the commerce part. Today this is the only pack, so a project that is not a
store gets the generic groups and the journey steps `open`, `search`, `sort` and `consent`; the checkout steps are
store steps. A pack for another kind of project is wanted and needs no engine change:

- **VAT and totals:** `checkout.vat`, `checkout.vat-shown`, `checkout.prices-include-vat`, `checkout.totals`
- **Checkout forms:** `checkout.phone`, `checkout.building-number`, `checkout.postal-code`,
  `checkout.additional-number`
- **Payments:** `payments.mada`
- **Trust:** `trust.returns`
- **Search and catalogue:** `search.spelling`, `catalogue.sort`
- **Arabic layout:** `arabic.direction`, `arabic.overflow`, `arabic.clipped`
- **The store's own calls, on the web:** `signals.failed-calls`, `signals.console-errors`, read over every journey.
  They apply to the web only; your own rules may name a store call of your map (`call.<name>`), as
  [`docs/tracking.md`](docs/tracking.md) describes

More are wanted: the rest of the trust, catalogue and payment groups, packs for other countries and a pack for projects that
are not stores. A rule is
one YAML file and needs no engine change; see [`docs/rule-guide.md`](docs/rule-guide.md). Eleven of these rules
also apply to an Android app and to an iOS app; see [Android apps](#android-apps) and [iOS apps](#ios-apps).

## What Meyar will not do

- **Pay or place an order in a check.** `meyar run` refuses a journey that ends with an order. Only `meyar orders run`
  places one: on a sandbox store that proved itself, or on your live store when you start it in your own terminal
  ([`docs/orders.md`](docs/orders.md)). No field takes a card number or
  a password. Contact details for checkout fields are the ones you put in
  your own config; Meyar never makes one up and never submits the form.
- **Leave the store.** Every request is checked against the store's own site, redirects included. On an Android
  or an iOS app it stays inside the app under test, and returns to the app when a step would leave it.
- **Open an action link.** The explorer never opens a link that adds to the cart, deletes something or signs out, such
  as `?add-to-cart=12` or `/logout`. When it cannot tell what a link does, it does not open it.
  See [`docs/explore.md`](docs/explore.md).
- **Ignore the store's robots file.** For the links it follows, the explorer honours the robots file. The start address
  and the pages you name are yours to choose, and the explorer opens them.
- **Press anything on a site that is not yours.** A research visit presses nothing, types nothing, and never accepts a
  cookie banner or passes a wall. It obeys the site's robots file for every page, the start address included, and runs
  only after you confirmed that site yourself, in your terminal (`meyar research confirm`). See
  [`docs/research.md`](docs/research.md).
- **Send tracking requests.** Each tracking request is recorded and then blocked, so nothing reaches an analytics or
  advertising platform. Only a profile that sets `tracking: send: true` on a stage that is not live, and not in audit
  mode, lets them through; on a live store or in audit mode that setting stops the run. Meyar never calls an API: it
  watches the requests your pages make and sends nothing itself. See [`docs/tracking.md`](docs/tracking.md).
- **Touch your code.** It reads pages and writes only its map proposals, approvals and reports.
- **Follow instructions on a page.** Page text is data. It is labelled as such wherever an agent reads it,
  and prompts in reports are built from rule wording and numbers, never from page text.
- **Give legal advice.** Rules that rest on a legal duty cite their source; Meyar is not a lawyer.

Scan only a store you own or have permission to test.

## Android apps

Meyar can also test your own Android app on an emulator, with the same rules and the same kind of report. The
rules about what the shopper sees are one set of files for the web and the app; the rules that only make sense on
the web are shown as not applicable on Android, with the reason. It installs nothing on the device, reads the
screen through adb, and never uses a physical phone.

معيار يستطيع أيضًا اختبار تطبيق أندرويد الخاص بك، على محاكٍ (emulator)، بالقواعد نفسها وبتقرير من النوع نفسه. لا يثبّت
شيئًا على الجهاز، ولا يستعمل هاتفًا حقيقيًا، ولا يدفع ولا يطلب أبدًا.

```bash
meyar map-check --platform android                           # photograph each mapped element, outlined
meyar run --platform android --all --report-dir reports/android    # the approved journeys, then the rules
```

[`docs/android.md`](docs/android.md) covers the setup, the backend you declare (Meyar does not watch the app's
network traffic. A test backend is the default, and a production backend may be permitted by your choice in the
setup interview, confirmed again with `--confirm-production` on each run), the test account, the map, the approval of
journeys, the exit codes, the time cap (15 minutes by default) and what Meyar cannot read through adb.

## iOS apps

Meyar can test your own iPhone app in the iOS Simulator, on a Mac, with the same rules and the same kind of report. The
Simulator's screen is read by a small helper that Meyar builds from source on your Mac and removes after the run. It
installs nothing of yours on the Simulator (only its own helper, removed after the run), never uses a physical iPhone or iPad, and never pays or orders.
Meyar never installs or changes your app, with one exception for a tracking plan: if the launch arguments do not switch
the Firebase debug log on, Meyar writes two debug settings to the app in the Simulator and deletes them after the run,
and the report says so. See [`docs/tracking.md`](docs/tracking.md#apps-and-the-debug-log).

معيار يستطيع أيضًا اختبار تطبيق آيفون الخاص بك، في محاكي iOS على جهاز Mac، بالقواعد نفسها وبتقرير من النوع نفسه. لا يثبّت
شيئًا في المحاكي، ولا يستعمل هاتفًا حقيقيًا، ولا يدفع ولا يطلب أبدًا.

```bash
meyar map-check --platform ios                              # photograph each mapped element, outlined
meyar run --platform ios --all --report-dir reports/ios           # the approved journeys, then the rules
```

[`docs/ios.md`](docs/ios.md) covers the Mac and Xcode setup, the helper and its routes, the bundle identifier and the
backend you declare (Meyar does not watch the app's traffic. A test backend is the default, and a production backend
may be permitted by your choice in the setup interview, confirmed again with `--confirm-production` on each run), the
test account, the map and its accessibility identifiers, the approval of journeys, the language and text size the
Simulator must show, the exit codes, the time cap (15 minutes by default), the macOS CI job and the release gate.

## The optional AI layer

A model you choose can read the pictures of a run and point at what looks wrong: a cut-off line, an English label on
an Arabic screen, a screen with no way forward. It is off until you name the model in `meyar.config.yaml` and run
`meyar ai review`. Its findings are advisory and sit beside the five results, never in place of one, and nothing a
model proposes is used until you accept and approve it. A hosted model receives your screenshots, and naming it is
your confirmation. A coding agent can be the model instead: set `interface: agent` (Claude Code only), Meyar sends
nothing, and your agent reads the pictures. Read [`docs/ai.md`](docs/ai.md) before you turn it on.

## The dashboard

`meyar dashboard <report-dir>...` shows your reports in the browser: the screens a run reached as cards with their
pictures, the checks that read each one, the path of the run, the presses as heat, and two runs side by side. It
listens on this machine only, on port 4180 by default, and it is read-only. It never runs a journey, and it works with
the network disconnected. Stop it with Ctrl+C. See [`docs/dashboard.md`](docs/dashboard.md).

## Contributing

Rules, scenarios and country packs are the contributions that matter most, and they need no engine change.
See [CONTRIBUTING.md](CONTRIBUTING.md) ([بالعربية](CONTRIBUTING.ar.md)) and
[`docs/rule-guide.md`](docs/rule-guide.md). The ground rules every change is held to are in
[`.specify/memory/constitution.md`](.specify/memory/constitution.md).

## Roadmap

Built: Android app testing, first release (the eleven rules, an emulator only, digits-only typing; see
[Android apps](#android-apps)); iOS app testing, in the Simulator on a Mac, with its helper built from source (see
[iOS apps](#ios-apps)); the optional AI layer and the dashboard (see [The optional AI layer](#the-optional-ai-layer)
and [The dashboard](#the-dashboard)); the store explorer, `meyar explore`, which proposes a map and journeys for the web
and for apps (spec 007; see [`docs/explore.md`](docs/explore.md)); the store's own calls, console errors and the tracking
plan, on the web (spec 008; see [`docs/tracking.md`](docs/tracking.md)); the research visit, `meyar research`, a
read-only map of a public site that is not yours (spec 009; see [`docs/research.md`](docs/research.md)); the guided setup, journeys from your own words, and order tests
(spec 010; see [`docs/setup.md`](docs/setup.md), [`docs/journeys.md`](docs/journeys.md) and
[`docs/orders.md`](docs/orders.md)); the research visit's read-only `POST`s and its egress point (spec 011; see
[`docs/research.md`](docs/research.md)). Next: a
device-side reader for cut-off Arabic text, for Android and for iOS, which
would let `arabic.clipped` apply to both. Planned, not built: reading an app's Firebase analytics debug log, in the emulator
and the Simulator, which waits for the owner's approval of a constitution amendment (9.0.0). Not built yet: that reader; `meyar run --static` (a run with no browser at all);
a remote server for claude.ai connectors and
ChatGPT (it needs an access design first, so that nobody can point it at a store they do not own); the monitor mode.

MIT licensed. Arabic wording in rules and reports wants a native reader's review before 1.0.
