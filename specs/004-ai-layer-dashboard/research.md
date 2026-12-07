# Research: optional AI layer and screen map dashboard

Each section ends with a decision. Facts about the repository were read on 2026-12-07 from the files named. Facts about
vendor interfaces were read from official documentation on 2026-12-07 (section 3) and are re-read by the first build task
before code relies on them.

## 1. Where the layer lives, and how "the engine makes no model request" is kept true

**Facts.** The code is one package, `packages/checks`, with directories `run/`, `browser/`, `android/`, `surface/`,
`report/`, `cli/`, `mcp/` and so on. Principle IV says "the library MUST make no AI requests"; the draft amendment
(section 12) says "the engine ... MUST make no AI request" and allows the layer outside it.

**Decision.** Two new directories in the same package: `src/ai/` (client, instructions, review, suggest, regress,
proposals, dismissals, disclosure) and `src/dashboard/` (server and page). The engine is everything else. The line is kept
by tests, not by convention (`contracts/demo-and-proof.md` section 4): `src/ai/` imports nothing that can drive a page or an
app, no file outside `src/ai/` and `src/cli/` imports it, and the model's `fetch` appears only in `src/ai/client/` (the
engine keeps its own, in `src/static/fetch.ts`, which `src/ai/` may not import).

**Alternatives.** A second package that is installed on request: rejected, because it adds a publish unit, a second binary
entry and a version-skew problem, and the import-boundary test gives the same guarantee. A plug-in loaded at run time:
rejected, because loading code by name is the thing the constitution tells us never to let a file do.

## 2. What a run must now write (the path record), and where the presses are known

**Facts.**
- Evidence today is one photo per element a rule reads, taken after a page is reached, with an outline round the element
  (`run/run.ts` `afterPage`; `browser/screenshot.ts`; `android/shot.ts`). There is no plain picture of a screen, and a
  screen that no rule reads has none.
- The run records `steps` (verb, outcome, element id) and, for Android, `leftApp`. It does not record where it pressed.
- `Handle` is opaque at the runner on purpose (003 research); only the surface knows bounds.
- The golden tests compare `report.json` only (`tests/e2e/golden/*.json`), not the HTML.

**Decision.**
- At the same `afterPage` point, before any `fill_contact`, take **one plain picture of the screen** for each page the
  scenario reaches and record it in `path.json` (`screens[]`). It is a courtesy exactly like the photos: a failure writes
  `picture: null` and changes nothing else.
- Add one optional method to the `Surface` seam, `pressPoint(handle): Point | null`, giving the centre of what is about to
  be pressed as a fraction of the screen. The runner calls it just before the press and records it. Both surfaces already
  hold the bounds. The method returns null rather than fail, and a null is recorded as such.
- `path.json` is a new file beside `report.json`. `report.json` and `report.junit.xml` do not change, so the goldens and
  SC-001 hold. The HTML gains the advisory block (section 6).

