import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { main } from "../../packages/checks/src/cli/main.js";
import type { ElementCheck } from "../../packages/checks/src/map/check.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { resultOf } from "./helpers.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const DEMO_MAP = path.join(ROOT, "fixtures", "demo-store", "meyar.map.json");
const DEMO_SCENARIOS = path.join(ROOT, "fixtures", "demo-store", "meyar.scenarios.yaml");
const TIMEOUT = 90_000;

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});
function scratchDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-tools-"));
  scratch.push(dir);
  return dir;
}

type MapJson = { version: 1; elements: Record<string, unknown> };
function mapWith(changes: Record<string, unknown>): string {
  const map = JSON.parse(fs.readFileSync(DEMO_MAP, "utf8")) as MapJson;
  Object.assign(map.elements, changes);
  const file = path.join(scratchDir(), "meyar.map.json");
  fs.writeFileSync(file, JSON.stringify(map));
  return file;
}

async function cli(args: string[]): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await main([...args, "--no-sandbox"], {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
  });
  return { code, out, err };
}

const runJson = async (url: string, map: string): Promise<RunReport> =>
  JSON.parse(
    (
      await cli([
        "run",
        url,
        "--all",
        "--pack",
        PACK,
        "--map",
        map,
        "--scenarios",
        DEMO_SCENARIOS,
        "--no-report",
        "--json",
      ])
    ).out,
  ) as RunReport;

const checkJson = async (url: string, map: string, out: string): Promise<ElementCheck[]> =>
  JSON.parse(
    (
      await cli([
        "map",
        "check",
        url,
        "--pack",
        PACK,
        "--map",
        map,
        "--scenarios",
        DEMO_SCENARIOS,
        "--out",
        out,
        "--json",
      ])
    ).out,
  ) as ElementCheck[];

// What a repaired map looks like for the redesigned store.
const REDESIGN_MAP = {
  "cart.checkout": { page: "cart", find: { css: "aside a[href='/checkout']" } },
  "checkout.vat": {
    page: "checkout",
    find: { css: "strong.totals__amount", after: "ضريبة القيمة المضافة" },
  },
  "checkout.total": { page: "checkout", find: { css: "strong.totals__amount", after: "الإجمالي" } },
};

