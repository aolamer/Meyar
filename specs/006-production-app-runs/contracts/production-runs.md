# Contract: runs of a mobile app against production (amendment, specs 003 and 005)

Read with `../amendment.md`. This file pins every name, text and shape; where it differs from the amendment, this file wins.
Platforms: Android and iOS, one rule. A **test run** (`confirmed_not_production`) must stay **byte-identical** in its output, its
`report.json` and its report HTML to what it is today; every new field is absent on a test run.

## 1. Config

`packages/checks/src/config/schema.ts`:

```yaml
apps:
  production: read_only          # none | read_only | full ; absent means none
android:                         # or ios:
  backend:
    url: https://api.example.com
    confirmed_production: 2026-12-08   # an ISO date, like confirmed_not_production
```

- `BackendSchema` (shared by `android` and `ios`) gains `confirmed_production: IsoDate.optional()`; it stays `.strict()`.
- `ConfigFileSchema` gains `apps: AppsSchema.optional()`, `AppsSchema = z.object({ production: z.enum(["none","read_only","full"]).default("none") }).strict()`.

## 2. The resolver (one function for both platforms)

New file `packages/checks/src/cli/backend.ts`:

```ts
export type BackendKind = "test" | "production";
export type ProductionScope = "read_only" | "full";
export interface ResolvedBackend {
  readonly url: string;
  readonly kind: BackendKind;
  readonly scope: ProductionScope | null;      // null for a test backend
  readonly confirmedNotProduction: string;     // the date on a test backend, "" on a production one
  readonly confirmedProduction: string;        // the date on a production backend, "" on a test one
}
export interface BackendFlags {
  readonly confirmProduction: boolean;          // --confirm-production
  readonly productionScope: ProductionScope | null;   // --production-scope
  readonly forRun: boolean;                      // true for `meyar run` and `meyar map-check`; inspect passes false
}
export function resolveBackend(
  platform: "android" | "ios",
  apps: { production: "none" | "read_only" | "full" } | undefined,
  backend: { url?: string; confirmed_not_production?: string; confirmed_production?: string } | undefined,
  flags: BackendFlags,
): ResolvedBackend;
```

It throws the platform's existing "backend missing" error (the existing message, unchanged) when `url` is absent or empty, or when neither date
is present. Then, in this order, it throws a `RunError`-style refusal (exit 2, same class the platform uses for its other refusals; for
iOS an `IosRunError` with code `backend_invalid`, for Android a `PreflightError` with code `backend_invalid`; the codes are added
to the unions) with these texts, **exactly**:

| # | When | Text |
|---|---|---|
| R1 | both dates present | `The backend names both confirmed_not_production and confirmed_production. Name only one: the date you confirmed that it is not production, or the date you confirmed that it is production.` |
| R2 | `confirmed_production` and `apps.production` is `none` or absent | `The project has not permitted production runs. This backend names confirmed_production, but apps.production is none. Run meyar init, or set apps.production to read_only or full in meyar.config.yaml.` |
| R3 | production, `forRun`, and `confirmProduction` is false | `This run is against a PRODUCTION backend (<url>) at the <scope> level. Type --confirm-production to run it. Meyar does not observe or limit the app's network traffic.` |
| R4 | `productionScope` is `full` and the permitted level is `read_only` | `--production-scope full is above the level this project permits (read_only). The flag can only lower the level.` |
| R5 | `confirmProduction` or `productionScope` given and the backend is a test backend | `--confirm-production and --production-scope belong to a production backend, but this backend is declared with confirmed_not_production. Remove the flags, or declare the backend as production.` |

`<scope>` is `read-only` or `full` (the effective scope, after `--production-scope`). Order of checks: missing, R1, R5, R2, R4, R3. R3, R4 and
R5 apply only when `forRun` is true: a run and a map check. Inspect (`forRun` false) accepts a production backend that passes missing,
R1 and R2 and needs no flag, because it presses nothing. (Amended 2026-12-10, spec 005 ledger R43: map-check was `forRun` false on the
premise that it presses nothing, but it walks the approved journeys with their presses; on the iBrand production app it pressed
add-to-cart twice. It now takes `--confirm-production` and `--production-scope`, and at `read_only` it walks only the journeys with no
refused step, `readOnlyWalk`, naming each one it leaves out.) The effective scope is `productionScope ?? apps.production`.

## 3. Flags (`packages/checks/src/cli/args.ts`)

- `--confirm-production` (boolean) and `--production-scope <read_only|full>` are accepted by `meyar run` with `--platform android` or
  `--platform ios` only. Every other command, and `run` without `--platform` or with `--platform web`, refuses them as unknown options
  (the way `--udid` is refused today). `--production-scope` with another word stops with: `--production-scope takes read_only or full.`
- `RunArgs` and the app-run args carry `confirmProduction: boolean` and `productionScope: ProductionScope | null`.
- `resolveAndroidRun` and `resolveIosRun` call `resolveBackend` (inspect with `forRun: false`, a run and map-check with `forRun: true`) and put its result in the run
  options; the iOS resolver's "backend missing" check moves into `resolveBackend`.

## 4. The run records

- `AndroidRunOptions.backend` and `IosRunOptions.backend` become `ResolvedBackend` (type imported from `cli/backend.ts`, or a copy in `run/types.ts`
  if an import would make a cycle).
- `preflightAndroid`: the "backend missing" test accepts either date. `ios/device.ts` `PreflightConfig.backend` gains
  `confirmed_production?: boolean`; `preflight` accepts `confirmed_not_production === true || confirmed_production === true`.
