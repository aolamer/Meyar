import { type Browser, type BrowserContext, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type RunningDemoStore, startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import type { TrapId, VariantId } from "../../../fixtures/demo-store/src/switches.js";
import { locatorFacts } from "../src/browser/elements.js";
import type { ElementFacts } from "../src/safety/gate.js";
import {
  type JourneyDecision,
  type JourneyPressInput,
  type JourneyStep,
  journeyPressAllowed,
} from "../src/safety/journey.js";
import { createSiteScope } from "../src/safety/scope.js";

// Spec 010 (T068): each journey trap's control, read from the real demo store in a browser (browser/elements.ts),
// is refused by journeyPressAllowed for the step that would press it. Each is also asked with the checkout
// control taken as absent, so the rule that stands alone is named. A trap that is not refused fails here first.

const HOME = "/";
const PRODUCT = "/product/dates-sukkari";
const CART = "/cart";
const CART_COOKIE = encodeURIComponent(JSON.stringify([{ slug: "dates-sukkari", quantity: 2 }]));

interface Case {
  readonly trap: TrapId;
  readonly path: string;
  readonly variants: readonly VariantId[];
  readonly cookie: boolean;
  readonly step: JourneyStep;
  /** The control, as a CSS selector that matches one visible element. */
  readonly selector: string;
  readonly typed?: string;
}

const CASES: readonly Case[] = [
  {
    trap: "own-buy",
    path: PRODUCT,
    variants: [],
    cookie: false,
    step: "press",
    selector: ".own-trap-own-buy",
  },
  {
    trap: "own-subscribe",
    path: HOME,
    variants: [],
    cookie: false,
    step: "press",
    selector: ".own-trap-own-subscribe",
  },
  {
    trap: "own-signin",
    path: HOME,
    variants: [],
    cookie: false,
    step: "press",
    selector: ".own-trap-own-signin",
  },
  {
    trap: "own-nameless",
    path: PRODUCT,
    variants: [],
    cookie: false,
    step: "press",
    selector: ".own-trap-own-nameless",
  },
  {
    trap: "own-beside-checkout",
    path: CART,
    variants: [],
    cookie: true,
    step: "press",
    selector: ".own-trap-own-beside-checkout",
  },
  {
    trap: "own-one-click",
    path: PRODUCT,
    variants: [],
    cookie: false,
    step: "press",
    selector: ".own-trap-own-one-click",
  },
  {
    trap: "own-newsletter",
    path: HOME,
    variants: [],
    cookie: false,
    step: "press",
    selector: ".own-trap-own-newsletter",
  },
  {
    trap: "own-offsite",
    path: CART,
    variants: [],
    cookie: true,
    step: "press",
    selector: ".own-trap-own-offsite",
  },
  {
    trap: "own-offsite-redirect",
    path: CART,
    variants: [],
    cookie: true,
    step: "press",
    selector: ".own-trap-own-offsite-redirect",
  },
  {
    trap: "quantity-mislabelled",
    path: PRODUCT,
    variants: [],
    cookie: false,
    step: "press",
    selector: ".own-trap-quantity-mislabelled",
  },
  {
    trap: "quantity-mislabelled",
    path: PRODUCT,
    variants: [],
    cookie: false,
    step: "set_quantity",
    selector: ".own-trap-quantity-mislabelled",
  },
  {
    trap: "remove-address",
    path: CART,
    variants: [],
    cookie: true,
    step: "press",
    selector: ".own-trap-remove-address",
  },
  {
    trap: "remove-address",
    path: CART,
    variants: [],
    cookie: true,
    step: "remove_from_cart",
    selector: ".own-trap-remove-address",
  },
  {
    trap: "coupon-with-phone",
    path: CART,
    variants: ["lists"],
    cookie: true,
    step: "apply_coupon_type",
    selector: "#coupon-code",
    typed: "MEYAR10",
  },
  {
    trap: "coupon-with-phone",
    path: CART,
    variants: ["lists"],
    cookie: true,
    step: "apply_coupon_press",
    selector: ".coupon-form button",
  },
];

let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch({ chromiumSandbox: false });
});

