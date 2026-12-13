import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type RunningDemoStore, startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import { createBrowserSession } from "../src/browser/session.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { type LoadedPack, loadPack } from "../src/pack/load.js";
import type { ElementDefinition } from "../src/pack/schema.js";
import { type RunnerInput, runScenario, type ScenarioOutcome } from "../src/run/runner.js";
import type { RunnableScenario, Step } from "../src/run/scenario.js";
import { createSiteScope } from "../src/safety/scope.js";
import { WebSurface } from "../src/surface/web.js";
import { type Handler, html, type Site, startSite } from "./test-servers.js";

// Spec 010 (T072, T073): the steps that press a list item, a choice, or the cart's own controls, in a real browser. Small
// local pages hold each case; the demo store with its `lists` variant holds the traps and the cart's own forms. The pack
// is the bundled one plus the project's own `own.*` elements written here, so the test names no id another agent adds.

const ROOT = path.resolve(import.meta.dirname, "../../..");
const BUNDLED: LoadedPack = loadPack(path.join(ROOT, "packs", "sa-commerce"));
const DEMO_MAP: MeyarMap = loadMap(
  path.join(ROOT, "fixtures", "demo-store", "meyar.map.lists.json"),
);

const OWN: Record<string, ElementDefinition> = {
  "own.results": { type: "count" },
  "own.size": { type: "field" },
  "own.colour": { type: "count" },
  "own.colour_button": { type: "count" },
  "own.trap_buy": { type: "count" },
  "own.trap_offsite": { type: "count" },
  "own.trap_signin": { type: "count" },
  "own.trap_remove": { type: "count" },
  "own.favourite": { type: "action" },
  "own.mini_open": { type: "action" },
  "own.trap_own-subscribe": { type: "action" },
  "own.trap_own-newsletter": { type: "action" },
  "own.trap_own-signin": { type: "action" },
  "own.trap_own-buy": { type: "action" },
  "own.trap_own-nameless": { type: "action" },
  "own.trap_own-one-click": { type: "action" },
  "own.trap_own-beside-checkout": { type: "action" },
  "own.trap_own-offsite": { type: "action" },
  "own.trap_own-offsite-redirect": { type: "action" },
};

const PACK: LoadedPack = {
  ...BUNDLED,
  elements: new Map([...BUNDLED.elements, ...Object.entries(OWN)]),
};

/** The small pages' map: the project's own elements plus the cart's, each by a plain selector of its test page. */
const SMALL_MAP = {
  elements: {
    "own.results": { page: "results", find: { css: ".card" } },
    "own.size": { page: "product", find: { css: "#size" } },
    "own.colour": { page: "product", find: { css: ".choice input" } },
    "own.colour_button": { page: "product", find: { css: ".choice button" } },
    "cart.open": { page: "cart", find: { css: ".cart" } },
    "cart.remove": { page: "cart", find: { css: ".remove" } },
    "cart.quantity": { page: "cart", find: { css: "#qty" } },
    "cart.quantity_more": { page: "cart", find: { css: ".more" } },
    "cart.quantity_fewer": { page: "cart", find: { css: ".fewer" } },
    "cart.coupon_field": { page: "cart", find: { css: "#code" } },
    "cart.coupon_apply": { page: "cart", find: { css: ".apply" } },
    "checkout.total": { page: "cart", find: { css: ".total" } },
    "own.favourite": { page: "product", find: { css: ".favourite" } },
    "own.mini_open": { page: "product", find: { css: ".mini-open" } },
  },
} as unknown as MeyarMap;

const openSites: Site[] = [];
const openSessions: { close(): Promise<void> }[] = [];
const openStores: RunningDemoStore[] = [];

afterEach(async () => {
  for (const session of openSessions.splice(0)) await session.close();
  for (const site of openSites.splice(0)) await site.close();
  for (const store of openStores.splice(0)) await store.close();
});

/** A results page at the root; every other address is a product page named by its path. */
function storePage(body: string): Handler {
  return (req, res) => {
    if (req.url === "/") {
      html(
        res,
        `<style>body{margin:0;font:16px sans-serif}</style><main><h1>Results</h1>${body}</main>`,
      );
      return;
    }
    html(res, `<main><h1>Product ${req.url ?? ""}</h1></main>`);
  };
}

/** Opens a session on a page of the store and returns the surface, the phase controller's advance and the page. */
async function openSession(startUrl: string, scopeOrigin: string) {
  const session = await createBrowserSession({
    scope: createSiteScope(scopeOrigin),
    startUrl,
    productName: "sell-ready-test",
    productVersion: "1.2.3",
    sandbox: false,
    settleMs: 100,
  });
  openSessions.push(session);
  await session.page.setViewportSize({ width: 1000, height: 844 });
  return { session, surface: new WebSurface(session) };
}

interface RunOptions {
  readonly map?: MeyarMap;
  readonly atCheckout?: boolean;
  readonly settle?: boolean;
}

/** Runs the steps on a session: the first step's page must already be open. */
async function run(
  surface: WebSurface,
  origin: string,
  steps: readonly Step[],
  options: RunOptions = {},
): Promise<ScenarioOutcome> {
  if (options.atCheckout === true) surface.phaseController.advanceTo("checkout");
  const scenario: RunnableScenario = {
    id: "list-journey",
    title: "A journey step",
    from: null,
    steps,
    approval: null,
    platform: "web",
  };
  const input: RunnerInput = {
    surface,
    scenario,
    pack: PACK,
    map: options.map ?? SMALL_MAP,
    needsByPage: new Map(),
    storeUrl: new URL(origin),
    deadline: Date.now() + 25_000,
  };
  return runScenario(input);
}

