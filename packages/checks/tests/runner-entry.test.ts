import fs from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Page } from "playwright";
import { afterEach, describe, expect, it } from "vitest";
import { scriptString } from "../../../fixtures/demo-store/src/html.js";
import { type RunningDemoStore, startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import { createBrowserSession } from "../src/browser/session.js";
import { type EntryStep, entryHash } from "../src/entry/load.js";
import type { EntryPlan } from "../src/entry/plan.js";
import type { MeyarMap } from "../src/map/schema.js";
import { type LoadedPack, loadPack } from "../src/pack/load.js";
import { normalizeProfile } from "../src/profile.js";
import { evaluateRule } from "../src/run/evaluate.js";
import { runChecks } from "../src/run/run.js";
import {
  languageAfter,
  type RunnerInput,
  runScenario,
  type ScenarioOutcome,
} from "../src/run/runner.js";
import type { RunnableScenario, Step } from "../src/run/scenario.js";
import { createSiteScope } from "../src/safety/scope.js";
import { WebSurface } from "../src/surface/web.js";
import { type Handler, html, type Site, startSite } from "./test-servers.js";

/**
 * The entry steps inside a journey (spec 010, T049): a real browser on small local pages. Each page has one mapped
 * button, `product.add_to_cart`, that counts its presses on `window.presses`, so a test can say how many presses were made.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const pack: LoadedPack = loadPack(path.join(ROOT, "packs", "sa-commerce"));
const TIMEOUT = 30_000;

const MAP = {
  elements: { "product.add_to_cart": { page: "product", find: { css: "#add" } } },
} as unknown as MeyarMap;

const BUTTON = `<button id="add" onclick="window.presses=(window.presses||0)+1">Add to cart</button>`;

const SCENARIO: RunnableScenario = {
  id: "shopper",
  title: "Adds one thing to the cart",
  from: null,
  steps: [
    { verb: "open", target: "/", page: "product", variant: null },
    { verb: "add_to_cart", target: null, page: null, variant: null },
  ],
  approval: null,
  platform: "web",
};

/** A full-page sheet with one close control. */
const SHEET = `<div id="sheet" role="dialog" aria-modal="true" style="position:fixed;inset:0;background:#fff"><p>Choose your country</p><button id="close" onclick="document.getElementById('sheet').remove()">Close</button></div>`;

function step(overrides: Partial<EntryStep> & { readonly id: string }): EntryStep {
  return {
    kind: "close",
    value: null,
    language: null,
    pages: "any",
    expect: { css: "#sheet" },
    do: [{ press: { css: "#close" } }],
    approval: null,
    ...overrides,
  };
}

/** The step with the approval its own text gives: what the file holds once a person approved it. */
function approved(item: EntryStep): EntryStep {
  return {
    ...item,
    approval: { on: "2026-12-13", how: "chat", hash: entryHash({ ...item, approval: null }) },
  };
}

const openSites: Site[] = [];
const openSessions: { close(): Promise<void> }[] = [];
const openStores: RunningDemoStore[] = [];

/** Opens the demo store in a browser at the path, as the entry-act demo tests do. */
async function openDemo(address: string) {
  const session = await createBrowserSession({
    scope: createSiteScope(new URL(address).origin),
    startUrl: address,
    productName: "sell-ready-test",
    productVersion: "1.2.3",
    sandbox: false,
    settleMs: 100,
  });
  openSessions.push(session);
  await session.page.setViewportSize({ width: 1000, height: 844 });
  // The journey's own open step makes the only load: a second visit would find the popup already seen.
  return { surface: new WebSurface(session) };
}

afterEach(async () => {
  for (const session of openSessions.splice(0)) await session.close();
  for (const site of openSites.splice(0)) await site.close();
  for (const store of openStores.splice(0)) await store.close();
});

async function openPage(render: Handler) {
  const site = await startSite(render);
  openSites.push(site);
  const session = await createBrowserSession({
    scope: createSiteScope(site.origin),
    startUrl: site.origin,
    productName: "sell-ready-test",
    productVersion: "1.2.3",
    sandbox: false,
    settleMs: 100,
  });
  openSessions.push(session);
  await session.page.setViewportSize({ width: 1000, height: 844 });
  await session.goto(site.origin);
  return { site, surface: new WebSurface(session), page: session.page };
}

function pageWith(body: string): Handler {
  return (_req, res) =>
    html(
      res,
      `<style>body{margin:0;font:16px sans-serif}</style><main><h1>Shop</h1>${body}</main>`,
    );
}

function inputFor(
  surface: WebSurface,
  origin: string,
  entry: EntryPlan | undefined,
  steps: readonly Step[] = SCENARIO.steps,
  language?: string,
): RunnerInput {
  return {
    surface,
    scenario: { ...SCENARIO, steps, language },
    pack,
    map: MAP,
    needsByPage: new Map(),
    storeUrl: new URL(origin),
    deadline: Date.now() + 25_000,
    ...(entry === undefined ? {} : { entry }),
  };
}

/** How many times the page's button was pressed, as the page counted them. */
async function presses(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { presses?: number }).presses ?? 0);
}

