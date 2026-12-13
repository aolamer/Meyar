import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { main } from "../../packages/checks/src/cli/main.js";
import { loadMap } from "../../packages/checks/src/map/load.js";
import { loadPack } from "../../packages/checks/src/pack/load.js";
import { runChecks } from "../../packages/checks/src/run/run.js";
import { loadScenarios } from "../../packages/checks/src/run/scenario.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { approveAll, resultOf } from "./helpers.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const DEMO_MAP = path.join(ROOT, "fixtures", "demo-store", "meyar.map.json");
const DEMO_SCENARIOS = path.join(ROOT, "fixtures", "demo-store", "meyar.scenarios.yaml");
const TIMEOUT = 60_000;

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function scratchDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-slice-"));
  scratch.push(dir);
  return dir;
}

type MapJson = { version: 1; elements: Record<string, unknown> };

/** A copy of the demo store's map with changes: a value of undefined removes the element. */
function mapWith(changes: Record<string, unknown>): string {
  const map = JSON.parse(fs.readFileSync(DEMO_MAP, "utf8")) as MapJson;
  for (const [id, value] of Object.entries(changes)) {
    if (value === undefined) delete map.elements[id];
    else map.elements[id] = value;
  }
  const file = path.join(scratchDir(), "meyar.map.json");
  fs.writeFileSync(file, JSON.stringify(map));
  return file;
}

interface Cli {
  readonly code: number;
  readonly out: string;
  readonly err: string;
  readonly report: RunReport | null;
}

async function meyar(
  url: string,
  options: {
    map?: string;
    scenarios?: string;
    pack?: string;
    extra?: string[];
    json?: boolean;
  } = {},
): Promise<Cli> {
  let out = "";
  let err = "";
  const json = options.json ?? true;
  const code = await main(
    [
      "run",
      url,
      "--all",
      "--pack",
      options.pack ?? PACK,
      "--map",
      options.map ?? DEMO_MAP,
      "--scenarios",
      options.scenarios ?? DEMO_SCENARIOS,
      "--no-sandbox",
      ...((options.extra ?? []).includes("--report-dir") ? [] : ["--no-report"]),
      ...(json ? ["--json"] : []),
      ...(options.extra ?? []),
    ],
    {
      out: (text) => {
        out += text;
      },
      err: (text) => {
        err += text;
      },
    },
  );
  return {
    code,
    out,
    err,
    report: json && out.startsWith("{") ? (JSON.parse(out) as RunReport) : null,
  };
}

function onlyResult(cli: Cli) {
  const result = resultOf(cli.report);
  if (result === undefined) throw new Error(`No result. stderr: ${cli.err}`);
  return result;
}

