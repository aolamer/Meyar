import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { formatReport } from "../src/cli/format.js";
import { normalizeProfile } from "../src/profile.js";
import { diffReports, parsePreviousReport } from "../src/report/diff.js";
import { esc } from "../src/report/html.js";
import { renderJunit, xml } from "../src/report/junit.js";
import { promptFor } from "../src/report/prompt.js";
import { ANDROID_TEXT } from "../src/report/text.js";
import { writeReports } from "../src/report/write.js";
import {
  countResults,
  isAndroidReport,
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-android-"));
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

const APP_ID = "dev.meyar.demo.store";
const PACKAGE_ESCAPE = "evil.<script>";

/** A hand-made Android report: the same writers as a web run, with the platform stated. */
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

/** A web report built the way the web path builds it: no Android field at all. */
function webReport(): RunReport {
  const {
    platform: _p,
    app: _a,
    environment: _e,
    backend: _b,
    leftApp: _l,
    ...web
  } = androidReport();
  return { ...web, store: "http://127.0.0.1:3000" };
}

/** Writes a report with the real writers and returns the folder and the JSON read back. */
async function written(report: RunReport, previous: RunReport | null = null) {
  const dir = scratchDir();
  const prev =
    previous === null ? null : parsePreviousReport("previous.json", JSON.stringify(previous));
  const files = await writeReports(dir, report, prev);
  return {
    dir,
    files,
    json: JSON.parse(fs.readFileSync(files.json, "utf8")) as Record<string, unknown>,
    html: fs.readFileSync(files.html, "utf8"),
    junit: fs.readFileSync(files.junit, "utf8"),
  };
}

const URL_TEXT = "http://10.0.2.2:4100";

/** True when text holds a control character other than tab, newline or carriage return. */
function hasControl(text: string): boolean {
  return [...text].some((char) => {
    const code = char.codePointAt(0) ?? 0;
    return (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) || code === 0x7f;
  });
}

describe("the Android report JSON", () => {
  it("writes every Android field and reads it back unchanged", async () => {
    const report = androidReport({ leftApp: [{ scenario: "s", step: 4, package: "com.x" }] });
    const { json } = await written(report);
    expect(json).toEqual(JSON.parse(JSON.stringify(report)));
    expect(json.platform).toBe("android");
    expect(json.app).toEqual({ id: APP_ID, versionName: "1.0" });
    expect(json.reportVersion).toBe("1.0");
  });

  it("a web report written by the same writers has no Android key", async () => {
    const { json } = await written(webReport());
    for (const key of ["platform", "app", "environment", "backend", "leftApp"]) {
      expect(Object.keys(json)).not.toContain(key);
    }
    expect(isAndroidReport(webReport())).toBe(false);
    expect(isAndroidReport(androidReport())).toBe(true);
  });
});

describe("the Android header and the backend statement", () => {
  it("states the platform, app, emulator and backend in the HTML, in both languages", async () => {
    const { html } = await written(androidReport());
    expect(html).toContain("Android");
    expect(html).toContain("أندرويد");
    expect(html).toContain(APP_ID);
    expect(html).toContain("emulator-5554");
    expect(html).toContain("1080x2400");
    expect(html).toContain(esc(ANDROID_TEXT.backendStatement(URL_TEXT).en));
    expect(html).toContain(esc(ANDROID_TEXT.backendStatement(URL_TEXT).ar));
  });

  it("states the backend statement in the terminal summary, in English as the web summary is", () => {
    const text = formatReport(androidReport());
    expect(text.startsWith("Platform: Android")).toBe(true);
    expect(text).toContain(`App: ${APP_ID} 1.0`);
    expect(text).toContain(ANDROID_TEXT.backendStatement(URL_TEXT).en);
  });

  it("shows the sign-in line and the photo line only when signedIn is true", async () => {
    const signed = androidReport({
      backend: { url: URL_TEXT, confirmedNotProduction: "2026-12-06", signedIn: true },
    });
    const html = (await written(signed)).html;
    expect(html).toContain(esc(ANDROID_TEXT.signedIn.en));
    expect(html).toContain(esc(ANDROID_TEXT.signedIn.ar));
    expect(html).toContain(esc(ANDROID_TEXT.photoLine.en));
    expect(formatReport(signed)).toContain(ANDROID_TEXT.signedIn.en);

    const plain = (await written(androidReport())).html;
    expect(plain).not.toContain(esc(ANDROID_TEXT.signedIn.en));
    expect(plain).not.toContain(esc(ANDROID_TEXT.photoLine.en));
    expect(formatReport(androidReport())).not.toContain(ANDROID_TEXT.signedIn.en);
  });

  it("warns about a language other than Arabic and a text size other than 1.0, only when they apply", () => {
    const english = androidReport({
      environment: { ...androidReport().environment, locale: "en-US" } as RunReport["environment"],
    });
    expect(formatReport(english)).toContain(ANDROID_TEXT.languageWarning.en);
    expect(formatReport(androidReport())).not.toContain(ANDROID_TEXT.languageWarning.en);

    const large = androidReport({
      environment: { ...androidReport().environment, fontScale: 1.3 } as RunReport["environment"],
    });
    expect(formatReport(large)).toContain("it is 1.3");
    expect(formatReport(androidReport())).not.toContain("text size is not 1.0");
  });

  it("writes the language and text size warnings in the HTML", async () => {
    const large = androidReport({
      environment: { ...androidReport().environment, fontScale: 1.3 } as RunReport["environment"],
    });
    const html = (await written(large)).html;
    expect(html).toContain(esc(ANDROID_TEXT.textSizeWarning("1.3").en));
    expect(html).toContain(esc(ANDROID_TEXT.textSizeWarning("1.3").ar));
    expect(html).not.toContain(esc(ANDROID_TEXT.languageWarning.en));
  });
});

describe("Left the app", () => {
  const left = androidReport({
    leftApp: [{ scenario: "product-to-checkout", step: 4, package: PACKAGE_ESCAPE }],
  });

  it("lists the departure in the terminal summary as text", () => {
    const text = formatReport(left);
    expect(text).toContain(`${ANDROID_TEXT.leftAppTitle.en}:`);
    expect(text).toContain(PACKAGE_ESCAPE);
    expect(text).toContain("step 4");
    expect(text).toContain(ANDROID_TEXT.leftAppSentence.en);
  });

  it("lists the departure in the HTML with the package as plain text, never a link", async () => {
    const html = (await written(left)).html;
    expect(html).toContain(esc(ANDROID_TEXT.leftAppTitle.en));
    expect(html).toContain(esc(ANDROID_TEXT.leftAppTitle.ar));
    expect(html).toContain("evil.&lt;script&gt;");
    expect(html).not.toContain("<script>evil");
    expect(html).not.toMatch(/<a [^>]*evil/u);
    expect(html).toContain(esc(ANDROID_TEXT.leftAppSentence.en));
  });

  it("does not write a Left the app section for an empty list", async () => {
    const html = (await written(androidReport())).html;
    expect(html).not.toContain(esc(ANDROID_TEXT.leftAppTitle.en));
  });
});

describe("the JUnit report of an Android run", () => {
  it("names the suite meyar.android.<app id> and carries the four properties", () => {
    const text = renderJunit(androidReport({ app: { id: APP_ID, versionName: "1.0" } }));
    expect(text).toContain(`<testsuites name="meyar.android.${APP_ID}"`);
    expect(text).toContain('<property name="platform" value="android"/>');
    expect(text).toContain('<property name="androidRelease" value="16"/>');
    expect(text).toContain('<property name="sdk" value="36"/>');
    expect(text).toContain('<property name="appVersionName" value="1.0"/>');
  });

  it("writes unknown where a value could not be read, and a web JUnit keeps its suite name", () => {
    const text = renderJunit(androidReport({ app: undefined, environment: undefined }));
    expect(text).toContain('<property name="androidRelease" value="unknown"/>');
    expect(text).toContain('<property name="sdk" value="unknown"/>');
    expect(text).toContain('<property name="appVersionName" value="unknown"/>');
    expect(renderJunit(webReport())).toContain('<testsuites name="meyar"');
    expect(renderJunit(webReport())).not.toContain('name="platform"');
  });
});

describe("the comparison with a previous run", () => {
  it("does not compare an Android run with a web run, in either direction", () => {
    const android = parsePreviousReport("a.json", JSON.stringify(androidReport()));
    const web = parsePreviousReport("w.json", JSON.stringify(webReport()));
    const fromWeb = diffReports(web, androidReport());
    const toWeb = diffReports(android, webReport());
    expect(fromWeb.notCompared).toBe(true);
    expect(fromWeb.entries).toEqual([]);
    expect(toWeb.notCompared).toBe(true);
    expect(toWeb.entries).toEqual([]);
  });

  it("writes the not-compared note and no change list in the HTML and the terminal", async () => {
    const { html } = await written(androidReport(), webReport());
    expect(html).toContain(esc(ANDROID_TEXT.notCompared.en));
    expect(html).toContain(esc(ANDROID_TEXT.notCompared.ar));
    const text = formatReport(
      androidReport(),
      diffReports(parsePreviousReport("w.json", JSON.stringify(webReport())), androidReport()),
    );
    expect(text).toContain(ANDROID_TEXT.notCompared.en);
    expect(text).not.toContain("Since the run");
  });

  it("compares an Android run with an Android run as usual", () => {
    const earlier = androidReport({
      results: [{ ...VAT_FAIL, status: "pass" }, TOTALS_PASS, WEB_ONLY],
    });
    const diff = diffReports(
      parsePreviousReport("e.json", JSON.stringify(earlier)),
      androidReport(),
    );
    expect(diff.notCompared).toBeUndefined();
    expect(diff.entries.map((entry) => [entry.ruleId, entry.change])).toEqual([
      ["checkout.vat", "regressed"],
    ]);
  });
});

describe("the Android prompt", () => {
  it("names the platform and holds no markup, backend or leftApp text", () => {
    const report = androidReport({
      backend: {
        url: "https://evil.example/<img>",
        confirmedNotProduction: "2026-12-06",
        signedIn: true,
      },
      leftApp: [{ scenario: "s", step: 1, package: PACKAGE_ESCAPE }],
    });
    const prompt = promptFor(VAT_FAIL, report) ?? "";
    expect(prompt).toContain("platform android");
    expect(prompt).not.toContain("<");
    expect(prompt).not.toContain("evil.example");
    expect(prompt).not.toContain(PACKAGE_ESCAPE);
  });
});

describe("sanitising of app, version and package text", () => {
  const hostile = androidReport({
    app: { id: "dev.<x>&\u0001y", versionName: "1.0<b>\u0007" },
    leftApp: [{ scenario: "s<b>", step: 2, package: "com.a&b\u0002" }],
  });

  it("keeps raw markup and control characters out of the HTML, JUnit and terminal", async () => {
    const { html, junit } = await written(hostile);
    const terminal = formatReport(hostile);
    for (const out of [html, junit, terminal]) expect(hasControl(out)).toBe(false);
    expect(html).toContain("dev.&lt;x&gt;&amp;y");
    expect(html).not.toContain("dev.<x>");
    expect(html).toContain("com.a&amp;b");
    expect(junit).toContain(xml("dev.<x>&y"));
    expect(junit).not.toContain("dev.<x>");
  });

  it("writes the JSON with control characters escaped, and reads it back", async () => {
    const { dir, json } = await written(hostile);
    const text = fs.readFileSync(path.join(dir, "report.json"), "utf8");
    expect(hasControl(text)).toBe(false);
    expect(json.app).toEqual({ id: "dev.<x>&\u0001y", versionName: "1.0<b>\u0007" });
  });
});
