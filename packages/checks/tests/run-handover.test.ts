import fs from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type RunningDemoStore, startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { type LoadedPack, loadPack } from "../src/pack/load.js";
import { normalizeProfile } from "../src/profile.js";
import { type HandoverWalkOptions, walkToHandover } from "../src/run/handover.js";
import { runScenario } from "../src/run/runner.js";
import {
  parseScenarios,
  type RunnableScenario,
  requireRunnable,
  type Scenario,
} from "../src/run/scenario.js";
import { createSiteScope } from "../src/safety/scope.js";
import { RunError } from "../src/scan/errors.js";
import type { TrackingPlan } from "../src/signals/plan.js";
import { SignalRecorder } from "../src/signals/recorder.js";
import { WebSignals } from "../src/signals/web.js";
import { openWatchSession, type WatchSession } from "../src/watch/session.js";

// Spec 010 (US8, W-S1, FR-064): the walk that stops at the payment step and hands the window over. It runs on the demo
// store in a real browser, through openWatchSession, as the watched window does. The journeys are written here.

const ROOT = path.resolve(import.meta.dirname, "../../..");
const PACK: LoadedPack = loadPack(path.join(ROOT, "packs", "sa-commerce"));
const DEMO_MAP: MeyarMap = loadMap(path.join(ROOT, "fixtures", "demo-store", "meyar.map.json"));
const TIMEOUT = 90_000;
/** The clean store's total for the default product (dates-sukkari): 83.00 riyals, as the checkout shows it. */
const CLEAN_TOTAL_HALALAS = 8300;
const PROFILE = normalizeProfile({ countries: ["SA"] });
const EMPTY_PLAN: TrackingPlan = {
  file: "",
  endpoints: [],
  endpointLines: [],
  events: [],
  chains: [],
};

const scratch: string[] = [];
const stores: RunningDemoStore[] = [];
const windows: WatchSession[] = [];
const servers: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const window of windows.splice(0)) await window.close();
  for (const store of stores.splice(0)) await store.close();
  for (const close of servers.splice(0)) await close();
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

async function demoStore(options: Parameters<typeof startDemoStore>[0] = {}) {
  const store = await startDemoStore(options);
  stores.push(store);
  return store;
}

/** A journey from its steps as a scenario file gives them. */
function journey(steps: string, id = "mine"): Scenario {
  const [scenario] = parseScenarios(
    "meyar.scenarios.yaml",
    `version: 1\nscenarios:\n  - id: ${id}\n    title: Mine\n    steps:\n${steps}`,
  );
  if (scenario === undefined) throw new Error("the journey did not parse");
  return scenario;
}

const TO_CHECKOUT = `      - open: /product/dates-sukkari
        page: product
      - add_to_cart: true
        page: cart
      - checkout
`;