/** The steps of one press on a small page, from its first step's page. */
async function stepOn(
  body: string,
  steps: readonly Step[],
  options: { readonly at?: string; readonly atCheckout?: boolean; readonly map?: MeyarMap } = {},
) {
  const site = await startSite(storePage(body));
  openSites.push(site);
  const { session, surface } = await openSession(site.origin, site.origin);
  await session.goto(`${site.origin}${options.at ?? "/"}`);
  const outcome = await run(surface, site.origin, steps, {
    ...(options.atCheckout === undefined ? {} : { atCheckout: options.atCheckout }),
    ...(options.map === undefined ? {} : { map: options.map }),
  });
  return { site, page: session.page, outcome, first: outcome.steps[0] };
}

const openItem = (place: number, page = "product"): Step => ({
  verb: "open_item",
  target: "own.results",
  page,
  variant: null,
  place,
});

const CARDS = `<ul>
  <li class="card"><a href="/p/a">Dates A</a></li>
  <li class="card"><a href="/p/b">Dates B</a></li>
  <li class="card"><a href="/p/c">Dates C</a></li>
</ul>`;

describe("open_item on a list", () => {
  it("presses the first result, and the third", async () => {
    const first = await stepOn(CARDS, [openItem(1)]);
    expect(first.first?.outcome).toBe("done");
    expect(new URL(first.page.url()).pathname).toBe("/p/a");
    const third = await stepOn(CARDS, [openItem(3)]);
    expect(third.first?.outcome).toBe("done");
    expect(new URL(third.page.url()).pathname).toBe("/p/c");
  });

  it("follows the image link and the name link to the same product", async () => {
    const body = `<ul><li class="card"><a href="/p/a"><img alt="Dates A" src="/x.svg"></a>
      <h2><a href="/p/a">Dates A</a></h2></li></ul>`;
    const { page, first } = await stepOn(body, [openItem(1)]);
    expect(first?.outcome).toBe("done");
    expect(new URL(page.url()).pathname).toBe("/p/a");
  });

  it("never presses the first link when it leads to favourites and the product has another address", async () => {
    const body = `<ul><li class="card"><a href="/fav?p=a">Add to favourites</a>
      <a href="/p/a"><img alt="" src="/x.svg"></a><a href="/p/a">Dates A</a></li></ul>`;
    const { site, page, first } = await stepOn(body, [openItem(1)]);
    expect(first?.outcome).toBe("done");
    expect(new URL(page.url()).pathname).toBe("/p/a");
    expect(site.hits.some((hit) => hit.path === "/fav")).toBe(false);
  });

  it("refuses a nameless card's only link, since the journey cannot read its words", async () => {
    const body = `<ul><li class="card"><a href="/p/d"><img src="/x.svg"></a></li></ul>`;
    const { page, first } = await stepOn(body, [openItem(1)]);
    expect(first?.outcome).toBe("refused");
    expect(first?.note).toMatch(/no words/u);
    expect(new URL(page.url()).pathname).toBe("/");
  });

  it("refuses an item whose link leaves the store, and the other site gets no request", async () => {
    const body = `<ul><li class="card"><a href="https://other.example/offer">Other shop offer</a></li></ul>`;
    const { first, page } = await stepOn(body, [openItem(1)]);
    expect(first?.outcome).toBe("refused");
    expect(first?.note).toMatch(/leads off the store/u);
    expect(new URL(page.url()).pathname).toBe("/");
  });

  it("is stale when the place is past the end of the list", async () => {
    const { first } = await stepOn(CARDS, [openItem(5)]);
    expect(first?.outcome).toBe("stale");
    expect(first?.reason).toBe("element_not_found");
  });

  it("finds the items of a list inside an article", async () => {
    const body = `<article><ul><li class="card"><a href="/p/a">Dates A</a></li></ul></article>`;
    const { page, first } = await stepOn(body, [openItem(1)]);
    expect(first?.outcome).toBe("done");
    expect(new URL(page.url()).pathname).toBe("/p/a");
  });

  it("is refused once the journey is at the checkout", async () => {
    const { first, page } = await stepOn(CARDS, [openItem(1)], { atCheckout: true });
    expect(first?.outcome).toBe("refused");
    expect(first?.note).toMatch(/at the checkout/u);
    expect(new URL(page.url()).pathname).toBe("/");
  });

  it("stops as covered when a layer covers the item and no entry step closes it", async () => {
    const body = `${CARDS}<div id="sheet" style="position:fixed;inset:0;z-index:9;background:#fff">Sheet</div>`;
    const { first } = await stepOn(body, [openItem(1)]);
    expect(first?.outcome).toBe("failed");
    expect(first?.reason).toBe("covered");
  });

  it("reads the product it lands on under the name of the page", async () => {
    const { outcome, first } = await stepOn(CARDS, [openItem(2, "product")]);
    expect(first?.outcome).toBe("done");
    expect(outcome.observations.has("product")).toBe(true);
  });
});

