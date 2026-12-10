import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  ALL_JOURNEYS,
  BACKEND_PORT,
  type Backend,
  committedMap,
  DEMO_APP,
  journeys,
  modeOf,
  pack,
  packWithoutGuards,
  REPEATS,
  reportsDir,
  simulatorUdid,
  startBackend,
} from "../../../tests/e2e/ios/helpers.js";
import { iosOf, loadConfig } from "../src/config/load.js";

/**
 * The parts of the Simulator proof's helpers that need no Simulator (`tests/e2e/ios/helpers.ts`), so the proof does not
 * fail on CI for a mistake that could have been caught here: the committed journeys that the proof walks, the demo store
 * as a backend on the port the config names, the variable that names the Simulator, and the folder names of the reports.
 */

/** Whether a port is free on the loopback address; the backend test is skipped when another program holds it. */
function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "127.0.0.1", () => {
      probe.close(() => resolve(true));
    });
  });
}

const port4100Free = await portFree(BACKEND_PORT);

const open: Backend[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((backend) => backend.close()));
});

describe("the mode and the repeats", () => {
  it("are quick and once unless the variable says full", () => {
    expect(modeOf(undefined)).toBe("quick");
    expect(modeOf("quick")).toBe("quick");
    expect(modeOf("anything else")).toBe("quick");
    expect(modeOf("full")).toBe("full");
    expect(REPEATS).toBe(process.env.MEYAR_IOS_MODE === "full" ? 5 : 1);
  });
});

describe("the Simulator the proof runs on", () => {
  it("throws, saying what is missing, without the variable", () => {
    const saved = process.env.MEYAR_IOS_UDID;
    delete process.env.MEYAR_IOS_UDID;
    try {
      expect(() => simulatorUdid()).toThrow("MEYAR_IOS_UDID is not set");
    } finally {
      if (saved !== undefined) process.env.MEYAR_IOS_UDID = saved;
    }
  });

  it("returns the identifier that the variable names", () => {
    const saved = process.env.MEYAR_IOS_UDID;
    process.env.MEYAR_IOS_UDID = "00000000-0000-4000-8000-000000000000";
    try {
      expect(simulatorUdid()).toBe("00000000-0000-4000-8000-000000000000");
    } finally {
      if (saved === undefined) delete process.env.MEYAR_IOS_UDID;
      else process.env.MEYAR_IOS_UDID = saved;
    }
  });
});

describe("the committed journeys the proof walks", () => {
  it("are all approved, and every link they open is on the meyardemo scheme with no port", () => {
    const all = journeys(ALL_JOURNEYS);
    expect(all.map((scenario) => scenario.id)).toEqual([...ALL_JOURNEYS]);
    for (const scenario of all) {
      expect(scenario.platform, scenario.id).toBe("ios");
      const links = scenario.steps.filter((step) => step.verb === "open");
      expect(links.length, scenario.id).toBeGreaterThan(0);
      for (const step of links) {
        expect(step.target, scenario.id).toMatch(/^meyardemo:\/\//u);
        expect(step.target, scenario.id).not.toMatch(/port=|:\d+/u);
      }
    }
  });

  it("keep their other steps as they were approved", () => {
    const [first] = journeys(["product-to-checkout"]);
    expect(first?.steps.map((step) => step.verb)).toEqual(["open", "add_to_cart", "checkout"]);
  });

  it("name the journey it cannot find", () => {
    expect(() => journeys(["no-such-journey"])).toThrow('no approved journey "no-such-journey"');
  });

  it("is the port the committed config's backend URL names", () => {
    const config = loadConfig(path.join(DEMO_APP, "meyar.config.yaml"));
    expect(iosOf(config)?.backend?.url).toBe(`http://127.0.0.1:${BACKEND_PORT}`);
    expect(committedMap.ios?.slots?.home).toMatch(/^meyardemo:\/\/home/u);
  });
});

describe("the demo store as the test backend", () => {
  it.skipIf(!port4100Free)(
    "starts on port 4100 with the bug switched on, and counts nothing",
    async () => {
      const started = await startBackend({ bugs: ["wrong-vat"] });
      open.push(started);
      expect(started.port).toBe(BACKEND_PORT);
      const switches = (await (await fetch(`${started.store.address}/api/switches`)).json()) as {
        bugs: string[];
      };
      expect(switches.bugs).toEqual(["wrong-vat"]);
      expect(await started.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
    },
  );

  it.skipIf(!port4100Free)(
    "starts again on the same port once the first backend has closed",
    async () => {
      const first = await startBackend();
      await first.close();
      const second = await startBackend();
      open.push(second);
      expect(second.port).toBe(BACKEND_PORT);
    },
  );

  it.skipIf(!port4100Free)(
    "closes a backend that a case left open when the next one starts, and closing twice is closing once",
    async () => {
      const first = await startBackend();
      const second = await startBackend();
      open.push(first, second);
      expect(second.port).toBe(BACKEND_PORT);
      // Both are on the same port: starting the second would have failed had the first still been listening.
      await first.close();
      await first.close();
      expect(await second.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
    },
  );
});

describe("the report folders", () => {
  it("refuse a name with a slash, a space or a dot at the start", () => {
    expect(() => reportsDir("a/b")).toThrow("must use only letters");
    expect(() => reportsDir("a b")).toThrow("must use only letters");
    expect(() => reportsDir("..")).toThrow("must use only letters");
    expect(() => reportsDir("")).toThrow("must use only letters");
  });

  it("accept letters, digits, dots, underscores and dashes", () => {
    const saved = process.env.CI;
    delete process.env.CI;
    try {
      // Outside CI the folder is a temporary one, named after the report; on CI it is reports/ios/<name>.
      const dir = reportsDir("first-result_1.0");
      expect(fs.statSync(dir).isDirectory()).toBe(true);
      expect(path.basename(dir)).toContain("first-result_1.0");
    } finally {
      if (saved !== undefined) process.env.CI = saved;
    }
  });
});

describe("the pack without the guards of some actions", () => {
  it("keeps the type and drops the roles and words of the named elements only", () => {
    const real = pack.elements.get("cart.checkout");
    expect(real?.label_any?.length).toBeGreaterThan(0);
    const bare = packWithoutGuards(["cart.checkout"]);
    expect(bare.elements.get("cart.checkout")).toEqual({ type: "action" });
    expect(bare.elements.get("product.add_to_cart")).toEqual(
      pack.elements.get("product.add_to_cart"),
    );
    expect(pack.elements.get("cart.checkout")).toBe(real);
    expect(bare.rules).toBe(pack.rules);
  });
});
