import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { afterAll, describe, expect, it } from "vitest";
import { formatReport } from "../src/cli/format.js";
import { normalizeProfile } from "../src/profile.js";
import { diffReports, parsePreviousReport } from "../src/report/diff.js";
import { esc } from "../src/report/html.js";
import { PROVEN_IOS_VERSIONS } from "../src/report/ios.js";
import { renderJunit, xml } from "../src/report/junit.js";
import { promptFor } from "../src/report/prompt.js";
import { ANDROID_TEXT, IOS_TEXT } from "../src/report/text.js";
import { writeReports } from "../src/report/write.js";
import {
  countResults,
  REPORT_VERSION,
  type RuleResult,
  type RunReport,
  scoreOf,
} from "../src/run/types.js";

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function scratchDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-ios-report-"));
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
const BACKEND_URL = "http://127.0.0.1:4100";
const HELPER = "MeyarHelper 0.1.0";
/** The helper statement as contracts/report-ios.md section 2 gives it, with the helper's version filled in. */
const HELPER_EN = `This run used Meyar's own helper inside the iOS Simulator (${HELPER}) to read the screen and press where Meyar's checks allowed. The helper decides nothing. Your app was not changed.`;
const HELPER_AR = `استخدم هذا الفحص مساعدَ معيار الخاص داخل محاكي iOS (${HELPER}) لقراءة الشاشة والضغط حيث سمحت فحوص معيار. المساعد لا يقرر شيئًا، ولم يُغيَّر تطبيقك.`;

/** A hand-made iOS report: the same writers as a run, with the Simulator, the helper and the backend stated. */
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
    backend: { url: BACKEND_URL, confirmedNotProduction: "2026-12-07", signedIn: false },
    leftApp: [],
    ...extra,
  };
}

/** A web report built the way the web path builds it: no iOS field at all. */
function webReport(): RunReport {
  const { platform: _p, app: _a, environment: _e, backend: _b, leftApp: _l, ...web } = iosReport();
  return { ...web, store: "http://127.0.0.1:3000" };
}

/** Writes a report with the real writers, first putting the given pictures into the folder. */
async function written(
  report: RunReport,
  previous: RunReport | null = null,
  pictures: readonly string[] = [],
) {
  const dir = scratchDir();
  for (const file of pictures) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(
      path.join(dir, file),
      new Uint8Array(PNG.sync.write(new PNG({ width: 2, height: 2 }))),
    );
  }
  const prev =
    previous === null ? null : parsePreviousReport("previous.json", JSON.stringify(previous));
  const files = await writeReports(dir, report, prev);
  return {
    dir,
    json: JSON.parse(fs.readFileSync(files.json, "utf8")) as Record<string, unknown>,
    html: fs.readFileSync(files.html, "utf8"),
    junit: fs.readFileSync(files.junit, "utf8"),
  };
}

/** Each English label of the header rows, in the order they appear in the HTML. */
function positionsOf(text: string, labels: readonly string[]): number[] {
  return labels.map((label) => text.indexOf(`>${label}</span>`));
}

describe("the iOS report JSON", () => {
  it("writes every iOS field and reads it back unchanged", async () => {
    const report = iosReport({
      leftApp: [
        { scenario: "product-to-checkout", step: 4, bundle: null },
        { scenario: "product-to-checkout", step: 5, bundle: "com.apple.Preferences" },
      ],
    });
    const { json } = await written(report);
    expect(json).toEqual(JSON.parse(JSON.stringify(report)));
    expect(json.platform).toBe("ios");
    expect(json.app).toEqual({ id: APP_ID, versionName: "1.0", build: "1" });
    expect(json.reportVersion).toBe("1.0");
    expect(json.leftApp).toEqual(report.leftApp);
  });

  it("states that the app's language was not read, in the environment", async () => {
    const { json } = await written(iosReport());
    const environment = json.environment as Record<string, unknown>;
    expect(environment.appLanguageRead).toBe(false);
    expect(environment.helper).toEqual({ name: "MeyarHelper", version: "0.1.0" });
    expect(environment.screen).toEqual({ width: 390, height: 844, scale: 3 });
  });
});

describe("a web report keeps no iOS field", () => {
  it("writes the web JSON with none of the iOS keys, and the web JUnit under the plain suite name", async () => {
    const { json, junit } = await written(webReport());
    for (const key of ["platform", "app", "environment", "backend", "leftApp"]) {
      expect(Object.keys(json)).not.toContain(key);
    }
    expect(junit).toContain('<testsuites name="meyar"');
    expect(junit).not.toContain("iosVersion");
  });
});

