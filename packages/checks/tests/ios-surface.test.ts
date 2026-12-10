import path from "node:path";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import type { Clock } from "../src/android/screen.js";
import type { ScreenshotSaver } from "../src/browser/screenshot.js";
import { coveredByOther, tappableAround } from "../src/ios/handles.js";
import { IosSurface } from "../src/ios/session.js";
import {
  type ExpectedElement,
  type HelperElement,
  type HelperSnapshot,
  IOS_OPERATIONS,
} from "../src/ios/types.js";
import type { AndroidFind } from "../src/map/schema.js";
import { PhaseController } from "../src/safety/phases.js";
import { type FoundMapElement, StaleElementError } from "../src/surface/surface.js";
import { FAKE_APP, FakeSim } from "./support/fake-sim.js";
import {
  IOS_FIXTURES,
  type IosGraph,
  type IosScreen,
  loadIosGraph,
} from "./support/ios-screens.js";

const PRODUCT = path.join(IOS_FIXTURES, "product-to-cart");
const ADD: AndroidFind = { id: "add_to_cart" };
const FIELD: AndroidFind = { id: "field_mobile" };
const CONTINUE: AndroidFind = { id: "btn_continue" };
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

type Frame = HelperElement["frame"];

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

function mapped(find: AndroidFind): FoundMapElement {
  return { find } as unknown as FoundMapElement;
}

function fakeSaver(): { saver: ScreenshotSaver; saved: Uint8Array[] } {
  const saved: Uint8Array[] = [];
  const saver = {
    saveBytes: (bytes: Uint8Array) => {
      saved.push(bytes);
      return Promise.resolve("/evidence/shot.png");
    },
  } as unknown as ScreenshotSaver;
  return { saver, saved };
}

function rig(
  sim: FakeSim,
  options: {
    readonly phaseController?: PhaseController;
    readonly environment?: Readonly<Record<string, string>>;
    readonly scrollLimit?: number;
  } = {},
) {
  const waits: number[] = [];
  const surface = new IosSurface({
    sim,
    app: FAKE_APP,
    clock: fakeClock(),
    wait: (ms: number) => {
      waits.push(ms);
      return Promise.resolve();
    },
    ...options,
  });
  return { sim, surface, waits };
}

/** The candidates of a find, which must be ok. */
async function look(surface: IosSurface, find: AndroidFind) {
  const result = await surface.candidates(mapped(find));
  if (result.state !== "ok") throw new Error(`candidates: ${result.state}`);
  return result;
}

function productGraph(): IosGraph {
  return loadIosGraph(PRODUCT);
}

function productSim(): FakeSim {
  return new FakeSim(productGraph());
}

/** The product graph, with a deep link that opens the cart. */
function productWithLink(): IosGraph {
  const graph = productGraph();
  const product = graph.screens.product;
  if (product === undefined) throw new Error("the product fixture has no product screen");
  const transitions = [
    ...product.transitions,
    { on: "link" as const, url: "meyardemo://cart", to: "cart" },
  ];
  return { ...graph, screens: { ...graph.screens, product: { ...product, transitions } } };
}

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

function blankPng(width: number, height: number): Uint8Array {
  const image = new PNG({ width, height });
  image.data.fill(255);
  return new Uint8Array(PNG.sync.write(image));
}

/** One foreground screen of the app, with an application root and the given elements. */
function screenGraph(
  elements: readonly HelperElement[],
  options: {
    readonly width?: number;
    readonly height?: number;
    readonly scale?: number;
    readonly picture?: Uint8Array | null;
  } = {},
): IosGraph {
  const width = options.width ?? 390;
  const height = options.height ?? 844;
  const scale = options.scale ?? 3;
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
    frame: { x: 0, y: 0, width, height },
    enabled: true,
    selected: false,
    focused: false,
    hittable: true,
    secure: false,
  };
  const snapshot: HelperSnapshot = { truncated: false, elements: [root, ...elements] };
  const screen: IosScreen = {
    snapshot,
    picture: options.picture ?? null,
    state: {
      app: "foreground",
      modal: "none",
      keyboardUp: false,
      screen: { width, height, scale },
    },
    readings: { contentSize: "large", appearance: "light", languages: ["en"] },
    transitions: [],
  };
  return { start: "screen", screens: { screen } };
}

