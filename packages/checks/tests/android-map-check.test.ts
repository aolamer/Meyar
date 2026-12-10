import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Clock } from "../src/android/screen.js";
import { AndroidSurface } from "../src/android/session.js";
import type { ScreenshotSaver } from "../src/browser/screenshot.js";
import { checkPageElements, type ElementCheck } from "../src/map/check.js";
import { loadMap } from "../src/map/load.js";
import { loadPack } from "../src/pack/load.js";
import { androidMapView } from "../src/run/android.js";
import { createFakeDevice, expectNoDisallowedCalls, type FakeDevice } from "./support/fake-adb.js";
import { loadGraph } from "./support/screens.js";

const APP = "dev.meyar.demo.store";
const OUTLINE = path.join(import.meta.dirname, "fixtures", "android", "outline");
const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const PNG_SIGNATURE = "89504e470d0a1a0a";

/** The map of the fixture: an Android part with one entry of each kind the check must tell apart. */
const map = androidMapView(loadMap(path.join(OUTLINE, "meyar.map.json")));
const pack = loadPack(REAL_PACK);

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

/** The Android surface on the fixture's checkout screen, opened by its deep link. */
async function atCheckout(): Promise<{ device: FakeDevice; surface: AndroidSurface }> {
  const device = createFakeDevice(loadGraph(OUTLINE));
  const surface = new AndroidSurface({
    adb: device.adb,
    app: APP,
    clock: fakeClock(),
    wait: () => Promise.resolve(),
  });
  expect(await surface.open("meyardemo://checkout")).toBe("opened");
  return { device, surface };
}

function byElement(checks: readonly ElementCheck[], element: string): ElementCheck {
  const check = checks.find((item) => item.element === element);
  if (check === undefined) throw new Error(`no check for ${element}`);
  return check;
}

describe("the map check on an Android screen", () => {
  it("gives each entry that is found the status ok and a saved photo", async () => {
    const { device, surface } = await atCheckout();
    const { saver, saved } = fakeSaver();
    const checks = await checkPageElements(surface, "checkout", map, pack, saver);

    for (const element of ["checkout.total", "checkout.vat", "checkout.mobile"]) {
      expect(byElement(checks, element).status).toBe("ok");
    }
    expect(byElement(checks, "checkout.total").value).toBe(51.75);
    expect(byElement(checks, "checkout.vat").value).toBe(6.75);
    expect(byElement(checks, "checkout.mobile").value).toBeNull();

    const photos = ["checkout.total", "checkout.vat", "checkout.mobile"].map(
      (element) => byElement(checks, element).screenshot,
    );
    expect(photos).toEqual(["evidence/1.png", "evidence/2.png", "evidence/3.png"]);
    expect(saved).toHaveLength(3);
    for (const bytes of saved) {
      expect(Buffer.from(bytes).subarray(0, 8).toString("hex")).toBe(PNG_SIGNATURE);
    }
    expectNoDisallowedCalls(device);
  });

  it("marks an entry whose find matches nothing as stale: element_not_found", async () => {
    const { surface } = await atCheckout();
    const { saver } = fakeSaver();
    const check = byElement(
      await checkPageElements(surface, "checkout", map, pack, saver),
      "payments.mada",
    );
    expect(check).toMatchObject({ status: "stale", why: "element_not_found", screenshot: null });
  });

  it("marks an entry whose find matches several nodes as stale: element_ambiguous", async () => {
    const { surface } = await atCheckout();
    const { saver } = fakeSaver();
    const check = byElement(
      await checkPageElements(surface, "checkout", map, pack, saver),
      "checkout.shipping",
    );
    expect(check).toMatchObject({ status: "stale", why: "element_ambiguous", screenshot: null });
  });

  it("marks a field entry whose find points at a button as stale", async () => {
    const { surface } = await atCheckout();
    const { saver } = fakeSaver();
    const check = byElement(
      await checkPageElements(surface, "checkout", map, pack, saver),
      "checkout.city",
    );
    expect(check.status).toBe("stale");
    expect(check.why).toBe("guard_failed");
    expect(check.screenshot).toBeNull();
  });

  it("reports an element confirmed absent as absent", async () => {
    const { device, surface } = await atCheckout();
    const { saver } = fakeSaver();
    const check = byElement(
      await checkPageElements(surface, "checkout", map, pack, saver),
      "checkout.fees",
    );
    expect(check).toMatchObject({ status: "absent", why: null, screenshot: null });
    expectNoDisallowedCalls(device);
  });
});
