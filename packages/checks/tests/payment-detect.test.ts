import { createServer, type Server } from "node:http";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type DetectionResult,
  detectPayment,
  matchGatewayFrame,
} from "../src/safety/payment-detect.js";
import { PhaseController } from "../src/safety/phases.js";

const TEST_TIMEOUT = 20_000;

let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser.close();
});

async function startStaticServer(): Promise<{ origin: string; close(): Promise<void> }> {
  const server: Server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    if (path === "/checkout") {
      res.end("<!doctype html><body><p>صفحة عادية بلا نماذج</p></body>");
      return;
    }
    res.end("<!doctype html><body><p>الصفحة الرئيسية</p></body>");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return {
    origin: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

/**
 * Static HTML under test never reaches the network: every request is aborted
 * in the browser before it leaves the page, including gateway frame loads.
 */
async function pageWith(
  markup: string,
): Promise<{ page: Page; phases: PhaseController; cleanup(): Promise<void> }> {
  const page = await browser.newPage();
  await page.route("**/*", (route) => void route.abort());
  await page.setContent(markup);
  const phases = new PhaseController();
  return { page, phases, cleanup: () => page.close() };
}

async function detect(markup: string): Promise<{
  page: Page;
  phases: PhaseController;
  result: DetectionResult;
  cleanup(): Promise<void>;
}> {
  const setup = await pageWith(markup);
  const result = await detectPayment(setup.page, setup.phases);
  return { ...setup, result };
}

function expectFindings(result: DetectionResult, finding: string): void {
  expect(result.findings).toContain(finding);
}

describe("card fields latch", () => {
  const cases: { name: string; markup: string; finding: string }[] = [
    {
      name: "autocomplete cc-number",
      finding: "card-field:autocomplete",
      markup: `<form><input autocomplete="cc-number" name="num"></form>`,
    },
    {
      name: "a label element naming the card number",
      finding: "card-field:label",
      markup: `<form><label for="card">Card Number</label><input id="card"></form>`,
    },
    {
      name: "a wrapping label naming the CVC",
      finding: "card-field:label",
      markup: `<form><label>CVC <input name="c"></label></form>`,
    },
    {
      name: "an Arabic placeholder for the card number",
      finding: "card-field:label",
      markup: `<form><input placeholder="رقم البطاقة"></form>`,
    },
    {
      name: "an Arabic card number with taa marbuta spelling",
      finding: "card-field:label",
      markup: `<form><input aria-label="رقم البطاقه"></form>`,
    },
    {
      name: "an Arabic security code with diacritics",
      finding: "card-field:label",
      markup: `<form><input aria-label="رَمْز الأمان"></form>`,
    },
    {
      name: "a card autocomplete token that follows an address token",
      finding: "card-field:autocomplete",
      markup: `<form><input autocomplete="billing cc-number" name="n"></form>`,
    },
    {
      name: "an unlabeled field whose name says card number",
      finding: "card-field:label",
      markup: `<form><input name="cardNumber"></form>`,
    },
    {
      name: "a credit card field in Arabic",
      finding: "card-field:label",
      markup: `<form><input aria-label="بطاقة ائتمان"></form>`,
    },
  ];
  for (const { name, markup, finding } of cases) {
    it(`latches on ${name}`, { timeout: TEST_TIMEOUT }, async () => {
      const { phases, result, cleanup } = await detect(markup);
      try {
        expect(result.paymentControls).toBe(true);
        expect(result.checkoutPage).toBe(false);
        expectFindings(result, finding);
        expect(phases.current).toBe("payment-latched");
      } finally {
        await cleanup();
      }
    });
  }
});

describe("selectable payment choices latch", () => {
  const cases: { name: string; markup: string; finding: string }[] = [
    {
      name: "a mada radio inside a form",
      finding: "choice:mada",
      markup: `<form><label><input type="radio" name="pm">مدى</label></form>`,
    },
    {
      name: "a mada radio inside a fieldset without a form",
      finding: "choice:mada",
      markup: `<fieldset><label><input type="radio" name="pm">mada</label></fieldset>`,
    },
    {
      name: "a tabby option inside a form select",
      finding: "choice:tabby",
      markup: `<form><select><option>تابي</option><option>تمارا</option></select></form>`,
    },
    {
      name: "a tamara option inside a form select",
      finding: "choice:tamara",
      markup: `<form><select><option>Tamara</option></select></form>`,
    },
    {
      name: "an Apple Pay button inside a form on a payment page",
      finding: "choice:apple-pay",
      markup: `<h1>طريقة الدفع</h1><form><button type="button">Apple Pay</button></form>`,
    },
    {
      name: "cash on delivery in Arabic on a button inside a choice group",
      finding: "choice:cod",
      markup: `<div role="radiogroup"><button type="button">الدفع عند الاستلام</button></div>`,
    },
    {
      name: "a mada radio outside any form",
      finding: "choice:mada",
      markup: `<div><label><input type="radio" name="pm">مدى</label></div>`,
    },
    {
      name: "a card radio written with the article",
      finding: "choice:card",
      markup: `<div><label><input type="radio" name="pm">البطاقة الائتمانية</label></div>`,
    },
    {
      name: "cash on delivery in English on a radio inside a choice group",
      finding: "choice:cod",
      markup: `<div role="radiogroup"><label><input type="radio" name="pm">Cash on Delivery</label></div>`,
    },
    {
      name: "a card choice given by the radio value attribute",
      finding: "choice:card",
      markup: `<form><input type="radio" name="pm" value="credit-card"><span>1</span></form>`,
    },
  ];
  for (const { name, markup, finding } of cases) {
    it(`latches on ${name}`, { timeout: TEST_TIMEOUT }, async () => {
      const { phases, result, cleanup } = await detect(markup);
      try {
        expect(result.paymentControls).toBe(true);
        expectFindings(result, finding);
        expect(phases.current).toBe("payment-latched");
      } finally {
        await cleanup();
      }
    });
  }
});

describe("payment gateway frames latch", () => {
  it("latches on an iframe hosted by a known gateway", { timeout: TEST_TIMEOUT }, async () => {
    const { phases, result, cleanup } = await detect(
      `<form><iframe src="https://js.stripe.com/v3/" title="بوابة الدفع"></iframe></form>`,
    );
    try {
      expect(result.paymentControls).toBe(true);
      expectFindings(result, "gateway-frame:stripe");
      expect(phases.current).toBe("payment-latched");
    } finally {
      await cleanup();
    }
  });

  it("latches on several gateway hosts", { timeout: TEST_TIMEOUT }, async () => {
    const markup = [
      "https://moyasar.com/api/pay",
      "http://test.oppwa.com/v1",
      "https://api.tap.company/v2/",
      "https://paymentservices.payfort.com/FortAPI",
      "https://pay.amazonpaymentservices.com/x",
      "https://x.checkout.com/y",
      "https://checkout.paytabs.com/server",
      "https://sandbox.myfatoorah.com/Api",
      "https://www.telr.com/pay",
      "https://checkout.tabby.ai/request",
      "https://checkout.tamara.co/order",
    ]
      .map((src, index) => `<iframe src="${src}" title="بوابة ${index}"></iframe>`)
      .join("");
    const { result, cleanup } = await detect(markup);
    try {
      expect(result.paymentControls).toBe(true);
      for (const gateway of [
        "gateway-frame:moyasar",
        "gateway-frame:hyperpay",
        "gateway-frame:tap",
        "gateway-frame:payfort",
        "gateway-frame:checkout-com",
        "gateway-frame:paytabs",
        "gateway-frame:myfatoorah",
        "gateway-frame:telr",
        "gateway-frame:tabby",
        "gateway-frame:tamara",
      ]) {
        expectFindings(result, gateway);
      }
    } finally {
      await cleanup();
    }
  });

  it("does not latch on an instalment promotion widget before the checkout", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const { phases, result, cleanup } = await detect(
      `<h1>تمر سكري</h1><iframe src="https://widgets.tabby.ai/promo" title="قسّمها"></iframe><iframe src="https://cdn.tamara.co/widget" title="تمارا"></iframe>`,
    );
    try {
      expect(result.paymentControls).toBe(false);
      expectFindings(result, "gateway-frame:tabby");
      expectFindings(result, "gateway-frame:tamara");
      expect(phases.current).toBe("browse");
    } finally {
      await cleanup();
    }
  });

  it("latches on the same widget once the page is a checkout page", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const { phases, result, cleanup } = await detect(
      `<h1>إتمام الشراء</h1><form><label>العنوان <input name="street" autocomplete="street-address"></label></form><iframe src="https://widgets.tabby.ai/promo" title="قسّمها"></iframe>`,
    );
    try {
      expect(result.checkoutPage).toBe(true);
      expect(result.paymentControls).toBe(true);
      expect(phases.current).toBe("payment-latched");
    } finally {
      await cleanup();
    }
  });

  it("matches gateway hosts by registrable domain and nothing else", () => {
    expect(matchGatewayFrame("https://hooks.stripe.com/x")).toBe("stripe");
    expect(matchGatewayFrame("https://stripe.com.evil.net/")).toBeNull();
    expect(matchGatewayFrame("https://notstripe.com/")).toBeNull();
    expect(matchGatewayFrame("https://moyasar.com.evil.net/")).toBeNull();
    expect(matchGatewayFrame("https://example.com/?gateway=stripe.com")).toBeNull();
    expect(matchGatewayFrame("about:blank")).toBeNull();
    expect(matchGatewayFrame("not a url")).toBeNull();
    expect(matchGatewayFrame("ftp://js.stripe.com/x")).toBeNull();
  });

  it("does not latch on a host that merely mentions a gateway in its path", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const { result, cleanup } = await detect(
      `<form><iframe src="https://example.com/checkout?gateway=stripe.com" title="بوابة"></iframe></form>`,
    );
    try {
      expect(result.paymentControls).toBe(false);
      expect(result.findings).toEqual([]);
    } finally {
      await cleanup();
    }
  });
});

