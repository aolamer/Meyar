import path from "node:path";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import type { Clock } from "../src/android/screen.js";
import type { ScreenshotSaver } from "../src/browser/screenshot.js";
import { IosSurface } from "../src/ios/session.js";
import { checkPageElements, type ElementCheck } from "../src/map/check.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { type LoadedPack, loadPack } from "../src/pack/load.js";
import { iosMapView } from "../src/run/ios.js";
import type { FoundMapElement, Handle } from "../src/surface/surface.js";
import { FAKE_APP, FakeSim } from "./support/fake-sim.js";
import { IOS_FIXTURES, loadIosGraph } from "./support/ios-screens.js";

const MAP_FOLDER = path.join(IOS_FIXTURES, "map");
const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const PNG_SIGNATURE = "89504e470d0a1a0a";

/** The map of the fixture, as an iOS run reads it: the ios part, in the shape the shared check reads. */
const map: MeyarMap = iosMapView(loadMap(path.join(MAP_FOLDER, "meyar.map.json")));
const pack: LoadedPack = loadPack(REAL_PACK);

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

/** A saver that keeps the bytes and names each photo evidence/<n>.png. */
function fakeSaver(): { saver: ScreenshotSaver; saved: Uint8Array[] } {
  const saved: Uint8Array[] = [];
  const saver = {
    saveBytes: (bytes: Uint8Array) => {
      saved.push(bytes);
      return Promise.resolve(`evidence/${saved.length}.png`);
    },
  } as unknown as ScreenshotSaver;
  return { saver, saved };
}

function mapped(find: { id: string } | { role: string; name: string }): FoundMapElement {
  return { find } as unknown as FoundMapElement;
}

/** The surface on the checkout, reached as a shopper reaches it: the product link, add to cart, the cart, checkout. */
async function atCheckout(): Promise<{ sim: FakeSim; surface: IosSurface }> {
  const sim = new FakeSim(loadIosGraph(MAP_FOLDER));
  const surface = new IosSurface({
    sim,
    app: FAKE_APP,
    clock: fakeClock(),
    wait: () => Promise.resolve(),
  });
  expect(await surface.open("meyardemo://product/dates-sukkari")).toBe("opened");
  const add = await surface.candidates(mapped({ id: "add_to_cart" }));
  if (add.state !== "ok") throw new Error("no add to cart");
  await surface.press(add.handleOf(0) as Handle);
  const cart = await surface.candidates(mapped({ role: "button", name: "إتمام الشراء" }));
  if (cart.state !== "ok") throw new Error("no checkout button");
  await surface.press(cart.handleOf(0) as Handle);
  return { sim, surface };
}

function byElement(checks: readonly ElementCheck[], element: string): ElementCheck {
  const check = checks.find((item) => item.element === element);
  if (check === undefined) throw new Error(`no check for ${element}`);
  return check;
}

describe("the map check on an iOS screen", () => {
  it("gives an entry that is found the status ok, with its value and a saved photo", async () => {
    const { sim, surface } = await atCheckout();
    const { saver, saved } = fakeSaver();
    const checks = await checkPageElements(surface, "checkout", map, pack, saver);
    const total = byElement(checks, "checkout.total");
    expect(total).toMatchObject({ status: "ok", value: 51.75, screenshot: "evidence/1.png" });
    expect(saved).toHaveLength(1);
    expect(
      Buffer.from(saved[0] ?? new Uint8Array())
        .subarray(0, 8)
        .toString("hex"),
    ).toBe(PNG_SIGNATURE);
    // The photo is on the display's size, as the fake's picture is: 390 by 844 points at scale 3.
    const image = PNG.sync.read(Buffer.from(saved[0] ?? new Uint8Array()));
    expect([image.width, image.height]).toEqual([1170, 2532]);
    // Reading the map sends no input beyond the steps that reached the checkout.
    expect(sim.pressCount()).toBe(2);
  });

  it("lists an entry whose find matches nothing as stale: element_not_found, with no photo", async () => {
    const { surface } = await atCheckout();
    const { saver } = fakeSaver();
    const checks = await checkPageElements(surface, "checkout", map, pack, saver);
    expect(byElement(checks, "checkout.vat")).toMatchObject({
      status: "stale",
      why: "element_not_found",
      screenshot: null,
    });
  });

  it("lists an entry whose find matches several nodes as stale: element_ambiguous", async () => {
    const { surface } = await atCheckout();
    const { saver } = fakeSaver();
    const checks = await checkPageElements(surface, "checkout", map, pack, saver);
    expect(byElement(checks, "checkout.shipping")).toMatchObject({
      status: "stale",
      why: "element_ambiguous",
      screenshot: null,
    });
  });

  it("lists an entry that finds the wrong kind of thing as stale: guard_failed", async () => {
    const { surface } = await atCheckout();
    const { saver } = fakeSaver();
    const checks = await checkPageElements(surface, "checkout", map, pack, saver);
    // The payment entry points at the total: its label is not the one a payment method carries.
    expect(byElement(checks, "payments.mada")).toMatchObject({
      status: "stale",
      why: "guard_failed",
      screenshot: null,
    });
  });

  it("reports an entry confirmed absent as absent, and reads nothing for it", async () => {
    const { sim, surface } = await atCheckout();
    const { saver } = fakeSaver();
    const before = sim.calls.length;
    const checks = await checkPageElements(surface, "checkout", map, pack, saver);
    expect(byElement(checks, "checkout.fees")).toMatchObject({
      status: "absent",
      why: null,
      screenshot: null,
    });
    // The absent entry is skipped, and the other entries of the page only read: no press in the check.
    expect(sim.calls.slice(before).filter((call) => call.operation === "tap")).toEqual([]);
  });

  it("checks the entries of the page it is given only", async () => {
    const { surface } = await atCheckout();
    const { saver } = fakeSaver();
    const checks = await checkPageElements(surface, "checkout", map, pack, saver);
    expect(checks.every((check) => check.page === "checkout")).toBe(true);
    expect(checks.map((check) => check.element)).not.toContain("cart.checkout");
  });
});
