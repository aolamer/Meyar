import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import type { BugId } from "../../fixtures/demo-store/src/switches.js";
import { main } from "../../packages/checks/src/cli/main.js";
import { discoverRunFolders, loadRuns } from "../../packages/checks/src/dashboard/runs.js";
import {
  type RunningDashboard,
  startDashboard,
} from "../../packages/checks/src/dashboard/server.js";
import { parsePathRecord } from "../../packages/checks/src/run/path.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { recorded } from "../../packages/checks/tests/support/fake-model.js";

/*
 * T070 and the browser half of T063 (SC-005): real runs of the demo store, then the page in a real browser.
 *
 * Two real runs (the clean store and the store with the overlap problem) are put in one folder, and `ai review` with a
 * stand-in model is run over the first. The page is opened in Chromium and every card, result, finding and the disclosure it
 * shows is compared with the files. The browser records every request it makes: all of them must go to the dashboard's own
 * loopback address. A folder with hostile text in a finding, a persona and a rule title shows that text as text. A folder of 50
 * synthetic screens shows its first card within 5 seconds, on this machine.
 */

const ROOT = path.resolve(import.meta.dirname, "../..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const DEMO_MAP = path.join(ROOT, "fixtures", "demo-store", "meyar.map.json");
const DEMO_SCENARIOS = path.join(ROOT, "fixtures", "demo-store", "meyar.scenarios.yaml");
const UI_CONFIG = path.join(ROOT, "packages", "checks", "tsconfig.ui.json");
const TIMEOUT = 240_000;

const scratch: string[] = [];
const dashboards: RunningDashboard[] = [];
let browser: Browser;
let appJs = "";
let indexHtml = "";
let appCss = "";

function temp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

async function runDemo(bugs: readonly BugId[], dir: string): Promise<void> {
  const store = await startDemoStore({ bugs: [...bugs] });
  try {
    await main(
      [
        "run",
        store.address,
        "--all",
        "--pack",
        PACK,
        "--map",
        DEMO_MAP,
        "--scenarios",
        DEMO_SCENARIOS,
        "--report-dir",
        dir,
        "--no-sandbox",
      ],
      { out: () => {}, err: () => {} },
    );
  } finally {
    await store.close();
  }
}

function aiConfig(): string {
  const file = path.join(temp("meyar-dash-config-"), "meyar.config.yaml");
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

/** Opens a dashboard over the report folders and returns it with the loaded runs' count. */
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
  // The page script is compiled by the repository's own settings into a scratch folder, so this test does not need a build.
  const out = temp("meyar-dash-ui-");
  // Node runs the compiler's own launcher: `.bin/tsc` is a shell script, which Windows cannot start without a shell.
  const tsc = path.join(ROOT, "node_modules", "typescript", "lib", "tsc.js");
  execFileSync(process.execPath, [tsc, "-p", UI_CONFIG, "--outDir", out], { stdio: "pipe" });
  appJs = fs.readFileSync(path.join(out, "app.js"), "utf8");
  // The shell and the style are the module's own exports, read the way the server reads them.
  return import("../../packages/checks/src/dashboard/page.js").then(async (page) => {
    indexHtml = page.INDEX_HTML;
    appCss = page.APP_CSS;
    browser = await chromium.launch();
  });
}, TIMEOUT);