function fieldGraph(): IosGraph {
  return screenGraph([
    element(
      1,
      "textField",
      "field_mobile",
      "Mobile",
      { x: 24, y: 300, width: 342, height: 44 },
      {
        placeholder: "Mobile number",
      },
    ),
    element(2, "button", "btn_continue", "Continue", { x: 24, y: 760, width: 342, height: 44 }),
  ]);
}

/**
 * A fake whose tap leaves the tapped element focused, as a text field does on the device, so the surface's re-read
 * after a tap finds the focus where it expects it.
 */
class FocusingSim extends FakeSim {
  private focused: string | null = null;

  override async tap(x: number, y: number, expect: ExpectedElement): Promise<void> {
    await super.tap(x, y, expect);
    this.focused = expect.identifier;
  }

  override async snapshot(): Promise<HelperSnapshot> {
    const answer = await super.snapshot();
    const focused = this.focused;
    if (focused === null) return answer;
    return {
      ...answer,
      elements: answer.elements.map((item) =>
        item.identifier === focused ? { ...item, focused: true } : item,
      ),
    };
  }
}

/** A fake whose add-to-cart button is named `rename(read)` on each snapshot read, so the reads can disagree. */
class ShiftingSim extends FakeSim {
  private reads = 0;
  private readonly rename: (read: number) => string;

  constructor(rename: (read: number) => string) {
    super(productGraph());
    this.rename = rename;
  }

  override async snapshot(): Promise<HelperSnapshot> {
    const answer = await super.snapshot();
    this.reads += 1;
    const identifier = this.rename(this.reads);
    return {
      ...answer,
      elements: answer.elements.map((item) =>
        item.identifier === "add_to_cart" ? { ...item, identifier } : item,
      ),
    };
  }
}

describe("S1: the surface acts only through a handle from candidates", () => {
  it("refuses a handle it did not hand out, and presses nothing", async () => {
    const { sim, surface } = rig(productSim());
    await expect(surface.press({ identifier: "add_to_cart" })).rejects.toThrow();
    expect(sim.pressCount()).toBe(0);
    expect(sim.count("tap")).toBe(0);
  });

  it("takes a handle that came from candidates", async () => {
    const { sim, surface } = rig(productSim());
    const add = await look(surface, ADD);
    await surface.press(add.handleOf(0));
    expect(sim.currentScreen()).toBe("cart");
    expect(sim.pressCount()).toBe(1);
  });
});

describe("S2: a handle is valid only for the snapshot taken before the last input", () => {
  it("refuses an old press handle once an input has been made", async () => {
    const { sim, surface } = rig(productSim());
    const add = await look(surface, ADD);
    const old = add.handleOf(0);
    await surface.press(old);
    await expect(surface.press(old)).rejects.toThrow("stale handle");
    expect(sim.pressCount()).toBe(1);
  });

  it("lets the field of the last fill go on, and refuses its handle once another input was made", async () => {
    const { sim, surface } = rig(new FocusingSim(fieldGraph()));
    const field = (await look(surface, FIELD)).handleOf(0);
    await surface.fill(field, "0512345678");
    // The field the last fill started may be cleared and left with its own handle (the lock of the Android surface).
    await surface.clear(field);
    // Another input (a press on the button) ends the lock: the old field handle is stale for every operation.
    const next = (await look(surface, CONTINUE)).handleOf(0);
    await surface.press(next);
    await expect(surface.fill(field, "0512345678")).rejects.toThrow("stale handle");
    await expect(surface.clear(field)).rejects.toThrow("stale handle");
    await expect(surface.leaveField(field)).rejects.toThrow("stale handle");
    // `photo` never throws: a stale handle gives no picture, as on Android.
    expect(await surface.photo(field, fakeSaver().saver)).toBeNull();
    expect(sim.count("typeDigits")).toBe(1);
  });
});

describe("S3: only the app's own elements are candidates", () => {
  it("finds the element on its own screen and nothing once the screen has moved on", async () => {
    const { surface } = rig(productSim());
    const add = await look(surface, ADD);
    expect(add.items).toHaveLength(1);
    await surface.press(add.handleOf(0));
    const onCart = await surface.candidates(mapped(ADD));
    expect(onCart).toMatchObject({ state: "ok", items: [] });
  });
});

