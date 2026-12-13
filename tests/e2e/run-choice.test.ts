import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { type RunningDemoStore, startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { main } from "../../packages/checks/src/cli/main.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { DEMO_CONFIG_FILE, DEMO_MAP_FILE, demoScenarios, PACK_DIR } from "./helpers.js";

/*
 * Choosing what to check, end to end (spec 010, US3, FR-010 to FR-016, SC-003). Every run goes through
 * the command line on the demo store, with the demo's own map, profile and approved journeys. The
 * demo store counts every request it serves, so each test can say which pages a choice made it serve.
 */

const GOLDEN_DIR = path.join(import.meta.dirname, "golden");
const TIMEOUT = 600_000;
// The six journeys the golden of the web path walks: the same set, so the golden compares.
const JOURNEYS = [
  "product-to-checkout",
  "two-products-to-checkout",
  "checkout-contact-forms",
  "search-arabic-spelling",
  "sort-by-price",
  "arabic-pages",
];
// The area the tests choose. Its only journey is the search one; the first test reads that from --list.
const AREA = "search";
const AREA_JOURNEY = "search-arabic-spelling";
// Pages a search-only area must never make the store serve: the cart, the checkout and a product page.
const OFF_TOPIC_PAGES = ["/cart", "/checkout"];
const OFF_TOPIC_PREFIXES = ["/product/"];

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function scratchDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-choice-"));
  scratch.push(dir);
  return dir;
}

let journeysFile: Promise<string> | null = null;
function journeys(): Promise<string> {
  journeysFile ??= demoScenarios(JOURNEYS);
  return journeysFile;
}