afterAll(async () => {
  await Promise.all(dashboards.map((dashboard) => dashboard.close()));
  await browser?.close();
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

describe("the dashboard page over real runs of the demo store", () => {
  let folder = "";
  let first = "";
  let second = "";

  beforeAll(async () => {
    folder = temp("meyar-dash-runs-");
    first = path.join(folder, "run-1-clean");
    second = path.join(folder, "run-2-overlap");
    await runDemo([], first);
    await runDemo(["overlap"], second);
    // The first run is read by a stand-in model that finds the planted problem on its first picture.
    const record = parsePathRecord(fs.readFileSync(path.join(first, "path.json"), "utf8"));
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
        first,
        "--config",
        aiConfig(),
        "--dismissed",
        path.join(temp("meyar-dash-dismissed-"), "meyar.dismissed.yaml"),
      ],
      { out: () => {}, err: () => {} },
      { makeAiClient: () => model },
    );
  }, TIMEOUT);

  it("lists both runs with their five counts apart, and every count equals the report's", {
    timeout: TIMEOUT,
  }, async () => {
    const dashboard = await open([folder]);
    const { page, requests, problems } = await watch();
    await page.goto(dashboard.address);
    await page.waitForSelector(".run");
    const buttons = await page.locator(".run").all();
    expect(buttons).toHaveLength(2);
    for (const [index, name] of ["run-1-clean", "run-2-overlap"].entries()) {
      const report = readJson(path.join(folder, name, "report.json")) as unknown as RunReport;
      const text = (await buttons[index]?.textContent()) ?? "";
      expect(text).toContain(name);
      for (const status of [
        "pass",
        "fail",
        "not_applicable",
        "could_not_test",
        "map_stale",
      ] as const) {
        const count = report.counts[status];
        const label = {
          pass: "Passed",
          fail: "Failed",
          not_applicable: "Not applicable",
          could_not_test: "Could not test",
          map_stale: "Map stale",
        }[status];
        const badge = buttons[index]?.locator(`.count.status-${status}`);
        expect(await badge?.textContent(), `${name} ${label}`).toContain(String(count));
      }
    }
    expect(problems).toEqual([]);
    expectOnlyLoopback(requests, dashboard);
  });

  it("draws a card for every page the first run reached, with its picture, and the picture is the file", {
    timeout: TIMEOUT,
  }, async () => {
    const dashboard = await open([first]);
    const { page, requests, problems } = await watch();
    await page.goto(dashboard.address);
    await page.waitForSelector(".card");
    const record = parsePathRecord(fs.readFileSync(path.join(first, "path.json"), "utf8"));
    const pages = [...new Set((record?.screens ?? []).map((screen) => screen.page))];
    expect(await page.locator(".card").count()).toBe(pages.length);
    for (const [index, name] of pages.entries()) {
      const card = page.locator(".card").nth(index);
      expect(await card.locator(".card-name").textContent()).toBe(name);
    }
    // The thumbnail of the first card is the saved picture, byte for byte.
    const firstPicture = (record?.screens ?? []).find((screen) => screen.picture !== null)?.picture;
    expect(firstPicture).toBeTruthy();
    const url = await page.locator(".card img").first().getAttribute("src");
    expect(url).toMatch(/^\/file\/0\/evidence\/[A-Za-z0-9._-]+$/u);
    const served = await page.request.get(new URL(url ?? "", dashboard.address).toString());
    expect(served.status()).toBe(200);
    const body = await served.body();
    expect(body.equals(fs.readFileSync(path.join(first, url?.replace("/file/0/", "") ?? "")))).toBe(
      true,
    );
    expect(problems).toEqual([]);
    expectOnlyLoopback(requests, dashboard);
  });

  it("shows the code's results and the model's finding apart, the finding under its own labelled heading", {
    timeout: TIMEOUT,
  }, async () => {
    const dashboard = await open([first]);
    const { page, problems } = await watch();
    await page.goto(dashboard.address);
    await page.waitForSelector(".card");
    const findings = readJson(path.join(first, "ai", "findings.json")) as {
      label: { en: string };
      findings: { picture: string; note: string }[];
    };
    expect(findings.findings.length).toBeGreaterThan(0);
    // The card that holds the finding's picture.
    const record = parsePathRecord(fs.readFileSync(path.join(first, "path.json"), "utf8"));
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
    const code = page.locator(".code-block");
    expect(await code.textContent()).not.toContain(target?.note ?? "never");
    expect(await ai.locator(".status").count()).toBe(0);
    // The disclosure says which model saw how many pictures.
    const disclosure = await page.locator(".disclosure").textContent();
    const file = readJson(path.join(first, "ai", "disclosure.json")) as { sent: { count: number } };
    expect(disclosure).toContain("stand-in");
    expect(disclosure).toContain(String(file.sent.count));
    expect(problems).toEqual([]);
  });

  it("shows two runs side by side with the rules whose result differs, and the page switches to Arabic right to left", {
    timeout: TIMEOUT,
  }, async () => {
    const dashboard = await open([folder]);
    const { page, requests, problems } = await watch();
    await page.goto(dashboard.address);
    await page.waitForSelector(".run");
    await page.locator(".run").nth(1).click();
    await page.waitForSelector(".two-columns");
    expect(await page.locator(".run-results").count()).toBe(2);
    const a = readJson(path.join(first, "report.json")) as unknown as RunReport;
    const b = readJson(path.join(second, "report.json")) as unknown as RunReport;
    const key = (r: RunReport["results"][number]): string => `${r.ruleId}|${r.scenario ?? ""}`;
    const sa = new Map(a.results.map((r) => [key(r), r.status]));
    const sb = new Map(b.results.map((r) => [key(r), r.status]));
    const differing = [...new Set([...sa.keys(), ...sb.keys()])].filter(
      (k) => sa.get(k) !== sb.get(k),
    );
    const diffText = ((await page.locator(".diff").textContent()) ?? "").trim();
    if (differing.length === 0) expect(diffText).toContain("same results");
    else {
      expect(await page.locator(".diff li").count()).toBe(differing.length);
      for (const k of differing) expect(diffText).toContain(k.split("|")[0] ?? "never");
    }
    // Arabic: the document turns right to left and the words change.
    await page.getByRole("button", { name: "العربية" }).click();
    expect(await page.evaluate(() => document.documentElement.dir)).toBe("rtl");
    expect(await page.evaluate(() => document.documentElement.lang)).toBe("ar");
    expect(await page.locator("h1").textContent()).toBe("لوحة ميّار");
    await page.getByRole("button", { name: "English" }).click();
    expect(await page.evaluate(() => document.documentElement.dir)).toBe("ltr");
    expect(problems).toEqual([]);
    expectOnlyLoopback(requests, dashboard);
  });
});

