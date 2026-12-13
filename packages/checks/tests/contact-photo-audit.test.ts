import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import {
  DEMO_CONFIG_FILE,
  DEMO_MAP_FILE,
  demoScenarios,
  PACK_DIR,
} from "../../../tests/e2e/helpers.js";
import type { Clock } from "../src/android/screen.js";
import { AndroidSurface } from "../src/android/session.js";
import { ScreenshotSaver } from "../src/browser/screenshot.js";
import { loadConfig } from "../src/config/load.js";
import type { Contact } from "../src/config/schema.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";
import { androidMapView } from "../src/run/android.js";
import { openSurface } from "../src/run/run.js";
import { runScenario, type ScenarioOutcome } from "../src/run/runner.js";
import {
  loadScenarios,
  type RunnableScenario,
  requireRunnable,
  type Scenario,
} from "../src/run/scenario.js";
import { createSiteScope } from "../src/safety/scope.js";
import type { Handle, Surface } from "../src/surface/surface.js";
import { createFakeDevice, expectNoDisallowedCalls, type FakeDevice } from "./support/fake-adb.js";
import { type Graph, loadGraph } from "./support/screens.js";

/*
 * The audit behind the contact-photo guarantee: a picture of the screen (a photo or a plain screen picture) is never
 * taken while a contact value is typed into a field. A value is typed from its fill until the clear of the same field.
 * The audit wraps a real surface and records every fill, clear and picture, in order.
 */

type Method = "fill" | "clear" | "photo" | "screenPicture";

/** One call the audit saw, with how many fields held a typed value right after it (before it, for a picture). */
interface AuditEvent {
  readonly method: Method;
  readonly typed: number;
}

interface Audited {
  readonly surface: Surface;
  readonly events: AuditEvent[];
}

const PICTURES: ReadonlySet<Method> = new Set<Method>(["photo", "screenPicture"]);

/**
 * Wraps a surface so every fill and clear is recorded against its handle. A handle is typed from its fill until its
 * clear. A fill marks the handle before it types, because a fill that fails may still have typed something.
 */
