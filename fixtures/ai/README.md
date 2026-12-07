# Cases of the AI layer

Each folder under `cases/` is one case for `meyar ai measure` and for the routine tests of the layer
(`packages/checks/tests/ai-cases.test.ts`): a report folder as a run writes it (`report.json`, `report.html`, `path.json`,
`evidence/`), an `expected.json` (which picture carries the planted problem, in which category; `{ "planted": null }` for a
clean case) and, for a planted case, an `answers.json`.

| Case                         | Planted problem                                                          | Category             |
| ---------------------------- | ------------------------------------------------------------------------ | -------------------- |
| `web-overlap`                | the price drawn over the product name (cart)                             | `cut_off_or_overlap` |
| `web-clipped-text`           | the free-shipping line cut at its box edge                               | `cut_off_or_overlap` |
| `web-narrow-break`           | the columns of a cart line stacked on each other at phone width          | `layout_breaks`      |
| `web-untranslated-label`     | the shipping label in English on an Arabic page                          | `not_translated`     |
| `web-vague-error`            | the phone field's error reads only "Error 17"                            | `confusing_wording`  |
| `web-dead-end`               | the order-help page without a link or a button                           | `dead_end`           |
| `web-clean`                  | none                                                                     |                      |
| `android-overlap`            | the price drawn over the product name (cart)                             | `cut_off_or_overlap` |
| `android-narrow-break`       | the columns of a cart line stacked, the price behind the checkout button | `layout_breaks`      |
| `android-clipped-label`      | the shipping label cut at the edge of its box (order summary)            | `cut_off_or_overlap` |
| `android-untranslated-label` | the shipping label in English on an Arabic screen                        | `not_translated`     |
| `android-vague-error`        | the phone field's error reads only "Error 17"                            | `confusing_wording`  |
| `android-dead-end`           | the order-help screen without a link or a button                         | `dead_end`           |
| `android-clean`              | none                                                                     |                      |

The `android-*` cases were recorded on the emulator by the record mode of the `android` workflow (push a tag
`android-record-N`; the run pushes `ci/android-recorded-<run id>`, and its `fixtures/demo-app/recorded/ai-cases` folders were
copied here). They are 1080 by 2400 pictures of the demo app. `android-vague-error` and `android-dead-end` are a real run of
the clean app plus one more picture, taken with the problem on, of the screen no approved journey reaches.

## What is recorded and what is authored

- **Recorded:** the report folder and the pictures. `tests/e2e/ai-record-cases.test.ts` starts the demo store with one
  planted problem, makes a real `meyar run`, and copies the files. For `web-vague-error` and `web-dead-end`, which no
  approved journey reaches, the folder is a real run of the clean store plus one more picture the recorder took of that
  page and one more screen in `path.json`. To record again:
  `MEYAR_RECORD_AI_CASES=fixtures/ai/cases npx vitest run tests/e2e/ai-record-cases.test.ts`
  (add nothing to the command for a machine that can start Chromium; on a VPS without a sandbox the recorder already
  passes `--no-sandbox`, to pages it starts itself).
- **Authored:** `answers.json`. Someone looked at the planted picture and wrote what a model that saw the problem would
  answer (here the coding agent that recorded the case, on the owner's decision 10 in `specs/004-ai-layer-dashboard/ledger.md`;
  anyone may rewrite them). It says `"authored": true`, names the picture and its sha256, and says nothing about any model. The routine
  tests use it as a stand-in model, so they prove the layer (a real run's pictures to the report, nothing changed in any
  result), not that a model finds a problem. A re-recording that changes a picture fails the test until a person looks
  again.

`meyar ai measure` with a real model reads these same folders and does not read `answers.json`; its counts describe that
model on that day (see `docs/ai.md`).