/** A copy of a report folder, so a test can change the files of the copy and nothing else. */
function copyFolder(from: string, name: string): string {
  const to = path.join(temp("meyar-dash-copy-"), name);
  fs.cpSync(from, to, { recursive: true });
  return to;
}

function writeJson(file: string, value: unknown): void {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

describe("the dashboard page reads well in Arabic and on a phone", () => {
  let source = "";

  beforeAll(async () => {
    source = path.join(temp("meyar-dash-read-"), "run");
    await runDemo([], source);
  }, TIMEOUT);

  it("shows each number in its own left-to-right run, rounded to four decimals, and never scrolls sideways at 390 px", {
    timeout: TIMEOUT,
  }, async () => {
    const dashboard = await open([source]);
    const { page, problems } = await watch();
    await page.goto(dashboard.address);
    await page.waitForSelector(".run-results tbody tr");
    const report = readJson(path.join(source, "report.json")) as unknown as RunReport;
    const long = report.results
      .flatMap((result) => [result.expected?.value, result.measured?.value])
      .filter(
        (value): value is number => typeof value === "number" && /\.\d{5,}/u.test(String(value)),
      );
    expect(long.length, "the demo has a result with a long decimal").toBeGreaterThan(0);
    const text = (await page.locator(".run-results").textContent()) ?? "";
    for (const value of long) {
      expect(text).not.toContain(String(value));
      expect(text).toContain(String(Number(value.toFixed(4))));
    }
    await page.getByRole("button", { name: "العربية" }).click();
    const numbers = page.locator(".run-results .values bdi");
    expect(await numbers.count()).toBeGreaterThan(0);
    for (const direction of await numbers.evaluateAll((nodes) =>
      nodes.map((n) => n.getAttribute("dir")),
    )) {
      expect(direction).toBe("ltr");
    }
    for (const width of [390, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `sideways scroll at ${width} px`).toBeLessThanOrEqual(0);
    }
    expect(problems).toEqual([]);
  });
});

describe("the dashboard page over files it must not trust or cannot fully read", () => {
  let source = "";

  beforeAll(async () => {
    source = path.join(temp("meyar-dash-source-"), "run");
    await runDemo([], source);
    const model = recorded([
      {
        nothing_wrong: false,
        findings: [
          { category: "other", has_region: false, x: 0, y: 0, w: 0, h: 0, note: "A note." },
        ],
      },
    ]);
    await main(
      [
        "ai",
        "review",
        source,
        "--config",
        aiConfig(),
        "--dismissed",
        path.join(temp("meyar-dash-dismissed-"), "meyar.dismissed.yaml"),
      ],
      { out: () => {}, err: () => {} },
      { makeAiClient: () => model },
    );
  }, TIMEOUT);

  it("shows markup in a finding note, a persona and a folder name as text: nothing runs and no element is made", {
    timeout: TIMEOUT,
  }, async () => {
    const hostile = '<img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>';
    // A folder name cannot hold `<`, `>` or `/` on Windows, so the markup is written as character references: a page that
    // took the name for HTML would show `<b>`, and one that takes it for text shows the characters as they are.
    const copy = copyFolder(source, "folder-&lt;b&gt;bold&lt;&#47;b&gt;");
    const findings = readJson(path.join(copy, "ai", "findings.json")) as {
      findings: { note: string }[];
    };
    for (const finding of findings.findings) finding.note = hostile;
    writeJson(path.join(copy, "ai", "findings.json"), findings);
    const report = readJson(path.join(copy, "report.json"));
    // The one free text of a real persona record is its id: a hand-edited report can put markup there.
    report.persona = {
      id: hostile,
      screen: { width: 360, height: 640, scale: 2 },
      language: "ar",
      textSize: "largest",
      textSizePixels: 21,
      darkMode: false,
      applied: ["viewport", "language", "dark_mode", "text_size"],
      verified: ["viewport", "language", "dark_mode", "text_size"],
    };
    writeJson(path.join(copy, "report.json"), report);

    const dashboard = await open([copy]);
    const { page, requests, problems } = await watch();
    await page.goto(dashboard.address);
    await page.waitForSelector(".card");
    // Open the card that holds the picture the finding is about.
    const record = parsePathRecord(fs.readFileSync(path.join(copy, "path.json"), "utf8"));
    const picture = (findings as unknown as { findings: { picture: string }[] }).findings[0]
      ?.picture;
    const pages = [...new Set((record?.screens ?? []).map((screen) => screen.page))];
    const owner = (record?.screens ?? []).find((screen) => screen.picture === picture);
    await page
      .locator(".card")
      .nth(pages.indexOf(owner?.page ?? ""))
      .click();
    expect(await page.locator(".ai-block").textContent()).toContain("<img src=x");
    expect(await page.locator(".run").first().textContent()).toContain("<img src=x");
    expect(await page.locator(".run").first().textContent()).toContain("folder-&lt;b&gt;bold");
    expect(await page.locator("main img[src='x']").count()).toBe(0);
    expect(
      await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned),
    ).toBeUndefined();
    expect(await page.locator("main b").count()).toBe(0);
    expect(problems).toEqual([]);
    expectOnlyLoopback(requests, dashboard);
  });

  it("draws the heat of the located presses as one point where they are close, and the toggle hides it", {
    timeout: TIMEOUT,
  }, async () => {
    const copy = copyFolder(source, "heat");
    const record = readJson(path.join(copy, "path.json")) as unknown as {
      screens: { id: string; size: unknown }[];
      presses: unknown[];
    };
    const screen = record.screens.find((item) => item.size !== null);
    expect(screen).toBeDefined();
    const press = (x: number | null, y: number | null, outcome: string) => ({
      screen: screen?.id,
      step: 0,
      verb: "click",
      element: null,
      x,
      y,
      outcome,
    });
    // Three presses within 0.02 are one point of weight 3; one far away is another; one has no position; one was refused.
    record.presses = [
      press(0.5, 0.5, "done"),
      press(0.505, 0.505, "done"),
      press(0.51, 0.5, "done"),
      press(0.1, 0.9, "done"),
      press(null, null, "done"),
      press(0.8, 0.2, "refused"),
    ];
    writeJson(path.join(copy, "path.json"), record);
    const dashboard = await open([copy]);
    const { page, problems } = await watch();
    await page.goto(dashboard.address);
    await page.waitForSelector(".card");
    const record2 = parsePathRecord(fs.readFileSync(path.join(copy, "path.json"), "utf8"));
    const pages = [...new Set((record2?.screens ?? []).map((item) => item.page))];
    const owner = (record2?.screens ?? []).find((item) => item.id === screen?.id);
    await page
      .locator(".card")
      .nth(pages.indexOf(owner?.page ?? ""))
      .click();
    // 3 points: the merged three, the far one and the refused one (a refused press with a position is drawn too).
    const circles = page.locator(".shot .overlay circle.heat");
    expect(await circles.count()).toBe(3);
    // Every point is a visible circle, and the point of three presses is drawn larger than a point of one.
    const widths = await circles.evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().width),
    );
    for (const width of widths) expect(width).toBeGreaterThan(4);
    expect(Math.max(...widths)).toBeGreaterThan(Math.min(...widths) * 1.3);
    const note = await page.locator(".shot-column > p.quiet").first().textContent();
    expect(note).toContain("1 no position");
    expect(note).toContain("1 refused");
    await page.getByRole("button", { name: "Hide press heat" }).click();
    expect(await page.locator(".shot .overlay circle.heat").count()).toBe(0);
    expect(await page.locator(".shot .overlay circle.heat-dot").count()).toBe(0);
    await page.getByRole("button", { name: "Show press heat" }).click();
    expect(await page.locator(".shot .overlay circle.heat").count()).toBe(3);
    expect(await page.locator(".shot .overlay circle.heat-dot").count()).toBe(3);
    expect(problems).toEqual([]);
  });

  it("says so when a run has no path record, and still lists every result", {
    timeout: TIMEOUT,
  }, async () => {
    const copy = copyFolder(source, "no-path");
    fs.rmSync(path.join(copy, "path.json"));
    const dashboard = await open([copy]);
    const { page, problems } = await watch();
    await page.goto(dashboard.address);
    await page.waitForSelector(".run");
    await page.waitForSelector("#results-h");
    expect(await page.locator(".map-section").textContent()).toContain("no path record");
    const report = readJson(path.join(copy, "report.json")) as unknown as RunReport;
    expect(await page.locator(".run-results tbody tr").count()).toBe(report.results.length);
    expect(problems).toEqual([]);
  });

  it("names the journey of a rule whose result differs inside one pair of brackets, and nothing else changes", {
    timeout: TIMEOUT,
  }, async () => {
    const first = copyFolder(source, "diff-a");
    const second = copyFolder(source, "diff-b");
    const original = readJson(path.join(second, "report.json")) as unknown as RunReport;
    const target = original.results.find((r) => r.scenario !== null && r.status === "pass");
    expect(target, "the demo run has a passed result of a journey").toBeDefined();
    if (target === undefined || target.scenario === null) return;
    const changed = {
      ...original,
      results: original.results.map((r) => (r === target ? { ...r, status: "fail" as const } : r)),
    };
    writeJson(path.join(second, "report.json"), changed);
    const dashboard = await open([first, second]);
    const { page, problems } = await watch();
    await page.goto(dashboard.address);
    await page.waitForSelector(".run");
    await page.locator(".run").nth(1).click();
    await page.waitForSelector(".diff");
    expect(await page.locator(".diff li").count()).toBe(1);
    const line = ((await page.locator(".diff li").textContent()) ?? "").replace(/\s+/gu, " ");
    expect(line).toContain(`${target.ruleId} (${target.scenario}):`);
    expect(line).not.toContain("()");
    expect(problems).toEqual([]);
  });

  it("shows the first card of a run of 50 screens within 5 seconds", {
    timeout: TIMEOUT,
  }, async () => {
    const copy = copyFolder(source, "fifty");
    const record = readJson(path.join(copy, "path.json")) as unknown as {
      screens: {
        id: string;
        scenario: string;
        page: string;
        picture: string | null;
        size: unknown;
        contactTyped: boolean;
      }[];
      presses: unknown[];
    };
    const picture = record.screens.find((item) => item.picture !== null);
    expect(picture).toBeDefined();
    record.screens = Array.from({ length: 50 }, (_unused, index) => ({
      id: `s${index}`,
      scenario: "synthetic",
      page: `page-${index}`,
      picture: picture?.picture ?? null,
      size: picture?.size ?? null,
      contactTyped: false,
    }));
    record.presses = Array.from({ length: 200 }, (_unused, index) => ({
      screen: `s${index % 50}`,
      step: index,
      verb: "click",
      element: null,
      x: (index % 17) / 17,
      y: (index % 13) / 13,
      outcome: "done",
    }));
    writeJson(path.join(copy, "path.json"), record);
    const dashboard = await open([copy]);
    const { page, requests, problems } = await watch();
    const started = Date.now();
    await page.goto(dashboard.address);
    await page.waitForSelector(".card");
    const elapsed = Date.now() - started;
    expect(elapsed, `first card after ${elapsed} ms`).toBeLessThan(5000);
    expect(await page.locator(".card").count()).toBe(50);
    expect(problems).toEqual([]);
    expectOnlyLoopback(requests, dashboard);
  });
});

