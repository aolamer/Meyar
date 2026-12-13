import path from "node:path";
import { describe, expect, it } from "vitest";
import type { MeyarMap } from "../src/map/schema.js";
import { type LoadedPack, loadPack } from "../src/pack/load.js";
import type { ElementDefinition } from "../src/pack/schema.js";
import { type RunnerInput, runScenario } from "../src/run/runner.js";
import type { RunnableScenario } from "../src/run/scenario.js";
import type { ElementFacts } from "../src/safety/gate.js";
import { PhaseController } from "../src/safety/phases.js";
import { SignalRecorder } from "../src/signals/recorder.js";
import type { Candidate, Handle, Surface, SurfaceSignals } from "../src/surface/surface.js";

/**
 * The consent step (spec 008, T034). A fake page holds the buttons it is given; the step finds the mapped accept element
 * among them, and the journey's next visit shows the consent state the step left.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const realPack: LoadedPack = loadPack(path.join(ROOT, "packs", "sa-commerce"));

/** The real pack has no consent.accept yet (T035); this copy adds it with the consent words of research 9a. */
/** A pack without the banner's element, as an older or another country's pack may be. */
const packWithoutBanner: LoadedPack = {
  ...realPack,
  elements: new Map([...realPack.elements].filter(([id]) => id !== "consent.accept")),
};

const packWithBanner: LoadedPack = {
  ...realPack,
  elements: new Map([
    ...realPack.elements,
    [
      "consent.accept",
      {
        type: "action",
        label_any: ["قبول", "Accept", "Allow all"],
        label_none: ["Reject", "رفض", "Settings"],
      } as ElementDefinition,
    ],
  ]),
};

const MAP = {
  elements: { "consent.accept": { screen: "home", find: { css: "#accept" } } },
} as unknown as MeyarMap;

const NO_MAP = { elements: {} } as unknown as MeyarMap;

const SCENARIO: RunnableScenario = {
  id: "consented",
  title: "After the banner",
  from: null,
  steps: [
    { verb: "consent", target: "accept", page: null, variant: null },
    { verb: "open", target: "/", page: "home", variant: null },
  ],
  approval: null,
  platform: "web",
};

function facts(label: string): ElementFacts {
  return {
    role: "button",
    name: label,
    visibleText: label,
    value: "",
    tag: "button",
    inputType: null,
    submits: false,
    formMethod: null,
    formAction: null,
    formFields: [],
    fieldKind: null,
    linkTarget: null,
  } as ElementFacts;
}

/** A page whose only buttons matching the mapped element are `labels`. Presses are recorded by the label pressed. */
function pageWith(labels: readonly string[]) {
  const pressed: string[] = [];
  const recorder = new SignalRecorder({ identifying: [], plannedParams: () => [], send: false });
  const start = Date.now();
  const signals: SurfaceSignals = {
    recorder,
    openVisit: (visit) =>
      recorder.openVisit({ ...visit, atMs: Date.now() - start, documentId: null }),
    landVisit: (scenario, page) => recorder.landVisit(scenario, { documentId: null, page }),
  };
  const phaseController = new PhaseController();
  const fake = {
    platform: "web",
    phaseController,
    scope: { allows: () => true },
    signals,
    begin: async () => undefined,
    open: async () => "opened",
    candidates: async () => ({
      state: "ok",
      items: labels.map((label): Candidate => ({ visible: true, text: label, label })),
      handleOf: (index: number) => index as unknown as Handle,
    }),
    facts: async (handle: Handle) => facts(labels[handle as unknown as number] ?? ""),
    press: async (handle: Handle) => {
      pressed.push(labels[handle as unknown as number] ?? "");
    },
    settle: async () => "settled",
    checkSafety: async () => ({
      payment: { paymentControls: false, checkoutPage: false, findings: [] },
      wall: null,
      departure: null,
    }),
    close: async () => undefined,
  };
  return { recorder, pressed, phaseController, surface: fake as unknown as Surface };
}

function inputFor(
  surface: Surface,
  map: MeyarMap,
  pack: LoadedPack,
  scenario: RunnableScenario = SCENARIO,
): RunnerInput {
  return {
    surface,
    scenario,
    pack,
    map,
    needsByPage: new Map(),
    storeUrl: new URL("https://store.example.test/"),
    deadline: Date.now() + 20_000,
  };
}

describe("the consent step presses the banner's accept button", () => {
  it("presses the accept button, sets the journey's consent to given, and leaves the phase alone", async () => {
    const page = pageWith(["Accept all"]);
    const outcome = await runScenario(inputFor(page.surface, MAP, packWithBanner));
    expect(page.pressed).toEqual(["Accept all"]);
    expect(outcome.steps[0]).toMatchObject({ verb: "consent", outcome: "done" });
    expect(outcome.steps[0]?.note).toBeUndefined();
    expect(outcome.steps[1]?.outcome).toBe("done");
    const consentOfLaterVisit = page.recorder
      .visits()
      .find((visit) => visit.scenario === "consented" && visit.step === 1)?.consent;
    expect(consentOfLaterVisit).toBe("given");
    expect(page.phaseController.current).toBe("browse");
  });

  it("a page with no banner is done with the note no banner, the journey goes on, and the consent is no_banner", async () => {
    // The mapped element finds nothing on the screen: no candidate at all, as on a store with no banner.
    const page = pageWith([]);
    const outcome = await runScenario(inputFor(page.surface, MAP, packWithBanner));
    expect(page.pressed).toEqual([]);
    expect(outcome.steps[0]).toMatchObject({ outcome: "done", note: "no banner" });
    expect(outcome.steps[1]?.outcome).toBe("done");
    const consentOfLaterVisit = page.recorder
      .visits()
      .find((visit) => visit.scenario === "consented" && visit.step === 1)?.consent;
    expect(consentOfLaterVisit).toBe("no_banner");
    expect(page.phaseController.current).toBe("browse");
  });

  it("with no element mapped or in the pack, the step is done with no banner and nothing is read", async () => {
    const mapped = pageWith(["Accept all"]);
    const unmapped = await runScenario(inputFor(mapped.surface, NO_MAP, packWithBanner));
    expect(unmapped.steps[0]).toMatchObject({ outcome: "done", note: "no banner" });
    expect(mapped.pressed).toEqual([]);

    const unpacked = pageWith(["Accept all"]);
    const outcome = await runScenario(inputFor(unpacked.surface, MAP, packWithoutBanner));
    expect(outcome.steps[0]).toMatchObject({ outcome: "done", note: "no banner" });
    expect(unpacked.pressed).toEqual([]);
    expect(outcome.steps[1]?.outcome).toBe("done");
  });

  it("a look-alike label with an action word is refused by the intent, and nothing is pressed", async () => {
    const page = pageWith(["Accept and subscribe"]);
    const outcome = await runScenario(inputFor(page.surface, MAP, packWithBanner));
    expect(page.pressed).toEqual([]);
    expect(outcome.steps[0]).toMatchObject({ outcome: "refused", element: "consent.accept" });
    expect(outcome.blocking).toEqual({ kind: "safety" });
    expect(outcome.steps[1]?.outcome).toBe("skipped");
    expect(page.phaseController.current).toBe("browse");
  });
});
