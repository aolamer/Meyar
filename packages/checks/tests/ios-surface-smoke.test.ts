import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Clock } from "../src/android/screen.js";
import { IosSurface } from "../src/ios/session.js";
import type { FoundMapElement } from "../src/surface/surface.js";
import { FAKE_APP, FakeSim } from "./support/fake-sim.js";
import { IOS_FIXTURES, loadIosGraph } from "./support/ios-screens.js";

const PRODUCT = path.join(IOS_FIXTURES, "product-to-cart");

/** A clock that moves on every reading and on every sleep, so the guard never reads a moment it already had. */
function movingClock(): Clock {
  let at = 1_000_000;
  return {
    now: () => {
      at += 1;
      return at;
    },
    sleep: (ms: number) => {
      at += ms;
      return Promise.resolve();
    },
  };
}

function surfaceOn(sim: FakeSim): IosSurface {
  return new IosSurface({
    sim,
    app: FAKE_APP,
    clock: movingClock(),
    wait: () => Promise.resolve(),
  });
}

function mapped(find: { readonly id: string }): FoundMapElement {
  return { find } as unknown as FoundMapElement;
}

describe("IosSurface smoke", () => {
  it("finds the add-to-cart button on the product screen", async () => {
    const surface = surfaceOn(new FakeSim(loadIosGraph(PRODUCT)));
    const found = await surface.candidates(mapped({ id: "add_to_cart" }));
    if (found.state !== "ok") throw new Error(`no candidates: ${found.state}`);
    expect(found.items).toHaveLength(1);
    expect(found.items[0]?.visible).toBe(true);
  });

  it("presses the button and the app moves to the cart screen", async () => {
    const sim = new FakeSim(loadIosGraph(PRODUCT));
    const surface = surfaceOn(sim);
    const found = await surface.candidates(mapped({ id: "add_to_cart" }));
    if (found.state !== "ok") throw new Error(`no candidates: ${found.state}`);
    await surface.press(found.handleOf(0));
    expect(sim.currentScreen()).toBe("cart");
    expect(sim.pressCount()).toBe(1);
  });

  it("refuses a handle that an input has made older (S2)", async () => {
    const sim = new FakeSim(loadIosGraph(PRODUCT));
    const surface = surfaceOn(sim);
    const found = await surface.candidates(mapped({ id: "add_to_cart" }));
    if (found.state !== "ok") throw new Error(`no candidates: ${found.state}`);
    const handle = found.handleOf(0);
    await surface.press(handle);
    await expect(surface.press(handle)).rejects.toThrow("stale handle");
    expect(sim.pressCount()).toBe(1);
  });

  it("reports a system modal as a system wall, and presses nothing", async () => {
    const sim = new FakeSim(loadIosGraph(PRODUCT));
    sim.modalAt(0);
    const surface = surfaceOn(sim);
    const reading = await surface.checkSafety();
    expect(reading.wall).toBe("system");
    expect(sim.pressCount()).toBe(0);
  });

  it("never sends Enter (S8)", async () => {
    const sim = new FakeSim(loadIosGraph(PRODUCT));
    const surface = surfaceOn(sim);
    const found = await surface.candidates(mapped({ id: "add_to_cart" }));
    if (found.state !== "ok") throw new Error(`no candidates: ${found.state}`);
    await expect(surface.enter(found.handleOf(0))).rejects.toThrow("Enter is never sent");
    expect(sim.pressCount()).toBe(0);
  });

  it("closes safely twice and leaves the app running", async () => {
    const sim = new FakeSim(loadIosGraph(PRODUCT));
    const surface = surfaceOn(sim);
    await surface.close();
    await surface.close();
    expect(sim.count("stopApp")).toBe(0);
    expect(sim.count("helperStop")).toBe(0);
  });
});
