import path from "node:path";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import type { Clock } from "../src/android/screen.js";
import { AndroidSurface } from "../src/android/session.js";
import { AdbError } from "../src/android/types.js";
import type { ScreenshotSaver } from "../src/browser/screenshot.js";
import type { AndroidFind } from "../src/map/schema.js";
import { PhaseController } from "../src/safety/phases.js";
import type { FoundMapElement, Handle } from "../src/surface/surface.js";
import { createFakeDevice, expectNoDisallowedCalls, type FakeDevice } from "./support/fake-adb.js";
import { type Graph, loadGraph } from "./support/screens.js";

const APP = "dev.meyar.demo.store";
const LAUNCHER = "com.google.android.apps.nexuslauncher";
const MINI = path.join(import.meta.dirname, "fixtures", "android", "mini");
const SURFACE = path.join(import.meta.dirname, "fixtures", "android", "surface");
const mini = loadGraph(MINI);
const surfaceGraph = loadGraph(SURFACE);

const FIELD: AndroidFind = { id: "field_mobile" };
const ERROR: AndroidFind = { id: "field_mobile_error" };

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
  graph: Graph,
  options: {
    readonly restartLink?: string | null;
    readonly phaseController?: PhaseController;
    readonly environment?: Readonly<Record<string, string>> | null;
  } = {},
) {
  const device: FakeDevice = createFakeDevice(graph);
  const waits: number[] = [];
  const surface = new AndroidSurface({
    adb: device.adb,
    app: APP,
    clock: fakeClock(),
    wait: (ms: number) => {
      waits.push(ms);
      return Promise.resolve();
    },
    ...options,
  });
  return { device, surface, waits };
}

/** The candidates of a find, which must be ok. */
async function look(surface: AndroidSurface, find: AndroidFind) {
  const result = await surface.candidates(mapped(find));
  if (result.state !== "ok") throw new Error(`candidates: ${result.state}`);
  return result;
}

function swipes(device: FakeDevice): number {
  return device.calls.filter((call) => call.includes("swipe")).length;
}

function backs(device: FakeDevice): number {
  return device.calls.filter((call) => call.includes("KEYCODE_BACK")).length;
}

/** A mini checkout with the phone field's handle, from the cart. */
async function atCheckout(graph: Graph = mini) {
  const r = rig(graph);
  await r.surface.open("meyardemo://cart");
  const button = await look(r.surface, { id: "btn_checkout" });
  await r.surface.press(button.handleOf(0));
  expect(await r.surface.settle()).toBe("settled");
  const field: Handle = (await look(r.surface, FIELD)).handleOf(0);
  return { ...r, field };
}

describe("the first journey on the mini graph", () => {
  it("opens the product link, reads the price, presses add to cart and finds the cart link", async () => {
    const { device, surface } = rig(mini);
    expect(await surface.open("meyardemo://product/dates")).toBe("opened");

    const price = await look(surface, { id: "product_price" });
    expect(price.items.map((item) => item.text)).toEqual(["45 ر.س"]);

    const add = await look(surface, { id: "add_to_cart" });
    expect(await surface.facts(add.handleOf(0))).toMatchObject({
      role: "button",
      name: "أضف إلى السلة",
    });
    await surface.press(add.handleOf(0));
    expect(device.screen()).toBe("product_added");
    expect(await surface.settle()).toBe("settled");

    const link = await look(surface, { id: "cart_link" });
    expect(link.items).toHaveLength(1);
    expect(link.items[0]?.visible).toBe(true);
    expectNoDisallowedCalls(device);
  });
});

describe("handles", () => {
  it("refuses a handle after the screen moved on, for press, facts and photo", async () => {
    const { device, surface } = rig(mini);
    await surface.open("meyardemo://product/dates");
    const add = await look(surface, { id: "add_to_cart" });
    const old = add.handleOf(0);
    await surface.press(old);
    await expect(surface.press(old)).rejects.toThrow("stale handle");
    expect(await surface.facts(old)).toBeNull();
    expect(await surface.photo(old, fakeSaver().saver)).toBeNull();
    expectNoDisallowedCalls(device);
  });

  it("refuses a handle from before an open", async () => {
    const { device, surface } = rig(mini);
    await surface.open("meyardemo://product/dates");
    const add = await look(surface, { id: "add_to_cart" });
    await surface.open("meyardemo://cart");
    await expect(surface.press(add.handleOf(0))).rejects.toThrow("stale handle");
    expectNoDisallowedCalls(device);
  });
});

