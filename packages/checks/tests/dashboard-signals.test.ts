import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DashboardArgError, loadRuns, type Run, runDetail } from "../src/dashboard/runs.js";
import { SIGNALS_NOTICE } from "../src/report/signals-file.js";
import { SIGNALS_TEXT } from "../src/report/text.js";

// The dashboard's step cards read signals.json (FR-029). The marker is planted store text: it may be shown,
// as text and labelled, and must never reach a value the page takes as a name or a command.
const MARKER = "MEYAR-STORE-TEXT-dash";
const HOSTILE = `<img src=x onerror="window.__pwned=1">${MARKER}`;

const GOLDEN = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "tests",
  "e2e",
  "golden",
  "clean.json",
);

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-dash-signals-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** A report folder with the golden report; `signals` is written as signals.json when given. */
function makeFolder(name: string, signals?: unknown): string {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(GOLDEN, path.join(dir, "report.json"));
  if (signals !== undefined) {
    fs.writeFileSync(path.join(dir, "signals.json"), `${JSON.stringify(signals, null, 2)}\n`);
  }
  return dir;
}

/** A signals.json shaped as report/signals-file.ts writes it, with the store's text in a call and an event. */
function hostileSignals(): unknown {
  return {
    notice: SIGNALS_NOTICE,
    steps: [
      {
        scenario: "arabic-pages",
        step: 0,
        calls: [
          {
            method: "GET",
            pattern: `/api/delivery/${HOSTILE}`,
            status: 500,
            outcome: "answered",
            answer_ms: 84,
            shape_paths: [`data.${HOSTILE}`],
          },
        ],
        tracking: [
          {
            platform: "ga4",
            endpoint: "ga4",
            name: HOSTILE,
            params: { currency: HOSTILE, value: 57.5, uid: "must-not-show" },
            identifying: ["uid"],
            otherNames: ["sid"],
            consent: "granted",
            delivered: false,
          },
        ],
        unreadable: [{ endpoint: "store_log", count: 1 }],
      },
    ],
    results: [
      {
        ruleId: "tracking.ga4-currency",
        param: { name: "currency", sent: HOSTILE, expected: "SAR" },
      },
    ],
  };
}

async function oneRun(dir: string): Promise<Run> {
  const [run] = await loadRuns([dir]);
  if (run === undefined) throw new Error("no run loaded");
  return run;
}

describe("a run folder with a signals.json", () => {
  it("carries each step's calls, console errors and tracking events, with the store's text as text", async () => {
    const run = await oneRun(makeFolder("with-signals", hostileSignals()));
    const detail = runDetail(run);
    const signals = detail.signals;
    expect(signals).not.toBeNull();
    const step = signals?.steps[0];
    expect(step?.scenario).toBe("arabic-pages");
    expect(step?.step).toBe(0);
    // The console error count comes from report.json's step (a count, never text).
    expect(step?.consoleErrors).toBe(0);
    expect(step?.calls[0]?.pattern).toContain(MARKER);
    expect(step?.calls[0]?.status).toBe(500);
    expect(step?.tracking[0]?.name).toBe(HOSTILE);
    expect(step?.unreadable).toEqual([{ endpoint: "store_log", count: 1 }]);
  });

  it("labels every store text as taken from the store, untrusted, with the report's own words", async () => {
    const detail = runDetail(await oneRun(makeFolder("labelled", hostileSignals())));
    expect(detail.signals?.labels.frame).toEqual(SIGNALS_TEXT.frame);
    expect(detail.signals?.labels.frameNote).toEqual(SIGNALS_TEXT.frameNote);
    expect(detail.signals?.labels.frame.en).toContain("untrusted");
    expect(detail.signals?.labels.block).toEqual({ ar: "أحداث التتبع", en: "Tracking events" });
  });

  it("never gives an identifying name a value, even when a hand-edited file holds one", async () => {
    const detail = runDetail(await oneRun(makeFolder("identifying", hostileSignals())));
    const event = detail.signals?.steps[0]?.tracking[0];
    expect(event?.identifying).toEqual(["uid"]);
    expect(event?.params).not.toHaveProperty("uid");
    expect(JSON.stringify(detail.signals)).not.toContain("must-not-show");
    expect(event?.otherNames).toEqual(["sid"]);
  });

  it("keeps the signals out of the run's own report fields", async () => {
    const detail = runDetail(await oneRun(makeFolder("apart", hostileSignals())));
    expect(JSON.stringify(detail.results)).not.toContain(MARKER);
    expect(JSON.stringify(detail.header)).not.toContain(MARKER);
  });

  it("refuses a signals.json of another shape as an unreadable report, and never skips it", async () => {
    const dir = makeFolder("wrong-shape", { steps: "not a list", results: [] });
    await expect(loadRuns([dir])).rejects.toBeInstanceOf(DashboardArgError);
    await expect(loadRuns([dir])).rejects.toThrow("is not a readable report");
  });

  it("refuses a signals.json that is not JSON", async () => {
    const dir = makeFolder("not-json");
    fs.writeFileSync(path.join(dir, "signals.json"), "{ not json");
    await expect(loadRuns([dir])).rejects.toThrow("is not a readable report");
  });
});

describe("a run folder without a signals.json", () => {
  it("has no signals block: the step cards are not drawn, and the rest of the run reads as before", async () => {
    const detail = runDetail(await oneRun(makeFolder("without-signals")));
    expect(detail.signals).toBeNull();
    expect(detail.results.length).toBeGreaterThan(0);
    expect(JSON.stringify(detail)).not.toContain(MARKER);
  });
});
