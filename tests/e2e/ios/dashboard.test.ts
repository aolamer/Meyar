import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { main } from "../../../packages/checks/src/cli/main.js";
import { discoverRunFolders, loadRuns } from "../../../packages/checks/src/dashboard/runs.js";
import {
  type RunningDashboard,
  startDashboard,
} from "../../../packages/checks/src/dashboard/server.js";
import { writeReports } from "../../../packages/checks/src/report/write.js";
import { parsePathRecord } from "../../../packages/checks/src/run/path.js";
import type { RunReport } from "../../../packages/checks/src/run/types.js";
import { recorded } from "../../../packages/checks/tests/support/fake-model.js";
import {
  type Backend,
  JOURNEY_TIMEOUT_MS,
  runDemo,
  simulatorUdid,
  startBackend,
} from "./helpers.js";

/*
 * The dashboard over the iOS run (T091, US7, FR-054): a real run of the demo app on the Simulator, its report written
 * as the CLI writes it, then `ai review` with a stand-in model (the recorded answer set, never a live one), then the
 * page in a real browser. The page shows the run as `ios`, with its five counts equal to the report's, one card per
 * page the run reached with its picture as the file, the model's finding under its own labelled heading apart from the
 * code's results, and the disclosure naming the model and how many pictures it saw. Every request the page makes goes
 * to the dashboard's own loopback address. Needs `MEYAR_IOS=1`, `MEYAR_IOS_UDID` (a booted Simulator with the demo app
 * installed), and nothing on the demo's port.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const UI_CONFIG = path.join(ROOT, "packages", "checks", "tsconfig.ui.json");
const TIMEOUT = JOURNEY_TIMEOUT_MS;
/** The journeys of the dashboard run: one that reaches the checkout and one that reads a list. */
const RUN_JOURNEYS = ["product-to-checkout", "sort-by-price"];

const scratch: string[] = [];
const dashboards: RunningDashboard[] = [];
let browser: Browser;
let appJs = "";
let indexHtml = "";
let appCss = "";
let backend: Backend | null = null;

function temp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

function aiConfig(): string {
  const file = path.join(temp("meyar-ios-dash-config-"), "meyar.config.yaml");
  fs.writeFileSync(
    file,
    [
      "ai:",
      "  enabled: true",
      "  interface: chat",
      "  model: stand-in",
      "  where: local",
      "  base_url: http://127.0.0.1:11434/v1",
      "",
    ].join("\n"),
  );
  return file;
}

function readJson(file: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
}

/** Opens a dashboard over the report folders. */
async function open(folders: readonly string[]): Promise<RunningDashboard> {
  const found = await discoverRunFolders(folders);
  const runs = await loadRuns(found);
  const dashboard = await startDashboard({
    runs,
    port: 0,
    assets: { indexHtml, appJs, appCss },
  });
  dashboards.push(dashboard);
  return dashboard;
}

interface Watched {
  readonly page: Page;
  readonly requests: string[];
  readonly problems: string[];
}