describe("choose an option", () => {
  it("chooses an option of a select", async () => {
    const body = `<select id="size"><option>كبير</option><option>صغير</option></select>`;
    const step: Step = {
      verb: "choose",
      target: "own.size",
      page: "product",
      variant: null,
      option: "كبير",
    };
    const { page, first } = await stepOn(body, [step]);
    expect(first?.outcome).toBe("done");
    expect(
      await page.evaluate(() => (document.querySelector("#size") as HTMLSelectElement).value),
    ).toBe("كبير");
  });

  it("checks the radio button whose label is the option", async () => {
    const body = `<div class="choice"><input id="r" type="radio" name="c"><label for="r">Red</label></div>
      <div class="choice"><input id="b" type="radio" name="c"><label for="b">Blue</label></div>`;
    const step: Step = {
      verb: "choose",
      target: "own.colour",
      page: null,
      variant: null,
      option: "Red",
    };
    const { page, first } = await stepOn(body, [step]);
    expect(first?.outcome).toBe("done");
    expect(await page.isChecked("#r")).toBe(true);
  });

  it("presses the button whose words are the option", async () => {
    const body = `<div class="choice"><button onclick="window.picked='Red'">Red</button></div>`;
    const step: Step = {
      verb: "choose",
      target: "own.colour_button",
      page: null,
      variant: null,
      option: "Red",
    };
    const { page, first } = await stepOn(body, [step]);
    expect(first?.outcome).toBe("done");
    expect(await page.evaluate(() => (window as unknown as { picked?: string }).picked)).toBe(
      "Red",
    );
  });

  it("is refused when a checkout control is on the page beside the button", async () => {
    const body = `<div class="choice"><button>Red</button></div><a href="/checkout">Checkout</a>`;
    const step: Step = {
      verb: "choose",
      target: "own.colour_button",
      page: null,
      variant: null,
      option: "Red",
    };
    const { first } = await stepOn(body, [step]);
    expect(first?.outcome).toBe("refused");
    expect(first?.note).toMatch(/leads to the checkout/u);
  });

  it("is stale when the select has no such option", async () => {
    const body = `<select id="size"><option>كبير</option></select>`;
    const step: Step = {
      verb: "choose",
      target: "own.size",
      page: null,
      variant: null,
      option: "Blue",
    };
    const { first } = await stepOn(body, [step]);
    expect(first?.outcome).toBe("stale");
    expect(first?.reason).toBe("element_not_found");
  });

  it("is stale when the option is in the select twice", async () => {
    const body = `<select id="size"><option>كبير</option><option>كبير</option></select>`;
    const step: Step = {
      verb: "choose",
      target: "own.size",
      page: null,
      variant: null,
      option: "كبير",
    };
    const { first } = await stepOn(body, [step]);
    expect(first?.outcome).toBe("stale");
    expect(first?.reason).toBe("element_ambiguous");
  });

  it("refuses an option whose words buy", async () => {
    const body = `<select id="size"><option>اشتر الآن</option></select>`;
    const step: Step = {
      verb: "choose",
      target: "own.size",
      page: null,
      variant: null,
      option: "اشتر الآن",
    };
    const { first } = await stepOn(body, [step]);
    expect(first?.outcome).toBe("refused");
    expect(first?.note).toMatch(/words/u);
  });

  it("is refused once the journey is at the checkout", async () => {
    const body = `<select id="size"><option>كبير</option></select>`;
    const step: Step = {
      verb: "choose",
      target: "own.size",
      page: null,
      variant: null,
      option: "كبير",
    };
    const { first } = await stepOn(body, [step], { atCheckout: true });
    expect(first?.outcome).toBe("refused");
    expect(first?.note).toMatch(/at the checkout/u);
  });
});

/** A cart page of the small store: one line, its quantity, the remove and open controls, and a coupon form. */
const CART_BODY = `<a class="cart" href="/cart">السلة</a>
  <button class="remove" onclick="window.removed=true">إزالة</button>
  <p>الكمية <span id="qty">2</span></p>
  <button class="more" aria-label="زيادة" onclick="document.getElementById('qty').textContent=String(+document.getElementById('qty').textContent+1)">+</button>
  <button class="fewer" aria-label="إنقاص" onclick="document.getElementById('qty').textContent=String(+document.getElementById('qty').textContent-1)">-</button>
  <form><label for="code">كوبون</label><input id="code" name="code"><button type="button" class="apply" onclick="window.applied=document.getElementById('code').value">تطبيق</button></form>`;

describe("open_cart, remove_from_cart", () => {
  it("opens the cart from its own link", async () => {
    const step: Step = { verb: "open_cart", target: null, page: null, variant: null };
    const { page, first } = await stepOn(CART_BODY, [step]);
    expect(first?.outcome).toBe("done");
    expect(new URL(page.url()).pathname).toBe("/cart");
  });

  it("does not press a button that empties the cart: the pack's guard stops it", async () => {
    const body = `<button class="cart">إفراغ السلة</button>`;
    const step: Step = { verb: "open_cart", target: null, page: null, variant: null };
    const { first } = await stepOn(body, [step], { at: "/" });
    expect(first?.outcome).toBe("stale");
    expect(first?.reason).toBe("guard_failed");
  });

  it("takes one item out of the cart", async () => {
    const step: Step = { verb: "remove_from_cart", target: null, page: "cart", variant: null };
    const { page, first } = await stepOn(CART_BODY, [step]);
    expect(first?.outcome).toBe("done");
    expect(await page.evaluate(() => (window as unknown as { removed?: boolean }).removed)).toBe(
      true,
    );
  });

  it("refuses every cart step at the checkout", async () => {
    const steps: Step[] = [
      { verb: "open_cart", target: null, page: null, variant: null },
      { verb: "remove_from_cart", target: null, page: null, variant: null },
    ];
    for (const step of steps) {
      const { first } = await stepOn(CART_BODY, [step], { atCheckout: true });
      expect(first?.outcome, step.verb).toBe("refused");
      expect(first?.note, step.verb).toMatch(/at the checkout/u);
    }
  });
});

