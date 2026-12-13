# iOS app testing

Meyar can test your own iOS app the way it tests your website and your Android app: the same rules, and every result
decided by code from values measured on the app's screens. No model decides a result.

This page is for the developer of a store's own iPhone app. The run needs a Mac with Xcode, a booted iOS Simulator, a
debug build of your app installed on it, and a backend you own: a **test backend by default**, or a production backend
where your project's setup permits it (see
[The backend: test by default, production when permitted](#the-backend-test-by-default-production-when-permitted)).
It never uses a physical iPhone or iPad.

## What it tests, and what it does not

- It tests **your app**, in the **iOS Simulator**, on a Mac. Meyar reads the screen through a small helper that runs
  inside the Simulator (see [The helper](#the-helper)), and takes screenshots.
- It **never installs, builds, patches, repackages or removes your app**, and it changes no file in your project. The
  one thing it puts on the Simulator is its own helper, built from source on your Mac and removed after the run.
- It does **not** test apps you do not own, real phones and tablets, performance, crashes or memory.
- It does **not** see or limit your app's network traffic. Keeping the test build on a test backend is your job
  (see below).

## Setup

You need:

- **A Mac with Xcode.** Meyar builds its helper once with Xcode and caches it. The helper and the demo app target
  iOS 17.0. The proof runs on Xcode 26.6 (iOS 26.5 runtime) and, as a second leg, on Xcode 27.2 (iOS 27.2).
- **The Xcode licence accepted.** If it is not, Meyar stops and says so. Open Xcode once, or run
  `sudo xcodebuild -license accept`.
- **A booted Simulator.** Boot one, for example `xcrun simctl boot "iPhone 17"`, and wait until it has booted. Meyar
  drives only a booted Simulator and never starts one.
- **Your debug build**, installed on that Simulator by you: `xcrun simctl install booted path/to/YourApp.app`.
  Meyar never installs it. If the app is not on the Simulator, the run stops and says so.
- **No Apple account and no signing identity** for Meyar's helper. It is built with `CODE_SIGNING_ALLOWED=NO`.

Meyar checks what is there and tells you what is missing. It does not install any of it. To build the helper before a
run, and to see whether it builds on your Mac:

```bash
meyar helper build
```

### The `ios` block of `meyar.config.yaml`

```yaml
ios:
  app: com.example.store # your bundle identifier
  backend:
    url: http://127.0.0.1:4100 # your TEST backend, as the Simulator reaches it (the Simulator shares the Mac's network)
    confirmed_not_production: 2026-12-07 # the date you confirmed that it is not production
  signed_in: false # true only if you prepared a signed-in test account (see below)
  url_schemes: [examplestore] # the custom URL schemes your app registers, for the links a map or a journey opens
  # udid: 5C2E8F0A-1B2C-4D3E-8F90-A1B2C3D4E5F6  # optional: which Simulator, when several are booted
```

- `app` is the bundle identifier: dotted, letters, digits and hyphens, at least two parts. The run stops if the app is
  not installed on the chosen Simulator.
- `backend.url` is the backend the app talks to.
- `backend.confirmed_not_production` is a date you write: it says the backend is a test backend, and Meyar refuses to
  start a run until one of the two dates is there. **Declaring the backend does not make Meyar watch the app's
  traffic.** Meyar cannot see or stop what your app sends. On a test backend, keeping the test build off production is
  your responsibility. Every report repeats this statement beside the backend it names.
- `signed_in` is `true` or `false`, and `false` by default. The report says which it was.
- `url_schemes` is a list of up to ten lowercase schemes (`^[a-z][a-z0-9+.-]*$`) that your app registers. A map slot or
  a journey may open a link only with one of these. The refused schemes cannot be declared, even when your app
  registers them (see [Safety limits](#safety-limits)).
- `udid` (optional) names the Simulator when several are booted: a UUID such as `5C2E8F0A-1B2C-4D3E-8F90-A1B2C3D4E5F6`.
  The `--udid` option does the same for one run and overrides it. A physical device's identifier is refused.

Meyar never presses anything that pays or orders, whichever backend the app is on. That part is enforced by Meyar.
The backend part is not.

### The backend: test by default, production when permitted

By default every run is against a test backend, declared with `confirmed_not_production`. A project can also permit
runs against its production backend. The permission is one top-level block of `meyar.config.yaml`, written by the
setup interview or by hand:

```yaml
apps:
  production: none # none (the default when absent) | read_only | full
```

The interview asks the question only when the project holds an `android/` or `ios/` folder, and there is no default;
`meyar init --apps read_only` presets the answer (test, read_only or full; `test` is written to the config as
`none`). The backend block names **exactly one** of the two dates: `confirmed_not_production` (a test backend) or
`confirmed_production` (production, an ISO date like the other). Both, or neither, stops the run.

| `apps.production` | What Meyar does                                                                                                                                               |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `none` (default)  | test backends only. A backend declared as production is refused before anything runs.                                                                         |
| `read_only`       | production runs that only look: the steps `open` and `sort` only. A journey with `add_to_cart`, `checkout` or `fill_contact` is refused before anything runs. |
| `full`            | production runs of every approved journey, with the test account you prepared.                                                                                |

Every production run also needs the flag `--confirm-production` on the command line. No skill, MCP tool or agent
passes it: an agent that wants a production run says so in words, and you type the flag. `--production-scope
read_only|full` sets the level of one run; it can only lower the level the project permits (`full` → read-only for
one run), never raise it.

`meyar map-check` walks the approved journeys too, with their presses, so on a production backend it needs the same
flag and keeps to the same level: at `read_only` it walks only the journeys that open and sort, names each journey it
leaves out, and lists the elements that only those reach as not reached. `meyar inspect` presses nothing and needs no
flag.

Whichever backend the app is on, Meyar never pays or orders, never submits a form, never types a credential and
never uses a physical device; it does not observe or limit the app's traffic, and says so in every report. On a
production backend the report tells you what Meyar itself pressed; what the app sent on its own is yours to check.

#### Refusals

A run that would break these rules stops with exit code 2 before the Simulator is touched, in this order. The
wording is the code's, with `<url>` the backend address and `<scope>` the effective level (`read-only` or `full`):

- `The backend names both confirmed_not_production and confirmed_production. Name only one: the date you confirmed that it is not production, or the date you confirmed that it is production.` (both dates)
- `--confirm-production and --production-scope belong to a production backend, but this backend is declared with confirmed_not_production. Remove the flags, or declare the backend as production.` (the production flags on a test backend)
- `The project has not permitted production runs. This backend names confirmed_production, but apps.production is none. Run meyar init, or set apps.production to read_only or full in meyar.config.yaml.` (no permission)
- `--production-scope full is above the level this project permits (read_only). The flag can only lower the level.` (the flag raises the level)
- `This run is against a PRODUCTION backend (<url>) at the <scope> level. Type --confirm-production to run it. Meyar does not observe or limit the app's network traffic.` (no `--confirm-production`)
- `This run is read-only on a production backend, so journey <id> step <n> (<verb>) is refused. Only open and sort are allowed. Nothing was run.` (a journey a read-only run may not walk, refused before anything runs)

## A run on production

With `apps.production: read_only` and the backend declared as production, the run's first terminal line, before the
platform line, is:

```text
Backend: PRODUCTION (read-only), confirmed 2026-12-08
```

and its backend line reads `backend: <url>  (declared production by the developer; Meyar does not observe or limit the app's network traffic)`. In the report the backend row is labelled `Backend (production, read-only)` — Arabic
الخادم (إنتاج، للقراءة فقط) — or `Backend (production, full)` / الخادم (إنتاج، كامل) at the full level, and the
statement beside it says what the run did: at read-only, that Meyar opened and read screens and pressed nothing that
adds, saves or sends, and cannot tell you what the app itself sent; at full, that Meyar never pays or orders and
never submits a form, but added items to the cart of the test account you prepared. The dashboard shows
`Production · read-only` or `Production · full` beside the run's name, in both languages.

Example config and command:

```yaml
apps:
  production: read_only
ios:
  app: com.example.store
  backend:
    url: https://api.example.com
    confirmed_production: 2026-12-08
```

```bash
meyar run --platform ios --all --confirm-production --report-dir reports/ios
```

## The test account

A journey that reaches the checkout needs a signed-in shopper. Prepare the Simulator so the app starts already signed
in to a **test account**, and set `signed_in: true`. Meyar never types a username or password, never presses sign out,
and never reads or reports the account's name, phone or address.

Use a test account that holds **only test data and no saved card or wallet**. A saved card or a wallet puts the payment
step one press away, and a screenshot shows whatever the account has saved. The report states that the run started
signed in.

If the session has expired, the app shows its sign-in screen. Meyar does not answer it. It is recorded as a wall, and
the rules that needed the screens behind it end as could not test.

## Carts persist

The cart is kept between runs. The items a journey adds to the cart are the only state a run changes. Empty the cart
yourself between runs if you want each run to start from the same place.

## Make the elements easy to find

Meyar finds an element by what the app exposes to accessibility. In the order of preference:

1. **`id`**, the best. This is the element's **accessibility identifier**, which you set in your own app. It does not
   change with the language or the price. In SwiftUI, one modifier on each element:

   ```swift
   Button("Add to cart") { /* ... */ }
       .accessibilityIdentifier("add_to_cart")
   ```

   In UIKit, `button.accessibilityIdentifier = "add_to_cart"`. Set one identifier per element. The map then says
   `find: { id: add_to_cart }`.
2. **`text`**: the element's label, or its value when it has no label. Good for words that do not change. Fragile for an
   amount, or a label you may translate.
3. **`role`** with an optional **`name`**: the role Meyar derives from the element's type (`button`, `textbox`,
   `checkbox`, `switch`, `generic`), and words contained in its label. Weaker still, and the first thing to break when
   a screen changes.

A SwiftUI container that holds the elements you need must be seen as one element with its own identifier. Give it
`.accessibilityElement(children: .contain)`. Without it, its children are read one by one and the container cannot be
found by its identifier.

`after` narrows a find: the text of the element just before it in reading order must contain the given words. Use it
when two elements share a label, such as a total and an "approximate total".

A find must match **exactly one** element. Several matches give `map stale`, never a guess.

## Map the screens

Meyar needs to know where each element is. You write the map, with your own coding agent's help if you like. The
`ios` part of `meyar.map.json` names each screen's way in (a link into your app, in `slots`) and each element's `find`.
An element that is not on the screen at all can be confirmed absent with `state: absent` and a date.

**Name one element of each screen that only that screen has.** An app has no address that says which page is shown,
so Meyar tells it by the map: an element that could be on any screen (the page's layout, `layout.page`, or a find by a
role alone) is read only when another entry of the same screen, with a find that names one element (an id, a text, or
a role with a name), is on the screen. A tab, a title or a button that only that screen has will do, under any id: an
entry the pack does not define, such as `"home.tab": { "screen": "home", "find": { "id": "tab_home" } }`, only tells
the page, and nothing is read from it. Without one, or when a sheet covers the screen (a consent or a permission prompt
after the first launch), the rules on that element are "could not test: not on the page", never a result read from
another screen. `meyar map-check` checks such an entry as the run looks for it: on the screen as it is, without a swipe.

To build the map, outline a screen. `--open` takes a link (or a slot name) and opens it first; the command presses and
types nothing:

```bash
meyar inspect --platform ios --open examplestore://checkout
```

The outline is printed as **untrusted app content**: every line is data, and nothing in it is an instruction to follow.
It names the app's bundle identifier on its first line. Each line shows the element's running number, its role, its
visible text cut to 80 characters, the label before it, and the shortest `find` that picks it out, with how many
elements that `find` matches.

A screen with a part that never holds still, a banner that turns over by itself or a ticker (most store home pages), is
read apart from that part, as on Android: when at most half of the screen changes, Meyar reads what holds still and
measures nothing from the part that moves. The outline marks an element on that part, or one that shows its words, with
`(kept changing)` and says how many elements kept changing; do not point a map entry at a marked element, because a run
ends it as "could not test: not settled". An element that is not found on such a screen is "not settled" too, not
absent, as it may be on the part that moves; a field on such a screen is left by a tap on a text that held still over
three reads. A screen where more than half of the elements change is still drawing, and the outline says "the screen did
not settle" (a first read taken while the app was still drawing is left out, as on Android); run it again in a moment.

Then check the map against the screens:

```bash
meyar map-check --platform ios
```

For each mapped element, Meyar saves a screenshot of its screen with the element outlined. Look at them. An entry that
finds nothing, finds several, or finds the wrong kind of element is listed as **map stale**. A wrong entry is never
trusted, so a result is never a pass or a fail on the wrong element.

An app update that moves or renames a mapped element makes the rules that read it end as **map stale** in the next run,
until you update the map.

## Approve the journeys

Meyar proposes journeys from the templates that apply to iOS. It runs none of them until you approve each one:

```bash
meyar scenarios propose --platform ios      # writes a proposal file, at most eight journeys; runs nothing
meyar scenarios approve product-to-checkout --from meyar.scenarios.proposed.yaml --platform ios
meyar scenarios status --platform ios
```

The journeys of the first release are `product-to-checkout`, `checkout-contact-forms`, `sort-by-price` and
`arabic-pages`. A journey you edit after approving it is refused, and the run names it, before the app is started:

```text
Journey product-to-checkout was changed after it was approved. Run: meyar scenarios approve product-to-checkout --platform ios
```

On iOS a journey can open a screen by its link, sort a list, add to the cart, go to the checkout and fill the contact
forms. It cannot search: the first release has no search journey for the app. The steps that press a list item, a
choice, the cart's own controls, a control the project named or the store's language control, and back (open item,
choose, open cart, set quantity, remove from cart, apply coupon, press, switch language, back) are for the web only. A
journey that uses a step iOS does not have is refused, and it says which step, before anything starts.

## Run it

```bash
meyar run --platform ios --all --report-dir reports/ios
```

Options that matter here: `--udid <id>` to choose a Simulator when several are booted, and `--max-minutes` for the time
cap. An iOS run takes no address; the app is named by `ios.app`. `--persona` checks the Simulator's conditions against
an approved persona (see [Personas](#personas)). `--no-sandbox`, `--headed`, `--serial`, `--scenario` and `--steps`
have no meaning on iOS and are refused.

**The time cap is 15 minutes by default**, not the 5 minutes of a web run. Change it with `--max-minutes`, from 1 to 120.
A run that reaches the cap still writes its reports; a check that needed a screen the run did not reach says `time cap`
as its reason. The helper's first build has its own cap of 10 minutes, and happens before anything is pressed.

### Exit codes

| Code | Meaning                                           |
| ---- | ------------------------------------------------- |
| 0    | the run finished and no rule failed               |
| 1    | a rule failed                                     |
| 2    | the run could not start, or the files are invalid |

Exit code 2 prints a message on the error output that names what is missing and how to provide it. Each message is
printed before anything is sent to the Simulator that changes it, and the wording below is the one the code prints.
The placeholders are filled in from the run: `<id>` a Simulator's identifier, `<name>` its name, `<app>` the bundle
identifier, `<path>` a log file, `<n>` a number of seconds.

- `An iOS run needs a Mac with Xcode. Run it on one, or in a macOS CI job.`
- `The project does not name the app. Add ios.app (the bundle identifier) to meyar.config.yaml.`
- `The test backend is not declared. Add ios.backend.url and ios.backend.confirmed_not_production. Meyar does not observe the app's network traffic, so you are the one who keeps the test build off production.`
- `Xcode was not found (xcrun could not run). Install Xcode and select it with xcode-select.`
- `The Xcode licence has not been accepted. Open Xcode once, or run: sudo xcodebuild -license accept`
- `No iOS Simulator is booted. Boot one (for example: xcrun simctl boot "iPhone 17") and wait until it has booted.`
- `Several Simulators are booted (<list>). Say which with --udid or ios.udid.`
- `The identifier <id> is not a booted iOS Simulator. Only Simulators are used, never a physical iPhone or iPad, because a real phone brings real accounts and wallets within reach.`
- `The app <app> is not installed on <name>. Install your debug build on it (xcrun simctl install). Meyar never installs or changes the app.`
- `The helper could not be built. Meyar builds it from helper-ios/ with Xcode. The build log is at <path>.`
- `The helper build took longer than 10 minutes and was stopped. Run meyar helper build to see why.`
- `The helper did not answer within <n> seconds. Its log is at <path>. Nothing was pressed.`
- `The Simulator tool did not answer within 240 seconds. A freshly started Mac can need several minutes the first time. Run: xcrun simctl list`
- `The persona <id> does not match the Simulator: <condition> asked <asked>, read <read>; ... Meyar never changes the Simulator: set it to match, then run again. Nothing was pressed.`
- `The slot <name> in the ios part of the map uses the scheme <scheme>, which Meyar will not open. Use a scheme your app registers and list it in ios.url_schemes.`
- `Journey <id> needs the slot <name>, which the ios part of the map does not define.`
- `An iOS run takes no address. The app is named by ios.app.`
- `--no-sandbox and --headed have no meaning on iOS.`
- `--serial is the Android emulator flag and does not apply to iOS.`

A run that cannot start reports no result at all.

## The helper

Reading an app's screen and pressing inside it need code that runs inside the Simulator. Meyar's helper is that code,
and nothing else of Meyar runs there.

- **What it is**: `MeyarHelper`, a small XCUITest runner in `helper-ios/`, built on your Mac from source with Xcode.
  Meyar starts it inside the booted Simulator, uses it for the run, and removes it afterwards (its bundle identifier is
  `dev.meyar.helper`). It is never published as a binary, and no Apple account is needed.
- **What Meyar passes it**: the loopback port, a token new for each run, the bundle identifier of your app and the URL schemes you declared for it. Every
  request must carry the token. The helper answers only on `127.0.0.1`, and makes no network request of its own.
- **Its routes** are these eleven, and no others:

  | Route               | What it does                                                                               |
  | ------------------- | ------------------------------------------------------------------------------------------ |
  | `GET /health`       | says the helper is up, with its version and the app it serves                              |
  | `GET /state`        | whether the app is in front, whether a system alert or sheet shows, the screen's size      |
  | `GET /snapshot`     | the app's own elements: type, identifier, label, value, frame, and whether each is enabled |
  | `POST /tap`         | taps one point, only if the element there is the one Meyar named                           |
  | `POST /type`        | types digits and `+` into the focused element                                              |
  | `POST /clear`       | deletes the characters of the focused element                                              |
  | `POST /swipe`       | drags from one point to another inside the app                                             |
  | `POST /leave-field` | taps the static text Meyar names, as `/tap` does, so that the focus leaves a field         |
  | `POST /activate`    | brings the app to the front, without restarting it                                         |
  | `POST /open`        | opens a link of a scheme you declared, in your app, without the question `simctl` raises   |
  | `POST /shutdown`    | ends the test, so the helper exits                                                         |

- **What it never does**:
  - It never names, launches, terminates, installs, uninstalls or reads any app other than yours.
  - It never presses anything inside a system alert or a sheet. It refuses a press while one shows. A link is opened by
    `POST /open`, in your app and only for a scheme you declared; Meyar does not use `simctl openurl`, because for a
    custom scheme iOS asks «Open in "your app"?» and nothing may answer.
  - It never sends Return, Tab, or any key but digits, `+` and delete.
  - It never reads or writes files, the pasteboard, the keychain, contacts, photos, the location or any setting.
  - It never taps an element other than the one Meyar named. It taps only the element at the point when that element has
    the type, identifier and label Meyar named, and refuses the press with `element_changed` when the screen has moved.
  - It never writes a log line with a request body, a snapshot, a token, a label, a value or a typed digit. Its logs
    hold route names and status codes, and nothing else, so the logs CI may upload hold no contact detail. One log is
    not the helper's: **Xcode's own record of the test run** (the result bundle) names the digits the helper types, as
    Xcode does for any UI test. Meyar writes that bundle into a private folder of the system's temp folder, removes the
    folder when the helper stops, and never uploads it.
- **Refusals**: a press that is refused says why (for example `not_foreground`, `modal`, `outside`, `not_hittable`,
  `element_changed`, `no_focus`), and nothing is pressed. A request that is not a route, or that has no token, is refused
  as well.

The full contract, with every refusal reason and what the owner approved, is
`specs/005-ios-app-testing/contracts/helper-protocol.md`. The source is in `helper-ios/`, and its README says how it is
built.

## Language and text size

The Simulator's language and text size belong to the **Simulator** (the device), not to your app. A per-app language
setting, if your app has one, is not read: the report says so, and Meyar does not guess it from the Simulator.

- **Language**: Meyar reads the first entry of the Simulator's preferred languages (`AppleLanguages`) and calls it the
  language the app is shown in. For a direction or cut-off reading, set the Simulator's language to Arabic. The
  report states the language the run used, and warns if it is not Arabic.
- **Text size**: Meyar reads the Simulator's content size (`xcrun simctl ui <id> content_size`) and maps it to one of the
  four sizes below. The report states the size the run used, and warns if it is not the default.
- **Appearance**: Meyar reads light or dark (`xcrun simctl ui <id> appearance`). A persona that asks for a fixed
  appearance is compared with it; an appearance that cannot be read is a difference.

Meyar never changes the Simulator. You set its language, text size and appearance yourself, and run again.

## Personas

`meyar run --platform ios --persona <id>` takes a persona from `meyar.personas.yaml`, which must be approved first. On iOS
a persona is **read, never applied**: Meyar compares the Simulator's screen, language, text size and appearance with the
persona before it presses anything, and a difference stops the run and names it (exit code 2):

```text
The persona <id> does not match the Simulator: <condition> asked <asked>, read <read>; ... Meyar never changes the Simulator: set it to match, then run again. Nothing was pressed.
```

A persona names its screen by one of the three presets below. The Simulator's screen is read from its device name, in
points and scale, from this table. A device that is not in the table is a difference, never approximated.

The persona's text size is compared with the Simulator's content size, by these categories:

| Text size (persona) | Simulator category      | Body size, in points |
| ------------------- | ----------------------- | -------------------- |
| small               | small                   | 15                   |
| normal              | large                   | 17                   |
| large               | extra-large             | 19                   |
| largest             | extra-extra-extra-large | 23                   |

The screen presets, in points and scale, with the Simulator each one is:

| Preset      | Points     | Scale | Simulator                  | Class  |
| ----------- | ---------- | ----- | -------------------------- | ------ |
| phone-small | 375 x 667  | 2     | iPhone SE (3rd generation) | phone  |
| phone       | 402 x 874  | 3     | iPhone 17                  | phone  |
| tablet      | 820 x 1180 | 2     | iPad (11-inch) (A16)       | tablet |

Only the iPhone 17 row has been measured on a Simulator. The iPhone SE and iPad rows are taken from the research and
have not been measured yet: a persona that asks for one of them may be refused by a difference that is in the table,
not in the Simulator.

## Safety limits

The same limits as on the web and Android, enforced by code between the journey runner and the app:

- **It never pays and never places an order.** It stops at the payment step, including a payment sheet drawn by the
  system, such as Apple Pay, and activates nothing further once payment options are on the screen.
- **It stays inside the app.** Only a link with a scheme your app declares in `ios.url_schemes` is opened. Meyar refuses
  these schemes, even when an app declares them: `http`, `https`, `tel`, `sms`, `mailto`, `facetime`, `itms-apps`, `itms-services`, `maps`, `prefs`, `app-settings`, `shortcuts`, `file`, `javascript`, `data`, `x-safari-http`, `x-safari-https`, `itms`, `itms-appss`, `itms-books`, `itms-bookss`, `itms-messages`, `itms-messagess`, `itms-watch`, `itms-watchs`, `itunes`, `shoebox`, `telprompt`, `facetime-audio`, `message`, `app-prefs`, `calshow`, `music`, `musics`, `videos`, `podcast` and `podcasts`. Any other scheme must be one your app registers: the list in
  `ios.url_schemes` is your statement of that. A step that would
  open a browser, another app, the App Store, a share sheet or a system screen is refused. The check runs before the
  Simulator is touched.
- **It never answers a wall.** A sign-in, a one-time-code screen, a permission request or an update prompt is recorded,
  not answered.
- **It types only digits.** Meyar types into a field only digits and `+`, 1 to 20 characters, never a letter, a space,
  a card number, a password or a one-time code, and it never sends Return. The fields the first-release rules read are
  the phone number and the national address; the report says which parts of the contact details were not typed.
- **It never changes the app, your project or the Simulator's settings** (appearance, language, text size, location).
  One exception, with a tracking plan only: to read your app's analytics log, Meyar launches it with Firebase's three
  debug arguments; if those do not take effect, it writes two Firebase debug settings in your app's own settings and
  deletes them on every way the run ends, and the report says it did. See [Tracking](tracking.md).

Meyar leaves a field the way a shopper does, by tapping text on the page, and never with a key: a phone number pad has
no Return key and a tap on empty space does not close it. So the form must put the keyboard away when the page outside
a field is tapped or scrolled (in SwiftUI: `.scrollDismissesKeyboard(.immediately)` and a tap gesture that resigns the
first responder, as the demo app does). If your form keeps the keyboard up, the fields below the one that was typed
into are under it, and the run reports them as not tested.

Contact details are your own test values, from the `contact` block of `meyar.config.yaml`. Meyar never makes one up.
They appear in no report, log, screenshot or prompt.

## Proof limit: the system sheet

A sheet that the app draws itself, such as the Apple Pay sheet or the share sheet, is not seen by the helper. On the
Simulator the screen dims while such a sheet shows, but the helper's read of the app's tree is unchanged, so the helper
cannot tell that a sheet is up (the Simulator's spike, facts F9 and F21). The helper refuses presses while a system
alert or sheet shows; it cannot refuse for a sheet it does not see.

So the cases that depend on those sheets are proven on the demo app's own stand-ins (its `system-sheet` and
`share-sheet` switches), not on the real system sheet. This is the one proof limit that applies to iOS in this release,
and the owner accepted it.

## Results

Each rule that applies ends as exactly one of:

| Result         | Meaning                                                                          |
| -------------- | -------------------------------------------------------------------------------- |
| pass           | measured, and it meets the expectation                                           |
| fail           | measured, and it does not: a finding, with the value and what was expected       |
| not applicable | the rule does not apply to this platform or project                              |
| could not test | the screen or the journey did not give a reading, with the reason                |
| map stale      | the map no longer points at what the rule needs (`map_stale` in the JSON report) |

The rules enabled for iOS are the eleven that the bundled `sa-commerce` pack marks for it: `checkout.vat`,
`checkout.vat-shown`, `checkout.prices-include-vat`, `checkout.totals`, `payments.mada`, `checkout.phone`,
`checkout.building-number`, `checkout.postal-code`, `checkout.additional-number`, `catalogue.sort` and
`arabic.direction`. The four others are shown as not applicable with the reason `not_on_platform`: `arabic.clipped`,
`arabic.overflow`, `trust.returns` and `search.spelling`. None of the four is a failure.

`arabic.clipped` needs a reading of text cut off in its box, which the accessibility tree does not hold, and the reader
that could give it is not built for iOS or Android yet. `arabic.overflow` is a sideways scroll on a web page, `trust.returns`
is read from the served HTML, and `search.spelling` needs a search journey the app does not have.

Direction is measured from the order of side-by-side items on one line, because the accessibility tree has no direction
attribute. A layout forced left to right is what `arabic.direction` is meant to catch; the demo app has a switch for it.

## What a report says

A run writes the same outputs as a web or Android run: a terminal summary, `report.html` (offline, in Arabic and English),
`report.json`, `report.junit.xml` and an `evidence/` folder of screenshots. Nothing is written unless you give
`--report-dir`.

At the top of the HTML report, and in the terminal summary, an iOS report states:

```text
Meyar 0.x  platform: ios  app: com.example.store 1.0 (1)
iPhone 17  iOS 26.5  1206x2622  language ar-SA  text size large  appearance light
helper: MeyarHelper 0.1.0 (built with Xcode 26.6)
test backend: http://127.0.0.1:4100  (declared by the developer; Meyar does not observe or limit the app's network traffic)
signed in: no
```

These values are examples of the layout. Each report carries the values of its own run. It also states the list of
departures from the app, if any ("Left the app"). Each pass and fail has a screenshot with the element outlined. Two runs
of the same platform are compared; an iOS run is never compared with a web or Android run.

## CI

The repository has an `ios` workflow, `.github/workflows/ios.yml`, which runs on a macOS machine. It has four modes:

- `build` selects Xcode, builds the helper and the demo app, and checks that the committed helper project matches a fresh
  generation. It boots no Simulator.
- `record` builds, boots a Simulator, saves what it reports for each demo screen, and pushes the recording to a new branch
  `ci/ios-recorded-<run id>`.
- `quick` builds, boots, and runs every proof case once (about 75 minutes on the macOS runner). A push or a pull request on
  the watched paths (the helper, the demo app and its backend, the checks' source, the iOS tests, the workflow) runs it.
- `full` is `quick`, with the five-run cases of the release gate.

Each mode is chosen by a tag: `ios-record-*`, `ios-quick-*`, `ios-full-*` and `ios-build-*` (push the tag, for example
`git tag ios-quick-1 && git push origin ios-quick-1`), or by hand from the workflow's `mode` input. The two Xcode legs are
`macos-26` with Xcode 26.6 (blocking) and `xcode-27` with Xcode 27.2 (not blocking until it has been green five times in a
row). The job uploads `reports/ios/` and the text logs as an artifact. It never uploads a built `.app`, an `.xctest` bundle
or derived data, and it holds no Apple credential.

For your own app, the run is the same command in your own macOS job, after your debug build is installed on the booted
Simulator: `meyar run --platform ios --report-dir meyar-ios-report`. The exit codes are those of [Exit codes](#exit-codes).
The repository has no example iOS job for your app yet; the Android example in `examples/ci/` is the model to copy.

## The release gate

A release that contains iOS support is made from a commit on which an `ios-full-*` run is green on the leg the release
claims. The ledger records the run number and the commit, in `specs/005-ios-app-testing/ledger.md`. The steps are in
[CONTRIBUTING.md](../CONTRIBUTING.md#releasing). Publishing to npm needs the owner's approval, and no agent publishes.

The Simulator proof of this release has not been recorded yet. Until an `ios-full-*` run is green, this page describes
what the code does, not what a run has shown.
