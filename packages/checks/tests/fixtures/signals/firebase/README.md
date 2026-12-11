# Firebase debug-log fixtures

These files hold the line forms documented in `specs/008-tracking-and-api-checks/research.md` section 12. They are
the documented forms, not recorded lines: W2 records the real ones from an emulator and a Simulator, and the tests
are changed to read those.

- `android-logcat.txt`: `adb logcat -v epoch` output. The epoch, process and thread ids are added to the documented
  `I FA : ...` and `V FA-SVC : ...` forms, because the reader needs the epoch for the duplicate window. Holds an
  `add_to_cart` event with an item list, its `FA-SVC` duplicate, a `screen_view` with its duplicate, an `FA-SVC`
  line with no `FE` line, noise lines, and a cut-off `FE` line.
- `ios-log-stream.ndjson`: `log stream --style ndjson` records. Two event records with the multi-line `[I-ACS023051]`
  message, a cut-off event record, and noise. The item form on iOS is unverified, so no item list is written here.

Every value is made up for the test (`TEST-USER-0001`, `SKU-TEST-1`). No line was copied from a real app or store.
