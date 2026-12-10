# Research: Android app testing

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md) | **Date checked**: 2026-12-06

The constitution asks that vendor facts come from current official documentation, with the date checked. Every fact
below carries its source class: **official** (developer.android.com, source.android.com, docs.github.com,
gradle.org, kotlinlang.org), **AOSP source** (android.googlesource.com, read as code, not as promised behaviour), or
**not in official docs** (seen on a mirror, a forum or in a search summary, and to be confirmed by the spike).
Section 20 lists what the spike must confirm on a real emulator before any task relies on it.

## 1. How the app's screen is read

**Decision**: Meyar reads a screen with `adb exec-out uiautomator dump`, parses the XML in Node, and installs nothing
on the device. Screenshots come from `adb exec-out screencap -p`.

**Rationale**:

- It needs only `adb`, which the developer already has with the emulator. It matches the spec's assumption that Meyar
  "does not install an emulator or an app" and FR-005 (never changes the app).
- Each `<node>` carries `text`, `resource-id`, `class`, `package`, `content-desc`, `checkable`, `checked`,
  `clickable`, `enabled`, `focusable`, `focused`, `scrollable`, `long-clickable`, `password`, `selected`, `bounds`,
  and, on current builds, `drawing-order` and `hint` (AOSP source, `AccessibilityNodeInfoDumper.java`). That is what
  FR-030 asks a map to use: visible text, role, or an identifier the developer sets.
- Invisible nodes are skipped by the dumper (`isVisibleToUser`), so every node written is on screen. `bounds` is
  clipped to the display.
- The default dump has the active window only. A permission dialog or a payment sheet replaces the app's window in
  the dump, which is exactly the signal the safety layer wants (section 7). The `--windows` flag exists in source but
  not in the command's help, so Meyar does not depend on it.
- The dump waits for the accessibility event stream to go quiet (AOSP source: 1 s idle, 10 s total; an official
  source.android.com page says 500 ms; the spike measures it) and prints `ERROR: could not get idle state.` when
  events never stop, for example during an animation or a video. Meyar treats that as "not settled" (section 9).

**Alternatives considered**:

| Alternative | Why not |
|---|---|
| Appium or the UiAutomator2 server | Installs helper APKs and runs a server on the device; a large dependency; "Meyar installs nothing" no longer holds. |
| Espresso or instrumentation | Needs a test APK built into or beside the app: it builds and installs, which FR-005 and the assumptions rule out. |
| An accessibility-service helper app | Same: something Meyar installs. It would also be the only way to read cut-off text (section 10), which is why that rule is handled separately. |
| Playwright's experimental Android driver | Reads WebViews through its own helper APK; native screens are not reachable. |
| Screenshot analysis (OCR, pixel rules) | Not a measured value; the answer would depend on a model or a heuristic, against constitution IV. |

**Source class**: official for the method class (`UiDevice.dumpWindowHierarchy` exists, `UiAutomation.waitForIdle`
and `getRootInActiveWindow` are defined); the attribute list and flags are AOSP source. No developer.android.com page
documents the shell command itself (**not in official docs**).

## 2. One engine: a neutral screen seam

**Decision**: Introduce an interface, `Surface`, between the run logic and the thing being driven. The run logic
(`run/runner.ts`, `run/resolve.ts`, the walls, the map check, the inspect outline) talks only to `Surface`. A
`WebSurface` wraps today's Playwright code with no change in behaviour. An `AndroidSurface` is new. The contract is
in [contracts/surface-and-adb.md](contracts/surface-and-adb.md).

**Rationale**:

- Constitution V: "All checking behaviour MUST live in one library." A second runner for Android would copy the
  verbs, the action gate use, the phase latch, the observation model and the result rules, and the two copies would
  drift. The safety rules (I, II) must exist once.
- The coupling is narrower than it looks. Today `Locator` and `Page` appear in `run/resolve.ts`, `run/runner.ts`,
  `run/walls.ts`, `map/check.ts`, `map/inspect.ts` and `browser/*`. Everything that decides a result
  (`run/evaluate.ts`, `expr/`, `pack/`, `report/`) is already free of them.
- `resolveElement` splits cleanly into (a) getting candidate nodes and their readings from the surface, and (b)
  deciding from those candidates: ambiguity, guards from the pack, `many`, money parsing, `count` as zero. Part (b) is
  pure and moves unchanged. `Resolved.locator` becomes an opaque `Handle` the surface understands.
- The action gate (`safety/gate.ts`) already decides on `ElementFacts`, a plain object. `scope` becomes a one-method
  interface (`allows(url)`), which the Android surface satisfies trivially because an app press has no URL.

**Alternatives considered**: a separate Android runner (violates V, rejected); making Android look like a browser
(a fake `Page`) (hides real differences such as the foreground-package check, rejected).

**Risk and how it is held**: this is a behaviour-preserving refactor of the web path. SC-006 is the guard: the
existing unit and end-to-end suites, including every safety trap, must pass unchanged, and the web report and exit
code for the demo store must be identical. The refactor lands first, alone, before any Android code.

