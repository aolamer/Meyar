import { describe, expect, it } from "vitest";
import { appTrackingLine, backendLine } from "../src/report/android.js";
import { ANDROID_TEXT } from "../src/report/text.js";
import type { RunReport } from "../src/run/types.js";

/**
 * The app's tracking sentence (spec 008, T044): an app run with a plan says the app sent its events itself, to the account
 * the build is set up for, with the backend's kind and level in spec 006's words. A run without a plan is unchanged.
 */

const BASE: Omit<RunReport, "backend" | "tracking"> = {
  reportVersion: "test",
  generatedAt: "2026-12-11T00:00:00.000Z",
  tool: { name: "meyar", version: "test" },
  pack: { id: "sa-commerce", version: "test", currency: "SAR" },
  store: "dev.meyar.demo.store",
  profile: {} as RunReport["profile"],
  results: [],
  steps: [],
  blockedNavigations: [],
  counts: { pass: 0, fail: 0, notApplicable: 0, mapStale: 0, couldNotTest: 0 },
  score: 0,
  timedOut: false,
  evidence: [],
  platform: "android",
} as unknown as Omit<RunReport, "backend" | "tracking">;

function report(
  backend: RunReport["backend"],
  tracking: RunReport["tracking"] | undefined,
): RunReport {
  return {
    ...BASE,
    backend,
    ...(tracking === undefined ? {} : { tracking }),
  } as RunReport;
}

const TRACKING_APP = {
  plan: "meyar.tracking.yaml",
  delivery: "app_sent",
  recorded: 3,
  blocked: 0,
  outOfReach: [],
} as const;

const TEST_BACKEND = {
  url: "http://10.0.2.2:4100",
  confirmedNotProduction: "2026-12-06",
  signedIn: false,
} as const;