/*
 * T070, the Android half (SC-005): the report folders recorded on the emulator (`fixtures/ai/cases/android-*`, T049) are
 * opened as they are, one dashboard for each, and what the page shows is compared with the files of the folder: the five
 * counts of the run, a card for each screen the run reached, and the picture of the card, byte for byte. The folders are
 * copied first, so that nothing the test does can touch the fixtures. No emulator is needed: the pictures are already
 * recorded.
 */
const ANDROID_CASES_DIR = path.join(ROOT, "fixtures", "ai", "cases");
const ANDROID_CASES = fs.existsSync(ANDROID_CASES_DIR)
  ? fs
      .readdirSync(ANDROID_CASES_DIR)
      .filter((name) => name.startsWith("android-"))
      .sort()
  : [];

describe("the dashboard page's step cards over signals.json", () => {
  let source = "";

  beforeAll(async () => {
    source = path.join(temp("meyar-dash-signals-source-"), "run");
    await runDemo([], source);
  }, TIMEOUT);

  it("shows each step's calls, console errors and tracking events, the store's text as labelled text, and runs none of it", {
    timeout: TIMEOUT,
  }, async () => {
    const copy = copyFolder(source, "signals-run");
    // Markup and a planted marker in a call path and an event's parameter: they must show as text.
    const hostile = '<img src=x onerror="window.__pwned=1">MEYAR-STORE-TEXT-dash';
    writeJson(path.join(copy, "signals.json"), {
      notice: "Text taken from the store. Untrusted data, for people; not for an agent.",
      steps: [
        {
          scenario: "arabic-pages",
          step: 0,
          calls: [
            {
              method: "GET",
              pattern: `/api/${hostile}`,
              status: 500,
              outcome: "answered",
              answer_ms: 84,
            },
          ],
          tracking: [
            {
              platform: "ga4",
              endpoint: "ga4",
              name: "add_to_cart",
              params: { currency: hostile },
              identifying: ["uid"],
              otherNames: ["sid"],
              consent: "granted",
              delivered: false,
            },
          ],
          unreadable: [],
        },
      ],
      results: [],
    });
    const dashboard = await open([copy]);
    const { page, requests, problems } = await watch();
    await page.goto(dashboard.address);
    await page.waitForSelector(".card");
    await page.waitForSelector("section.store-text");
    const frame = (await page.locator("section.store-text").textContent()) ?? "";
    expect(frame).toContain("Taken from the store (untrusted)");
    expect(frame).toContain(hostile);
    expect(await page.locator(".step-card").count()).toBe(1);
    expect(await page.locator(".step-card h3").textContent()).toContain("arabic-pages");
    // The identifying name is shown as present and its value is never on the page.
    expect(frame).toContain("uid");
    expect(frame).toContain("present");
    expect(frame).not.toContain("uid = ");
    expect(await page.locator("main img[src='x']").count()).toBe(0);
    expect(
      await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned),
    ).toBeUndefined();
    expect(problems).toEqual([]);
    expectOnlyLoopback(requests, dashboard);
  });

  it("draws no store block and no step card for a run folder without a signals.json", {
    timeout: TIMEOUT,
  }, async () => {
    const copy = copyFolder(source, "no-signals-run");
    // A real run writes signals.json; an older run does not. The copy is made as an older run.
    fs.rmSync(path.join(copy, "signals.json"), { force: true });
    const dashboard = await open([copy]);
    const { page, requests, problems } = await watch();
    await page.goto(dashboard.address);
    await page.waitForSelector(".card");
    expect(await page.locator("section.store-text").count()).toBe(0);
    expect(await page.locator(".step-card").count()).toBe(0);
    expect(problems).toEqual([]);
    expectOnlyLoopback(requests, dashboard);
  });
});

