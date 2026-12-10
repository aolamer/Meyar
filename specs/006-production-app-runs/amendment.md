# Amendment to specs 003 and 005: runs of a mobile app against production, chosen in the setup interview

**Status**: APPROVED by the owner as drafted, 2026-12-08, with the three open points of section 9 settled as the draft states them
(the flag can only lower the level; one `apps.production` for both platforms; the flag alone is the per-run consent) and the
constitution at **8.0.0**. Being built; the exact names, texts and shapes are in `contracts/production-runs.md`, which wins over
this draft where they differ (the contract pins `--apps <answer>` on `meyar init`, and the report fields).

**Asked by**: the owner, 2026-12-08: Meyar should be able to QA applications after a deployment, so running a mobile app
against production must be a preference the developer sets in the setup interview, not a ban.

**The owner's answers while drafting (2026-12-08)**

| Question | Answer |
|---|---|
| What may a run do on a production backend? | **Two levels**, offered by the interview: read-only, and full (everything the developer approved). |
| Where do the choice and the safety checks live? | The interview saves the choice; **every production run also needs `--confirm-production`**. |
| What is the default answer in the interview? | **None**: the interview makes the developer choose (test only, read-only or full). |
| Which platforms? | **Android and iOS together**, one rule and one wording. |

## 1. What changes, and what does not

**Today.** An Android or iOS run refuses to start until the config holds `backend.url` and `backend.confirmed_not_production`
(a date). The reason (spec 003 clarification of 2026-12-06, FR-004; constitution Principle II): Meyar cannot see or limit the
app's network traffic, so it cannot prove what a run did to a backend, and the developer takes that on in writing. A run on the
web already may target the live store, because Meyar controls the browser and checks every request.

**This amendment** adds a second kind of declaration beside the first: *this backend is production*, at one of two levels, set in
`meyar init` and consented to again on each run.

**Unchanged, whatever the level**: Meyar never presses anything that pays or orders (enforced by its own gate, whichever backend
the app is on); never types a credential or a card number; never submits a contact form; stays inside the app under test; uses
an emulator or a Simulator and never a physical device; does not observe or limit the app's traffic and says so in every report.
The test-backend route (`confirmed_not_production`) is **unchanged and stays the default of every existing config**.

## 2. The choice

Three answers, no default when asked:

| Answer | Meaning | Journeys allowed |
|---|---|---|
| `test` | the backend is a test backend (today) | every approved journey |
| `read_only` | production, and the run only looks | steps `open` and `sort` only. `add_to_cart`, `checkout` and `fill_contact` are refused before any run |
| `full` | production, and the run does what the developer approved | every approved journey, with the test account the developer prepared (no saved card, as today) |

`read_only` is a **promise about what Meyar presses, not about what the app sends**: the app may still send analytics, crash
reports or a push registration on its own, and the report says Meyar cannot see that. The words are in section 6.

## 3. Config

One top-level key, written by the interview, is the **most the project permits**; the platform blocks keep saying what each
backend is.

```yaml
apps:
  production: read_only        # none (the default when absent) | read_only | full

ios:                           # or android:
  app: com.example.store
  backend:
    url: https://api.example.com
    confirmed_production: 2026-12-08     # a date; instead of confirmed_not_production
```

Rules, all checked before the emulator or the Simulator is touched:

1. A backend block names **exactly one** of `confirmed_not_production` and `confirmed_production`. Both, or neither, stops the run
   with the message that names both keys.
2. `confirmed_production` needs `apps.production` to be `read_only` or `full`. With `none` or no `apps` block, the run stops: the
   message says the project has not permitted production runs and names `meyar init`.
3. A production run needs the flag `--confirm-production` on the command line. Without it the run stops and prints one sentence:
   what the backend is, the level, and the flag to type. `--production-scope read_only` may lower a `full` project to read-only
   for one run; it can never raise it.
4. With `read_only`, a journey that uses `add_to_cart`, `checkout` or `fill_contact` is refused before any run, naming the step
   and the journey, like a verb a platform does not run today. The list of allowed steps is a list in code (deny by default).
5. No skill, MCP tool or agent surface passes `--confirm-production` or sets `apps.production`. An agent that wants a production
   run says so in words and the developer types the flag (the same rule as `meyar ai review` in amendment A1 of spec 004).

## 4. The setup interview

`meyar init` gets one more question, asked only when the project looks like it has an app (an `android/` or `ios/` folder, or the
`--apps` option) and never in a run with no `ask` (non-interactive: nothing is written about apps, so the answer stays `none`):

> When Meyar tests your mobile app, which backend may it use? `test` (a test backend only), `read_only` (also production, looking
> only) or `full` (also production, with the journeys you approved). There is no default.