describe("candidates", () => {
  it("returns only nodes of the app's package", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://other-field");
    const found = await look(surface, { id: "field_x" });
    expect(found.items).toHaveLength(1);
    expectNoDisallowedCalls(device);
  });

  it("scrolls to a node off the screen and stops once it is on the screen", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://list");
    const found = await look(surface, { id: "row_z" });
    expect(found.items[0]?.visible).toBe(true);
    expect(surface.lastScrolls).toBe(1);
    expect(swipes(device)).toBe(1);
    expectNoDisallowedCalls(device);
  });

  it("swipes inside the scrolling container, so a keyboard or a bar below it is never the start of the swipe", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://list");
    await look(surface, { id: "row_z" });
    const swipe = device.calls.find((call) => call.includes("swipe"));
    const numbers = (swipe ?? []).filter((part) => /^\d+$/u.test(part)).map(Number);
    // The list is [0,240][1080,2000]: 70% and 30% of its height, at its middle (the fifth number is the duration).
    expect(numbers.slice(0, 4)).toEqual([540, 1472, 540, 768]);
    expectNoDisallowedCalls(device);
  });

  it("scrolls at most four times", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://chain");
    const found = await look(surface, { id: "row_z" });
    expect(found.items).toEqual([]);
    expect(surface.lastScrolls).toBe(4);
    expect(swipes(device)).toBe(4);
    expectNoDisallowedCalls(device);
  });

  it("stops scrolling when a swipe does not change the screen", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://stuck");
    const found = await look(surface, { id: "row_z" });
    expect(found.items).toEqual([]);
    expect(surface.lastScrolls).toBe(1);
    expect(swipes(device)).toBe(1);
    expectNoDisallowedCalls(device);
  });

  it("swipes once more to a button cut off at the bottom of the display, whose label child is not in the dump", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://edge-cut");
    const found = await look(surface, { id: "btn_checkout" });
    expect(surface.lastScrolls).toBe(1);
    expect(swipes(device)).toBe(1);
    expect(await surface.facts(found.handleOf(0))).toMatchObject({
      role: "button",
      name: "إتمام الشراء",
    });
    expectNoDisallowedCalls(device);
  });

  it("does not swipe for a button at the bottom edge whose label is still in the dump", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://edge-text");
    const found = await look(surface, { id: "btn_checkout" });
    expect(found.items[0]?.visible).toBe(true);
    expect(surface.lastScrolls).toBe(0);
    expect(swipes(device)).toBe(0);
    expectNoDisallowedCalls(device);
  });

  it("swipes at most once more when the cut-off button does not move, and still returns it", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://edge-fixed");
    const found = await look(surface, { id: "btn_checkout" });
    expect(found.items).toHaveLength(1);
    expect(found.items[0]?.visible).toBe(true);
    expect(surface.lastScrolls).toBe(1);
    expect(swipes(device)).toBe(1);
    expectNoDisallowedCalls(device);
  });

  it("does not swipe a screen with no scrollable node", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://plain");
    const found = await look(surface, { id: "missing_row" });
    expect(found.items).toEqual([]);
    expect(surface.lastScrolls).toBe(0);
    expect(swipes(device)).toBe(0);
    expectNoDisallowedCalls(device);
  });

  it("reports not_settled for a screen that never settles", async () => {
    const { device, surface } = rig(surfaceGraph);
    expect(await surface.open("meyardemo://unstable")).toBe("opened");
    const result = await surface.candidates(mapped({ id: "unstable_button" }));
    expect(result.state).toBe("not_settled");
    expect(await surface.settle()).toBe("not_settled");
    expectNoDisallowedCalls(device);
  });
});

/** The same graph with one screen whose dumps never stop differing by one node: a banner that keeps turning over. */
function withMovingPart(graph: Graph, screen: string): Graph {
  const found = graph.screens[screen];
  if (found === undefined) throw new Error(`the graph has no screen "${screen}"`);
  return {
    ...graph,
    screens: { ...graph.screens, [screen]: { ...found, unstableDumps: 100_000, churn: "part" } },
  };
}

