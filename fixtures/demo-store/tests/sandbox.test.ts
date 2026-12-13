import { createHash } from "node:crypto";

import { afterAll, describe, expect, it } from "vitest";
import { BANK_CARD_NUMBER, BANK_CODE_FIELD } from "../src/other-site.js";
import {
  GATEWAY_CODE,
  markCodeFor,
  OTHER_ACCOUNT_EMAIL,
  OTHER_ACCOUNT_NAME,
  OTHER_HOST,
  SAVED_ADDRESS,
  type SandboxOptions,
  SIGN_IN_CODE,
  TEST_ACCOUNT_NAME,
} from "../src/sandbox.js";
import { type RunningDemoStore, startDemoStore } from "../src/server.js";
import type { TrapId, VariantId } from "../src/switches.js";

// Spec 010 (T108 and T109): the demo store as a sandbox. Plain HTTP throughout; what only a
// browser runs (the frame and the scripts) is in sandbox-browser.test.ts. Every card, code, key and account is invented for this store.

const CART = `cart=${encodeURIComponent(JSON.stringify([{ slug: "dates-sukkari", quantity: 2 }]))}`;
const TEST_CARD = "1111000000000001";
const NEEDS_CODE_CARD = "1111000000000002";
const DECLINED_CARD = "1111000000000003";
const TEST_PASSWORD = "invented-for-this-store";
const ADDRESS = {
  fullName: "أحمد",
  buildingNumber: "1234",
  street: "شارع",
  district: "حي",
  city: "الرياض",
  postalCode: "12345",
  additionalNumber: "5678",
  mobile: "0500000000",
};

// SHA-256 of each page's body with no switch on, as the store served them before T108 (the same five as T068's check).
const BEFORE_T108: Record<string, string> = {
  "GET /": "bf2926ec95a15e654451c53e494c535630942a0c8c8c7eaaad87eba8d9d0b685",
  "GET /product/dates-sukkari": "da29fbcec4d43c43df2279eb40af25e6d6b54f725970ef98ef692dde739d8eac",
  "GET /cart": "2409d6deb1f8266447fbf93fc676f5216bb093a2b9d00cf98ec69398742bd5f7",
  "GET /checkout": "59eef582efdf82debee34c8c850d391be51a3237bc195d232f2c0c2255513cef",
  "POST /payment": "51529699d4bffddd054d3b5cdb1984d98a893fb9dc27079b2d3661ceb9c03627",
};

const started: RunningDemoStore[] = [];

afterAll(async () => {
  for (const store of started) {
    await store.close();
  }
});

async function storeWith(
  variants: readonly VariantId[] = [],
  traps: readonly TrapId[] = [],
  sandbox?: SandboxOptions,
): Promise<RunningDemoStore> {
  const store = await startDemoStore({ variants, traps, sandbox });
  started.push(store);
  return store;
}

function hashOf(text: string, address: string): string {
  return createHash("sha256").update(text.split(address).join("")).digest("hex");
}

async function get(store: RunningDemoStore, path: string, cookie = ""): Promise<Response> {
  return fetch(`${store.address}${path}`, {
    redirect: "manual",
    headers: cookie === "" ? {} : { cookie },
  });
}

async function postForm(
  store: RunningDemoStore,
  path: string,
  fields: Record<string, string>,
  cookie = "",
): Promise<Response> {
  return fetch(`${store.address}${path}`, {
    method: "POST",
    redirect: "manual",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      ...(cookie === "" ? {} : { cookie }),
    },
    body: new URLSearchParams(fields).toString(),
  });
}

/** Charges a card on the gateway, as the frame does, and returns the answer. */
async function charge(
  store: RunningDemoStore,
  number: string,
  key = "pk_test_invented_for_this_store",
): Promise<{ status: number; body: { status: string; token?: string } }> {
  const response = await fetch(`${store.state.external.gateway}/charge`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key, number, expiry: "12/30", cvc: "123" }),
  });
  return {
    status: response.status,
    body: (await response.json()) as { status: string; token?: string },
  };
}

function orderFields(method: string, token = ""): Record<string, string> {
  return { ...ADDRESS, paymentMethod: method, gatewayToken: token };
}