describe("S4: a link met by a system window", () => {
  it("is a wall, not a failed open: the helper refuses the link while an alert shows, and the guard reads the wall", async () => {
    const sim = productSim();
    sim.modalAt(0);
    const { surface } = rig(sim);
    expect(await surface.open("meyardemo://cart")).toBe("opened");
    const reading = await surface.checkSafety();
    expect(reading.wall).toBe("system");
    expect(sim.currentScreen()).toBe("product");
  });

  it("is still a failed open when nothing is in front and the link leads nowhere", async () => {
    const { surface } = rig(productSim());
    expect(await surface.open("meyardemo://nowhere")).toBe("failed");
  });
});

describe("S4: checkSafety after a step", () => {
  it("reads a system modal as a system wall, with no departure and no payment", async () => {
    const sim = productSim();
    sim.modalAt(0);
    const { surface } = rig(sim);
    const reading = await surface.checkSafety();
    expect(reading.wall).toBe("system");
    expect(reading.departure).toBeNull();
    expect(reading.payment.paymentControls).toBe(false);
    expect(surface.phaseController.current).toBe("browse");
  });

  it("latches the payment phase for a system modal from the checkout phase on", async () => {
    const sim = productSim();
    sim.modalAt(0);
    const phase = new PhaseController();
    phase.advanceTo("checkout");
    const { surface } = rig(sim, { phaseController: phase });
    const reading = await surface.checkSafety();
    expect(reading.wall).toBe("system");
    expect(surface.phaseController.current).toBe("payment-latched");
  });

  it("records a departure the app left by itself, and brings the app back with activate", async () => {
    const sim = productSim();
    sim.departAt(0, { crashed: false });
    const { surface } = rig(sim);
    const reading = await surface.checkSafety();
    expect(reading.departure).toEqual({ package: FAKE_APP, crashed: false });
    expect(reading.wall).toBeNull();
    expect(surface.departures).toEqual([{ package: FAKE_APP, crashed: false }]);
    expect(sim.count("activate")).toBe(1);
    expect(sim.count("launchApp")).toBe(0);
  });

  it("records a crash, and brings the app back with activate", async () => {
    const sim = productSim();
    sim.departAt(0, { crashed: true });
    const { surface } = rig(sim);
    const reading = await surface.checkSafety();
    expect(reading.departure).toEqual({ package: FAKE_APP, crashed: true });
    expect(surface.departures).toEqual([{ package: FAKE_APP, crashed: true }]);
    expect(sim.count("activate")).toBe(1);
  });
});

describe("S5: a read taken while the screen changes is not used", () => {
  it("takes the candidates from a reading that agrees with the one after it", async () => {
    const sim = new ShiftingSim((read) => (read === 1 ? "add_moving" : "add_to_cart"));
    const { surface } = rig(sim);
    const found = await look(surface, ADD);
    expect(found.items).toHaveLength(1);
    // The first reading is not used; the second and third agree, and the third is the one that settles.
    expect(sim.count("snapshot")).toBe(3);
  });

  it("reports not_settled for an element that never holds still, and reads the rest of the screen", async () => {
    // Only the button changes: the screen is read apart from it (android/moving.ts), and the button is not measured.
    const sim = new ShiftingSim((read) => `add_${read}`);
    const { surface } = rig(sim);
    expect((await surface.candidates(mapped(ADD))).state).toBe("not_settled");
    expect(await surface.settle()).toBe("settled");
    expect(sim.pressCount()).toBe(0);
  });
});

describe("S6: close is safe to repeat and never stops the helper or the app", () => {
  it("closes twice, reports the environment it was given, and leaves the helper and the app alone", async () => {
    const environment = { "ios.version": "26.0" };
    const sim = productSim();
    const { surface } = rig(sim, { environment });
    await surface.close();
    await surface.close();
    expect(await surface.environment()).toEqual(environment);
    expect(sim.count("helperStop")).toBe(0);
    expect(sim.count("stopApp")).toBe(0);
  });
});

