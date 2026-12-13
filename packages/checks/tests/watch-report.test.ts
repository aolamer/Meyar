import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DashboardArgError, discoverRunFolders } from "../src/dashboard/runs.js";
import { parsePreviousReport } from "../src/report/diff.js";
import { esc } from "../src/report/html.js";
import { TRACKING_TEXT } from "../src/report/text.js";
import { readPrevious } from "../src/report/write.js";
import type { RuleResult } from "../src/run/types.js";
import {
  renderWatchedHtml,
  WATCHED_HTML_FILE,
  WATCHED_JSON_FILE,
  WATCHED_TEXT,
  type WatchedFacts,
  WatchedSchema,
  watchedExitCode,
  watchedReport,
  watchedText,
  writeWatched,
} from "../src/watch/report.js";

// Spec 010 (US8, FR-064, FR-065, W-S6, W-S10): the report of a watched journey. Its results stand apart from a run's,
// it has no score, it is never compared with a run, and no typed value reaches a file.

function trackingResult(status: RuleResult["status"], name = "begin_checkout"): RuleResult {
  return {
    ruleId: `tracking.cart.${name}`,
    title: { ar: "حدث الدفع", en: "Checkout event" },
    severity: "blocker",
    status,
    reason: null,
    measured: null,
    expected: null,
    elements: [],
    scenario: "checkout",
    legal: false,
    source: null,
    tracking: {
      platform: "web",
      name,
      verdict: status === "pass" ? "pass" : "fail_param",
      param: status === "pass" ? null : "value",
      occurrences: { judged: 1, passed: status === "pass" ? 1 : 0 },
      decidedBy: { scenario: "checkout", step: 4 },
    },
  };
}

function facts(overrides: Partial<WatchedFacts> = {}): WatchedFacts {
  return {
    generatedAt: "2026-12-13T10:00:00.000Z",
    toolVersion: "0.9.0",
    store: { host: "shop.example" },
    profile: { countries: ["SA"], stage: "prototype" },
    pack: { id: "saudi-store", version: "1.0.0", currency: "SAR" },
    journey: { id: "checkout", title: "Checkout" },
    handedOverAt: { step: 4, verb: "open_payment" },
    where: "payment",
    steps: [
      { index: 1, verb: "add_to_cart", outcome: "done" },
      { index: 4, verb: "open_payment", outcome: "done" },
    ],
    end: { how: "closed", leftStore: false, cameBack: false, popupsRefused: 0 },
    word: "yes",
    total: { halalas: 12345 },
    results: [],
    chains: [],
    notInJourney: 2,
    ...overrides,
  };
}

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), "watched-"));
}

describe("ending", () => {
  it("is closed when the window was closed and the word is not yes", () => {
    expect(watchedReport(facts({ word: "no" })).ending).toBe("closed");
    expect(watchedReport(facts({ word: "not_answered" })).ending).toBe("closed");
  });

  it("is completed when the person's word is yes", () => {
    expect(watchedReport(facts()).ending).toBe("completed");
  });

  it("is time_limit when the time ran out without a yes", () => {
    const report = watchedReport(
      facts({
        word: "not_answered",
        end: { how: "time_limit", leftStore: false, cameBack: false, popupsRefused: 0 },
      }),
    );
    expect(report.ending).toBe("time_limit");
  });

  it("is left_site when the store was left and not returned to, even with a yes", () => {
    const report = watchedReport(
      facts({ end: { how: "closed", leftStore: true, cameBack: false, popupsRefused: 0 } }),
    );
    expect(report.ending).toBe("left_site");
  });

  it("is completed, not left_site, when the store was left and came back", () => {
    const report = watchedReport(
      facts({ end: { how: "closed", leftStore: true, cameBack: true, popupsRefused: 0 } }),
    );
    expect(report.ending).toBe("completed");
  });

  it("states the person's word under order_completed_by_word", () => {
    expect(watchedReport(facts({ word: "no" })).order_completed_by_word).toBe("no");
    expect(JSON.stringify(watchedReport(facts()))).not.toContain('"word"');
  });
});