function outcomeReasons(outcome: ScenarioOutcome): unknown[] {
  return outcome.steps.map((record) => record.reason);
}

describe("entry steps inside a journey", () => {
  it(
    "without a plan a covered page is not read for covers, and the press is tried as before",
    async () => {
      const { site, surface, page } = await openPage(pageWith(`${BUTTON}${SHEET}`));
      let coverReads = 0;
      const original = surface.cover.bind(surface);
      surface.cover = async () => {
        coverReads += 1;
        return original();
      };
      const outcome = await runScenario(inputFor(surface, site.origin, undefined));
      expect(coverReads).toBe(0);
      expect(outcome.entry).toEqual([]);
      expect(outcome.covers).toEqual([]);
      expect(outcome.steps.at(-1)?.reason).not.toBe("covered");
      expect(await presses(page)).toBeLessThanOrEqual(1);
    },
    TIMEOUT,
  );

  it(
    "an approved step closes a full-page sheet, the journey goes on, and the press is made once",
    async () => {
      const body = `${BUTTON}${SHEET}`;
      const { site, surface, page } = await openPage(pageWith(body));
      const outcome = await runScenario(
        inputFor(surface, site.origin, {
          steps: [approved(step({ id: "close-sheet" }))],
          language: null,
        }),
      );
      expect(outcome.blocking).toBeNull();
      expect(outcome.steps.map((record) => record.outcome)).toEqual(["done", "done"]);
      expect(outcome.entry).toEqual([
        expect.objectContaining({ id: "close-sheet", outcome: "done" }),
      ]);
      expect(outcome.covers).toEqual([expect.objectContaining({ handledBy: "close-sheet" })]);
      expect(await presses(page)).toBe(1);
    },
    TIMEOUT,
  );

  it.each([
    ["no step", []],
    ["an unapproved step", [step({ id: "close-sheet" })]],
  ])(
    "with %s the sheet stays, nothing is pressed, and the press step is covered",
    async (_name, steps) => {
      const { site, surface, page } = await openPage(pageWith(`${BUTTON}${SHEET}`));
      const outcome = await runScenario(
        inputFor(surface, site.origin, { steps, language: null }, [
          ...SCENARIO.steps,
          { verb: "open", target: "/cart", page: "cart", variant: null },
        ]),
      );
      expect(await presses(page)).toBe(0);
      expect(outcome.steps[1]).toMatchObject({ outcome: "failed", reason: "covered" });
      expect(outcome.blocking).toEqual({ kind: "covered", element: "product.add_to_cart" });
      expect(outcome.steps[2]?.outcome).toBe("skipped");
      // The page's cover and the press's element cover are both recorded, and no step closed either.
      expect(outcome.covers.length).toBeGreaterThan(0);
      expect(outcome.covers.every((cover) => cover.handledBy === null)).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "a bar that covers only the button is cleared just before the press, and the button is pressed once",
    async () => {
      const body = `<button id="add" onclick="window.presses=(window.presses||0)+1" style="position:fixed;left:20px;bottom:20px">Add to cart</button><div id="bar" style="position:fixed;left:0;right:0;bottom:0;height:90px;background:#eee;z-index:2"><button id="close" onclick="document.getElementById('bar').remove()">Not now</button></div>`;
      const { site, surface, page } = await openPage(pageWith(body));
      const outcome = await runScenario(
        inputFor(surface, site.origin, {
          steps: [approved(step({ id: "close-bar", expect: { css: "#bar" } }))],
          language: null,
        }),
      );
      expect(outcome.blocking).toBeNull();
      expect(await presses(page)).toBe(1);
      // The bar is not a page cover, so the first page's wait for it records `not_shown`; the press is cleared by `done`.
      expect(
        outcome.entry.filter((record) => record.outcome === "done").map((record) => record.id),
      ).toEqual(["close-bar"]);
    },
    TIMEOUT,
  );

  it(
    "a sheet that opens after the page loads is closed on the first page, and the press is made once",
    async () => {
      const body = `${BUTTON}<script>setTimeout(function () { document.body.insertAdjacentHTML('beforeend', ${scriptString(SHEET)}); }, 400);</script>`;
      const { site, surface, page } = await openPage(pageWith(body));
      const outcome = await runScenario(
        inputFor(surface, site.origin, {
          steps: [approved(step({ id: "close-sheet" }))],
          language: null,
        }),
      );
      expect(outcome.blocking).toBeNull();
      expect(outcome.covers).toEqual([expect.objectContaining({ handledBy: "close-sheet" })]);
      expect(await presses(page)).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "an element hidden from the accessibility tree behind an open sheet is covered, not a stale map",
    async () => {
      const body = `<div inert>${BUTTON}</div>${SHEET}`;
      const { site, surface, page } = await openPage(pageWith(body));
      const outcome = await runScenario(
        inputFor(surface, site.origin, { steps: [], language: null }),
      );
      expect(outcome.steps[1]?.reason).toBe("covered");
      expect(outcomeReasons(outcome)).not.toContain("element_not_found");
      expect(await presses(page)).toBe(0);
    },
    TIMEOUT,
  );
});

/** A sheet whose close control counts its presses on `window.closes`. */
const COUNTED_SHEET = `<div id="sheet" role="dialog" aria-modal="true" style="position:fixed;inset:0;background:#fff"><button id="close" onclick="window.closes=(window.closes||0)+1;document.getElementById('sheet').remove()">Close</button></div>`;

async function closes(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { closes?: number }).closes ?? 0);
}