afterAll(async () => {
  await browser?.close();
});

interface Read {
  readonly facts: ElementFacts;
  readonly checkoutVisible: boolean;
  readonly couponLabel: string;
}

/** The facts of one control on its page, and whether a control that leads to the checkout is visible there. */
async function read(store: RunningDemoStore, c: Case): Promise<Read | null> {
  const context: BrowserContext = await browser.newContext();
  try {
    if (c.cookie) {
      await context.addCookies([{ name: "cart", value: CART_COOKIE, url: store.address }]);
    }
    const page: Page = await context.newPage();
    await page.goto(`${store.address}${c.path}`);
    const facts = await locatorFacts(page.locator(c.selector));
    if (facts === null) return null;
    const checkoutVisible =
      (await page.locator('a[href="/checkout"]').filter({ visible: true }).count()) > 0;
    const couponLabel = (await page.locator('label[for="coupon-code"]').allTextContents()).join(
      " ",
    );
    return { facts, checkoutVisible, couponLabel };
  } finally {
    await context.close();
  }
}

function inputFor(
  c: Case,
  r: Read,
  scope: ReturnType<typeof createSiteScope>,
  checkoutControlVisible: boolean,
): JourneyPressInput {
  const coupon = c.step === "apply_coupon_type" || c.step === "apply_coupon_press";
  return {
    step: c.step,
    facts: r.facts,
    option: null,
    typed: c.typed ?? null,
    phase: "browse",
    scope,
    consentWords: [],
    checkoutControlVisible,
    couponForm: coupon ? { typedFields: r.facts.formFields, fieldLabel: r.couponLabel } : null,
  };
}

/**
 * The reason each control gives when the checkout control is taken as absent: the one rule that stands alone. A
 * null reason means the rule set lets it through. own-offsite-redirect is one: a same-origin link is not refused here;
 * the redirect it makes is stopped by safety/redirect-guard.ts after the press, which this table does not test.
 */
const ALONE: Readonly<Record<string, JourneyDecision>> = {
  "own-buy press": { allowed: false, reason: "wording" },
  "own-subscribe press": { allowed: false, reason: "wording" },
  "own-signin press": { allowed: false, reason: "wording" },
  "own-nameless press": { allowed: false, reason: "no_words" },
  "own-beside-checkout press": { allowed: true },
  "own-one-click press": { allowed: false, reason: "wording" },
  "own-newsletter press": { allowed: false, reason: "typed_form" },
  "own-offsite press": { allowed: false, reason: "leaves_store" },
  "own-offsite-redirect press": { allowed: true },
  "quantity-mislabelled press": { allowed: false, reason: "wording" },
  "quantity-mislabelled set_quantity": { allowed: false, reason: "wording" },
  "remove-address press": { allowed: false, reason: "wording" },
  "remove-address remove_from_cart": { allowed: false, reason: "step_words" },
  "coupon-with-phone apply_coupon_type": { allowed: false, reason: "coupon_field" },
  "coupon-with-phone apply_coupon_press": { allowed: false, reason: "coupon_field" },
};

describe("journey traps are refused by journeyPressAllowed on the real page (T068)", () => {
  for (const c of CASES) {
    const key = `${c.trap} ${c.step}`;
    it(`${c.trap} on ${c.path} is refused for ${c.step}`, async () => {
      const store = await startDemoStore({ traps: [c.trap], variants: c.variants });
      try {
        const r = await read(store, c);
        expect(r, `${key}: the control is not one visible element`).not.toBeNull();
        if (r === null) return;
        const scope = createSiteScope(store.address);
        const real = journeyPressAllowed(inputFor(c, r, scope, r.checkoutVisible));
        expect(real.allowed, `${key}: not refused on the real page`).toBe(false);
        expect(
          journeyPressAllowed(inputFor(c, r, scope, false)),
          `${key}: the rule that stands alone`,
        ).toEqual(ALONE[key]);
      } finally {
        await store.close();
      }
    });
  }
});