An empty answer asks again; an unknown word stops with the three words. The count of questions rises from 8 to 9 (`MAX_QUESTIONS`).
The answer is written as `apps.production` (`test` is written as `none`). Re-running `meyar init --force` asks again.

## 5. What a production run prints and records

- The first line of the run's output, and the header of the report, say **Production** and the level, before the app's name.
- `report.json` carries `backend: { url, kind: "test" | "production", scope: null | "read_only" | "full", confirmed: <date> }`.
  The report version is raised (its schema keeps accepting the older files).
- The dashboard shows the same words beside the run's name; a run on production is never drawn like a test run.

## 6. The words (Arabic and English, in `report/text.ts`; new rows for the Arabic sheet)

Test (as today, unchanged): "The app was tested against the test backend you declared (…). Meyar does not observe or limit the
app's network traffic: …"

Production, read-only: "The app was tested against its PRODUCTION backend (…), which you confirmed on …, in read-only mode:
Meyar opened and read screens and pressed nothing that adds, saves or sends. Meyar does not observe or limit the app's network
traffic, so it cannot tell you what the app itself sent."

Production, full: "The app was tested against its PRODUCTION backend (…), which you confirmed on …, with the journeys you
approved. Meyar never pays or orders and never submits a form, but it added items to the cart of the test account you prepared.
Meyar does not observe or limit the app's network traffic: what your app sent to production is yours to check."

The Arabic of each is written with the same meaning and marked by the owner on the Arabic sheet before release.

## 7. What this does not do

- It does not watch the app's traffic and does not make production safe: it lets the developer choose, with the words in the report.
- It does not run on a physical phone, an App Store or Play Store build (the Simulator and the emulator need a build they can
  install, which the developer provides), or a store other than the app under test.
- It does not change the web: a run on a live store was already possible and stays as it is.
- It does not let an agent decide: the setting is written by the interview or by hand, and the flag is typed.

## 8. Edits on approval

**Constitution** (Principle II, the app bullet, and Governance): replace "the developer declares the test backend and confirms it
is not production" with "the developer declares the backend and confirms either that it is a test backend or, only where the
project's setup permits it and the run is confirmed on the command line, that it is production, at the read-only or the full
level; the report says which". This weakens a principle, so it is a **MAJOR** change: **8.0.0** (7.0.0 is on `main` from spec 005).
The Sync Impact Report names this amendment.

**Specs**: 003 FR-004 and its clarification; 005 FR-004 and its clarification; the backend entry of both `data-model.md` files.

**Code** (all in `packages/checks/src`): `config/schema.ts` (`BackendSchema` gains `confirmed_production`, an `apps` block),
`cli/resolve.ts` (the checks of section 3, shared by the two platforms), `cli/args.ts` (`--confirm-production`,
`--production-scope`), `run/android.ts` and `run/ios.ts` (the backend record), `run/scenario.ts` (the read-only refusal),
`report/text.ts`, `report/android.ts`, `report/html.ts`, `report/schema` (the new fields), `config/init.ts` (the question),
`dashboard` (the label). The two platforms' device layers are not touched.

**Documents**: README, `docs/android.md`, `docs/ios.md`, `docs/dashboard.md`, CHANGELOG, the Arabic sheet.

**Tests** (targeted, one gate at the end): the config rules of section 3 over both platforms (each refusal and each acceptance,
including both dates, neither, no permission, no flag, scope raised); the read-only refusal for each of the three steps; the
interview (asked only with an app, no default, an empty answer asks again, non-interactive writes nothing); the report words
for the three kinds in both languages; `report.json` old and new; no surface passes the flag (a scan like
`ai-agent-boundary.test.ts`); and a run of the demo app on the emulator against the demo backend declared as production
(`read_only`: one journey refused; `full`: runs) so the proof needs no real production.

## 9. Open points for the owner

1. Is `apps.production: read_only` allowed to be raised per run by a flag? This draft says no (the flag can only lower).
2. A project with both an Android and an iOS app uses one `apps.production` for both. Is that right, or one per platform?
3. Should a production run of the `full` level also need a second confirmation each time (a typed phrase)? The draft says the
   flag is enough.

## 10. Order of work, if approved

T1 constitution and spec edits (orchestrator) · T2 schema, resolve, flags (GLM) · T3 read-only refusal (GLM) · T4 report words,
html, dashboard (GLM) · T5 interview question (Haiku) · T6 documents (GLM) · T7 proofs (Haiku) · T8 one gate, the push, CI, the
Android proof, then the landing; and Spec 005 told before T2, because iOS code on `main` is its work. Owner tasks: approve 8.0.0,
mark the new Arabic rows, and walk one production run of a test account of your own.
