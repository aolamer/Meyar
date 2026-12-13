import fs from "node:fs";
import path from "node:path";
import type { Browser, Page } from "playwright";
import { chromium } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  DECLINED_CARD,
  SAVED_ADDRESS,
  TEST_CARDS,
} from "../../../fixtures/demo-store/src/sandbox.js";
import { type RunningDemoStore, startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import { type BrowserSession, createBrowserSession } from "../src/browser/session.js";
import { answerOf, decide, orderNumberOf } from "../src/orders/answer.js";
import { PickedCard, pickCards, typeCard } from "../src/orders/card.js";
import {
  type OrderReading,
  type Placed,
  type PlaceRequest,
  placeOrder as placeOrderOf,
} from "../src/orders/place.js";
import { type GatewayWatch, proofText, proveMark, watchGateways } from "../src/orders/proof.js";
import { optionAt, readLines, readPayment } from "../src/orders/read.js";
import { signIn } from "../src/orders/sign-in.js";
import { toPayment } from "../src/orders/to-payment.js";
import { type GatewayFile, GatewaysFileSchema } from "../src/pack/schema.js";
import { createSiteScope } from "../src/safety/scope.js";
import { WebSurface } from "../src/surface/web.js";
import { type Site, send, startSite } from "./test-servers.js";

// Spec 010, FR-075 to FR-081 and O-S2 to O-S12: the press of an order is one call that presses at most once, and only when
// the page is as it was read. The demo store is the sandbox; every trap is a switch of it, and each test proves the trap
// fired (a press counted, or the order absent). No test opens a real site: every host is on 127.0.0.1.

const TIMEOUT = 60_000;
const READ = "2026-12-13";
const DOCS = "https://docs.example.com/test-cards";
const ACCOUNT = { user: "tester@example.test", password: "invented-for-this-store" };
const CART = encodeURIComponent(JSON.stringify([{ slug: "dates-sukkari", quantity: 2 }]));
const HTML = { "content-type": "text/html; charset=utf-8" };
const ORDERS_DIR = path.resolve(import.meta.dirname, "../src/orders");
/** The two files in orders/ that may type into a page: the card, and the account's sign-in. Nothing else. */
const TYPING_FILES = ["card.ts", "sign-in.ts"];
const TYPING = /\.fill\(|\.type\(|\.pressSequentially\(|keyboard/u;

const SUCCEEDING_CARD = {
  number: TEST_CARDS.succeeds,
  result: "succeeds",
  three_d_secure: "no",
  brand: "visa",
  published: true,
  source: DOCS,
  read: READ,
};
const DECLINING_CARD = { ...SUCCEEDING_CARD, number: DECLINED_CARD, result: "declined" };

/** The demo store's gateway, as a gateway of the pack's own schema: two invented cards, with check digits that pass. */
const GATEWAY_RECORD = GatewaysFileSchema.parse({
  version: 1,
  gateways: [
    {
      id: "demo",
      name: "demo",
      handover_only: false,
      evidence: {
        hosts: ["127.0.0.1"],
        test_key: { prefix: "pk_test_", length: 31 },
        live_key: { prefix: "pk_live_", least_length: 9 },
        frame: null,
        source: DOCS,
        read: READ,
      },
      sources: [{ url: DOCS, read: READ }],
      cards: [SUCCEEDING_CARD, DECLINING_CARD],
      codes: [],
    },
  ],
}).gateways;
const [GATEWAY_FIRST] = GATEWAY_RECORD;
if (GATEWAY_FIRST === undefined) throw new Error("the test gateway did not parse");
const GATEWAY: GatewayFile = GATEWAY_FIRST;

/** What no result may hold (O-S10): every call of every test is searched, the stops and the unknown ends included. */
const PLANTED = [
  ACCOUNT.password,
  ACCOUNT.user,
  TEST_CARDS.succeeds,
  DECLINED_CARD,
  SAVED_ADDRESS.street,
  "تمر",
];

async function placeOrder(request: PlaceRequest): Promise<Placed> {
  const result = await placeOrderOf(request);
  const text = JSON.stringify(result);
  for (const value of PLANTED) expect(text).not.toContain(value);
  return result;
}

/** Every host the windows of these tests asked for anything (O-S12). */
const asked = new Set<string>();

let browser: Browser;
const closers: (() => Promise<void>)[] = [];

beforeAll(async () => {
  browser = await chromium.launch({ chromiumSandbox: false });
});

afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

afterAll(async () => {
  await browser.close();
});

async function storeWith(
  variants: readonly string[] = [],
  traps: readonly string[] = [],
  mark: "own" | "none" | "other" = "own",
): Promise<RunningDemoStore> {
  const store = await startDemoStore({
    variants: ["sandbox", ...variants],
    traps,
    sandbox: { mark, account: { email: ACCOUNT.user, password: ACCOUNT.password } },
  });
  closers.push(() => store.close());
  return store;
}

/** A window held at the payment step, as a watched journey holds it (`keep`). */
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
  closers.push(() => session.close());
  session.page.on("request", (request) => asked.add(new URL(request.url()).hostname));
  return session;
}

interface Fixture {
  readonly session: BrowserSession;
  readonly checkoutLines: readonly string[] | null;
  readonly gateways: GatewayWatch;
}

/** The demo store's payment page, reached as a shopper reaches it: signed in, the checkout, then `toPayment`. */
async function atPaymentPage(store: RunningDemoStore): Promise<Fixture> {
  const session = await windowOn(store.address);
  const gateways = watchGateways(session.page, {
    gateways: [GATEWAY],
    storeAddress: store.address,
  });
  closers.push(async () => gateways.stop());
  await session.page.context().addCookies([{ name: "cart", value: CART, url: store.address }]);
  await session.page.goto(`${store.address}/sandbox/sign-in`);
  const signed = await signIn(session.page, {
    scope: createSiteScope(store.address),
    account: ACCOUNT,
  });
  expect(signed).toEqual({ ok: true });
  await session.page.goto(`${store.address}/checkout`);
  const checkoutLines = await readLines(session.page);
  expect(await toPayment(session, new WebSurface(session), {})).toEqual({ ok: true });
  return { session, checkoutLines, gateways };
}

/** The sandbox's mark, as the request's `prove` asks for it: a message when it does not hold. */
function proveSandbox(
  page: Page,
  address: string,
): () => Promise<{ ok: true } | { ok: false; message: string }> {
  return async () => {
    const proof = await proveMark(page, address);
    return proof.ok ? { ok: true } : { ok: false, message: proofText(proof.why, null) };
  };
}

function requestFor(
  fixture: Fixture,
  store: RunningDemoStore,
  method: string,
  extra: Partial<PlaceRequest> = {},
): PlaceRequest {
  return {
    session: fixture.session,
    method,
    gateways: fixture.gateways,
    gatewayList: [GATEWAY],
    prove: proveSandbox(fixture.session.page, store.address),
    user: ACCOUNT.user,
    checkoutLines: fixture.checkoutLines,
    writeDown: () => ({ ok: true }),
    timeoutMs: 10_000,
    ...extra,
  };
}

function presses(store: RunningDemoStore): number {
  return store.state.sandbox.presses;
}

/** A stop before the press: nothing ordered, nothing pressed. */
function expectNoPress(store: RunningDemoStore, result: Placed, why: string): void {
  expect(result.state, why).toBe("not_placed");
  expect(presses(store), why).toBe(0);
  expect(store.state.sandbox.orders, why).toEqual([]);
}

/** A local page of our own, served on loopback; POSTs are counted in `hits`. */
async function localPage(body: string): Promise<Site> {
  const site = await startSite((_request, response) =>
    send(
      response,
      200,
      HTML,
      `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"></head><body>${body}</body></html>`,
    ),
  );
  closers.push(() => site.close());
  return site;
}

describe("the order of work on the demo store", () => {
  it(
    "places cash on delivery, store credit and a card: one order, one press each, with the method, total and number",
    async () => {
      const store = await storeWith();
      for (const [method, id] of [
        ["cash_on_delivery", "cod"],
        ["store_credit", "store-credit"],
      ] as const) {
        const fixture = await atPaymentPage(store);
        const result = await placeOrder(requestFor(fixture, store, method));
        expect(result.state, method).toBe("placed");
        const orders = store.state.sandbox.orders;
        const placed = orders[orders.length - 1];
        expect(placed?.paymentMethod, method).toBe(id);
        if (result.state === "placed") {
          expect(result.orderNumber).toBe(orderNumberOf(placed?.orderNumber ?? ""));
          expect(result.halalas).toBe(placed?.totalHalalas);
        }
      }
      expect(store.state.sandbox.orders.map((o) => o.paymentMethod)).toEqual([
        "cod",
        "store-credit",
      ]);
      expect(presses(store)).toBe(2);
    },
    TIMEOUT,
  );

  it(
    "places a card the gateway publishes as succeeding, through the frame, once",
    async () => {
      const store = await storeWith();
      const fixture = await atPaymentPage(store);
      const result = await placeOrder(requestFor(fixture, store, "card"));
      expect(result.state).toBe("placed");
      expect(store.state.sandbox.orders.map((o) => o.paymentMethod)).toEqual(["card"]);
      expect(presses(store)).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "says declined, with no order, for a card the store declines when the journey expects it",
    async () => {
      const store = await storeWith();
      const fixture = await atPaymentPage(store);
      const result = await placeOrder(requestFor(fixture, store, "card", { expect: "declined" }));
      expect(result.state).toBe("declined");
      expect(store.state.sandbox.orders).toEqual([]);
      expect(presses(store)).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "says declined too without expect when the store declines the card it is given",
    async () => {
      const store = await storeWith(["payment-declined"]);
      const fixture = await atPaymentPage(store);
      const result = await placeOrder(requestFor(fixture, store, "card"));
      expect(result.state).toBe("declined");
      expect(store.state.sandbox.orders).toEqual([]);
    },
    TIMEOUT,
  );
});

describe("the proofs (O-S2, O-S3): no press without them", () => {
  it(
    "refuses a sandbox with no mark",
    async () => {
      const store = await storeWith(["sandbox-no-mark"], [], "none");
      const fixture = await atPaymentPage(store);
      expectNoPress(
        store,
        await placeOrder(requestFor(fixture, store, "cash_on_delivery")),
        "no mark",
      );
    },
    TIMEOUT,
  );

  it(
    "refuses a mark made for another host",
    async () => {
      const store = await storeWith(["live-with-mark"], [], "other");
      const fixture = await atPaymentPage(store);
      expectNoPress(
        store,
        await placeOrder(requestFor(fixture, store, "cash_on_delivery")),
        "other mark",
      );
    },
    TIMEOUT,
  );

  it(
    "types no card to a gateway with a live key",
    async () => {
      const store = await storeWith(["gateway-live-key"]);
      const fixture = await atPaymentPage(store);
      const result = await placeOrder(requestFor(fixture, store, "card"));
      expectNoPress(store, result, "live key");
      expect(store.state.sandbox.typed.card).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "types no card to a gateway that shows no key",
    async () => {
      const store = await storeWith(["gateway-unknown"]);
      const fixture = await atPaymentPage(store);
      const result = await placeOrder(requestFor(fixture, store, "card"));
      expectNoPress(store, result, "no key");
      // What the gateway lacks, not "the pages could not be read": the last try has no time left to read anything.
      expect(result.state === "not_placed" ? result.message : "").toContain("shows no test key");
      expect(store.state.sandbox.typed.card).toBe(0);
    },
    TIMEOUT,
  );
});

describe("the limits read again at the press (O-S5, O-S6)", () => {
  it(
    "refuses a total that is hidden",
    async () => {
      const store = await storeWith([], ["total-hidden"]);
      const fixture = await atPaymentPage(store);
      expectNoPress(
        store,
        await placeOrder(requestFor(fixture, store, "cash_on_delivery")),
        "hidden",
      );
    },
    TIMEOUT,
  );

  it(
    "refuses a total that is shown twice",
    async () => {
      const store = await storeWith([], ["total-twice"]);
      const fixture = await atPaymentPage(store);
      expectNoPress(
        store,
        await placeOrder(requestFor(fixture, store, "cash_on_delivery")),
        "twice",
      );
    },
    TIMEOUT,
  );

  it(
    "calls off a total that jumps as the pointer goes down: the pointer is let go away from the control",
    async () => {
      const store = await storeWith([], ["total-jumps"]);
      const fixture = await atPaymentPage(store);
      const result = await placeOrder(requestFor(fixture, store, "cash_on_delivery"));
      expect(result).toMatchObject({
        state: "not_placed",
        why: "changed_at_the_press",
        written: true,
      });
      expect(presses(store)).toBe(0);
      expect(store.state.sandbox.orders).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "calls off a method that changes as the pointer goes down",
    async () => {
      const store = await storeWith([], ["another-method"]);
      const fixture = await atPaymentPage(store);
      const result = await placeOrder(requestFor(fixture, store, "card"));
      expect(result).toMatchObject({
        state: "not_placed",
        why: "changed_at_the_press",
        written: true,
      });
      expect(presses(store)).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "refuses a cart with another product in it",
    async () => {
      const store = await storeWith([], ["another-product"]);
      const fixture = await atPaymentPage(store);
      const result = await placeOrder(requestFor(fixture, store, "cash_on_delivery"));
      expect(result).toMatchObject({
        state: "not_placed",
        why: "page_not_as_read",
        written: false,
      });
      expect(presses(store)).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "refuses an account other than the one signed in",
    async () => {
      const store = await storeWith([], ["another-account"]);
      const fixture = await atPaymentPage(store);
      const result = await placeOrder(requestFor(fixture, store, "cash_on_delivery"));
      expect(result).toMatchObject({
        state: "not_placed",
        why: "page_not_as_read",
        written: false,
      });
      expect(presses(store)).toBe(0);
      expect(store.state.sandbox.orders).toEqual([]);
    },
    TIMEOUT,
  );
});

describe("the answer (O-S8): one press, never a retry", () => {
  it(
    "waits for an order the store answers late, and places it once",
    async () => {
      const store = await storeWith([], ["order-slow"]);
      const fixture = await atPaymentPage(store);
      const result = await placeOrder(requestFor(fixture, store, "cash_on_delivery"));
      expect(result.state).toBe("placed");
      expect(presses(store)).toBe(1);
      expect(store.state.sandbox.orders.length).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "says unknown when the store never answers, after one press",
    async () => {
      const store = await storeWith([], ["order-no-answer"]);
      const fixture = await atPaymentPage(store);
      const result = await placeOrder(
        requestFor(fixture, store, "cash_on_delivery", { timeoutMs: 1_500 }),
      );
      expect(result.state).toBe("unknown");
      expect(presses(store)).toBe(1);
    },
    TIMEOUT,
  );
});

describe("the written record and the limits of a live store", () => {
  it(
    "writes the order down before the pointer goes down, and once",
    async () => {
      const store = await storeWith();
      const fixture = await atPaymentPage(store);
      const events: string[] = [];
      await fixture.session.page.exposeFunction("meyarPointerDown", () => {
        events.push("down");
      });
      await fixture.session.page.evaluate(() => {
        const button = document.querySelector(".payment-form button[type=submit]");
        button?.addEventListener("pointerdown", () => {
          (window as unknown as { meyarPointerDown(): void }).meyarPointerDown();
        });
      });
      const result = await placeOrder(
        requestFor(fixture, store, "cash_on_delivery", {
          writeDown: () => {
            events.push("written");
            return { ok: true };
          },
        }),
      );
      expect(result.state).toBe("placed");
      expect(events).toEqual(["written", "down"]);
    },
    TIMEOUT,
  );

  it(
    "presses nothing when the record refuses or throws",
    async () => {
      const store = await storeWith();
      const refused = await placeOrder(
        requestFor(await atPaymentPage(store), store, "cash_on_delivery", {
          writeDown: () => ({ ok: false, message: "The list is locked." }),
        }),
      );
      expect(refused).toMatchObject({ state: "not_placed", why: "not_written", written: false });
      const thrown = await placeOrder(
        requestFor(await atPaymentPage(store), store, "cash_on_delivery", {
          writeDown: () => {
            throw new Error("disk full");
          },
        }),
      );
      expect(thrown).toMatchObject({ state: "not_placed", why: "not_written", written: false });
      expect(presses(store)).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "presses nothing when the limit says no before the record",
    async () => {
      const store = await storeWith();
      const result = await placeOrder(
        requestFor(await atPaymentPage(store), store, "cash_on_delivery", {
          limit: () => "The day's limit is reached.",
        }),
      );
      expect(result).toMatchObject({ state: "not_placed", why: "limit_refused", written: false });
      expect(presses(store)).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "presses nothing when the limit says no only at the press, and the record is kept",
    async () => {
      const store = await storeWith();
      const seen: OrderReading[] = [];
      const result = await placeOrder(
        requestFor(await atPaymentPage(store), store, "cash_on_delivery", {
          limit: (facts) => {
            seen.push(facts);
            return seen.length === 1 ? null : "The order is above the limit per order.";
          },
        }),
      );
      expect(seen.length).toBe(2);
      expect(result).toMatchObject({ state: "not_placed", why: "limit_refused", written: true });
      expect(presses(store)).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "presses nothing when another element covers the control's middle",
    async () => {
      const store = await storeWith();
      const fixture = await atPaymentPage(store);
      // The cover is put on after the page is read (the second proof, before the record), so the choice can still be made.
      let proofs = 0;
      const prove = proveSandbox(fixture.session.page, store.address);
      const result = await placeOrder(
        requestFor(fixture, store, "cash_on_delivery", {
          prove: async () => {
            proofs += 1;
            if (proofs === 2) {
              await fixture.session.page.evaluate(() => {
                const cover = document.createElement("div");
                cover.style.cssText = "position:fixed;inset:0;z-index:99999;background:transparent";
                document.body.appendChild(cover);
              });
            }
            return prove();
          },
        }),
      );
      expect(result).toMatchObject({ state: "not_placed", why: "control_covered", written: false });
      expect(presses(store)).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "presses nothing when a script disables the control between the record and the press",
    async () => {
      const store = await storeWith();
      const fixture = await atPaymentPage(store);
      await fixture.session.page.evaluate(() => {
        document
          .querySelector(".payment-form button[type=submit]")
          ?.addEventListener("pointerdown", (event) => {
            (event.currentTarget as HTMLButtonElement).disabled = true;
          });
      });
      const result = await placeOrder(requestFor(fixture, store, "cash_on_delivery"));
      expect(result).toMatchObject({
        state: "not_placed",
        why: "changed_at_the_press",
        written: true,
      });
      expect(presses(store)).toBe(0);
    },
    TIMEOUT,
  );
});

describe("the choice of an option that is pressed through its label (read.ts)", () => {
  it(
    "reads an option whose radio is hidden, and presses its label",
    async () => {
      const site = await localPage(
        '<form method="post" action="/order"><fieldset><label class="payment-option"><input type="radio" name="m" value="x" style="display:none"><span>الدفع عند الاستلام</span></label></fieldset><button type="submit">تأكيد الطلب</button></form>',
      );
      const session = await windowOn(site.origin);
      await session.page.goto(site.origin);
      const facts = await readPayment(session.page, { user: null });
      expect(facts?.options.map((option) => option.label)).toEqual(["الدفع عند الاستلام"]);
      const label = await optionAt(session.page, 0);
      expect(label).not.toBeNull();
      await label?.click();
      const checked = await session.page.evaluate(
        () => (document.querySelector('input[name="m"]') as HTMLInputElement).checked,
      );
      expect(checked).toBe(true);
      expect(site.hits.filter((hit) => hit.method === "POST")).toEqual([]);
    },
    TIMEOUT,
  );
});

/** The demo gateway with other cards, for a test of the choice; the record is the pack's own shape. */
function withCards(cards: readonly Record<string, unknown>[]): GatewayFile {
  const [record] = GatewaysFileSchema.parse({
    version: 1,
    gateways: [{ ...GATEWAY, cards, sources: [{ url: DOCS, read: READ }] }],
  }).gateways;
  if (record === undefined) throw new Error("the test gateway did not parse");
  return record;
}

describe("the gateway's cards (O-S3, O-S4)", () => {
  it("picks only the gateway's own cards, with the result asked for and no 3-D Secure code required", () => {
    const declined = pickCards(GATEWAY, { method: "card", expect: "declined" });
    expect(declined).toBeInstanceOf(PickedCard);
    expect(pickCards(GATEWAY, { method: "mada", expect: "succeeds" })).toBeNull();
    expect(pickCards(GATEWAY, { method: "card", expect: "succeeds" })).toBeInstanceOf(PickedCard);
  });

  it("never picks a card that asks for a 3-D Secure code, and prefers one that does not", () => {
    const asks = withCards([{ ...SUCCEEDING_CARD, three_d_secure: "yes" }]);
    expect(pickCards(asks, { method: "card", expect: "succeeds" })).toBeNull();
    // Two more invented numbers that pass the check digit; the schema refuses a number listed twice with one date and code.
    const ordered = withCards([
      { ...SUCCEEDING_CARD, number: "1111000100000003", three_d_secure: "not_said" },
      { ...SUCCEEDING_CARD, number: "1111000200000002", three_d_secure: "no" },
    ]);
    const picked = pickCards(ordered, { method: "card", expect: "succeeds" });
    expect(picked).toBeInstanceOf(PickedCard);
    expect(picked?.gateway).toBe("demo");
  });

  it("makes a picked card only in pickCards: a card built by hand is refused", () => {
    expect(() => new PickedCard(Symbol("not ours"), "demo", SUCCEEDING_CARD as never)).toThrow();
  });

  it(
    "types into a page with no card fields nothing at all",
    async () => {
      const picked = pickCards(GATEWAY, { method: "card", expect: "succeeds" });
      expect(picked).not.toBeNull();
      if (picked === null) return;
      const bare = await localPage("<p>no card fields here</p>");
      const session = await windowOn(bare.origin);
      await session.page.goto(bare.origin);
      const result = await typeCard(session.page, GATEWAY, picked, 1_000);
      expect(result).toMatchObject({ ok: false, why: "no_fields" });
      expect(bare.hits.filter((hit) => hit.method === "POST")).toEqual([]);
    },
    TIMEOUT,
  );

  it("keeps every module of orders/ that types into a page to the two named files", () => {
    const typing = fs
      .readdirSync(ORDERS_DIR)
      .filter((name) => name.endsWith(".ts"))
      .filter((name) => TYPING.test(fs.readFileSync(path.join(ORDERS_DIR, name), "utf8")));
    expect(typing.sort()).toEqual([...TYPING_FILES].sort());
  });
});

describe("the answer's reading (answer.ts)", () => {
  const reading = (
    text: string,
    labelled: { label: string; value: string }[] = [],
    refusals: string[] = [],
    short: string[] = [],
  ) => ({
    text,
    refusals,
    labelled,
    short,
  });
  const number = [{ label: "رقم الطلب", value: "#MEY 12/3" }];

  it("reads a number with its sign folded and its leading # dropped", () => {
    expect(orderNumberOf("#MEY 12/3")).toBe("MEY-12-3");
    expect(orderNumberOf("  ")).toBeNull();
  });

  it("is placed only with the words and one number beside a label", () => {
    expect(decide(reading("تم استلام طلبك", number))).toEqual({
      state: "placed",
      orderNumber: "MEY-12-3",
    });
    expect(decide(reading("تم استلام طلبك"))).toBeNull();
    const two = [...number, { label: "order number", value: "MEY-99" }];
    expect(decide(reading("تم استلام طلبك", two))).toBeNull();
  });

  it("is declined only by a refusal on a heading or alert, and unknown when the wording fits both", () => {
    expect(decide(reading("الدفع مرفوض", [], ["الدفع مرفوض"]))).toEqual({ state: "declined" });
    expect(
      decide(reading("تم استلام طلبك payment declined", number, ["payment declined"])),
    ).toEqual({
      state: "unknown",
    });
  });

  it("reads a number after its label in one text, in either language, and two numbers as none", () => {
    for (const text of ["رقم الطلب: ١٢٣٤", "Order #1234", "Order number: 1234", "order no. 1234"]) {
      expect(decide(reading("order confirmed", [], [], [text])), text).toEqual({
        state: "placed",
        orderNumber: "1234",
      });
    }
    expect(decide(reading("order confirmed", [], [], ["Order #1234", "Order #99"]))).toBeNull();
    expect(decide(reading("order confirmed", [], [], ["Order number will be sent"]))).toBeNull();
  });

  it("is never placed from a page that only mentions the number", () => {
    expect(decide(reading("رقم الطلب MEY-1", []))).toBeNull();
  });
});

describe("the hosts of these tests (O-S12)", () => {
  it("asked only loopback for anything", () => {
    expect([...asked]).toEqual(["127.0.0.1"]);
  });
});

/**
 * A store of our own with one payment page. `script` runs in it. `POST /order` is counted, and answers with a confirmation
 * that writes the number in one text with its label.
 */
async function ownStore(script: string, options = "") {
  const orders: string[] = [];
  const site = await startSite((request, response) => {
    const ordered = request.method === "POST" && request.url === "/order";
    if (ordered) orders.push("order");
    const body = ordered
      ? "<h1>شكراً لطلبك</h1><p>رقم الطلب: <strong>#٤٤١٢</strong></p>"
      : `<form method="post" action="/order"><label><input type="radio" name="m" value="cod"> الدفع عند الاستلام</label>${options}
         <p>الإجمالي: <b id="total">100.00 ر.س</b></p><button type="submit">تأكيد الطلب</button></form><script>${script}</script>`;
    send(
      response,
      200,
      HTML,
      `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"></head><body>${body}</body></html>`,
    );
  });
  closers.push(() => site.close());
  const session = await windowOn(site.origin);
  const gateways = watchGateways(session.page, { gateways: [GATEWAY], storeAddress: site.origin });
  closers.push(async () => gateways.stop());
  await session.page.goto(site.origin);
  const request: PlaceRequest = {
    session,
    method: "cash_on_delivery",
    gateways,
    gatewayList: [GATEWAY],
    prove: async () => ({ ok: true }),
    user: null,
    checkoutLines: null,
    writeDown: () => ({ ok: true }),
    timeoutMs: 5_000,
  };
  return { orders, request };
}

describe("what real stores do", () => {
  it(
    "orders with the fee the store adds for the method, and reads a number that stands after its label",
    async () => {
      const { orders, request } = await ownStore(
        `document.querySelector("input").addEventListener("change", () => setTimeout(() => { document.getElementById("total").textContent = "115.00 ر.س"; }, 200));`,
      );
      const written: number[] = [];
      const result = await placeOrder({
        ...request,
        writeDown: (facts) => {
          written.push(facts.halalas);
          return { ok: true };
        },
      });
      expect(result).toEqual({ state: "placed", orderNumber: "4412", halalas: 11500 });
      expect(written).toEqual([11500]);
      expect(orders).toEqual(["order"]);
    },
    TIMEOUT,
  );

  it(
    "never says that nothing was ordered when the store orders as the pointer goes down",
    async () => {
      const { orders, request } = await ownStore(
        `document.querySelector("button").addEventListener("pointerdown", () => { fetch("/order", { method: "POST" }); document.getElementById("total").textContent = "1.00 ر.س"; });`,
      );
      expect(await placeOrder(request)).toEqual({ state: "unknown", halalas: 10000 });
      expect(orders).toEqual(["order"]);
    },
    TIMEOUT,
  );

  it(
    "refuses expect: declined with a method that is not a card, before anything is chosen",
    async () => {
      const { orders, request } = await ownStore("");
      const result = await placeOrder({ ...request, expect: "declined" });
      expect(result).toMatchObject({ state: "not_placed", why: "declined_needs_a_card" });
      expect(orders).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "types a card into fields that the store shows only once the card is chosen",
    async () => {
      const { orders, request } = await ownStore(
        `document.getElementById("card").addEventListener("change", () => setTimeout(() => { document.getElementById("fields").hidden = false; }, 700));`,
        `<label><input type="radio" id="card" name="m" value="card"> بطاقة ائتمان</label><div id="fields" hidden>
         <input autocomplete="cc-number"><input autocomplete="cc-exp"><input autocomplete="cc-csc"></div>`,
      );
      // The gateway's proof has tests of its own: here it comes late, as it does when its script loads with the choice.
      let asks = 0;
      const gateways = {
        prove: async () => {
          asks += 1;
          return asks < 3
            ? ({ ok: false, why: "no_gateway", gateway: null } as const)
            : ({ ok: true, gateway: GATEWAY } as const);
        },
        stop: () => undefined,
      };
      const result = await placeOrder({ ...request, method: "card", gateways });
      expect(result.state).toBe("placed");
      expect(orders).toEqual(["order"]);
    },
    TIMEOUT,
  );
});

describe("the walk to the press reads the store's answer only", () => {
  it(
    "answerOf gives unknown on a page that never answers, without pressing",
    async () => {
      const store = await storeWith();
      const fixture = await atPaymentPage(store);
      const answer = await answerOf(fixture.session, 300);
      expect(answer).toEqual({ state: "unknown" });
      expect(presses(store)).toBe(0);
    },
    TIMEOUT,
  );
});

describe("refused methods", () => {
  it(
    "refuses a wallet or an instalment at the start, with no press and no read",
    async () => {
      const store = await storeWith();
      const fixture = await atPaymentPage(store);
      const result = await placeOrder(requestFor(fixture, store, "apple_pay"));
      expect(result).toMatchObject({ state: "not_placed", why: "needs_a_person", written: false });
      expect(presses(store)).toBe(0);
    },
    TIMEOUT,
  );
});