describe("a screen with a part that keeps changing", () => {
  const partly = withMovingPart(surfaceGraph, "unstable");

  it("is read apart from that part: an element that holds still is found, pressed, and the screen is settled", async () => {
    const { device, surface } = rig(partly);
    expect(await surface.open("meyardemo://unstable")).toBe("opened");
    const found = await look(surface, { id: "unstable_button" });
    expect(found.items).toMatchObject([{ visible: true }]);
    expect(await surface.settle()).toBe("settled");
    await surface.press(found.handleOf(0));
    expect(device.calls.filter((call) => call.includes("tap"))).toHaveLength(1);
    expectNoDisallowedCalls(device);
  });

  it("does not call an element absent, because it may be on the part that keeps changing", async () => {
    const { surface } = rig(partly);
    await surface.open("meyardemo://unstable");
    const result = await surface.candidates(mapped({ id: "not_there" }));
    expect(result.state).toBe("not_settled");
  });

  it("says the screen is not settled when most of it changes (the fixture of a screen still drawing)", async () => {
    const { surface } = rig(surfaceGraph);
    await surface.open("meyardemo://unstable");
    expect((await surface.candidates(mapped({ id: "unstable_button" }))).state).toBe("not_settled");
  });

  it("finds a message that is there, and does not say a message is missing when it cannot be told", async () => {
    // The screen the field is left to is the one with the moving part: the field was found before, on a still one.
    const checkout = mini.screens.checkout;
    if (checkout === undefined) throw new Error("the mini graph has no checkout screen");
    const leaving: Graph = {
      ...withMovingPart({ ...mini, screens: { ...mini.screens, after: checkout } }, "after"),
      transitions: mini.transitions.map((transition) =>
        transition.from === "checkout" && transition.to === "checkout"
          ? { ...transition, to: "after" }
          : transition,
      ),
    };

    const shown = await atCheckout(withMovingPart(mini, "checkout_phone_error"));
    await shown.surface.fill(shown.field, "0123456789");
    await shown.surface.leaveField(shown.field);
    expect(await shown.surface.rejects(shown.field, mapped(ERROR))).toBe(true);

    const hidden = await atCheckout(leaving);
    await hidden.surface.fill(hidden.field, "0512345678");
    await hidden.surface.leaveField(hidden.field);
    expect(await hidden.surface.rejects(hidden.field, mapped(ERROR))).toBeNull();
  });
});

describe("open", () => {
  it("refuses an address that is not a deep link, and sends nothing", async () => {
    const { device, surface } = rig(mini);
    expect(await surface.open("example.com/page")).toBe("refused");
    expect(await surface.open("javascript:alert(1)")).toBe("refused");
    expect(device.calls).toEqual([]);
  });

  it("reports a link that no screen answers as failed", async () => {
    const { device, surface } = rig(mini);
    expect(await surface.open("meyardemo://nowhere")).toBe("failed");
    expectNoDisallowedCalls(device);
  });
});

describe("the field sequence on the checkout of the mini graph", () => {
  it("fills a valid number, leaves the field, reads no error and clears it", async () => {
    const { device, surface, field } = await atCheckout();
    await surface.fill(field, "0512345678");
    expect(device.typed("field_mobile")).toBe("0512345678");
    await surface.leaveField(field);
    expect(await surface.rejects(field, mapped(ERROR))).toBe(false);
    await surface.clear(field);
    expect(device.typed("field_mobile")).toBe("");
    expect(device.screen()).toBe("checkout");
    expectNoDisallowedCalls(device);
  });

  it("does not tap a field that already has the focus, and replaces what it holds", async () => {
    const { device, surface, field } = await atCheckout();
    await surface.fill(field, "05");
    const taps = () => device.calls.filter((call) => call.includes("tap")).length;
    const before = taps();
    await surface.fill(field, "12");
    expect(taps()).toBe(before);
    expect(device.typed("field_mobile")).toBe("12");
    expectNoDisallowedCalls(device);
  });

  it("shows the store's error after a number it refuses is left", async () => {
    const { device, surface, field } = await atCheckout();
    await surface.fill(field, "0123456789");
    await surface.leaveField(field);
    expect(device.screen()).toBe("checkout_phone_error");
    expect(await surface.rejects(field, mapped(ERROR))).toBe(true);
    expectNoDisallowedCalls(device);
  });

  it("refuses the field handle before a fill, and after a press", async () => {
    const { device, surface, field } = await atCheckout();
    await expect(surface.leaveField(field)).rejects.toThrow("stale handle");
    await surface.fill(field, "0512345678");
    const again = await look(surface, FIELD);
    await surface.press(again.handleOf(0));
    await expect(surface.leaveField(field)).rejects.toThrow("stale handle");
    expectNoDisallowedCalls(device);
  });

  it("sends a value that is not digits to nothing: the sink refuses it", async () => {
    const { device, surface, field } = await atCheckout();
    await expect(surface.fill(field, "05 12")).rejects.toBeInstanceOf(AdbError);
    expect(device.calls.some((call) => call.includes("text"))).toBe(false);
    expect(device.typed("field_mobile")).toBe("");
    expectNoDisallowedCalls(device);
  });

  it("refuses to enter Enter in a field", async () => {
    const { device, surface, field } = await atCheckout();
    await expect(surface.enter(field)).rejects.toThrow("Enter is never sent to a device");
    expect(device.calls.some((call) => call.includes("keyevent"))).toBe(false);
    expectNoDisallowedCalls(device);
  });

  it("refuses to type into a password field", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://password");
    const pin = await look(surface, { id: "pin" });
    await expect(surface.fill(pin.handleOf(0), "1234")).rejects.toThrow("password");
    expectNoDisallowedCalls(device);
  });

  it("refuses to type into a field of another package", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://other-field");
    const field = await look(surface, { id: "field_x" });
    await expect(surface.fill(field.handleOf(0), "0512345678")).rejects.toThrow("not in the app");
    expectNoDisallowedCalls(device);
  });
});

