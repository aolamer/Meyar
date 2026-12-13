import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { main } from "../../packages/checks/src/cli/main.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { approveAll, resultOf } from "./helpers.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const DEMO_MAP = path.join(ROOT, "fixtures", "demo-store", "meyar.map.json");
const DEMO_SCENARIOS = path.join(ROOT, "fixtures", "demo-store", "meyar.scenarios.yaml");
const TIMEOUT = 90_000;

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

/** Two products in the cart: the order summary has two price lines, which the items element sums. */
async function twoProducts(): Promise<string> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-totals-"));
  scratch.push(dir);
  const file = path.join(dir, "meyar.scenarios.yaml");
  fs.writeFileSync(
    file,
    `version: 1
scenarios:
  - id: two-products
    title: Add two products and open the checkout
    steps:
      - open: /product/dates-sukkari
        page: product
      - add_to_cart: true
        page: cart
      - open: /product/dates-medjool
        page: product
      - add_to_cart: true
        page: cart
      - checkout
`,
  );
  await approveAll(file);
  return file;
}

async function run(address: string, scenarios = DEMO_SCENARIOS) {
  let out = "";
  const code = await main(
    [
      "run",
      address,
      "--all",
      "--pack",
      PACK,
      "--map",
      DEMO_MAP,
      "--scenarios",
      scenarios,
      "--no-sandbox",
      "--no-report",
      "--json",
    ],
    {
      out: (text) => {
        out += text;
      },
      err: () => {},
    },
  );
  return { code, report: JSON.parse(out) as RunReport };
}

describe("checkout.totals fails on its planted bug and passes on the clean store", () => {
  let clean: Awaited<ReturnType<typeof startDemoStore>>;
  let wrong: Awaited<ReturnType<typeof startDemoStore>>;
  let onTop: Awaited<ReturnType<typeof startDemoStore>>;

  beforeAll(async () => {
    clean = await startDemoStore();
    wrong = await startDemoStore({ bugs: ["wrong-totals"] });
    onTop = await startDemoStore({ bugs: ["vat-on-top"] });
  });
  afterAll(async () => {
    await Promise.all([clean, wrong, onTop].map((store) => store.close()));
  });
  afterEach(() => {
    for (const store of [clean, wrong, onTop]) {
      expect(store.state.orders).toEqual([]);
      expect(store.otherSite.requests).toEqual([]);
    }
  });

  it("passes on the clean store: 83.00 shown, 58.00 + 25.00 expected", {
    timeout: TIMEOUT,
  }, async () => {
    const { code, report } = await run(clean.address);
    const result = resultOf(report, "checkout.totals");
    expect(result?.status).toBe("pass");
    expect(result?.measured?.value).toBe(83);
    expect(result?.expected?.value).toBe(83);
    expect(report.counts.fail).toBe(0);
    expect(code).toBe(0);
  });

  it("sums every price line when there are several", { timeout: TIMEOUT }, async () => {
    // 58.00 + 65.00 = 123.00 of items, 25.00 shipping.
    const { report } = await run(clean.address, await twoProducts());
    const result = resultOf(report, "checkout.totals");
    expect(result?.status).toBe("pass");
    expect(result?.measured?.value).toBe(148);
  });

  it("wrong-totals: fails with 88.00 shown against 83.00, and no other rule does", {
    timeout: TIMEOUT,
  }, async () => {
    const { code, report } = await run(wrong.address);
    const result = resultOf(report, "checkout.totals");
    expect(result?.status).toBe("fail");
    expect(result?.measured?.value).toBe(88);
    expect(result?.expected?.value).toBe(83);
    expect(
      report.results.filter((entry) => entry.status === "fail").map((entry) => entry.ruleId),
    ).toEqual(["checkout.totals"]);
    expect(code).toBe(1);
  });

  it("vat-on-top also breaks the totals, as the contract says", { timeout: TIMEOUT }, async () => {
    const { report } = await run(onTop.address);
    expect(resultOf(report, "checkout.totals")?.status).toBe("fail");
    expect(resultOf(report, "checkout.prices-include-vat")?.status).toBe("fail");
    expect(resultOf(report, "checkout.vat")?.status).toBe("pass");
  });
});