describe("sentences", () => {
  it("says the order was placed, in both languages, only with a yes", () => {
    const html = renderWatchedHtml(watchedReport(facts()));
    expect(html).toContain(WATCHED_TEXT.placed.en);
    expect(html).toContain(WATCHED_TEXT.placed.ar);
    expect(html).not.toContain(WATCHED_TEXT.handedOver.en);
  });

  it("says the window was handed to a person when the word is no", () => {
    const html = renderWatchedHtml(watchedReport(facts({ word: "no" })));
    expect(html).toContain(WATCHED_TEXT.handedOver.en);
    expect(html).toContain(WATCHED_TEXT.handedOver.ar);
    expect(html).not.toContain(WATCHED_TEXT.placed.en);
  });

  it("says the window was handed over at the first page with no journey", () => {
    const html = renderWatchedHtml(
      watchedReport(facts({ journey: null, handedOverAt: null, steps: [] })),
    );
    expect(html).toContain(WATCHED_TEXT.noJourney.en);
    expect(html).toContain(WATCHED_TEXT.noJourney.ar);
  });

  it("marks the word as the person's and says Meyar did not see it", () => {
    const html = renderWatchedHtml(watchedReport(facts()));
    expect(html).toContain(esc(WATCHED_TEXT.wordNote.en));
    expect(html).toContain(WATCHED_TEXT.wordNote.ar);
  });

  it("keeps both languages and both directions in the page", () => {
    const html = renderWatchedHtml(watchedReport(facts()));
    expect(html).toContain('data-l="ar" lang="ar"');
    expect(html).toContain('data-l="en" lang="en"');
    expect(html).toContain('dir="rtl"');
  });
});

describe("money, left store and results", () => {
  it("writes the total as the run reports write money", () => {
    expect(renderWatchedHtml(watchedReport(facts()))).toContain("123.45 SAR");
  });

  it("says the total could not be read when it is null", () => {
    const html = renderWatchedHtml(watchedReport(facts({ total: null })));
    expect(html).toContain(WATCHED_TEXT.totalUnread.en);
  });

  it("says the payment left the store, whether it came back, and counts refused pop-ups", () => {
    const html = renderWatchedHtml(
      watchedReport(
        facts({ end: { how: "closed", leftStore: true, cameBack: false, popupsRefused: 3 } }),
      ),
    );
    expect(html).toContain(WATCHED_TEXT.leftStore.en);
    expect(html).toContain(WATCHED_TEXT.notBack.en);
    expect(html).toContain(WATCHED_TEXT.popups(3).en);
  });

  it("names no page or host outside the store when the payment left it", () => {
    const html = renderWatchedHtml(
      watchedReport(
        facts({ end: { how: "closed", leftStore: true, cameBack: false, popupsRefused: 0 } }),
      ),
    );
    expect(html).not.toContain("bank.example");
  });

  it("shows a tracking result in the run's words and a chain as one line of links", () => {
    const report = watchedReport(
      facts({
        results: [trackingResult("fail"), trackingResult("pass", "add_payment")],
        chains: [{ id: "cart", first: "add_to_cart", links: ["begin_checkout", "add_payment"] }],
      }),
    );
    const html = renderWatchedHtml(report);
    expect(html).toContain("begin_checkout");
    expect(html).toContain("Checkout event");
    expect(html).toContain("add_to_cart → begin_checkout fail");
  });

  it("says which detail failed, why a result was not tested, and where the window was handed over", () => {
    const stopped: RuleResult = {
      ...trackingResult("could_not_test", "add_payment"),
      reason: "step_not_reached",
      tracking: {
        platform: "ga4",
        name: "add_payment",
        verdict: null,
        param: null,
        occurrences: { judged: 0, passed: 0 },
        decidedBy: null,
        stoppedAt: {
          scenario: "checkout",
          step: 3,
          verb: "press",
          element: "cart.button",
          reason: "step_failed",
        },
      },
    };
    const report = watchedReport(facts({ results: [trackingResult("fail"), stopped] }));
    // The schema must take every field a result can hold, the element of a stopped step included.
    expect(WatchedSchema.safeParse(report).error?.issues ?? []).toEqual([]);
    for (const text of [renderWatchedHtml(report), watchedText(report)]) {
      expect(text).toContain(`${TRACKING_TEXT.paramOf.en}: value`);
      expect(text).toContain("stopped at step 3 (press)");
      expect(text).toContain("Handed over at step 4 (open_payment)");
    }
  });

  it("writes notInJourney as one line", () => {
    expect(renderWatchedHtml(watchedReport(facts()))).toContain(WATCHED_TEXT.notInJourney(2).en);
  });
});

