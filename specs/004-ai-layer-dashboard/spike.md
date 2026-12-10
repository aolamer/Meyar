# Spikes of spec 004

Written 2026-12-07. Each spike was run by a helper model on written instructions and the result was **re-checked by the
orchestrator** before it was used (the helper's own account is a claim, not a result). U2, U4, U6 and U7 are not run yet
and are listed at the end.

## U1: can a contact detail appear in a picture? (T006)

**Question.** The run types the developer's phone and address into the checkout forms. Is any picture, the plain screen
pictures of this spec included, taken while one of those values is in a field?

**Method.** `packages/checks/tests/contact-photo-audit.test.ts` wraps the surface, records every `fill`, `clear`, `photo`
and `screenPicture` call, and keeps a set of the fields that hold a value (a field joins the set before it is filled, so
a failed fill still counts, and leaves it only after a successful `clear`). The invariant is: the set is empty at every
picture call. It runs the Android journeys `contact-phone` and `contact-address` on the fake device and the web journeys
`product-to-checkout` and `checkout-contact-forms` on the demo store.

**Result (re-run by the orchestrator: 4 tests pass).**
- On both surfaces the invariant holds today: no picture is taken while a contact value is in a field.
- The test is not empty: every run records fills, clears and pictures.
- A negative control (the Android surface with a `clear` that throws) makes the audit report `photo` with one typed field,
  so the audit can fail.

**Conclusion.** The design stands: the path record carries `contactTyped` per screen, set from the first fill of a contact
field until it is cleared, and the layer never sends a picture marked `contactTyped: true` (FR-004, FR-067). The flag is
the guard for the day a step order changes or a clear fails; today it is never set. The test stays as a regression guard.

**Limit.** It reads what the code does with the fake device and the demo store. It does not prove what a real store's page
shows (a store that fills a field from the browser's own saved address, for instance).

## U3: can the web run set the default text size and verify it? (T008)

**Question.** Persona text size on the web has no documented browser setting. Is there a real one, or must the zoom
approximation of the owner's decision 3a be used?

**Method.** A throwaway script outside the repository (`textsize.mjs`, kept in the job's temp folder, not committed) tried
five things with the repository's browser library and measured `getComputedStyle(...).fontSize` of text sized in `rem`,
`medium` and `16px`, before and after a reload.

| Try | `rem` and `medium` text | `16px` text | Verdict |
|---|---|---|---|
| nothing (baseline) | 16 | 16 | |
| launch argument `--blink-settings=defaultFontSize=24` | **24** | 16 | works, and behaves as a real browser setting |
| a pre-seeded `Default/Preferences` file (`default_font_size`) | 16 | 16 | the value stays in the file and is not applied |
| DevTools `Page.setFontSizes` | 16 | 16 | accepted, no effect |
| `documentElement.style.zoom = 1.3` | 16 | 16 | `getComputedStyle` does not change (the layout does scale) |

**Re-check by the orchestrator** (a second script, whole-number sizes of Android's factors): with 14, 18 and 21 the
`rem`, `medium` and unset text are 14, 18 and 21 px and `16px` text stays 16.

**Conclusion.** The real setting is the launch argument `--blink-settings=defaultFontSize=N`, N a whole number: small 14,
normal 16, large 18, largest 21. It replaces the zoom, as the owner's decision 3a said it would (`ledger.md` 3b). The
read-back is the computed size of a probe element sized `medium`. Text with a fixed pixel size does not follow the setting;
that is how the setting behaves for a shopper too, and the report says it.

**Limits.** Only headless Chromium was tried. The argument is set when the browser starts, so it holds for the whole
browser, not per page; the run opens one browser per journey, which is enough for a persona. The demo-store proof (T093)
is what shows that it holds in the run's own browser.

## U5: vendor facts (T007)

**Method.** Every item marked "confirm" in `contracts/model-interface.md` was re-read from the vendor's own page on
2026-12-07 (A1, A2, A3, A4, A7, A11, O1, O2, L1, L3, L4). The headers, the version and the structured-output field of the
Claude interface were read a second time by an independent reader. Items not marked "confirm" (A5, A6, O3, O4, A8, L2) were
not re-read.

| Fact | Result | What changed in the contract |
|---|---|---|
| Messages endpoint `POST /v1/messages` at `https://api.anthropic.com` | held | |
| Messages credential | `Authorization: Bearer <key>` is the primary header; `x-api-key` is named a "legacy fallback" | the adapter sends `Authorization: Bearer` only |
| `anthropic-version` | `2026-10-21`, the latest on the versioning page | held |
| `temperature`, `top_p`, `top_k` | removed; 400 on every model | held (not sent) |
| Picture block (base64 `image` with `media_type`), 10 MB, JPEG and PNG among others | held | |
| JSON output `output_config.format = { type: "json_schema", schema }`, stop reasons `refusal` and `max_tokens` | held | |
| Forced `tool_choice` | 400 on Fable 5.2, Mythos 5.2, Opus 5.5, Sonnet 5.5, Fable 5.1, Mythos 5.1; accepted on Opus 5 and Haiku 5.5 | the decision "not used" stands; the list is named |
| Chat endpoint `POST /chat/completions`, `response_format` `json_schema` | held | |
| Chat output limit | `max_completion_tokens` is current, `max_tokens` is deprecated (hosted) | the contract uses `max_completion_tokens` for hosted; local field names were not on the pages read |
| Chat system role | `system` accepted; the page recommends `developer` for newest models | noted; `system` kept for local runtimes |
| Chat picture part `{type:"image_url", image_url:{url}}` | **not on the OpenAI page** (it shows only the newer API's shape); Ollama's page shows a bare string | marked a design choice, with the retry on 400 |
| Ollama `http://localhost:11434/v1/`, key ignored | held | |
| llama.cpp `--port` | 9931 (an earlier read also saw 8080; not found this time) | the documentation names no port |
| llama.cpp projector required, `response_format` and picture input | **not found** on the pages read | marked unverified |

**Conclusion.** One correction to the code that will be written (the `Authorization: Bearer` header, not `x-api-key`) and
five corrections to the wording of the contract, all applied in `contracts/model-interface.md`. The two chat items marked
"not found" stay unverified until the owner's walk against a real local model (T119): the adapter handles both outcomes
(object form then bare string; a refusal of `response_format` then a plain request that asks for JSON in words).

## Night mode on Android (research.md U4, T009 to T011)

**Question.** Can `cmd uimode night` be read on API 36 and does the sink's parser read what it prints? The Android persona's
dark-mode check stands on it. (`research.md` numbers this U4; the table below, written earlier, used U4 for another question.)

**Method.** Fact 14 of `fixtures/demo-app/scripts/record.mjs` ran on the CI emulator (run 47799370460, tag
`android-record-4`, API 36, 1080x2400): it read `cmd uimode night` and `settings get secure ui_night_mode` for the state the
emulator was in, set the night mode to `yes`, `no` and `auto` one after the other and read both again, put the original back,
and took one plain full-screen capture of the demo app. It is the only place that sets the night mode: the product's sink has
no setter, and the script refuses any device that is not an emulator.

**Result** (`fixtures/demo-app/recorded/14-night-mode/`).

| State | `cmd uimode night` | `ui_night_mode` |
|---|---|---|
| as found | `Night mode: no` | 1 |
| after `yes` | `Night mode: yes` | 2 |
| after `no` | `Night mode: no` | 1 |
| after `auto` | `Night mode: auto` | 0 |
| put back | `Night mode: no` | |

The capture is 1080x2400, the size `wm size` reports. `dumpsys uimode` also prints the computed theme
(`mComputedNightMode=false` here) but only the sink's own reading is used.

**Conclusion.** The reading works and `parseNightMode` (`packages/checks/src/android/adb.ts`) returns `yes`, `no` and `auto`
for the recorded files, as `android-recorded.test.ts` checks. The decision stands: `auto` follows the hour, so a persona with
`dark_mode` is refused on an emulator at `auto` ("cannot verify"), as is a reading that cannot be made. The emulator of the
job starts at `no`, so a light persona matches it and a dark one does not.

**What was not taken.** The same run recorded facts 00 to 13 again. They were not copied over the earlier recording: the
volatile fields differ (transport id, timings, process ids), the start reading of fact 06 shows the permission dialog in
front of the app, and with the new files the test "reads the three windows the spike told apart" in `android-recorded.test.ts`
failed. The earlier recording is what the fake-device proofs of spec 003 stand on, so it stays. Only fact 14 was added.

## Not run yet

| Id | What | When |
|---|---|---|
| U2 | Does the screen picture fit a model's size limit (`max_image_kb`)? | with the client, in the first model task |
| U4 | Does a recorded answer set stay stable when the demo changes? | with the recorded cases |
| U6 | Which models the documentation may name as tried | after the owner's walks (T119, T120) |
| U7 | Does the dashboard script run with no network? | with the dashboard test |

The night-mode recording (T009 to T011) is done: see "Night mode on Android" above. The recording of the Android cases of the
layer (T049) waits for the demo app's visual switches (T048).
