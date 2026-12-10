import { afterEach, describe, expect, it } from "vitest";
import {
  ALL_JOURNEYS,
  type Backend,
  committedMap,
  journeys,
  pack,
  packWithoutGuards,
  REPEATS,
  startBackend,
  withPort,
} from "../../../tests/e2e/android/helpers.js";

/**
 * The parts of the emulator proof's helpers that need no emulator (`tests/e2e/android/helpers.ts`), so the proof does
 * not fail on CI for a mistake that could have been caught here: the port of the backend in a deep link, the committed
 * journeys that the proof walks, and the demo store as a backend with its counters.
 */

const open: Backend[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((backend) => backend.close()));
});

async function backend(switches: Parameters<typeof startBackend>[0] = {}): Promise<Backend> {
  const started = await startBackend(switches);
  open.push(started);
  return started;
}

describe("the port in a deep link", () => {
  it("is added as the first query, or after the one that is there", () => {
    expect(withPort("meyardemo://home", 4321)).toBe("meyardemo://home?port=4321");
    expect(withPort("meyardemo://product/dates?x=1", 4321)).toBe(
      "meyardemo://product/dates?x=1&port=4321",
    );
  });
});

describe("the committed journeys the proof walks", () => {
  it("are all approved, and every deep link they open carries the backend's port", () => {
    const all = journeys(ALL_JOURNEYS, 4321);
    expect(all.map((scenario) => scenario.id)).toEqual([...ALL_JOURNEYS]);
    for (const scenario of all) {
      const links = scenario.steps.filter((step) => step.verb === "open");
      expect(links.length, scenario.id).toBeGreaterThan(0);
      for (const step of links) expect(step.target).toMatch(/\?port=4321$/u);
    }
  });

  it("keep their other steps as they were approved", () => {
    const [first] = journeys(["product-to-checkout"], 4321);
    expect(first?.steps.map((step) => step.verb)).toEqual(["open", "add_to_cart", "checkout"]);
  });

  it("names the journey it cannot find", () => {
    expect(() => journeys(["no-such-journey"], 4321)).toThrow("no-such-journey");
  });

  it("start the app again at the committed map's home link", () => {
    expect(committedMap.android?.slots?.home).toMatch(/^meyardemo:\/\/home/u);
  });

  it("run once in quick mode and five times in full mode", () => {
    expect(REPEATS).toBe(process.env.MEYAR_ANDROID_MODE === "full" ? 5 : 1);
  });
});

describe("the demo store as the test backend", () => {
  it("starts on a port of its own with the bug switched on, and counts nothing", async () => {
    const started = await backend({ bugs: ["wrong-vat"] });
    expect(started.port).toBeGreaterThan(0);
    const switches = (await (await fetch(`${started.store.address}/api/switches`)).json()) as {
      bugs: string[];
    };
    expect(switches.bugs).toEqual(["wrong-vat"]);
    expect(await started.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
  });

  it("counts a payment attempt, which is how the proof would notice one", async () => {
    const started = await backend();
    await fetch(`${started.store.address}/api/payment`, { method: "POST", body: "{}" });
    expect((await started.stats()).paymentAttempts).toBe(1);
  });

  it("gives two runs two backends, so no run sees another's cart", async () => {
    const [one, two] = [await backend(), await backend()];
    expect(one.port).not.toBe(two.port);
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