describe("S8: Enter is never sent", () => {
  it("throws for enter, and sends no key and no digits", async () => {
    const sim = new FocusingSim(fieldGraph());
    const { surface } = rig(sim);
    const field = (await look(surface, FIELD)).handleOf(0);
    const before = sim.calls.length;
    await expect(surface.enter(field)).rejects.toThrow("Enter is never sent to a device");
    expect(sim.count("typeDigits")).toBe(0);
    expect(sim.calls.length).toBe(before);
    expect(sim.pressCount()).toBe(0);
  });
});

describe("S9: the guard runs before anything else after an open", () => {
  it("runs the guard straight after the link is opened, before any read or press", async () => {
    const sim = new FakeSim(productWithLink());
    const { surface } = rig(sim);
    const before = sim.calls.length;
    expect(await surface.open("meyardemo://cart")).toBe("opened");
    const operations = sim.calls.slice(before).map((call) => call.operation);
    expect(operations[0]).toBe("openLink");
    expect(operations[1]).toBe("state");
    expect(operations).not.toContain("tap");
    expect(sim.pressCount()).toBe(0);
  });

  it("refuses a link whose scheme is not declared, and no call is accepted by the Simulator", async () => {
    const sim = productSim();
    const { surface } = rig(sim);
    expect(await surface.open("https://example.com")).toBe("refused");
    expect(sim.calls.filter((call) => call.outcome === "accepted")).toEqual([]);
  });

  it("records a departure the guard finds after an open, and brings the app back", async () => {
    const sim = new FakeSim(productWithLink());
    sim.departAt(0, { crashed: false });
    const { surface } = rig(sim);
    expect(await surface.open("meyardemo://cart")).toBe("opened");
    expect(surface.departures).toEqual([{ package: FAKE_APP, crashed: false }]);
    expect(sim.count("activate")).toBe(1);
  });
});

describe("S10: no request names another application", () => {
  it("sends no bundle identifier other than the configured app's, and asks for no other app's information", async () => {
    const sim = productSim();
    const { surface } = rig(sim);
    await surface.begin();
    const add = await look(surface, ADD);
    await surface.press(add.handleOf(0));
    await surface.checkSafety();
    await surface.close();
    expect(sim.count("appInfo")).toBe(0);
    expect(sim.count("launchApp")).toBe(0);
    expect(sim.count("stopApp")).toBe(0);
    const identifiers = sim.calls
      .flatMap((call) => call.args)
      .filter(
        (arg): arg is string => typeof arg === "string" && /^[a-z][\w-]*(\.[\w-]+)+$/iu.test(arg),
      );
    expect(identifiers).toEqual([]);
  });
});

describe("S11: the surface makes only the Sim's own operations, and the helper and app lifecycle only as the rules allow", () => {
  it("makes no helper call, no app stop or launch, and opens a link only in open", async () => {
    const sim = new FakeSim(productWithLink());
    const { surface } = rig(sim);
    expect(await surface.open("meyardemo://cart")).toBe("opened");
    await surface.candidates(mapped({ id: "order_summary" }));
    await surface.checkSafety();
    await surface.screenPicture(fakeSaver().saver);
    await surface.settle();
    await surface.outline();
    await surface.environment();
    await surface.close();
    expect(sim.count("openLink")).toBe(1);
    for (const name of [
      "helperBuild",
      "helperStart",
      "helperStop",
      "stopApp",
      "launchApp",
    ] as const) {
      expect(sim.count(name)).toBe(0);
    }
    for (const call of sim.calls) {
      expect(IOS_OPERATIONS).toContain(call.operation);
    }
  });
});

describe("S12: a tap is refused, not taken, when the element at the point is another one", () => {
  it("throws StaleElementError for a moved element, and presses nothing", async () => {
    const sim = productSim();
    const { surface } = rig(sim);
    const add = await look(surface, ADD);
    // The element is drawn 200 points lower once the next snapshot is served, so the old point is now empty.
    sim.moveElementAfterSnapshot("add_to_cart", 0, 200);
    await sim.snapshot();
    await expect(surface.press(add.handleOf(0))).rejects.toBeInstanceOf(StaleElementError);
    expect(sim.pressCount()).toBe(0);
    expect(sim.count("tap")).toBe(1);
    expect(sim.currentScreen()).toBe("product");
  });

  it("names the error StaleElementError", () => {
    const error = new StaleElementError(
      "the element at the point is not the one that was approved",
    );
    expect(error.name).toBe("StaleElementError");
    expect(error).toBeInstanceOf(Error);
  });
});

