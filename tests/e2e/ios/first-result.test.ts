import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { main } from "../../../packages/checks/src/cli/main.js";
import {
  type Backend,
  DEMO_APP,
  JOURNEY_TIMEOUT_MS,
  resultOf,
  runDemo,
  startBackend,
  summary,
  tempDir,
} from "./helpers.js";

/**
 * The first result on a booted Simulator (T046, SC-001's first case): the clean demo app passes `checkout.vat`, the
 * `wrong-vat` bug makes it fail with both amounts and a photo that exists, and a run with no Simulator to reach stops
 * with exit 2 and names it. Needs `MEYAR_IOS=1`, `MEYAR_IOS_UDID` (a booted Simulator with the demo app installed), and
 * nothing on the demo's port.
 */

let backends: Backend[] = [];
afterAll(async () => {
  await Promise.all(backends.map((backend) => backend.close()));
  backends = [];
});

async function backendWith(bugs: readonly string[]): Promise<Backend> {
  const backend = await startBackend({ bugs });
  backends.push(backend);
  return backend;
}

describe("the first result on the Simulator", () => {
  it("passes checkout.vat on the clean app, with the amounts, and orders nothing", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const backend = await backendWith([]);
    const report = await runDemo({ backend, journeys: ["product-to-checkout"] });

    expect(report.platform).toBe("ios");
    expect(report.timedOut).toBe(false);
    const vat = resultOf(report, "checkout.vat");
    expect(vat.status, summary(report)).toBe("pass");
    expect(vat.measured).not.toBeNull();
    expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
  });

  it("fails checkout.vat on the wrong-vat bug, with both amounts and a photo that exists", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const evidenceDir = tempDir("first-result");
    const backend = await backendWith(["wrong-vat"]);
    const report = await runDemo({ backend, journeys: ["product-to-checkout"], evidenceDir });

    const vat = resultOf(report, "checkout.vat");
    expect(vat.status, summary(report)).toBe("fail");
    expect(vat.measured?.value).toBeTypeOf("number");
    expect(vat.expected?.value).toBeTypeOf("number");
    expect(vat.measured?.value).not.toBeCloseTo(vat.expected?.value ?? 0, 2);

    const photo = report.evidence.find((item) => item.element === "checkout.vat");
    expect(photo, "an outlined photo of the VAT line").toBeDefined();
    const file = path.isAbsolute(photo?.file ?? "")
      ? (photo?.file ?? "")
      : path.join(evidenceDir, photo?.file ?? "");
    expect(fs.existsSync(file)).toBe(true);
    expect(fs.readFileSync(file).subarray(1, 4).toString("latin1")).toBe("PNG");
    expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
  });

  it("stops with exit 2, naming the Simulator, when the one asked for is not booted", async () => {
    const udid = "00000000-0000-4000-8000-000000000000";
    let err = "";
    const code = await main(
      [
        "run",
        "--platform",
        "ios",
        "--config",
        path.join(DEMO_APP, "meyar.config.yaml"),
        "--map",
        path.join(DEMO_APP, "meyar.map.json"),
        "--scenarios",
        path.join(DEMO_APP, "meyar.scenarios.yaml"),
        // An identifier that no Simulator has booted: the run cannot start, and it reports no result at all.
        "--udid",
        udid,
      ],
      {
        out: () => {},
        err: (text) => {
          err += text;
        },
      },
    );
    expect(code).toBe(2);
    expect(err).toContain(udid);
  });
});
