import { describe, expect, it } from "vitest";
import { normalizeProfile } from "../src/profile.js";
import { diffReports, parsePreviousReport } from "../src/report/diff.js";
import {
  countResults,
  isAppReport,
  platformOf,
  REPORT_VERSION,
  type RunReport,
  scoreOf,
} from "../src/run/types.js";

const STORE = "dev.meyar.demo.store";

/** A minimal report for one platform: a web report has no `platform` key at all. */
function reportFor(platform: "web" | "android" | "ios", generatedAt: string): RunReport {
  const results = [
    {
      ruleId: "checkout.vat",
      title: { ar: "ضريبة", en: "VAT is 15% of the total" },
      severity: "blocker" as const,
      status: "fail" as const,
      reason: null,
      measured: { element: "checkout.vat", value: 12.45, as: "value" as const },
      expected: { comparison: "equals" as const, value: 10.83, tolerance: 0.05 },
      elements: ["checkout.vat"],
      scenario: "product-to-checkout",
      legal: false,
      source: null,
    },
  ];
  const base = {
    reportVersion: REPORT_VERSION,
    generatedAt,
    tool: { name: "meyar", version: "0.1.0" },
    pack: { id: "sa-commerce", version: "0.1.0", currency: "SAR" },
    store: STORE,
    profile: normalizeProfile({
      countries: ["SA"],
      mode: "builder",
      stage: "pre_launch",
      languages: ["ar", "en"],
      ...(platform === "web" ? {} : { platform }),
    }),
    results,
    steps: [],
    blockedNavigations: [],
    counts: countResults(results),
    score: scoreOf(results),
    timedOut: false,
    evidence: [],
  };
  return platform === "web" ? base : { ...base, platform };
}

const JSON_OF = (report: RunReport) => JSON.stringify(report);

describe("platformOf", () => {
  it("is web for a report with no platform", () => {
    expect(platformOf(reportFor("web", "2026-12-06T10:00:00.000Z"))).toBe("web");
  });

  it("is android for an Android report", () => {
    expect(platformOf(reportFor("android", "2026-12-06T10:00:00.000Z"))).toBe("android");
  });

  it("is ios for an iOS report", () => {
    expect(platformOf(reportFor("ios", "2026-12-06T10:00:00.000Z"))).toBe("ios");
  });
});

describe("isAppReport", () => {
  it("is false for a web report and true for an Android or an iOS report", () => {
    expect(isAppReport(reportFor("web", "2026-12-06T10:00:00.000Z"))).toBe(false);
    expect(isAppReport(reportFor("android", "2026-12-06T10:00:00.000Z"))).toBe(true);
    expect(isAppReport(reportFor("ios", "2026-12-06T10:00:00.000Z"))).toBe(true);
  });
});

describe("the comparison with a previous run is limited to the same platform", () => {
  const EARLIER = "2026-12-05T10:00:00.000Z";
  const NOW = "2026-12-06T10:00:00.000Z";
  const platforms = ["web", "android", "ios"] as const;

  it("compares a run with an earlier run of its own platform", () => {
    for (const platform of platforms) {
      const previous = parsePreviousReport("report.json", JSON_OF(reportFor(platform, EARLIER)));
      const diff = diffReports(previous, reportFor(platform, NOW));
      expect(diff.notCompared, platform).toBeUndefined();
    }
  });

  it("does not compare a run with an earlier run of any other platform, in either direction", () => {
    for (const current of platforms) {
      for (const earlier of platforms) {
        if (current === earlier) continue;
        const previous = parsePreviousReport("report.json", JSON_OF(reportFor(earlier, EARLIER)));
        const diff = diffReports(previous, reportFor(current, NOW));
        expect(diff.notCompared, `${earlier} then ${current}`).toBe(true);
        expect(diff.entries, `${earlier} then ${current}`).toEqual([]);
      }
    }
  });

  it("does not compare an iOS run with an Android run, which is not the web either", () => {
    const android = parsePreviousReport("a.json", JSON_OF(reportFor("android", EARLIER)));
    const ios = reportFor("ios", NOW);
    expect(diffReports(android, ios).notCompared).toBe(true);
  });
});