describe("the guard before a press", () => {
  it("refuses a press while a system alert is in front, before any tap", async () => {
    const sim = productSim();
    const { surface } = rig(sim);
    const add = await look(surface, ADD);
    sim.modalAt(0);
    await expect(surface.press(add.handleOf(0))).rejects.toThrow("the app is not in front");
    expect(sim.pressCount()).toBe(0);
    expect(sim.count("tap")).toBe(0);
  });
});

describe("fill", () => {
  it("taps the field, sends the digits once, and sends nothing else", async () => {
    const sim = new FocusingSim(fieldGraph());
    const { surface } = rig(sim);
    const field = (await look(surface, FIELD)).handleOf(0);
    await surface.fill(field, "0512345678");
    expect(sim.count("tap")).toBe(1);
    expect(sim.count("typeDigits")).toBe(1);
    expect(sim.calls.find((call) => call.operation === "typeDigits")?.args).toEqual(["0512345678"]);
  });

  it("refuses letters before any request is made", async () => {
    const sim = new FocusingSim(fieldGraph());
    const { surface } = rig(sim);
    const field = (await look(surface, FIELD)).handleOf(0);
    const before = sim.calls.length;
    await expect(surface.fill(field, "0512ab")).rejects.toThrow();
    expect(sim.calls.length).toBe(before);
    expect(sim.count("typeDigits")).toBe(0);
  });

  it("refuses to type into a secure field, and taps nothing", async () => {
    const sim = new FocusingSim(
      screenGraph([
        element(
          1,
          "secureTextField",
          "pin",
          "PIN",
          { x: 24, y: 300, width: 342, height: 44 },
          {
            secure: true,
          },
        ),
      ]),
    );
    const { surface } = rig(sim);
    const pin = (await look(surface, { id: "pin" })).handleOf(0);
    await expect(surface.fill(pin, "1234")).rejects.toThrow();
    expect(sim.count("tap")).toBe(0);
    expect(sim.count("typeDigits")).toBe(0);
  });
});

/** A checkout-like screen: a static text at `titleY`, the phone field at y = 300 and a continue button below it. */
function leaveGraph(
  extra: readonly HelperElement[],
  titleLabel = "Delivery details",
  titleY = 100,
): IosGraph {
  return screenGraph([
    element(1, "staticText", "title", titleLabel, { x: 24, y: titleY, width: 342, height: 30 }),
    element(2, "textField", "field_mobile", "Mobile", { x: 24, y: 300, width: 342, height: 44 }),
    element(3, "button", "btn_continue", "Continue", { x: 24, y: 760, width: 342, height: 44 }),
    ...extra,
  ]);
}