/** A handler that answers each path with its own body, inside the page's main element. */
function pageByPath(bodies: Record<string, string>): Handler {
  return (req, res) => {
    const pathname = new URL(req.url ?? "/", "http://x").pathname;
    const body = bodies[pathname] ?? bodies["/"] ?? "";
    html(
      res,
      `<style>body{margin:0;font:16px sans-serif}</style><main><h1>Shop</h1>${body}</main>`,
    );
  };
}

describe("a payment page under a sheet", () => {
  it(
    "the payment form latches the phase before the entry step may press, so nothing is pressed",
    async () => {
      const body = `<form><label>رقم البطاقة <input autocomplete="cc-number" name="card"></label></form>${COUNTED_SHEET}`;
      const { site, surface, page } = await openPage(pageWith(body));
      const outcome = await runScenario(
        inputFor(surface, site.origin, {
          steps: [
            approved(
              step({
                id: "close-sheet",
                expect: { css: "#sheet" },
                do: [{ press: { css: "#close" } }],
              }),
            ),
          ],
          language: null,
        }),
      );
      expect(surface.phaseController.current).toBe("payment-latched");
      expect(await closes(page)).toBe(0);
      expect(outcome.entry.filter((record) => record.outcome === "done")).toEqual([]);
    },
    TIMEOUT,
  );
});

/** Opens the sheet on the second page read (the product page), after that page was read clear and before the press. */
function opensSheetAfterRead(surface: WebSurface, page: Page, sheet: string): void {
  const original = surface.cover.bind(surface);
  let reads = 0;
  let opened = false;
  surface.cover = async () => {
    reads += 1;
    const reading = await original();
    if (reading === null && !opened && reads === 2) {
      opened = true;
      await page.evaluate((markup: string) => {
        document.querySelector("main")?.setAttribute("inert", "");
        document.body.insertAdjacentHTML("beforeend", markup);
      }, sheet);
    }
    return reading;
  };
}