describe("the iOS header", () => {
  it("states the platform, the app, the Simulator, the helper and Xcode in that order", async () => {
    const { html } = await written(iosReport());
    const labels = [
      "Platform",
      "App",
      "Device",
      "iOS version",
      "Screen",
      "Language",
      "Text size",
      "Appearance",
      "Helper",
      "Xcode",
    ];
    const at = positionsOf(html, labels);
    for (const position of at) expect(position).toBeGreaterThan(-1);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(html).toContain("iOS");
    expect(html).toContain("iPhone 17");
    expect(html).toContain("1170x2532");
    expect(html).toContain("MeyarHelper 0.1.0");
    expect(html).not.toContain("emulator");
  });

  it("states the platform, the Simulator and the helper first in the terminal summary", () => {
    const lines = formatReport(iosReport()).split("\n");
    expect(lines[0]).toBe(`Meyar 0.1.0  platform: ios  app: ${APP_ID} 1.0 (1)`);
    expect(lines[1]).toBe(
      "iPhone 17  iOS 26.5  1170x2532  language ar-SA  text size large  appearance light",
    );
    expect(lines[2]).toBe("helper: MeyarHelper 0.1.0 (built with Xcode 26.6)");
  });

  it("states the fixed backend statement, and the sign-in and photo lines only when signed in, in both languages", async () => {
    const { html } = await written(iosReport());
    expect(html).toContain(esc(ANDROID_TEXT.backendStatement(BACKEND_URL).en));
    expect(html).toContain(esc(ANDROID_TEXT.backendStatement(BACKEND_URL).ar));
    expect(html).not.toContain(esc(ANDROID_TEXT.signedIn.en));
    expect(formatReport(iosReport())).toContain(ANDROID_TEXT.backendStatement(BACKEND_URL).en);

    const signed = iosReport({
      backend: { url: BACKEND_URL, confirmedNotProduction: "2026-12-07", signedIn: true },
    });
    const signedHtml = (await written(signed)).html;
    expect(signedHtml).toContain(esc(ANDROID_TEXT.signedIn.en));
    expect(signedHtml).toContain(esc(ANDROID_TEXT.signedIn.ar));
    expect(signedHtml).toContain(esc(ANDROID_TEXT.photoLine.en));
    expect(formatReport(signed)).toContain(ANDROID_TEXT.signedIn.en);
  });

  it("states the helper statement in both languages, in the HTML and the terminal", async () => {
    const { html } = await written(iosReport());
    expect(html).toContain(esc(HELPER_EN));
    expect(html).toContain(esc(HELPER_AR));
    expect(formatReport(iosReport())).toContain(HELPER_EN);
  });
});

describe("the warnings of an iOS run", () => {
  it("warns about a language other than Arabic, and not about Arabic", () => {
    const english = iosReport({
      environment: { ...iosReport().environment, language: "en-US" } as RunReport["environment"],
    });
    expect(formatReport(english)).toContain(IOS_TEXT.languageWarning.en);
    expect(formatReport(iosReport())).not.toContain(IOS_TEXT.languageWarning.en);
  });

  it("warns about a text size other than large, and not about large", async () => {
    const small = iosReport({
      environment: { ...iosReport().environment, textSize: "x-large" } as RunReport["environment"],
    });
    expect(formatReport(small)).toContain("it is x-large");
    const html = (await written(small)).html;
    expect(html).toContain(esc(IOS_TEXT.textSizeWarning("x-large").en));
    expect(html).toContain(esc(IOS_TEXT.textSizeWarning("x-large").ar));
    expect(formatReport(iosReport())).not.toContain("text size is not large");
  });

  it("always says that the app's own language setting was not read", async () => {
    const { html } = await written(iosReport());
    expect(html).toContain(esc(IOS_TEXT.appLanguageNotRead.en));
    expect(html).toContain(esc(IOS_TEXT.appLanguageNotRead.ar));
    expect(formatReport(iosReport())).toContain(IOS_TEXT.appLanguageNotRead.en);
  });

  it("warns about an iOS version the proof did not use, and not about one it did", () => {
    expect(PROVEN_IOS_VERSIONS).toContain("26.5");
    const other = iosReport({
      environment: { ...iosReport().environment, iosVersion: "18.0" } as RunReport["environment"],
    });
    expect(formatReport(other)).toContain(IOS_TEXT.unprovenVersionWarning("18.0").en);
    expect(formatReport(iosReport())).not.toContain("is not one the iOS proof ran on");
  });
});

describe("Left the app and Walls", () => {
  it("lists a departure with the bundle the shopper was found in, escaped in the HTML", async () => {
    const left = iosReport({
      leftApp: [{ scenario: "product-to-checkout", step: 4, bundle: "com.a<b>&" }],
    });
    const text = formatReport(left);
    expect(text).toContain(`${ANDROID_TEXT.leftAppTitle.en}:`);
    expect(text).toContain("com.a<b>&");
    expect(text).toContain(ANDROID_TEXT.leftAppSentence.en);
    const html = (await written(left)).html;
    expect(html).toContain("com.a&lt;b&gt;&amp;");
    expect(html).toContain(esc(ANDROID_TEXT.leftAppSentence.en));
  });

  it("shows unknown for a departure whose bundle was not named", async () => {
    const html = (await written(iosReport({ leftApp: [{ scenario: "s", step: 2, bundle: null }] })))
      .html;
    expect(html).toContain(">unknown</bdi>");
  });

  it("lists each wall by scenario and step with the fixed reason and no other text", async () => {
    const walled = iosReport({
      steps: [
        ...iosReport().steps,
        {
          scenario: "product-to-checkout",
          index: 3,
          verb: "checkout",
          outcome: "wall",
          element: null,
          reason: "blocked_by_wall",
        },
      ],
    });
    const html = (await written(walled)).html;
    expect(html).toContain(esc(IOS_TEXT.wallsTitle.en));
    expect(html).toContain(esc(IOS_TEXT.wallsTitle.ar));
    expect(html).toContain(esc(IOS_TEXT.wallReason.en));
    expect(html).toContain(esc(IOS_TEXT.wallReason.ar));
    const text = formatReport(walled);
    expect(text).toContain(`${IOS_TEXT.wallsTitle.en}:`);
    expect(text).toContain(`product-to-checkout · step 3 · ${IOS_TEXT.wallReason.en}`);
  });

  it("writes no Walls section when no step was a wall", async () => {
    const html = (await written(iosReport())).html;
    expect(html).not.toContain(esc(IOS_TEXT.wallsTitle.en));
    expect(formatReport(iosReport())).not.toContain(`${IOS_TEXT.wallsTitle.en}:`);
  });
});

