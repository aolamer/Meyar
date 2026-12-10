# Quickstart: prove the AI layer and the dashboard

Prerequisites: Node 22.12 or later, `npm install` done, `npx playwright install chromium`, `npm run build`, then `npm rebuild --ignore-scripts` (it links the `meyar` command, which npm cannot do before the build has made it). The Android
parts need the emulator job of spec 003. Commands are those of
[contracts/config-and-cli.md](contracts/config-and-cli.md); the routine proof needs no model, no key and no network.

Walked by hand on 2026-12-07 (Linux, sections 2 to 8 and 10, with a scripted local model; see `ledger.md`). The command
lines below are the ones that walk used. `meyar` stands for `npx meyar`.

A scratch folder for sections 2 to 8, inside the checkout (git ignores `scratch`), with the demo store's profile, map and
approved journeys:

```text
mkdir scratch && cd scratch
cp ../fixtures/demo-store/meyar.config.yaml ../fixtures/demo-store/meyar.map.json .
meyar scenarios propose --pack sa-commerce
meyar scenarios approve --from meyar.scenarios.proposed.yaml --yes
```

Where the browser's own sandbox cannot start (a container, a VPS), add `--no-sandbox` to every `meyar run`; use it only
against pages you started yourself.

## 1. The routine proof (Windows and Linux)

```text
npm run build
npx vitest run
```

Expected: the whole suite passes, including `ai-boundary`, `run-makes-no-model-request`, `agent-tools`, `ai-hostile`,
`ai-review` (the disclosure and the caps), `proposals`, `approval-stamp`, `rules-approval`, `dashboard-security`,
`dashboard-content`, `dashboard-offline`, `regression-check`, `persona-web` and `docs`. The existing goldens
(`tests/e2e/golden/*.json`) are unchanged (SC-001).

## 2. With the layer off (User Story 1, scenario 1)

```text
npm run demo -- --port 4182                                    # a clean store, in another terminal
meyar run http://127.0.0.1:4182 --pack sa-commerce --report-dir out/clean
```

