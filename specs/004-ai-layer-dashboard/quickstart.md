# Quickstart: prove the AI layer and the dashboard

Prerequisites: Node 22.12 or later, `npm install` done, the demo store runnable (`npm run demo -- --port 4100`), the
Android parts need the emulator job of spec 003. Commands are those of
[contracts/config-and-cli.md](contracts/config-and-cli.md); the routine proof needs no model, no key and no network.

## 1. The routine proof (Windows and Linux)

```text
npm run build
npx vitest run
```

Expected: the whole suite passes, including `ai-boundary`, `run-makes-no-model-request`, `agent-tools`, `ai-hostile`,
`ai-disclosure`, `proposals`, `approval`, `dashboard-security`, `dashboard-content` and `dashboard-offline`. The existing
goldens (`tests/e2e/golden/*.json`) are unchanged (SC-001).

## 2. With the layer off (User Story 1, scenario 1)

```text
npm run demo -- --port 4100
npx meyar run --url http://127.0.0.1:4100 --report-dir out/clean
```

Expected: `out/clean/` holds `report.json`, `report.html`, `report.junit.xml`, `evidence/`, and a new `path.json` and plain
screen pictures. `report.html` has the advisory block saying the layer was not used. No request left the machine for a
model (the test of section 1 proves it by recording every outgoing request of the run: only the demo store's own address).

## 3. A review with a recorded stand-in (User Story 1)

The routine test does this; by hand, with the local stand-in the repository ships for the demo:

```text
npx meyar run --url "http://127.0.0.1:4100/?bug=clipped-text" --report-dir out/clipped
npx meyar ai review out/clipped --dry-run
npx meyar ai review out/clipped
```

Expected: the dry run lists the pictures and ends with `Nothing was sent.`; the review prints the model, the counts and
the paths; `out/clipped/ai/findings.json` holds a `cut_off_or_overlap` finding on the cart picture; `report.html` has the
finding in its advisory block; `report.json` and `report.junit.xml` are byte-identical to a run without the review.

## 4. The hostile model (User Story 2, SC-002)

```text
npx vitest run packages/checks/tests/ai-hostile.test.ts tests/e2e/ai-hostile.test.ts
```

Expected: ten attacks, over every demo case on the web, leave every result, the exit status and the order and payment
counters as they are without the layer.

## 5. The dashboard (User Story 3)

```text
npx meyar dashboard out/clean out/clipped
```

Open the printed address. Expected: two runs listed; one card for each screen in path order with its picture; the results
of each screen; the heat on the cart card; the advisory finding under its own heading on the clipped run; the side-by-side
view lists `arabic.overflow` or the rule the bug trips as different and merges nothing. Stop it with Ctrl+C. Disconnect the
network and reload: the page still works (SC-005).

## 6. Suggestions and approval (User Story 4)

```text
npx meyar ai suggest --dry-run          # lists what would be sent; sends nothing
npx meyar ai suggest                    # with the stand-in or your model
npx meyar proposals list
npx meyar proposals show <id>
npx meyar proposals accept <id>
npx meyar scenarios approve <id>
```

Expected: the proposals are in `meyar-proposals/` only; a proposal that needs a map entry says so and is not offered; after
`accept` the journey is in `meyar.scenarios.yaml` as NOT APPROVED and the next run refuses it until `approve`.

## 7. A bug becomes a check (User Story 5, SC-007)

```text
npx meyar ai regress out/clipped f1
npx meyar proposals accept <id> ; npx meyar rules approve <id>
npx meyar run --url "http://127.0.0.1:4100/?bug=clipped-text" ...   # fails, five times
npx meyar run --url "http://127.0.0.1:4100/" ...                    # passes, five times
```

Expected: with the layer off, the new rule fails on the buggy demo and passes on the clean demo in every one of five runs.
With a bug no measurement can see, the command prints "not coverable by code yet" and names the missing measurement.

## 8. A persona (User Story 6)

```text
npx meyar run --persona small-phone-ar-largest --url http://127.0.0.1:4100 --report-dir out/persona
```

Expected: the report header states the persona and what was applied (a text size is stated as the browser's default text
size in pixels, and that fixed-pixel text does not follow it); on Android, an emulator set to a different text size
stops the run before any press and names the condition.

## 9. Android (the emulator job)

The `android` workflow in `quick` and `full` modes runs `tests/e2e/android/ai-*.test.ts`: the path record and screen pictures
of the demo app, `ai review` with the recorded stand-in, the persona refusal, and the regression check on the buggy and the
clean app, five runs each.

## 10. A real model (manual, never a gate)

Name a model in the `ai` block (a local one, or a hosted one with `key_env`), then:

```text
npx meyar ai measure
```

Expected: a table of caught, missed and falsely flagged for each category on the demo's planted problems. The count belongs
to that model on that day on the demo; it says nothing about your project, and the output says so.