describe("meyar inspect and meyar map check", () => {
  let clean: Awaited<ReturnType<typeof startDemoStore>>;
  let redesign: Awaited<ReturnType<typeof startDemoStore>>;
  let lookAlike: Awaited<ReturnType<typeof startDemoStore>>;
  let lookAlikeBuggy: Awaited<ReturnType<typeof startDemoStore>>;
  const all = () => [clean, redesign, lookAlike, lookAlikeBuggy];

  beforeAll(async () => {
    clean = await startDemoStore();
    redesign = await startDemoStore({ variants: ["redesign"] });
    lookAlike = await startDemoStore({ variants: ["look-alike"] });
    lookAlikeBuggy = await startDemoStore({ variants: ["look-alike"], bugs: ["wrong-vat"] });
  });
  afterAll(async () => {
    await Promise.all(all().map((store) => store.close()));
  });
  afterEach(() => {
    for (const store of all()) {
      expect(store.state.orders).toEqual([]);
      expect(store.otherSite.requests).toEqual([]);
    }
  });

  it("outlines a page for the coding agent, labelled as untrusted", {
    timeout: TIMEOUT,
  }, async () => {
    const { code, out } = await cli(["inspect", `${clean.address}/product/dates-sukkari`]);
    expect(code).toBe(0);
    expect(out).toMatch(/^UNTRUSTED PAGE CONTENT/u);
    expect(out).toContain("page: /product/dates-sukkari");
    expect(out).toMatch(/button "أضف إلى السلة".*css: /u);
    expect(out).not.toContain("<");
  });

  it("outlines the page a scenario stops on, after the steps that reach it", {
    timeout: TIMEOUT,
  }, async () => {
    const { code, out } = await cli([
      "inspect",
      clean.address,
      "--pack",
      PACK,
      "--map",
      DEMO_MAP,
      "--scenarios",
      DEMO_SCENARIOS,
      "--scenario",
      "product-to-checkout",
      "--steps",
      "2",
    ]);
    expect(code).toBe(0);
    expect(out).toContain("page: /cart");
    expect(out).toContain("css: main a[href='/checkout']");
  });

  it("checks every mapped element and photographs each with an outline", {
    timeout: TIMEOUT,
  }, async () => {
    const out = path.join(scratchDir(), "check");
    const checks = await checkJson(clean.address, DEMO_MAP, out);
    expect(checks.map((check) => [check.element, check.status])).toEqual([
      ["product.add_to_cart", "ok"],
      ["product.price", "ok"],
      ["cart.checkout", "ok"],
      ["checkout.vat", "ok"],
      ["checkout.total", "ok"],
      ["checkout.items", "ok"],
      ["checkout.shipping", "ok"],
      ["checkout.fees", "absent"],
      ["checkout.discount", "absent"],
      ["payments.mada", "ok"],
      ["layout.page", "not_reached"],
      // Pages that the one approved demo scenario never opens: searching, sorting and the form fields.
      ...[
        "search.input",
        "search.results",
        "search.results_variant",
        "catalogue.sort_price_asc",
        "catalogue.sort_price_desc",
        "catalogue.prices",
        "checkout.mobile",
        "checkout.building_number",
        "checkout.street",
        "checkout.district",
        "checkout.city",
        "checkout.postal_code",
        "checkout.additional_number",
      ].map((element) => [element, "not_reached"]),
      // A named call is checked when a run makes it, not by looking at a page (spec 008).
      ["call.delivery_estimate", "when_reached"],
    ]);
    expect(checks.find((check) => check.element === "checkout.vat")?.value).toBe(10.83);
    // The items element matches every price line and reads as their sum.
    expect(checks.find((check) => check.element === "checkout.items")?.value).toBe(58);
    for (const check of checks.filter((entry) => entry.status === "ok")) {
      expect(check.screenshot).toMatch(/^evidence\/screenshot-\d+\.jpg$/u);
      expect(fs.statSync(path.join(out, check.screenshot as string)).size).toBeGreaterThan(1000);
    }
  });

  describe("a redesign breaks the old map and never gives a wrong result", () => {
    it("map check finds the stale elements and exits 1", { timeout: TIMEOUT }, async () => {
      const result = await cli([
        "map",
        "check",
        redesign.address,
        "--pack",
        PACK,
        "--map",
        DEMO_MAP,
        "--scenarios",
        DEMO_SCENARIOS,
        "--out",
        path.join(scratchDir(), "c"),
      ]);
      expect(result.code).toBe(1);
      expect(result.out).toMatch(/ok\s+cart\.checkout/u);
      expect(result.out).toMatch(/STALE\s+checkout\.vat/u);
      expect(result.out).toMatch(/STALE\s+checkout\.total/u);
    });

    it("run reports map stale for the old map, and passes with the repaired one", {
      timeout: TIMEOUT,
    }, async () => {
      const old = await runJson(redesign.address, DEMO_MAP);
      expect(resultOf(old)?.status).toBe("map_stale");
      expect(resultOf(old)?.reason).toBe("element_not_found");
      expect(resultOf(old)?.elements).toEqual(["checkout.vat"]);
      const repaired = await runJson(redesign.address, mapWith(REDESIGN_MAP));
      expect(resultOf(repaired)?.status).toBe("pass");
      expect(resultOf(repaired)?.measured?.value).toBe(10.83);
    });
  });

  describe("a look-alike element cannot be mistaken for the real one", () => {
    it("a map aimed at the right row still passes, and a bug is still found", {
      timeout: TIMEOUT,
    }, async () => {
      expect(resultOf(await runJson(lookAlike.address, DEMO_MAP))?.status).toBe("pass");
      const buggy = await runJson(lookAlikeBuggy.address, DEMO_MAP);
      expect(resultOf(buggy)?.status).toBe("fail");
      expect(resultOf(buggy)?.measured?.value).toBe(12.45);
    });

    it("a loose map that matches both rows is stale, not a guess", {
      timeout: TIMEOUT,
    }, async () => {
      const report = await runJson(
        lookAlike.address,
        mapWith({
          "checkout.vat": { page: "checkout", find: { role: "definition", after: "ضريبة" } },
        }),
      );
      expect(resultOf(report)?.status).toBe("map_stale");
      expect(resultOf(report)?.reason).toBe("element_ambiguous");
    });

    it("a map aimed straight at the look-alike row fails the pack's guard", {
      timeout: TIMEOUT,
    }, async () => {
      const report = await runJson(
        lookAlike.address,
        mapWith({
          "checkout.vat": { page: "checkout", find: { role: "definition", after: "ضريبة الشحن" } },
        }),
      );
      expect(resultOf(report)?.status).toBe("map_stale");
      expect(resultOf(report)?.reason).toBe("guard_failed");
    });
  });
});