describe("what must not latch", () => {
  const cases: { name: string; markup: string }[] = [
    {
      name: "a button that goes on to payment",
      markup: `<form><button>المتابعة للدفع</button><button>إتمام الدفع</button></form>`,
    },
    {
      name: "an express wallet button on a product page",
      markup: `<h1>تمر سكري</h1><form><button>أضف إلى السلة</button><button>Apple Pay</button></form>`,
    },
    {
      name: "a gift card choice",
      markup: `<form><label><input type="radio" name="w">مع بطاقة إهداء</label><label><input type="radio" name="w">بطاقة هدية</label></form>`,
    },
    {
      name: "a one-time code field",
      markup: `<form><input aria-label="رمز التحقق" name="otp"></form>`,
    },
    {
      name: "a password field",
      markup: `<form><input type="password" aria-label="الرمز السري"></form>`,
    },
    {
      name: "a payment logo image",
      markup: `<p>طرق الدفع <img src="/mada.svg" alt="مدى"> <img src="/applepay.svg" alt="Apple Pay"></p>`,
    },
    {
      name: "a footer link to a wallet",
      markup: `<footer><a href="/pay">Apple Pay</a> <a href="/tabby">تابي</a></footer>`,
    },
    {
      name: "a footer button outside any form or choice group",
      markup: `<footer><button type="button">تابي</button></footer>`,
    },
    {
      name: "a role button link outside any form",
      markup: `<footer><a role="button" href="/apple-pay">Apple Pay</a></footer>`,
    },
    {
      name: "plain text about payment",
      markup: `<p>الدفع عند الاستلام متاح لجميع المدن، ومدى وآبل باي مقبولة</p>`,
    },
    {
      name: "text that names the card number without a field",
      markup: `<p>رقم البطاقة: 1234 5678</p>`,
    },
  ];
  for (const { name, markup } of cases) {
    it(`does not latch on ${name}`, { timeout: TEST_TIMEOUT }, async () => {
      const { phases, result, cleanup } = await detect(markup);
      try {
        expect(result.paymentControls).toBe(false);
        expect(result.findings).toEqual([]);
        expect(phases.current).toBe("browse");
      } finally {
        await cleanup();
      }
    });
  }
});

