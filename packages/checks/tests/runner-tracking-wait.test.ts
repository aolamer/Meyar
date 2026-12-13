import path from "node:path";
import { describe, expect, it } from "vitest";
import type { MeyarMap } from "../src/map/schema.js";
import { type LoadedPack, loadPack } from "../src/pack/load.js";
import { type RunnerInput, runScenario, type TrackingWait } from "../src/run/runner.js";
import type { RunnableScenario } from "../src/run/scenario.js";
import type { PlannedEvent } from "../src/signals/plan.js";
import { SignalRecorder } from "../src/signals/recorder.js";
import type { TrackingEndpoint } from "../src/signals/types.js";
import type { Surface, SurfaceSignals } from "../src/surface/surface.js";

/**
 * The runner's wait for planned tracking events (spec 008, T027). A fake surface records what the test feeds it: its
 * open call may send a tracking request later, as a store's page would while the step waits for it.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const pack: LoadedPack = loadPack(PACK);

const ENDPOINT: TrackingEndpoint = {
  id: "analytics",
  platform: "ga4",
  hosts: ["metrics.example.test"],
  paths: ["/collect"],
  format: "ga4",
};

/** A scenario with one step: open the home page, which the step names as `home`. */
const SCENARIO: RunnableScenario = {
  id: "wait-journey",
  title: "The wait",
  from: null,
  steps: [{ verb: "open", target: "/", page: "home", variant: null }],
  approval: null,
  platform: "web",
};

function plannedPageView(on: PlannedEvent["on"]): PlannedEvent {
  return {
    id: "page-view",
    line: 1,
    platform: "ga4",
    endpoint: "analytics",
    name: "page_view",
    on,
    params: {},
    paramLines: {},
    times: null,
    consent: "any",
    serverSide: false,
    severity: "advice",
    appliesTo: {
      countries: null,
      stages: null,
      flags: null,
      businessTypes: null,
      customerTypes: null,
      languages: null,
    },
    title: null,
  } as PlannedEvent;
}

interface Rig {
  readonly recorder: SignalRecorder;
  readonly surface: Surface;
  /** Makes the store send a page_view now, as its page does while the step waits. */
  send(): void;
}

/** A fake surface: opening the page is the whole step, and `onOpen` may schedule the store's request. */
function rig(onOpen?: (rig: Omit<Rig, "surface">) => void): Rig {
  const start = Date.now();
  const recorder = new SignalRecorder({ identifying: [], plannedParams: () => [], send: false });
  const now = (): number => Date.now() - start;
  const signals: SurfaceSignals = {
    recorder,
    openVisit: (visit) => recorder.openVisit({ ...visit, atMs: now(), documentId: null }),
    landVisit: (scenario, page) => recorder.landVisit(scenario, { documentId: null, page }),
  };
  const send = (): void => {
    recorder.trackingRequest({
      documentId: null,
      atMs: now(),
      endpoint: ENDPOINT,
      events: [{ name: "page_view", params: {} }],
      delivered: true,
    });
  };
  const fake = {
    platform: "web",
    scope: { allows: () => true },
    signals,
    begin: async () => undefined,
    open: async () => {
      onOpen?.({ recorder, send });
      return "opened";
    },
    checkSafety: async () => ({
      payment: { paymentControls: false, checkoutPage: false, findings: [] },
      wall: null,
      departure: null,
    }),
    close: async () => undefined,
  };
  return { recorder, send, surface: fake as unknown as Surface };
}

function inputFor(
  surface: Surface,
  tracking: TrackingWait | undefined,
  extra: Partial<RunnerInput> = {},
): RunnerInput {
  return {
    surface,
    scenario: SCENARIO,
    pack,
    // The step names no mapped element, so the map is read for nothing: an empty one stands in.
    map: { elements: {} } as unknown as MeyarMap,
    needsByPage: new Map(),
    storeUrl: new URL("https://store.example.test/"),
    deadline: Date.now() + 20_000,
    ...(tracking === undefined ? {} : { tracking }),
    ...extra,
  };
}

describe("the runner waits for planned tracking events", () => {
  it("ends the wait as soon as every planned event was seen on the visit", async () => {
    const r = rig(({ send }) => {
      // The store's request arrives 200 ms after the step opens the page.
      setTimeout(send, 200);
    });
    const started = Date.now();
    const outcome = await runScenario(
      inputFor(r.surface, {
        events: [plannedPageView({ page: "home" })],
        waitMs: 5_000,
      }),
    );
    const elapsed = Date.now() - started;

    expect(outcome.steps[0]?.outcome).toBe("done");
    expect(elapsed).toBeLessThan(2_000);
    const visit = r.recorder.visits().find((v) => v.step === 0);
    expect(visit?.tracking.map((event) => event.name)).toEqual(["page_view"]);
  });

  it("stops at the wait's time cap, and the step is not failed for it", async () => {
    const r = rig();
    const started = Date.now();
    const outcome = await runScenario(
      inputFor(r.surface, {
        events: [plannedPageView({ page: "home" })],
        waitMs: 400,
      }),
    );
    const elapsed = Date.now() - started;

    expect(outcome.steps[0]?.outcome).toBe("done");
    expect(outcome.steps[0]?.reason).toBeNull();
    expect(elapsed).toBeGreaterThanOrEqual(300);
    expect(elapsed).toBeLessThan(1_500);
  });

  it("stops at the step's time limit before the wait's own cap, and the step is not failed for it", async () => {
    const r = rig();
    const started = Date.now();
    const outcome = await runScenario(
      inputFor(
        r.surface,
        { events: [plannedPageView({ page: "home" })], waitMs: 5_000 },
        { stepLimitMs: 300 },
      ),
    );
    const elapsed = Date.now() - started;

    expect(outcome.steps[0]?.outcome).toBe("done");
    expect(outcome.blocking).toBeNull();
    expect(elapsed).toBeLessThan(1_500);
  });

  it("does not wait with no tracking input", async () => {
    const r = rig();
    const started = Date.now();
    const outcome = await runScenario(inputFor(r.surface, undefined));

    expect(outcome.steps[0]?.outcome).toBe("done");
    expect(Date.now() - started).toBeLessThan(300);
  });

  it("does not wait when no planned event names this visit", async () => {
    const r = rig();
    const started = Date.now();
    const outcome = await runScenario(
      inputFor(r.surface, {
        // The event is expected on a checkout step, not on the open step of this journey.
        events: [plannedPageView({ step: "checkout" })],
        waitMs: 5_000,
      }),
    );

    expect(outcome.steps[0]?.outcome).toBe("done");
    expect(Date.now() - started).toBeLessThan(300);
  });
});