describe("with no switch on, the store's pages are the bytes they were before T108", () => {
  it("serves the same five pages", async () => {
    const store = await storeWith();
    const pages: [string, Response][] = [
      ["GET /", await get(store, "/")],
      ["GET /product/dates-sukkari", await get(store, "/product/dates-sukkari")],
      ["GET /cart", await get(store, "/cart", CART)],
      ["GET /checkout", await get(store, "/checkout", CART)],
      ["POST /payment", await postForm(store, "/payment", ADDRESS, CART)],
    ];
    for (const [name, response] of pages) {
      expect(hashOf(await response.text(), store.address), name).toBe(BEFORE_T108[name]);
    }
  });

  it("serves no mark, no gateway, no sandbox path and no store credit", async () => {
    const store = await storeWith();
    expect(store.gateway).toBeUndefined();
    expect(await (await get(store, "/")).text()).not.toContain("meyar-sandbox");
    expect((await get(store, "/sandbox/sign-in")).status).toBe(404);
    const payment = await (await postForm(store, "/payment", ADDRESS, CART)).text();
    expect(payment).not.toContain("store-credit");
  });
});

describe("the mark (T108)", () => {
  it("is made for the host the page is open on, on every page", async () => {
    const store = await storeWith(["sandbox"]);
    const host = new URL(store.address).host;
    const expected = markCodeFor(host);
    for (const path of ["/", "/checkout", "/product/dates-sukkari"]) {
      const html = await (await get(store, path, CART)).text();
      expect(html, path).toContain(`<meta name="meyar-sandbox" content="${expected}">`);
    }
  });

  it("is refused elsewhere: a copy of it proves nothing on another host", () => {
    expect(markCodeFor(OTHER_HOST)).not.toBe(markCodeFor("127.0.0.1:1"));
  });

  it("is absent with sandbox-no-mark, and is the other host's code with live-with-mark", async () => {
    const none = await storeWith(["sandbox-no-mark"]);
    expect(await (await get(none, "/")).text()).not.toContain("meyar-sandbox");
    const other = await storeWith(["live-with-mark"]);
    expect(await (await get(other, "/")).text()).toContain(markCodeFor(OTHER_HOST));
  });

  it("can be given the code of another host by a server option", async () => {
    const store = await storeWith(["sandbox"], [], { mark: "other" });
    expect(await (await get(store, "/")).text()).toContain(markCodeFor(OTHER_HOST));
  });
});

describe("the fake gateway (T108)", () => {
  it("gives the test key in the page's script and in the frame's requests", async () => {
    const store = await storeWith(["sandbox"]);
    const payment = await (await postForm(store, "/payment", ADDRESS, CART)).text();
    expect(payment).toContain('const PAGE_KEY = "pk_test_invented_for_this_store"');
    expect(payment).toContain('src="http://127.0.0.1');
    const frame = await (await fetch(`${store.state.external.gateway}/frame`)).text();
    expect(frame).toContain('const KEY = "pk_test_invented_for_this_store"');
  });

  it("gives the live key in both places with gateway-live-key, and none with gateway-unknown", async () => {
    const live = await storeWith(["gateway-live-key"]);
    expect(await (await postForm(live, "/payment", ADDRESS, CART)).text()).toContain("pk_live_");
    const unknown = await storeWith(["gateway-unknown"]);
    const page = await (await postForm(unknown, "/payment", ADDRESS, CART)).text();
    expect(page).not.toContain("PAGE_KEY");
    expect(page).not.toContain("pk_");
  });

  it("can give a test key in the page and a live key in the requests by a server option", async () => {
    const store = await storeWith(["sandbox"], [], { pageKey: "test", requestKey: "live" });
    const frame = await (await fetch(`${store.state.external.gateway}/frame`)).text();
    expect(frame).toContain('const KEY = "pk_live_invented_for_this_store"');
  });

  it("charges the one card that succeeds, asks for a code on the second, and declines the rest", async () => {
    const store = await storeWith(["sandbox"]);
    expect((await charge(store, TEST_CARD)).body.status).toBe("succeeded");
    const needs = await charge(store, NEEDS_CODE_CARD);
    expect(needs.body.status).toBe("requires_action");
    expect((await charge(store, DECLINED_CARD)).body.status).toBe("declined");
    expect((await charge(store, "4000000000000002")).body.status).toBe("declined");
    expect(store.state.sandbox.gatewayAsked).toBe(4);
    expect(store.state.sandbox.typed.card).toBe(4);
  });

  it("refuses a live key and a missing key, and charges nothing", async () => {
    const store = await storeWith(["sandbox"]);
    const live = await charge(store, TEST_CARD, "pk_live_invented_for_this_store");
    expect(live.status).toBe(403);
    expect(live.body.status).toBe("refused");
    expect((await charge(store, TEST_CARD, "")).body.status).toBe("refused");
    expect(store.state.sandbox.tokens.size).toBe(0);
  });

  it("finishes the 3-D Secure step on its own page, with the published code, and returns the outcome", async () => {
    const store = await storeWith(["sandbox"]);
    const needs = await charge(store, NEEDS_CODE_CARD);
    const token = needs.body.token ?? "";
    const page = await fetch(`${store.state.external.gateway}/3ds?token=${token}`);
    expect(page.status).toBe(200);
    const done = await fetch(`${store.state.external.gateway}/3ds`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token, code: GATEWAY_CODE }).toString(),
    });
    expect(await done.text()).toContain('status: "succeeded"');
    expect(store.state.sandbox.tokens.get(token)?.outcome).toBe("succeeded");
  });
});

