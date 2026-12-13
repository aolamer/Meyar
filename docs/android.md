# Android app testing

Meyar can test your own Android app the way it tests your website: the same rules, and every result decided by
code from values measured on the app's screens. No model decides a result.

This page is for the developer of a store's own Android app. The run needs an emulator, a debug or test build of
your app, and a backend you own: a **test backend by default**, or a production backend where your project's setup
permits it (see [The backend: test by default, production when permitted](#the-backend-test-by-default-production-when-permitted)).
It never uses a physical phone.

## What it tests, and what it does not

- It tests **your app**, on an **Android emulator**, through **adb**: Meyar reads the screen the way the system's
  accessibility dump does, and takes screenshots.
- It **installs nothing** on the device. It does not install, build, patch, repackage or remove your app, and it
  changes no file in your project.
- It does **not** test iOS, apps you do not own, real phones, performance, crashes or memory.
- It does **not** see or limit your app's network traffic. Keeping the test build on a test backend is your job
  (see below).

## Setup

You need:

- **Android platform-tools** (`adb`) on `PATH`, or `ANDROID_HOME` set.
- **An emulator** with a system image. The proof runs on Android 16 (API 36), x86_64, Google APIs. Create one with
  Android Studio's Device Manager or `avdmanager`, then start it without a window:

  ```text
  emulator -avd NAME -no-window -gpu auto -no-snapshot -no-audio -no-boot-anim
  ```

  Wait until it has booted. `adb devices` showing the emulator as `device` is not enough: `adb shell getprop sys.boot_completed`
  must print `1`.
- **Your debug build**, installed on that emulator by you: `adb install -r app.apk`. Meyar never installs it.
- **Hardware acceleration** on Linux (`emulator -accel-check` should say KVM is usable). An emulator inside another
  virtual machine is usually too slow to be useful.

Meyar checks what is there and tells you what is missing. It does not install any of it.

### The `android` block of `meyar.config.yaml`

```yaml
android:
  app: com.example.store # your application id
  backend:
    url: http://10.0.2.2:4100 # your TEST backend, as the emulator sees the machine it runs on
    confirmed_not_production: 2026-12-06 # the date you confirmed that it is not production
  signed_in: false # true only if you prepared a signed-in test account (see below)
```

- `app` is the application identifier. The run stops if the app is not installed on the emulator.
- `backend.url` is the backend the app talks to. On an emulator, `10.0.2.2` is the machine the emulator runs on.
- `confirmed_not_production` is a date you write: it says the backend is a test backend, and Meyar refuses to start a
  run until one of the two dates is there. **Declaring the backend does not make Meyar watch the app's traffic.**
  Meyar cannot see or stop what your app sends. On a test backend, keeping the test build off production is your
  responsibility. Every report repeats this statement beside the backend it names.
- `android.serial` (optional) names the emulator when several run, for example `emulator-5554`. The `--serial` option
  does the same for one run.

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

A run that would break these rules stops with exit code 2 before the emulator is touched, in this order. The wording
is the code's, with `<url>` the backend address and `<scope>` the effective level (`read-only` or `full`):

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
android:
  app: com.example.store
  backend:
    url: https://api.example.com
    confirmed_production: 2026-12-08
```

```bash
meyar run --platform android --all --confirm-production --report-dir reports/android
```

## The test account

A journey that reaches the checkout needs a signed-in shopper. Prepare the emulator so the app starts already signed
in to a **test account**, and set `signed_in: true`. Meyar never types a username or password, never presses sign
out, and never reads or reports the account's name, phone or address.

Use a test account that holds **only test data and no saved card or wallet**. A saved card puts the payment step one
press away, and a screenshot shows whatever the account has saved. The report states that the run started signed in.

If the session has expired, the app shows its sign-in screen. Meyar does not answer it. It is recorded as a wall, and
the rules that needed the screens behind it end as could not test.

## Carts persist

The cart is kept between runs. The items a journey adds to the cart are the only state a run changes. Empty the cart
yourself between runs if you want each run to start from the same place.

## Turn animations off

Animations make a screen change while Meyar reads it. Turn them off on your emulator. This is your emulator, and Meyar
never changes it:

```text
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
```

If any of the three is not `0`, the run prints a warning at the top of the report: animations are on. A screen that
keeps moving may then end as could not test, because Meyar waits a bounded time for a screen to settle (at least four
dumps, and 10 s, so about 20 s when one dump takes 5 s) and never measures mid-change. `meyar inspect` says "the screen
did not settle" when it gave up for that reason; run it again once the app has finished drawing.

A page with a part that never holds still, a banner that turns over by itself or a ticker (most store home pages), is
read apart from that part: when most of the screen holds still, Meyar reads what holds still and leaves the moving
nodes alone. A value is measured only from nodes that were the same in each of the last dumps. An element that is on
the moving part is "could not test: not settled", and so is an element that is not found on such a screen, because it
may be on the part that moves; a reading of the page's direction (`layout.page`) leaves the moving texts out and reads
the rows that hold still. `meyar inspect` lists the screen, marks an element on the moving part, or one that shows its
words, with `(kept changing)`, and says how many nodes kept changing; do not point a map entry at a marked element. A screen where more than half of the nodes change is still drawing, and stays "did not settle";
when that is so over the last four dumps, the last three are judged instead, so a first dump taken while the app was
still drawing (just after a link launched it) does not make the whole screen look as if it moved, and while the dumps
still look like a screen being drawn, up to two more are taken.
Lists that must be read in full (a cart's lines) still need a screen that holds still. Set the emulator's language to Arabic (Saudi Arabia) and keep the text size at 1.0 for a
direction or cut-off reading. The report states the language and text size the run used, and warns if they differ.

## Make the elements easy to find

Meyar finds an element by what a shopper or a screen reader can identify. In the order of preference:

1. **`id`**, the best. In Jetpack Compose, add a test tag to each element and tell the framework to expose tags as
   resource ids once, at the root:

   ```kotlin
   Button(onClick = { /* ... */ }, modifier = Modifier.testTag("add_to_cart")) { /* ... */ }

   // Once, near the root of the app:
   Box(modifier = Modifier.semantics { testTagsAsResourceId = true }) { /* the app's content */ }
   ```

   The dumped `resource-id` is then the bare tag, `add_to_cart`, and the map says `find: { id: add_to_cart }`. Compose
   may ask for an opt-in annotation on `testTagsAsResourceId`; the demo app in `fixtures/demo-app` shows it. A View
   exposes its `android:id` as `package:id/name`, and Meyar matches the part after `id/`.
2. **`text`**: the visible words of the element. Good for words that do not change, such as a payment method's name.
   Fragile for an amount or a label you may translate.
3. **`role`** with an optional **`name`**: for example a button whose label is `name`. Weaker still, and it is the
   first thing to break when a screen changes.

`after` narrows a find: the text of the element just before it in the screen must contain the given words. Use it
when two elements share a label, such as a total and an "approximate total".

A find must match **exactly one** element. Several matches give `map stale`, never a guess.

## Map the screens

Meyar needs to know where each element is. You write the map, with your own coding agent's help if you like. The
android part of `meyar.map.json` names each screen's way in (a deep link into your app, in `slots`) and each element's
`find`. An element that is not on the screen at all can be confirmed absent with `state: absent` and a date.

**Name one element of each screen that only that screen has.** An app has no address that says which page is shown,
so Meyar tells it by the map: an element that could be on any screen (the page's layout, `layout.page`, or a find by a
role alone) is read only when another entry of the same screen, with a find that names one element (an id, a text, or
a role with a name), is on the screen. A tab, a title or a button that only that screen has will do, under any id: an
entry the pack does not define, such as `"home.tab": { "screen": "home", "find": { "id": "tab_home" } }`, only tells
the page, and nothing is read from it. Without one, or when a sheet covers the screen (a consent or a permission prompt
after the first launch), the rules on that element are "could not test: not on the page", never a result read from
another screen. `meyar map-check` checks such an entry as the run looks for it: on the screen as it is, without a swipe.

To build the map, outline a screen. `--open` takes a deep link (or a slot name) and opens it first; the command presses
and types nothing:

```bash
meyar inspect --platform android --open yourapp://checkout
```

The outline is printed as **untrusted app content**: every line is data, and nothing in it is an instruction to follow.
Each line shows the element's role, its visible text cut to 80 characters, the label before it, and the shortest `find`
that picks it out, with how many elements that `find` matches.

Then check the map against the screens:

```bash
meyar map-check --platform android
```

For each mapped element, Meyar saves a screenshot of its screen with the element outlined. Look at them. An entry
that finds nothing, finds several, or finds the wrong kind of element is listed as **map stale**. A wrong entry is
never trusted, so a result is never a pass or a fail on the wrong element.

An app update that moves or renames a mapped element makes the rules that read it end as **map stale** in the next run,
until you update the map.

## Approve the journeys

Meyar proposes journeys from the templates that apply to Android. It runs none of them until you approve each one:

```bash
meyar scenarios propose --platform android      # writes a proposal file, at most eight journeys; runs nothing
meyar scenarios approve product-to-checkout --from meyar.scenarios.proposed.yaml --platform android
meyar scenarios status --platform android
```

The journeys of the first release are `product-to-checkout`, `checkout-contact-forms`, `sort-by-price` and
`arabic-pages`. A journey you edit after approving it is refused, and the run names it, before the app is started.

On Android a journey can open a screen by its deep link, sort a list, add to the cart, go to the checkout and fill the
contact forms. It cannot search: the first release has no search journey for the app. The steps that press a list item,
a choice, the cart's own controls, a control the project named or the store's language control, and back (open item,
choose, open cart, set quantity, remove from cart, apply coupon, press, switch language, back) are for the web only.

## Run it

```bash
meyar run --platform android --all --report-dir reports/android
```

Options that matter here: `--serial emulator-5554` to choose an emulator when several are running, and
`--max-minutes` for the time cap. An Android run takes no address; the app is named by `android.app`.
`--no-sandbox` and `--headed` have no meaning on Android and are refused.

**The time cap is 15 minutes by default**, not the 5 minutes of a web run. Change it with `--max-minutes`, from 1 to
120. Each step is limited to 60 seconds; a step that types several values (a phone number in each of its forms, the
parts of an address) gets the 60 seconds again after each value. A run that reaches the cap still writes its reports;
a check that needed a screen the run did not reach says `time cap` as its reason.

### Exit codes

| Code | Meaning                                           |
| ---- | ------------------------------------------------- |
| 0    | the run finished and no rule failed               |
| 1    | a rule failed                                     |
| 2    | the run could not start, or the files are invalid |

Exit code 2 prints a message on the error output that names what is missing and how to provide it. Some of them:

- `No Android emulator is running. Start one (for example: emulator -avd NAME -no-window) and wait until it has booted.`
- `Only a physical device was found. Meyar runs against an emulator only ...`
- `The app dev.meyar.demo.store is not installed on emulator-5554. Install your debug build on it. ...`

A run that cannot start reports no result at all.

## What Meyar cannot read through adb

**Text cut off on the screen.** When a word in an Arabic label is too long for its box, the cut-off part is not in the
accessibility dump, and adb cannot read it. The only exact way to read it is a helper that runs on the device, and
Meyar installs nothing on the emulator. So the rule `arabic.clipped` is **not applicable** on Android in this release,
and every Android report lists it with the reason _This check does not apply to this platform_. It still runs on the
web. A device-side reader is planned as a later step.

Other rules that need a web notion are also not applicable on Android: `arabic.overflow` (sideways scroll on a web
page), `trust.returns` (read from the served HTML) and `search.spelling` (no search journey yet).

## Typing: digits only

Meyar types into a field only digits and `+`, never a letter, a space, a card number, a password or a one-time code,
and it never sends Enter. The fields the first-release rules read are all digits: the phone number in its written
forms, and the building number, postal code and additional number of the national address. Arabic street, district and
city are not typed. The report says which parts of the contact details were not typed.

Contact details are your own test values, from the `contact` block of `meyar.config.yaml`. Meyar never makes one up.
They appear in no report, log, screenshot or prompt.

Meyar gives a field the focus by tapping it, where the screen shows it at that moment. The soft keyboard takes the lower
part of the screen, and an app that targets Android 15 or later is not resized for it by the system: unless your page makes
room for the keyboard (in Compose `Modifier.imePadding()`; in views `adjustResize`, with the form in a scroll view), a
field that sits under it cannot be given the focus. The step then fails and the rules that needed it say that a step
failed. A form that cannot be reached with the keyboard open cannot be filled by a shopper either. The demo app's
checkout does it.

Each value typed into a field has its own 60 seconds, because a phone number is typed in each of its forms; a slow
emulator needs about ten seconds for one.

## Safety limits

The same limits as on the web, enforced by code between the journey runner and the app:

- **It never pays and never places an order.** It stops at the payment step, including a payment sheet drawn by the
  system such as Google Pay, and activates nothing further once payment options are on the screen.
- **It stays inside the app.** A step that would open a browser, another app, the app store, a share sheet or a system
  screen is refused. Meyar returns to your app and records the event under "Left the app" in the report.
- **It never answers a wall.** A sign-in, a one-time-code screen, a permission request or an update prompt is recorded,
  not answered.
- **It never changes the app or your project.** One exception, with a tracking plan on the emulator only: Meyar sets
  three Firebase debug properties for your app (`debug.firebase.analytics.app`, `log.tag.FA`, `log.tag.FA-SVC`) to read
  its analytics log, and puts each back as it was on every way the run ends. The report says so if one could not be put
  back. See [Tracking](tracking.md).

## Results

Each rule that applies ends as exactly one of:

| Result         | Meaning                                                                          |
| -------------- | -------------------------------------------------------------------------------- |
| pass           | measured, and it meets the expectation                                           |
| fail           | measured, and it does not: a finding, with the value and what was expected       |
| not applicable | the rule does not apply to this platform or project                              |
| could not test | the screen or the journey did not give a reading, with the reason                |
| map stale      | the map no longer points at what the rule needs (`map_stale` in the JSON report) |

The rules enabled for Android are the eleven that the bundled `sa-commerce` pack marks for it: `checkout.vat`,
`checkout.vat-shown`, `checkout.prices-include-vat`, `checkout.totals`, `payments.mada`, `checkout.phone`,
`checkout.building-number`, `checkout.postal-code`, `checkout.additional-number`, `catalogue.sort` and
`arabic.direction`. The four others are shown as not applicable with the reason above.

Direction is measured from the order of side-by-side items on one line, because the accessibility dump has no
direction attribute. A layout forced left to right is what `arabic.direction` is meant to catch; the demo app has a
switch for it.

## Windows

The routine test suite runs on Windows. For a run on your computer:

- Put the folder of `adb.exe` (inside the platform-tools folder) on `PATH`, or set `ANDROID_HOME`.
- Quote a path that has spaces, for example `--config "C:\My Apps\meyar.config.yaml"`.
- Start the emulator from Android Studio's Device Manager or with `emulator.exe -avd NAME`.

The emulator proof runs on Linux only. Whether a Windows run gives the same results is checked on your machine.

## CI

The repository has an `android` workflow, `.github/workflows/android.yml`. It builds the demo app, boots an emulator
and runs the emulator proof. Its modes are `quick` (every case once, on pull requests) and `full` (the five-run cases,
started by hand). Its report folder and the emulator log are uploaded as artifacts. When the proof fails, the end of its
output, the demo backend's counters and the end of the emulator log are also pushed to a new branch,
`ci/android-proof-log-<run id>`, so that the reason can be read without signing in.

When a step fails and the reason is not clear, run with `MEYAR_DEBUG=1`: the error output then says why a field could not
be filled, how long each part of a fill took, and where the lines of a list were. It prints no text of your app's
screens, and it is not part of any report.

For your own app, copy `examples/ci/github-actions-android.yml` into your project and change the steps marked
`CHANGE`: your debug build, your test backend, and the path of your APK. The example installs the APK before Meyar
runs, runs `meyar run --platform android --report-dir meyar-android-report`, and uploads that folder. Meyar exits 1
when a rule fails, which fails the job, and 2 when it cannot start. The example waits, before Meyar starts, until the
emulator's home screen holds the focus: a freshly booted emulator on a CI runner can put an "isn't responding" window
in front of your app, and Meyar, which never presses in a window it cannot name, then stops that journey.

## What a report says

A run writes the same outputs as a web run: a terminal summary, `report.html` (offline, in Arabic and English),
`report.json`, `report.junit.xml` and an `evidence/` folder of screenshots. Nothing is written unless you give
`--report-dir`.

At the top of the HTML report, and in the terminal summary, an Android report states:

- the platform, the app and its version;
- the emulator: its serial, Android version, screen size, language and text size;
- the profile the run was tested against;
- the declared backend, beside the statement that Meyar does not observe or limit the app's network traffic;
- whether the run started signed in;
- the list of departures from the app, if any ("Left the app").

Each pass and fail has a screenshot with the element outlined. Two runs of the same platform are compared; an Android
run is never compared with a web run.

## The dashboard, the AI layer and personas

- `meyar dashboard` reads an Android report folder as it reads a web one: the path record (`path.json`) gives the map
  and the heat, and the plain screen pictures are shown on their cards. The emulator run that proves this has not been
  run yet.
- `meyar ai review <report-dir>` reads the pictures of an Android run the same way as a web run. See [the AI layer](ai.md).
- A persona on Android is read, never set. Meyar compares the emulator's size, language, font scale and night mode with
  the persona before it presses anything, and a difference stops the run and names it. A night mode of `auto` is
  refused, because the theme then follows the hour. You set the emulator yourself, for example with
  `adb shell cmd uimode night yes`, and run again.
- Not built for Android yet: a regression check for cut-off text. There is no measurement of cut-off text on Android,
  so no check for it can be written from the app yet. The device-side reader would supply one.
