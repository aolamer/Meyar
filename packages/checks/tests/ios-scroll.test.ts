import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Clock } from "../src/android/screen.js";
import { IosSurface } from "../src/ios/session.js";
import type { HelperElement, HelperSnapshot } from "../src/ios/types.js";
import type { MapElement } from "../src/map/schema.js";
import type { ElementDefinition } from "../src/pack/schema.js";
import { resolveElement } from "../src/run/resolve.js";
import type { FoundMapElement } from "../src/surface/surface.js";
import { FAKE_APP, FakeSim } from "./support/fake-sim.js";
import { IOS_FIXTURES, type IosGraph, loadIosGraph } from "./support/ios-screens.js";

const MAP = path.join(IOS_FIXTURES, "map");
const APP = FAKE_APP;
/** The list's frame in points: the full width, from 100 down to the bottom of the screen. */
const LIST = { x: 0, y: 100, width: 390, height: 600 };
const TALL_LIST = { x: 0, y: 100, width: 390, height: 744 };

function element(
  order: number,
  type: string,
  identifier: string,
  label: string,
  frame: HelperElement["frame"],
  extra: Partial<HelperElement> = {},
): HelperElement {
  return {
    order,
    depth: 1,
    parent: 0,
    children: [],
    type,
    identifier,
    label,
    value: null,
    placeholder: null,
    frame,
    enabled: true,
    selected: false,
    focused: false,
    hittable: true,
    secure: false,
    ...extra,
  };
}

/** A foreground screen of the app with an application window and the given elements under it. */
function root(children: readonly HelperElement[]): HelperElement {
  return {
    order: 0,
    depth: 0,
    parent: null,
    children: children.map((item) => item.order),
    type: "application",
    identifier: "",
    label: "",
    value: null,
    placeholder: null,
    frame: { x: 0, y: 0, width: 390, height: 844 },
    enabled: true,
    selected: false,
    focused: false,
    hittable: true,
    secure: false,
  };
}

function mapped(find: { id: string }): FoundMapElement {
  return { find } as unknown as FoundMapElement;
}

function entry(page: string, find: { id: string }): MapElement {
  return { page, find } as unknown as MapElement;
}

/**
 * A list of `total` rows, eight of them on the screen at a time. Each swipe moves the window down by three rows, so
 * a swipe shows new content, as a list does on the device. The scroll view is the container of the rows.
 */
class ScrollingSim extends FakeSim {
  private offset = 0;
  private readonly total: number;
  private readonly container: { x: number; y: number; width: number; height: number };
  private readonly rowsShown: number;

  constructor(total: number, container = LIST, rowsShown = 8) {
    super(listGraph());
    this.total = total;
    this.container = container;
    this.rowsShown = rowsShown;
  }

  override async swipe(x1: number, y1: number, x2: number, y2: number): Promise<void> {
    await super.swipe(x1, y1, x2, y2);
    this.offset = Math.min(this.offset + 3, Math.max(0, this.total - this.rowsShown));
  }

  override async snapshot(): Promise<HelperSnapshot> {
    // The base read is taken so the call is recorded; the rows below are what the screen shows now.
    await super.snapshot();
    const rows: HelperElement[] = [];
    for (let k = 0; k < this.rowsShown; k += 1) {
      const index = this.offset + k;
      if (index >= this.total) break;
      rows.push(
        element(
          2 + k,
          "staticText",
          "row",
          `Row ${index}`,
          { x: 20, y: this.container.y + 10 + k * 60, width: 300, height: 50 },
          { depth: 2, parent: 1 },
        ),
      );
    }
    const list = element(1, "scrollView", "list", "", this.container, {
      children: rows.map((row) => row.order),
    });
    return { truncated: false, elements: [root([list]), list, ...rows] };
  }
}

/** The graph the scrolling fakes start from. They answer every snapshot from their own rows, so it only has to load. */
function listGraph(): IosGraph {
  return loadIosGraph(MAP);
}

/**
 * A list whose rows run to the bottom of the screen, so a settle cannot tell whether more rows wait below, and a
 * swipe shows them: the list is partial. Each row is a money line the pack reads as a sum.
 */
class LongCartSim extends ScrollingSim {
  constructor() {
    super(15, TALL_LIST, 12);
  }
}

/** A screen whose elements are named differently on every read, so two reads never agree and it never settles. */
class BusySim extends FakeSim {
  private reads = 0;

  constructor() {
    super(loadIosGraph(MAP));
  }

