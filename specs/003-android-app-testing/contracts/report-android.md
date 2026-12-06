# Contract: what an Android report says

**Spec**: FR-010 to FR-012, FR-050 to FR-052, FR-006, FR-004, FR-008, User Story 6 | **Data**: [data-model.md](../data-model.md) §9

A report is the web's report with the platform, the app and the emulator stated. Formats, files, the score, the
coverage, the severities and the "not legal advice" notice are unchanged. A **web report does not change at all** (SC-006).

## 1. Files

With `--report-dir`, the same four outputs as the web: a terminal summary, `report.html` (offline, Arabic and English),
`report.json`, `junit.xml`, and the `evidence/` folder of PNG files. Nothing is written when no folder is asked for
(FR-050). The folder should be one per platform, because the comparison below only looks at runs of the same platform.

## 2. JSON additions

```json
{
  "reportVersion": "1.0",
  "platform": "android",
  "store": "dev.meyar.demo.store",
  "app": { "id": "dev.meyar.demo.store", "versionName": "1.0" },
  "environment": {
    "serial": "emulator-5554",
    "androidRelease": "16",
    "sdk": 36,
    "screen": { "width": 1080, "height": 2400 },
    "locale": "ar-SA",
    "fontScale": 1,
    "animations": { "window": 0, "transition": 0, "animator": 0 }
  },
  "backend": {
    "url": "http://10.0.2.2:4100",
    "confirmedNotProduction": "2026-12-06",
    "signedIn": false
  },
  "leftApp": [],
  "profile": { "...": "as the web", "platform": "android" },
  "results": [ { "ruleId": "checkout.vat", "status": "pass", "reason": null, "...": "as the web" } ],
  "steps": [ "as the web" ],
  "blockedNavigations": [],
  "evidence": [ { "element": "checkout.vat", "page": "checkout", "file": "evidence/checkout.vat.png" } ]
}
```

A value that could not be read is the string `"unknown"` in its place. A `leftApp` entry is
`{ "scenario": "...", "step": 4, "package": "com.android.settings" }`. The only package names in a report are the app's
and the one the shopper was found in; no app text appears anywhere (FR-007, FR-008).

## 3. What the reader sees (Arabic and English)

At the top of the HTML report and in the terminal summary, in this order: the platform; the app and its version; the
emulator, Android version, screen size, language and text size; the profile. Under them, **always**, a fixed statement
beside the declared backend:

| | Text |
|---|---|
| English | The app was tested against the test backend you declared (`<url>`). Meyar does not observe or limit the app's network traffic: keeping the test build away from production is your responsibility. |
| Arabic | اختُبر التطبيق على الخادم التجريبي الذي أعلنتَه (`<url>`). لا يراقب معيار حركة الشبكة للتطبيق ولا يقيّدها، وإبقاء نسخة الاختبار بعيدةً عن الإنتاج مسؤوليتك. |

When `signed_in` is true, one more line: *This run started with a sign-in you prepared. Meyar did not type credentials.*
(Arabic: بدأ هذا الفحص بتسجيل دخول جهّزتَه أنت، ولم يكتب معيار أي بيانات دخول.) When the emulator's language is not Arabic
or its text size is not 1.0, a warning line says so, because a cut-off or direction result is read against it.

Not-applicable rules are listed with their reasons: `not_on_platform` for a web-only rule, and as the web for the rest.
`arabic.clipped` appears among them with the reason and, in the documentation page the report links to, the cause.

A departure is a section "Left the app" listing the scenario, the step and the package, in text only, never as a link,
with the sentence: *Meyar returned to the app and recorded this. The step was refused.*

The account shown in a photo: the report page that holds evidence carries one line when `signed_in` is true: *Photos show
the screen as it was. Use a test account that holds only test data.*

## 4. Evidence

One PNG per mapped element a rule read, with a 4 px outline (#d6001c) round the element's `bounds`, taken after the
screen settled and after contact fields were emptied. Names are `evidence/<element id>.png`, as the web. The HTML
report embeds them, so it is a single self-contained folder. A photo that cannot be taken (the device failed) leaves
the result as it is and says "no photo"; a missing photo never changes a result (as the web).

Contact details typed during a run appear in no file, no log line, no screenshot and no prompt (FR-008). The prompt to
copy for the developer's coding agent holds rule wording and parsed numbers only, as the web.

## 5. JUnit

One test case per rule, as the web. The suite name is `meyar.android.<app id>`; properties carry `platform`,
`androidRelease`, `sdk` and `appVersionName`. A `not_applicable` case is skipped with its reason; `could_not_test` and
`map_stale` are skipped with theirs; only `fail` is a failure.

## 6. Comparison with a previous run (FR-052)

The previous report is found as the web does, in the report folder. It is used only when its `platform` is the same:
a web report has no `platform` field and counts as `web`. When it differs, the new report says
*The previous run was another platform and was not compared*, and shows no change list. A web run and an Android run
are never compared with each other.

## 7. Failure behaviour

If the time cap is reached, the reports are still written; every unfinished check is `could_not_test` with
`time_cap`. If the emulator or the app dies in the middle of a journey, results already measured are kept, the rules
that needed the lost screens are `could_not_test` with `step_failed`, and the report is still written (edge cases).