interface Cli {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

/** Runs `meyar run` on the store. A report folder is written only when the options give one. */
async function meyar(
  address: string,
  options: {
    readonly extra?: readonly string[];
    readonly config?: string;
    readonly interactive?: boolean;
  } = {},
): Promise<Cli> {
  let out = "";
  let err = "";
  const extra = options.extra ?? [];
  const code = await main(
    [
      "run",
      address,
      "--config",
      options.config ?? DEMO_CONFIG_FILE,
      "--pack",
      PACK_DIR,
      "--map",
      DEMO_MAP_FILE,
      "--scenarios",
      await journeys(),
      "--no-sandbox",
      ...(extra.includes("--report-dir") ? [] : ["--no-report"]),
      ...extra,
    ],
    {
      out: (text) => {
        out += text;
      },
      err: (text) => {
        err += text;
      },
    },
    { interactive: options.interactive ?? false },
  );
  return { code, out, err };
}

/** The journeys the run says it walked, from the line the run prints before it checks anything. */
function walkedJourneys(cli: Cli): string[] {
  const marker = "Journeys walked: ";
  const line = `${cli.err}${cli.out}`.split("\n").find((text) => text.includes(marker));
  if (line === undefined) throw new Error(`The run printed no "Journeys walked" line: ${cli.err}`);
  const names = line.slice(line.indexOf(marker) + marker.length).replace(/\.$/u, "");
  return names === "none" ? [] : names.split(", ");
}

/** The pages the store served since it was last reset: GET paths, minus assets, the API and the run's reports. */
function servedPages(store: RunningDemoStore): string[] {
  return Object.entries(store.state.requestCounts)
    .filter(([, count]) => count > 0)
    .map(([key]) => key)
    .filter((key) => key.startsWith("GET "))
    .map((key) => key.slice("GET ".length))
    .filter(
      (p) => !p.startsWith("/assets/") && !p.startsWith("/api/") && !p.startsWith("/__demo/"),
    );
}

/** Forgets what the store served, so the next run is counted alone. */
function resetServed(store: RunningDemoStore): void {
  for (const key of Object.keys(store.state.requestCounts)) store.state.requestCounts[key] = 0;
}

function readReport(dir: string): RunReport {
  return JSON.parse(fs.readFileSync(path.join(dir, "report.json"), "utf8")) as RunReport;
}

describe("choosing what to check on the demo store", () => {
  let clean: RunningDemoStore;

  beforeAll(async () => {
    clean = await startDemoStore();
  });
  afterAll(async () => {
    await clean.close();
  });
  afterEach(() => {
    // No choice, whatever it names, may ever place an order.
    expect(clean.state.orders).toEqual([]);
    resetServed(clean);
  });

  it("--list names the area's journeys, and an area walks only those journeys' pages", {
    timeout: TIMEOUT,
  }, async () => {
    const list = await meyar(clean.address, { extra: ["--list", "--json"] });
    expect(list.code).toBe(0);
    const view = JSON.parse(list.out) as {
      areas: { id: string; journeys: string[] }[];
    };
    const area = view.areas.find((candidate) => candidate.id === AREA);
    expect(area?.journeys).toEqual([AREA_JOURNEY]);

    const cli = await meyar(clean.address, { extra: ["--area", AREA] });
    expect(cli.code).toBe(0);
    expect(walkedJourneys(cli)).toEqual([AREA_JOURNEY]);

    const pages = servedPages(clean);
    expect(pages).toContain("/search");
    for (const page of OFF_TOPIC_PAGES) {
      expect(pages, `the search area must not serve ${page}`).not.toContain(page);
    }
    for (const prefix of OFF_TOPIC_PREFIXES) {
      expect(
        pages.filter((p) => p.startsWith(prefix)),
        `the search area must not serve ${prefix}`,
      ).toEqual([]);
    }
  });

  it("--area takes less than half the time of --all, over two rounds in each order", {
    timeout: TIMEOUT,
  }, async () => {
    const timed = async (extra: readonly string[]): Promise<number> => {
      const start = performance.now();
      const cli = await meyar(clean.address, { extra });
      expect(cli.code).toBe(0);
      return performance.now() - start;
    };
    const area = ["--area", AREA];
    const all = ["--all"];
    // Round one: everything first, then the area. Round two: the area first, then everything.
    const allOne = await timed(all);
    const areaOne = await timed(area);
    const areaTwo = await timed(area);
    const allTwo = await timed(all);
    const areaSum = areaOne + areaTwo;
    const allSum = allOne + allTwo;
    const times = `area ${Math.round(areaSum)} ms (${Math.round(areaOne)} and ${Math.round(areaTwo)}), all ${Math.round(allSum)} ms (${Math.round(allOne)} and ${Math.round(allTwo)})`;
    expect(areaSum, `the area must take less than half of all: ${times}`).toBeLessThan(allSum / 2);
  });

  it("a part report holds only the area's results, names the rest as not chosen, and scores what was decided", {
    timeout: TIMEOUT,
  }, async () => {
    // A store with the wrong VAT: the full run fails the VAT rule, but a search-only run decides no VAT.
    const buggy = await startDemoStore({ bugs: ["wrong-vat"] });
    try {
      const dir = scratchDir();
      const cli = await meyar(buggy.address, { extra: ["--area", AREA, "--report-dir", dir] });
      expect(cli.code).toBe(0);
      const report = readReport(dir);

      expect(report.choice?.kind).toBe("part");
      expect(report.choice?.areas).toEqual([AREA]);
      expect(report.results.map((result) => result.ruleId)).toEqual(["search.spelling"]);

      const notChosen = report.notChosen ?? [];
      // The VAT rule and the returns link are other areas' checks: named, with no result of their own.
      expect(notChosen).toContain("checkout.vat");
      expect(notChosen).toContain("trust.returns");
      const decided = new Set(report.results.map((result) => result.ruleId));
      expect(notChosen.filter((id) => decided.has(id))).toEqual([]);

      // The buggy VAT is not decided here, so the part score is that of the search check alone.
      expect(report.score).toBe(100);

      const html = fs.readFileSync(path.join(dir, "report.html"), "utf8");
      expect(html).toContain("partial");
    } finally {
      await buggy.close();
    }
  });

  it("--scenario walks that journey alone, and --rule walks only what the rule needs", {
    timeout: TIMEOUT,
  }, async () => {
    const scenario = await meyar(clean.address, { extra: ["--scenario", "product-to-checkout"] });
    expect(scenario.code).toBe(0);
    expect(walkedJourneys(scenario)).toEqual(["product-to-checkout"]);
    expect(servedPages(clean)).toContain("/checkout");
    resetServed(clean);

    const rule = await meyar(clean.address, { extra: ["--rule", "search.spelling"] });
    expect(rule.code).toBe(0);
    expect(walkedJourneys(rule)).toEqual([AREA_JOURNEY]);
    for (const page of OFF_TOPIC_PAGES) {
      expect(servedPages(clean), `the search rule must not serve ${page}`).not.toContain(page);
    }
  });

  it("a profile with scope all gives the results of --all and of the 0.3.3 golden", {
    timeout: TIMEOUT,
  }, async () => {
    const fromScope = scratchDir();
    const scopeCli = await meyar(clean.address, { extra: ["--report-dir", fromScope] });
    expect(scopeCli.code).toBe(0);
    const fromAll = scratchDir();
    const allCli = await meyar(clean.address, { extra: ["--all", "--report-dir", fromAll] });
    expect(allCli.code).toBe(0);

    const scope = readReport(fromScope);
    const all = readReport(fromAll);
    // The saved scope is named as the source of the choice; the checks themselves are the same as --all.
    expect(scope.choice?.kind).toBe("all");
    expect(scope.choice?.source).toBe("profile");
    // Every rule's id, status, reason, expected and measured: the same whether the scope or --all chose it.
    const decisions = (report: RunReport) =>
      report.results.map((result) => ({
        ruleId: result.ruleId,
        status: result.status,
        reason: result.reason ?? null,
        expected: result.expected ?? null,
        measured: result.measured ?? null,
      }));
    expect(decisions(scope)).toEqual(decisions(all));

    // The golden of the web path (golden-web.test.ts): its ids and statuses, sorted by rule.
    const golden = JSON.parse(fs.readFileSync(path.join(GOLDEN_DIR, "clean.json"), "utf8")) as {
      results: { ruleId: string; status: string }[];
    };
    const pairs = (rows: readonly { ruleId: string; status: string }[]) =>
      rows.map((row) => `${row.ruleId} ${row.status}`).sort((a, b) => a.localeCompare(b));
    expect(pairs(scope.results)).toEqual(pairs(golden.results));
  });

  it("a saved scope of areas judges every rule of those areas, as --area does (T132)", {
    timeout: TIMEOUT,
  }, async () => {
    // Two areas whose rules are not all in a group of the same name: calls holds signals.*, checkout holds payments.* too.
    const text = fs.readFileSync(DEMO_CONFIG_FILE, "utf8");
    const config = path.join(scratchDir(), "meyar.config.yaml");
    fs.writeFileSync(config, text.replace(/^scope:.*\n/mu, "scope: [calls, checkout]\n"));
    const fromScope = scratchDir();
    const scopeCli = await meyar(clean.address, { config, extra: ["--report-dir", fromScope] });
    expect(scopeCli.code, scopeCli.err).toBe(0);
    const fromAreas = scratchDir();
    const areas = ["--area", "calls", "--area", "checkout", "--report-dir", fromAreas];
    expect((await meyar(clean.address, { extra: areas })).code).toBe(0);
    const statuses = (dir: string) =>
      Object.fromEntries(readReport(dir).results.map((result) => [result.ruleId, result.status]));
    expect(statuses(fromScope)).toEqual(statuses(fromAreas));
    expect(statuses(fromScope)).toMatchObject({
      "payments.mada": "pass",
      "signals.console-errors": "pass",
      "signals.failed-calls": "pass",
    });
  });

  it("with no option, no saved scope and no terminal, it lists and checks nothing", {
    timeout: TIMEOUT,
  }, async () => {
    // The demo's profile without its scope line: nothing was saved, so nothing may be chosen for the run.
    const dir = scratchDir();
    const config = path.join(dir, "meyar.config.yaml");
    const text = fs.readFileSync(DEMO_CONFIG_FILE, "utf8");
    fs.writeFileSync(config, text.replace(/^scope:.*\n/mu, ""));
    const reportDir = path.join(dir, "report");

    const cli = await meyar(clean.address, {
      config,
      extra: ["--report-dir", reportDir],
      interactive: false,
    });
    expect(cli.code).toBe(2);
    expect(cli.out).toContain("Choose one or more:");
    expect(cli.out).toContain(`--area ${AREA}`);
    expect(servedPages(clean), "no page may be opened").toEqual([]);
    expect(Object.values(clean.state.requestCounts).every((count) => count === 0)).toBe(true);
    expect(fs.existsSync(reportDir), "no report folder: no browser was started").toBe(false);
  });

  it("--list exits 0 and the store serves no request", { timeout: TIMEOUT }, async () => {
    const cli = await meyar(clean.address, { extra: ["--list"] });
    expect(cli.code).toBe(0);
    expect(cli.out).toContain(`--area ${AREA}`);
    expect(servedPages(clean)).toEqual([]);
  });
});