describe("the JUnit report of an iOS run", () => {
  it("names the suite meyar.ios.<bundle id> and carries the four properties", () => {
    const text = renderJunit(iosReport());
    expect(text).toContain(`<testsuites name="meyar.ios.${APP_ID}"`);
    expect(text).toContain('<property name="platform" value="ios"/>');
    expect(text).toContain('<property name="iosVersion" value="26.5"/>');
    expect(text).toContain('<property name="device" value="iPhone 17"/>');
    expect(text).toContain('<property name="appVersionName" value="1.0"/>');
    expect(text).not.toContain('name="androidRelease"');
  });

  it("writes unknown where an iOS value could not be read", () => {
    const text = renderJunit(iosReport({ environment: undefined }));
    expect(text).toContain('<property name="iosVersion" value="unknown"/>');
    expect(text).toContain('<property name="device" value="unknown"/>');
  });

  it("skips the not applicable, could not test and map stale rules, and fails only a failed one", () => {
    const text = renderJunit(iosReport());
    expect(text.match(/<failure /gu)?.length).toBe(1);
    expect(text.match(/<skipped /gu)?.length).toBe(3);
    expect(text).toContain(`message="${xml("Not applicable")}`);
    expect(text).toContain(`message="${xml("Could not test")}`);
    expect(text).toContain(`message="${xml("Map stale")}`);
  });
});

describe("the comparison with a previous run", () => {
  it("does not compare an iOS run with an Android run, and says so", async () => {
    const android = iosReport({ platform: "android" });
    const { html } = await written(iosReport(), android);
    expect(html).toContain(esc(ANDROID_TEXT.notCompared.en));
    expect(html).toContain(esc(ANDROID_TEXT.notCompared.ar));
    const diff = diffReports(parsePreviousReport("a.json", JSON.stringify(android)), iosReport());
    expect(diff.notCompared).toBe(true);
    expect(diff.entries).toEqual([]);
  });

  it("compares an iOS run with an iOS run as usual", () => {
    const earlier = iosReport({
      results: [
        { ...VAT_FAIL, status: "pass" },
        TOTALS_PASS,
        WEB_ONLY,
        PHONE_UNREACHED,
        FEES_STALE,
      ],
    });
    const diff = diffReports(parsePreviousReport("e.json", JSON.stringify(earlier)), iosReport());
    expect(diff.notCompared).toBeUndefined();
    expect(diff.entries.map((entry) => [entry.ruleId, entry.change])).toEqual([
      ["checkout.vat", "regressed"],
    ]);
  });
});

describe("the evidence pictures and the prompt", () => {
  it("embeds the evidence pictures of an iOS run in report.html", async () => {
    const report = iosReport({
      evidence: [{ element: "checkout.vat", page: "checkout", file: "evidence/checkout.vat.png" }],
    });
    const { html, dir } = await written(report, null, ["evidence/checkout.vat.png"]);
    expect(fs.existsSync(path.join(dir, "evidence", "checkout.vat.png"))).toBe(true);
    expect(html).toContain("data:image/png;base64,");
  });

  it("names the platform in the prompt of a result and holds no iOS text from the store", () => {
    const prompt = promptFor(VAT_FAIL, iosReport()) ?? "";
    expect(prompt).toContain("platform ios");
    expect(prompt).not.toContain("<");
  });
});

describe("the reasons of a run that stops before any press", () => {
  it("keeps the contract's words for the helper and the persona", () => {
    expect(IOS_TEXT.helperUnavailable.en).toBe(
      "The helper could not run in the Simulator, so the screen was not read",
    );
    expect(IOS_TEXT.helperUnavailable.ar).toBe("تعذّر تشغيل المساعد على المحاكي، فلم تُقرأ الشاشة");
    expect(IOS_TEXT.personaMismatch.en).toBe(
      "The Simulator's settings do not match the approved persona",
    );
    expect(IOS_TEXT.personaMismatch.ar).toBe("إعدادات المحاكي لا تطابق الشخصية المعتمدة");
  });
});