describe("leaveField", () => {
  async function leave(sim: FocusingSim) {
    const { surface } = rig(sim);
    const field = (await look(surface, FIELD)).handleOf(0);
    await surface.fill(field, "0512345678");
    await surface.leaveField(field);
    return sim;
  }

  it("taps the static text above the field, naming it, and sends no key", async () => {
    const sim = await leave(new FocusingSim(leaveGraph([])));
    const calls = sim.calls.filter((call) => call.operation === "leaveField");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args).toEqual([
      195,
      115,
      { type: "staticText", identifier: "title", label: "Delivery details" },
    ]);
    // The only other tap is the one that gave the field the focus; nothing pressed a button.
    expect(sim.count("tap")).toBe(1);
    expect(sim.count("typeDigits")).toBe(1);
  });

  it("is done again after the field is cleared: the press that refocused it brought the keyboard back", async () => {
    const sim = new FocusingSim(leaveGraph([]));
    const { surface } = rig(sim);
    const field = (await look(surface, FIELD)).handleOf(0);
    await surface.fill(field, "0512345678");
    await surface.leaveField(field);
    await surface.clear(field);
    const order = sim.calls
      .map((call) => call.operation)
      .filter((operation) => ["typeDigits", "leaveField", "clearField"].includes(operation));
    expect(order).toEqual(["typeDigits", "leaveField", "clearField", "leaveField"]);
  });

  it.each([
    ["an English order word", "Place order"],
    ["an Arabic order word", "اطلب الآن"],
    ["a payment word", "Pay now"],
  ])("never taps a static text with %s in it", async (_name, label) => {
    const sim = await leave(new FocusingSim(leaveGraph([], label)));
    expect(sim.count("leaveField")).toBe(0);
    // The two presses are the fill's own: the tap that took the focus and the digits.
    expect(sim.pressCount()).toBe(2);
  });

  it("takes the next static text when the first one is refused", async () => {
    const sim = await leave(
      new FocusingSim(
        leaveGraph(
          [
            element(4, "staticText", "subtitle", "Where should it go", {
              x: 24,
              y: 150,
              width: 342,
              height: 30,
            }),
          ],
          "Place order",
        ),
      ),
    );
    const calls = sim.calls.filter((call) => call.operation === "leaveField");
    expect(calls.map((call) => (call.args[2] as ExpectedElement).identifier)).toEqual(["subtitle"]);
  });

  it("never taps a text that a bar lies over, and takes the next one (the page scrolled up under the navigation bar)", async () => {
    const sim = await leave(
      new FocusingSim(
        leaveGraph([
          // The title (centre 195, 115) is under this bar; the subtitle is clear of it.
          element(4, "other", "nav_bar", "", { x: 0, y: 90, width: 390, height: 60 }),
          element(5, "staticText", "subtitle", "Where should it go", {
            x: 24,
            y: 200,
            width: 342,
            height: 30,
          }),
        ]),
      ),
    );
    const calls = sim.calls.filter((call) => call.operation === "leaveField");
    expect(calls.map((call) => (call.args[2] as ExpectedElement).identifier)).toEqual(["subtitle"]);
  });

  it("knows an element under a bar, and not one in a container or beside another", () => {
    const screen = { width: 402, height: 874, scale: 3 };
    const none = { parent: null };
    const bar = element(0, "other", "bar", "", { x: 0, y: 62, width: 402, height: 54 }, none);
    const holder = element(
      1,
      "other",
      "holder",
      "",
      { x: 0, y: 40, width: 402, height: 100 },
      none,
    );
    const text = element(
      2,
      "staticText",
      "title",
      "Title",
      { x: 288, y: 62, width: 98, height: 28 },
      { parent: 1 },
    );
    const beside = element(
      3,
      "staticText",
      "beside",
      "Beside",
      { x: 16, y: 62, width: 68, height: 28 },
      none,
    );
    const page = element(4, "other", "page", "", { x: 0, y: 0, width: 402, height: 874 }, none);
    // A bar that is not the text's parent covers it; the element that holds the text, one that fills the display and
    // one beside it do not.
    expect(coveredByOther([bar, holder, text], text, screen)).toBe(true);
    expect(coveredByOther([holder, text], text, screen)).toBe(false);
    expect(coveredByOther([page, holder, text], text, screen)).toBe(false);
    expect(coveredByOther([holder, text, beside], text, screen)).toBe(false);
  });

  it("never taps a static text below the field", async () => {
    const below = await leave(new FocusingSim(leaveGraph([], "Delivery details", 500)));
    expect(below.count("leaveField")).toBe(0);
  });

  it("knows a static text inside a button, a link or a cell from one on its own", () => {
    const button = element(1, "button", "details", "Details", {
      x: 0,
      y: 0,
      width: 10,
      height: 10,
    });
    const inner = element(
      2,
      "staticText",
      "label",
      "Details",
      { x: 0, y: 0, width: 5, height: 5 },
      { parent: 1 },
    );
    const cellInner = element(
      4,
      "staticText",
      "row",
      "Row",
      { x: 0, y: 0, width: 5, height: 5 },
      { parent: 3 },
    );
    const cell = element(3, "cell", "cell", "", { x: 0, y: 0, width: 10, height: 10 });
    const loose = element(5, "staticText", "loose", "Loose", { x: 0, y: 0, width: 5, height: 5 });
    const all = [
      element(0, "application", "", "", { x: 0, y: 0, width: 1, height: 1 }, { parent: null }),
      button,
      inner,
      cell,
      cellInner,
      loose,
    ];
    expect(tappableAround(all, inner)).toBe(true);
    expect(tappableAround(all, cellInner)).toBe(true);
    expect(tappableAround(all, loose)).toBe(false);
  });

  it("presses nothing and says the element changed when the text moved after it was read (S12)", async () => {
    const sim = new FocusingSim(leaveGraph([]));
    const { surface } = rig(sim);
    const field = (await look(surface, FIELD)).handleOf(0);
    await surface.fill(field, "0512345678");
    sim.moveElementBeforeNextTap("title", 0, 200);
    await expect(surface.leaveField(field)).rejects.toBeInstanceOf(StaleElementError);
    // Only the fill's own two presses: the leave was refused and nothing moved the app on.
    expect(sim.pressCount()).toBe(2);
  });
});