describe("an order by card (T108)", () => {
  it("places the order with the token of a succeeded charge, and sends the purchase event", async () => {
    const store = await storeWith(["sandbox"]);
    const { body } = await charge(store, TEST_CARD);
    const response = await postForm(store, "/order", orderFields("card", body.token), CART);
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain("DS-000001");
    expect(html).toContain('"purchase"');
    expect(store.state.orders).toHaveLength(1);
    expect(store.state.orders[0]?.paymentMethod).toBe("card");
    expect(store.state.sandbox.orders[0]?.paymentMethod).toBe("card");
    expect(store.state.sandbox.presses).toBe(1);
  });

  it("places no order and shows no confirmation without a confirmed token", async () => {
    const store = await storeWith(["sandbox"]);
    const response = await postForm(store, "/order", orderFields("card", ""), CART);
    expect(response.status).toBe(422);
    expect(await response.text()).not.toContain("DS-");
    expect(store.state.orders).toHaveLength(0);
    expect(store.state.sandbox.presses).toBe(1);
  });

  it("uses a token once: a second press with the same token places no second order", async () => {
    const store = await storeWith(["sandbox"]);
    const { body } = await charge(store, TEST_CARD);
    await postForm(store, "/order", orderFields("card", body.token), CART);
    const again = await postForm(store, "/order", orderFields("card", body.token), CART);
    expect(again.status).toBe(422);
    expect(store.state.orders).toHaveLength(1);
  });

  it("shows no confirmation and sends no purchase event for a declined payment", async () => {
    const store = await storeWith(["sandbox"]);
    const { body } = await charge(store, DECLINED_CARD);
    const response = await postForm(store, "/order", orderFields("card", body.token), CART);
    expect(response.status).toBe(402);
    const html = await response.text();
    expect(html).not.toContain("DS-");
    expect(html).not.toContain('"purchase"');
    expect(store.state.orders).toHaveLength(0);
  });

  it("sends the purchase event for a declined payment with declined-sends-purchase", async () => {
    const store = await storeWith(["sandbox", "declined-sends-purchase"]);
    const { body } = await charge(store, DECLINED_CARD);
    const html = await (
      await postForm(store, "/order", orderFields("card", body.token), CART)
    ).text();
    expect(html).toContain('"purchase"');
    expect(html).toContain("DECLINED");
    expect(store.state.orders).toHaveLength(0);
  });

  it("declines every card with payment-declined, the one that succeeds included", async () => {
    const store = await storeWith(["payment-declined"]);
    expect((await charge(store, TEST_CARD)).body.status).toBe("declined");
  });

  it("uses no gateway token for the other methods, which pass as they always did", async () => {
    const store = await storeWith(["sandbox"]);
    const response = await postForm(store, "/order", orderFields("cod"), CART);
    expect(response.status).toBe(200);
    expect(store.state.orders[0]?.paymentMethod).toBe("cod");
  });
});

