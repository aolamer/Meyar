import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { formatReport } from "../src/cli/format.js";
import { normalizeProfile } from "../src/profile.js";
import { backendLabel, backendLine } from "../src/report/android.js";
import { parsePreviousReport } from "../src/report/diff.js";
import { esc } from "../src/report/html.js";
import { readReportFolder } from "../src/report/read.js";
import { ANDROID_TEXT } from "../src/report/text.js";
import { writeReports } from "../src/report/write.js";
import {
  countResults,
  REPORT_VERSION,
  type RuleResult,
  type RunReport,
  scoreOf,
} from "../src/run/types.js";

/*
 * What a production run says, in the report, the terminal and the read-back (specs/
 * 006-production-app-runs, contracts/production-runs.md section 6), and the proof that a test run's
 * bytes do not move (section 8): the snapshots below were written from the same helpers as
 * report-android.test.ts and report-ios.test.ts before the production wording was added, so any
 * change to a test run's bytes fails here.
 */

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function scratchDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-report-production-"));
  scratch.push(dir);
  return dir;
}

function result(fields: Partial<RuleResult> & Pick<RuleResult, "ruleId" | "status">): RuleResult {
  return {
    title: { ar: "عنوان القاعدة", en: "A rule title" },
    severity: "blocker",
    reason: null,
    measured: null,
    expected: null,
    elements: [],
    scenario: null,
    legal: false,
    source: null,
    ...fields,
  };
}

const VAT_FAIL = result({
  ruleId: "checkout.vat",
  status: "fail",
  title: { ar: "ضريبة القيمة المضافة تساوي ١٥٪", en: "VAT is 15% of the total" },
  measured: { element: "checkout.vat", value: 12.45, as: "value" },
  expected: { comparison: "equals", value: 10.83, tolerance: 0.05 },
  elements: ["checkout.vat"],
  scenario: "product-to-checkout",
});
const TOTALS_PASS = result({
  ruleId: "checkout.totals",
  status: "pass",
  measured: { element: "checkout.total", value: 83, as: "value" },
  expected: { comparison: "equals", value: 83, tolerance: 0.05 },
  elements: ["checkout.total"],
  scenario: "product-to-checkout",
});
const WEB_ONLY = result({
  ruleId: "arabic.clipped",
  status: "not_applicable",
  reason: "not_on_platform",
});
const PHONE_UNREACHED = result({
  ruleId: "checkout.phone",
  status: "could_not_test",
  reason: "page_not_reached",
  elements: ["checkout.mobile"],
});
const FEES_STALE = result({
  ruleId: "checkout.fees",
  status: "map_stale",
  reason: "not_mapped",
  elements: ["checkout.fees"],
});

const APP_ID = "dev.meyar.demo.store";
const URL_TEXT = "http://10.0.2.2:4100";
const IOS_URL_TEXT = "http://127.0.0.1:4100";
const CONFIRMED = "2026-12-08";

/** The backend record a production run states, at the read-only level. */
const PRODUCTION_READONLY = {
  url: URL_TEXT,
  confirmedNotProduction: "",
  signedIn: false,
  kind: "production",
  scope: "read_only",
  confirmedProduction: CONFIRMED,
} as const;

/** The same record at the full level, on an iOS report. */
const PRODUCTION_FULL_IOS = {
  url: IOS_URL_TEXT,
  confirmedNotProduction: "",
  signedIn: false,
  kind: "production",
  scope: "full",
  confirmedProduction: CONFIRMED,
} as const;

/** The declared-backend line of a production run's terminal, as the contract gives it. */
function declaredLine(url: string): string {
  return `backend: ${url}  (declared production by the developer; Meyar does not observe or limit the app's network traffic)`;
}

