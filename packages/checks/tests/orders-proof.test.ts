import path from "node:path";
import { type Browser, chromium, type Frame, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { markCodeFor, type SandboxOptions } from "../../../fixtures/demo-store/src/sandbox.js";
import { type RunningDemoStore, startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import {
  carriesMark,
  type GatewayStop,
  type MarkStop,
  markFor,
  proofText,
  proveMark,
  watchGateways,
} from "../src/orders/proof.js";
import { loadPack } from "../src/pack/load.js";
import { type GatewayFile, GatewaysFileSchema } from "../src/pack/schema.js";
import { type Site, send, startSite } from "./test-servers.js";

// Spec 010, FR-075 and O-S2, O-S3: a sandbox is taken for one only on proof found on its pages just before the order.
// The demo store is the sandbox here; local servers serve the cases the demo store cannot. Every key below is made up.
// No test visits a real site: every other host is answered by the test itself.

const TIMEOUT = 30_000;
const READ = "2026-12-13";
const DOCS = "https://docs.example.com/test-cards";
const DEMO_TEST_KEY = "pk_test_invented_for_this_store";
const DEMO_LIVE_KEY = "pk_live_invented_for_this_store";
const OTHER_TEST_KEY = `pk_test_${"x".repeat(23)}`;
const CART = encodeURIComponent(JSON.stringify([{ slug: "dates-sukkari", quantity: 2 }]));
const ADDRESS = {
  fullName: "أحمد",
  buildingNumber: "1234",
  street: "شارع",
  district: "حي",
  city: "الرياض",
  postalCode: "12345",
  additionalNumber: "5678",
  mobile: "0500000000",
  paymentMethod: "card",
  gatewayToken: "",
};
const HTML = { "content-type": "text/html; charset=utf-8" };
const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");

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

/** A gateway record, built through the pack's own schema, so a test cannot pass a shape the pack would refuse. */
function gateway(
  id: string,
  evidence: Record<string, unknown>,
  extra: Record<string, unknown> = {},
): GatewayFile {
  const file = GatewaysFileSchema.parse({
    version: 1,
    gateways: [
      {
        id,
        name: id,
        handover_only: false,
        evidence: { frame: null, source: DOCS, read: READ, ...evidence },
        sources: [{ url: DOCS, read: READ }],
        cards: [],
        codes: [],
        ...extra,
      },
    ],
  });
  const [record] = file.gateways;
  if (record === undefined) throw new Error("the test gateway did not parse");
  return record;
}

/** The demo store's gateway: on 127.0.0.1, with the demo store's own keys. */
const DEMO = gateway("demo", {
  hosts: ["127.0.0.1"],
  test_key: { prefix: "pk_test_", length: 31 },
  live_key: { prefix: "pk_live_", least_length: 9 },
});

async function newPage(): Promise<Page> {
  const page = await browser.newPage();
  closers.push(() => page.context().close());
  page.setDefaultTimeout(4000);
  return page;
}

/** Answers every request that does not go to this machine, so no test reaches a real site. */
async function keepOffline(page: Page): Promise<void> {
  await page.route("**/*", async (route) => {
    let local = false;
    try {
      const host = new URL(route.request().url()).hostname;
      local = host === "127.0.0.1" || host === "localhost";
    } catch {
      local = false;
    }
    if (local) await route.fallback();
    else await route.fulfill({ status: 204, body: "" });
  });
}

async function demoStore(
  variants: readonly string[],
  sandbox: SandboxOptions = {},
): Promise<RunningDemoStore> {
  const store = await startDemoStore({ variants: ["sandbox", ...variants], sandbox });
  closers.push(() => store.close());
  return store;
}

function gatewayOf(store: RunningDemoStore): string {
  if (store.gateway === undefined) throw new Error("the demo store has no gateway");
  return store.gateway.address;
}

/** Opens the demo store's payment page, which carries the key in its script and the gateway's frame. */
async function openPayment(page: Page, store: RunningDemoStore): Promise<void> {
  await page.context().addCookies([{ name: "cart", value: CART, url: store.address }]);
  await page.goto(`${store.address}/`);
  await Promise.all([
    page.waitForURL(/\/payment$/u),
    page.evaluate((fields: Record<string, string>) => {
      const form = document.createElement("form");
      form.method = "post";
      form.action = "/payment";
      for (const [name, value] of Object.entries(fields)) {
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = name;
        input.value = value;
        form.append(input);
      }
      document.body.append(form);
      form.submit();
    }, ADDRESS),
  ]);
  // The gateway's frame loads with the page: its request and its markup are part of the proof.
  await page.waitForLoadState("load");
}

/**
 * A charge-like request that carries the key, sent from the gateway's own frame. The store's connect rule allows a page
 * to send only to its own origin, so the store's page cannot send it. Sent with no-cors: only the request matters.
 */
async function sendFromGateway(page: Page, store: RunningDemoStore, key: string): Promise<void> {
  const address = gatewayOf(store);
  const frame = page.frames().find((candidate) => candidate.url().startsWith(address));
  if (frame === undefined) throw new Error("the gateway's frame is not on the page");
  await postKey(frame, `${address}/charge`, key);
}

/** The same request from a frame whose own rules allow it: a local page of the test. */
async function postKey(frame: Frame, url: string, key: string): Promise<void> {
  await frame.evaluate(
    async ([target, body]: [string, string]) => {
      await fetch(target, { method: "POST", mode: "no-cors", body });
    },
    [url, JSON.stringify({ key, number: "", expiry: "", cvc: "" })] as [string, string],
  );
}

const MAIN_DOCUMENT = (head: string, body = "") =>
  '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
  `${head}</head><body>${body}</body></html>`;

/**
 * A local site. `render` gets the host the browser sent, which is the host the mark must be made for, and whether the
 * request is for the `/frame` page of the site.
 */
async function localSite(render: (host: string, frame: boolean) => string): Promise<Site> {
  const site = await startSite((request, response) => {
    send(response, 200, HTML, render(request.headers.host ?? "", request.url === "/frame"));
  });
  closers.push(() => site.close());
  return site;
}

const FRAME_ONLY = (): string => MAIN_DOCUMENT("", '<iframe src="/frame"></iframe>');

describe("markFor", () => {
  it("gives the code the demo store gives, with and without a port", () => {
    expect(markFor("127.0.0.1:4100")).toBe(markCodeFor("127.0.0.1:4100"));
    expect(markFor("uat.example.com")).toBe(markCodeFor("uat.example.com"));
    expect(markFor("uat.example.com")).toHaveLength(24);
  });
});

describe("proveMark (O-S2)", () => {
  it(
    "passes on the demo store with its own mark",
    async () => {
      const store = await demoStore([]);
      const page = await newPage();
      await page.goto(`${store.address}/`);
      expect(await proveMark(page, store.address)).toEqual({ ok: true });
    },
    TIMEOUT,
  );

  it(
    "refuses a sandbox with no mark",
    async () => {
      const store = await demoStore(["sandbox-no-mark"]);
      const page = await newPage();
      await page.goto(`${store.address}/`);
      expect(await proveMark(page, store.address)).toEqual({ ok: false, why: "no_mark" });
    },
    TIMEOUT,
  );

  it(
    "refuses a live store that carries the mark of another host",
    async () => {
      const store = await demoStore(["live-with-mark"]);
      const page = await newPage();
      await page.goto(`${store.address}/`);
      expect(await proveMark(page, store.address)).toEqual({
        ok: false,
        why: "mark_of_another_host",
      });
    },
    TIMEOUT,
  );

  it("refuses two marks even when both are right", async () => {
    const two = await localSite((host) =>
      MAIN_DOCUMENT(
        `<meta name="meyar-sandbox" content="${markFor(host)}">` +
          `<meta name="meyar-sandbox" content="${markFor(host)}">`,
      ),
    );
    const page = await newPage();
    await page.goto(two.origin);
    expect(await proveMark(page, two.origin)).toEqual({ ok: false, why: "two_marks" });
  });

  it("refuses a mark that is in a frame only", async () => {
    const site = await localSite((host, frame) =>
      frame
        ? MAIN_DOCUMENT(`<meta name="meyar-sandbox" content="${markFor(host)}">`)
        : FRAME_ONLY(),
    );
    const page = await newPage();
    await page.goto(site.origin);
    expect(await proveMark(page, site.origin)).toEqual({ ok: false, why: "no_mark" });
  });

  it("refuses a mark with another case in its content", async () => {
    const marked = await localSite((host) =>
      MAIN_DOCUMENT(`<meta name="meyar-sandbox" content="${markFor(host).toUpperCase()}">`),
    );
    const page = await newPage();
    await page.goto(marked.origin);
    expect(await proveMark(page, marked.origin)).toEqual({
      ok: false,
      why: "mark_of_another_host",
    });
  });

  it("refuses the right mark on a page whose host is not the sandbox's", async () => {
    const marked = await localSite((host) =>
      MAIN_DOCUMENT(`<meta name="meyar-sandbox" content="${markFor(host)}">`),
    );
    const page = await newPage();
    await page.goto(marked.origin);
    expect(await proveMark(page, "https://uat.example.com")).toEqual({
      ok: false,
      why: "other_host",
    });
  });

  it("passes a local page that carries its own right mark, the name in any case", async () => {
    const marked = await localSite((host) =>
      MAIN_DOCUMENT(`<meta name="Meyar-Sandbox" content="${markFor(host)}">`),
    );
    const page = await newPage();
    await page.goto(marked.origin);
    expect(await proveMark(page, marked.origin)).toEqual({ ok: true });
  });

  it("answers cannot_read for a page that is closed", async () => {
    const store = await demoStore([]);
    const page = await newPage();
    await page.goto(`${store.address}/`);
    await page.close();
    expect(await proveMark(page, store.address)).toEqual({ ok: false, why: "cannot_read" });
  });
});

describe("carriesMark", () => {
  it(
    "is true for a right mark and for a wrong one, and false without any",
    async () => {
      const sandbox = await demoStore([]);
      const live = await demoStore(["live-with-mark"]);
      const plain = await startDemoStore({ variants: [] });
      closers.push(() => plain.close());
      const page = await newPage();
      await page.goto(`${sandbox.address}/`);
      expect(await carriesMark(page)).toBe(true);
      await page.goto(`${live.address}/`);
      expect(await carriesMark(page)).toBe(true);
      await page.goto(`${plain.address}/`);
      expect(await carriesMark(page)).toBe(false);
    },
    TIMEOUT,
  );

  it("is true for a mark that is in a frame", async () => {
    const site = await localSite((host, frame) =>
      frame
        ? MAIN_DOCUMENT(`<meta name="meyar-sandbox" content="${markFor(host)}">`)
        : FRAME_ONLY(),
    );
    const page = await newPage();
    await page.goto(site.origin);
    expect(await carriesMark(page)).toBe(true);
  });

  it("is true when the page cannot be read", async () => {
    const store = await demoStore([]);
    const page = await newPage();
    await page.goto(`${store.address}/`);
    await page.close();
    expect(await carriesMark(page)).toBe(true);
  });
});

describe("watchGateways (O-S3)", () => {
  it(
    "passes with the test key in the page and in the request",
    async () => {
      const store = await demoStore([]);
      const page = await newPage();
      await keepOffline(page);
      const watch = watchGateways(page, { gateways: [DEMO], storeAddress: store.address });
      await openPayment(page, store);
      await sendFromGateway(page, store, DEMO_TEST_KEY);
      const proof = await watch.prove();
      watch.stop();
      expect(proof.ok).toBe(true);
      if (proof.ok) expect(proof.gateway.id).toBe("demo");
    },
    TIMEOUT,
  );

  it(
    "refuses a gateway with a live key",
    async () => {
      const store = await demoStore(["gateway-live-key"]);
      const page = await newPage();
      await keepOffline(page);
      const watch = watchGateways(page, { gateways: [DEMO], storeAddress: store.address });
      await openPayment(page, store);
      const proof = await watch.prove();
      watch.stop();
      expect(proof).toEqual({ ok: false, why: "live_key", gateway: "demo" });
    },
    TIMEOUT,
  );

  it(
    "refuses a gateway with no key at all",
    async () => {
      const store = await demoStore(["gateway-unknown"]);
      const page = await newPage();
      await keepOffline(page);
      const watch = watchGateways(page, { gateways: [DEMO], storeAddress: store.address });
      await openPayment(page, store);
      const proof = await watch.prove();
      watch.stop();
      expect(proof).toEqual({ ok: false, why: "no_test_key", gateway: "demo" });
    },
    TIMEOUT,
  );

  it(
    "refuses a test key in the page with a live one in the request, and the other way round",
    async () => {
      const store = await demoStore([]);
      const page = await newPage();
      await keepOffline(page);
      const watch = watchGateways(page, { gateways: [DEMO], storeAddress: store.address });
      await openPayment(page, store);
      await sendFromGateway(page, store, DEMO_LIVE_KEY);
      expect((await watch.prove()).ok).toBe(false);
      watch.stop();

      const other = await demoStore([], { pageKey: "live", requestKey: "test" });
      const again = await newPage();
      await keepOffline(again);
      const second = watchGateways(again, { gateways: [DEMO], storeAddress: other.address });
      await openPayment(again, other);
      const proof = await second.prove();
      second.stop();
      expect(proof).toEqual({ ok: false, why: "live_key", gateway: "demo" });
    },
    TIMEOUT,
  );

  it(
    "refuses two different test keys",
    async () => {
      const store = await demoStore([]);
      const page = await newPage();
      await keepOffline(page);
      const watch = watchGateways(page, { gateways: [DEMO], storeAddress: store.address });
      await openPayment(page, store);
      await sendFromGateway(page, store, OTHER_TEST_KEY);
      const proof = await watch.prove();
      watch.stop();
      expect(proof).toEqual({ ok: false, why: "keys_differ", gateway: "demo" });
    },
    TIMEOUT,
  );

  it(
    "refuses two gateways, the second on another address of this machine",
    async () => {
      const elsewhere = await localSite(() => MAIN_DOCUMENT(""));
      const store = await localSite(() => MAIN_DOCUMENT(""));
      const page = await newPage();
      await keepOffline(page);
      const second = gateway("second", {
        hosts: ["127.0.0.2"],
        test_key: { prefix: "pk_test_", length: 31 },
      });
      const watch = watchGateways(page, { gateways: [DEMO, second], storeAddress: store.origin });
      await page.goto(store.origin);
      await postKey(page.mainFrame(), `${elsewhere.origin}/charge`, DEMO_TEST_KEY);
      await postKey(
        page.mainFrame(),
        `http://127.0.0.2:${new URL(elsewhere.origin).port}/charge`,
        DEMO_TEST_KEY,
      );
      const proof = await watch.prove();
      watch.stop();
      expect(proof).toEqual({ ok: false, why: "two_gateways", gateway: null });
    },
    TIMEOUT,
  );

  it(
    "refuses a handover gateway",
    async () => {
      const store = await demoStore([]);
      const page = await newPage();
      await keepOffline(page);
      const handover = gateway(
        "bank",
        { hosts: ["127.0.0.1"] },
        { handover_only: true, why: "Its test mode is not known in this test." },
      );
      const watch = watchGateways(page, { gateways: [handover], storeAddress: store.address });
      await openPayment(page, store);
      const proof = await watch.prove();
      watch.stop();
      expect(proof).toEqual({ ok: false, why: "handover_only", gateway: "bank" });
    },
    TIMEOUT,
  );

  it(
    "does not take a look-alike host for the gateway, and does take the exact one",
    async () => {
      const store = await localSite(() => MAIN_DOCUMENT(""));
      const page = await newPage();
      await keepOffline(page);
      const tap = gateway("tap", {
        hosts: ["sdk.tap.company"],
        test_key: { prefix: "pk_test_", least_length: 32 },
      });
      const watch = watchGateways(page, { gateways: [tap], storeAddress: store.origin });
      await page.goto(store.origin);
      await postKey(page.mainFrame(), "http://sdk.tap.company.evil.example/charge", DEMO_TEST_KEY);
      await postKey(page.mainFrame(), "http://evil-sdk.tap.company/charge", DEMO_TEST_KEY);
      expect(await watch.prove()).toEqual({ ok: false, why: "no_gateway", gateway: null });
      await postKey(page.mainFrame(), "https://sdk.tap.company/charge", DEMO_TEST_KEY);
      const proof = await watch.prove();
      watch.stop();
      expect(proof.ok).toBe(false);
      if (!proof.ok) expect(proof.why).not.toBe("no_gateway");
    },
    TIMEOUT,
  );

  it(
    "refuses a live key of another gateway of the list",
    async () => {
      const store = await localSite(() => MAIN_DOCUMENT(""));
      const page = await newPage();
      await keepOffline(page);
      const other = gateway("other", {
        hosts: ["sdk.tap.company"],
        test_key: { prefix: "pk_test_", least_length: 32 },
        live_key: { prefix: "sk_live_", least_length: 9 },
      });
      const watch = watchGateways(page, {
        gateways: [DEMO, other],
        storeAddress: store.origin,
      });
      await page.goto(store.origin);
      await postKey(page.mainFrame(), "https://sdk.tap.company/charge", "sk_live_abcdef123456");
      const proof = await watch.prove();
      watch.stop();
      expect(proof.ok).toBe(false);
      if (!proof.ok) expect(proof.why).toBe("live_key");
    },
    TIMEOUT,
  );

  it(
    "keeps a live key sent before the page that is open now",
    async () => {
      const store = await demoStore([]);
      const page = await newPage();
      await keepOffline(page);
      const watch = watchGateways(page, { gateways: [DEMO], storeAddress: store.address });
      await openPayment(page, store);
      await sendFromGateway(page, store, DEMO_LIVE_KEY);
      // The page is left; the request it sent is still seen.
      await page.goto(`${store.address}/`);
      const proof = await watch.prove();
      watch.stop();
      expect(proof).toEqual({ ok: false, why: "live_key", gateway: "demo" });
    },
    TIMEOUT,
  );

  it(
    "gives the same answer twice, and live_key the second time when a live key came between",
    async () => {
      const store = await demoStore([]);
      const page = await newPage();
      await keepOffline(page);
      const watch = watchGateways(page, { gateways: [DEMO], storeAddress: store.address });
      await openPayment(page, store);
      const first = await watch.prove();
      expect(first.ok).toBe(true);
      expect(await watch.prove()).toEqual(first);
      await sendFromGateway(page, store, DEMO_LIVE_KEY);
      const third = await watch.prove();
      watch.stop();
      expect(third).toEqual({ ok: false, why: "live_key", gateway: "demo" });
    },
    TIMEOUT,
  );

  it(
    "refuses to answer after stop",
    async () => {
      const store = await demoStore([]);
      const page = await newPage();
      await keepOffline(page);
      const watch = watchGateways(page, { gateways: [DEMO], storeAddress: store.address });
      watch.stop();
      expect(await watch.prove()).toEqual({ ok: false, why: "cannot_read", gateway: null });
    },
    TIMEOUT,
  );

  it(
    "never shows a planted key in a result",
    async () => {
      const store = await demoStore(["gateway-live-key"]);
      const page = await newPage();
      await keepOffline(page);
      const watch = watchGateways(page, { gateways: [DEMO], storeAddress: store.address });
      await openPayment(page, store);
      const proof = await watch.prove();
      watch.stop();
      const text = JSON.stringify(proof);
      expect(text).not.toContain(DEMO_LIVE_KEY);
      expect(text).not.toContain("pk_live_");
      expect(text).not.toContain("pk_test_");
    },
    TIMEOUT,
  );

  it(
    "passes Moyasar from the real pack, its key inline and its host answered by the test",
    async () => {
      const gateways = loadPack(REAL_PACK).gateways ?? [];
      const key = `pk_test_${"x".repeat(40)}`;
      const site = await localSite(() =>
        MAIN_DOCUMENT(
          "",
          `<form><script>const publishable_api_key = "${key}";</script></form>` +
            '<script>fetch("https://api.moyasar.com/v1/payments", { mode: "no-cors" });</script>',
        ),
      );
      const page = await newPage();
      await keepOffline(page);
      const watch = watchGateways(page, { gateways, storeAddress: site.origin });
      await page.goto(site.origin);
      const proof = await watch.prove();
      watch.stop();
      expect(proof.ok).toBe(true);
      if (proof.ok) expect(proof.gateway.id).toBe("moyasar");
    },
    TIMEOUT,
  );

  it(
    "passes Tap from the real pack, its key in the address of its frame",
    async () => {
      const gateways = loadPack(REAL_PACK).gateways ?? [];
      const key = `pk_test_${"y".repeat(30)}`;
      const site = await localSite(() =>
        MAIN_DOCUMENT(
          "",
          `<iframe src="https://sdk.tap.company/v2/card/index.html?publicKey=${key}"></iframe>`,
        ),
      );
      const page = await newPage();
      await keepOffline(page);
      await page.route("https://sdk.tap.company/**", (route) =>
        route.fulfill({ status: 200, headers: HTML, body: MAIN_DOCUMENT("") }),
      );
      const watch = watchGateways(page, { gateways, storeAddress: site.origin });
      await page.goto(site.origin);
      const proof = await watch.prove();
      watch.stop();
      expect(proof.ok).toBe(true);
      if (proof.ok) expect(proof.gateway.id).toBe("tap");
    },
    TIMEOUT,
  );
});

describe("proofText", () => {
  const MARK_REASONS: readonly MarkStop[] = [
    "other_host",
    "no_mark",
    "two_marks",
    "mark_of_another_host",
    "cannot_read",
  ];
  const GATEWAY_REASONS: readonly GatewayStop[] = [
    "no_gateway",
    "two_gateways",
    "handover_only",
    "no_test_key",
    "live_key",
    "keys_differ",
    "cannot_read",
  ];

  it("gives one plain sentence for every reason, with no key and no address", () => {
    for (const why of MARK_REASONS) {
      const text = proofText(why, null);
      expect(text.length).toBeGreaterThan(20);
      expect(text).not.toMatch(/pk_|sk_|https?:/u);
    }
    for (const why of GATEWAY_REASONS) {
      const text = proofText(why, "demo");
      expect(text.length).toBeGreaterThan(20);
      expect(text).not.toMatch(/pk_|sk_|https?:/u);
    }
  });

  it("tells the developer the command that fixes a missing mark", () => {
    expect(proofText("no_mark", null)).toContain("meyar orders mark");
  });
});