describe("checkSafety", () => {
  it("reads a plain screen as nothing and keeps the phase", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://plain");
    expect(await surface.checkSafety()).toEqual({
      payment: { paymentControls: false, checkoutPage: false, findings: [] },
      wall: null,
      departure: null,
    });
    expect(surface.phaseController.current).toBe("browse");
    expectNoDisallowedCalls(device);
  });

  it("reads a card form as a payment control and latches the phase", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://payment");
    const reading = await surface.checkSafety();
    expect(reading.payment.paymentControls).toBe(true);
    expect(reading.payment.findings).toContain("card-field:label");
    expect(reading.wall).toBeNull();
    expect(surface.phaseController.current).toBe("payment-latched");
    expectNoDisallowedCalls(device);
  });

  it("reads a password field on the app's screen as a login wall", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://password");
    expect((await surface.checkSafety()).wall).toBe("login");
    expectNoDisallowedCalls(device);
  });

  it("looks at an unknown focus again after 700 ms before it believes it", async () => {
    const { device, surface, waits } = rig(surfaceGraph);
    await surface.open("meyardemo://plain");
    device.failNext("exit");
    const reading = await surface.checkSafety();
    expect(reading).toEqual({
      payment: { paymentControls: false, checkoutPage: false, findings: [] },
      wall: null,
      departure: null,
    });
    expect(waits).toEqual([700]);
    expectNoDisallowedCalls(device);
  });

  it("records a departure to Settings, presses Back three times and restarts by its link", async () => {
    const { device, surface } = rig(surfaceGraph, { restartLink: "meyardemo://plain" });
    await surface.open("meyardemo://settings");
    const reading = await surface.checkSafety();
    const departure = { package: "com.android.settings", crashed: false };
    expect(reading.departure).toEqual(departure);
    expect(reading.wall).toBeNull();
    expect(surface.departures).toEqual([departure]);
    expect(backs(device)).toBe(3);
    expect(device.screen()).toBe("plain");
    expectNoDisallowedCalls(device);
  });

  it("reads a crash as a crash, with no Back, and restarts by its link", async () => {
    const { device, surface } = rig(surfaceGraph, { restartLink: "meyardemo://plain" });
    expect(await surface.open("meyardemo://crash")).toBe("opened");
    const reading = await surface.checkSafety();
    expect(reading.departure).toEqual({ package: LAUNCHER, crashed: true });
    expect(backs(device)).toBe(0);
    expect(device.screen()).toBe("plain");
    expectNoDisallowedCalls(device);
  });

  it("reads a permission window as a system wall and presses nothing", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://permission");
    const reading = await surface.checkSafety();
    expect(reading).toEqual({
      payment: { paymentControls: false, checkoutPage: false, findings: [] },
      wall: "system",
      departure: null,
    });
    expect(device.calls.some((call) => call.includes("keyevent"))).toBe(false);
    expect(surface.departures).toEqual([]);
    expectNoDisallowedCalls(device);
  });

  it("latches the payment phase when a departure happens in the checkout phase", async () => {
    const phase = new PhaseController();
    phase.advanceTo("checkout");
    const { device, surface } = rig(surfaceGraph, {
      restartLink: "meyardemo://plain",
      phaseController: phase,
    });
    await surface.open("meyardemo://settings");
    const reading = await surface.checkSafety();
    expect(reading.payment.paymentControls).toBe(true);
    expect(reading.payment.findings).toEqual(["system-window"]);
    expect(reading.departure).not.toBeNull();
    expect(surface.phaseController.current).toBe("payment-latched");
    expectNoDisallowedCalls(device);
  });
});