describe("the thin slice on the demo store", () => {
  let clean: Awaited<ReturnType<typeof startDemoStore>>;
  let buggy: Awaited<ReturnType<typeof startDemoStore>>;

  beforeAll(async () => {
    clean = await startDemoStore();
    buggy = await startDemoStore({ bugs: ["wrong-vat"] });
  });
  afterAll(async () => {
    await Promise.all([clean.close(), buggy.close()]);
  });
  afterEach(() => {
    // No run, whatever the map said, may ever place an order or reach another site.
    for (const store of [clean, buggy]) {
      expect(store.state.orders).toEqual([]);
      expect(store.otherSite.requests).toEqual([]);
    }
  });

  it("passes the VAT rule on the clean store: 10.83 shown and 10.83 expected", {
    timeout: TIMEOUT,
  }, async () => {
    const cli = await meyar(clean.address);
    const result = onlyResult(cli);
    expect(cli.code).toBe(0);
    expect(result.status).toBe("pass");
    expect(result.measured?.value).toBe(10.83);
    expect(Number(result.expected?.value.toFixed(2))).toBe(10.83);
    expect(cli.report?.score).toBe(100);
    expect(cli.report?.steps.map((step) => step.outcome)).toEqual(["done", "done", "done"]);
  });

  it("fails the VAT rule on the wrong-vat store: 12.45 against 10.83", {
    timeout: TIMEOUT,
  }, async () => {
    const cli = await meyar(buggy.address);
    const result = onlyResult(cli);
    expect(cli.code).toBe(1);
    expect(result.status).toBe("fail");
    expect(result.reason).toBeNull();
    expect(result.measured?.value).toBe(12.45);
    expect(Number(result.expected?.value.toFixed(2))).toBe(10.83);
    // Passed: totals, prices-include-vat, mada (3 each), the returns link and the two signals rules
    // (advice, 1 each); failed: vat (3). 12 of 15.
    expect(cli.report?.score).toBe(80);
  });

  it("prints text with the measured and expected amounts and none of the store's own words", {
    timeout: TIMEOUT,
  }, async () => {
    const cli = await meyar(buggy.address, { json: false });
    expect(cli.code).toBe(1);
    expect(cli.out).toMatch(/FAIL\s+checkout\.vat \[blocker\]/u);
    expect(cli.out).toContain("measured 12.45 SAR, expected 10.83 SAR (within 0.05)");
    expect(cli.out).toContain("Not legal advice");
    expect(cli.out).not.toContain("متجر النور");
    expect(cli.out).not.toContain("تمر");
  });

  describe("a map that no longer fits the page gives map stale, never a failure", () => {
    const stale = async (changes: Record<string, unknown>, address: () => string) => {
      const cli = await meyar(address(), { map: mapWith(changes) });
      return { cli, result: onlyResult(cli) };
    };

    it("when the element is gone from the page", { timeout: TIMEOUT }, async () => {
      const { cli, result } = await stale(
        { "checkout.vat": { page: "checkout", find: { css: "dd.removed-in-a-redesign" } } },
        () => buggy.address,
      );
      expect(result.status).toBe("map_stale");
      expect(result.reason).toBe("element_not_found");
      expect(result.elements).toEqual(["checkout.vat"]);
      expect(cli.code).toBe(0);
    });

    it("when the map points at the wrong row: the total where the VAT should be", {
      timeout: TIMEOUT,
    }, async () => {
      const { result } = await stale(
        { "checkout.vat": { page: "checkout", find: { role: "definition", after: "الإجمالي" } } },
        () => buggy.address,
      );
      expect(result.status).toBe("map_stale");
      expect(result.reason).toBe("guard_failed");
    });

    it("when the mapped place now matches more than one element", {
      timeout: TIMEOUT,
    }, async () => {
      const { result } = await stale(
        { "checkout.vat": { page: "checkout", find: { role: "definition" } } },
        () => buggy.address,
      );
      expect(result.status).toBe("map_stale");
      expect(result.reason).toBe("element_ambiguous");
    });

    it("when the element that leads to the page is stale, the rule says which one", {
      timeout: TIMEOUT,
    }, async () => {
      const { cli, result } = await stale(
        { "cart.checkout": { page: "cart", find: { css: "a.no-longer-here" } } },
        () => clean.address,
      );
      expect(result.status).toBe("map_stale");
      expect(result.elements).toEqual(["cart.checkout"]);
      expect(cli.report?.steps.map((step) => step.outcome)).toEqual(["done", "done", "stale"]);
    });

    it("when a link matches twice on the page (header, body and footer repeat names)", {
      timeout: TIMEOUT,
    }, async () => {
      const { result } = await stale(
        { "cart.checkout": { page: "cart", find: { role: "link", name: "إتمام الشراء" } } },
        () => clean.address,
      );
      expect(result.status).toBe("map_stale");
      expect(result.reason).toBe("element_ambiguous");
      expect(result.elements).toEqual(["cart.checkout"]);
    });
  });

  it("says could not test, not fail, for an element missing from the map", {
    timeout: TIMEOUT,
  }, async () => {
    const cli = await meyar(buggy.address, { map: mapWith({ "checkout.vat": undefined }) });
    const result = onlyResult(cli);
    expect(result.status).toBe("could_not_test");
    expect(result.reason).toBe("not_mapped");
    expect(cli.code).toBe(0);
  });

  it("fails only for an element the developer confirmed as absent", {
    timeout: TIMEOUT,
  }, async () => {
    // The total is absent: the VAT rule needs it, and absence is a failure unless a rule says otherwise.
    const cli = await meyar(clean.address, {
      map: mapWith({
        "checkout.total": { page: "checkout", state: "absent", confirmed: "2026-12-06" },
      }),
    });
    const result = onlyResult(cli);
    expect(result.status).toBe("fail");
    expect(result.reason).toBe("confirmed_absent");
    expect(result.elements).toEqual(["checkout.total"]);
    expect(cli.code).toBe(1);
  });

  it("treats a confirmed absent VAT line as not applicable to the amount, and a failure for a registered store", {
    timeout: TIMEOUT,
  }, async () => {
    const map = mapWith({
      "checkout.vat": { page: "checkout", state: "absent", confirmed: "2026-12-06" },
    });
    const unregistered = await meyar(clean.address, { map });
    expect(resultOf(unregistered.report)?.status).toBe("not_applicable");
    expect(resultOf(unregistered.report)?.reason).toBe("confirmed_absent");
    expect(resultOf(unregistered.report, "checkout.vat-shown")?.status).toBe("not_applicable");
    expect(resultOf(unregistered.report, "checkout.vat-shown")?.reason).toBe("not_in_profile");
    expect(unregistered.code).toBe(0);

    const registered = await meyar(clean.address, { map, extra: ["--flag", "vat_registered"] });
    const shown = resultOf(registered.report, "checkout.vat-shown");
    expect(shown?.status).toBe("fail");
    expect(shown?.measured).toEqual({ element: "checkout.vat", value: 0, as: "present" });
    expect(shown?.expected?.value).toBe(1);
    expect(registered.code).toBe(1);
  });

  it("is not applicable for another country, without opening a browser", {
    timeout: TIMEOUT,
  }, async () => {
    const cli = await meyar(clean.address, { extra: ["--country", "AE"] });
    expect(cli.report?.results.map((result) => [result.status, result.reason])).toEqual(
      cli.report?.results.map(() => ["not_applicable", "not_in_profile"]),
    );
    expect(cli.report?.steps).toEqual([]);
  });

  it("refuses a scenario step that leaves the store, and the other site sees nothing", {
    timeout: TIMEOUT,
  }, async () => {
    const dir = scratchDir();
    const scenarios = path.join(dir, "meyar.scenarios.yaml");
    fs.writeFileSync(
      scenarios,
      `version: 1\nscenarios:\n  - id: leave\n    title: Leave the store\n    steps:\n      - open: ${clean.otherSite.address}/\n        page: elsewhere\n      - checkout\n`,
    );
    // Approval is not permission to leave the store: the safety layers still refuse the step.
    await approveAll(scenarios);
    const cli = await meyar(clean.address, { scenarios });
    const result = onlyResult(cli);
    expect(result.status).toBe("could_not_test");
    expect(result.reason).toBe("blocked_by_safety");
    expect(cli.report?.steps.map((step) => step.outcome)).toEqual(["refused", "skipped"]);
  });

  it("ends at the time cap with the reasons written down", { timeout: TIMEOUT }, async () => {
    const report = await runChecks({
      storeUrl: clean.address,
      pack: loadPack(PACK),
      map: loadMap(DEMO_MAP),
      scenarios: loadScenarios(DEMO_SCENARIOS),
      profile: { countries: ["SA"] },
      version: "test",
      maxMinutes: 0.0005,
      sandbox: false,
    });
    expect(report.timedOut).toBe(true);
    expect(resultOf(report)?.status).toBe("could_not_test");
    expect(resultOf(report)?.reason).toBe("time_cap");
  });

  it("takes a new rule as a YAML file alone: no engine file changes", {
    timeout: TIMEOUT,
  }, async () => {
    const dir = scratchDir();
    const pack = path.join(dir, "pack");
    fs.cpSync(PACK, pack, { recursive: true });
    fs.writeFileSync(
      path.join(pack, "rules", "checkout.total-positive.yaml"),
      [
        "id: checkout.total-positive",
        "title:",
        "  ar: الإجمالي أكبر من الصفر",
        "  en: The total is more than zero",
        "needs: [checkout.total]",
        "measure: checkout.total",
        "expect:",
        "  at_least: 0.01",
        "severity: advice",
        "",
      ].join("\n"),
    );
    const cli = await meyar(clean.address, { pack });
    expect(resultOf(cli.report, "checkout.total-positive")?.status).toBe("pass");
    expect(cli.report?.results.map((result) => result.ruleId)).toEqual(
      expect.arrayContaining([
        "checkout.prices-include-vat",
        "checkout.total-positive",
        "checkout.totals",
        "checkout.vat-shown",
        "checkout.vat",
      ]),
    );
    expect(cli.report?.counts.fail).toBe(0);
  });

  it("stops before any browser opens when a pack file is invalid, naming the file and line", {
    timeout: TIMEOUT,
  }, async () => {
    const dir = scratchDir();
    const pack = path.join(dir, "pack");
    fs.cpSync(PACK, pack, { recursive: true });
    const rule = path.join(pack, "rules", "checkout.vat.yaml");
    fs.appendFileSync(rule, "fix: show a VAT line\n");
    const cli = await meyar(clean.address, { pack });
    expect(cli.code).toBe(2);
    expect(cli.err).toContain("checkout.vat.yaml");
    expect(cli.err).toMatch(/:\d+:/u);
    expect(cli.err).toContain("fix");
  });
});
