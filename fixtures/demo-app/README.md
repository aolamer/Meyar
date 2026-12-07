# Meyar demo app (Android spike)

This is a spike and demo app for Meyar's Android tests. It is not a real store, sells nothing, takes no payment and
must never be published. It exists so Meyar can be tested against a small Arabic, right-to-left Android app.

## Build

Requirements: JDK 17 and the Android SDK (compile SDK 37, target SDK 36).

```sh
./gradlew assembleDebug
```

The debug APK is written to `app/build/outputs/apk/debug/app-debug.apk`. The Gradle wrapper is committed and pins
Gradle 9.6.0 with `distributionSha256Sum`.

## Deep-link interface

The activity listens for `meyardemo://spike` with these optional query parameters. Each is on only when set to `1`.
Parameters may be combined. The bare launcher intent shows the plain screen.

| Parameter      | Effect                                                                          |
| -------------- | ------------------------------------------------------------------------------- |
| `ltr=1`        | forces the whole UI left to right (default is right to left)                    |
| `crash=1`      | throws an uncaught `RuntimeException("spike crash")` just after the first frame |
| `settings=1`   | shows the `open_settings` button, which opens the system Settings app           |
| `permission=1` | requests `android.permission.POST_NOTIFICATIONS` on start                       |
| `ping=1`       | fetches `http://10.0.2.2:4199/ping` and sets `ping_result` to `ok` or `fail`    |

Example: `adb shell am start -a android.intent.action.VIEW -d "meyardemo://spike?ltr=1&ping=1"`

## Planted visual problems (spec 004)

Six runtime switches of the one APK, read from the demo backend's `GET /api/switches` (`bugs`) like the others. They are
for the advisory AI layer: no rule reads them. With every switch off, each screen draws what it drew before.

| Switch               | Screen                | What the picture shows                                                       |
| -------------------- | --------------------- | ---------------------------------------------------------------------------- |
| `overlap`            | cart                  | the price drawn on the same spot as the product name                         |
| `narrow-break`       | cart                  | the two columns of a line stacked in a box one line high, the price spills   |
| `clipped-label`      | checkout              | the shipping label longer than its box, cut at the box's edge                |
| `untranslated-label` | checkout              | the shipping label in English ("Delivery fee") on an Arabic screen           |
| `vague-error`        | checkout phone field  | the backend answers an invalid number with "Error 17" (no app change)        |
| `dead-end`           | `meyardemo://help`    | the order-help screen without its two buttons: no way forward or back on it  |

## Test tags

Every element carries a `testTag` and the root sets `testTagsAsResourceId`, so each appears as a bare resource id:
`row`, `row_first`, `row_second`, `field_mobile`, `btn_ok`, `ping_result`, and `open_settings` when shown.

## Network

Cleartext HTTP is allowed only in the debug build, and only for the host `10.0.2.2` (the emulator's alias for the
machine it runs on). The release build keeps the platform default.

## Scope

This is the minimal spike. The full demo store app comes later (spec 003, tasks T045 and following).