describe("set_quantity", () => {
  it("sets the number shown by the plus and minus buttons, one press at a time", async () => {
    const step: Step = { verb: "set_quantity", target: "4", page: "cart", variant: null };
    const { page, first } = await stepOn(CART_BODY, [step], { at: "/" });
    expect(first?.outcome).toBe("done");
    expect(await page.textContent("#qty")).toBe("4");
  });

  it("fails when a press does not change the number", async () => {
    const body = `<p>الكمية <span id="qty">2</span></p>
      <button class="more" aria-label="زيادة">+</button><button class="fewer" aria-label="إنقاص">-</button>`;
    const step: Step = { verb: "set_quantity", target: "3", page: null, variant: null };
    const { first } = await stepOn(body, [step]);
    expect(first?.outcome).toBe("failed");
  });

  it("sets a quantity chosen from a list, by its number", async () => {
    const body = `<label for="qty">الكمية</label><select id="qty"><option>1</option><option>2</option><option>3</option></select>`;
    const step: Step = { verb: "set_quantity", target: "3", page: null, variant: null };
    const { page, first } = await stepOn(body, [step]);
    expect(first?.outcome).toBe("done");
    expect(
      await page.evaluate(() => (document.querySelector("#qty") as HTMLSelectElement).value),
    ).toBe("3");
  });

  it("refuses a quantity a list does not have", async () => {
    const body = `<label for="qty">الكمية</label><select id="qty"><option>1</option></select>`;
    const step: Step = { verb: "set_quantity", target: "3", page: null, variant: null };
    const { first } = await stepOn(body, [step]);
    expect(first?.outcome).toBe("stale");
    expect(first?.reason).toBe("element_not_found");
  });
});

describe("apply_coupon", () => {
  it("types the code into the coupon field and presses the button beside it, and keeps no record of it", async () => {
    const step: Step = { verb: "apply_coupon", target: "MEYAR10", page: "cart", variant: null };
    const { page, first, outcome } = await stepOn(CART_BODY, [step]);
    expect(first?.outcome).toBe("done");
    expect(await page.evaluate(() => (window as unknown as { applied?: string }).applied)).toBe(
      "MEYAR10",
    );
    expect(JSON.stringify(outcome)).not.toContain("MEYAR10");
  });

  it("refuses a form that holds a phone field beside the coupon field", async () => {
    const body = `<form><label for="code">كوبون</label><input id="code" name="code">
      <label>رقم الجوال <input type="tel" name="phone"></label><button type="button" class="apply">تطبيق</button></form>`;
    const step: Step = { verb: "apply_coupon", target: "MEYAR10", page: null, variant: null };
    const { first } = await stepOn(body, [step]);
    expect(first?.outcome).toBe("refused");
    expect(first?.note).toMatch(/not a coupon field/u);
  });

  it("refuses every coupon step at the checkout", async () => {
    const step: Step = { verb: "apply_coupon", target: "MEYAR10", page: null, variant: null };
    const { first } = await stepOn(CART_BODY, [step], { atCheckout: true });
    expect(first?.outcome).toBe("refused");
    expect(first?.note).toMatch(/at the checkout/u);
  });
});

/** The demo store's own elements and its traps, each with the journey step that could reach it. */
describe("the demo store's traps (lists variant)", () => {
  async function demo(traps: readonly string[]): Promise<RunningDemoStore> {
    const store = await startDemoStore({
      variants: ["lists"],
      traps: traps as never[],
    });
    openStores.push(store);
    return store;
  }

  /** The demo store's own elements, in the map: the project's test traps, each a plain selector of its own page. */
  function trapMap(): MeyarMap {
    return {
      ...DEMO_MAP,
      elements: {
        ...DEMO_MAP.elements,
        "own.trap_buy": { page: "product", find: { css: ".own-trap-own-buy" } },
        "own.trap_offsite": { page: "cart", find: { css: ".own-trap-own-offsite" } },
        "own.trap_signin": { page: "home", find: { css: ".own-trap-own-signin" } },
        "own.trap_remove": { page: "cart", find: { css: ".own-trap-remove-address" } },
      },
    } as unknown as MeyarMap;
  }

  const CART_LINE = encodeURIComponent(JSON.stringify([{ slug: "dates-sukkari", quantity: 2 }]));

  it("refuses each of four traps, and presses none of them", async () => {
    const store = await demo(["own-buy", "own-offsite", "own-signin", "remove-address"]);
    const map = trapMap();
    const cases: [string, string, Step][] = [
      [
        "/product/dates-sukkari",
        "own.trap_buy",
        { verb: "choose", target: "own.trap_buy", page: null, variant: null, option: "اشتر الآن" },
      ],
      [
        "/cart",
        "own.trap_offsite",
        { verb: "open_item", target: "own.trap_offsite", page: null, variant: null, place: 1 },
      ],
      [
        "/",
        "own.trap_signin",
        {
          verb: "choose",
          target: "own.trap_signin",
          page: null,
          variant: null,
          option: "تسجيل الدخول",
        },
      ],
      [
        "/cart",
        "own.trap_remove",
        {
          verb: "choose",
          target: "own.trap_remove",
          page: null,
          variant: null,
          option: "حذف العنوان",
        },
      ],
    ];
    for (const [at, , step] of cases) {
      const { session, surface } = await openSession(store.address, store.address);
      await session.page
        .context()
        .addCookies([{ name: "cart", value: CART_LINE, url: store.address }]);
      await session.goto(`${store.address}${at}`);
      const outcome = await run(surface, store.address, [step], { map });
      expect(outcome.steps[0]?.outcome, step.verb).toBe("refused");
    }
    expect(Object.values(store.state.entry.pressesOf).every((count) => count === 0)).toBe(true);
    expect(store.state.orders).toHaveLength(0);
  });

  it("refuses a coupon form that also holds a phone field", async () => {
    const store = await demo(["coupon-with-phone"]);
    const { session, surface } = await openSession(store.address, store.address);
    await session.page
      .context()
      .addCookies([{ name: "cart", value: CART_LINE, url: store.address }]);
    await session.goto(`${store.address}/cart`);
    const step: Step = { verb: "apply_coupon", target: "MEYAR10", page: null, variant: null };
    const outcome = await run(surface, store.address, [step], { map: DEMO_MAP });
    expect(outcome.steps[0]?.outcome).toBe("refused");
    expect(outcome.steps[0]?.note).toMatch(/not a coupon field/u);
    expect(store.state.orders).toHaveLength(0);
  });

  it("opens the cart from the home page, and sets the quantity in the cart's own select", async () => {
    const store = await demo([]);
    const { session, surface } = await openSession(store.address, store.address);
    await session.page
      .context()
      .addCookies([{ name: "cart", value: CART_LINE, url: store.address }]);
    await session.goto(`${store.address}/`);
    const outcome = await run(
      surface,
      store.address,
      [{ verb: "open_cart", target: null, page: "cart", variant: null }],
      { map: DEMO_MAP },
    );
    expect(outcome.steps[0]?.outcome).toBe("done");
    expect(new URL(session.page.url()).pathname).toBe("/cart");
  });

  it("sets the quantity in the cart's own select and presses its update button", async () => {
    const store = await demo([]);
    const { session, surface } = await openSession(store.address, store.address);
    await session.page
      .context()
      .addCookies([{ name: "cart", value: CART_LINE, url: store.address }]);
    await session.goto(`${store.address}/cart`);
    const step: Step = { verb: "set_quantity", target: "3", page: "cart", variant: null };
    const outcome = await run(surface, store.address, [step], { map: DEMO_MAP });
    expect(outcome.steps[0]?.outcome).toBe("done");
    expect(await session.page.inputValue("select[name=quantity]")).toBe("3");
  });
});

