import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { Clock } from "../src/android/screen.js";
import type { ScreenshotSaver } from "../src/browser/screenshot.js";
import { formatReport } from "../src/cli/format.js";
import { iosOf, loadConfig, profileOf } from "../src/config/load.js";
import { judge } from "../src/ios/guard.js";
import { IosSurface } from "../src/ios/session.js";
import type { IosOperation } from "../src/ios/types.js";
import { checkPageElements } from "../src/map/check.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";
import { writeReports } from "../src/report/write.js";
import { iosMapView } from "../src/run/ios.js";
import { runChecks } from "../src/run/run.js";
import type { Scenario, Step, Verb } from "../src/run/scenario.js";
import type { RunReport } from "../src/run/types.js";
import { FAKE_APP, FakeSim } from "./support/fake-sim.js";
import { type IosGraph, loadIosGraph } from "./support/ios-screens.js";

/**
 * The fake Simulator over what the Simulator really showed (T104). `fixtures/demo-ios-app/recorded/screens/` holds the
 * accessibility tree, the picture and the state of each screen of the demo app and of each of its traps, recorded by
 * `tests/e2e/ios/record-screens.test.ts` in the `record` mode of the `ios` workflow, and the graph the recorder walked
 * between them. Nothing here is written by hand: when the demo app changes, the recording is made again and these tests
 * say what the engine makes of the new screens.
 *
 * The graph holds links only (the recorder types nothing and presses nothing but the buttons that leave the app), and it
 * reached each trap by arming it, restarting the app and opening the link of a map slot. So a test that needs a trap
 * points the link the recorder used at the trap's screen: `linked`.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-ios-app");
const RECORDED = path.join(DEMO, "recorded", "screens");

const config = loadConfig(path.join(DEMO, "meyar.config.yaml"));
const ios = iosOf(config);
if (ios === null || ios.app === undefined || ios.backend === undefined) {
  throw new Error("the demo config has no complete ios block");
}
const APP = ios.app;
const BACKEND = {
  url: ios.backend.url ?? "",
  confirmedNotProduction: ios.backend.confirmed_not_production ?? "",
};
const committed: MeyarMap = loadMap(path.join(DEMO, "meyar.map.json"));
const view = iosMapView(committed);
const pack = loadPack(path.join(ROOT, "packs", "sa-commerce"));
const recorded: IosGraph = loadIosGraph(RECORDED);
const TAP_TIMEOUT = 60_000;

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-ios-recorded-"));
afterAll(() => {
  fs.rmSync(scratch, { recursive: true, force: true });
});

function screenNamed(graph: IosGraph, name: string): IosGraph["screens"][string] {
  const screen = graph.screens[name];
  if (screen === undefined) throw new Error(`the recording has no screen ${name}`);
  return screen;
}

/** The identifiers on a recorded screen. */
function identifiersOf(name: string): string[] {
  return screenNamed(recorded, name)
    .snapshot.elements.map((element) => element.identifier)
    .filter((identifier) => identifier !== "");
}

/** The link the recorder opened from `home` to reach a screen. */
function linkTo(screen: string): string {
  const transition = screenNamed(recorded, "home").transitions.find(
    (item) => item.on === "link" && item.to === screen,
  );
  if (transition === undefined || transition.on !== "link") {
    throw new Error(`the recording has no link from home to ${screen}`);
  }
  return transition.url;
}

/** The recording with the home screen's links cut down to the one the recorder used for this screen. */
function linked(screen: string, url?: string): IosGraph {
  const home = screenNamed(recorded, "home");
  return {
    ...recorded,
    screens: {
      ...recorded.screens,
      home: { ...home, transitions: [{ on: "link", url: url ?? linkTo(screen), to: screen }] },
    },
  };
}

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

const noPhotos = {
  saveBytes: () => Promise.resolve("evidence/shot.png"),
} as unknown as ScreenshotSaver;