/** A hand-made Android report, the same input as report-android.test.ts's helper. */
function androidReport(extra: Partial<RunReport> = {}): RunReport {
  const results = [VAT_FAIL, TOTALS_PASS, WEB_ONLY];
  return {
    reportVersion: REPORT_VERSION,
    generatedAt: "2026-12-06T10:30:00.000Z",
    tool: { name: "meyar", version: "0.1.0" },
    pack: { id: "sa-commerce", version: "0.1.0", currency: "SAR" },
    store: APP_ID,
    profile: normalizeProfile({
      countries: ["SA"],
      mode: "builder",
      stage: "pre_launch",
      languages: ["ar", "en"],
      platform: "android",
    }),
    results,
    steps: [
      {
        scenario: "product-to-checkout",
        index: 0,
        verb: "open",
        outcome: "done",
        element: null,
        reason: null,
      },
    ],
    blockedNavigations: [],
    counts: countResults(results),
    score: scoreOf(results),
    timedOut: false,
    evidence: [],
    platform: "android",
    app: { id: APP_ID, versionName: "1.0" },
    environment: {
      serial: "emulator-5554",
      androidRelease: "16",
      sdk: 36,
      screen: { width: 1080, height: 2400 },
      locale: "ar-SA",
      fontScale: 1,
      animations: { window: 0, transition: 0, animator: 0 },
    },
    backend: {
      url: "http://10.0.2.2:4100",
      confirmedNotProduction: "2026-12-06",
      signedIn: false,
    },
    leftApp: [],
    ...extra,
  };
}

/** A hand-made iOS report, the same input as report-ios.test.ts's helper. */
function iosReport(extra: Partial<RunReport> = {}): RunReport {
  const results = [VAT_FAIL, TOTALS_PASS, WEB_ONLY, PHONE_UNREACHED, FEES_STALE];
  return {
    reportVersion: REPORT_VERSION,
    generatedAt: "2026-12-07T10:30:00.000Z",
    tool: { name: "meyar", version: "0.1.0" },
    pack: { id: "sa-commerce", version: "0.1.0", currency: "SAR" },
    store: APP_ID,
    profile: normalizeProfile({
      countries: ["SA"],
      mode: "builder",
      stage: "pre_launch",
      languages: ["ar"],
      platform: "ios",
    }),
    results,
    steps: [
      {
        scenario: "product-to-checkout",
        index: 0,
        verb: "open",
        outcome: "done",
        element: null,
        reason: null,
      },
    ],
    blockedNavigations: [],
    counts: countResults(results),
    score: scoreOf(results),
    timedOut: false,
    evidence: [],
    platform: "ios",
    app: { id: APP_ID, versionName: "1.0", build: "1" },
    environment: {
      udid: "5C2E8F0A-1B2C-4D3E-8F90-A1B2C3D4E5F6",
      device: "iPhone 17",
      iosVersion: "26.5",
      xcode: "26.6",
      screen: { width: 390, height: 844, scale: 3 },
      language: "ar-SA",
      textSize: "large",
      appearance: "light",
      helper: { name: "MeyarHelper", version: "0.1.0" },
      appLanguageRead: false,
    },
    backend: {
      url: "http://127.0.0.1:4100",
      confirmedNotProduction: "2026-12-07",
      signedIn: false,
    },
    leftApp: [],
    ...extra,
  };
}

/** Writes a report with the real writers, as report-android.test.ts's written() does. */
async function written(report: RunReport) {
  const dir = scratchDir();
  const files = await writeReports(dir, report, null);
  return {
    dir,
    json: JSON.parse(fs.readFileSync(files.json, "utf8")) as Record<string, unknown>,
    html: fs.readFileSync(files.html, "utf8"),
  };
}

describe("a test run's bytes do not move", () => {
  it("the Android report.html is byte for byte what this input always gave", async () => {
    const { html } = await written(androidReport());
    expect(html).toMatchSnapshot();
  });

  it("the Android terminal summary is byte for byte what this input always gave", () => {
    expect(formatReport(androidReport())).toMatchSnapshot();
  });

  it("the iOS report.html is byte for byte what this input always gave", async () => {
    const { html } = await written(iosReport());
    expect(html).toMatchSnapshot();
  });

  it("the iOS terminal summary is byte for byte what this input always gave", () => {
    expect(formatReport(iosReport())).toMatchSnapshot();
  });
});

