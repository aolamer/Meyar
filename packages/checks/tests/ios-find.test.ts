import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Clock } from "../src/android/screen.js";
import { IosSurface } from "../src/ios/session.js";
import { adaptSnapshot } from "../src/ios/tree.js";
import type { HelperElement, HelperSnapshot } from "../src/ios/types.js";
import { loadMap } from "../src/map/load.js";
import type { IosFind, MapElement } from "../src/map/schema.js";
import type { ElementDefinition } from "../src/pack/schema.js";
import { resolveElement } from "../src/run/resolve.js";
import type { FoundMapElement, Handle } from "../src/surface/surface.js";
import { FAKE_APP, FakeSim } from "./support/fake-sim.js";
import { IOS_FIXTURES, type IosGraph, loadIosGraph } from "./support/ios-screens.js";

const MAP = path.join(IOS_FIXTURES, "map");
const APP = FAKE_APP;

type Frame = HelperElement["frame"];

function element(
  order: number,
  type: string,
  identifier: string,
  label: string,
  frame: Frame,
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

/** A foreground screen of the app with the given elements under its window. */
function screenGraph(elements: readonly HelperElement[]): IosGraph {
  const root: HelperElement = {
    order: 0,
    depth: 0,
    parent: null,
    children: elements.map((item) => item.order),
    type: "application",
    identifier: "",
    label: "Test app",
    value: null,
    placeholder: null,
    frame: { x: 0, y: 0, width: 390, height: 844 },
    enabled: true,
    selected: false,
    focused: false,
    hittable: true,
    secure: false,
  };
  const snapshot: HelperSnapshot = { truncated: false, elements: [root, ...elements] };
  return {
    start: "screen",
    screens: {
      screen: {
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
      },
    },
  };
}

function rig(graph: IosGraph, scrollLimit?: number) {
  const sim = new FakeSim(graph);
  const surface = new IosSurface({
    sim,
    app: APP,
    clock: fakeClock(),
    wait: () => Promise.resolve(),
    ...(scrollLimit === undefined ? {} : { scrollLimit }),
  });
  return { sim, surface };
}

function mapped(find: IosFind): FoundMapElement {
  return { find } as unknown as FoundMapElement;
}

function entry(page: string, find: IosFind): MapElement {
  return { page, find } as unknown as MapElement;
}

function definition(extra: Partial<ElementDefinition>): ElementDefinition {
  return { type: "text", ...extra } as ElementDefinition;
}

/** The candidates of a find, which must be ok. */
async function candidatesOf(surface: IosSurface, find: IosFind) {
  const result = await surface.candidates(mapped(find));
  if (result.state !== "ok") throw new Error(`candidates: ${result.state}`);
  return result;
}

/** The surface on the checkout of the map fixture: product, add to cart, cart, checkout. */
async function atCheckout(graph: IosGraph) {
  const { sim, surface } = rig(graph);
  expect(await surface.open("meyardemo://product/dates-sukkari")).toBe("opened");
  const add = await candidatesOf(surface, { id: "add_to_cart" });
  await surface.press(add.handleOf(0) as Handle);
  const checkout = await candidatesOf(surface, { role: "button", name: "إتمام الشراء" });
  await surface.press(checkout.handleOf(0) as Handle);
  expect(sim.currentScreen()).toBe("checkout");
  return { sim, surface };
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

describe("the find forms against the adapted snapshot", () => {
  const graph = loadIosGraph(MAP);

  it("finds an element by its identifier, and nothing that is not on the screen", async () => {
    const { surface } = rig(graph);
    await surface.open("meyardemo://product/dates-sukkari");
    expect((await candidatesOf(surface, { id: "add_to_cart" })).items).toHaveLength(1);
    expect((await candidatesOf(surface, { id: "not_on_this_screen" })).items).toEqual([]);
  });

  it("finds an element by its text", async () => {
    const { surface } = rig(graph);
    await surface.open("meyardemo://product/dates-sukkari");
    expect((await candidatesOf(surface, { text: "أضف إلى السلة" })).items).toHaveLength(1);
  });

  it("finds a button by its role and a name the label contains, folded as the web folds it", async () => {
    const { surface } = rig(graph);
    await surface.open("meyardemo://product/dates-sukkari");
    expect((await candidatesOf(surface, { role: "button", name: "اضف الى" })).items).toHaveLength(
      1,
    );
    expect((await candidatesOf(surface, { role: "button", name: "السلة" })).items).toHaveLength(1);
    // A role that is not the button's finds nothing, though the words match.
    expect((await candidatesOf(surface, { role: "textbox", name: "السلة" })).items).toEqual([]);
  });

  it("takes the words of the label before the element for after, in resolveElement", async () => {
    const { surface } = await atCheckout(graph);
    const total = await resolveElement(
      surface,
      entry("checkout", { role: "generic", after: "الإجمالي" }),
      definition({ type: "money", label_any: ["الإجمالي"] }),
    );
    expect(total).toMatchObject({ state: "ok", value: 51.75 });
  });
});

describe("only the app's own elements match", () => {
  it("gives every node of the adapted snapshot the app's bundle identifier as its package", () => {
    const raw: HelperSnapshot = {
      truncated: false,
      elements: [
        element(
          0,
          "application",
          "",
          "Test app",
          { x: 0, y: 0, width: 390, height: 844 },
          {
            depth: 0,
            parent: null,
          },
        ),
        element(1, "button", "add_to_cart", "Add", { x: 24, y: 600, width: 342, height: 44 }),
      ],
    };
    const snapshot = adaptSnapshot(raw, {
      id: 1,
      takenAt: 0,
      scale: 3,
      bundleId: APP,
      foreground: true,
    });
    expect(snapshot.nodes.map((node) => node.package)).toEqual([APP, APP]);
    expect(snapshot.activePackage).toBe(APP);
  });

  it("matches a text only where the app shows it, not on a screen that has moved on", async () => {
    const { surface } = await atCheckout(loadIosGraph(MAP));
    expect((await candidatesOf(surface, { id: "add_to_cart" })).items).toEqual([]);
  });
});

describe("more than one match, and more than 100", () => {
  it("is element_ambiguous when two nodes match a find that is not many", async () => {
    const { surface } = await atCheckout(loadIosGraph(MAP));
    const result = await resolveElement(
      surface,
      entry("checkout", { id: "summary_shipping_value" }),
      definition({ type: "money" }),
    );
    expect(result).toEqual({ state: "stale", why: "element_ambiguous" });
  });

  it("is too_many above 100 matches, and ok at 100", async () => {
    const rows = (count: number) =>
      Array.from({ length: count }, (_, index) =>
        element(index + 1, "staticText", "row", `Row ${index}`, {
          x: 10,
          y: 10,
          width: 100,
          height: 20,
        }),
      );
    const { surface: many } = rig(screenGraph(rows(101)));
    expect(await many.candidates(mapped({ id: "row" }))).toEqual({ state: "too_many" });
    const resolved = await resolveElement(
      many,
      entry("screen", { id: "row" }),
      definition({ type: "text" }),
    );
    expect(resolved).toEqual({ state: "stale", why: "element_ambiguous" });

    const { surface: hundred } = rig(screenGraph(rows(100)));
    const ok = await hundred.candidates(mapped({ id: "row" }));
    expect(ok.state === "ok" ? ok.items.length : -1).toBe(100);
  });
});

describe("none after the scroll limit", () => {
  it("is element_not_found once the scrolls are used up, and no more than the limit are made", async () => {
    const list = screenGraph([
      element(1, "scrollView", "list", "List", { x: 0, y: 0, width: 390, height: 844 }),
    ]);
    const { sim, surface } = rig(list, 2);
    const resolved = await resolveElement(
      surface,
      entry("screen", { id: "missing_row" }),
      definition({ type: "text" }),
    );
    expect(resolved).toEqual({ state: "stale", why: "element_not_found" });
    expect(sim.count("swipe")).toBeLessThanOrEqual(2);
  });
});

describe("the pack's definition decides", () => {
  it("is guard_failed when the label the pack needs is not there", async () => {
    const { surface } = await atCheckout(loadIosGraph(MAP));
    const resolved = await resolveElement(
      surface,
      entry("checkout", { id: "summary_total_value" }),
      definition({ type: "money", label_any: ["ضريبة"] }),
    );
    expect(resolved).toEqual({ state: "stale", why: "guard_failed" });
  });

  it("is unreadable_value when the node holds no amount to read", async () => {
    const { surface } = await atCheckout(loadIosGraph(MAP));
    const resolved = await resolveElement(
      surface,
      entry("checkout", { id: "summary_vat_label" }),
      definition({ type: "money" }),
    );
    expect(resolved).toEqual({ state: "stale", why: "unreadable_value" });
  });
});

describe("a confirmed-absent entry", () => {
  it("is never resolved against the screen: no read and no press", async () => {
    const { sim, surface } = await atCheckout(loadIosGraph(MAP));
    const before = sim.calls.length;
    const absent = {
      page: "checkout",
      state: "absent",
      confirmed: "2026-12-07",
    } as unknown as MapElement;
    const resolved = await resolveElement(surface, absent, definition({ type: "money" }));
    expect(resolved).toEqual({ state: "absent" });
    expect(sim.calls.length).toBe(before);
  });

  it("is read from the map file as absent, and is the only kind with no find", () => {
    const map = loadMap(path.join(MAP, "meyar.map.json"));
    const iosMap = map.ios;
    expect(iosMap?.elements["checkout.fees"]).toMatchObject({ state: "absent" });
    expect(iosMap?.elements["checkout.total"]).toMatchObject({
      find: { id: "summary_total_value" },
    });
  });
});