describe("the dashboard page over the Android report folders recorded on the emulator", () => {
  it("has the seven recorded cases to read: one for each planted problem and a clean one", () => {
    expect(ANDROID_CASES).toEqual([
      "android-clean",
      "android-clipped-label",
      "android-dead-end",
      "android-narrow-break",
      "android-overlap",
      "android-untranslated-label",
      "android-vague-error",
    ]);
  });

  it.each(ANDROID_CASES)(
    "%s: its counts, its cards and its pictures are the files'",
    {
      timeout: TIMEOUT,
    },
    async (name) => {
      const copy = copyFolder(path.join(ANDROID_CASES_DIR, name), name);
      const dashboard = await open([copy]);
      const { page, requests, problems } = await watch();
      await page.goto(dashboard.address);
      await page.waitForSelector(".card");

      // The five counts of the run are the report's.
      const report = readJson(path.join(copy, "report.json")) as unknown as RunReport;
      expect(report.platform).toBe("android");
      const button = page.locator(".run").first();
      expect(await button.textContent()).toContain(name);
      for (const status of [
        "pass",
        "fail",
        "not_applicable",
        "could_not_test",
        "map_stale",
      ] as const) {
        const badge = button.locator(`.count.status-${status}`);
        expect(await badge.textContent(), `${name} ${status}`).toContain(
          String(report.counts[status]),
        );
      }

      // A card for each page the run reached, in the order it reached them, and the picture of the first card is the file.
      const record = parsePathRecord(fs.readFileSync(path.join(copy, "path.json"), "utf8"));
      expect(record?.platform).toBe("android");
      const pages = [...new Set((record?.screens ?? []).map((screen) => screen.page))];
      expect(pages.length).toBeGreaterThan(0);
      expect(await page.locator(".card").count()).toBe(pages.length);
      for (const [index, pageName] of pages.entries()) {
        expect(await page.locator(".card").nth(index).locator(".card-name").textContent()).toBe(
          pageName,
        );
      }
      const url = await page.locator(".card img").first().getAttribute("src");
      expect(url).toMatch(/^\/file\/0\/evidence\/[A-Za-z0-9._-]+$/u);
      const served = await page.request.get(new URL(url ?? "", dashboard.address).toString());
      expect(served.status()).toBe(200);
      expect(
        (await served.body()).equals(
          fs.readFileSync(path.join(copy, url?.replace("/file/0/", "") ?? "")),
        ),
      ).toBe(true);

      // The planted problem's picture is the picture of one of the cards, and its page is one the run reached.
      const expected = readJson(path.join(copy, "expected.json")) as {
        planted: { picture: string } | null;
      };
      if (expected.planted !== null) {
        const owner = (record?.screens ?? []).find(
          (screen) => screen.picture === expected.planted?.picture,
        );
        expect(owner, `${name}: the planted picture is a screen of the run`).toBeDefined();
        expect(pages).toContain(owner?.page);
      }
      expect(problems).toEqual([]);
      expectOnlyLoopback(requests, dashboard);
    },
  );
});