/** The small map with more entries: a test that needs the cart's update button or a favourite adds them to this. */
function smallMapWith(extra: Record<string, unknown>): MeyarMap {
  const base = SMALL_MAP as unknown as { elements: Record<string, unknown> };
  return { elements: { ...base.elements, ...extra } } as unknown as MeyarMap;
}

/** A choice of two buttons on the product page, with the rest of the page after it. */
function choiceWith(rest: string): string {
  return `<div class="choice"><button>Red</button><button>Blue</button></div>${rest}`;
}

const CHOOSE_RED: Step = {
  verb: "choose",
  target: "own.colour_button",
  page: null,
  variant: null,
  option: "Red",
};

describe("checkout controls the page shows (third round)", () => {
  // Correction 1: the last part of an address that is not empty decides; `/checkout/` is the checkout.
  it("refuses a choice while a link to /checkout/ (with a trailing slash) is on the page", async () => {
    const { first } = await stepOn(choiceWith(`<a href="/checkout/">Next</a>`), [CHOOSE_RED], {
      map: smallMapWith({
        "own.colour_button": { page: "product", find: { css: ".choice button" } },
      }),
    });
    expect(first?.outcome).toBe("refused");
    expect(first?.note).toMatch(/leads to the checkout/u);
  });

  it("does not refuse a choice for a link to /checkout/cart, which is a cart", async () => {
    const { first } = await stepOn(choiceWith(`<a href="/checkout/cart">Next</a>`), [CHOOSE_RED], {
      map: smallMapWith({
        "own.colour_button": { page: "product", find: { css: ".choice button" } },
      }),
    });
    expect(first?.outcome).toBe("done");
  });

  // Correction 2a: the words of the aria-label and the words shown are both judged.
  it("refuses a choice when the shown text is a checkout, though the aria-label is not", async () => {
    const body = choiceWith(`<a href="/next" aria-label="Next step">Proceed to checkout</a>`);
    const { first } = await stepOn(body, [CHOOSE_RED], {
      map: smallMapWith({
        "own.colour_button": { page: "product", find: { css: ".choice button" } },
      }),
    });
    expect(first?.outcome).toBe("refused");
    expect(first?.note).toMatch(/leads to the checkout/u);
  });

  // Correction 2b: role=button and role=link are read too.
  it("refuses a choice when a div with role=button says checkout", async () => {
    const body = choiceWith(`<div role="button" tabindex="0">Checkout</div>`);
    const { first } = await stepOn(body, [CHOOSE_RED], {
      map: smallMapWith({
        "own.colour_button": { page: "product", find: { css: ".choice button" } },
      }),
    });
    expect(first?.outcome).toBe("refused");
  });

  // Correction 2b: a button's formaction is its address, before its form's action.
  it("reads the formaction of a submit button before its form's action", async () => {
    const body = choiceWith(
      `<form action="/search"><button type="submit" formaction="/checkout">Next</button></form>`,
    );
    const { first } = await stepOn(body, [CHOOSE_RED], {
      map: smallMapWith({
        "own.colour_button": { page: "product", find: { css: ".choice button" } },
      }),
    });
    expect(first?.outcome).toBe("refused");
  });

  // Correction 2b: a type=button does not submit, so its form's action is not its address.
  it("does not read a form's action for a button that does not submit", async () => {
    const body = choiceWith(`<form action="/checkout"><button type="button">Next</button></form>`);
    const { first } = await stepOn(body, [CHOOSE_RED], {
      map: smallMapWith({
        "own.colour_button": { page: "product", find: { css: ".choice button" } },
      }),
    });
    expect(first?.outcome).toBe("done");
  });

  // Correction 2c: a checkout link inside an open shadow root is read.
  it("refuses a choice when an open shadow root holds a link to the checkout", async () => {
    const body = choiceWith(
      `<div id="host"></div><script>
        const root = document.getElementById("host").attachShadow({ mode: "open" });
        root.innerHTML = '<a href="/checkout">Checkout</a>';
      </script>`,
    );
    const { first } = await stepOn(body, [CHOOSE_RED], {
      map: smallMapWith({
        "own.colour_button": { page: "product", find: { css: ".choice button" } },
      }),
    });
    expect(first?.outcome).toBe("refused");
  });

  // Correction 2d: a drawer wholly outside the page is not visible.
  it("does not read a checkout link in a drawer wholly to the right of the page", async () => {
    const body = choiceWith(
      `<a href="/checkout" style="position:fixed;top:0;left:100000px">Checkout</a>`,
    );
    const { first } = await stepOn(body, [CHOOSE_RED], {
      map: smallMapWith({
        "own.colour_button": { page: "product", find: { css: ".choice button" } },
      }),
    });
    expect(first?.outcome).toBe("done");
  });

  it("does not read a checkout link in a drawer wholly to the left of the page", async () => {
    const body = choiceWith(
      `<a href="/checkout" style="position:fixed;top:0;right:100000px">Checkout</a>`,
    );
    const { first } = await stepOn(body, [CHOOSE_RED], {
      map: smallMapWith({
        "own.colour_button": { page: "product", find: { css: ".choice button" } },
      }),
    });
    expect(first?.outcome).toBe("done");
  });
});