/** A page that records every request it makes and every error it raises. */
async function watch(): Promise<Watched> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const requests: string[] = [];
  const problems: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console: ${message.text()}`);
  });
  return { page, requests, problems };
}

function expectOnlyLoopback(requests: readonly string[], dashboard: RunningDashboard): void {
  expect(requests.length).toBeGreaterThan(0);
  for (const url of requests) {
    const parsed = new URL(url);
    expect(parsed.protocol, url).toBe("http:");
    expect(["127.0.0.1", "[::1]", "localhost"], url).toContain(parsed.hostname);
    expect(parsed.port, url).toBe(String(dashboard.port));
  }
}

beforeAll(() => {
  simulatorUdid();
  // The page script is compiled by the repository's own settings into a scratch folder, so this test does not need a build.
  const out = temp("meyar-ios-dash-ui-");
  // Node runs the compiler's own launcher: `.bin/tsc` is a shell script, which Windows cannot start without a shell.
  const tsc = path.join(ROOT, "node_modules", "typescript", "lib", "tsc.js");
  execFileSync(process.execPath, [tsc, "-p", UI_CONFIG, "--outDir", out], { stdio: "pipe" });
  appJs = fs.readFileSync(path.join(out, "app.js"), "utf8");
  // The shell and the style are the module's own exports, read the way the server reads them.
  return import("../../../packages/checks/src/dashboard/page.js").then(async (page) => {
    indexHtml = page.INDEX_HTML;
    appCss = page.APP_CSS;
    browser = await chromium.launch();
  });
}, TIMEOUT);

afterAll(async () => {
  await Promise.all(dashboards.map((dashboard) => dashboard.close()));
  await browser?.close();
  await backend?.close();
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

describe("the dashboard page over an iOS run", () => {
  let folder = "";
  let run = "";

  beforeAll(async () => {
    folder = temp("meyar-ios-dash-runs-");
    run = path.join(folder, "run-ios-clean");
    fs.mkdirSync(run);
    backend = await startBackend();
    const report = await runDemo({ backend, journeys: RUN_JOURNEYS, evidenceDir: run });
    await writeReports(run, report, null);
    await backend.close();
    backend = null;

    // The run is read by a stand-in model that finds the planted problem on its first picture.
    const record = parsePathRecord(fs.readFileSync(path.join(run, "path.json"), "utf8"));
    expect(record?.screens.length).toBeGreaterThan(0);
    const model = recorded([
      {
        nothing_wrong: false,
        findings: [
          {
            category: "cut_off_or_overlap",
            has_region: true,
            x: 0.1,
            y: 0.1,
            w: 0.5,
            h: 0.1,
            note: "The price is drawn over the product name.",
          },
        ],
      },
    ]);
    await main(
      [
        "ai",
        "review",
        run,
        "--config",
        aiConfig(),
        "--dismissed",
        path.join(temp("meyar-ios-dash-dismissed-"), "meyar.dismissed.yaml"),
      ],
      { out: () => {}, err: () => {} },
      { makeAiClient: () => model },
    );
  }, TIMEOUT);

  it("lists the run as ios, with its five counts equal to the report's", {
    timeout: TIMEOUT,
  }, async () => {
    const dashboard = await open([folder]);
    const { page, requests, problems } = await watch();
    await page.goto(dashboard.address);
    await page.waitForSelector(".run");
    const buttons = await page.locator(".run").all();
    expect(buttons).toHaveLength(1);
    const report = readJson(path.join(run, "report.json")) as unknown as RunReport;
    expect(report.platform).toBe("ios");
    expect(await page.locator(".run").first().locator(".run-meta").textContent()).toContain("ios");
    for (const status of [
      "pass",
      "fail",
      "not_applicable",
      "could_not_test",
      "map_stale",
    ] as const) {
      const badge = buttons[0]?.locator(`.count.status-${status}`);
      expect(await badge?.textContent(), status).toContain(String(report.counts[status]));
    }
    expect(problems).toEqual([]);
    expectOnlyLoopback(requests, dashboard);
  });

  it("draws a card for every page the run reached, and the picture is the file", {
    timeout: TIMEOUT,
  }, async () => {
    const dashboard = await open([run]);
    const { page, requests, problems } = await watch();
    await page.goto(dashboard.address);
    await page.waitForSelector(".card");
    const record = parsePathRecord(fs.readFileSync(path.join(run, "path.json"), "utf8"));
    const pages = [...new Set((record?.screens ?? []).map((screen) => screen.page))];
    expect(await page.locator(".card").count()).toBe(pages.length);
    for (const [index, name] of pages.entries()) {
      const card = page.locator(".card").nth(index);
      expect(await card.locator(".card-name").textContent()).toBe(name);
    }
    // The thumbnail of the first card is the saved picture, byte for byte.
    const url = await page.locator(".card img").first().getAttribute("src");
    expect(url).toMatch(/^\/file\/0\/evidence\/[A-Za-z0-9._-]+$/u);
    const served = await page.request.get(new URL(url ?? "", dashboard.address).toString());
    expect(served.status()).toBe(200);
    const body = await served.body();
    expect(body.equals(fs.readFileSync(path.join(run, url?.replace("/file/0/", "") ?? "")))).toBe(
      true,
    );
    expect(problems).toEqual([]);
    expectOnlyLoopback(requests, dashboard);
  });

  it("shows the model's finding under its own labelled heading, apart from the code's results, and the disclosure names the model", {
    timeout: TIMEOUT,
  }, async () => {
    const dashboard = await open([run]);
    const { page, problems } = await watch();
    await page.goto(dashboard.address);
    await page.waitForSelector(".card");
    const findings = readJson(path.join(run, "ai", "findings.json")) as {
      label: { en: string };
      findings: { picture: string; note: string }[];
    };
    expect(findings.findings.length).toBeGreaterThan(0);
    const record = parsePathRecord(fs.readFileSync(path.join(run, "path.json"), "utf8"));
    const target = findings.findings[0];
    const owner = (record?.screens ?? []).find((screen) => screen.picture === target?.picture);
    expect(owner).toBeDefined();
    const pages = [...new Set((record?.screens ?? []).map((screen) => screen.page))];
    await page
      .locator(".card")
      .nth(pages.indexOf(owner?.page ?? ""))
      .click();
    const ai = page.locator(".ai-block");
    expect(await ai.locator("h4").textContent()).toContain("AI opinion");
    expect(await ai.textContent()).toContain(findings.label.en);
    expect(await ai.textContent()).toContain(target?.note ?? "never");
    // The code's block does not hold the finding, and the finding block holds no result badge.
    expect(await page.locator(".code-block").textContent()).not.toContain(target?.note ?? "never");
    expect(await ai.locator(".status").count()).toBe(0);
    // The disclosure says which model saw how many pictures.
    const disclosure = await page.locator(".disclosure").textContent();
    const file = readJson(path.join(run, "ai", "disclosure.json")) as { sent: { count: number } };
    expect(disclosure).toContain("stand-in");
    expect(disclosure).toContain(String(file.sent.count));
    expect(problems).toEqual([]);
  });
});