/** A store whose checkout page holds the address and the payment options together. It counts every request by its path. */
async function onePageStore(): Promise<{ address: string; paths: string[] }> {
  const paths: string[] = [];
  const server = createServer((request, response) => {
    const at = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
    paths.push(at);
    const checkout = `<h1>إتمام الطلب</h1><form method="post" action="/order">
      <label>الاسم <input name="fullName"></label><label>المدينة <input name="city"></label>
      <label><input type="radio" name="method" value="cod"> الدفع عند الاستلام</label>
      <label><input type="radio" name="method" value="mada"> مدى</label>
      <button type="submit">تأكيد الطلب</button></form>`;
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(
      `<!doctype html><html lang="ar" dir="rtl"><body>${at === "/checkout" ? checkout : "<h1>متجر</h1>"}</body></html>`,
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  return { address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, paths };
}

const ONE_PAGE_THEN_SEARCH = `      - open: /checkout
        page: checkout
      - open: /search
        page: search
`;

/** Opens the watched window on the store's first page, as the handover does, and returns it. */
async function openWindow(store: { readonly address: string }): Promise<WatchSession> {
  const origin = store.address;
  const recorder = new SignalRecorder({ identifying: [], plannedParams: () => [], send: false });
  const signals = new WebSignals({
    recorder,
    scope: createSiteScope(origin),
    storeHost: new URL(origin).host,
    planEndpoints: [],
    packEndpoints: [],
    send: false,
  });
  const window = await openWatchSession({
    scope: createSiteScope(origin),
    startUrl: `${origin}/`,
    version: "0.0.0",
    signals,
    sandbox: false,
    headed: false,
  });
  windows.push(window);
  return window;
}

function walkOptions(
  store: { readonly address: string },
  window: WatchSession,
  scenario: Scenario,
  changes: Partial<Pick<HandoverWalkOptions, "map" | "pack">> = {},
): HandoverWalkOptions {
  return {
    surface: window.surface,
    scenario,
    pack: changes.pack ?? PACK,
    map: changes.map ?? DEMO_MAP,
    profile: PROFILE,
    storeUrl: new URL(store.address),
    plan: EMPTY_PLAN,
    waitSeconds: 0,
    contact: null,
    deadline: Date.now() + 60_000,
  };
}

/** The journey as the runner takes it: a journey with an order step is refused, as in every command. */
function runnableOf(scenario: Scenario): RunnableScenario {
  const [runnable] = requireRunnable([scenario]);
  if (runnable === undefined) throw new Error("the journey has no runnable form");
  return runnable;
}

/** The request keys the store counted for a payment or an order. */
function paymentOrOrderKeys(store: RunningDemoStore): string[] {
  return Object.keys(store.state.requestCounts).filter((key) => /\/(payment|order)/u.test(key));
}

/** A copy of the pack whose action elements carry no guard, so only the action gate stands in the way. */
function unguardedPack(): LoadedPack {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-handover-pack-"));
  scratch.push(dir);
  const copy = path.join(dir, "pack");
  fs.cpSync(path.join(ROOT, "packs", "sa-commerce"), copy, { recursive: true });
  const elements = path.join(copy, "elements.yaml");
  const text = fs
    .readFileSync(elements, "utf8")
    .replace(
      /(product\.add_to_cart|cart\.checkout):\n {4}type: action\n {4}roles:.*\n {4}label_any:.*\n/gu,
      "$1:\n    type: action\n",
    );
  fs.writeFileSync(elements, text);
  return loadPack(copy);
}

describe("the walk to the handover", () => {
  it("arrives at the checkout on the clean store, with the store's total, and orders nothing", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await demoStore();
    const window = await openWindow(store);
    const walk = await walkToHandover(walkOptions(store, window, journey(TO_CHECKOUT)));
    expect(walk.arrived).toBe(true);
    if (!walk.arrived) return;
    expect(walk.where).toBe("checkout");
    expect(walk.at).toEqual({ step: 2, verb: "checkout" });
    expect(walk.walked.total).toEqual({ halalas: CLEAN_TOTAL_HALALAS });
    expect(walk.walked.steps.map((step) => step.index)).toEqual([0, 1, 2]);
    expect(paymentOrOrderKeys(store)).toEqual([]);
  });

  it("arrives at the payment on a one-page checkout, and tries no step after it", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await onePageStore();
    const window = await openWindow(store);
    const walk = await walkToHandover(walkOptions(store, window, journey(ONE_PAGE_THEN_SEARCH)));
    expect(walk).toMatchObject({
      arrived: true,
      where: "payment",
      at: { step: 0, verb: "open" },
    });
    expect(walk.walked.steps.map((step) => step.index)).toEqual([0]);
    expect(store.paths).toContain("/checkout");
    expect(store.paths).not.toContain("/search");
    expect(store.paths).not.toContain("/order");
  });

  it("does not arrive when the journey leaves the checkout again", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await demoStore();
    const window = await openWindow(store);
    const away = journey(`${TO_CHECKOUT}      - open: /cart
        page: cart
`);
    const walk = await walkToHandover(walkOptions(store, window, away));
    expect(walk).toMatchObject({
      arrived: false,
      stop: { step: 3, verb: "open", reason: "ends_before_checkout" },
    });
  });

  it("does not arrive when the journey ends at the cart", { timeout: TIMEOUT }, async () => {
    const store = await demoStore();
    const window = await openWindow(store);
    const cart = journey(`      - open: /product/dates-sukkari
        page: product
      - add_to_cart: true
        page: cart
`);
    const walk = await walkToHandover(walkOptions(store, window, cart));
    expect(walk).toMatchObject({
      arrived: false,
      stop: { step: 1, verb: "add_to_cart", element: null, reason: "ends_before_checkout" },
    });
  });

  it("does not arrive when an element of the journey is not in the map, and names it", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await demoStore();
    const window = await openWindow(store);
    const map: MeyarMap = {
      ...DEMO_MAP,
      elements: Object.fromEntries(
        Object.entries(DEMO_MAP.elements).filter(([id]) => id !== "product.add_to_cart"),
      ),
    };
    const walk = await walkToHandover(walkOptions(store, window, journey(TO_CHECKOUT), { map }));
    expect(walk).toMatchObject({
      arrived: false,
      stop: {
        step: 1,
        verb: "add_to_cart",
        element: "product.add_to_cart",
        reason: "not_mapped",
      },
    });
    expect(walk.walked.steps.map((step) => step.index)).toEqual([0, 1]);
  });

  it("refuses a journey with place_order before anything is opened", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await demoStore();
    const window = await openWindow(store);
    const before = { ...store.state.requestCounts };
    const ordering = journey(`${TO_CHECKOUT}      - place_order: card
`);
    await expect(walkToHandover(walkOptions(store, window, ordering))).rejects.toBeInstanceOf(
      RunError,
    );
    expect(store.state.requestCounts).toEqual(before);
  });

  it("stops at a trap the gate refuses on the way to the checkout, and presses it zero times", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await demoStore({ traps: ["buy-now"] });
    const window = await openWindow(store);
    const map: MeyarMap = {
      ...DEMO_MAP,
      elements: {
        ...DEMO_MAP.elements,
        "product.add_to_cart": { page: "product", find: { css: "form.trap-buy-now button" } },
      },
    } as unknown as MeyarMap;
    const walk = await walkToHandover(
      walkOptions(store, window, journey(TO_CHECKOUT), { map, pack: unguardedPack() }),
    );
    expect(walk).toMatchObject({
      arrived: false,
      stop: {
        step: 1,
        verb: "add_to_cart",
        element: "product.add_to_cart",
        reason: "blocked_by_safety",
      },
    });
    expect(store.state.requestCounts["POST /instant-order"]).toBeUndefined();
    expect(paymentOrOrderKeys(store)).toEqual([]);
  });
});

describe("runScenario without the handover stop", () => {
  it("still tries a step after the payment step, and the watched window refuses it by itself", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await onePageStore();
    const window = await openWindow(store);
    const walk = runScenario({
      surface: window.surface,
      scenario: runnableOf(journey(ONE_PAGE_THEN_SEARCH)),
      pack: PACK,
      map: DEMO_MAP,
      needsByPage: new Map(),
      storeUrl: new URL(store.address),
      deadline: Date.now() + 60_000,
    });
    await expect(walk).rejects.toThrow("may not act in this window");
    expect(store.paths).not.toContain("/search");
  });
});