describe("no score, no comparison, no picture", () => {
  it("has no score in the report or the page", () => {
    const report = watchedReport(facts());
    expect(JSON.stringify(report)).not.toContain("score");
    expect(renderWatchedHtml(report)).not.toContain("/ 100");
  });

  it("refuses a score and an unknown field in the strict schema", () => {
    const report = watchedReport(facts());
    expect(WatchedSchema.safeParse(report).success).toBe(true);
    expect(WatchedSchema.safeParse({ ...report, score: 80 }).success).toBe(false);
    expect(WatchedSchema.safeParse({ ...report, extra: "x" }).success).toBe(false);
  });

  it("uses no script, request or outside address in the page", () => {
    const html = renderWatchedHtml(watchedReport(facts()));
    expect(html).not.toMatch(/<script\s+src=/iu);
    expect(html).not.toMatch(/https?:\/\//iu);
    expect(html).not.toContain("<img");
  });

  it("escapes a planted script in the journey's title", () => {
    const html = renderWatchedHtml(
      watchedReport(facts({ journey: { id: "checkout", title: "<script>alert(1)</script>" } })),
    );
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("gives exit code 1 only when a result failed", () => {
    expect(watchedExitCode(watchedReport(facts()))).toBe(0);
    expect(watchedExitCode(watchedReport(facts({ results: [trackingResult("fail")] })))).toBe(1);
    expect(watchedExitCode(watchedReport(facts({ results: [trackingResult("pass")] })))).toBe(0);
  });

  it("says the ending in the terminal text", () => {
    const text = watchedText(watchedReport(facts()));
    expect(text).toContain("completed");
    expect(text).toContain(WATCHED_TEXT.placed.en);
  });
});

describe("files", () => {
  it("writes watched.json, watched.html and a .gitignore with * and nothing else", async () => {
    const dir = path.join(tempDir(), "meyar-watched");
    const report = watchedReport(facts());
    const written = await writeWatched(dir, report);
    expect(readdirSync(dir).sort()).toEqual([".gitignore", WATCHED_HTML_FILE, WATCHED_JSON_FILE]);
    expect(readFileSync(path.join(dir, ".gitignore"), "utf8")).toBe("*\n");
    expect(JSON.parse(readFileSync(written.json, "utf8"))).toEqual(
      JSON.parse(JSON.stringify(report)),
    );
    expect(readFileSync(written.html, "utf8")).toBe(renderWatchedHtml(report));
  });

  it("refuses to write a report the strict schema does not accept", async () => {
    const base = tempDir();
    const report = { ...watchedReport(facts()), score: 80 };
    await expect(writeWatched(path.join(base, "meyar-watched"), report)).rejects.toThrow();
    expect(readdirSync(base)).toEqual([]);
  });
});

describe("a watched journey is never compared with a run", () => {
  it("refuses the watched file when it is named as the earlier report", () => {
    const dir = tempDir();
    const file = path.join(dir, "watched.json");
    writeFileSync(file, `${JSON.stringify(watchedReport(facts()))}\n`);
    expect(() => parsePreviousReport(file, readFileSync(file, "utf8"))).toThrow(
      "a watched journey is never compared with a run",
    );
    expect(() => readPrevious(dir, file)).toThrow("a watched journey is never compared with a run");
  });
});

describe("the dashboard", () => {
  it("does not list a folder that holds only watched.json", async () => {
    const parent = tempDir();
    const watched = path.join(parent, "meyar-watched");
    mkdirSync(watched);
    await writeWatched(watched, watchedReport(facts()));
    await expect(discoverRunFolders([parent])).rejects.toThrow(DashboardArgError);
    await expect(discoverRunFolders([watched])).rejects.toThrow(DashboardArgError);
  });
});