## 3. Platform on rules, templates and the run

**Decision**: `applies_to` in a rule file and in a scenario template gains `platforms: [web | android, ...]`. A file
that lists none applies to the web only (FR-020). A run has exactly one platform. A rule that does not apply to the
run's platform ends as `not_applicable` with the new reason `not_on_platform`, in every report.

**Rationale**:

- `applies_to` is where every other condition already lives (countries, stages, languages, payment methods, flags),
  and `appliesTo()` in `profile.ts` is the single place that evaluates them. One more condition fits there with no
  new concept.
- "Web only until the author adds Android" keeps every existing rule and template valid and unchanged for web runs,
  which is SC-006 and User Story 5 scenario 2.
- The platform is not part of the report's `profile` object for web runs: a web report must stay byte-for-byte what
  it is today apart from times. For Android runs the profile section states `platform: android`.

**Alternatives considered**: a rule file per platform (FR-021 forbids it); a `platform` key at the top of a rule
(splits conditions across two places); putting the platform in the config only (a rule must say where it applies).

**Rules and templates that get `platforms: [web, android]` in the first release** (FR-022): `checkout.vat`,
`checkout.vat-shown`, `checkout.prices-include-vat`, `checkout.totals`, `payments.mada`, `checkout.phone`,
`checkout.building-number`, `checkout.postal-code`, `checkout.additional-number`, `catalogue.sort`,
`arabic.direction`; and the templates `product-to-checkout`, `checkout-contact-forms`, `sort-by-price`,
`arabic-pages`. Not enabled: `arabic.clipped` (section 10), `arabic.overflow` and `trust.returns` (web notions,
FR-022), `search.spelling` (no search journey on Android yet, FR-022). `two-products-to-checkout` and
`search-arabic-spelling` stay web-only.

## 4. The Android part of the map

**Decision**: `meyar.map.json` keeps `version: 1` and gains an optional top-level `android` object:
`{ "app"?: ..., "slots"?: {...}, "elements": { "<element id>": entry } }`. Element ids are the pack's, so the
definition of what an element is, and the words it must carry, stay shared (FR-021). Only where to find it differs.
An entry is `{ screen, find, error? }` or the confirmed-absent form `{ screen, state: "absent", confirmed }`. Full
schema in [contracts/map-android.md](contracts/map-android.md).

**Rationale**:

- The spec's Key Entities say the app part is "held beside the web part of the same map file". An optional key is
  additive: every existing web map stays valid, and a web run never reads it.