**Risk.** The seam and the runner are shared by both surfaces and are the code that keeps the money safe (Principle I). The
change adds a read of a position and a file write, no new verb, and lands alone behind the existing suite and the goldens
(the same order as 003's seam change: first, alone, SC-006).

**Alternatives.** Record presses from outside the runner, by parsing the Playwright trace or `adb` logs: rejected (two
formats to keep and no positions for the web without the trace). Give the layer pictures from the element evidence only:
rejected (it cannot see a screen no rule reads, and a dead end is exactly that, and the dashboard needs a card for every
screen).

## 3. Vendor interfaces (read 2026-12-07 from official documentation)

A research agent fetched the pages below on 2026-12-07 and reported the facts used in `contracts/model-interface.md`. They
are claims until the first build task re-reads each one marked "confirm" there.

| Key | Page |
|---|---|
| A1 | https://platform.claude.com/docs/en/api/overview |
| A2 | https://platform.claude.com/docs/en/api/versioning |
| A3 | https://platform.claude.com/docs/en/build-with-claude/vision |
| A4 | https://platform.claude.com/docs/en/build-with-claude/structured-outputs |
| A5 | https://platform.claude.com/docs/en/api/errors |
| A6 | https://platform.claude.com/docs/en/api/rate-limits |
| A7 | https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools |
| A8 | https://platform.claude.com/docs/en/models/overview |
| A11 | https://platform.claude.com/docs/en/api/messages |
| O1 | https://developers.openai.com/api/reference/resources/chat |
| O2 | https://developers.openai.com/api/docs/guides/images-vision |
| O3 | https://developers.openai.com/api/docs/guides/error-codes |
| O4 | https://developers.openai.com/api/reference/overview |
| O5 | https://developers.openai.com/api/docs/guides/structured-outputs |
| L1 | https://docs.ollama.com/api/openai-compatibility |
| L2 | https://docs.ollama.com/capabilities/structured-outputs |
| L3 | https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md |
| L4 | https://github.com/ggml-org/llama.cpp/blob/master/docs/multimodal.md |

Facts that shape the design:

- **No SDK is needed.** The messages interface is plain HTTP with three headers (A1), and the common one is plain HTTP with a
  Bearer header (O4). The documentation for the TypeScript SDK does not document a base-URL option (A10); a hand-written
  `fetch` client avoids depending on one.
- **Structured output differs.** Messages: `output_config.format` with `json_schema`, simple schemas only; a forced tool
  choice is a 400 on the current top models (A4, A7). Common: `response_format` with `json_schema` is supported by OpenAI
  and accepted by llama.cpp; Ollama documents JSON mode and says to put the schema in the prompt too (O1, L2, L3).
- **Images.** Messages: base64 block, JPEG/PNG/GIF/WebP, 10 MB per image (A3). Common: a `data:` URI in `image_url.url`
  (O2, L3); Ollama's own example passes the string directly (L1).
- **Sampling parameters** are rejected on the current messages version (A2), so none is sent on either interface.
- **Errors.** 429 and 529/503 are retryable with `retry-after`; a spend-limit 429 has no `retry-after` and must not be
  retried (A5, A6, O3).
- **Local runtimes** need a multimodal model to read images and a key is ignored or absent (L1, L3, L4). The first read of
  one page gave two different default ports for llama.cpp (9931 and 8080); the re-read of 2026-12-07 found only 9931. Either
  way the documentation Meyar ships names no port for it and points to the server's own page.

**Decision.** Two adapters, one `ModelClient` interface, one picture per call, a plain schema in both, the schema also in the
system text, and validation in code in every case (contract section 3). The constitution's "date checked" is this section's
date.

**Alternatives.** The official SDKs: rejected (a required dependency and a second upgrade path). A vendor-neutral gateway
library: rejected (the same, and it would be a code path nobody here reads).

## 4. Reading a picture: one call, one picture

**Decision.** Each call carries one picture and the fixed instructions. A finding is therefore bound to the picture it was
asked about and cannot name another one; the cost of a run is `pictures x one call`; the cap on pictures, bytes and minutes
is simple to enforce and to report. Concurrency is 1 in the first release (a hosted model's rate limit is the developer's
to manage, and a local model usually serves one request at a time).

**Alternatives.** Several pictures in one call to save money: rejected (a finding could name the wrong picture, and the
instructions would have to explain an order). A re-reading of the same picture to cut noise: left out, the report says
readings may differ.

## 5. Contact details and screenshots (Principle II)

**Facts.** `fill_contact` types the developer's values into checkout fields "then empties them again" (README). The photos
are taken at page arrival, before the fill, so the value is normally not on a photo. No code masks a photo today: a search
of `src/` finds the `masks` option of `ScreenshotSaver.take` and no caller that passes it. The constitution says contact
details must not appear in screenshots; today that rests on the order of steps, not on a guard.

**Decision.**
- The new screen pictures are taken at arrival, before any fill, and `contactTyped` records the fact when it is not so (a
  later change that moves the photo after a fill sets it true).
- The layer sends **only** pictures with `contactTyped: false`. A picture with `true` is never read, and the disclosure lists
  it as `contact_typed`.
- A task audits every existing evidence photo path (web and Android) for a photo taken while a field holds a contact value,
  and fixes the order or sets the flag. This is the only place where the existing guarantee is made to rest on a check
  rather than on the order of two lines.

## 6. Where the findings go in the report

**Facts.** `report.html` is rendered from `report.json`, the evidence bytes and a diff against the previous report
(`report/html.ts`, `report/write.ts`). Re-rendering later would lose the diff, and rewriting the whole file after the fact
would let a bug in the layer change the results part.

**Decision.** The run writes a marked block, `<!-- meyar:advisory:start --> … <!-- meyar:advisory:end -->`, with the line
"The AI layer was not used" in both languages. The layer replaces only the text between the markers, atomically. A test
removes the block from the file before and after and demands equal bytes. A report without the markers gets
`ai/findings.html` beside it, and the layer says so.

**Alternatives.** A second HTML file always: rejected (the spec says the report gains a section). A re-render: rejected (above).

## 7. Proposals, approval and the project's own rules

**Facts.**
- Journeys: `meyar.scenarios.yaml` entries carry `approved: { on, hash }` and a changed journey is refused
  (`run/scenario.ts` `scenarioHash`, `approvalStatus`). `cli/scenarios.ts` has `status`, `propose` and `approve`. Agents
  already propose into `meyar.scenarios.proposed.yaml`.
- Rules: a run loads **one** pack (`cli/resolve.ts`: more than one is refused) and a project cannot add a rule to the
  bundled pack without copying the whole pack.
- Personas and regression checks have no home today.

**Decision.**
- `meyar-proposals/<id>.yaml` is the only place the layer writes a proposal (FR-031). A draft from the model is turned into
  the payload by code and checked by the loader of its kind before the file is written.
- `meyar proposals accept <id>` copies a proposal into its live file without a stamp. Approval is the existing
  `scenarios approve` for a journey and two new commands, `personas approve` and `rules approve`, that stamp with the same
  hash method. A rule or persona that says it was proposed by a model runs only with a stamp that matches.
- **A project's own rules**: `meyar-rules/` (rules and an optional `elements.yaml`) loaded after the pack and added to it. This
  is a small engine change (about one loader function): a rule file here may not reuse a pack id or name an element that
  neither file defines. It is the cost of FR-051, and it is also useful without the layer.
- `regression` on a rule is metadata outside the hash, so marking a bug fixed does not need a new approval.

**Alternatives.** Let the layer write straight into `meyar.scenarios.yaml`: rejected (the file the run reads). Make the
developer fork the bundled pack to add a rule: rejected (they stop receiving pack updates; a forked pack is the worse
default). Skip checks and propose only journeys and personas: possible if the loader change is judged too large; User Story 5 is
P3 and can be cut without touching the others.

## 8. Personas

**Facts.**
- `Profile` records countries, languages, platform, flags; it has no device, text size or dark mode.
- The Android report already records `environment` (`screen`, `locale`, `fontScale`); `readEnvironment` reads them with
  read-only `adb` calls and the sink exposes no setter (003).
- The web run owns its browser context (`browser/session.ts`) and can set viewport, locale and colour scheme.

**Decision.** A persona is checked, not trusted:
- **Web**: Meyar sets the viewport, the language (the `Accept-Language` header and the browser's locale) and the colour
  scheme, and records `applied`. Text size has no documented switch in the browser library, so the owner decided (2026-12-07) on a
  whole-page zoom (Android's factors) **unless a real setting worked**. The spike T008 (run by a helper and re-checked by
  the orchestrator on 2026-12-07) found that one does: a Chromium launch argument, `--blink-settings=defaultFontSize=N`,
  sets the default text size of the whole browser. Measured by `getComputedStyle`: with N = 14, 18 and 21, text sized in
  `rem` or `medium` is 14, 18 and 21 px, and text with a fixed `16px` stays 16 px, which is how a real browser setting
  behaves. Two other tries did not work: a pre-seeded `Preferences` file (the value stays in the file and is not applied)
  and the DevTools method `Page.setFontSizes` (accepted and without effect). N must be a whole number, so the factors of
  Android are rounded: small 14, normal 16, large 18, largest 21. The run sets it at launch, reads it back with a probe
  element sized `medium`, records `text_size` in `applied`, and states the pixels and that fixed-pixel text does not
  follow it. Only headless was tried; the demo-store proof (T093) is the check that it holds in the run's own browser.
- **Android**: Meyar reads the emulator's size, language, font scale and, new, the night mode (a read-only
  `cmd uimode night` through the sink, added to the allowlist as a read), compares them with the persona, and stops before
  pressing anything when one differs, naming it (FR-041). The sink exposes no setter and none is added.
- **Direction** is never a persona field: it follows the language, and the existing direction rule verifies it.

## 9. The dashboard

**Decision.** A Node `http` server (no framework, no new dependency) on loopback, GET and HEAD only, with the defences of
`contracts/dashboard.md`. The page is a small script compiled from TypeScript with its own `tsconfig` (browser library
types, ES2022 modules) and served from memory with a strict content-security policy; text goes into the page with
text nodes only. The map is a left-to-right layout of cards in path order with per-run polylines drawn in SVG; the heat is
an SVG overlay of soft circles from `presses`.

**Facts that decide it.** `tsc` does not copy plain JavaScript; the package already runs `tsc -p tsconfig.build.json` on
`prepack` and `npm test` runs `npm run build`; adding one more `tsc -p` is the smallest change. `isEvidencePath`
(`report/files.ts`) already says what a safe evidence name is and is reused for `/file/…`.

**Alternatives.** A framework or a bundler: rejected (a dependency tree for about 600 lines of page, and an offline
requirement). Static HTML written by the CLI instead of a server: rejected, because the spec asks for a local port and
reading new reports without regenerating.

## 10. Dismissals and the measure command

- `meyar.dismissed.yaml` is a plain YAML list keyed by the picture's sha256 and the category. The hash is of the picture
  bytes, so a changed screen is a new picture and the dismissal does not carry over (as the spec says).
- `meyar ai measure` runs `review` over `fixtures/ai/cases` (the planted problems and clean variants) with whatever model
  the config names and prints, for each category, caught, missed and falsely flagged. It reads only fixtures and the
  config; it is never run by a gate.

## 11. Windows and Linux

Paths in files are forward-slash relative; the server and the client use only Node built-ins; the dashboard test uses
a random free port; the picture hashes are of bytes; no shell command is used by `src/ai/` or `src/dashboard/`. The routine
suite on both systems covers everything except the emulator.

## 12. The constitution: the amendment this feature needs (for the owner's approval)

The spec reads the constitution as **amended, MAJOR (4.0.0)** (the owner's decision of 2026-12-07). Draft wording:

- **Principle II, one added bullet**: "When the optional AI layer is on, the tool MUST send a model only the pictures a run
  saved, taken before any contact detail was typed, and only to the model the developer named. It MUST NOT send page text,
  page source, cookies, keys or contact details. What a model returns is untrusted text: it MUST be shown to people as plain
  text and MUST NOT reach a coding agent, a prompt, a file name or a command."
- **Principle III, one added bullet**: "An advisory finding of the optional AI layer is not a check and has none of the five
  results. It MUST be shown apart from the results, labelled as an opinion, and MUST NOT change, hide or replace a result,
  the score or the exit status."
- **Principle IV**, bullets one and three replaced: "The engine that runs journeys, decides rules and writes reports MUST make
  no AI request and need no AI credential." and "An optional AI layer MAY exist outside the engine. It MUST be off by default;
  MUST be started only by the developer's own command; MUST work only on files a run already wrote, with no way to open a
  page, start an app, press, type or approve; MUST NOT decide, change or hide a result; MUST send nothing until the
  developer names the model; and MUST state in the report which model saw what. What it proposes MUST be validated like a
  hand-written file and takes effect only after the developer approves it." The second bullet (an agent maps and proposes,
  the developer confirms) is unchanged.
- **Technology and Platform Constraints**: "no AI service dependency" becomes "no AI service is needed to run Meyar; the
  optional layer reaches a model the developer names over plain HTTP, with no SDK".
- Version 4.0.0, last amended on the day of approval, Sync Impact Report as for 3.0.0.

**Reading chosen.** Governance counts as MAJOR a change that "weakens Principle I or II". The draft adds duties to II and
removes none, which would be MINOR; the owner reads the allowance to send pictures to a model as a change to Principle II
and chose MAJOR (4.0.0). The wording does not change, only the number. The owner still approves the wording before any code
merges (spec FR-070).

## 13. Unknowns to settle in the first tasks (a spike, as in 003)

| # | Unknown | How it is settled | If it fails |
|---|---|---|---|
| U1 | Does any existing photo show a typed contact value? | read each `afterPage` call path with a fake that holds a value | fix the order or set `contactTyped`; the layer is guarded either way |
| U2 | Can both surfaces give a press point without changing a press? | add the method with a test on the fake device and the demo store | record `x` and `y` as null and the dashboard shows no heat for that run |
| U3 | Can the web run set the default text size and verify it? | try the browser preference, measure the computed size | **Answered 2026-12-07: yes**, by the launch argument `--blink-settings=defaultFontSize=N`; the zoom is not used |
| U4 | Is `cmd uimode night` readable through the sink on API 36? | record it on the emulator job as the other readings are | an Android persona with `dark_mode` is refused ("cannot verify") | **Answered 2026-12-07: yes.** On API 36 it prints `Night mode: yes`, `no` or `auto`; the real parser reads all three (`spike.md`, fact 14). |
| U5 | Is each vendor fact marked "confirm" still true? | re-read the page and record the date | change the adapter, not the contract |
| U6 | Does the real model client work against one local and one hosted model? | by hand, once, recorded in the ledger; not a gate | documentation says which was tried |
| U7 | Do the `overlap` and `narrow-break` problems render the same on Windows and Linux fonts? | the demo store in the routine suite on both | pin the font as the other Arabic tests do |

## 14. What this plan will not do

No model drives anything; no finding changes an exit code; no hosted dashboard; no new measurement (a bug no existing
measurement can see is answered "not coverable by code yet"); no model other than the two interfaces; no iOS.
