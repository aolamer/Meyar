# Contract: platforms on rules and journey templates

**Spec**: FR-020 to FR-024, FR-041, User Story 5 | **Data**: [data-model.md](../data-model.md) §5, §8 | **Research**: 3, 10

## 1. The field

```yaml
# packs/sa-commerce/rules/checkout.vat.yaml (after this feature: one line added)
applies_to:
  countries: [SA]
  platforms: [web, android]
```

- `platforms` is a non-empty list of `web` and `android`, in any order, without repeats.
- Absent means `[web]`. A rule file that lists no platform is exactly as valid and as web-only as it is today.
- A rule with `applies_to` that gives only `platforms` is valid: the existing "give at least one of ..." check lists
  `platforms` among the accepted keys.
- Evaluation order inside `evaluateRule`: out of scope, then **platform**, then the rest of `applies_to`. A rule that
  does not apply to the run's platform is `not_applicable` with the reason `not_on_platform`. It is in every report.
- The same field, with the same meaning, on journey templates (`packs/<id>/scenarios/<id>.yaml`).

## 2. Which files change in the first release (YAML only, FR-023)

| Rule | Android | Planted bug on the demo app |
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
| `arabic.direction` | yes | `ltr-layout` |
| `arabic.clipped` | **no**: cut-off text cannot be read through adb (research 10) | none |
| `arabic.overflow` | no: a web-page notion (FR-022) | |
| `trust.returns` | no: read from served HTML (FR-022) | |
| `search.spelling` | no: needs a search journey the app does not have yet (FR-022) | |

| Template | Android |
|---|---|
| `product-to-checkout`, `checkout-contact-forms`, `sort-by-price`, `arabic-pages` | yes |
| `two-products-to-checkout`, `search-arabic-spelling` | no |

A new rule or template for Android is a new YAML file with `platforms: [android]` or `[web, android]`, proven on the
demo app before it is enabled (FR-061). A test (SC-005) enables a rule for Android by editing only YAML and shows no
engine file changes.

## 3. Element definitions are shared (FR-021)

`elements.yaml` of the pack is read by both platforms and is not duplicated. An element's `type`, `label_any`,
`label_none`, `roles` and `many` mean the same on Android: the words are compared folded, `roles` are the roles of
research 5 (`button`, `textbox`, ...). Where an element is, is the map's job.

Readings per element type on Android:

| Type | Reading |
|---|---|
| `money` | the amount in the node's text, parsed by the same code; `many` sums every line on screen |
| `text`, `count`, `link` | as the web, except `link`: an app has no link target, so a rule needing one does not apply to Android |
| `action` | the node's facts, for the gate |
| `field` | facts for the gate; `rejected` from the mapped `error` |
| `layout` | `direction` only; `overflow` and `clipped` have no Android reading |

## 4. Reasons shown in reports

Every reason is a fixed code with a bilingual text (never text from the app). New texts, drafted here and subject to
the existing Arabic review:

| Code | Arabic | English |
|---|---|---|
| `not_on_platform` | لا ينطبق هذا الفحص على هذه المنصة | This check does not apply to this platform |
| `not_settled` | لم تستقر الشاشة في الوقت المحدد، فلم تُقَس القيمة | The screen did not settle in time, so the value was not measured |
| `partial_list` | القائمة أطول من الشاشة، فلم تُقرأ كل بنودها | The list is longer than the screen, so not every line was read |
| `not_on_page` | لم يثبت أن الشاشة هي الصفحة التي تبلغها الخطوة، إذ لم يظهر عليها عنصر آخر من عناصرها في الخريطة، فلم تُقَس القيمة | The screen was not shown to be the page the step reaches (no other element of that page in the map was on it), so the value was not measured |

`not_on_page` was added on 2026-12-10 (spec 005 ledger R40), for Android and iOS: an element that could be on any
screen (a `layout` element, or a find by a role alone) is read only when another entry of the same screen, with a find
that names one element, is on the screen as it is (no second look, no swipe). Its Arabic text awaits the same review
as the others.

## 5. Journey proposals for Android (FR-041)

`meyar scenarios propose --platform android` uses the templates that include `android` and whose slots the Android
part of the map defines. A template that fits but lacks a slot is listed with the reason, as on the web. At most 8
journeys are written to the proposal file; none is run. A journey that does not apply to Android is not proposed.
Each proposed Android journey carries `platform: android`.
