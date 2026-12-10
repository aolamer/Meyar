# Contract: what an iOS report says

**Spec**: FR-010 to FR-012, FR-044 to FR-046, FR-050 to FR-054, FR-006, FR-004, FR-008, FR-075, User Stories 6, 7 and 8 | **Data**: [data-model.md](../data-model.md) §9 | **Builds on**: `specs/003-android-app-testing/contracts/report-android.md`, unchanged except as written here

An iOS report is the web's report with the platform, the app and the Simulator stated. Formats, files, the score, the
coverage, the severities and the "not legal advice" notice are unchanged. **A web report and an Android report do not
change at all** (SC-006). Sections 1, 4, 6 and 7 of the Android contract (files, evidence, comparison, failure behaviour)
hold for iOS with "Simulator" for "emulator".

## 1. JSON additions

```json
{
  "reportVersion": "1.0",
  "platform": "ios",
  "store": "dev.meyar.demo.store",
  "app": { "id": "dev.meyar.demo.store", "versionName": "1.0", "build": "1" },
  "environment": {
    "device": "iPhone 17",
    "udid": "5C2E8F0A-1B2C-4D3E-8F90-A1B2C3D4E5F6",
    "iosVersion": "26.5",
    "xcode": "26.6",
    "screen": { "width": 1206, "height": 2622, "scale": 3 },
    "language": "ar-SA",
    "textSize": "large",
    "appearance": "light",
    "helper": { "name": "MeyarHelper", "version": "0.1.0" },
    "appLanguageRead": false
  },
  "backend": { "url": "http://127.0.0.1:4100", "confirmedNotProduction": "2026-12-07", "signedIn": false },
  "leftApp": [],
  "profile": { "...": "as the web", "platform": "ios" },
  "results": [ "as the web" ],
  "steps": [ "as the web" ],
  "blockedNavigations": [],
  "evidence": [ { "element": "checkout.vat", "page": "checkout", "file": "evidence/checkout.vat.png" } ]
}
```

A value that could not be read is the string `"unknown"` in its place. `udid` is the Simulator's identifier (it names a
test device, not a person). `appLanguageRead` is always `false` in the first release (research 8). A `leftApp` entry is
`{ "scenario", "step", "bundle": "<the bundle identifier the shopper was found in, or null>" }`: the guard needs no name
for the app in front (research 4), so `bundle` is `null` unless a later reading provides it, and the field is never
filled from app text.

`persona`, when a run is under one, is the record of spec 004: its id, its conditions, and `verified`: `["viewport",
"language", "dark_mode", "text_size"]` with `applied: []`. The report states, in both languages, that the Simulator was
prepared by the developer and that Meyar changed nothing.

## 2. What the reader sees (Arabic and English)

At the top of the HTML report and in the terminal summary, in this order: the platform; the app, its version and build;
the Simulator (device, iOS version, screen size, language, text size, appearance); **the helper** (name and version) and
the Xcode it was built with; the profile; the persona, when there is one. Under them, **always**, the fixed backend
statement of Android §3 (unchanged, with the declared URL), and when `signed_in` is true the same two lines about the
sign-in and the photos.

The helper line is fixed text, in both languages:

| | Text |
|---|---|
| English | This run used Meyar's own helper inside the iOS Simulator (`MeyarHelper <version>`) to read the screen and press where Meyar's checks allowed. The helper decides nothing. Your app was not changed. |
| Arabic | استخدم هذا الفحص مساعدَ معيار الخاص داخل محاكي iOS (`MeyarHelper <version>`) لقراءة الشاشة والضغط حيث سمحت فحوص معيار. المساعد لا يقرر شيئًا، ولم يُغيَّر تطبيقك. |

Warnings, as lines under the header, when true: the language is not Arabic, or the text size is not the default (`large`),
because a direction result is read against them; **the app's own language setting, if one was set, was not read**
(research 8); the iOS version is not one the proof used. Not-applicable rules are listed with their reasons:
`not_on_platform` for a web-only or Android-only rule, as the web, with `arabic.clipped` among them.

A departure is a section "Left the app", as Android §3, with the sentence *Meyar returned to the app and recorded this.
The step was refused.* A system window (a permission alert, a payment sheet) is a wall: the section "Walls" lists the
scenario and step with the fixed reason *a system window was in front*, never any text from it.

## 3. JUnit

One test case per rule, as the web. The suite name is `meyar.ios.<bundle id>`; properties carry `platform`, `iosVersion`,
`device` and `appVersionName`. `not_applicable`, `could_not_test` and `map_stale` cases are skipped with their reasons;
only `fail` is a failure.

## 4. The dashboard, the path record and the AI layer (FR-054, User Story 7)

| Thing | What an iOS run provides |
|---|---|
| `path.json` and the plain picture of each screen (spec 004) | written by the iOS surface through `screenPicture` and `pressPoint`, with press positions as fractions of the picture, exactly the shape an Android run writes, so the dashboard shows screens and presses with no change to its reader beyond the platform label |
| Dashboard | shows the run with platform `ios` (the type is `web \| android \| ios`; a report whose platform is `ios` is never shown as `web`, SC-010); two runs of two personas are shown side by side, never merged |
| AI layer | sends only the pictures a run saved, taken before any contact detail was typed, to the model the developer named, as for the other platforms; the report's disclosure names the model and what it saw; the layer's own commands take the platform from the report |

## 5. Contact details and untrusted text

The contact details typed in a run appear in no report, log, screenshot or prompt (FR-008). Element labels, values and
identifiers are untrusted app text: they appear in the report only as the web's element values do, escaped, and never
as markup or instructions (FR-007). Nothing read from a system window (SpringBoard) is ever stored: the helper reports only
a kind (`alert`, `sheet`, `unknown`).