describe("the production statement and label, word for word (contract section 6)", () => {
  it("states read_only exactly, in English and Arabic", () => {
    const statement = ANDROID_TEXT.backendStatementProduction(
      "https://api.example.com",
      CONFIRMED,
      "read_only",
    );
    expect(statement.en).toBe(
      `The app was tested against its PRODUCTION backend (https://api.example.com), which you confirmed on ${CONFIRMED}, in read-only mode: Meyar opened and read screens and pressed nothing that adds, saves or sends. Meyar does not observe or limit the app's network traffic, so it cannot tell you what the app itself sent.`,
    );
    expect(statement.ar).toBe(
      `اختُبر التطبيق على خادم الإنتاج الفعلي (https://api.example.com)، الذي أكدتَ في ${CONFIRMED} أنه خادم إنتاج، بوضع القراءة فقط: فتح معيار الشاشات وقرأها ولم يضغط على أي شيء يضيف أو يحفظ أو يرسل. لا يراقب معيار حركة الشبكة للتطبيق ولا يقيّدها، لذلك لا يستطيع أن يخبرك بما أرسله التطبيق نفسه.`,
    );
  });

  it("states full exactly, in English and Arabic", () => {
    const statement = ANDROID_TEXT.backendStatementProduction(
      "https://api.example.com",
      CONFIRMED,
      "full",
    );
    expect(statement.en).toBe(
      `The app was tested against its PRODUCTION backend (https://api.example.com), which you confirmed on ${CONFIRMED}, with the journeys you approved. Meyar never pays or orders and never submits a form, but it added items to the cart of the test account you prepared. Meyar does not observe or limit the app's network traffic: what your app sent to production is yours to check.`,
    );
    expect(statement.ar).toBe(
      `اختُبر التطبيق على خادم الإنتاج الفعلي (https://api.example.com)، الذي أكدتَ في ${CONFIRMED} أنه خادم إنتاج، بالرحلات التي وافقتَ عليها. لا يدفع معيار ولا يطلب أبدًا ولا يرسل أي نموذج، لكنه أضاف منتجات إلى سلة الحساب التجريبي الذي جهّزتَه. لا يراقب معيار حركة الشبكة للتطبيق ولا يقيّدها: ما أرسله تطبيقك إلى الإنتاج عليك أنت أن تتحقق منه.`,
    );
  });

  it("labels the backend row for both scopes, in both languages", () => {
    expect(ANDROID_TEXT.backendLabelProduction("read_only")).toEqual({
      en: "Backend (production, read-only)",
      ar: "الخادم (إنتاج، للقراءة فقط)",
    });
    expect(ANDROID_TEXT.backendLabelProduction("full")).toEqual({
      en: "Backend (production, full)",
      ar: "الخادم (إنتاج، كامل)",
    });
  });
});

describe("backendLine and the backend label of a report", () => {
  it("keeps today's statement for a test report, in the terminal and the HTML", () => {
    expect(backendLine(androidReport())).toEqual(ANDROID_TEXT.backendStatement(URL_TEXT));
    expect(backendLine(iosReport())).toEqual(ANDROID_TEXT.backendStatement(IOS_URL_TEXT));
  });

  it("states the production statement on a production report, for both scopes", () => {
    expect(backendLine(androidReport({ backend: PRODUCTION_READONLY }))).toEqual(
      ANDROID_TEXT.backendStatementProduction(URL_TEXT, CONFIRMED, "read_only"),
    );
    expect(backendLine(iosReport({ backend: PRODUCTION_FULL_IOS }))).toEqual(
      ANDROID_TEXT.backendStatementProduction(IOS_URL_TEXT, CONFIRMED, "full"),
    );
  });

  it("labels the backend row with the production label on a production run and the test label otherwise", () => {
    expect(backendLabel(androidReport())).toBe(ANDROID_TEXT.backend);
    expect(backendLabel(androidReport({ backend: PRODUCTION_READONLY }))).toEqual(
      ANDROID_TEXT.backendLabelProduction("read_only"),
    );
    expect(backendLabel(iosReport({ backend: PRODUCTION_FULL_IOS }))).toEqual(
      ANDROID_TEXT.backendLabelProduction("full"),
    );
  });
});