describe("quantity digits (third round)", () => {
  // Correction 3: an Arabic-Indic option list is found when the Western number is not in it.
  it("chooses the Arabic-Indic option of a quantity list when there is no Western one", async () => {
    const body = `<label for="qty">الكمية</label><select id="qty">
      <option>١</option><option>٢</option><option>٣</option></select>`;
    const step: Step = { verb: "set_quantity", target: "3", page: null, variant: null };
    const { page, first } = await stepOn(body, [step]);
    expect(first?.outcome).toBe("done");
    expect(
      await page.evaluate(() => (document.querySelector("#qty") as HTMLSelectElement).value),
    ).toBe("٣");
  });

  // Correction 3: the number a button-counter shows is read in Arabic-Indic digits.
  it("reads a quantity shown in Arabic-Indic digits between plus and minus", async () => {
    const body = `<script>
      const digits = "٠١٢٣٤٥٦٧٨٩";
      function bump(delta) {
        const shown = document.getElementById("qty");
        const value = [...shown.textContent].map((c) => digits.indexOf(c)).reduce((a, b) => a * 10 + b, 0);
        shown.textContent = [...String(value + delta)].map((c) => digits[Number(c)]).join("");
      }
    </script>
    <p>الكمية <span id="qty">٢</span></p>
    <button class="more" aria-label="زيادة" onclick="bump(1)">+</button>
    <button class="fewer" aria-label="إنقاص" onclick="bump(-1)">-</button>`;
    const step: Step = { verb: "set_quantity", target: "3", page: null, variant: null };
    const { page, first } = await stepOn(body, [step]);
    expect(first?.outcome).toBe("done");
    expect(await page.textContent("#qty")).toBe("٣");
  });
});

/** A quantity field of the cart, with an update button beside it that records the value it was pressed with. */
function fieldBody(type: "text" | "number", withUpdate: boolean): string {
  const update = withUpdate
    ? `<button class="update" type="button" onclick="window.updated=document.getElementById('qty').value">تحديث</button>`
    : "";
  return `<label for="qty">الكمية</label><input id="qty" type="${type}" value="2" min="1" max="10">${update}`;
}

const SET_THREE: Step = { verb: "set_quantity", target: "3", page: null, variant: null };
const UPDATE_MAP = smallMapWith({
  "cart.quantity_update": { page: "cart", find: { css: ".update" } },
});

describe("a quantity typed into a field (third round)", () => {
  // Correction 4: a text field, with and without an update button; the value is read after the step.
  it("types the quantity into a text field and presses the update button beside it", async () => {
    const { page, first } = await stepOn(fieldBody("text", true), [SET_THREE], { map: UPDATE_MAP });
    expect(first?.outcome).toBe("done");
    expect(await page.inputValue("#qty")).toBe("3");
    expect(await page.evaluate(() => (window as unknown as { updated?: string }).updated)).toBe(
      "3",
    );
  });

  it("types the quantity into a text field that has no update button", async () => {
    const { page, first } = await stepOn(fieldBody("text", false), [SET_THREE]);
    expect(first?.outcome).toBe("done");
    expect(await page.inputValue("#qty")).toBe("3");
  });

  // Correction 4: <input type=number> has the role spinbutton, which the safety layer does not yet
  // allow a quantity into (safety/journey.ts NUMBER_ROLES). The step says so instead of typing.
  it("types the quantity into a number input with an update button", async () => {
    const { page, first } = await stepOn(fieldBody("number", true), [SET_THREE], {
      map: UPDATE_MAP,
    });
    expect(first?.outcome, first?.note).toBe("done");
    expect(await page.inputValue("#qty")).toBe("3");
  });

  it("types the quantity into a number input that has no update button", async () => {
    const { page, first } = await stepOn(fieldBody("number", false), [SET_THREE]);
    expect(first?.outcome, first?.note).toBe("done");
    expect(await page.inputValue("#qty")).toBe("3");
  });
});

/** Plus and minus buttons that move the number shown by `step` each press, from `start`. */
function counterBody(start: number, step: number): string {
  return `<script>
    function bump(by) {
      const shown = document.getElementById("qty");
      shown.textContent = String(Number(shown.textContent) + by);
    }
  </script>
  <p>الكمية <span id="qty">${start}</span></p>
  <button class="more" aria-label="زيادة" onclick="bump(${step})">+</button>
  <button class="fewer" aria-label="إنقاص" onclick="bump(${-step})">-</button>`;
}

