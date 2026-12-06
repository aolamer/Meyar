import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type PreviousReport,
  parsePreviousReport,
} from "../../../packages/checks/src/report/diff.js";
import { esc } from "../../../packages/checks/src/report/html.js";
import { ANDROID_TEXT } from "../../../packages/checks/src/report/text.js";
import { type WrittenReports, writeReports } from "../../../packages/checks/src/report/write.js";
import type { RunReport } from "../../../packages/checks/src/run/types.js";
import {
  APP_ID,
  type Backend,
  emulatorSerial,
  JOURNEY_TIMEOUT_MS,
  runDemo,
  startBackend,
  tempDir,
} from "./helpers.js";

/**
 * The report of an app run on the emulator (T083, SC-001's reporting, US6): a full run writes report.html,
 * report.json, the JUnit file and a photo for every pass and fail; a second run with another bug shows the changes
 * between the two; the platform and the declared test backend are stated. Needs `MEYAR_ANDROID=1` and an emulator.
 */

let backends: Backend[] = [];
beforeAll(async () => {
  await emulatorSerial();
});
afterAll(async () => {
  await Promise.all(backends.map((backend) => backend.close()));
  backends = [];
});

/** The journeys of a report run: one that reaches the checkout and one that reads a list, which is enough to report on. */
const REPORT_JOURNEYS = ["product-to-checkout", "sort-by-price"];

/** One run with the bug on, written by the real report writers into `dir` (also the evidence folder). */
async function runWritten(
  bug: string | null,
  dir: string,
  previous: PreviousReport | null,
): Promise<{
  readonly report: RunReport;
  readonly files: WrittenReports;
  readonly backend: Backend;
}> {
  const backend = await startBackend({ bugs: bug === null ? [] : [bug] });
  backends.push(backend);
  const report = await runDemo({ backend, journeys: REPORT_JOURNEYS, evidenceDir: dir });
  const files = await writeReports(dir, report, previous);
  return { report, files, backend };
}

/** The first run (the `wrong-vat` bug) is made once and read by both tests: the second is written against it. */
let firstRun: Promise<{
  readonly dir: string;
  readonly report: RunReport;
  readonly files: WrittenReports;
  readonly backend: Backend;
}> | null = null;

function first() {
  firstRun ??= (async () => {
    const dir = tempDir("report-first");
    return { dir, ...(await runWritten("wrong-vat", dir, null)) };
  })();
  return firstRun;
}

describe("the report of an app run on the emulator", () => {
  it("writes the report files, a photo for every pass and fail, and states the platform and the backend", {
    timeout: JOURNEY_TIMEOUT_MS * 2,
  }, async () => {
    const { dir, report, files, backend } = await first();

    expect(fs.existsSync(files.json)).toBe(true);
    expect(fs.existsSync(files.html)).toBe(true);
    expect(fs.existsSync(files.junit)).toBe(true);
    expect(JSON.parse(fs.readFileSync(files.json, "utf8")).platform).toBe("android");

    for (const result of report.results) {
      if (result.status !== "pass" && result.status !== "fail") continue;
      const photo = report.evidence.find((item) => result.elements.includes(item.element));
      expect(photo, `a photo for ${result.ruleId}`).toBeDefined();
      expect(fs.existsSync(path.join(dir, photo?.file ?? "")), result.ruleId).toBe(true);
    }

    const html = fs.readFileSync(files.html, "utf8");
    expect(html).toContain("Android");
    expect(html).toContain("أندرويد");
    expect(html).toContain(APP_ID);
    expect(html).toContain(esc(ANDROID_TEXT.backendStatement(report.backend?.url ?? "").en));
    expect(html).toContain(esc(ANDROID_TEXT.backendStatement(report.backend?.url ?? "").ar));
    expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
  });

  it("shows the changes between two runs: the second is written against the first", {
    timeout: JOURNEY_TIMEOUT_MS * 2,
  }, async () => {
    const before = await first();
    const previous = parsePreviousReport(
      path.join(before.dir, "report.json"),
      fs.readFileSync(before.files.json, "utf8"),
    );

    const secondDir = tempDir("report-b");
    const second = await runWritten("broken-sort", secondDir, previous);

    expect(second.files.diff).not.toBeNull();
    const entries = second.files.diff?.entries ?? [];
    expect(entries.length).toBeGreaterThan(0);
    const html = fs.readFileSync(second.files.html, "utf8");
    for (const entry of entries) {
      expect(html).toContain(esc(entry.title.en));
    }
    expect(await before.backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
    expect(await second.backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
  });
});