describe("the HTML of a production run", () => {
  it("a production Android report states the production statement and not the test one, in both languages", async () => {
    const { html } = await written(androidReport({ backend: PRODUCTION_READONLY }));
    expect(html).toContain(
      esc(ANDROID_TEXT.backendStatementProduction(URL_TEXT, CONFIRMED, "read_only").en),
    );
    expect(html).toContain(
      esc(ANDROID_TEXT.backendStatementProduction(URL_TEXT, CONFIRMED, "read_only").ar),
    );
    expect(html).not.toContain(esc(ANDROID_TEXT.backendStatement(URL_TEXT).en));
    expect(html).not.toContain(esc(ANDROID_TEXT.backendStatement(URL_TEXT).ar));
  });

  it("a production iOS report states the production statement and not the test one, in both languages", async () => {
    const { html } = await written(iosReport({ backend: PRODUCTION_FULL_IOS }));
    expect(html).toContain(
      esc(ANDROID_TEXT.backendStatementProduction(IOS_URL_TEXT, CONFIRMED, "full").en),
    );
    expect(html).toContain(
      esc(ANDROID_TEXT.backendStatementProduction(IOS_URL_TEXT, CONFIRMED, "full").ar),
    );
    expect(html).not.toContain(esc(ANDROID_TEXT.backendStatement(IOS_URL_TEXT).en));
    expect(html).not.toContain(esc(ANDROID_TEXT.backendStatement(IOS_URL_TEXT).ar));
  });
});

describe("the terminal of a production run", () => {
  it("an Android run opens its header with the production line, and its backend line is the declared one", () => {
    const text = formatReport(androidReport({ backend: PRODUCTION_READONLY }));
    const lines = text.split("\n");
    expect(lines[0]).toBe(`Backend: PRODUCTION (read-only), confirmed ${CONFIRMED}`);
    expect(lines[1]).toBe("Platform: Android");
    expect(text).toContain(declaredLine(URL_TEXT));
    expect(text).not.toContain(ANDROID_TEXT.backendStatement(URL_TEXT).en);
    expect(text).not.toContain("test backend:");
  });

  it("an iOS run opens its header with the production line, and its backend line is the declared one", () => {
    const text = formatReport(iosReport({ backend: PRODUCTION_FULL_IOS }));
    const lines = text.split("\n");
    expect(lines[0]).toBe(`Backend: PRODUCTION (full), confirmed ${CONFIRMED}`);
    expect(lines[1]).toBe(`Meyar 0.1.0  platform: ios  app: ${APP_ID} 1.0 (1)`);
    expect(text).toContain(declaredLine(IOS_URL_TEXT));
    expect(text).not.toContain("test backend:");
    expect(text).not.toContain(ANDROID_TEXT.backendStatement(IOS_URL_TEXT).en);
  });
});

describe("reading report.json back", () => {
  it("reads a report whose backend carries the three production fields, and an old one without them", async () => {
    const dir = scratchDir();
    await writeReports(dir, androidReport({ backend: PRODUCTION_READONLY }), null);
    const folder = await readReportFolder(dir);
    expect(folder.report.backend).toEqual(PRODUCTION_READONLY);
  });

  it("parses an earlier report that carries a production backend, and one that does not", () => {
    const production = parsePreviousReport(
      "p.json",
      JSON.stringify(androidReport({ backend: PRODUCTION_READONLY })),
    );
    expect(production.reportVersion).toBe("1.0");
    expect(production.results).toHaveLength(3);
    const older = parsePreviousReport("o.json", JSON.stringify(androidReport()));
    expect(older.reportVersion).toBe("1.0");
  });
});