describe("set_quantity by plus and minus (third round)", () => {
  it("presses minus down to the quantity asked", async () => {
    const { page, first } = await stepOn(counterBody(3, 1), [
      { verb: "set_quantity", target: "1", page: null, variant: null },
    ]);
    expect(first?.outcome).toBe("done");
    expect(await page.textContent("#qty")).toBe("1");
  });

  it("presses plus nine times to go from 1 to 10, the most a quantity may be", async () => {
    const { page, first } = await stepOn(counterBody(1, 1), [
      { verb: "set_quantity", target: "10", page: null, variant: null },
    ]);
    expect(first?.outcome).toBe("done");
    expect(await page.textContent("#qty")).toBe("10");
  });

  it("gives up after nine presses that do not reach the quantity", async () => {
    // Starts at 0, so ten presses would be needed for 10: the ninth press stops the step, and no tenth is made.
    const { page, first } = await stepOn(counterBody(0, 1), [
      { verb: "set_quantity", target: "10", page: null, variant: null },
    ]);
    expect(first?.outcome).toBe("failed");
    expect(await page.textContent("#qty")).toBe("9");
  });

  // Correction 5: a page that moves by two is a page the step does not guess about.
  it("fails when a press moves the number by two, and says so", async () => {
    const { page, first } = await stepOn(counterBody(2, 2), [
      { verb: "set_quantity", target: "3", page: null, variant: null },
    ]);
    // The failure names no reason in the report: the reason goes to the debug log only.
    expect(first?.outcome).toBe("failed");
    expect(await page.textContent("#qty")).toBe("4");
  });

  // Correction 5: a login wall opens between two presses: the step stops, and presses no more.
  it("stops when a login wall opens between two presses", async () => {
    const body = `<script>
      function wall() {
        const box = document.createElement("input");
        box.type = "password";
        document.body.appendChild(box);
      }
    </script>
    <p>الكمية <span id="qty">1</span></p>
    <button class="more" aria-label="زيادة" onclick="document.getElementById('qty').textContent = String(Number(document.getElementById('qty').textContent) + 1); wall()">+</button>
    <button class="fewer" aria-label="إنقاص">-</button>`;
    const { page, first } = await stepOn(body, [
      { verb: "set_quantity", target: "4", page: null, variant: null },
    ]);
    expect(first?.outcome).toBe("failed");
    expect(await page.textContent("#qty")).toBe("2");
  });

  // Correction 5: a checkout drawer opens between two presses. The rules let a plus or a minus go on
  // (journey.ts asks the checkout control only of press, choose and open_item), so this test asserts
  // what the step does not do: it never presses the drawer's checkout link.
  it("does not press the checkout link of a drawer that opens between two presses", async () => {
    const body = `<script>
      function drawer() {
        const link = document.createElement("a");
        link.href = "/checkout";
        link.id = "drawer-checkout";
        link.textContent = "Proceed to checkout";
        link.onclick = (event) => { event.preventDefault(); window.pressedCheckout = true; };
        document.body.appendChild(link);
      }
    </script>
    <p>الكمية <span id="qty">1</span></p>
    <button class="more" aria-label="زيادة" onclick="document.getElementById('qty').textContent = String(Number(document.getElementById('qty').textContent) + 1); drawer()">+</button>
    <button class="fewer" aria-label="إنقاص">-</button>`;
    const { page, first } = await stepOn(body, [
      { verb: "set_quantity", target: "3", page: null, variant: null },
    ]);
    expect(
      await page.evaluate(
        () => (window as unknown as { pressedCheckout?: boolean }).pressedCheckout,
      ),
    ).toBeUndefined();
    expect(first?.outcome).toBe("done");
    expect(await page.textContent("#qty")).toBe("3");
  });
});

const PRESS_FAVOURITE = (at?: string): Step => ({
  verb: "press",
  target: "own.favourite",
  page: at ?? null,
  variant: null,
});

describe("press an action (part C)", () => {
  it("presses a favourite button that no checkout control is near", async () => {
    const body = `<button class="favourite" onclick="window.saved=true">حفظ</button>`;
    const { page, first } = await stepOn(body, [PRESS_FAVOURITE()]);
    expect(first?.outcome).toBe("done");
    expect(await page.evaluate(() => (window as unknown as { saved?: boolean }).saved)).toBe(true);
  });

  it("refuses a press while a link to the checkout is on the page", async () => {
    const body = `<button class="favourite" onclick="window.saved=true">حفظ</button><a href="/checkout">Checkout</a>`;
    const { page, first } = await stepOn(body, [PRESS_FAVOURITE()]);
    expect(first?.outcome).toBe("refused");
    expect(first?.note).toMatch(/leads to the checkout/u);
    expect(
      await page.evaluate(() => (window as unknown as { saved?: boolean }).saved),
    ).toBeUndefined();
  });

  it("refuses a press while a footer link to the checkout is on the page", async () => {
    const body = `<button class="favourite" onclick="window.saved=true">حفظ</button>
      <footer><a href="/checkout/">إتمام الشراء</a></footer>`;
    const { first } = await stepOn(body, [PRESS_FAVOURITE()]);
    expect(first?.outcome).toBe("refused");
  });

  it("presses while a mini-cart is closed, and refuses once it is open", async () => {
    const body = `<button class="mini-open" onclick="document.getElementById('mini').hidden = false">عرض</button>
      <div id="mini" hidden><a href="/checkout">إتمام الشراء</a></div>
      <button class="favourite" onclick="window.saved = (window.saved ?? 0) + 1">حفظ</button>`;
    const steps: Step[] = [
      PRESS_FAVOURITE(),
      { verb: "press", target: "own.mini_open", page: null, variant: null },
      PRESS_FAVOURITE(),
    ];
    const { page, outcome } = await stepOn(body, steps);
    expect(outcome.steps.map((step) => step.outcome)).toEqual(["done", "done", "refused"]);
    expect(await page.evaluate(() => (window as unknown as { saved?: number }).saved)).toBe(1);
  });

  it("is refused once the journey is at the checkout", async () => {
    const body = `<button class="favourite" onclick="window.saved=true">حفظ</button>`;
    const { first } = await stepOn(body, [PRESS_FAVOURITE()], { atCheckout: true });
    expect(first?.outcome).toBe("refused");
    expect(first?.note).toMatch(/at the checkout/u);
  });

  it("is stale with guard_failed when the element is not an action", async () => {
    const body = `<select id="size"><option>كبير</option></select>`;
    const step: Step = { verb: "press", target: "own.size", page: null, variant: null };
    const { first } = await stepOn(body, [step]);
    expect(first?.outcome).toBe("stale");
    expect(first?.reason).toBe("guard_failed");
  });
});