Expected: `out/clean/` holds `report.json`, `report.html`, `report.junit.xml`, `path.json`, and `evidence/` with the element
photos (`screenshot-N.jpg`) and the plain screen pictures (`screen-N.jpg`). `report.html` has the advisory block saying
"The AI layer was not used for this report. No picture was sent to any model." The run names no model and sends no request
to one (the test of section 1 proves it by recording every outgoing request of the run: only the demo store's own address).

## 3. A review (User Story 1)

The routine test does this with the stand-ins of `tests/support/fake-model.ts`. By hand, with a model you name in the `ai`
block of `meyar.config.yaml` (a local one is enough; the repository ships none):

```text
ai:
  enabled: true
  interface: chat
  model: <the name your server gives the model>
  where: local
  base_url: http://127.0.0.1:11434/v1
```

```text
npm run demo -- --bugs overlap --port 4181                     # a store with a visual problem no rule can see
meyar run http://127.0.0.1:4181 --pack sa-commerce --report-dir out/overlap
meyar ai review out/overlap --dry-run
meyar ai review out/overlap
```

Expected: the run passes every rule (a visual problem is not a measurement). The dry run lists the pictures with their sizes
and a short hash, names the model and ends with `Nothing was sent.`. The review prints the model, the pictures read and left,
the findings per category, and the files written (`ai/disclosure.json`, `ai/findings.json`, `report.html`). The advisory
block of `report.html` shows the findings, labelled advisory. `report.json` and `report.junit.xml` are byte-identical to
before the review. `ai/disclosure.json` lists each picture sent by name and sha256.

## 4. The hostile model (User Story 2, SC-002)

```text
npx vitest run packages/checks/tests/ai-hostile.test.ts tests/e2e/ai-hostile.test.ts
```

Expected: ten attacks, over every demo case on the web, leave every result, the exit status and the order and payment
counters as they are without the layer.

## 5. The dashboard (User Story 3)

```text
meyar dashboard out/clean out/overlap
```

Open the printed address (`http://127.0.0.1:4180/` unless `--port` says otherwise). Expected: two runs listed with their
counts; one card for each screen in path order with its picture; the checks of each card; a line for each run in its own
colour; the press heat (it can be switched off); a badge on a card that has advisory findings, and under the card the
findings under their own heading "AI opinion (advisory, not a result)". Choosing both runs shows them side by side and
lists the rules whose result differs (none for `overlap`; `arabic.clipped` for a store run with `--bugs clipped-text`);
nothing is merged. Stop it with Ctrl+C, or start it with `--for <minutes>`. Disconnect the network and reload: the page
still works, because it loads nothing from any other address (SC-005). A `POST` is answered 405, and a request with
another `Host` is answered 403.

## 6. Suggestions and approval (User Story 4)

```text
meyar ai suggest --dry-run          # lists what would be sent; sends nothing
meyar ai suggest                    # with your model
meyar proposals list
meyar proposals show <id>
meyar proposals accept <id>
meyar scenarios approve <id>        # for a journey
meyar personas approve <id>         # for a persona
```

Expected: the proposals are in `meyar-proposals/` only. `proposals show` prints the reason, who proposed it and, by kind,
the steps of a journey, the conditions of a persona or the reading of a check. A journey that needs a map entry says so and
is not offered. After `accept` the journey (or persona) is in `meyar.scenarios.yaml` (or `meyar.personas.yaml`) as NOT
approved, and the next run that would use it refuses it until it is approved.

## 7. A bug becomes a check (User Story 5, SC-007)

```text
npm run demo -- --bugs clipped-text --port 4183
meyar run http://127.0.0.1:4183 --pack sa-commerce --report-dir out/clipped
meyar ai review out/clipped
meyar ai regress out/clipped f1
meyar proposals accept <id>
meyar rules approve regress.<id>
meyar run http://127.0.0.1:4183 --pack sa-commerce --report-dir out/r1       # fails, five times
meyar run http://127.0.0.1:4182 --pack sa-commerce --report-dir out/r1       # passes, five times
```

Expected: until `rules approve`, every run stops before it touches the store and names the file. With the layer off, the
new rule `regress.<id>` fails on the buggy demo and passes on the clean demo in every one of five runs, and no run sends a
request to a model. With a bug no measurement can see, the command prints "Not coverable by code yet" and names the missing
measurement, and writes no file.

## 8. A persona (User Story 6)

A persona comes from `meyar ai suggest` (section 6) or from your own `meyar.personas.yaml`; it is approved before any run
uses it:

```text
meyar personas approve small-phone-ar-largest
meyar run http://127.0.0.1:4182 --pack sa-commerce --persona small-phone-ar-largest --report-dir out/persona
```

Expected: before approval the run stops with exit 2 and no report. After it, the terminal prints a `Persona ...` line and
the report states the persona and what was applied: the screen, the language, and the text size as the browser's default
text size in pixels (21 for `largest`), with the sentence that text with a fixed pixel size does not follow it. On
Android, an emulator set to different conditions stops the run before any press and names each condition that differs.

## 9. Android (the emulator job)

The `android` workflow in `quick` and `full` modes runs every file of `tests/e2e/android/`, which includes the `ai-*`,
`persona` and `regression-check` tests (T026, T049, T059, T090, T100): the path record and screen pictures of the demo app,
`ai review` with the authored stand-in over the demo app's recorded cases, the hostile stand-in, the persona refusal, and
the regression check on the buggy and the clean app, five runs each in `full`. The demo app's visual switches (T048) are
runtime switches of the one APK: `fixtures/demo-app/README.md` lists them. The Android cases are recorded by the record
mode (push a tag `android-record-N`), and the dashboard test reads them without an emulator (T070).

## 10. A real model (manual, never a gate)

Name a model in the `ai` block (a local one, or a hosted one with `key_env`), then:

```text
meyar ai measure --dry-run
meyar ai measure
```

`ai measure` reads `fixtures/ai/cases` of a checkout, or the folder `--cases <folder>` names; the recorded cases of the demo
are committed (the web ones, T039, and the Android ones, T049), and without a cases folder the command says "No case was found" and exits 2. A case is a
report folder with an `expected.json` (`{ "planted": null }` or `{ "planted": { "category": "...", "picture": "evidence/..." } }`).

Expected: a table of planted, caught, missed and falsely flagged for each category, then the sentence that the counts
describe this model on this day on the demo's cases and are not a guarantee for your own project. It exits 0 whatever the
counts: it is never a gate.

## 11. The agent route (Claude Code)

The third way needs no model server and no key: a coding agent you run reads the pictures, and Meyar sends nothing. Run
the demo and a report as in section 3, then set the `ai` block of `meyar.config.yaml` to the agent route (`base_url` and
`key_env` are refused; `where` is your declaration only):

```yaml
ai:
  enabled: true
  interface: agent
  model: claude-code      # the name you declare; Meyar cannot check it
  where: hosted           # or local; declared only
```

```text
meyar ai review out/overlap --dry-run          # lists the pictures it would list; writes nothing
meyar ai review out/overlap                    # writes ai/worklist.json and sends nothing
```

In Claude Code, with the `meyar` plugin installed, invoke the skill yourself (it cannot be started by an agent):

```text
/meyar:ai-review out/overlap
```

Without Claude Code, write `ai/answers.json` by hand from the shape in
[contracts/agent-route.md](contracts/agent-route.md) section 3, one entry per picture the worklist lists:

```json
{ "version": "1.0", "answers": [ { "file": "evidence/screen-1.jpg", "answer": { "nothing_wrong": false, "findings": [ ] } } ] }
```

Then import and look:

```text
meyar ai import out/overlap
meyar dashboard out/overlap                    # or open out/overlap/report.html
```

Expected: `ai/findings.json` and `ai/disclosure.json` are version "1.1", and the advisory block shows the findings with
the label "Read by an agent." and the model line "Read by an agent, declared as claude-code (elsewhere). Meyar sent
nothing and cannot check which model read which picture." The disclosure holds `"meyarSentNothing": true`. To see an
answer dropped and counted, add to `ai/answers.json` an entry for a picture that is not listed (one named under
`notListed` in `ai/worklist.json`), import again, and read `answersNotOnList` in `ai/disclosure.json`.
