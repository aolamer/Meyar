import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Clock } from "../src/android/screen.js";
import { AndroidSurface } from "../src/android/session.js";
import { ScreenshotSaver } from "../src/browser/screenshot.js";
import type { AndroidFind } from "../src/map/schema.js";
import type { FoundMapElement, Handle } from "../src/surface/surface.js";
import { createFakeDevice, expectNoDisallowedCalls, type FakeDevice } from "./support/fake-adb.js";
import { type Graph, loadGraph } from "./support/screens.js";

const APP = "dev.meyar.demo.store";
const SURFACE = path.join(import.meta.dirname, "fixtures", "android", "surface");
const surfaceGraph = loadGraph(SURFACE);
const PLAIN_XML = readFileSync(path.join(SURFACE, "plain.xml"), "utf8");
const INPUT_WORDS = ["tap", "text", "keyevent", "swipe"];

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

function rig(graph: Graph) {
  const device: FakeDevice = createFakeDevice(graph);
  const surface = new AndroidSurface({
    adb: device.adb,
    app: APP,
    clock: fakeClock(),
    wait: () => Promise.resolve(),
  });
  return { device, surface };
}

function mapped(find: AndroidFind): FoundMapElement {
  return { find } as unknown as FoundMapElement;
}

/** The candidates of a find, which must be ok. */
async function look(surface: AndroidSurface, find: AndroidFind): Promise<Handle> {
  const result = await surface.candidates(mapped(find));
  if (result.state !== "ok") throw new Error(`candidates: ${result.state}`);
  return result.handleOf(0);
}

/** The bounds of the node with this resource-id in the fixture dump, as `[left, top, right, bottom]`. */
function fixtureBounds(xml: string, id: string): number[] {
  const match = new RegExp(
    `resource-id="${id}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`,
    "u",
  ).exec(xml);
  if (match === null) throw new Error(`no bounds for ${id}`);
  return match.slice(1).map(Number);
}

/** A dump node with the given resource-id and bounds, in the shape the fixtures use. */
function node(id: string, bounds: string): string {
  return `<node index="1" text="" resource-id="${id}" class="android.view.View" package="${APP}" content-desc="" checkable="false" checked="false" clickable="true" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="${bounds}" drawing-order="2" hint=""></node>`;
}

/** A screen with a root that is the display, and two nodes: one with no area, one below the display. */
const EDGE_XML = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0"><node index="1" text="" resource-id="" class="androidx.compose.ui.platform.ComposeView" package="${APP}" content-desc="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[0,0][1080,2400]" drawing-order="1" hint="">${node("empty_button", "[100,100][100,100]")}${node("off_button", "[100,2500][400,2700]")}</node></hierarchy>`;

describe("android pressPoint", () => {
  it("gives the node centre as a fraction of the display", async () => {
    const { surface } = rig(surfaceGraph);
    await surface.open("meyardemo://plain");
    const handle = await look(surface, { id: "plain_button" });
    const [left, top, right, bottom] = fixtureBounds(PLAIN_XML, "plain_button");
    const display = surfaceGraph.display;
    const point = await surface.pressPoint(handle);
    expect(point).not.toBeNull();
    expect(point?.x).toBeCloseTo(
      Number((((left ?? 0) + (right ?? 0)) / 2 / display.width).toFixed(3)),
      3,
    );
    expect(point?.y).toBeCloseTo(
      Number((((top ?? 0) + (bottom ?? 0)) / 2 / display.height).toFixed(3)),
      3,
    );
  });

  it("gives null for a node with no area and for a node outside the display", async () => {
    const edge: Graph = {
      ...surfaceGraph,
      screens: {
        ...surfaceGraph.screens,
        edge: { xml: EDGE_XML, windows: "app", fields: [], unstableDumps: 0, churn: "part" },
      },
      transitions: [
        ...surfaceGraph.transitions,
        { from: "*", on: { link: "meyardemo://edge" }, to: "edge" },
      ],
    };
    const { surface } = rig(edge);
    await surface.open("meyardemo://edge");
    const empty = await look(surface, { id: "empty_button" });
    const off = await look(surface, { id: "off_button" });
    expect(await surface.pressPoint(empty)).toBeNull();
    expect(await surface.pressPoint(off)).toBeNull();
  });

  it("gives null for a handle taken before the screen changed", async () => {
    const { surface } = rig(surfaceGraph);
    await surface.open("meyardemo://plain");
    const old = await look(surface, { id: "plain_button" });
    await surface.open("meyardemo://list");
    expect(await surface.pressPoint(old)).toBeNull();
  });

  it("sends no input while it reads the point and takes a picture", async () => {
    const { device, surface } = rig(surfaceGraph);
    await surface.open("meyardemo://plain");
    const handle = await look(surface, { id: "plain_button" });
    const before = device.calls.length;
    const saveDir = await mkdtemp(path.join(tmpdir(), "android-press-point-"));
    try {
      await surface.pressPoint(handle);
      await surface.screenPicture(new ScreenshotSaver(saveDir));
      const sent = device.calls.slice(before);
      const inputs = sent.filter((call) => call.some((arg) => INPUT_WORDS.includes(arg)));
      expect(inputs.map((call) => call.join(" "))).toEqual([]);
      expectNoDisallowedCalls(device);
    } finally {
      await rm(saveDir, { recursive: true, force: true });
    }
  });

  it("saves the screen picture as an evidence png that exists", async () => {
    // The fake answers a small display at its own size, so the picture matches the 100 by 200 root of the small screen.
    const small: Graph = { ...surfaceGraph, display: { width: 100, height: 200 } };
    const { surface } = rig(small);
    await surface.open("meyardemo://small");
    const saveDir = await mkdtemp(path.join(tmpdir(), "android-press-point-"));
    try {
      const name = await surface.screenPicture(new ScreenshotSaver(saveDir));
      expect(name).toMatch(/^evidence\/screenshot-\d+\.png$/u);
      expect(existsSync(path.join(saveDir, name ?? ""))).toBe(true);
    } finally {
      await rm(saveDir, { recursive: true, force: true });
    }
  });
});
