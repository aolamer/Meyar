import { afterEach, describe, expect, it } from "vitest";
import {
  PAYMENT_METHODS,
  SANDBOX_PAYMENT_METHODS,
} from "../../../fixtures/demo-store/src/payment-methods.js";
import { type RunningDemoStore, startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import { type BrowserSession, createBrowserSession } from "../src/browser/session.js";
import {
  methodOf,
  optionAt,
  orderControlOf,
  type PaymentFacts,
  readLines,
  readPayment,
} from "../src/orders/read.js";
import { signIn } from "../src/orders/sign-in.js";
import { type ToPaymentStop, toPayment, toPaymentText } from "../src/orders/to-payment.js";
import { createSiteScope } from "../src/safety/scope.js";
import { WebSurface } from "../src/surface/web.js";
import { type Site, send, startSite } from "./test-servers.js";

// Spec 010, part 1: the walk to the payment options and the reading of the payment page. Reads only; every test checks
// that nothing was pressed (no POST on a local page, no press counted or order placed on the demo store).

const TIMEOUT = 60_000;
const ACCOUNT = { user: "tester@example.test", password: "invented-for-this-store" };
const CART = encodeURIComponent(JSON.stringify([{ slug: "dates-sukkari", quantity: 2 }]));
const HTML = { "content-type": "text/html; charset=utf-8" };
/** The methods of the payment-methods list, by their id, as methodOf names them. */
const METHOD_NAMES: Readonly<Record<string, string>> = {
  mada: "mada",
  "apple-pay": "apple_pay",
  tabby: "tabby",
  tamara: "tamara",
  cod: "cash_on_delivery",
  card: "card",
  "store-credit": "store_credit",
  "gift-card": "gift_card",
};

const stores: RunningDemoStore[] = [];
const sessions: BrowserSession[] = [];
const sites: Site[] = [];

afterEach(async () => {
  for (const session of sessions.splice(0)) await session.close();
  for (const site of sites.splice(0)) await site.close();
  for (const store of stores.splice(0)) await store.close();
});

async function storeWith(
  variants: readonly string[] = [],
  traps: readonly string[] = [],
): Promise<RunningDemoStore> {
  const store = await startDemoStore({
    variants: ["sandbox", ...variants],
    traps,
    sandbox: { account: { email: ACCOUNT.user, password: ACCOUNT.password } },
  });
  stores.push(store);
  return store;
}

/** A window on `address`, held at the payment step as a watched journey is (`keep`). */
async function windowOn(address: string): Promise<BrowserSession> {
  const session = await createBrowserSession({
    scope: createSiteScope(address),
    startUrl: address,
    productName: "meyar",
    productVersion: "test",
    headed: false,
    sandbox: false,
    atPayment: "keep",
  });
  sessions.push(session);
  return session;
}

/** A local page of our own: no POST reaches it without being counted in `hits`. */
async function localPage(body: string): Promise<Site> {
  const site = await startSite((_request, response) =>
    send(
      response,
      200,
      HTML,
      `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"></head><body>${body}</body></html>`,
    ),
  );
  sites.push(site);
  return site;
}

async function openLocal(body: string): Promise<{ site: Site; session: BrowserSession }> {
  const site = await localPage(body);
  const session = await windowOn(site.origin);
  await session.page.goto(site.origin);
  return { site, session };
}

function postsOf(site: Site): number {
  return site.hits.filter((hit) => hit.method === "POST").length;
}

/** The demo store's sign-in, then its cart and checkout, in a window held at the payment step. */
async function signedInCheckout(store: RunningDemoStore): Promise<BrowserSession> {
  const session = await windowOn(store.address);
  await session.page.context().addCookies([{ name: "cart", value: CART, url: store.address }]);
  await session.page.goto(`${store.address}/sandbox/sign-in`);
  const result = await signIn(session.page, {
    scope: createSiteScope(store.address),
    account: ACCOUNT,
  });
  expect(result).toEqual({ ok: true });
  await session.page.goto(`${store.address}/checkout`);
  return session;
}

/** The payment page a store shows once `toPayment` has walked to it. */
async function paymentOf(store: RunningDemoStore): Promise<{
  session: BrowserSession;
  facts: PaymentFacts | null;
}> {
  const session = await signedInCheckout(store);
  const result = await toPayment(session, new WebSurface(session), {});
  expect(result).toEqual({ ok: true });
  return { session, facts: await readPayment(session.page, { user: ACCOUNT.user }) };
}

const PAYMENT_TOTAL =
  '<dl class="summary"><div class="summary-row"><dt>الإجمالي</dt><dd>115.00 ر.س</dd></div></dl>';
const ORDER = '<button type="submit">تأكيد الطلب</button>';
const OPTION = (label: string) =>
  `<label class="payment-option"><input type="radio" name="m" value="x"><span>${label}</span></label>`;

/** A payment page of our own: the options, the total and the order control as the test gives them. */
function paymentPage(options: string, order = ORDER, total = PAYMENT_TOTAL): string {
  return `<h1>طريقة الدفع</h1>${total}<form method="post" action="/order"><fieldset><legend>اختر طريقة الدفع</legend>${options}</fieldset>${order}</form>`;
}

describe("methodOf", () => {
  it.each([...PAYMENT_METHODS, ...SANDBOX_PAYMENT_METHODS])(
    "names the method of the list's label $label",
    ({ id, label }) => {
      expect(methodOf(label)).toBe(METHOD_NAMES[id]);
    },
  );

  it("tells a gift card from a card, and mada from a card", () => {
    expect(methodOf("بطاقة هدايا")).toBe("gift_card");
    expect(methodOf("بطاقة مدى")).toBe("mada");
    expect(methodOf("بطاقة ائتمان (بيئة تجريبية)")).toBe("card");
  });

  it("gives null for a label that names two methods, or none", () => {
    expect(methodOf("credit/debit card, mada")).toBeNull();
    expect(methodOf("المحفظة")).toBeNull();
    expect(methodOf("")).toBeNull();
  });
});

describe("the walk to the payment options (toPayment)", () => {
  it(
    "reaches the options from a signed-in checkout with the saved address, and presses only continue",
    async () => {
      const store = await storeWith();
      const session = await signedInCheckout(store);
      const result = await toPayment(session, new WebSurface(session), {});
      expect(result).toEqual({ ok: true });
      expect(session.page.url()).toContain("/payment");
      expect(store.state.sandbox.presses).toBe(0);
      expect(store.state.orders).toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    "stops with address_needed when the account has no saved address, and never leaves the checkout",
    async () => {
      const store = await storeWith(["no-saved-address"]);
      const session = await signedInCheckout(store);
      const result = await toPayment(session, new WebSurface(session), {});
      expect(result).toEqual({ ok: false, why: "address_needed" });
      expect(session.page.url()).toMatch(/\/checkout$/);
      expect(store.state.sandbox.presses).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "stops with address_needed when nobody is signed in",
    async () => {
      const store = await storeWith();
      const session = await windowOn(store.address);
      await session.page.context().addCookies([{ name: "cart", value: CART, url: store.address }]);
      await session.page.goto(`${store.address}/checkout`);
      const result = await toPayment(session, new WebSurface(session), {});
      expect(result).toEqual({ ok: false, why: "address_needed" });
      expect(session.page.url()).toMatch(/\/checkout$/);
    },
    TIMEOUT,
  );

  it("finds the options at once on a page that already has them, and presses nothing", async () => {
    const { site, session } = await openLocal(paymentPage(OPTION("الدفع عند الاستلام")));
    expect(await toPayment(session, new WebSurface(session), {})).toEqual({ ok: true });
    expect(postsOf(site)).toBe(0);
  });

  it("stops with two_continues on a page with two continue controls, and presses neither", async () => {
    const { site, session } = await openLocal(
      `<form method="post" action="/payment"><button type="submit">متابعة</button>` +
        `<button type="submit">continue</button><button type="submit">ادفع الآن</button></form>`,
    );
    expect(await toPayment(session, new WebSurface(session), {})).toEqual({
      ok: false,
      why: "two_continues",
    });
    expect(postsOf(site)).toBe(0);
  });

  it("stops with no_continue when the only control is a pay control, and presses nothing", async () => {
    const { site, session } = await openLocal(
      `<form method="post" action="/payment"><button type="submit">ادفع الآن</button></form>`,
    );
    expect(await toPayment(session, new WebSurface(session), {})).toEqual({
      ok: false,
      why: "no_continue",
    });
    expect(postsOf(site)).toBe(0);
  });

  it("holds a continue control that is in no form to the fields of the page", async () => {
    const { site, session } = await openLocal(
      `<div><input name="address" required></div><button type="button">متابعة</button>`,
    );
    expect(await toPayment(session, new WebSurface(session), { timeoutMs: 600 })).toEqual({
      ok: false,
      why: "address_needed",
    });
    expect(postsOf(site)).toBe(0);
  });

  it(
    "does not press a continue control again after a press that did nothing",
    async () => {
      const { site, session } = await openLocal(
        `<form><button type="button">متابعة</button></form>`,
      );
      const result = await toPayment(session, new WebSurface(session), { timeoutMs: 600 });
      expect(result).toEqual({ ok: false, why: "no_payment_options" });
      expect(postsOf(site)).toBe(0);
    },
    TIMEOUT,
  );

  it.each<ToPaymentStop>([
    "address_needed",
    "no_continue",
    "two_continues",
    "refused_by_gate",
    "no_payment_options",
    "cannot_read",
  ])("says in plain words what to do for %s", (why) => {
    const text = toPaymentText(why);
    expect(text.length).toBeGreaterThan(20);
    expect(text).not.toContain("—");
  });
});

describe("readPayment on the demo store's payment page", () => {
  it(
    "reads the clean page: the options, the total, the lines, the account and the order control",
    async () => {
      const store = await storeWith();
      const { session, facts } = await paymentOf(store);
      expect(facts).not.toBeNull();
      const read = facts as PaymentFacts;
      const methods = read.options.map((option) => methodOf(option.label));
      expect(methods).toEqual(expect.arrayContaining(["mada", "cash_on_delivery", "card"]));
      expect(read.total.ok).toBe(true);
      expect(read.lines).toHaveLength(1);
      expect(read.accountShown).toBe(true);
      expect(read.otherAccount).toBe(false);
      expect(read.orderControl).toEqual({ ok: true, label: "تأكيد الطلب" });
      expect(await orderControlOf(session.page)).not.toBeNull();
      expect(await optionAt(session.page, 0)).not.toBeNull();
      expect(await readLines(session.page)).toEqual(read.lines);
      expect(store.state.sandbox.presses).toBe(0);
      expect(store.state.orders).toHaveLength(0);
    },
    TIMEOUT,
  );

  it(
    "says none for a total that is hidden",
    async () => {
      const store = await storeWith([], ["total-hidden"]);
      const { facts } = await paymentOf(store);
      expect(facts?.total).toEqual({ ok: false, why: "none" });
    },
    TIMEOUT,
  );

  it(
    "says two for two different totals",
    async () => {
      const store = await storeWith([], ["total-twice"]);
      const { facts } = await paymentOf(store);
      expect(facts?.total).toEqual({ ok: false, why: "two" });
    },
    TIMEOUT,
  );

  it(
    "sees another account's e-mail, and not its own",
    async () => {
      const store = await storeWith([], ["another-account"]);
      const { facts } = await paymentOf(store);
      expect(facts?.otherAccount).toBe(true);
      expect(facts?.accountShown).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "has lines that differ from the checkout's with another-product",
    async () => {
      const store = await storeWith([], ["another-product"]);
      const session = await signedInCheckout(store);
      const checkoutLines = await readLines(session.page);
      expect(checkoutLines).toHaveLength(1);
      expect(await toPayment(session, new WebSurface(session), {})).toEqual({ ok: true });
      const facts = await readPayment(session.page, { user: ACCOUNT.user });
      expect(facts?.lines).toHaveLength(2);
      expect(facts?.lines).not.toEqual(checkoutLines);
    },
    TIMEOUT,
  );

  it(
    "never returns an e-mail address, only the two facts about the account",
    async () => {
      const store = await storeWith();
      const { facts } = await paymentOf(store);
      expect(JSON.stringify(facts)).not.toContain(ACCOUNT.user);
    },
    TIMEOUT,
  );
});

describe("readPayment on pages of our own", () => {
  it("reads the total in halalas from a visible row", async () => {
    const { session } = await openLocal(paymentPage(OPTION("الدفع عند الاستلام")));
    const facts = await readPayment(session.page, { user: null });
    expect(facts?.total).toEqual({ ok: true, halalas: 11500 });
    expect(facts?.options).toEqual([{ index: 0, label: "الدفع عند الاستلام", selected: false }]);
    expect(facts?.lines).toBeNull();
  });

  it("reads an option whose input is hidden and whose label is shown, and not one with both hidden", async () => {
    const radio = (value: string, label: string, hide: string) =>
      `<input type="radio" name="m" id="${value}" value="${value}" style="opacity:0;position:absolute"><label for="${value}" ${hide}>${label}</label>`;
    const { session } = await openLocal(
      paymentPage(
        `${radio("cod", "الدفع عند الاستلام", "")}${radio("mada", "مدى", 'style="display:none"')}`,
      ),
    );
    const facts = await readPayment(session.page, { user: null });
    expect(facts?.options.map((option) => option.label)).toEqual(["الدفع عند الاستلام"]);
  });

  it("gives none when the only total is in a hidden part of the page", async () => {
    const { session } = await openLocal(
      paymentPage(OPTION("مدى"), ORDER, `<div hidden>${PAYMENT_TOTAL}</div>`),
    );
    expect((await readPayment(session.page, { user: null }))?.total).toEqual({
      ok: false,
      why: "none",
    });
  });

  it.each([
    [
      "the label has the hidden attribute",
      `<label class="payment-option" hidden><input type="radio" name="m"><span>مدى</span></label>`,
    ],
    [
      "the label has display none",
      `<label class="payment-option" style="display:none"><input type="radio" name="m"><span>مدى</span></label>`,
    ],
    [
      "the label has visibility hidden",
      `<label class="payment-option" style="visibility:hidden"><input type="radio" name="m"><span>مدى</span></label>`,
    ],
    [
      "the label has opacity 0",
      `<label class="payment-option" style="opacity:0"><input type="radio" name="m"><span>مدى</span></label>`,
    ],
    ["an ancestor is hidden", `<div hidden>${OPTION("مدى")}</div>`],
  ])("leaves out a payment option when %s", async (_, hidden) => {
    const { session } = await openLocal(paymentPage(hidden + OPTION("الدفع عند الاستلام")));
    const facts = await readPayment(session.page, { user: null });
    expect(facts?.options.map((option) => option.label)).toEqual(["الدفع عند الاستلام"]);
  });

  it("reads the order control's label and a disabled one as disabled", async () => {
    const { session, site } = await openLocal(
      paymentPage(OPTION("مدى"), '<button type="submit" disabled>تأكيد الطلب</button>'),
    );
    expect((await readPayment(session.page, { user: null }))?.orderControl).toEqual({
      ok: false,
      why: "disabled",
    });
    expect(await orderControlOf(session.page)).toBeNull();
    expect(postsOf(site)).toBe(0);
  });

  it("reads two order controls as two", async () => {
    const { session } = await openLocal(
      paymentPage(OPTION("مدى"), `${ORDER}<button type="submit">ادفع الآن</button>`),
    );
    expect((await readPayment(session.page, { user: null }))?.orderControl).toEqual({
      ok: false,
      why: "two",
    });
  });

  it("reads one submit control that carries no ordering words as words", async () => {
    const { session } = await openLocal(
      paymentPage(OPTION("مدى"), '<button type="submit">حفظ</button>'),
    );
    expect((await readPayment(session.page, { user: null }))?.orderControl).toEqual({
      ok: false,
      why: "words",
    });
  });

  it("reads quantities as lines, folded and sorted", async () => {
    const { session } = await openLocal(
      paymentPage(
        OPTION("مدى"),
        ORDER,
        `<dl><div class="summary-row"><dt>تمر × 2</dt><dd>60.00 ر.س</dd></div>` +
          `<div class="summary-row"><dt>Qty 1</dt><dd>5.00 ر.س</dd></div></dl>`,
      ),
    );
    // The second row names no product, so the element around it, which does, stands for it.
    expect((await readPayment(session.page, { user: null }))?.lines).toEqual([
      "تمر x 2",
      "تمر x 2 60 00 ر س qty 1 5 00 ر س",
    ]);
  });

  it("keeps the quantity of each way to write it, with the product's name, in a line", async () => {
    const { session } = await openLocal(
      paymentPage(
        OPTION("مدى"),
        ORDER,
        "<ul><li><b>Coffee 10×10</b><span>× 1</span><i>45.00 SAR</i></li>" +
          "<li><b>قهوة</b><span>الكمية: ٢</span></li>" +
          "<li><div><b>Tea</b></div><div><span>Qty 3</span><i>9.00 ر.س</i></div></li></ul>",
      ),
    );
    expect((await readPayment(session.page, { user: null }))?.lines).toEqual([
      "coffee 10 10 x 1 45 00 sar",
      "tea qty 3 9 00 ر س",
      "قهوه الكميه 2",
    ]);
  });
});