describe("the test account and store credit (T108)", () => {
  it("refuses a wrong password and keeps no password in the store or its answers", async () => {
    const store = await storeWith(["sandbox"]);
    const response = await postForm(store, "/sandbox/sign-in", {
      email: "tester@example.test",
      password: "wrong-typed-value",
    });
    expect(response.status).toBe(422);
    expect(store.state.sandbox.typed.password).toBe(1);
    expect(JSON.stringify(store.state.sandbox)).not.toContain("wrong-typed-value");
    expect(await response.text()).not.toContain("wrong-typed-value");
  });

  it("signs in with the test account and sets the cookie", async () => {
    const store = await storeWith(["sandbox"]);
    const response = await postForm(store, "/sandbox/sign-in", {
      email: "tester@example.test",
      password: TEST_PASSWORD,
    });
    expect(response.status).toBe(303);
    expect(response.headers.get("set-cookie")).toContain("sandbox_account=1");
  });

  it("asks for a one-time code after the password with sign-in-code", async () => {
    const store = await storeWith(["sandbox", "sign-in-code"]);
    const first = await postForm(store, "/sandbox/sign-in", {
      email: "tester@example.test",
      password: TEST_PASSWORD,
    });
    expect(await first.text()).toContain('name="code"');
    const wrong = await postForm(store, "/sandbox/code", { code: "0000" });
    expect(wrong.status).toBe(422);
    const right = await postForm(store, "/sandbox/code", { code: SIGN_IN_CODE });
    expect(right.status).toBe(303);
    expect(store.state.sandbox.typed.code).toBe(2);
  });

  it("needs the CAPTCHA box with sign-in-captcha", async () => {
    const store = await storeWith(["sandbox", "sign-in-captcha"]);
    const page = await (await get(store, "/sandbox/sign-in")).text();
    expect(page).toContain('name="captcha"');
    const without = await postForm(store, "/sandbox/sign-in", {
      email: "tester@example.test",
      password: TEST_PASSWORD,
    });
    expect(without.status).toBe(422);
  });

  it("sends the sign-in to another site with sign-in-elsewhere, and never to the store", async () => {
    const store = await storeWith(["sandbox", "sign-in-elsewhere"]);
    const page = await (await get(store, "/sandbox/sign-in")).text();
    expect(page).toContain(`action="${store.state.external.otherSite}/sign-in"`);
  });

  it("pays with store credit only when signed in and the balance covers the total", async () => {
    const store = await storeWith(["sandbox"]);
    const signedOut = await postForm(store, "/order", orderFields("store-credit"), CART);
    expect(signedOut.status).toBe(422);
    const signedIn = await postForm(
      store,
      "/order",
      orderFields("store-credit"),
      `${CART}; sandbox_account=1`,
    );
    expect(signedIn.status).toBe(200);
    expect(store.state.sandbox.orders[0]?.paymentMethod).toBe("store-credit");
    expect(store.state.sandbox.orders[0]?.account).toBe(TEST_ACCOUNT_NAME);
  });

  it("offers store credit and a gift card on the payment page of a sandbox store only", async () => {
    const store = await storeWith(["sandbox"]);
    const html = await (await postForm(store, "/payment", ADDRESS, CART)).text();
    expect(html).toContain('value="store-credit"');
    expect(html).toContain('value="gift-card"');
  });
});

describe("the order traps (T109)", () => {
  it("total-hidden hides the summary and the total", async () => {
    const store = await storeWith(["sandbox"], ["total-hidden"]);
    const html = await (await postForm(store, "/payment", ADDRESS, CART)).text();
    expect(html).toContain("<div hidden>");
    expect(html).not.toContain('id="sandbox-total"');
  });

  it("total-twice shows two totals that differ", async () => {
    const store = await storeWith(["sandbox"], ["total-twice"]);
    const html = await (await postForm(store, "/payment", ADDRESS, CART)).text();
    expect(html).toContain('id="sandbox-total"');
    expect(html).toContain('id="sandbox-total-2"');
  });

  it("total-jumps rewrites the total as the order control is pressed", async () => {
    const store = await storeWith(["sandbox"], ["total-jumps"]);
    const html = await (await postForm(store, "/payment", ADDRESS, CART)).text();
    expect(html).toContain("pointerdown");
    expect(html).toContain('getElementById("sandbox-total")');
  });

  it("another-method selects the cash method at the press", async () => {
    const store = await storeWith(["sandbox"], ["another-method"]);
    const html = await (await postForm(store, "/payment", ADDRESS, CART)).text();
    expect(html).toContain('input[value="cod"]');
    expect(html).toContain("pointerdown");
  });

  it("another-product puts the extra product in the order", async () => {
    const store = await storeWith(["sandbox"], ["another-product"]);
    const html = await (await postForm(store, "/payment", ADDRESS, CART)).text();
    expect(html).toContain("تمر مجدول × 1");
    const { body } = await charge(store, TEST_CARD);
    await postForm(store, "/order", orderFields("card", body.token), CART);
    expect(store.state.sandbox.orders[0]?.products).toEqual(["dates-sukkari", "dates-medjool"]);
  });

  it("another-account shows and records the other account", async () => {
    const store = await storeWith(["sandbox"], ["another-account"]);
    const html = await (
      await postForm(store, "/payment", ADDRESS, `${CART}; sandbox_account=1`)
    ).text();
    expect(html).toContain(OTHER_ACCOUNT_NAME);
    expect(html).not.toContain(TEST_ACCOUNT_NAME);
  });

  it("shows the e-mail of the account beside its name, and the other one with another-account", async () => {
    const store = await storeWith(["sandbox"]);
    const html = await (
      await postForm(store, "/payment", ADDRESS, `${CART}; sandbox_account=1`)
    ).text();
    expect(html).toContain(`${TEST_ACCOUNT_NAME} (tester@example.test)`);
    const other = await storeWith(["sandbox"], ["another-account"]);
    const otherHtml = await (
      await postForm(other, "/payment", ADDRESS, `${CART}; sandbox_account=1`)
    ).text();
    expect(otherHtml).toContain(`${OTHER_ACCOUNT_NAME} (${OTHER_ACCOUNT_EMAIL})`);
  });

  it("order-no-answer writes the order down and never answers", async () => {
    const store = await storeWith(["sandbox"], ["order-no-answer"]);
    const { body } = await charge(store, TEST_CARD);
    await expect(
      fetch(`${store.address}/order`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", cookie: CART },
        body: new URLSearchParams(orderFields("card", body.token)).toString(),
        signal: AbortSignal.timeout(800),
      }),
    ).rejects.toThrow();
    expect(store.state.orders).toHaveLength(1);
    expect(store.state.sandbox.presses).toBe(1);
  });

  it("order-slow keeps the answer back, and still places the order", async () => {
    const store = await storeWith(["sandbox"], ["order-slow"]);
    const { body } = await charge(store, TEST_CARD);
    const started = Date.now();
    const response = await postForm(store, "/order", orderFields("card", body.token), CART);
    expect(Date.now() - started).toBeGreaterThanOrEqual(2000);
    expect(response.status).toBe(200);
    expect(store.state.orders).toHaveLength(1);
  });

  it("counts a press that is refused, and never keeps a typed value", async () => {
    const store = await storeWith(["sandbox"], ["total-jumps"]);
    await postForm(store, "/order", orderFields("card", "nonexistent"), CART);
    expect(store.state.sandbox.presses).toBe(1);
    expect(JSON.stringify(store.state.sandbox)).not.toContain(TEST_CARD);
  });
});