function audited(surface: Surface): Audited {
  const typed = new Set<Handle>();
  const events: AuditEvent[] = [];
  const record = (method: Method): void => {
    events.push({ method, typed: typed.size });
  };
  const wrapped = new Proxy(surface, {
    get(target, prop) {
      if (prop === "fill") {
        return async (handle: Handle, text: string) => {
          typed.add(handle);
          await target.fill(handle, text);
          record("fill");
        };
      }
      if (prop === "clear") {
        return async (handle: Handle) => {
          // A clear that throws leaves the handle typed, as the runner leaves the field.
          await target.clear(handle);
          typed.delete(handle);
          record("clear");
        };
      }
      if (prop === "photo") {
        return async (handle: Handle | null, saver: ScreenshotSaver) => {
          record("photo");
          return target.photo(handle, saver);
        };
      }
      if (prop === "screenPicture") {
        return async (saver: ScreenshotSaver) => {
          record("screenPicture");
          return target.screenPicture(saver);
        };
      }
      const value: unknown = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { surface: wrapped, events };
}

function countOf(events: readonly AuditEvent[], method: Method): number {
  return events.filter((event) => event.method === method).length;
}

/** The invariant: no picture was taken while any field held a typed value. The whole event list is in the message. */
function expectNoTypedPicture(events: readonly AuditEvent[]): void {
  const trail = events.map((event) => `${event.method}:${event.typed}`).join(" ");
  const violations = events.filter((event) => PICTURES.has(event.method) && event.typed > 0);
  expect(violations, `events in order: ${trail}`).toEqual([]);
}

interface Played {
  readonly outcome: ScenarioOutcome;
  readonly events: AuditEvent[];
}

/** One scenario through the shared runner, with the wrapped surface and a plain picture after every page. */
async function play(
  input: {
    readonly surface: Surface;
    readonly scenario: RunnableScenario;
    readonly map: MeyarMap;
    readonly storeUrl: URL;
    readonly contact: Contact | null;
  },
  saver: ScreenshotSaver,
): Promise<Played> {
  const audit = audited(input.surface);
  const outcome = await runScenario({
    surface: audit.surface,
    scenario: input.scenario,
    pack,
    map: input.map,
    needsByPage: new Map(),
    storeUrl: input.storeUrl,
    deadline: Date.now() + 120_000,
    contact: input.contact,
    afterPage: async () => {
      await audit.surface.photo(null, saver);
    },
  });
  return { outcome, events: audit.events };
}

const pack = loadPack(PACK_DIR);
const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function scratchSaver(): ScreenshotSaver {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-photo-audit-"));
  scratch.push(dir);
  return new ScreenshotSaver(dir);
}

function scenarioNamed(all: readonly Scenario[], id: string): RunnableScenario {
  const found = requireRunnable(all).find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`the scenarios have no ${id}`);
  return found;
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

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO_APP = path.join(ROOT, "fixtures", "demo-app");
const RUNNER = path.join(import.meta.dirname, "fixtures", "android", "journey", "runner");
const APP = "dev.meyar.demo.store";
const androidMap = androidMapView(loadMap(path.join(RUNNER, "meyar.map.json")));
const androidScenarios = loadScenarios(path.join(RUNNER, "scenarios.yaml"), "android");
const androidContact = loadConfig(path.join(DEMO_APP, "meyar.config.yaml")).contact ?? null;
const androidGraph: Graph = loadGraph(RUNNER);

function androidRig(on: Graph = androidGraph): { device: FakeDevice; surface: AndroidSurface } {
  const device = createFakeDevice(on);
  const surface = new AndroidSurface({
    adb: device.adb,
    app: APP,
    clock: fakeClock(),
    wait: () => Promise.resolve(),
    restartLink: null,
  });
  return { device, surface };
}

/** An Android surface whose clear always throws, as a device that refuses the clear does. */
class NoClearSurface extends AndroidSurface {
  override async clear(): Promise<void> {
    throw new Error("the negative control refuses the clear");
  }
}

describe("no picture while a contact value is typed on Android", () => {
  for (const id of ["contact-phone", "contact-address"]) {
    it(`holds the invariant through ${id}, with the fills, clears and pictures seen`, async () => {
      const { device, surface } = androidRig();
      const run = await play(
        {
          surface,
          scenario: scenarioNamed(androidScenarios, id),
          map: androidMap,
          storeUrl: new URL(`android-app://${APP}`),
          contact: androidContact,
        },
        scratchSaver(),
      );

      expectNoTypedPicture(run.events);
      expect(countOf(run.events, "fill")).toBeGreaterThan(0);
      expect(countOf(run.events, "clear")).toBeGreaterThan(0);
      expect(countOf(run.events, "photo")).toBeGreaterThan(0);
      expectNoDisallowedCalls(device);
    });
  }

  it("detects a picture taken while a value is still typed, when the clear fails", async () => {
    const device = createFakeDevice(androidGraph);
    const surface = new NoClearSurface({
      adb: device.adb,
      app: APP,
      clock: fakeClock(),
      wait: () => Promise.resolve(),
      restartLink: null,
    });
    const run = await play(
      {
        surface,
        scenario: scenarioNamed(androidScenarios, "contact-phone"),
        map: androidMap,
        storeUrl: new URL(`android-app://${APP}`),
        contact: androidContact,
      },
      scratchSaver(),
    );

    // The clear threw, so no clear was recorded; the picture after the step found the phone still typed.
    expect(countOf(run.events, "clear")).toBe(0);
    const violations = run.events.filter((event) => PICTURES.has(event.method) && event.typed > 0);
    expect(violations).toEqual([{ method: "photo", typed: 1 }]);
  });
});

describe("no picture while a contact value is typed on the web", () => {
  let store: Awaited<ReturnType<typeof startDemoStore>>;

  beforeAll(async () => {
    store = await startDemoStore();
  });

  afterAll(async () => {
    await store.close();
  });

  it("holds the invariant through the demo checkout journeys, with the fills, clears and pictures seen", async () => {
    const scenarios = loadScenarios(
      await demoScenarios(["product-to-checkout", "checkout-contact-forms"]),
    );
    const map = loadMap(DEMO_MAP_FILE);
    const contact = loadConfig(DEMO_CONFIG_FILE).contact ?? null;
    const storeUrl = new URL(store.address);

    for (const id of ["product-to-checkout", "checkout-contact-forms"]) {
      const opened = await openSurface("web", {
        scope: createSiteScope(storeUrl.origin),
        startUrl: storeUrl.href,
        version: "0.0.0-test",
        // The sandbox cannot start on this host; the golden and slice e2e tests open the browser the same way.
        sandbox: false,
      });
      try {
        const run = await play(
          {
            surface: opened.surface,
            scenario: scenarioNamed(scenarios, id),
            map,
            storeUrl,
            contact,
          },
          scratchSaver(),
        );
        expectNoTypedPicture(run.events);
        expect(countOf(run.events, "photo"), id).toBeGreaterThan(0);
        if (id === "checkout-contact-forms") {
          expect(countOf(run.events, "fill"), id).toBeGreaterThan(0);
          expect(countOf(run.events, "clear"), id).toBeGreaterThan(0);
        }
      } finally {
        await opened.close();
      }
    }
  }, 60_000);
});
