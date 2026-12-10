import { describe, expect, it } from "vitest";
import type { Clock } from "../src/android/screen.js";
import { IosSurface } from "../src/ios/session.js";
import type { HelperElement, HelperSnapshot } from "../src/ios/types.js";
import type { IosFind } from "../src/map/schema.js";
import type { FoundMapElement, Handle } from "../src/surface/surface.js";
import { FAKE_APP, FakeSim } from "./support/fake-sim.js";
import type { IosScreen } from "./support/ios-screens.js";

/**
 * The screen a link or a press leads to is drawn some seconds after the old one answers as settled (ios-full-2, run
 * 48026730678: no `add_to_cart` 2 s after the product link, so the login-wall journey ended as map stale before the wall).
 * An element that is not on the screen at all is looked for again, after a pause, a bounded number of times; an element
 * that is there costs no pause.
 */

type Frame = HelperElement["frame"];

function element(order: number, identifier: string, type: string, frame: Frame): HelperElement {
  return {
    order,
    depth: 1,
    parent: 0,
    children: [],
    type,
    identifier,
    label: identifier,
    value: null,
    placeholder: null,
    frame,
    enabled: true,
    selected: false,
    focused: false,
    hittable: true,
    secure: false,
  };
}

function screenOf(elements: readonly HelperElement[]): IosScreen {
  const root: HelperElement = {
    ...element(0, "", "application", { x: 0, y: 0, width: 390, height: 844 }),
    depth: 0,
    parent: null,
    children: elements.map((item) => item.order),
    label: "Test app",
  };
  const snapshot: HelperSnapshot = { truncated: false, elements: [root, ...elements] };
  return {
    snapshot,
    picture: null,
    state: {
      app: "foreground",
      modal: "none",
      keyboardUp: false,
      screen: { width: 390, height: 844, scale: 3 },
    },
    readings: { contentSize: "large", appearance: "light", languages: ["en"] },
    transitions: [],
  };
}

const HOME = screenOf([
  element(1, "home_list", "table", { x: 0, y: 100, width: 390, height: 600 }),
]);
const PRODUCT = screenOf([
  element(1, "product_title", "staticText", { x: 24, y: 120, width: 342, height: 40 }),
  element(2, "add_to_cart", "button", { x: 24, y: 700, width: 342, height: 50 }),
]);

function fakeClock(): Clock {
  let at = 1_000_000;
  return {
    now: () => at,
    sleep: (ms: number) => {
      at += ms;
      return Promise.resolve();
    },
  };
}

function rig(screens: Record<string, IosScreen>, start: string) {
  const sim = new FakeSim({ start, screens });
  const surface = new IosSurface({ sim, app: FAKE_APP, clock: fakeClock() });
  return { sim, surface };
}

function mapped(find: IosFind): FoundMapElement {
  return { find } as unknown as FoundMapElement;
}

const LOOK_MS = 2000;
const LOOKS = 6;

function looksOf(sim: FakeSim): number {
  return sim.pauses.filter((ms) => ms === LOOK_MS).length;
}

describe("an element that is not on the screen at all is looked for again", () => {
  it("finds an element that the screen draws a few reads later, and does not use every look", async () => {
    const { sim, surface } = rig({ home: HOME, product: PRODUCT }, "home");
    const real = sim.snapshot.bind(sim);
    let reads = 0;
    sim.snapshot = () => {
      reads += 1;
      // The screen moves on after the first settle (the first reads of the screen it was on).
      if (reads >= 3) (sim as unknown as { current: string }).current = "product";
      return real();
    };
    const result = await surface.candidates(mapped({ id: "add_to_cart" }));
    expect(result.state).toBe("ok");
    if (result.state !== "ok") return;
    expect(result.items).toHaveLength(1);
    expect(looksOf(sim)).toBeGreaterThan(0);
    expect(looksOf(sim)).toBeLessThan(LOOKS);
  });

  it("looks the full number of times for an element that never comes, then says nothing was found", async () => {
    const { sim, surface } = rig({ home: HOME }, "home");
    const result = await surface.candidates(mapped({ id: "add_to_cart" }));
    expect(result.state).toBe("ok");
    if (result.state !== "ok") return;
    expect(result.items).toHaveLength(0);
    expect(looksOf(sim)).toBe(LOOKS);
  });

  it("takes no look for an element that is there", async () => {
    const { sim, surface } = rig({ product: PRODUCT }, "product");
    const result = await surface.candidates(mapped({ id: "add_to_cart" }));
    expect(result.state).toBe("ok");
    if (result.state !== "ok") return;
    expect(result.items).toHaveLength(1);
    expect(looksOf(sim)).toBe(0);
  });

  it("keeps the handle already given for a screen that did not move while a missing element is looked for", async () => {
    const { sim, surface } = rig({ product: PRODUCT }, "product");
    const first = await surface.candidates(mapped({ id: "add_to_cart" }));
    if (first.state !== "ok") throw new Error(`candidates: ${first.state}`);
    const handle = first.handleOf(0) as Handle;
    const missing = await surface.candidates(mapped({ id: "no_such_element" }));
    expect(missing.state).toBe("ok");
    expect(looksOf(sim)).toBe(LOOKS);
    // The same screen was read again and again; the handle of the first element still names its node.
    await expect(surface.press(handle)).resolves.not.toThrow();
  });

  it("never presses while it looks", async () => {
    const { sim, surface } = rig({ home: HOME }, "home");
    await surface.candidates(mapped({ id: "add_to_cart" }));
    // A swipe to scroll is not a press of an element; nothing is tapped or typed while the looks go by.
    expect(sim.count("tap")).toBe(0);
    expect(sim.count("typeDigits")).toBe(0);
  });
});