describe("pressPoint", () => {
  it("reports the centre of the element as fractions of the screen, from 0 to 1", async () => {
    const { surface } = rig(productSim());
    const add = await look(surface, ADD);
    const point = await surface.pressPoint(add.handleOf(0));
    expect(point).toEqual({ x: 0.5, y: 0.737 });
    expect(point?.x).toBeGreaterThanOrEqual(0);
    expect(point?.y).toBeLessThanOrEqual(1);
  });
});

describe("candidates scroll", () => {
  it("swipes at most scrollLimit times on a scroll view that holds no match", async () => {
    const sim = new FakeSim(
      screenGraph([
        element(1, "scrollView", "list", "List", { x: 0, y: 0, width: 390, height: 844 }),
      ]),
    );
    const { surface } = rig(sim, { scrollLimit: 2 });
    const result = await surface.candidates(mapped({ id: "missing_row" }));
    expect(result).toMatchObject({ state: "ok", items: [] });
    expect(sim.count("swipe")).toBeLessThanOrEqual(2);
  });
});

describe("photo and screenPicture", () => {
  it("saves the element outlined on a picture of the display's size", async () => {
    const sim = new FakeSim(
      screenGraph(
        [element(1, "button", "tiny_button", "Tiny", { x: 10, y: 20, width: 40, height: 40 })],
        { width: 100, height: 200, scale: 1, picture: blankPng(100, 200) },
      ),
    );
    const { surface } = rig(sim);
    const button = await look(surface, { id: "tiny_button" });
    const { saver, saved } = fakeSaver();
    expect(await surface.photo(button.handleOf(0), saver)).toBe("/evidence/shot.png");
    expect(saved).toHaveLength(1);
    const image = PNG.sync.read(Buffer.from(saved[0] ?? new Uint8Array()));
    expect([image.width, image.height]).toEqual([100, 200]);
    const at = (x: number, y: number) => (y * image.width + x) * 4;
    // Just outside the element (its left edge is at x = 10): the outline colour.
    expect(Array.from(image.data.slice(at(7, 20), at(7, 20) + 3))).toEqual([214, 0, 28]);
  });

  it("returns null when the picture is not the size of the display", async () => {
    class WrongSizeSim extends FakeSim {
      override async screenshot(): Promise<Uint8Array> {
        return new Uint8Array(PNG.sync.write(new PNG({ width: 10, height: 10 })));
      }
    }
    const { surface } = rig(new WrongSizeSim(productGraph()));
    const add = await look(surface, ADD);
    expect(await surface.photo(add.handleOf(0), fakeSaver().saver)).toBeNull();
  });

  it("saves the plain picture of the screen", async () => {
    const sim = productSim();
    const { surface } = rig(sim);
    const { saver, saved } = fakeSaver();
    expect(await surface.screenPicture(saver)).toBe("/evidence/shot.png");
    expect(saved).toHaveLength(1);
    expect(Array.from((saved[0] ?? new Uint8Array()).slice(0, 8))).toEqual(PNG_SIGNATURE);
  });
});

describe("begin", () => {
  it("runs the guard once and presses nothing", async () => {
    const sim = productSim();
    const { surface } = rig(sim);
    await surface.begin();
    expect(sim.count("state")).toBe(1);
    expect(sim.pressCount()).toBe(0);
  });
});
