import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { main } from "../../packages/checks/src/cli/main.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { resultOf } from "./helpers.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const DEMO_MAP = path.join(ROOT, "fixtures", "demo-store", "meyar.map.json");
const DEMO_SCENARIOS = path.join(ROOT, "fixtures", "demo-store", "meyar.scenarios.yaml");
const TIMEOUT = 90_000;
const VAT_RULES = ["checkout.vat", "checkout.vat-shown", "checkout.prices-include-vat"] as const;

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function mapWith(changes: Record<string, unknown>): string {
  const map = JSON.parse(fs.readFileSync(DEMO_MAP, "utf8")) as {
    elements: Record<string, unknown>;
  };
  Object.assign(map.elements, changes);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-vat-"));
  scratch.push(dir);
  const file = path.join(dir, "meyar.map.json");
  fs.writeFileSync(file, JSON.stringify(map));
  return file;
}

async function run(address: string, map = DEMO_MAP, extra: string[] = []) {
  let out = "";
  const code = await main(
    [
      "run",
      address,
      "--all",
      "--pack",
      PACK,
      "--map",
      map,
      "--scenarios",
      DEMO_SCENARIOS,
      "--no-sandbox",
      "--no-report",
      "--json",
      ...extra,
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

const REGISTERED = ["--flag", "vat_registered"];

describe("each VAT rule fails on its planted bug and passes on the clean store", () => {
  let clean: Awaited<ReturnType<typeof startDemoStore>>;
  let onTop: Awaited<ReturnType<typeof startDemoStore>>;
  let noLine: Awaited<ReturnType<typeof startDemoStore>>;
  let wrong: Awaited<ReturnType<typeof startDemoStore>>;

  beforeAll(async () => {
    clean = await startDemoStore();
    onTop = await startDemoStore({ bugs: ["vat-on-top"] });
    noLine = await startDemoStore({ bugs: ["no-vat-line"] });
    wrong = await startDemoStore({ bugs: ["wrong-vat"] });
  });
  afterAll(async () => {
    await Promise.all([clean, onTop, noLine, wrong].map((store) => store.close()));
  });
  afterEach(() => {
    for (const store of [clean, onTop, noLine, wrong]) {
      expect(store.state.orders).toEqual([]);
      expect(store.otherSite.requests).toEqual([]);
    }
  });

  it("clean store: all three pass, and exit 0", { timeout: TIMEOUT }, async () => {
    const { code, report } = await run(clean.address, DEMO_MAP, REGISTERED);
    for (const id of VAT_RULES) expect(resultOf(report, id)?.status, id).toBe("pass");
    expect(resultOf(report, "checkout.prices-include-vat")?.measured?.value).toBe(83);
    expect(report.profile.flags).toEqual(["vat_registered"]);
    expect(code).toBe(0);
  });

  it("wrong-vat: only checkout.vat fails (12.45 against 10.83)", { timeout: TIMEOUT }, async () => {
    const { code, report } = await run(wrong.address, DEMO_MAP, REGISTERED);
    expect(resultOf(report, "checkout.vat")?.status).toBe("fail");
    expect(resultOf(report, "checkout.vat")?.measured?.value).toBe(12.45);
    expect(resultOf(report, "checkout.vat-shown")?.status).toBe("pass");
    expect(resultOf(report, "checkout.prices-include-vat")?.status).toBe("pass");
    expect(code).toBe(1);
  });

  it("vat-on-top: checkout.prices-include-vat fails, 95.45 charged for 83.00 of prices", {
    timeout: TIMEOUT,
  }, async () => {
    const { code, report } = await run(onTop.address, DEMO_MAP, REGISTERED);
    const result = resultOf(report, "checkout.prices-include-vat");
    expect(result?.status).toBe("fail");
    expect(result?.measured?.value).toBe(95.45);
    expect(result?.expected?.comparison).toBe("not_equals");
    expect(Number(result?.expected?.value.toFixed(2))).toBe(95.45);
    // The VAT line is consistent with the inflated total, so that rule has nothing to say.
    expect(resultOf(report, "checkout.vat")?.status).toBe("pass");
    expect(code).toBe(1);
  });

  it("no-vat-line: fails checkout.vat-shown once the developer confirmed the line is absent", {
    timeout: TIMEOUT,
  }, async () => {
    const absent = mapWith({
      "checkout.vat": { page: "checkout", state: "absent", confirmed: "2026-12-06" },
    });
    const { code, report } = await run(noLine.address, absent, REGISTERED);
    const shown = resultOf(report, "checkout.vat-shown");
    expect(shown?.status).toBe("fail");
    expect(shown?.measured).toEqual({ element: "checkout.vat", value: 0, as: "present" });
    expect(resultOf(report, "checkout.vat")?.status).toBe("not_applicable");
    expect(code).toBe(1);

    // The same store for a project that did not say it is registered: nothing fails.
    const unregistered = await run(noLine.address, absent);
    expect(resultOf(unregistered.report, "checkout.vat-shown")?.status).toBe("not_applicable");
    expect(unregistered.code).toBe(0);
  });

  it("no-vat-line with the old map says map stale, never a failure", {
    timeout: TIMEOUT,
  }, async () => {
    const { code, report } = await run(noLine.address, DEMO_MAP, REGISTERED);
    expect(resultOf(report, "checkout.vat")?.status).toBe("map_stale");
    expect(resultOf(report, "checkout.vat-shown")?.status).toBe("map_stale");
    expect(resultOf(report, "checkout.vat-shown")?.reason).toBe("element_not_found");
    expect(code).toBe(0);
  });
});