describe("the app's tracking sentence", () => {
  it("says, on a test backend, that the app sent its events to the account the build is set up for", () => {
    const line = backendLine(report(TEST_BACKEND, TRACKING_APP));
    expect(line.en).toContain(
      "The app sent its tracking events itself, to the account this build is set up for (test backend).",
    );
    expect(line.ar).toContain(
      "أرسل التطبيق أحداث التتبع بنفسه، إلى الحساب الذي أُعدّ له هذا الإصدار (الخادم التجريبي).",
    );
    // The backend statement comes first, as it does on every app report.
    expect(line.en.startsWith(ANDROID_TEXT.backendStatement(TEST_BACKEND.url).en)).toBe(true);
  });

  it("names the production kind and its level in spec 006's words", () => {
    const read = backendLine(
      report(
        {
          ...TEST_BACKEND,
          kind: "production",
          scope: "read_only",
          confirmedProduction: "2026-12-10",
        },
        TRACKING_APP,
      ),
    );
    expect(read.en).toContain("(production, read-only).");
    expect(read.ar).toContain("(إنتاج، للقراءة فقط).");
    const full = backendLine(
      report(
        { ...TEST_BACKEND, kind: "production", scope: "full", confirmedProduction: "2026-12-10" },
        TRACKING_APP,
      ),
    );
    expect(full.en).toContain("(production, full).");
    expect(full.ar).toContain("(إنتاج، كامل).");
  });

  it("is not stated when the run sent no tracking events of its own, so the line is unchanged", () => {
    for (const tracking of [undefined, { ...TRACKING_APP, delivery: "blocked" as const }]) {
      const line = backendLine(report(TEST_BACKEND, tracking));
      expect(line).toEqual(ANDROID_TEXT.backendStatement(TEST_BACKEND.url));
      expect(appTrackingLine(report(TEST_BACKEND, tracking))).toBeNull();
    }
  });

  it("says the fallback's two debug settings, each in both languages, and names no value", () => {
    const line = appTrackingLine(
      report(TEST_BACKEND, {
        ...TRACKING_APP,
        appLog: { fallbackUsed: true, refused: null, restoreFailed: [] },
      }),
    );
    expect(line?.en).toContain(
      "The app's debug log needed two debug settings, which Meyar wrote to the app for this run and deleted after it.",
    );
    expect(line?.ar).toContain(
      "إعدادين تصحيحيين، كتبهما Meyar في التطبيق لهذا التشغيل وحذفهما بعده.",
    );
  });

  it("says a refused switch-on by its code, in both languages, and says nothing when it did not refuse", () => {
    const codes: [string, string, string][] = [
      ["not_emulator", "this device is not an emulator", "الجهاز ليس محاكيًا"],
      [
        "property_unreadable",
        "a debug setting of the app could not be read",
        "تعذّرت قراءة إعداد تصحيح في التطبيق",
      ],
      [
        "property_not_set",
        "a debug setting of the app could not be set",
        "تعذّر ضبط إعداد تصحيح في التطبيق",
      ],
      [
        "unavailable",
        "the app's log could not be started on the Simulator",
        "تعذّر تشغيل سجلّ التطبيق على المحاكي",
      ],
    ];
    for (const [code, en, ar] of codes) {
      const line = appTrackingLine(
        report(TEST_BACKEND, {
          ...TRACKING_APP,
          appLog: { fallbackUsed: false, refused: code as "not_emulator", restoreFailed: [] },
        }),
      );
      expect(line?.en).toContain(
        `The app's debug log was not switched on, so the app's events were not read: ${en}.`,
      );
      expect(line?.ar).toContain(`لم يُشغَّل سجلّ التتبع في التطبيق، فلم تُقرأ أحداثه: ${ar}.`);
    }
    const none = appTrackingLine(
      report(TEST_BACKEND, {
        ...TRACKING_APP,
        appLog: { fallbackUsed: false, refused: null, restoreFailed: [] },
      }),
    );
    expect(none?.en).not.toContain("not switched on");
    expect(none?.ar).not.toContain("لم يُشغَّل");
  });

  it("names the settings whose previous value could not be put back, by name only", () => {
    const line = appTrackingLine(
      report(TEST_BACKEND, {
        ...TRACKING_APP,
        appLog: {
          fallbackUsed: false,
          refused: null,
          restoreFailed: ["log.tag.FA", "log.tag.FA-SVC"],
        },
      }),
    );
    expect(line?.en).toContain(
      "The app's debug settings could not be put back as they were: log.tag.FA, log.tag.FA-SVC.",
    );
    expect(line?.ar).toContain(
      "تعذّرت إعادة إعدادات التصحيح في التطبيق كما كانت: log.tag.FA، log.tag.FA-SVC.",
    );
  });

  it("states all three lines in the backend line, after the sentence that the app sent its events", () => {
    const line = backendLine(
      report(TEST_BACKEND, {
        ...TRACKING_APP,
        appLog: { fallbackUsed: true, refused: "not_emulator", restoreFailed: ["log.tag.FA"] },
      }),
    );
    const sent = line.en.indexOf("The app sent its tracking events itself");
    const fallback = line.en.indexOf("two debug settings");
    const refused = line.en.indexOf("not switched on");
    const restore = line.en.indexOf("could not be put back");
    expect(sent).toBeGreaterThan(0);
    expect(fallback).toBeGreaterThan(sent);
    expect(refused).toBeGreaterThan(fallback);
    expect(restore).toBeGreaterThan(refused);
  });

  it("states no debug-log line on a run without an app log block", () => {
    expect(backendLine(report(TEST_BACKEND, TRACKING_APP)).en).not.toContain("debug");
  });

  it("names the platform-only events an app cannot reach in the tracking block it reads", () => {
    const withOut = report(TEST_BACKEND, {
      ...TRACKING_APP,
      outOfReach: [{ id: "meta-add-to-cart", reason: "platform_not_on_surface" }],
    });
    expect(withOut.tracking?.outOfReach).toEqual([
      { id: "meta-add-to-cart", reason: "platform_not_on_surface" },
    ]);
    // The sentence itself says nothing about a reason: the reason is a code in the block, not in prose.
    expect(backendLine(withOut).en).not.toContain("platform_not_on_surface");
  });
});