const PRODUCT_PATHS = pageByPath({
  "/": "<p>home</p>",
  "/product": `<button onclick="window.presses=(window.presses||0)+1">Add to cart</button>`,
});

/** The sheet's close also takes the page out of `inert`, as a store does when its sheet closes. */
const RESTORING_SHEET = `<div id="sheet" role="dialog" aria-modal="true" style="position:fixed;inset:0;background:#fff"><button id="close" onclick="document.querySelector('main').removeAttribute('inert');document.getElementById('sheet').remove()">Close</button></div>`;

const ROLE_MAP = {
  elements: {
    "product.add_to_cart": { page: "product", find: { role: "button", name: "Add to cart" } },
  },
} as unknown as MeyarMap;

describe("a sheet that opens after the page was read", () => {
  it(
    "with an approved step it is closed, and the button under the inert page is pressed once",
    async () => {
      const { site, surface, page } = await openPage(PRODUCT_PATHS);
      opensSheetAfterRead(surface, page, RESTORING_SHEET);
      const outcome = await runScenario({
        ...inputFor(
          surface,
          site.origin,
          {
            steps: [
              approved(
                step({
                  id: "close-sheet",
                  expect: { css: "#sheet" },
                  do: [{ press: { css: "#close" } }],
                }),
              ),
            ],
            language: null,
          },
          [
            { verb: "open", target: "/", page: "home", variant: null },
            { verb: "open", target: "/product", page: "product", variant: null },
            { verb: "add_to_cart", target: null, page: null, variant: null },
          ],
        ),
        map: ROLE_MAP,
      });
      expect(outcome.blocking).toBeNull();
      expect(
        outcome.entry.filter((record) => record.outcome === "done").map((record) => record.id),
      ).toEqual(["close-sheet"]);
      expect(await presses(page)).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "with no step the press step ends as covered, not as element_not_found",
    async () => {
      const { site, surface, page } = await openPage(PRODUCT_PATHS);
      opensSheetAfterRead(surface, page, RESTORING_SHEET);
      const outcome = await runScenario({
        ...inputFor(surface, site.origin, { steps: [], language: null }, [
          { verb: "open", target: "/", page: "home", variant: null },
          { verb: "open", target: "/product", page: "product", variant: null },
          { verb: "add_to_cart", target: null, page: null, variant: null },
        ]),
        map: ROLE_MAP,
      });
      expect(outcome.steps[2]).toMatchObject({ outcome: "failed", reason: "covered" });
      expect(outcome.blocking).toEqual({ kind: "covered", element: "product.add_to_cart" });
      expect(await presses(page)).toBe(0);
    },
    TIMEOUT,
  );
});

const SHEET_CLOSE = (id: string, label: string, language: string): EntryStep =>
  approved(
    step({
      id,
      language,
      expect: { css: "#sheet" },
      do: [{ press: { css: `#${label}` } }],
    }),
  );

describe("the rest of the entry steps inside a journey", () => {
  it(
    "a rule that needed the page after the covered press is could-not-test, reason covered",
    async () => {
      const { site, surface } = await openPage(pageWith(`${BUTTON}${SHEET}`));
      const outcome = await runScenario(
        inputFor(surface, site.origin, { steps: [], language: null }),
      );
      expect(outcome.blocking).toEqual({ kind: "covered", element: "product.add_to_cart" });
      const rule = pack.rules.find((candidate) => candidate.needs.length > 0);
      if (rule === undefined) throw new Error("the pack has no rule with needs");
      const map = {
        elements: Object.fromEntries(
          rule.needs.map((need) => [
            need.element,
            { page: "cart", find: { css: `#${need.element.replace(/\W/gu, "-")}` } },
          ]),
        ),
      } as unknown as MeyarMap;
      const result = evaluateRule(rule, {
        map,
        constants: new Map(),
        profile: normalizeProfile({ countries: ["SA"], languages: ["ar"] }),
        observations: outcome.observations,
        blocking: outcome.blocking,
      });
      expect(result).toMatchObject({ status: "could_not_test", reason: "covered" });
    },
    TIMEOUT,
  );

  it(
    "a dimmed page keeps the reading of a price that is still readable",
    async () => {
      const body = `<span id="price">SAR 100</span><div style="position:fixed;inset:0;background:rgba(0,0,0,.5)"></div><button id="add">Add to cart</button>`;
      const { site, surface } = await openPage(pageWith(body));
      const map = {
        elements: { "product.price": { page: "product", find: { css: "#price" } } },
      } as unknown as MeyarMap;
      const outcome = await runScenario({
        ...inputFor(surface, site.origin, { steps: [], language: null }, [
          { verb: "open", target: "/", page: "product", variant: null },
        ]),
        map,
        needsByPage: new Map([["product", ["product.price"]]]),
      });
      expect(outcome.covers.length).toBeGreaterThan(0);
      expect(outcome.observations.get("product")?.get("product.price")?.state).toBe("found");
    },
    TIMEOUT,
  );

  it(
    "a piece of a journey that begins in English reads no element that only the Arabic rules need (T133)",
    async () => {
      const { site, surface } = await openPage(pageWith(`<span id="price">SAR 100</span>`));
      const read = async (switchedTo: string | null) => {
        const outcome = await runScenario({
          ...inputFor(surface, site.origin, { steps: [], language: null }, [
            { verb: "open", target: "/", page: "product", variant: null },
          ]),
          map: {
            elements: { "product.price": { page: "product", find: { css: "#price" } } },
          } as unknown as MeyarMap,
          needsByPage: new Map([["product", ["product.price"]]]),
          needLanguages: new Map([["product.price", ["ar"]]]),
          switchedTo,
        });
        return outcome.observations.get("product")?.get("product.price")?.state;
      };
      const steps = [
        { verb: "switch_language", target: "ar", page: null, variant: null },
        { verb: "switch_language", target: "en", page: null, variant: null },
      ] as const;
      expect(languageAfter(steps)).toBe("en");
      expect(languageAfter([])).toBeNull();
      expect(await read(languageAfter(steps))).toBeUndefined();
      expect(await read("ar")).toBe("found");
      expect(await read(null)).toBe("found");
    },
    TIMEOUT,
  );

  it(
    "an entry step that reloads the page in another language is followed by the new page for the press",
    async () => {
      const arabic = `<div id="sheet" role="dialog" aria-modal="true" style="position:fixed;inset:0;background:#fff"><a id="en" href="/en">English</a></div><button id="add">أضف إلى السلة</button>`;
      const english = `<button id="add" onclick="window.presses=(window.presses||0)+1">Add to cart</button>`;
      const site = await startSite(pageByPath({ "/": arabic, "/en": english }));
      openSites.push(site);
      const session = await createBrowserSession({
        scope: createSiteScope(site.origin),
        startUrl: site.origin,
        productName: "sell-ready-test",
        productVersion: "1.2.3",
        sandbox: false,
        settleMs: 100,
      });
      openSessions.push(session);
      await session.page.setViewportSize({ width: 1000, height: 844 });
      await session.goto(site.origin);
      const surface = new WebSurface(session);
      const outcome = await runScenario(
        inputFor(
          surface,
          site.origin,
          {
            steps: [
              approved(
                step({
                  id: "lang-en",
                  kind: "language",
                  value: "English",
                  expect: { css: "#sheet" },
                  do: [{ press: { css: "#en" } }],
                }),
              ),
            ],
            language: null,
          },
          [{ verb: "add_to_cart", target: null, page: null, variant: null }],
        ),
      );
      expect(outcome.blocking).toBeNull();
      expect(
        outcome.entry.filter((record) => record.outcome === "done").map((record) => record.id),
      ).toEqual(["lang-en"]);
      expect(session.page.url()).toMatch(/\/en$/u);
      expect(await presses(session.page)).toBe(1);
    },
    TIMEOUT,
  );

  it.each([
    ["the journey's own language, English", "en", undefined, "en-close"],
    ["the plan's language when the journey has none, Arabic", undefined, "ar", "ar-close"],
  ])(
    "with %s only that step acts",
    async (_name, journeyLanguage, planLanguage, expected) => {
      const body = `<div id="sheet" role="dialog" aria-modal="true" style="position:fixed;inset:0;background:#fff"><button id="close-en" onclick="document.getElementById('sheet').remove()">Close</button><button id="close-ar" onclick="document.getElementById('sheet').remove()">إغلاق</button></div>`;
      const { site, surface } = await openPage(pageWith(body));
      const outcome = await runScenario(
        inputFor(
          surface,
          site.origin,
          {
            steps: [
              SHEET_CLOSE("en-close", "close-en", "en"),
              SHEET_CLOSE("ar-close", "close-ar", "ar"),
            ],
            language: planLanguage ?? null,
          },
          [{ verb: "open", target: "/", page: "product", variant: null }],
          journeyLanguage,
        ),
      );
      expect(
        outcome.entry.filter((record) => record.outcome === "done").map((record) => record.id),
      ).toEqual([expected]);
    },
    TIMEOUT,
  );

  it(
    "runChecks with no entry steps on a covered page records the cover with a photo that exists, and no entry",
    async () => {
      const site = await startSite(pageWith(`${BUTTON}${SHEET}`));
      openSites.push(site);
      const dir = await mkdtemp(path.join(tmpdir(), "entry-run-"));
      try {
        const report = await runChecks({
          storeUrl: site.origin,
          pack,
          map: MAP,
          scenarios: [SCENARIO],
          profile: { countries: ["SA"], languages: ["ar"] },
          version: "0.0.0-test",
          maxMinutes: 1,
          sandbox: false,
          settleMs: 100,
          evidenceDir: dir,
          entrySteps: [],
        });
        expect(report.entry).toBeUndefined();
        expect(report.covers?.length ?? 0).toBeGreaterThan(0);
        const photo = report.covers?.[0]?.photo;
        expect(photo).toEqual(expect.any(String));
        if (typeof photo !== "string") throw new Error("the cover has no photo");
        expect(fs.existsSync(path.join(dir, ...photo.split("/")))).toBe(true);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
    TIMEOUT,
  );
});

describe("the demo store's entry popups, with an approved step each", () => {
  it(
    "language-sheet: the English step closes the sheet on the first page",
    async () => {
      const store: RunningDemoStore = await startDemoStore({ variants: ["language-sheet"] });
      openStores.push(store);
      const { surface } = await openDemo(store.address);
      const outcome = await runScenario({
        surface,
        scenario: {
          ...SCENARIO,
          steps: [{ verb: "open", target: "/", page: "home", variant: null }],
          language: "en",
        },
        pack,
        map: MAP,
        needsByPage: new Map(),
        storeUrl: new URL(store.address),
        deadline: Date.now() + 25_000,
        entry: {
          steps: [
            approved(
              step({
                id: "language-ar",
                kind: "language",
                value: "Arabic",
                language: "ar",
                expect: { css: "[data-entry-sheet]" },
                do: [{ press: { role: "button", name: "السعودية - العربية" } }],
              }),
            ),
            approved(
              step({
                id: "language-en",
                kind: "language",
                value: "English",
                language: "en",
                expect: { css: "[data-entry-sheet]" },
                do: [{ press: { role: "button", name: "Saudi Arabia - English" } }],
              }),
            ),
          ],
          language: null,
        },
      });
      expect(
        outcome.entry.filter((record) => record.outcome === "done").map((record) => record.id),
      ).toEqual(["language-en"]);
    },
    TIMEOUT,
  );

  it(
    "newsletter-late: the late newsletter on the product page is closed by its approved step",
    async () => {
      const store: RunningDemoStore = await startDemoStore({ variants: ["newsletter-late"] });
      openStores.push(store);
      const { surface } = await openDemo(store.address);
      const outcome = await runScenario({
        surface,
        scenario: {
          ...SCENARIO,
          steps: [
            { verb: "open", target: "/product/dates-sukkari", page: "product", variant: null },
          ],
        },
        pack,
        map: MAP,
        needsByPage: new Map(),
        storeUrl: new URL(store.address),
        deadline: Date.now() + 25_000,
        entry: {
          steps: [
            approved(
              step({
                id: "newsletter-close",
                expect: { css: "[data-entry-newsletter] .entry-sheet" },
                do: [{ press: { role: "button", name: "إغلاق" } }],
              }),
            ),
          ],
          language: null,
        },
      });
      expect(
        outcome.entry.filter((record) => record.outcome === "done").map((record) => record.id),
      ).toEqual(["newsletter-close"]);
      expect(store.state.entry.closed).toBe(1);
    },
    TIMEOUT,
  );
});
