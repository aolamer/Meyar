import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { main } from "../../packages/checks/src/cli/main.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { resultOf } from "./helpers.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const DEMO_MAP = path.join(ROOT, "fixtures", "demo-store", "meyar.map.json");
const DEMO_SCENARIOS = path.join(ROOT, "fixtures", "demo-store", "meyar.scenarios.yaml");
const TIMEOUT = 90_000;

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function configFor(address: string, extra: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-run-"));
  scratch.push(dir);
  const file = path.join(dir, "meyar.config.yaml");
  fs.writeFileSync(
    file,
    `version: 1
mode: builder
target: { url: "${address}", environment: local }
countries: [SA]
languages: [ar, en]
payment_methods: [mada]
${extra}`,
  );
  return file;
}

async function run(args: string[]) {
  let out = "";
  let err = "";
  const code = await main(
    [
      "run",
      ...args,
      "--all",
      "--map",
      DEMO_MAP,
      "--scenarios",
      DEMO_SCENARIOS,
      "--no-sandbox",
      "--no-report",
      "--json",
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
  return { code, err, report: out === "" ? null : (JSON.parse(out) as RunReport) };
}

describe("a run chosen by meyar.config.yaml", () => {
  let store: Awaited<ReturnType<typeof startDemoStore>>;
  beforeAll(async () => {
    store = await startDemoStore();
  });
  afterAll(async () => {
    await store.close();
  });
  afterEach(() => {
    expect(store.state.orders).toEqual([]);
    expect(store.otherSite.requests).toEqual([]);
  });

  it("finds the address and the Saudi pack by itself and records the profile in the report", {
    timeout: TIMEOUT,
  }, async () => {
    const { code, report } = await run([
      "--config",
      configFor(store.address, "stage: pre_launch\n"),
    ]);
    expect(code).toBe(0);
    expect(report?.pack.id).toBe("sa-commerce");
    expect(report?.store).toContain("127.0.0.1");
    expect(report?.profile).toMatchObject({
      mode: "builder",
      countries: ["SA"],
      stage: "pre_launch",
      languages: ["ar", "en"],
      paymentMethods: ["mada"],
      environment: "local",
    });
    expect(resultOf(report as RunReport, "checkout.vat")?.status).toBe("pass");
  });

  it("a rule limited to consumer stores does not apply to a business-to-business project", {
    timeout: TIMEOUT,
  }, async () => {
    const { report } = await run([
      "--config",
      configFor(store.address, "project: { customer_type: b2b }\n"),
    ]);
    const result = resultOf(report as RunReport, "checkout.prices-include-vat");
    expect(result?.status).toBe("not_applicable");
    expect(result?.reason).toBe("not_in_profile");
    expect(resultOf(report as RunReport, "checkout.vat")?.status).toBe("pass");
  });

  it("a scope limits the run to the chosen groups and says so for the others", {
    timeout: TIMEOUT,
  }, async () => {
    const { code, report } = await run([
      "--config",
      configFor(store.address, "scope: [payments]\n"),
    ]);
    expect(code).toBe(0);
    for (const result of (report as RunReport).results) {
      if (result.ruleId.startsWith("payments.")) {
        // The one group the project chose is still run.
        expect(result.status).toBe("pass");
        continue;
      }
      expect(result.status).toBe("not_applicable");
      expect(result.reason).toBe("out_of_scope");
    }
  });

  it("a command-line flag adds to the config's flags", { timeout: TIMEOUT }, async () => {
    const { report } = await run([
      "--config",
      configFor(store.address, "flags: [sells_food]\n"),
      "--flag",
      "vat_registered",
    ]);
    expect(report?.profile.flags).toEqual(["sells_food", "vat_registered"]);
    expect(resultOf(report as RunReport, "checkout.vat-shown")?.status).toBe("pass");
  });

  it("stops before opening the store when the config is wrong", { timeout: TIMEOUT }, async () => {
    const { code, err, report } = await run(["--config", configFor(store.address, "secret: 1\n")]);
    expect(code).toBe(2);
    expect(report).toBeNull();
    expect(err).toMatch(/meyar\.config\.yaml:\d+:/u);
  });
});