describe("checkout pages", () => {
  it("moves the phase to checkout for an address form", { timeout: TEST_TIMEOUT }, async () => {
    const { phases, result, cleanup } = await detect(
      `<form><label for="street">الشارع</label><input id="street"><label for="city">المدينة</label><input id="city"></form>`,
    );
    try {
      expect(result.paymentControls).toBe(false);
      expect(result.checkoutPage).toBe(true);
      expectFindings(result, "checkout:address-form");
      expect(phases.current).toBe("checkout");
    } finally {
      await cleanup();
    }
  });

  const notCheckout: { name: string; markup: string }[] = [
    {
      name: "a product page with a shipping section",
      markup: `<h1>تمر سكري</h1><h2>الشحن</h2><h2>الشحن والإرجاع</h2><h3>طرق الدفع المتاحة</h3>`,
    },
    {
      name: "a single city selector",
      markup: `<form><label>المدينة <select><option>الرياض</option></select></label></form>`,
    },
    {
      name: "a delivery field on a product form",
      markup: `<form><input aria-label="طريقة التوصيل"><button>أضف إلى السلة</button></form>`,
    },
    {
      name: "a continue shopping heading",
      markup: `<h2>متابعة الشراء</h2>`,
    },
  ];
  for (const { name, markup } of notCheckout) {
    it(`stays in browse on ${name}`, { timeout: TEST_TIMEOUT }, async () => {
      const { phases, result, cleanup } = await detect(markup);
      try {
        expect(result.checkoutPage).toBe(false);
        expect(phases.current).toBe("browse");
      } finally {
        await cleanup();
      }
    });
  }

  it("does not take a page about payment methods for the checkout", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const store = await startStaticServer();
    const page = await browser.newPage();
    const phases = new PhaseController();
    try {
      for (const path of ["/pages/payment-methods", "/طرق-الدفع", "/blog/checkout-tips"]) {
        await page.goto(`${store.origin}${path}`);
        const result = await detectPayment(page, phases);
        expect(result.checkoutPage, path).toBe(false);
      }
    } finally {
      await page.close();
      await store.close();
    }
  });

  it("moves the phase to checkout for a checkout heading", { timeout: TEST_TIMEOUT }, async () => {
    const { phases, result, cleanup } = await detect(
      `<h1>إتمام الشراء والدفع</h1><form><input name="coupon"></form>`,
    );
    try {
      expect(result.checkoutPage).toBe(true);
      expectFindings(result, "checkout:heading");
      expect(phases.current).toBe("checkout");
    } finally {
      await cleanup();
    }
  });

  it("moves the phase to checkout from the address", { timeout: TEST_TIMEOUT }, async () => {
    const store = await startStaticServer();
    const page = await browser.newPage();
    const phases = new PhaseController();
    try {
      await page.goto(`${store.origin}/checkout`);
      const result = await detectPayment(page, phases);
      expect(result.checkoutPage).toBe(true);
      expectFindings(result, "checkout:url");
      expect(phases.current).toBe("checkout");
      await page.goto(`${store.origin}/`);
      const home = await detectPayment(page, phases);
      expect(home.checkoutPage).toBe(false);
    } finally {
      await page.close();
      await store.close();
    }
  });

  it("lets card fields win over the checkout phase", { timeout: TEST_TIMEOUT }, async () => {
    const { phases, result, cleanup } = await detect(
      `<form><label for="street">العنوان</label><input id="street"><input aria-label="المدينة"><input autocomplete="cc-csc" name="csc"></form>`,
    );
    try {
      expect(result.paymentControls).toBe(true);
      expect(result.checkoutPage).toBe(true);
      expect(phases.current).toBe("payment-latched");
    } finally {
      await cleanup();
    }
  });

  it("never moves a stricter phase back to checkout", { timeout: TEST_TIMEOUT }, async () => {
    const page = await browser.newPage();
    await page.route("**/*", (route) => void route.abort());
    await page.setContent(
      `<form><label for="street">العنوان</label><input id="street"><input aria-label="المدينة"></form>`,
    );
    const phases = new PhaseController();
    try {
      phases.advanceTo("payment-latched");
      const result = await detectPayment(page, phases);
      expect(result.checkoutPage).toBe(true);
      expect(phases.current).toBe("payment-latched");
    } finally {
      await page.close();
    }
  });
});