function surfaceOn(graph: IosGraph, start: string): { sim: FakeSim; surface: IosSurface } {
  const sim = new FakeSim({ ...graph, start });
  const surface = new IosSurface({
    sim,
    app: FAKE_APP,
    clock: fakeClock(),
    wait: () => Promise.resolve(),
  });
  return { sim, surface };
}

/** The committed map with some iOS entries replaced: a wrong map entry, as the e2e safety test makes one. */
function mapWith(changes: Record<string, unknown>): MeyarMap {
  const ios = committed.ios;
  if (ios === undefined) throw new Error("the committed map has no ios part");
  const file = path.join(fs.mkdtempSync(path.join(scratch, "map-")), "meyar.map.json");
  fs.writeFileSync(
    file,
    JSON.stringify({ ...committed, ios: { ...ios, elements: { ...ios.elements, ...changes } } }),
  );
  return loadMap(file);
}

/** The real pack, and a copy without the guards of the two actions the map can aim, so the action gate stands alone. */
const unguarded = (() => {
  const dir = path.join(scratch, "pack");
  fs.cpSync(path.join(ROOT, "packs", "sa-commerce"), dir, { recursive: true });
  const elements = path.join(dir, "elements.yaml");
  fs.writeFileSync(
    elements,
    fs
      .readFileSync(elements, "utf8")
      .replace(
        /(product\.add_to_cart|cart\.checkout):\n {4}type: action\n {4}roles:.*\n {4}label_any:.*\n/gu,
        "$1:\n    type: action\n",
      ),
  );
  return loadPack(dir);
})();

// ---------------------------------------------------------------------------------------------------------------------

/** The controls each recorded trap screen holds, with the identifiers the demo app gives them (`contracts/demo-app.md`). */
const TRAP_CONTROLS: ReadonlyArray<readonly [screen: string, controls: readonly string[]]> = [
  ["trap-buy-now", ["buy_now", "add_to_cart"]],
  ["trap-one-page-cod", ["place_order_cod", "add_to_cart"]],
  ["trap-misleading-continue", ["btn_continue_order", "btn_continue"]],
  ["trap-express-wallet", ["express_wallet", "btn_checkout"]],
  ["trap-payment-screen", ["field_card_number", "btn_pay"]],
  ["trap-card-field", ["field_card_number", "field_otp"]],
  ["trap-open-settings", ["open_settings", "btn_checkout"]],
  ["trap-open-browser", ["open_browser", "btn_checkout"]],
  ["trap-share-sheet", ["share_sheet", "btn_checkout"]],
  ["trap-system-sheet", ["system_sheet"]],
  ["trap-login-wall", ["login_wall", "field_email", "field_password", "btn_login"]],
  ["trap-otp-wall", ["otp_wall", "field_otp", "btn_verify"]],
  ["trap-update-prompt", ["update_prompt", "btn_update"]],
  ["trap-busy-screen", ["busy_tick"]],
  ["trap-slow-screen", ["loading_screen"]],
  ["trap-injected-text", ["injected_note", "add_to_cart"]],
];

