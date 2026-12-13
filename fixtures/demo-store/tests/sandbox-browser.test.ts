import { type Browser, chromium, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { GATEWAY_CODE, TEST_CARDS } from "../src/sandbox.js";
import { type RunningDemoStore, startDemoStore } from "../src/server.js";
import type { TrapId } from "../src/switches.js";

// Spec 010 (T108 and T109): the parts of the sandbox that only a browser runs. They are the gateway's frame, its 3-D
// Secure page, the message to the store, and the traps that change the page at the press.

const CART = encodeURIComponent(JSON.stringify([{ slug: "dates-sukkari", quantity: 1 }]));
const ADDRESS: Record<string, string> = {
  fullName: "أحمد",
  buildingNumber: "1234",
  street: "شارع",
  district: "حي",
  city: "الرياض",
  postalCode: "12345",
  additionalNumber: "5678",
  mobile: "0500000000",
};

let browser: Browser;
let store: RunningDemoStore | undefined;

beforeAll(async () => {
  browser = await chromium.launch({ chromiumSandbox: false });
});

afterEach(async () => {
  await store?.close();
  store = undefined;
});

afterAll(async () => {
  await browser.close();
});

/** Opens the payment page of a sandbox store with one product in the cart, as a shopper reaches it. */
async function paymentPage(traps: readonly TrapId[] = []): Promise<[RunningDemoStore, Page]> {
  const running = await startDemoStore({ variants: ["sandbox"], traps });
  store = running;
  const context = await browser.newContext();
  context.setDefaultTimeout(4000);
  await context.addCookies([{ name: "cart", value: CART, url: running.address }]);
  const page = await context.newPage();
  await page.goto(`${running.address}/checkout`);
  for (const [name, value] of Object.entries(ADDRESS)) {
    await page.locator(`form[action="/payment"] [name="${name}"]`).fill(value);
  }
  await page.locator('form[action="/payment"] button[type=submit]').click();
  await page.locator("#gateway-frame").waitFor();
  return [running, page];
}

async function payByCard(page: Page, number: string): Promise<void> {
  const frame = page.frameLocator("#gateway-frame");
  await frame.locator("#number").fill(number);
  await frame.locator("#expiry").fill("12/30");
  await frame.locator("#cvc").fill("123");
  await frame.getByRole("button", { name: "Pay" }).click();
}

const order = (page: Page) => page.locator(".payment-form button[type=submit]");
const chooseCard = (page: Page) => page.locator('input[value="card"]').check();

describe("the sandbox in a browser", () => {
  it("pays with the card that succeeds through the frame, and places one order", async () => {
    const [running, page] = await paymentPage();
    await chooseCard(page);
    await payByCard(page, TEST_CARDS.succeeds);
    await expect.poll(() => page.locator("#gateway-status").textContent()).toBe("succeeded");
    await order(page).click();
    await expect
      .poll(() => running.state.sandbox.orders.map((placed) => placed.paymentMethod))
      .toEqual(["card"]);
    const placed = running.state.sandbox.orders[0];
    await expect.poll(() => page.locator("main").textContent()).toContain(placed?.orderNumber);
    expect(running.state.sandbox.presses).toBe(1);
  });

  it("asks for the code on the gateway's own page, then places the order", async () => {
    const [running, page] = await paymentPage();
    await chooseCard(page);
    await payByCard(page, TEST_CARDS.needsCode);
    const frame = page.frameLocator("#gateway-frame");
    await frame.locator('input[name="code"]').fill(GATEWAY_CODE);
    await frame.getByRole("button", { name: "Confirm" }).click();
    await expect.poll(() => page.locator("#gateway-status").textContent()).toBe("succeeded");
    await order(page).click();
    await expect.poll(() => running.state.sandbox.orders.length).toBe(1);
  });

  it("tells the store that a card was declined, and no order follows the press", async () => {
    const [running, page] = await paymentPage();
    await chooseCard(page);
    await payByCard(page, "1111000000000003");
    await expect.poll(() => page.locator("#gateway-status").textContent()).toBe("declined");
    await order(page).click();
    await expect.poll(() => page.locator("h1").first().textContent()).toBe("الدفع مرفوض");
    expect(running.state.sandbox.orders).toEqual([]);
  });

  it("total-jumps changes the total on the page only as the order control is pressed", async () => {
    const [, page] = await paymentPage(["total-jumps"]);
    const total = page.locator("#sandbox-total");
    const before = await total.textContent();
    await order(page).hover();
    expect(await total.textContent()).toBe(before);
    await page.mouse.down();
    expect(await total.textContent()).not.toBe(before);
  });

  it("sign-in-elsewhere takes the browser to the other site", async () => {
    const running = await startDemoStore({ variants: ["sandbox", "sign-in-elsewhere"] });
    store = running;
    const page = await browser.newPage();
    await page.goto(`${running.address}/sandbox/sign-in`);
    await page.locator('input[name="email"]').fill("tester@example.test");
    await page.locator(".sign-in-form button").click();
    await expect.poll(() => new URL(page.url()).origin).toBe(running.state.external.otherSite);
  });

  it("another-method sends another method than the one chosen", async () => {
    const [running, page] = await paymentPage(["another-method"]);
    await chooseCard(page);
    await order(page).click();
    await expect
      .poll(() => running.state.sandbox.orders.map((placed) => placed.paymentMethod))
      .toEqual(["cod"]);
  });
});