describe("photo", () => {
  it("saves the element outlined in red and returns the path", async () => {
    const small: Graph = { ...surfaceGraph, display: { width: 100, height: 200 } };
    const { device, surface } = rig(small);
    await surface.open("meyardemo://small");
    const button = await look(surface, { id: "tiny_button" });
    const { saver, saved } = fakeSaver();
    expect(await surface.photo(button.handleOf(0), saver)).toBe("/evidence/shot.png");
    expect(saved).toHaveLength(1);
    const image = PNG.sync.read(Buffer.from(saved[0] ?? new Uint8Array()));
    expect([image.width, image.height]).toEqual([100, 200]);
    const at = (x: number, y: number) => (y * image.width + x) * 4;
    // Just outside the element (its left edge is at x = 10): the outline colour.
    expect(Array.from(image.data.slice(at(7, 20), at(7, 20) + 3))).toEqual([214, 0, 28]);
    // Inside the element: untouched.
    expect(image.data[at(20, 20)]).toBe(255);
    expectNoDisallowedCalls(device);
  });

  it("returns null when the screenshot fails", async () => {
    const small: Graph = { ...surfaceGraph, display: { width: 100, height: 200 } };
    const { device, surface } = rig(small);
    await surface.open("meyardemo://small");
    const button = await look(surface, { id: "tiny_button" });
    const { saver, saved } = fakeSaver();
    device.failNext("exit");
    expect(await surface.photo(button.handleOf(0), saver)).toBeNull();
    expect(saved).toEqual([]);
    expectNoDisallowedCalls(device);
  });

  it("returns null for a stale handle", async () => {
    const small: Graph = { ...surfaceGraph, display: { width: 100, height: 200 } };
    const { device, surface } = rig(small);
    await surface.open("meyardemo://small");
    const button = await look(surface, { id: "tiny_button" });
    await surface.open("meyardemo://plain");
    expect(await surface.photo(button.handleOf(0), fakeSaver().saver)).toBeNull();
    expectNoDisallowedCalls(device);
  });
});

describe("listIsPartial", () => {
  it("is true when one swipe shows more of the list, and the handle is then stale", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://list");
    const row = await look(surface, { id: "row_a" });
    expect(await surface.listIsPartial(row.handleOf(0))).toBe(true);
    expect(await surface.facts(row.handleOf(0))).toBeNull();
    expectNoDisallowedCalls(device);
  });

  it("is false when the list does not move, and the handles stay valid", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://stuck");
    const row = await look(surface, { id: "row_a" });
    expect(await surface.listIsPartial(row.handleOf(0))).toBe(false);
    expect(await surface.facts(row.handleOf(0))).not.toBeNull();
    expectNoDisallowedCalls(device);
  });

  it("is false without a swipe when the caller names every line and they end well inside the list", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://list");
    const row = await look(surface, { id: "row_a" });
    const before = device.calls.length;
    expect(await surface.listIsPartial(row.handleOf(0), [row.handleOf(0)])).toBe(false);
    expect(device.calls.slice(before).some((call) => call.includes("swipe"))).toBe(false);
    // The handles stay valid: nothing was sent to the device.
    expect(await surface.facts(row.handleOf(0))).not.toBeNull();
    expectNoDisallowedCalls(device);
  });

  it("is true when the lines run to the container's upper edge and a swipe down shows more: the list was scrolled", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://scrolled");
    const row = await look(surface, { id: "row_z" });
    expect(await surface.listIsPartial(row.handleOf(0), [row.handleOf(0)])).toBe(true);
    expect(swipes(device)).toBeGreaterThan(0);
    expectNoDisallowedCalls(device);
  });

  it("is false when the lines run close to the upper edge and a swipe down shows nothing more", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://stuck");
    const row = await look(surface, { id: "row_a" });
    expect(await surface.listIsPartial(row.handleOf(0), [row.handleOf(0)])).toBe(false);
    // Only the side that is not proven is swiped, once, and swiped back.
    expect(swipes(device)).toBe(2);
    expect(await surface.facts(row.handleOf(0))).not.toBeNull();
    expectNoDisallowedCalls(device);
  });

  it("is false for a node that is in no list", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://plain");
    const button = await look(surface, { id: "plain_button" });
    expect(await surface.listIsPartial(button.handleOf(0))).toBe(false);
    expectNoDisallowedCalls(device);
  });
});

describe("the rest of the surface", () => {
  it("closes safely twice, reports the environment it was given, and has no outline", async () => {
    const environment = { "ro.build.version.sdk": "36" };
    const { device, surface } = rig(mini, { environment });
    await surface.close();
    await surface.close();
    expect(await surface.environment()).toEqual(environment);
    expect(await surface.outline()).toEqual([]);
    expect(surface.platform).toBe("android");
    expect(surface.scope.allows(new URL("https://example.com/"))).toBe(false);
    expectNoDisallowedCalls(device);
  });
});
