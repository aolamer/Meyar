# 14-analytics

The lines the demo Android app writes for one journey (home, product, add to cart, cart, checkout) with no tracking
bug switched on. They are written from the code (`Analytics.kt`), not recorded: no device has run them yet. The
device proof (T047, on CI) records the real lines, and replaces this file when it does.

The sample's product (`sample-1`, 57.5 SAR with VAT) is made up for the sample. Each event appears twice, as the
Firebase SDK writes it: the `FA` line `(FE)` and the `FA-SVC` line, with the same name.
