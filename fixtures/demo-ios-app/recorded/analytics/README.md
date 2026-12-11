# Analytics sample (hand-written)

`journey.ndjson` is what `xcrun simctl spawn <udid> log stream --level debug --style ndjson --predicate 'subsystem ==
"com.google.firebase" AND category == "[FirebaseAnalytics]" AND process == "DemoStore"'` would print for one clean run
of the product-to-checkout journey: home, product, add to cart, cart, checkout.

**It was written by hand from `Sources/DemoStore/Analytics.swift` and the screens that call it. It is not a recording.**
The timestamps, the process id and the process path are made up to look like a real stream. The device proof (T047, on
the macOS CI) records the real lines, and those replace this sample.

The record fields are the subset Meyar reads (`timestamp`, `messageType`, `eventType`, `subsystem`, `category`,
`processID`, `processImagePath`, `eventMessage`). Only `eventMessage` carries the analytics text.

Not verified on a device, and to check against the real recording:

- the parameter names (`screen_name`, `screen_class`, as the Android demo app logs them) and whether the SDK writes `(short)` forms for
  the other events; only `screen_view (_vs)` is taken from research 12;
- how items appear in the real line (here a nested `[{ ... }]` list on one line);
- the value of `value` on a real line: `42.50` here, the SDK may write `42.5`.