- `AndroidBackend` and `IosBackend` (in `run/types.ts`) gain, **optional**: `kind?: "test" | "production"`, `scope?: ProductionScope`,
  `confirmedProduction?: string`. On a **test** run none of the three is set (the report stays as today). On a **production** run:
  `kind: "production"`, `scope`, `confirmedProduction: <date>`, and `confirmedNotProduction: ""`.
- The report schema that reads `report.json` back (find it: the dashboard and the layer read reports) accepts the three optional fields.

## 5. The read-only refusal (`run/scenario.ts`, `run/run.ts`)

With `scope === "read_only"`, the steps `add_to_cart`, `checkout` and `fill_contact` are refused **before anything runs**, for every approved
journey that will run, with exit 2 and this text (the journey id and the 1-based step number come from the journey):
`This run is read-only on a production backend, so journey <id> step <n> (<verb>) is refused. Only open and sort are allowed. Nothing was run.`
The allowed list is a constant in code and everything else is refused (deny by default): `["open", "sort"]` plus bare navigation verbs
if the code has any that only move (check `AVAILABLE_VERBS`; today there are none besides the six listed). `search` is not an app verb.

## 6. What a production run says (`report/text.ts`, Arabic and English)

New in `ANDROID_TEXT` (the backend statement is shared by both platforms), next to `backendStatement` which stays unchanged for test runs:

```ts
backendLabelProduction: (scope) => Bilingual  // en "Backend (production, read-only)" or "Backend (production, full)"; ar "الخادم (إنتاج، للقراءة فقط)" or "الخادم (إنتاج، كامل)"
backendStatementProduction: (url, date, scope) => Bilingual
```

- read_only, en: `The app was tested against its PRODUCTION backend (${url}), which you confirmed on ${date}, in read-only mode: Meyar opened and read screens and pressed nothing that adds, saves or sends. Meyar does not observe or limit the app's network traffic, so it cannot tell you what the app itself sent.`
- read_only, ar: `اختُبر التطبيق على خادم الإنتاج الفعلي (${url})، الذي أكدتَ في ${date} أنه خادم إنتاج، بوضع القراءة فقط: فتح معيار الشاشات وقرأها ولم يضغط على أي شيء يضيف أو يحفظ أو يرسل. لا يراقب معيار حركة الشبكة للتطبيق ولا يقيّدها، لذلك لا يستطيع أن يخبرك بما أرسله التطبيق نفسه.`
- full, en: `The app was tested against its PRODUCTION backend (${url}), which you confirmed on ${date}, with the journeys you approved. Meyar never pays or orders and never submits a form, but it added items to the cart of the test account you prepared. Meyar does not observe or limit the app's network traffic: what your app sent to production is yours to check.`
- full, ar: `اختُبر التطبيق على خادم الإنتاج الفعلي (${url})، الذي أكدتَ في ${date} أنه خادم إنتاج، بالرحلات التي وافقتَ عليها. لا يدفع معيار ولا يطلب أبدًا ولا يرسل أي نموذج، لكنه أضاف منتجات إلى سلة الحساب التجريبي الذي جهّزتَه. لا يراقب معيار حركة الشبكة للتطبيق ولا يقيّدها: ما أرسله تطبيقك إلى الإنتاج عليك أنت أن تتحقق منه.`

`backendLine(report)` (report/android.ts) returns the production statement when `report.backend?.kind === "production"`, else today's.
The report's backend label row uses the production label then. In the terminal (`cli/format.ts`), a production run prints, **as the first line
of the app header, before the platform line**: `Backend: PRODUCTION (read-only), confirmed 2026-12-08` (or `(full)`), and its backend
line reads `backend: <url>  (declared production by the developer; Meyar does not observe or limit the app's network traffic)` instead of `test backend: ...`.
The dashboard shows `Production · read-only` (or `· full`) beside the run's name, in both languages, never drawn like a test run.

## 7. The interview (`packages/checks/src/config/init.ts`, `detect.ts`, `cli/args.ts`)

- `MAX_QUESTIONS` becomes 9. New question id `apps`, asked **only when** `detect` found an app (an `android/` or `ios/` folder at the project
  root; new field `hasApp: boolean` on the detection result) **and** `ask` is not null. Prompt (exactly):
  `When Meyar tests your mobile app, which backend may it use? test (a test backend only), read_only (also production, looking only) or full (also production, with the journeys you approve)`.
  Choices `test/read_only/full`, **no default** (the prompt line shows no bracketed default). An empty answer asks again, at most three times, then stops
  with `apps: choose test, read_only or full.`; an unknown word stops with the same text.
- `meyar init --apps <test|read_only|full>` presets the answer (never asked); any other word is refused with `--apps takes test, read_only or full.` (the form of `--production-scope takes read_only or full.`; only the interview's own stop says `apps: choose test, read_only or full.`). Another command refuses `--apps` as an unknown option. With no `ask` and no preset,
  the question is skipped and nothing about apps is written.
- The written config gains `apps:\n  production: <none|read_only|full>` (`test` is written as `none`) after the existing keys, and only when the question was answered or preset.
- Existing questions, order and defaults do not change.

## 8. What must not change

Pay and order are still refused by the action gate on every backend; a test backend's behaviour, texts and files are unchanged; the web is
unchanged; `ios` and `android` device layers (`ios/`, `android/` folders other than `ios/device.ts` and `android/device.ts` messages) are not edited
beyond section 4; no skill, MCP tool or agent surface sets `apps.production` or passes `--confirm-production` (a test, task T7, proves it).
