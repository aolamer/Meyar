import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Clock } from "../src/android/screen.js";
import { IosSurface } from "../src/ios/session.js";
import type { AndroidFind } from "../src/map/schema.js";
import type { FoundMapElement, Handle } from "../src/surface/surface.js";
import { FAKE_APP, FakeSim } from "./support/fake-sim.js";
import {
  appRoot,
  type El,
  graphOf,
  IOS_FIXTURES,
  type IosGraph,
  loadIosGraph,
  screenOf,
} from "./support/ios-screens.js";

/*
 * US7: IosSurface.pressPoint. The centre of an element is a fraction of the last picture, from 0 to 1 to three places;
 * it is null when the element has no area, lies off the display, or its handle is from an earlier screen. Reading the point
 * sends no input. The Android twin is android-press-point.test.ts.
 */

const PRODUCT = path.join(IOS_FIXTURES, "product-to-cart");
const ADD: AndroidFind = { id: "add_to_cart" };
/** The screen of an iPhone 17 in points: the size the fake reports for every screen it builds here. */
const SCREEN = { width: 390, height: 844 };

/** A clock that moves only when it sleeps, so a settle costs no real time. */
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

function rig(graph: IosGraph) {
  const sim = new FakeSim(graph);
  const surface = new IosSurface({
    sim,
    app: FAKE_APP,
    clock: fakeClock(),
    wait: () => Promise.resolve(),
  });
  return { sim, surface };
}

function mapped(find: AndroidFind): FoundMapElement {
  return { find } as unknown as FoundMapElement;
}

/** The candidates of a find, which must be ok. */
async function look(surface: IosSurface, find: AndroidFind): Promise<Handle> {
  const result = await surface.candidates(mapped(find));
  if (result.state !== "ok") throw new Error(`candidates: ${result.state}`);
  return result.handleOf(0);
}

/** The centre of the element with this identifier in a fixture screen, as fractions of the screen in points. */
function fixtureCentre(file: string, identifier: string): { x: number; y: number } {
  const snapshot = JSON.parse(readFileSync(file, "utf8")) as {
    elements: {
      identifier: string;
      frame: { x: number; y: number; width: number; height: number };
    }[];
  };
  const found = snapshot.elements.find((element) => element.identifier === identifier);
  if (found === undefined) throw new Error(`no element ${identifier} in ${file}`);
  const { x, y, width, height } = found.frame;
  return {
    x: Math.round(((x + width / 2) / SCREEN.width) * 1000) / 1000,
    y: Math.round(((y + height / 2) / SCREEN.height) * 1000) / 1000,
  };
}

/** A one-screen graph whose only element is the given one, drawn in the application's root. */
function oneElement(element: El): IosGraph {
  return graphOf("only", { only: screenOf(appRoot(element)) });
}

describe("ios pressPoint", () => {
  it("gives the element's centre as a fraction of the screen", async () => {
    const { surface } = rig(loadIosGraph(PRODUCT));
    const handle = await look(surface, ADD);
    const point = await surface.pressPoint(handle);
    const expected = fixtureCentre(path.join(PRODUCT, "product.snapshot.json"), "add_to_cart");
    expect(point).toEqual(expected);
    expect(point?.x).toBeGreaterThanOrEqual(0);
    expect(point?.x).toBeLessThanOrEqual(1);
    expect(point?.y).toBeGreaterThanOrEqual(0);
    expect(point?.y).toBeLessThanOrEqual(1);
  });

  it("gives null for a handle taken before the screen changed", async () => {
    const { surface } = rig(loadIosGraph(PRODUCT));
    await surface.begin();
    const old = await look(surface, ADD);
    await surface.press(old);
    expect(await surface.pressPoint(old)).toBeNull();
  });

  it("gives null for an element with no area", async () => {
    const { surface } = rig(
      oneElement({
        type: "button",
        frame: [20, 20, 0, 0],
        identifier: "empty_button",
        label: "Empty",
      }),
    );
    const handle = await look(surface, { id: "empty_button" });
    expect(await surface.pressPoint(handle)).toBeNull();
  });

  it("gives null for an element that lies off the display", async () => {
    const { surface } = rig(
      oneElement({
        type: "button",
        frame: [400, 20, 40, 40],
        identifier: "off_button",
        label: "Off",
      }),
    );
    const handle = await look(surface, { id: "off_button" });
    expect(await surface.pressPoint(handle)).toBeNull();
  });

  it("sends no input while it reads the point", async () => {
    const sim = new FakeSim(loadIosGraph(PRODUCT));
    const surface = new IosSurface({
      sim,
      app: FAKE_APP,
      clock: fakeClock(),
      wait: () => Promise.resolve(),
    });
    const handle = await look(surface, ADD);
    const before = sim.calls.length;
    await surface.pressPoint(handle);
    const sent = sim.calls.slice(before).map((call) => call.operation);
    expect(sent).not.toContain("tap");
    expect(sent).not.toContain("typeDigits");
    expect(sent).not.toContain("swipe");
    expect(sim.pressCount()).toBe(0);
  });
});
