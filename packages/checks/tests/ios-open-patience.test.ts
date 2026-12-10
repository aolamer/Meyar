import { describe, expect, it } from "vitest";
import type { Clock } from "../src/android/screen.js";
import { IosSurface } from "../src/ios/session.js";
import type { HelperElement, HelperSnapshot } from "../src/ios/types.js";
import { FAKE_APP, FakeSim } from "./support/fake-sim.js";
import type { IosScreen } from "./support/ios-screens.js";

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

/**
 * A link that starts the app takes 5 to 12 s on a GitHub runner, and the helper answers `unknown` or nothing while it starts.
 * The guard that runs right after the link (S9) looks at an unreadable answer again, a bounded number of times, before it
 * believes it as a departure; ios-full-3 and the quick run ended the first step of five tests as a departure from an
 * unknown package after three looks 0.7 s apart, and skipped the rest of each journey.
 */

const LOOK_MS = 1000;
const LOOKS = 8;
const LINK = "meyardemo://product/dates-sukkari";

function looksOf(sim: FakeSim): number {
  return sim.pauses.filter((ms) => ms === LOOK_MS).length;
}

describe("the guard right after a link is patient with a reading it cannot read", () => {
  it("is no departure when the helper answers on the fifth look", async () => {
    const { sim, surface } = rig({ product: PRODUCT }, "product");
    for (let nth = 1; nth <= 4; nth += 1) sim.failAt("state", nth);
    await surface.open(LINK);
    expect(surface.departures).toEqual([]);
    expect(looksOf(sim)).toBe(4);
  });

  it("is a departure from an unknown package only after every look", async () => {
    const { sim, surface } = rig({ product: PRODUCT }, "product");
    for (let nth = 1; nth <= 40; nth += 1) sim.failAt("state", nth);
    await surface.open(LINK);
    expect(surface.departures).toHaveLength(1);
    expect(surface.departures[0]?.package).toBe("unknown");
    expect(looksOf(sim)).toBe(LOOKS - 1);
  });

  it("takes no look when the first reading is clear, and presses nothing while it looks", async () => {
    const { sim, surface } = rig({ product: PRODUCT }, "product");
    sim.failAt("state", 1);
    await surface.open(LINK);
    expect(looksOf(sim)).toBe(1);
    expect(sim.count("tap")).toBe(0);
    expect(sim.count("typeDigits")).toBe(0);
  });
});
