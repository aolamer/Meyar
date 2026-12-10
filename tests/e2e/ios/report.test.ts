import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  type PreviousReport,
  parsePreviousReport,
} from "../../../packages/checks/src/report/diff.js";
import { esc } from "../../../packages/checks/src/report/html.js";
import { ANDROID_TEXT, IOS_TEXT } from "../../../packages/checks/src/report/text.js";
import { type WrittenReports, writeReports } from "../../../packages/checks/src/report/write.js";
import type { IosEnvironmentReport, RunReport } from "../../../packages/checks/src/run/types.js";
import {
  APP_ID,
  type Backend,
  JOURNEY_TIMEOUT_MS,
  runDemo,
  startBackend,
  tempDir,
} from "./helpers.js";

/**
 * The report of an app run on the Simulator (T086, SC-001's reporting, US6): a full run writes report.html, report.json,
 * the JUnit file and a photo for every pass and fail; the header says iOS, the app, the Simulator and the helper, and
 * the backend is stated; a second run with another bug shows the changes between the two; and a run that typed the
 * contact details leaves them in no file of its report folder. Needs `MEYAR_IOS=1`, `MEYAR_IOS_UDID` (a booted
 * Simulator with the demo app installed), and nothing on the demo's port.
 */

/** The contact details the demo config supplies (meyar.config.yaml, `contact`): none may reach a file of a report. */
const CONTACT_SEARCH = ["512345678", "شارع الملك فهد"] as const;

const backends: Backend[] = [];
afterAll(async () => {
  await Promise.all(backends.map((backend) => backend.close()));
  backends.length = 0;
});

/** The journeys of a report run: one that reaches the checkout, one that types the contact details, and one that reads a list. */
const REPORT_JOURNEYS = ["product-to-checkout", "checkout-contact-forms", "sort-by-price"];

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

/** The first run (the `wrong-vat` bug) is made once and read by the tests: the second is written against it. */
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

/** Every regular file under `dir`, with its path, read whole as bytes. */
function filesUnder(dir: string): { readonly name: string; readonly bytes: Buffer }[] {
  const names = fs.readdirSync(dir, { recursive: true, withFileTypes: false }) as string[];
  return names
    .map((name) => path.join(dir, name))
    .filter((file) => fs.statSync(file).isFile())
    .map((file) => ({ name: path.relative(dir, file), bytes: fs.readFileSync(file) }));
}

describe("the report of an app run on the Simulator", () => {
  it("writes the report files, a photo for every pass and fail, and states the platform, the Simulator, the helper and the backend", {
    timeout: JOURNEY_TIMEOUT_MS * 2,
  }, async () => {
    const { dir, report, files, backend } = await first();

    expect(fs.existsSync(files.json)).toBe(true);
    expect(fs.existsSync(files.html)).toBe(true);
    expect(fs.existsSync(files.junit)).toBe(true);
    expect(JSON.parse(fs.readFileSync(files.json, "utf8")).platform).toBe("ios");

    for (const result of report.results) {
      if (result.status !== "pass" && result.status !== "fail") continue;
      const photo = report.evidence.find((item) => result.elements.includes(item.element));
      expect(photo, `a photo for ${result.ruleId}`).toBeDefined();
      expect(fs.existsSync(path.join(dir, photo?.file ?? "")), result.ruleId).toBe(true);
    }

    const environment = report.environment as IosEnvironmentReport;
    const html = fs.readFileSync(files.html, "utf8");
    // The header lines, in the order the contract gives them: platform, app, Simulator, helper, then the backend.
    expect(html).toContain(IOS_TEXT.platformValue.en);
    expect(html).toContain(IOS_TEXT.platformValue.ar);
    expect(html).toContain(APP_ID);
    expect(html).toContain(esc(environment.device));
    // The report states the version without "iOS" in front of it ("27.2"); the header row is labelled "iOS version".
    expect(html).toContain(esc(environment.iosVersion.replace(/^iOS\s+/u, "")));
    const helper = `${environment.helper.name} ${environment.helper.version}`;
    const helperStatement = IOS_TEXT.helperStatement(helper);
    expect(html).toContain(esc(helperStatement.en));
    expect(html).toContain(esc(helperStatement.ar));
    expect(html).toContain(esc(ANDROID_TEXT.backendStatement(report.backend?.url ?? "").en));
    expect(html).toContain(esc(ANDROID_TEXT.backendStatement(report.backend?.url ?? "").ar));
    expect(html.indexOf(esc(helperStatement.en))).toBeLessThan(
      html.indexOf(esc(ANDROID_TEXT.backendStatement(report.backend?.url ?? "").en)),
    );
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

  it("leaves none of the contact details in any file of the report folder", {
    timeout: JOURNEY_TIMEOUT_MS * 2,
  }, async () => {
    const { dir, report } = await first();

    // The run really typed them, so the search below is a search for something that was on the screen.
    expect(
      report.steps.some((step) => step.verb === "fill_contact" && step.outcome === "done"),
      "a contact field was filled",
    ).toBe(true);

    for (const file of filesUnder(dir)) {
      for (const detail of CONTACT_SEARCH) {
        expect(
          file.bytes.includes(Buffer.from(detail, "utf8")),
          `${file.name} holds ${detail}`,
        ).toBe(false);
      }
    }
  });
});