- `find` is limited to what a shopper or a screen reader can identify (FR-030): `id` (the node's `resource-id`),
  `text` (visible text), or `role` with an optional `name`, plus the same `after` the web has. No index, no XPath,
  no coordinates: those break silently when the screen changes, and a silent change is what "map stale" exists to
  catch.
- A mapped element must match exactly one node, belonging to the app's package, and be the kind of thing the pack
  says (same rule as the web, FR-030).
- `error` is how a form field's own validation is read. On the web, Meyar reads `:invalid` and `aria-invalid`. The
  dump has no error attribute, so the developer maps where the app shows its rejection message; the field's
  `rejected` reading is the number of the typed forms after which that message was present. A field with no `error`
  entry cannot be measured and ends as could not test, never as a pass.
- `slots` on Android hold the way to reach each screen (a deep link such as `store://product/dates`), because the
  web's `/product/...` paths mean nothing in an app. The scenario templates are shared; they take their slots from
  the platform's own map part.

**Compose and Views**: with Compose, a stable identifier needs the developer to set `Modifier.testTag("...")` and
`Modifier.semantics { testTagsAsResourceId = true }` once near the root (official Compose "Interoperability with
UiAutomator" page, available since Compose 1.2.0-alpha08). The dumped `resource-id` is then the bare tag. Views expose
`android:id` as `package:id/name`. An app with neither can still be mapped by `text` or `role`+`name`; that is more
fragile, and the documentation says so.

## 5. From a node to the facts the gate decides on

**Decision**: each dump node is turned into the same `ElementFacts` the web gate already takes: `role`, `name`,
`visibleText`, `value`, `tag`, `inputType`, `submits`, `formMethod`, `formAction`, `formFields`, `fieldKind`,
`linkTarget`. The web-only fields are `null` or `false` on Android.

| Dump node | `role` | Notes |
|---|---|---|
| class ends in `Button`, `ImageButton`, or any other clickable node | `button` | A clickable `TextView` is a button here: Android has no link role, and a role of `link` with no target is refused by the gate. |
| `EditText`, or a Compose editable (class `android.widget.EditText`) | `textbox` | `password="true"` gives `fieldKind: password`. |
| `CheckBox`, `RadioButton`, `Switch`, `ToggleButton` | `checkbox`, `radio`, `switch` | |
| anything else | `generic` | Read-only: never pressed. |

`name` is the content description when present, otherwise the text. `fieldKind` for text boxes is `password` from the
attribute and otherwise inferred from the words in the hint, content description, text and `resource-id`, using the
same word lists the web uses (`safety/wordlists.ts`), so card, one-time-code and password fields are recognised by
the same words on both platforms. An unrecognised field is `other`, and the gate already refuses typing into `other`
outside the checkout contact placeholders.

**Rationale**: reusing `ElementFacts` means `ActionGate`, `intentAllows`, the phase rules and every refusal test run
unchanged on Android. Nothing about safety is re-decided for the app.

**Compose merging, as recorded** (`spike.md`, fact 2): the first draft of this section said a `Button` dumps as one node with
its text. **It does not.** A tagged `Button { Text(..) }` dumps as a clickable `android.view.View` that carries the tag and has
an empty `text`, with a `TextView` child holding the label and an `android.widget.Button` child with no text and no id. So a
clickable node whose own text and content description are empty takes its `name` and `visibleText` from the joined text of
its descendants, in dump order, and is a `button` because it is clickable. A text is `android.widget.TextView`, a field
`android.widget.EditText`, a container `android.view.View` (confirmed on API 36); a tagged container is in the dump with the
bounds of its children.

## 6. Input: one sink, an allowlist, digits only

**Decision**: every command Meyar sends to the device goes through one module (`android/adb.ts`) that exposes typed
operations and nothing else. There is no function that runs a caller-supplied command. The operations are:

| Operation | adb call | Limits |
|---|---|---|
| list devices | `adb devices -l` | |
| read a dump | `adb -s S exec-out uiautomator dump ...` | |
| screenshot | `adb -s S exec-out screencap -p` | |
| tap a node | `adb -s S shell input tap X Y` | only a node of the app's package that the gate allowed, centre of its `bounds` |
| type | `adb -s S shell input text T` | `T` must match `^[0-9+]{1,20}$`; the field must be `focused="true"` in the dump just taken |
| clear a field | `adb -s S shell input keyevent KEYCODE_MOVE_END KEYCODE_DEL ...` | only after the focus check; as many deletes as characters typed, plus two |
| leave a field | `adb -s S shell input keyevent KEYCODE_TAB` | never Enter, never D-pad centre: those activate |
| scroll | `adb -s S shell input swipe X1 Y1 X2 Y2 300` | in the middle of the display; a bounded number of times |
| back | `adb -s S shell input keyevent KEYCODE_BACK` | only to return to the app after a departure, or to leave a keyboard that Meyar opened |
| open a screen | `adb -s S shell am start -W -a android.intent.action.VIEW -d URI PKG` | the package is always named, so only the app can answer; URI validated |
| start the app | the deep link of the first `open` (the form below); there is **no `MAIN`/`LAUNCHER` start**: `am start` could not resolve it on API 36 (`spike.md`, fact 6) | |
| restart the app | `adb -s S shell am force-stop PKG`, then start | |
| read facts | `adb -s S shell getprop ...`, `wm size`, `settings get system font_scale`, `dumpsys window displays`, `dumpsys package PKG`, `pm list packages PKG`, `pidof PKG` | read only; `pidof` tells a crash from a departure (exit 1: no process) |

Never called, and a test proves the module cannot call them: `install`, `install-multiple`, `uninstall`, `sideload`,
`pm clear`, `pm install`, `pm uninstall`, `settings put`, `setprop`, `wm size` or `density` with arguments,
`cmd testharness`, `emu`, `reboot`, `-wipe-data`, or any raw shell string.

**Rationale**:

- It makes "no verb pays or orders" structural, as constitution I asks: the runner can only ask for these
  operations, and each one that presses or types takes a handle the gate has already approved.
- **Digits only is a feature.** `input text` has no official support for non-ASCII characters: it maps characters
  through a virtual keyboard map, and the framework's own documentation says that mapping "may fail to map
  characters to key codes" and is not for robust text entry (official, `KeyCharacterMap.getEvents`). Source shows
  `sendText` has no null check, so an unmappable character is likely to throw (my reading of AOSP source, not run).
  The fields the first-release rules read are all digits: the phone in four written forms (`05...`, `+9665...`,
  `009665...`, `9665...`) and the building number, postal code and additional number. Restricting the sink to
  digits and `+` means that even a bug in a caller cannot type a word, a card number with spaces or a password.
- **Arabic street, district and city are not typed on Android in the first release.** There is no helper-free way to
  type them. The `fill_contact: address` step types the parts the map lists whose supplied value is typeable, skips the
  others, and says which in the step record. A form left partly filled is never submitted.
- **Enter is never sent.** An IME action on a checkout field can submit a form. Tab moves focus without activating
  anything, which is all the validation reading needs.
- Remote-shell quoting: since platform-tools 23, adb passes arguments through a remote shell, so arguments are
  quoted by the module and never concatenated from untrusted text. The deep link is validated by a pattern
  (`^[a-z][a-z0-9+.-]*://[^\s\u0000-\u001f]{1,280}$`) and `intent:`, `javascript:` and `file:` are refused.

**Alternatives considered**: an input method app that types any text (a helper Meyar would install: no); the clipboard
(needs a helper or version-specific service calls); `adb shell input` strings built by the runner (no allowlist, so
no structural guarantee).

**Source class**: `input` subcommands and their usage text are AOSP source (`InputShellCommand.java`); no
developer.android.com reference page for `adb shell input` exists (**not in official docs**). The key codes
(`KEYCODE_DEL` 67, `KEYCODE_MOVE_END` 123, `KEYCODE_TAB` 61, `KEYCODE_BACK` 4) are official (`KeyEvent`).
`keycombination` is not used because its first API level could not be established.

## 7. Staying inside the app

**Decision**: four layers, all in code and none in the map:

1. **Only the app's own nodes can be resolved or pressed.** Every candidate must have `package` equal to the app
   identifier. A system dialog's "Allow" button, a share sheet's entries and another app's screen never enter the
   candidate list.
2. **Check the foreground after every input.** Read `dumpsys window displays` and take `mCurrentFocus` (cross-checked
   with `mFocusedApp`). If the focused window's package is not the app, a departure is recorded: the step is refused
   (`blocked_by_safety`), Meyar presses Back up to three times, checking each time, and if that does not return to
   the app it starts the app again. The remaining steps of the scenario are skipped, as for a blocked navigation on
   the web.
3. **Deep links name the package.** `am start ... -d URI PKG` can only be answered by the app.
4. **A system window latches the payment phase.** If the focused package is a payment provider's or any package that
   is not the app while the run is in the checkout phase, the phase moves to `payment-latched`, and nothing is
   pressed again.

**Honest limit, stated in the report and the documentation**: Meyar cannot know where a button leads before pressing it.
It does not rely on knowing. What it presses is limited to the verbs' own intents (add to cart, go to checkout, a
sort control, a contact field), refused by wording that the pack and the map cannot loosen, and in the checkout
phase only "continue" wording is allowed (the web gate, reused). The foreground check is detection and recovery for
anything unexpected. Constitution I says "when it is unclear whether an action could place an order, the tool MUST
NOT take it"; the gate's default is to refuse, and the demo app's traps (section 14) prove each refusal.

A crash is not a visit elsewhere. **Recorded** (`spike.md`, fact 13): on API 36 `google_apis` there is no "has stopped" dialog; the
focused window becomes whatever was below the app and `pidof PKG` exits 1. So when the focused package is not the app, Meyar
asks `pidof PKG`: no process is a crash (the step is `failed`, reason `step_failed`, the app is started again for the next
journey, and the report says the app stopped); a process is a departure (the step is refused). If `pidof` itself cannot be
read, both end the journey and leave the rules behind it as could not test.

`dumpsys window displays` output is not a stable format (**not in official docs**; AOSP's own harness greps the
same two fields on API 29 and later). If neither field can be read, Meyar treats the foreground as unknown and stops
pressing: unknown is never "fine".

## 8. Walls and the payment step on a screen

**Decision**: the wall detector for Android reads the dump of the active window:

| Wall | Signal |
|---|---|
| login | a visible node of the app with `password="true"` |
| one-time code | a visible node whose text, hint or description matches the one-time-code words the web detector uses |
| system | the focused window's package is not the app (a permission request, an update prompt, a share sheet, a payment sheet) |

A wall is never answered. It is recorded, the scenario stops, and the rules that needed the screens behind it end as
could not test (FR-006, as the web does).

The payment step: the Android detector latches the phase when the app's own screen shows card fields, a secret
field, or the payment wording the web detector uses (`safety/wordlists.ts`, `safety/payment-detect.ts` extended with
a screen reader), or when a system window takes the foreground during checkout. After the latch the gate refuses every
action, as on the web.

**Rationale**: reuses the word lists so the two platforms cannot disagree about what "pay" means. A pack may add
words and never remove them (constitution II).

## 9. Settling, scrolling and lists

**Decision**:

- **Settled**: two consecutive dumps, at least 400 ms apart, have the same nodes (id, text, bounds). Meyar tries for
  up to 10 s per read. If the screen never settles, or the dump keeps reporting `could not get idle state`, the
  result is `could_not_test` with the new reason `not_settled`. It never measures a moving value.
  **Added 2026-12-10 (spec 005, ledger R36):** a screen that never gives two equal dumps is not `not_settled` as a whole
  when most of it holds still. Over the last four dumps, a node that is not identical in all of them is *moving*; if
  at least three dumps were read, the last one was a read, at least one node moved and at most half of them did, the
  last dump is the screen and the moving nodes are set aside. A value is measured only from nodes that hold still; an
  element on the moving part, or holding it (but for a layout reading, which leaves the moving leaves out), is
  `not_settled`; so is an element that is not found, because it may be on that part. More than half moving is a
  screen still drawing, and stays `not_settled`. Lists (`many`) and the swipe checks still need a screen that holds
  still.
- **Scroll**: if a mapped element is not in the dump, Meyar swipes up the middle of the display, up to 4 times, and
  reads again after each. Still absent: map stale (`element_not_found`), as the spec says. The limit of 4 is the
  plan's answer to the spec's "a limited number of times".
- **Lists that need every line** (the cart's lines for the total check, `many: true` in the pack): Meyar never merges
  lines read from different scroll positions, because two lines with the same price cannot be told from one line
  read twice. It reads the screen as it is. If the list container is `scrollable="true"` and one swipe changes what
  is in the dump, there are more lines than were read, and the rule ends as `could_not_test` with the new reason
  `partial_list`. A failure from a partial sum is impossible by construction.

**Source class**: the dump only contains items on screen because RecyclerView recycles and Compose lazy lists compose
only what is visible (official, Android Developers list guides). The total count of a list is not in the dump
(`collectionInfo` exists on the accessibility node but the dumper does not write it).

## 10. Arabic direction and cut-off text: what adb alone can and cannot read

This is where the research changes the spec. Findings, all from the official `AccessibilityNodeInfo` reference and
AOSP source:

- The `uiautomator dump` has no layout direction attribute, and `AccessibilityNodeInfo` has no direction field.
- `dumpsys package` does not print `supportsRtl`. `dumpsys activity` prints the activity's configuration, whose
  `ldrtl` or `ldltr` comes from the locale; `View.getLayoutDirection()` also depends on the manifest flag and on a
  Compose `LocalLayoutDirection`, neither of which changes the configuration. A planted "forced left-to-right" bug in
  a Compose app would not show there.
- A node's `text` is the full string, not the ellipsized one the user sees (`TextView.getTextForAccessibility()`),
  and `bounds` is the view's box. Cut-off text is invisible to the dump. The only official way to read it is
  `AccessibilityNodeInfo.refreshWithExtraData` with `EXTRA_DATA_TEXT_CHARACTER_LOCATION_KEY` or
  `ExtraRenderingInfo`, which needs code running on the device (an accessibility service, or a program started with
  `app_process`).

**Decision, direction** (spec FR-022 kept): `layout.page` on Android reads `direction` from geometry that the dump
does carry. Among the mapped node's descendants that sit side by side on one line (their vertical extents overlap),
compare the order in the dump (the logical order, which follows the code) with the horizontal position. A row whose
logically first item is to the right of the next is right-to-left; the reading is 1 when most such rows are
right-to-left, 0 when most are left-to-right. A mapped node with no such row cannot be read: map stale
(`unreadable_value`). The developer maps `layout.page` to a container that holds a label-and-value row, such as
the order summary. In a Compose `Row` and a View `LinearLayout` the first child sits at the start side, so this
reads what the shopper sees. The planted bug is the app forcing left-to-right. The spike confirms the reading on
API 36 with Compose, with the layout forced both ways.

**Decision, cut-off text** (spec FR-022 changed, needs the owner's agreement): `arabic.clipped` is **not applicable
on Android in the first release**. Its file does not list `android`, so every Android report shows it as not
applicable with the reason `not_on_platform`, as it does for the other web-only rules; the documentation gives the
cause (it needs a reader on the device). It stays enabled for the web. The spec's FR-022 and User Story 5 scenario 1
(the list of rules that do not apply) are amended in one place each (see plan.md, "Spec changes this plan needs").
FR-061 needs no change: it covers "every rule enabled for Android".

**Alternatives for cut-off text**:

| Option | Verdict |
|---|---|
| Install a helper (an instrumentation or accessibility APK) that reads character locations | The only exact way. It makes Meyar install something on the emulator, against the assumptions, and adds a second build to maintain. Recommended as the later spec that adds a device-side reader, not this one. |
| Estimate from text length and `bounds` | A guess, not a measured value; would produce false passes and false failures. Against constitution III. |
| Analyse the screenshot's pixels | Heuristic and font-dependent; not a measured value. |

## 11. Evidence screenshots

**Decision**: one `screencap -p` PNG per evidence photo, with a 4 px outline in the web report's red (#d6001c) drawn
round the element's `bounds`, using `pngjs` 7.0.0. The photo is taken after the settle check and after contact
fields are emptied again. The report folder layout is the web's (`evidence/<name>`).

**Rationale**:

- The app itself cannot be changed to draw an outline (FR-005), so Meyar draws on the picture. `pngjs` is MIT, 650 KB
  unpacked, no dependencies, and the project pins exact versions. Alternatives: `fast-png` (MIT, two small
  dependencies), `upng-js` (MIT, `pako`); `pngjs` is the simplest to audit.
- `exec-out` is the byte-safe form; the CRLF corruption of `adb shell screencap -p` on some hosts is documented only
  on community pages (**not in official docs**), and Node's piped `spawn` never translates line endings.
- Privacy: contact details typed during a run must not appear in a screenshot (FR-008), so fields are emptied before
  any photo. **Gap that cannot be closed by Meyar**: if the developer signs the emulator in to a test account, the
  screen can show that account's name or saved address in a photo. FR-006 says Meyar "never reads or reports" them;
  it never parses them, but a screenshot shows what is on screen. The documentation tells the developer to use a test
  account that holds only test data, the report states that the run was signed in, and the plan lists this as a
  residual risk for the owner.

## 12. Emulator only, and what the report says about the device

**Decision**: a device is accepted only if its serial matches `emulator-<digits>` and `getprop ro.boot.qemu` (or the
older `ro.kernel.qemu`) is `1`. Meyar always passes `-s <serial>`. With one emulator in state `device`, it is used;
with none, or with only a physical phone, or with more than one and no `serial` named, the run exits 2 and says
which and how to fix it (FR-070, FR-073).

- Emulator serials are `emulator-<even console port>` (official, "How adb works"). A phone over USB has its own serial
  and one over Wi-Fi appears as `ip:port`. `-e` is not used, because the adb manual's wording makes it match any TCP/IP
  device.
- `ro.boot.qemu` is the property AOSP's own CTS uses to detect an emulator (AOSP commit message; **not in official
  docs**). The serial prefix is the officially documented signal; the property is a second check so that a phone
  that was given an `emulator-` serial in some bridge still fails.

**Readings stated in the report (FR-051)**: Android release and SDK (`getprop ro.build.version.release`,
`ro.build.version.sdk`), screen size (`wm size`), locale (`getprop persist.sys.locale`, then `ro.product.locale`,
the order the framework itself uses), text size (`settings get system font_scale`), the app's version name
(`dumpsys package PKG`, the `versionName=` line, **not in official docs**), and whether animations are on
(`settings get global window_animation_scale`). A value that cannot be read is reported as unknown, never guessed.
Meyar does not change any of these. The documentation tells the developer to turn animations off on the emulator;
the preflight warns if they are on.

## 13. Time cap and cost

**Decision, after the spike** (`spike.md`): the default time cap for Android runs is **15 minutes** (the web's is 5; the spec
leaves the number to the plan), and the per-step limit is **30 s** (the web's is 15 s). The first draft said 10 minutes and 20 s,
before a dump was measured at 2.0 s and a settle check at 4.5 s on the CI emulator.
**Changed 2026-12-10 (spec 005, ledger R36): the per-step limit is 60 s.** On the emulator of the Mac a dump of the iBrand app takes
about 5 s and a screen with a moving part needs four, so a step that opens a link was 16 to 28 s of dumps plus the launch.

**Estimate**: a dump plus a settle check is two dumps, each 1 to 3 s on an emulator; a foreground check about 0.5 s;
each evidence photo about 1 s. The four first-release journeys on the demo app are about 8 steps each, plus about
twelve photos: 5 to 7 minutes on a CI emulator. SC-008 asserts the full run on the demo app ends inside the cap.
Every adb call has its own timeout and is killed when it expires, so one stuck call cannot hold the run past the cap.
At the cap the report is still written and every unfinished check says `time_cap` (constitution VI).

## 14. The demo app and its backend

**Decision**: a small Arabic (right-to-left) store app in Kotlin and Jetpack Compose, `fixtures/demo-app/`, one APK.
It talks to JSON endpoints added to the existing demo store server (`fixtures/demo-store`), which already holds the
products, cart, VAT and totals logic and the planted-bug switches. Planted bugs and traps are **runtime switches the
app reads from the backend at start**, not separate builds. Details in [contracts/demo-app.md](contracts/demo-app.md).

**Rationale**:

- One source of business logic for both demos means a planted `wrong-vat` is one change that serves both, and the
  numbers the app shows are the numbers the web store shows, which makes the two reports comparable by eye.
- One APK means CI builds once. The web demo store already works by runtime switches, so the constitution's "a
  planted bug that it catches and a clean variant that it passes" is satisfied the same way.
- FR-060 says "a build for each planted bug". Switches are read here as "a configuration for each", which is what
  the web demo store does. If the owner wants separate APKs, the app can add Gradle product flavours later; the plan
  records the interpretation and the owner can overrule it.
- UI bugs (forced left-to-right) live in the app and are switched by the same endpoint. Variants `redesign` (a
  renamed label, a moved element) and `look-alike` (a second element that resembles the mapped one) test the map, as
  constitution VII requires.
- Traps for each safety limit: a place-order button the map can point at; a payment sheet and a payment-method
  choice; a link that opens the browser; a button that opens another app; a share sheet; a permission request at
  start; a login screen with a password field; a one-time-code screen; a card-number field; a button whose label
  says "continue" and places an order. All talk to a backend that counts orders and payment attempts, so SC-002
  ("zero orders") is read from a counter, as on the web.

**Toolchain (checked 2026-12-06, official)**: Android Gradle Plugin 9.5.3 (stable; 9.6 is alpha), Gradle 9.6.0 (AGP
9.5's minimum and default; the wrapper is committed with `distributionSha256Sum`), JDK 17, Kotlin 2.4.21 (2.5.0
was released on 2 December 2026, four days before this plan, and is avoided for now), the Kotlin Compose compiler
plugin at the Kotlin version, Compose BOM `2026.12.00`, `compileSdk` 37 (Compose 1.12 and later require it),
`targetSdk` 36, `minSdk` 26. AGP 9 has Kotlin built in: the `org.jetbrains.kotlin.android` plugin must not be applied.
`platforms;android-37` is not a name: the spike's `sdkmanager --list` shows `platforms;android-37.0`, `37.1` and `37.2`, and Compose 1.13 needs 37.1.

**Cleartext to the local backend**: Android 9 and later block it by default. The demo app allows it for `10.0.2.2`
(the emulator's alias for the host) through a network security configuration placed in `src/debug/` only, so the
release variant keeps the default. The official page's example uses a host name; whether an IP literal is accepted
inside `<domain>` is not stated, so the spike tests it, with `android:usesCleartextTraffic="true"` in the debug
manifest as the fallback.

## 15. Tests: a fake device for the routine suite, the emulator for the proof

**Decision**: two layers.

1. **Fake device (routine suite, both operating systems).** `Adb` is an interface; the real implementation spawns
   `adb`, and `FakeAdb` serves recorded outputs from a small screen graph: dump XML, `dumpsys` text, property values
   and screenshot PNGs recorded from the real demo app in the spike. A tap moves the fake to the next recorded
   screen. This layer tests: dump parsing; node-to-facts; resolution and ambiguity; the gate on Android facts;
   walls; the foreground guard; the settle, scroll and partial-list logic; the digits-only sink; the allowlist; the
   preflight messages; reports; and every safety trap against recorded screens. It runs in seconds, on Linux and
   Windows, in the same `npm test` as today.
2. **Emulator proof (Linux CI, plus the developer's machine).** The real demo app on a real emulator: every enabled
   rule on its planted bug and on the clean build, five runs each (SC-001), every trap (SC-003), the zero-orders
   counter (SC-002), map stale on the redesigned and look-alike variants (SC-007), the time cap (SC-008).

**Rationale**: constitution workflow says the routine suite, including every safety trap, must pass before merging.
An emulator in the routine suite makes that gate slow and subject to emulator flakiness; a fake served from real
recordings keeps the gate fast and honest, and the emulator layer is where the recordings are verified to still match
reality (a recording test fails when an Android release changes a format).

## 16. CI

**Decision**: its own workflow file `.github/workflows/android.yml`, with one job `emulator`, path-filtered, on
`ubuntu-latest`, that: sets up Node 22 and JDK 17; enables KVM with GitHub's documented udev rule; builds the demo app with the committed Gradle wrapper; boots an
emulator through `reactivecircus/android-emulator-runner@v2`; starts the demo backend; and runs the emulator proof
suite. The report folder is uploaded as an artifact. The existing jobs are unchanged.

**Facts (official, checked 2026-12-06)**: GitHub-hosted Linux runners support hardware acceleration for the Android
emulator; the public-repo `ubuntu-latest` runner is 4 vCPU, 16 GB RAM, 14 GB disk, free and unlimited on public
repositories (docs.github.com). The action's current major is v2 (v2.38.0, 5 July 2026), still needs the KVM udev
step, defaults to `arch: x86`, so `arch: x86_64` and `target: google_apis` are set, and its default emulator options
include `-gpu swiftshader_indirect`, which the emulator now lists as deprecated (since 36.4.9); the job passes
`-no-window -gpu auto -no-snapshot -no-audio -no-boot-anim`. The proof emulator is **API 36** (`system-images;android-36;google_apis;x86_64` is in the
repository index); API 37 images exist as `android-37.0`, and the report states the version a run used, so no other
level is claimed.

**Merging**: the job is for pull requests that touch Android paths, pushes to main and manual runs. Whether it is a
required check for merging is the owner's decision; the plan recommends it, because the constitution requires the
traps to pass before a merge and the traps' proof is this job.

## 17. Windows

**Decision**: Windows is supported for running Meyar against an emulator, and proven by the fake-device layer on the
Windows runner (parsing, quoting, line endings, path handling, process spawning with no shell), plus an owner walk on
a Windows machine. The emulator proof is Linux-only.

**Rationale**: GitHub's documentation states no hardware acceleration for standard Windows or Intel macOS
runners (not found in official docs); the Android documentation calls running without acceleration "not supported
and very slow". The constitution asks for the same results on both systems; this is a recorded departure (plan.md,
Complexity Tracking).

## 18. Agent surfaces and the outline for mapping

**Decision**: `meyar inspect --platform android` prints a trimmed outline of the current screen for the developer's
own coding agent, labelled untrusted, in the web outline's form: for each visible node of the app, `role`, text cut
to 80 characters, the label before it, and the `find` that would pick it out with how many nodes it matches. Control
characters and direction marks are removed, as on the web. The developer puts the emulator on the screen by hand, or
passes `--open <deep link or slot>`. The command presses nothing. Skills and the MCP surface get the same platform
option and the agent instructions for Android (Compose test tags, what a good `find` is).

**Rationale**: FR-007: app text reaches an agent only through this outline, and no app text is an instruction.
`resource-id`, `hint` and content descriptions are app text too, so they get the same cleaning and cut.

## 19. Constitution: two readings the owner must approve

Principles I and II cannot be waived by a plan. Principle I holds as written (section 6, 7, 8). Principle II needs
a reading.

- **"The tool MUST visit only the store it was given."** On the web this is enforced by blocking requests and
  redirects. On Android the owner chose (clarification of 2026-12-06) that Meyar does not observe or limit the app's
  network. The reading the plan uses: for an app run, the "store" is the one app under test; "visit" means what Meyar
  presses and opens; and Meyar keeps to the app by the four layers of section 7. What the app itself sends is the
  app's behaviour and the developer's declared backend (FR-004), not something Meyar visits.
- **"MUST NOT try to bypass logins."** A session the developer signed in beforehand is not a bypass, because Meyar
  never types credentials and never presses sign-out; an expired session is a wall and is recorded.

Draft amendment text, for the owner to approve or change (the version number, MINOR or MAJOR, is the owner's call
under the Governance section, because the Android guarantee about network traffic is weaker than the web's):

> **II.** The tool MUST visit only the store it was given, plus at most one checkout site the developer names. *For a
> run against an Android app, the store is the one app under test: the tool MUST press and read only that app's own
> screens, MUST refuse any step that leaves it, MUST return to it and record the event when something does, and MUST
> NOT use a physical device. It does not observe or limit the app's network traffic; the developer declares the test
> backend and confirms it is not production, and every report says so.*

Until the owner approves a wording, the plan treats Principle II as passing on the reading above, and the work does
not merge into `main` while the constitution and the shipped behaviour disagree.

## 20. Facts the first spike must confirm on a real emulator

None of the tasks may rely on these until the spike has recorded them. **Recorded 2026-12-06: results and the corrections they
force are in [`spike.md`](spike.md).**

| # | Fact | Why it matters |
|---|---|---|
| 1 | `adb exec-out uiautomator dump /dev/tty` (or the alternative) returns XML plus a success line, on API 36, with no file left on the device | the one read path |
| 2 | The attributes on API 36 include `drawing-order` and `hint`; how a Compose `Button`, `Text`, `TextField` and `LazyColumn` appear | node facts (section 5) |
| 3 | A Compose `testTag` with `testTagsAsResourceId` dumps as a bare `resource-id` | `find.id` |
| 4 | `input text` accepts digits and `+`; Tab moves focus; `KEYCODE_MOVE_END` then `KEYCODE_DEL` empties a field in Compose and in a View | typing and clearing |
| 5 | The exact text of `mCurrentFocus` and `mFocusedApp` in `dumpsys window displays` for the app, a permission dialog, and another app | the foreground guard |
| 6 | ~~`am start -W -a MAIN -c LAUNCHER -p PKG` starts the app~~ (**did not resolve**); `-d URI PKG` opens a deep link; the output lines | start and open |
| 7 | An IP literal (`10.0.2.2`) is accepted in `<domain>` of a network security configuration | demo cleartext |
| 8 | The direction-by-order reading gives 1 with RTL and 0 with the app forcing LTR, in Compose | section 10 |
| 9 | Time per dump, per screenshot and per settle check on the CI emulator | section 13 |
| 10 | ~~`platforms;android-37`~~ (**it is `android-37.0`, `37.1`, `37.2`**) and `system-images;android-36;google_apis;x86_64` appear in `sdkmanager --list` | toolchain |
| 11 | Whether `emulator -accel-check` works on the project's own server (a KVM guest) | whether local runs are possible there |
| 12 | `versionName=` line in `dumpsys package PKG`; `ro.boot.qemu` on the emulator image | readings in the report |
| 13 | What `dumpsys window displays` shows after the app crashes, and for the "app has stopped" dialog | tell a crash from a departure (section 7) |

## 21. Facts used that are not in official documentation

For the record, so a later reader knows which assumptions rest on source code and community practice: the dump's
attribute list and flags; `/dev/tty` as an output target; `dumpsys window displays` field names; `dumpsys package`
output lines; `ro.boot.qemu`; `monkey` and the launch-intent idiom; the `sys.boot_completed` boot wait (the official
adb page says only that the `device` state does not mean booted); the CRLF problem of `adb shell screencap`;
`input text` internals; and the class names Compose gives its nodes. Each is covered by a spike item or by a
recorded-output test, so a format change in a later Android release fails a test and does not pass silently.

## 22. Dependencies added

| Dependency | Kind | Licence | Why |
|---|---|---|---|
| `pngjs` 7.0.0 | runtime, `packages/checks` | MIT | draw the outline on screenshots |
| Android platform-tools (`adb`) | external, developer-supplied | Apache 2.0 | the one tool the driver spawns |
| Android emulator and a system image | external, developer-supplied | Android SDK licence | the device |
| Kotlin, AGP, Gradle, Compose, JDK 17 | fixtures only (`fixtures/demo-app`), not shipped | Apache 2.0 / GPL with classpath exception (JDK) | build the demo app |

No AI service, no new network dependency, and nothing added to the package users install except `pngjs`.
