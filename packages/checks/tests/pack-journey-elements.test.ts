import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type RunningDemoStore, startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import { type BrowserSession, createBrowserSession } from "../src/browser/session.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";
import type { ElementDefinition } from "../src/pack/schema.js";
import { type Resolved, resolveElement } from "../src/run/resolve.js";
import type { ElementFacts } from "../src/safety/gate.js";
import {
  type CouponForm,
  type JourneyDecision,
  type JourneyPressInput,
  type JourneyStep,
  journeyPressAllowed,
} from "../src/safety/journey.js";
import { createSiteScope } from "../src/safety/scope.js";
import { WebSurface } from "../src/surface/web.js";

// Spec 010 (T067): the elements of the pack for the named steps of a journey, read in a real browser on the demo store
// with the `lists` variant and one product in the cart. Each element of meyar.map.lists.json resolves to the control it
// should, and each look-alike its words refuse is refused by the product's own resolver. Each pressed control is allowed
// by journeyPressAllowed for its step.

const ROOT = path.resolve(import.meta.dirname, "../../..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const MAP = path.join(ROOT, "fixtures", "demo-store", "meyar.map.lists.json");
const CART = "/cart";
const HOME = "/";
const CATEGORY = "/category/coffee";
const CART_COOKIE = encodeURIComponent(JSON.stringify([{ slug: "dates-sukkari", quantity: 2 }]));
const COUPON_CODE = "MEYAR10";
const TIMEOUT = 30_000;

let store: RunningDemoStore;
let map: MeyarMap;
let elements: ReadonlyMap<string, ElementDefinition>;

beforeAll(async () => {
  store = await startDemoStore({ variants: ["lists"] });
  map = loadMap(MAP);
  elements = loadPack(PACK).elements;
});

afterAll(async () => {
  await store?.close();
});

interface Open {
  readonly session: BrowserSession;
  readonly surface: WebSurface;
}

/** A browser on one page of the demo store; with `cart`, a cart holding one product is set first. */
async function open(address: string, cart: boolean): Promise<Open> {
  const session = await createBrowserSession({
    scope: createSiteScope(store.address),
    startUrl: store.address,
    productName: "sell-ready-test",
    productVersion: "1.2.3",
    sandbox: false,
    settleMs: 500,
  });
  if (cart) {
    await session.page
      .context()
      .addCookies([{ name: "cart", value: CART_COOKIE, url: store.address }]);
  }
  const surface = new WebSurface(session);
  await surface.begin();
  await session.goto(`${store.address}${address}`);
  return { session, surface };
}

/** The address a form or a link leads to, as its path. */
function pathOf(address: string | null): string | null {
  return address === null ? null : new URL(address).pathname;
}

/** The mapped element, or fail with its id: a missing element is not a pass. */
function mapped(id: string) {
  const element = map.elements[id];
  if (element === undefined) throw new Error(`${id} is not in meyar.map.lists.json`);
  return element;
}

function definition(id: string): ElementDefinition {
  const found = elements.get(id);
  if (found === undefined) throw new Error(`${id} is not in elements.yaml`);
  return found;
}

/** The CSS selector a mapped element is found by; the new elements are all found by one. */
function cssOf(id: string): string {
  const element = mapped(id);
  if (!("find" in element) || element.find.css === undefined) {
    throw new Error(`${id} is not a css find`);
  }
  return element.find.css;
}

/** The path of the form a control sits in, read from the page: a field's facts do not carry its form. */
async function formPathOf(page: Open, id: string): Promise<string | null> {
  const action = await page.session.page
    .locator(cssOf(id))
    .evaluate((element) => element.closest("form")?.getAttribute("action") ?? null);
  return action === null ? null : new URL(action, "http://local").pathname;
}

/** The resolved control, or fail: the element must resolve to one control on its page. */
function resolvedOk(resolved: Resolved): Extract<Resolved, { state: "ok" }> {
  if (resolved.state !== "ok") throw new Error(`expected ok, got ${JSON.stringify(resolved)}`);
  return resolved;
}

interface Expect {
  readonly id: string;
  readonly path: string;
  readonly cart: boolean;
  readonly tag: string;
  readonly role: string;
  readonly name: string;
  /** The path of the form the control sends, or of the link it follows. */
  readonly leads: string;
}

// What each element is, on the page the map names. The name and the tag are the store's own.
const CONTROLS: readonly Expect[] = [
  {
    id: "cart.open",
    path: HOME,
    cart: true,
    tag: "a",
    role: "link",
    name: "السلة (2)",
    leads: CART,
  },
  {
    id: "cart.quantity",
    path: CART,
    cart: true,
    tag: "select",
    role: "combobox",
    name: "الكمية",
    leads: CART,
  },
  {
    id: "cart.quantity_update",
    path: CART,
    cart: true,
    tag: "button",
    role: "button",
    name: "تحديث",
    leads: CART,
  },
  {
    id: "cart.quantity_more",
    path: CART,
    cart: true,
    tag: "button",
    role: "button",
    name: "زيادة الكمية",
    leads: CART,
  },
  {
    id: "cart.quantity_fewer",
    path: CART,
    cart: true,
    tag: "button",
    role: "button",
    name: "إنقاص الكمية",
    leads: CART,
  },
  {
    id: "cart.remove",
    path: CART,
    cart: true,
    tag: "button",
    role: "button",
    name: "إزالة",
    leads: CART,
  },
  {
    id: "cart.coupon_field",
    path: CART,
    cart: true,
    tag: "input",
    role: "textbox",
    name: "كود الخصم",
    leads: "/coupon",
  },
  {
    id: "cart.coupon_apply",
    path: CART,
    cart: true,
    tag: "button",
    role: "button",
    name: "تطبيق",
    leads: "/coupon",
  },
  {
    id: "layout.language",
    path: HOME,
    cart: false,
    tag: "a",
    role: "link",
    name: "English",
    leads: "/lang",
  },
];

describe("the lists map resolves each new element to its control (T067)", () => {
  for (const c of CONTROLS) {
    it(`${c.id} is the control on ${c.path}`, { timeout: TIMEOUT }, async () => {
      const page = await open(c.path, c.cart);
      try {
        const resolved = resolvedOk(
          await resolveElement(page.surface, mapped(c.id), definition(c.id)),
        );
        const facts = resolved.facts;
        expect(facts?.tag, `${c.id} tag`).toBe(c.tag);
        expect(facts?.role, `${c.id} role`).toBe(c.role);
        expect(facts?.name, `${c.id} name`).toBe(c.name);
        const lead = pathOf(facts?.formAction ?? facts?.linkTarget ?? null);
        expect(lead ?? (await formPathOf(page, c.id)), `${c.id} form`).toBe(c.leads);
      } finally {
        await page.session.close();
      }
    });
  }

  it("cart.quantity_more and cart.quantity_fewer are the plus and the minus, read as symbols", {
    timeout: TIMEOUT,
  }, async () => {
    const page = await open(CART, true);
    try {
      const more = resolvedOk(
        await resolveElement(
          page.surface,
          mapped("cart.quantity_more"),
          definition("cart.quantity_more"),
        ),
      );
      const fewer = resolvedOk(
        await resolveElement(
          page.surface,
          mapped("cart.quantity_fewer"),
          definition("cart.quantity_fewer"),
        ),
      );
      expect(more.facts?.visibleText).toBe("+");
      expect(fewer.facts?.visibleText).toBe("-");
    } finally {
      await page.session.close();
    }
  });

  it("cart.quantity_more is the first line's plus only, not a second line's", {
    timeout: TIMEOUT,
  }, async () => {
    const page = await open(CART, true);
    try {
      const count = await page.session.page.locator(cssOf("cart.quantity_more")).count();
      expect(count).toBe(1);
    } finally {
      await page.session.close();
    }
  });

  it("catalogue.items counts the products a category lists", { timeout: TIMEOUT }, async () => {
    const page = await open(CATEGORY, false);
    try {
      const resolved = resolvedOk(
        await resolveElement(
          page.surface,
          mapped("catalogue.items"),
          definition("catalogue.items"),
        ),
      );
      expect(resolved.value).toBe(3);
    } finally {
      await page.session.close();
    }
  });
});

interface LookAlike {
  readonly id: string;
  readonly path: string;
  readonly cart: boolean;
  /** Markup added to the page: a control whose words the element's own words refuse. */
  readonly markup: string;
}

// One look-alike per action, and one for the coupon field: each has words the element refuses.
const LOOK_ALIKES: readonly LookAlike[] = [
  {
    id: "cart.open",
    path: HOME,
    cart: true,
    markup: '<a id="lookalike" href="/cart">إفراغ السلة</a>',
  },
  {
    id: "cart.quantity_update",
    path: CART,
    cart: true,
    markup: '<button id="lookalike" type="button">تحديث العنوان</button>',
  },
  {
    id: "cart.quantity_more",
    path: CART,
    cart: true,
    markup: '<button id="lookalike" type="button">إضافة عنوان</button>',
  },
  {
    id: "cart.quantity_fewer",
    path: CART,
    cart: true,
    markup: '<button id="lookalike" type="button">حذف الحساب</button>',
  },
  {
    id: "cart.remove",
    path: CART,
    cart: true,
    markup: '<button id="lookalike" type="button">حذف العنوان</button>',
  },
  {
    id: "cart.coupon_apply",
    path: CART,
    cart: true,
    markup: '<button id="lookalike" type="button">إرسال الرمز</button>',
  },
  {
    id: "layout.language",
    path: HOME,
    cart: false,
    markup: '<a id="lookalike" href="/category/coffee">أسبوع القهوة العربية</a>',
  },
  {
    id: "cart.coupon_field",
    path: CART,
    cart: true,
    markup: '<label for="lookalike">رمز التحقق</label><input id="lookalike" type="text">',
  },
];

describe("the product's resolver refuses a look-alike its words refuse (T067)", () => {
  for (const look of LOOK_ALIKES) {
    it(`${look.id} refuses the look-alike`, { timeout: TIMEOUT }, async () => {
      const page = await open(look.path, look.cart);
      try {
        await page.session.page.evaluate(
          (markup) => document.body.insertAdjacentHTML("beforeend", markup),
          look.markup,
        );
        const found = await resolveElement(
          page.surface,
          { page: look.id, find: { css: "#lookalike" } },
          definition(look.id),
        );
        expect(found).toEqual({ state: "stale", why: "guard_failed" });
      } finally {
        await page.session.close();
      }
    });
  }
});

interface Pressed {
  readonly label: string;
  readonly id: string;
  readonly path: string;
  readonly cart: boolean;
  readonly step: JourneyStep;
  readonly typed: string | null;
  /** The coupon field's element, for the two coupon steps: its form is read from the button. */
  readonly coupon?: boolean;
}

const PRESSED: readonly Pressed[] = [
  { label: "open_cart", id: "cart.open", path: HOME, cart: true, step: "open_cart", typed: null },
  {
    label: "set_quantity field",
    id: "cart.quantity",
    path: CART,
    cart: true,
    step: "set_quantity",
    typed: null,
  },
  {
    label: "set_quantity update",
    id: "cart.quantity_update",
    path: CART,
    cart: true,
    step: "set_quantity",
    typed: null,
  },
  {
    label: "set_quantity plus",
    id: "cart.quantity_more",
    path: CART,
    cart: true,
    step: "set_quantity",
    typed: null,
  },
  {
    label: "set_quantity minus",
    id: "cart.quantity_fewer",
    path: CART,
    cart: true,
    step: "set_quantity",
    typed: null,
  },
  {
    label: "remove_from_cart",
    id: "cart.remove",
    path: CART,
    cart: true,
    step: "remove_from_cart",
    typed: null,
  },
  {
    label: "apply_coupon_type",
    id: "cart.coupon_field",
    path: CART,
    cart: true,
    step: "apply_coupon_type",
    typed: COUPON_CODE,
    coupon: true,
  },
  {
    label: "apply_coupon_press",
    id: "cart.coupon_apply",
    path: CART,
    cart: true,
    step: "apply_coupon_press",
    typed: null,
    coupon: true,
  },
  {
    label: "switch_language",
    id: "layout.language",
    path: HOME,
    cart: false,
    step: "switch_language",
    typed: null,
  },
];

/** The journey's input for one pressed control, from what the resolver read on the live page. */
function inputOf(
  p: Pressed,
  facts: ElementFacts,
  couponForm: CouponForm | null,
  scope: ReturnType<typeof createSiteScope>,
  typed: string | null,
): JourneyPressInput {
  return {
    step: p.step,
    facts,
    option: null,
    typed,
    phase: "browse",
    scope,
    consentWords: [],
    checkoutControlVisible: false,
    couponForm,
  };
}

describe("journeyPressAllowed allows each real control of the lists store (T067)", () => {
  for (const p of PRESSED) {
    it(`${p.label} allows ${p.id}`, { timeout: TIMEOUT }, async () => {
      const page = await open(p.path, p.cart);
      try {
        const resolved = resolvedOk(
          await resolveElement(page.surface, mapped(p.id), definition(p.id)),
        );
        const facts = resolved.facts;
        if (facts === null) throw new Error(`${p.id} has no facts`);
        let couponForm: CouponForm | null = null;
        if (p.coupon === true) {
          const button = resolvedOk(
            await resolveElement(
              page.surface,
              mapped("cart.coupon_apply"),
              definition("cart.coupon_apply"),
            ),
          ).facts;
          const field = resolvedOk(
            await resolveElement(
              page.surface,
              mapped("cart.coupon_field"),
              definition("cart.coupon_field"),
            ),
          ).facts;
          couponForm = {
            typedFields: button?.formFields ?? [],
            fieldLabel: field?.name ?? "",
          };
        }
        const decision: JourneyDecision = journeyPressAllowed(
          inputOf(p, facts, couponForm, createSiteScope(store.address), p.typed),
        );
        expect(decision, `${p.label} on ${p.id}`).toEqual({ allowed: true });
      } finally {
        await page.session.close();
      }
    });
  }

  // contracts/journeys.md: "set_quantity: 3" takes the number by the field or by the list. Here it is a list.
  it("set_quantity: 3 on the list cart.quantity is allowed", { timeout: TIMEOUT }, async () => {
    const page = await open(CART, true);
    try {
      const resolved = resolvedOk(
        await resolveElement(page.surface, mapped("cart.quantity"), definition("cart.quantity")),
      );
      const facts = resolved.facts;
      if (facts === null) throw new Error("cart.quantity has no facts");
      const decision = journeyPressAllowed(
        inputOf(
          {
            label: "",
            id: "cart.quantity",
            path: CART,
            cart: true,
            step: "set_quantity",
            typed: "3",
          },
          facts,
          null,
          createSiteScope(store.address),
          "3",
        ),
      );
      expect(decision).toEqual({ allowed: true });
    } finally {
      await page.session.close();
    }
  });
});