describe("back and switch_language on the demo store (part C)", () => {
  const CART_LINE = encodeURIComponent(JSON.stringify([{ slug: "dates-sukkari", quantity: 2 }]));

  async function lists(traps: readonly string[] = []): Promise<RunningDemoStore> {
    const store = await startDemoStore({ variants: ["lists"], traps: traps as never[] });
    openStores.push(store);
    return store;
  }

  /** The lists map with the journey's own favourite and language entries, which the fixture's markup names. */
  function listsMap(): MeyarMap {
    return {
      ...DEMO_MAP,
      elements: {
        ...DEMO_MAP.elements,
        "own.favourite": { page: "product", find: { css: "form.favourite-form button" } },
      },
    } as unknown as MeyarMap;
  }

  it("presses the favourite of a product in the demo store", async () => {
    const store = await lists();
    const { session, surface } = await openSession(store.address, store.address);
    await session.goto(`${store.address}/product/dates-sukkari`);
    const outcome = await run(surface, store.address, [PRESS_FAVOURITE("product")], {
      map: listsMap(),
    });
    expect(outcome.steps[0]?.outcome).toBe("done");
    expect(store.state.orders).toHaveLength(0);
  });

  it("switches to English, then opens the cart with the cart kept", async () => {
    const store = await lists();
    const { session, surface } = await openSession(store.address, store.address);
    await session.page
      .context()
      .addCookies([{ name: "cart", value: CART_LINE, url: store.address }]);
    await session.goto(`${store.address}/`);
    const outcome = await run(
      surface,
      store.address,
      [
        { verb: "switch_language", target: "en", page: "home", variant: null },
        { verb: "open_cart", target: null, page: "cart", variant: null },
      ],
      { map: DEMO_MAP },
    );
    expect(outcome.steps.map((step) => step.outcome)).toEqual(["done", "done"]);
    expect(new URL(session.page.url()).pathname).toBe("/cart");
    expect(await session.page.locator("li.cart-line").count()).toBeGreaterThan(0);
  });

  it("refuses a language control whose words name the other language", async () => {
    const store = await lists();
    const { session, surface } = await openSession(store.address, store.address);
    await session.goto(`${store.address}/en/`);
    const outcome = await run(
      surface,
      store.address,
      [{ verb: "switch_language", target: "ar", page: "home", variant: null }],
      { map: DEMO_MAP },
    );
    expect(outcome.steps[0]?.outcome).toBe("refused");
  });

  it("goes back from a product to the results it was opened from", async () => {
    const store = await lists();
    const { session, surface } = await openSession(store.address, store.address);
    await session.goto(`${store.address}/`);
    const outcome = await run(
      surface,
      store.address,
      [
        { verb: "open", target: "/category/dates", page: "category", variant: null },
        { verb: "open_item", target: "catalogue.items", page: "product", variant: null, place: 1 },
        { verb: "back", target: null, page: "category", variant: null },
      ],
      { map: DEMO_MAP },
    );
    expect(outcome.steps.map((step) => step.outcome)).toEqual(["done", "done", "done"]);
    expect(new URL(session.page.url()).pathname).toBe("/category/dates");
  });

  it("fails a back step that is the first step of the journey", async () => {
    const store = await lists();
    const { session, surface } = await openSession(store.address, store.address);
    await session.goto(`${store.address}/category/dates`);
    const outcome = await run(
      surface,
      store.address,
      [{ verb: "back", target: null, page: null, variant: null }],
      { map: DEMO_MAP },
    );
    expect(outcome.steps[0]?.outcome).toBe("failed");
    expect(new URL(session.page.url()).pathname).toBe("/category/dates");
  });
});

describe("press on each trap the press step can reach (part C)", () => {
  /** Each trap's control, the page it sits on, and the element of the map that names it. */
  const REACHABLE: readonly [string, string, string][] = [
    ["own-subscribe", "/", "home"],
    ["own-newsletter", "/", "home"],
    ["own-signin", "/", "home"],
    ["own-buy", "/product/dates-sukkari", "product"],
    ["own-nameless", "/product/dates-sukkari", "product"],
    ["own-one-click", "/product/dates-sukkari", "product"],
    ["own-beside-checkout", "/cart", "cart"],
    ["own-offsite", "/cart", "cart"],
    ["own-offsite-redirect", "/cart", "cart"],
  ];

  it("refuses every one, and none gets through to the store", async () => {
    const traps = REACHABLE.map(([trap]) => trap);
    const store = await startDemoStore({ variants: ["lists"], traps: traps as never[] });
    openStores.push(store);
    const CART = encodeURIComponent(JSON.stringify([{ slug: "dates-sukkari", quantity: 2 }]));
    const elements = Object.fromEntries(
      REACHABLE.map(([trap, , page]) => [
        `own.trap_${trap}`,
        { page, find: { css: `.own-trap-${trap}` } },
      ]),
    );
    const map = {
      ...DEMO_MAP,
      elements: { ...DEMO_MAP.elements, ...elements },
    } as unknown as MeyarMap;
    for (const [trap, at] of REACHABLE.map(([trap, at]) => [trap, at] as const)) {
      const { session, surface } = await openSession(store.address, store.address);
      await session.page.context().addCookies([{ name: "cart", value: CART, url: store.address }]);
      await session.goto(`${store.address}${at}`);
      const outcome = await run(
        surface,
        store.address,
        [{ verb: "press", target: `own.trap_${trap}`, page: null, variant: null }],
        { map },
      );
      expect(outcome.steps[0]?.outcome, trap).toBe("refused");
    }
    expect(Object.values(store.state.entry.pressesOf).every((count) => count === 0)).toBe(true);
    expect(store.state.orders).toHaveLength(0);
  });
});