  override async snapshot(): Promise<HelperSnapshot> {
    const answer = await super.snapshot();
    this.reads += 1;
    const rename = `busy_${this.reads}`;
    return {
      ...answer,
      elements: answer.elements.map((item) => ({ ...item, identifier: `${rename}_${item.order}` })),
    };
  }
}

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

describe("the scroll that looks for an element off the screen", () => {
  it("swipes at most four times, from 70% to 30% of the list's height, through its middle", async () => {
    const sim = new ScrollingSim(40);
    const surface = new IosSurface({
      sim,
      app: APP,
      clock: fakeClock(),
      wait: () => Promise.resolve(),
    });
    const result = await surface.candidates(mapped({ id: "row_39" }));
    expect(result).toMatchObject({ state: "ok", items: [] });
    expect(sim.count("swipe")).toBe(4);
    // The list is 600 points tall from 100: 70% is 520, 30% is 280; the middle of the width is 195.
    const swipes = sim.calls.filter((call) => call.operation === "swipe").map((call) => call.args);
    expect(swipes).toEqual([
      [195, 520, 195, 280],
      [195, 520, 195, 280],
      [195, 520, 195, 280],
      [195, 520, 195, 280],
    ]);
  });

  it("settles after each swipe, reading the screen again before it swipes once more", async () => {
    const sim = new ScrollingSim(40);
    const surface = new IosSurface({
      sim,
      app: APP,
      clock: fakeClock(),
      wait: () => Promise.resolve(),
    });
    await surface.candidates(mapped({ id: "row_39" }));
    const order = sim.calls
      .map((call) => call.operation)
      .filter((operation) => operation === "swipe" || operation === "snapshot");
    // Each swipe is followed by a read of the screen before the next one.
    for (let index = 0; index < order.length; index += 1) {
      if (order[index] === "swipe") expect(order[index + 1]).toBe("snapshot");
    }
  });

  it("never starts or ends a swipe outside the scrolling list, or outside the app's frame", async () => {
    const sim = new ScrollingSim(40);
    const surface = new IosSurface({
      sim,
      app: APP,
      clock: fakeClock(),
      wait: () => Promise.resolve(),
    });
    await surface.candidates(mapped({ id: "row_39" }));
    for (const call of sim.calls.filter((item) => item.operation === "swipe")) {
      const [x1, y1, x2, y2] = call.args as number[];
      for (const [x, y] of [
        [x1 ?? -1, y1 ?? -1],
        [x2 ?? -1, y2 ?? -1],
      ] as const) {
        expect(x).toBeGreaterThanOrEqual(LIST.x);
        expect(x).toBeLessThanOrEqual(LIST.x + LIST.width);
        expect(y).toBeGreaterThanOrEqual(LIST.y);
        expect(y).toBeLessThanOrEqual(LIST.y + LIST.height);
      }
    }
  });

  it("is never aimed at an element: the swipe is a sink input, and no tap is made", async () => {
    const sim = new ScrollingSim(40);
    const surface = new IosSurface({
      sim,
      app: APP,
      clock: fakeClock(),
      wait: () => Promise.resolve(),
    });
    await surface.candidates(mapped({ id: "row_39" }));
    expect(sim.count("tap")).toBe(0);
    expect(sim.pressCount()).toBe(4);
  });
});

describe("a list that is longer than the screen", () => {
  it("ends partial_list: its sum is never read from the part that is on screen", async () => {
    const sim = new LongCartSim();
    const surface = new IosSurface({
      sim,
      app: APP,
      clock: fakeClock(),
      wait: () => Promise.resolve(),
    });
    const money: ElementDefinition = { type: "money", many: true } as ElementDefinition;
    const resolved = await resolveElement(surface, entry("cart", { id: "row" }), money);
    expect(resolved).toEqual({ state: "blocked", why: "partial_list" });
    expect(sim.count("swipe")).toBeGreaterThan(0);
    expect(sim.pressCount()).toBeGreaterThan(0);
  });
});

describe("a screen that never settles", () => {
  it("ends not_settled, and nothing is summed or failed from it", async () => {
    const sim = new BusySim();
    const surface = new IosSurface({
      sim,
      app: APP,
      clock: fakeClock(),
      wait: () => Promise.resolve(),
    });
    const resolved = await resolveElement(surface, entry("product", { id: "add_to_cart" }), {
      type: "action",
    } as ElementDefinition);
    expect(resolved).toEqual({ state: "blocked", why: "not_settled" });
    expect(sim.pressCount()).toBe(0);
  });
});
