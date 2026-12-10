# Contract: `ios` on rules and journey templates

**Spec**: FR-020 to FR-024, FR-041, FR-043 | **Constitution**: V | **Builds on**: `specs/003-android-app-testing/contracts/rules-and-templates.md`, unchanged except as written here

## 1. The field

`applies_to.platforms` already exists in every rule and journey template (spec 003). Its allowed values become
`web`, `android` and `ios`. Nothing else about a rule file changes, and one file still serves every platform
(FR-021).

```yaml
# packs/sa-commerce/rules/checkout.vat.yaml (after this feature: one word added)
applies_to:
  countries: [SA]
  platforms: [web, android, ios]
```

Rules for the field, unchanged: the list may not repeat a platform; a file with no `platforms` is for the web only
(FR-020); the schema message for a bad value becomes `each platform once: web, android, ios`.

A rule that lists `web, android` and not `ios` is shown on an iOS run as **not applicable**, reason
`not_on_platform`, in the report. It is never dropped. A rule never gains `ios` by itself: its author adds it, and
the demo app proves it first (FR-061).

## 2. Which files change in the first release (YAML only, FR-022, FR-023)

The same eleven rules as Android. Each already has a planted bug that the backend serves; the iOS demo app reads the
same switches, so no new bug is invented (contracts/demo-app.md §4).

| Rule | iOS | Planted bug on the demo app |
|---|---|---|
| `checkout.vat` | yes | `wrong-vat` |
| `checkout.vat-shown` | yes | `no-vat-line` |
| `checkout.prices-include-vat` | yes | `vat-on-top` |
| `checkout.totals` | yes | `wrong-totals` |
| `payments.mada` | yes | `no-mada` |
| `checkout.phone` | yes | `rejects-966` |
| `checkout.building-number` | yes | `rejects-address` |
| `checkout.postal-code` | yes | `rejects-address` |
| `checkout.additional-number` | yes | `rejects-address` |
| `catalogue.sort` | yes | `broken-sort` |
| `arabic.direction` | yes | `ltr-layout` (in the app: the UI is forced left to right) |
| `arabic.clipped` | **no**: cut-off text cannot be told apart from text that fits by anything the accessibility tree holds (research 9); the reader on the device is a later spec shared with Android | none |
| `arabic.overflow` | no: a web-page notion | |
| `trust.returns` | no: read from served HTML | |
| `search.spelling` | no: needs a search journey the app does not have yet | |

| Template | iOS |
|---|---|
| `product-to-checkout`, `checkout-contact-forms`, `sort-by-price`, `arabic-pages` | yes |
| `two-products-to-checkout`, `search-arabic-spelling` | no |

That is 11 rule files and 4 template files, each gaining one word. `elements.yaml` is shared and not copied (FR-021).
SC-005 is a test: it adds `ios` to a rule by editing only that YAML file and shows that no engine file changes.

## 3. Readings per element type on iOS

As on Android (003 contracts/rules-and-templates.md §3), with these notes:

| Type | Reading |
|---|---|
| `money`, `text`, `count` | as Android: the text of the element, read by the same parsers |
| `link` | an app has no link target: a rule that needs one does not apply to iOS |
| `action`, `field` | the node's facts, for the gate; `rejected` from the mapped `error` find |
| `layout` | `direction` only, from the order and the frames of side-by-side items (research 9). `overflow` and `clipped` have no iOS reading |

## 4. Reasons shown in reports

No new reason code is needed. `not_on_platform`, `not_settled` and `partial_list` exist and keep their texts. (One was
added later for both app platforms, `not_on_page`, ledger R40: see spec 003 `rules-and-templates.md`.) The
text of `not_on_platform` says "this platform"; it does not name Android, so it reads correctly for iOS.

New reason texts, for the failures only iOS has (bilingual, fixed, never text from the app; subject to the existing
Arabic review):

| Code | Arabic | English |
|---|---|---|
| `helper_unavailable` | تعذّر تشغيل المساعد على المحاكي، فلم تُقرأ الشاشة | The helper could not run in the Simulator, so the screen was not read |
| `persona_mismatch` | إعدادات المحاكي لا تطابق الشخصية المعتمدة | The Simulator's settings do not match the approved persona |

(`persona_mismatch` is printed with the condition, what was asked and what was read; it stops the run before any
press, so no rule ends with it. It is listed here because the run's error text uses the same words.)

## 5. Journey proposals for iOS (FR-041, FR-043)

`meyar scenarios propose --platform ios` uses the templates that include `ios` and whose slots the `ios` part of the
map defines. A template that fits but lacks a slot is listed with the reason. At most 8 journeys are written to the
proposal file and none is run. Each proposed iOS journey carries `platform: ios`.

A run reads only the journeys of its own platform. Ids stay unique in the whole scenarios file (003 ledger). A
journey of another platform is neither run nor changed by `approve`.