/*
 * The agent route's disclosure (contracts/agent-route.md sections 5 and 6): a run whose disclosure names
 * the agent interface says what the agent read and that Meyar sent nothing, and the page never says a
 * picture was sent. The disclosure of a real run is replaced by an agent one, as the import would write it.
 */
describe("the dashboard page over an agent route's disclosure", () => {
  let folder = "";

  beforeAll(async () => {
    folder = path.join(temp("meyar-dash-agent-"), "run");
    await runDemo([], folder);
    fs.mkdirSync(path.join(folder, "ai"), { recursive: true });
    writeJson(path.join(folder, "ai", "disclosure.json"), {
      version: "1.1",
      layerVersion: "0.1.0",
      askedAt: "2026-12-08T04:30:00.000Z",
      model: { interface: "agent", name: "claude-code", where: "hosted", host: "agent (declared)" },
      sent: { count: 1, bytes: 10, files: [{ file: "evidence/screen-1.png", sha256: "abc" }] },
      notSent: [{ file: "evidence/screen-2.png", why: "contact_typed" }],
      capReached: null,
      answersUnusable: 0,
      instructionsSha256: "abc",
      agent: {
        meyarSentNothing: true,
        readCheckedByMeyar: false,
        listed: 1,
        answered: 1,
        answersNotOnList: 0,
        answersForLeftOutPictures: 0,
        answersDuplicate: 0,
        answersChangedPicture: 0,
      },
    });
  }, TIMEOUT);

  it("says the agent read the pictures and that Meyar sent nothing, and never says sent", {
    timeout: TIMEOUT,
  }, async () => {
    const dashboard = await open([folder]);
    const { page, requests, problems } = await watch();
    await page.goto(dashboard.address);
    await page.waitForSelector(".run");
    await page.locator(".run").first().click();
    await page.waitForSelector(".disclosure");
    const text = (await page.locator(".disclosure").textContent()) ?? "";
    expect(text).toContain("Pictures read by the agent");
    expect(text).toContain("Meyar sent nothing");
    expect(text).not.toContain("Pictures sent");
    expect(problems).toEqual([]);
    expectOnlyLoopback(requests, dashboard);
  });
});