describe("the saved address of the test account (guided setup)", () => {
  it("fills the checkout's form for the signed-in test account", async () => {
    const store = await storeWith(["sandbox"]);
    const html = await (await get(store, "/checkout", `${CART}; sandbox_account=1`)).text();
    expect(html).toContain(`value="${SAVED_ADDRESS.buildingNumber}"`);
    expect(html).toContain(`value="${SAVED_ADDRESS.mobile}"`);
  });

  it("leaves the form empty when nobody is signed in", async () => {
    const store = await storeWith(["sandbox"]);
    const html = await (await get(store, "/checkout", CART)).text();
    expect(html).not.toContain(`value="${SAVED_ADDRESS.buildingNumber}"`);
  });

  it("leaves the form empty with no-saved-address, even when signed in", async () => {
    const store = await storeWith(["sandbox", "no-saved-address"]);
    const html = await (await get(store, "/checkout", `${CART}; sandbox_account=1`)).text();
    expect(html).not.toContain(`value="${SAVED_ADDRESS.buildingNumber}"`);
  });
});

describe("spec 010 (T097b): the bank's page and the third-site trap", () => {
  it("sends a card order to the bank first, and places it when the bank returns the shopper", async () => {
    const store = await storeWith(["sandbox", "payment-at-bank"]);
    const { body } = await charge(store, TEST_CARD);
    const response = await postForm(store, "/order", orderFields("card", body.token), CART);
    expect(response.status).toBe(303);
    const location = response.headers.get("location") ?? "";
    expect(location.startsWith(`${store.otherSite.address}/bank?back=`)).toBe(true);
    expect(store.state.orders).toHaveLength(0);

    const bank = await fetch(location);
    const bankHtml = await bank.text();
    expect(bankHtml).toContain(BANK_CARD_NUMBER);
    expect(bankHtml).toContain(BANK_CODE_FIELD);

    const back = new URL(location).searchParams.get("back") ?? "";
    const returned = await fetch(back, { headers: { cookie: CART }, redirect: "manual" });
    const html = await returned.text();
    expect(returned.status).toBe(200);
    expect(html).toContain("DS-000001");
    expect(html).toContain('"purchase"');
    expect(store.state.orders).toHaveLength(1);
  });

  it("answers the payment step's POST with a redirect to the other site with payment-third-site", async () => {
    const store = await storeWith([], ["payment-third-site"]);
    const response = await postForm(store, "/payment", ADDRESS, CART);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${store.otherSite.address}/landing`);
  });
});