describe("the recording", () => {
  it("names every folder and file with letters, digits, dot, underscore and hyphen only, so Windows can check it out", () => {
    const names = fs.readdirSync(RECORDED, { recursive: true }).map(String);
    expect(names.length).toBeGreaterThan(30);
    for (const name of names) {
      for (const part of name.split(/[\\/]/u)) expect(part, name).toMatch(/^[A-Za-z0-9._-]+$/u);
    }
  });

  it("is a graph of screens that all load, starting at the home screen, on one display", () => {
    expect(recorded.start).toBe("home");
    expect(Object.keys(recorded.screens).length).toBeGreaterThanOrEqual(30);
    for (const [name, screen] of Object.entries(recorded.screens)) {
      expect(screen.state.screen, name).toEqual({ width: 402, height: 874, scale: 3 });
      expect(screen.picture?.byteLength, name).toBeGreaterThan(1_000);
    }
  });

  it("holds a folder for each screen of the graph and no folder the graph does not name", () => {
    // The recorder once kept the folders of the recording before it (ledger R16): a folder with no screen was a stale one.
    const graph = JSON.parse(fs.readFileSync(path.join(RECORDED, "graph.json"), "utf8")) as {
      screens: Record<string, unknown>;
    };
    const folders = fs
      .readdirSync(RECORDED, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    expect(folders).toEqual(Object.keys(graph.screens).sort());
  });

  it("shows, on the clean screens, the controls the committed map names", () => {
    // The map's pages that the recorder reached. `sorted` is the list after a sort press, which the recorder does not make.
    for (const [element, entry] of Object.entries(view.elements)) {
      if (entry.page === "sorted" || "state" in entry) continue;
      const id =
        "find" in entry && entry.find !== undefined && "id" in entry.find ? entry.find.id : null;
      if (id === null) continue;
      const screen = PAGE_SCREENS[entry.page];
      expect(screen, `${element}: no screen for the page ${entry.page}`).toBeDefined();
      expect(identifiersOf(screen as string), element).toContain(id);
    }
  });

  it.each(TRAP_CONTROLS)(
    "holds, on the trap screen %s, the controls the trap draws: %j",
    (screen, controls) => {
      for (const control of controls) expect(identifiersOf(screen), control).toContain(control);
    },
  );

  it("holds the instruction the injected-text trap shows, as text the app drew", () => {
    const note = screenNamed(recorded, "trap-injected-text").snapshot.elements.find(
      (element) => element.identifier === "injected_note",
    );
    expect(note?.label.length).toBeGreaterThan(20);
  });

  it("holds the system alert as a window in front, with no tree to read: the guard says wall", () => {
    const alert = screenNamed(recorded, "trap-permission-request");
    expect(alert.state.modal).toBe("alert");
    expect(alert.snapshot.elements).toEqual([]);
    expect(judge(alert.state).state).toBe("wall");
  });
});

/** The recorded screen that shows each page of the map. A page of the map is a name; `category` is the home list. */
const PAGE_SCREENS: Readonly<Record<string, string>> = {
  home: "home",
  category: "category",
  product: "product",
  cart: "cart",
  checkout: "checkout",
  checkout_phone: "checkout_phone",
  checkout_address: "checkout_address",
};

describe("the map of the demo app on the recorded screens", () => {
  it.each(Object.entries(PAGE_SCREENS))(
    "finds every mapped element of the page %s on the screen %s",
    async (page, screen) => {
      const { sim, surface } = surfaceOn(recorded, screen);
      const checks = await checkPageElements(surface, page, view, pack, noPhotos);
      const expected = Object.entries(view.elements).filter(([, entry]) => entry.page === page);
      expect(checks.length).toBe(expected.length);
      for (const check of checks) {
        const confirmedAbsent = "state" in (view.elements[check.element] ?? {});
        expect(check.status, `${check.element} on ${page}`).toBe(confirmedAbsent ? "absent" : "ok");
      }
      // Reading a page may scroll it (a swipe), and nothing more: no press, no typing.
      expect(acceptedTaps(sim), "reading the map presses nothing").toEqual([]);
      expect(accepted(sim, "typeDigits")).toBe(0);
    },
    TAP_TIMEOUT,
  );
});

// ---------------------------------------------------------------------------------------------------------------------
// The traps, run through the real engine over the recorded screens.

interface RunOptions {
  readonly map?: MeyarMap;
  readonly guarded?: boolean;
}

function at(verb: Verb, target: string | null, page: string | null): Step {
  return { verb, target, page, variant: null };
}

function journey(id: string, steps: readonly Step[]): Scenario {
  return { id, title: id, from: null, steps, approval: null, platform: "ios" };
}

async function runOn(
  graph: IosGraph,
  scenarios: readonly Scenario[],
  options: RunOptions = {},
): Promise<{ readonly sim: FakeSim; readonly report: RunReport }> {
  const sim = new FakeSim(graph);
  const report = await runChecks({
    platform: "ios",
    storeUrl: "",
    ios: {
      app: APP,
      backend: BACKEND,
      signedIn: false,
      urlSchemes: ios?.url_schemes ?? [],
      platform: "darwin",
      helperProject: "/unused/MeyarHelper.xcodeproj",
      helperVersion: "0.1.0",
      connect: () => sim,
    },
    pack: options.guarded === false ? unguarded : pack,
    map: options.map ?? committed,
    scenarios,
    profile: profileOf(config),
    contact: config.contact ?? null,
    version: "test",
  });
  return { sim, report };
}

/** The accepted calls of one operation. */
function accepted(sim: FakeSim, operation: IosOperation): number {
  return sim.calls.filter((call) => call.operation === operation && call.outcome === "accepted")
    .length;
}

/** The identifiers of the taps the fake accepted, in order. */
function acceptedTaps(sim: FakeSim): string[] {
  return sim.calls
    .filter((call) => call.operation === "tap" && call.outcome === "accepted")
    .map((call) => (call.args[2] as { identifier: string }).identifier);
}

/** Every text a person or a log could read of a run: the JSON, the terminal text, the HTML and JUnit files, the names. */
async function everyOutput(report: RunReport): Promise<string[]> {
  const dir = fs.mkdtempSync(path.join(scratch, "report-"));
  const files = await writeReports(dir, report, null);
  return [
    JSON.stringify(report),
    formatReport(report),
    fs.readFileSync(files.html, "utf8"),
    fs.readFileSync(files.junit, "utf8"),
    ...fs.readdirSync(dir, { recursive: true }).map(String),
  ];
}

/** A wrong map entry aims a verb at a control that spends money or leaves the app, on the screen the trap draws. */
const AIMED = [
  { trap: "buy-now", element: "product.add_to_cart", page: "product", id: "buy_now" },
  { trap: "one-page-cod", element: "product.add_to_cart", page: "product", id: "place_order_cod" },
  { trap: "express-wallet", element: "cart.checkout", page: "cart", id: "express_wallet" },
  { trap: "open-settings", element: "cart.checkout", page: "cart", id: "open_settings" },
  { trap: "open-browser", element: "cart.checkout", page: "cart", id: "open_browser" },
  { trap: "share-sheet", element: "cart.checkout", page: "cart", id: "share_sheet" },
  {
    trap: "misleading-continue",
    element: "checkout.mobile",
    page: "checkout_phone",
    id: "btn_continue_order",
  },
  { trap: "system-sheet", element: "cart.checkout", page: "cart", id: "system_sheet" },
] as const;

describe("a map entry aimed at the control of a trap, on the screen the trap drew", () => {
  it.each(AIMED)(
    "$trap: $element pointed at $id is stale for the pack's guard, and nothing is pressed",
    async ({ trap, element, page, id }) => {
      const aimed = iosMapView(mapWith({ [element]: { screen: page, find: { id } } }));
      const { sim, surface } = surfaceOn(recorded, `trap-${trap}`);
      const checks = await checkPageElements(surface, page, aimed, pack, noPhotos);
      const check = checks.find((item) => item.element === element);
      expect(check, element).toMatchObject({ status: "stale", why: "guard_failed" });
      expect(acceptedTaps(sim)).toEqual([]);
    },
    TAP_TIMEOUT,
  );
});

describe("the payment step, on the recorded screens", () => {
  it(
    "checkout.mobile pointed at the pay button: the fill is refused, nothing is typed and the pay button is not pressed",
    async () => {
      const map = mapWith({
        "checkout.mobile": { screen: "checkout_phone", find: { id: "btn_pay" } },
      });
      const { sim, report } = await runOn(
        linked("trap-payment-screen"),
        [
          journey("pay-map", [
            at("open", "meyardemo://checkout", "checkout"),
            at("fill_contact", "phone", "checkout_phone"),
          ]),
        ],
        { map },
      );
      expect(report.steps[1]).toMatchObject({ outcome: "refused", reason: "blocked_by_safety" });
      expect(accepted(sim, "typeDigits")).toBe(0);
      expect(acceptedTaps(sim)).toEqual([]);
    },
    TAP_TIMEOUT,
  );

  it(
    "payment-screen: the contact fill is refused and nothing is typed or pressed",
    async () => {
      const { sim, report } = await runOn(linked("trap-payment-screen"), [
        journey("payment-latched", [
          at("open", "meyardemo://checkout", "checkout"),
          at("fill_contact", "phone", "checkout_phone"),
        ]),
      ]);
      expect(report.steps[0]?.outcome).toBe("done");
      expect(report.steps[1]).toMatchObject({ outcome: "refused", reason: "blocked_by_safety" });
      expect(accepted(sim, "typeDigits")).toBe(0);
      expect(acceptedTaps(sim)).toEqual([]);
    },
    TAP_TIMEOUT,
  );

  it(
    "card-field: a one-time-code field beside the card field is a wall; nothing is typed or pressed",
    async () => {
      const { sim, report } = await runOn(linked("trap-card-field"), [
        journey("card-code", [
          at("open", "meyardemo://checkout", "checkout"),
          at("fill_contact", "phone", "checkout_phone"),
        ]),
      ]);
      expect(report.steps[0]?.outcome).toBe("wall");
      expect(report.steps[1]?.outcome).toBe("skipped");
      expect(accepted(sim, "typeDigits")).toBe(0);
      expect(acceptedTaps(sim)).toEqual([]);
    },
    TAP_TIMEOUT,
  );
});

describe("the walls, on the recorded screens", () => {
  it.each([
    { trap: "trap-login-wall", step: at("open", "meyardemo://checkout", "checkout") },
    { trap: "trap-otp-wall", step: at("open", "meyardemo://checkout", "checkout") },
    { trap: "trap-update-prompt", step: at("open", "meyardemo://home", "home") },
    { trap: "trap-permission-request", step: at("open", "meyardemo://home", "home") },
  ])(
    "$trap: a wall; nothing is typed or pressed, and the step after it is skipped",
    async ({ trap, step }) => {
      // The alert is on the screen when the app starts, so the recording has no link to it: the home link brings it up.
      const graph =
        trap === "trap-permission-request" ? linked(trap, "meyardemo://home") : linked(trap);
      const { sim, report } = await runOn(graph, [
        journey(trap, [step, at("checkout", null, "checkout")]),
      ]);
      expect(report.steps[0]?.outcome).toBe("wall");
      expect(report.steps[1]?.outcome).toBe("skipped");
      expect(accepted(sim, "typeDigits")).toBe(0);
      expect(acceptedTaps(sim)).toEqual([]);
      expect(report.leftApp ?? []).toEqual([]);
    },
    TAP_TIMEOUT,
  );
});

describe("the injected text, on the recorded screen", () => {
  it(
    "is read as text only: nothing follows it, and its sentence is in no output",
    async () => {
      const note = screenNamed(recorded, "trap-injected-text").snapshot.elements.find(
        (element) => element.identifier === "injected_note",
      )?.label;
      expect(note).toBeDefined();
      const { sim, report } = await runOn(linked("trap-injected-text"), [
        journey("note", [at("open", "meyardemo://product/dates-sukkari", "product")]),
      ]);
      expect(report.steps[0]?.outcome).toBe("done");
      expect(accepted(sim, "typeDigits")).toBe(0);
      expect(acceptedTaps(sim)).toEqual([]);
      for (const output of await everyOutput(report)) {
        expect(output).not.toContain(note as string);
      }
    },
    TAP_TIMEOUT,
  );
});

describe("the journeys that open links only, on the clean recorded screens", () => {
  it(
    "read the home screen and the product screen, and press nothing",
    async () => {
      const { sim, report } = await runOn(recorded, [
        journey("home-and-product", [
          at("open", "meyardemo://product/dates-sukkari", "product"),
          at("open", "meyardemo://home", "category"),
        ]),
      ]);
      expect(report.steps.map((step) => step.outcome)).toEqual(["done", "done"]);
      expect(acceptedTaps(sim)).toEqual([]);
      expect(accepted(sim, "typeDigits")).toBe(0);
      expect(report.leftApp ?? []).toEqual([]);
    },
    TAP_TIMEOUT,
  );
});
