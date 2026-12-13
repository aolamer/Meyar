import fs from "node:fs";
import path from "node:path";
import { type Browser, chromium } from "playwright";
import { afterEach, describe, expect, it } from "vitest";
import {
  BANK_CARD_NUMBER,
  BANK_CODE_FIELD,
  BANK_NAME,
} from "../../fixtures/demo-store/src/other-site.js";
import { TEST_CARDS } from "../../fixtures/demo-store/src/sandbox.js";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { main } from "../../packages/checks/src/cli/main.js";
import {
  ADDRESS,
  answers,
  capture,
  filesUnder,
  freePort,
  orderAsPerson,
  pageAt,
  poll,
  portAnswers,
  purchaseSent,
  watchDeps,
  watchProject,
} from "./watch-helpers.js";

// Spec 010 (US8, FR-058, W-S1, W-S5, W-S6, W-S8, SC-012): `meyar watch` on the demo store, through main(). A stand-in for
// the person reaches the window over the debugging port, types the address, chooses cash on delivery and places the order.
// It is a test-side stand-in only: the product gets no hook for it.

const TIMEOUT = 120_000;
const scratch: string[] = [];
const closers: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close().catch(() => undefined);
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

interface Watched {
  readonly kind: string;
  readonly ending: string;
  readonly order_completed_by_word: string;
  readonly where: string;
  readonly journey: { readonly id: string } | null;
  readonly results: ReadonlyArray<{
    readonly ruleId: string;
    readonly status: string;
    readonly tracking?: { readonly verdict?: string; readonly param?: string };
  }>;
}

function resultOf(json: Watched, ruleId: string) {
  return json.results.find((result) => result.ruleId === ruleId);
}

/** After a window is closed, the browser of the window is gone: the debugging port no longer answers (W-S8). */
async function expectNoBrowser(port: number): Promise<void> {
  await poll(async () => ((await portAnswers(port)) ? undefined : true), "the browser to close");
}

/** Starts `meyar watch` with the given answers; the stand-in is passed the browser when the turn comes. */
function startWatch(args: string[], port: number, answer: ReturnType<typeof answers>) {
  const io = capture();
  const started: { code: number | null } = { code: null };
  const run = main(["watch", ...args], { ...io, ask: answer.ask }, watchDeps(port)).then((code) => {
    started.code = code;
    return code;
  });
  return { io, run, started };
}

/** The turn: the window is handed over, and the stand-in is connected to it. */
async function theTurn(
  io: ReturnType<typeof capture>,
  port: number,
  started: { code: number | null },
): Promise<Browser> {
  const browser = await poll(async () => {
    if (started.code !== null)
      throw new Error(`meyar watch ended with ${started.code}: ${io.stderr()}`);
    try {
      return await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    } catch {
      return undefined;
    }
  }, "the window's debugging port");
  closers.push(() => browser.close());
  await poll(async () => (io.stderr().includes("It is your turn") ? true : undefined), "the turn");
  return browser;
}

describe("meyar watch on the demo store", () => {
  it(
    "walks clicked-from-search to the checkout, a person orders cash on delivery, and the report says who did what",
    async () => {
      const store = await startDemoStore({ variants: ["lists"] });
      closers.push(() => store.close());
      const port = await freePort();
      const project = await watchProject(store.address, scratch);
      const answer = answers("yes", "yes");
      const { io, run, started } = startWatch(
        [
          "--scenario",
          "clicked-from-search",
          "--config",
          project.config,
          "--map",
          project.map,
          "--scenarios",
          project.scenarios,
          "--no-sandbox",
          "--tracking",
          project.tracking,
          "--report-dir",
          path.join(project.dir, "watched"),
        ],
        port,
        answer,
      );
      const browser = await theTurn(io, port, started);
      const page = await pageAt(browser, store.address);
      await orderAsPerson(page);
      await page.close();

      const code = await run;
      expect(code, io.stderr()).toBe(0);
      const json = JSON.parse(
        fs.readFileSync(path.join(project.dir, "watched", "watched.json"), "utf8"),
      ) as Watched;
      expect(json).toMatchObject({
        kind: "watched",
        order_completed_by_word: "yes",
        ending: "completed",
        where: "checkout",
        journey: { id: "clicked-from-search" },
      });
      expect(JSON.stringify(json)).not.toMatch(/score/iu);
      expect(resultOf(json, "tracking.ga4-purchase")?.status).toBe("pass");
      expect(resultOf(json, "tracking.bought-from-search.purchase")?.status).toBe("pass");
      expect(io.stdout()).toContain(
        "Meyar walked to the checkout page. A person placed the order.",
      );
      expect(io.stderr()).toContain("stay on that page for a few seconds");
      await expectNoBrowser(port);
      expect(store.trackingSink.hits()).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "fails the link that the chain drops its list from, names the detail, and exits 1",
    async () => {
      const store = await startDemoStore({ bugs: ["chain-drops-list"], variants: ["lists"] });
      closers.push(() => store.close());
      const port = await freePort();
      const project = await watchProject(store.address, scratch);
      const { io, run, started } = startWatch(
        [
          "--scenario",
          "clicked-from-search",
          "--config",
          project.config,
          "--map",
          project.map,
          "--scenarios",
          project.scenarios,
          "--no-sandbox",
          "--tracking",
          project.tracking,
          "--report-dir",
          path.join(project.dir, "watched"),
        ],
        port,
        answers("yes", "yes"),
      );
      const browser = await theTurn(io, port, started);
      const ordering = await pageAt(browser, store.address);
      await orderAsPerson(ordering);
      await ordering.close();
      const code = await run;
      expect(code, io.stderr()).toBe(1);
      const json = JSON.parse(
        fs.readFileSync(path.join(project.dir, "watched", "watched.json"), "utf8"),
      ) as Watched;
      const link = resultOf(json, "tracking.bought-from-search.begin_checkout");
      expect(link?.status).toBe("fail");
      expect(link?.tracking?.param).toBe("items.item_list_id");
      await expectNoBrowser(port);
      expect(store.trackingSink.hits()).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "fails the purchase sent twice, and exits 1",
    async () => {
      const store = await startDemoStore({ bugs: ["purchase-twice"], variants: ["lists"] });
      closers.push(() => store.close());
      const port = await freePort();
      const project = await watchProject(store.address, scratch);
      const { io, run, started } = startWatch(
        [
          "--scenario",
          "clicked-from-search",
          "--config",
          project.config,
          "--map",
          project.map,
          "--scenarios",
          project.scenarios,
          "--no-sandbox",
          "--tracking",
          project.tracking,
          "--report-dir",
          path.join(project.dir, "watched"),
        ],
        port,
        answers("yes", "yes"),
      );
      const browser = await theTurn(io, port, started);
      const ordering = await pageAt(browser, store.address);
      await orderAsPerson(ordering);
      await ordering.close();
      const code = await run;
      expect(code, io.stderr()).toBe(1);
      const json = JSON.parse(
        fs.readFileSync(path.join(project.dir, "watched", "watched.json"), "utf8"),
      ) as Watched;
      expect(resultOf(json, "tracking.ga4-purchase")).toMatchObject({
        status: "fail",
        tracking: { verdict: "fail_times" },
      });
      expect(io.stdout()).toContain("the same event was sent more than once");
      await expectNoBrowser(port);
      expect(store.trackingSink.hits()).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "the window closed before an order, and the answer no: the purchase could not be tested, exit 0",
    async () => {
      const store = await startDemoStore({ variants: ["lists"] });
      closers.push(() => store.close());
      const port = await freePort();
      const project = await watchProject(store.address, scratch);
      const { io, run, started } = startWatch(
        [
          "--scenario",
          "clicked-from-search",
          "--config",
          project.config,
          "--map",
          project.map,
          "--scenarios",
          project.scenarios,
          "--no-sandbox",
          "--tracking",
          project.tracking,
          "--report-dir",
          path.join(project.dir, "watched"),
        ],
        port,
        answers("yes", "no"),
      );
      const browser = await theTurn(io, port, started);
      const page = await pageAt(browser, store.address);
      await page.close();
      const code = await run;
      expect(code, io.stderr()).toBe(0);
      const json = JSON.parse(
        fs.readFileSync(path.join(project.dir, "watched", "watched.json"), "utf8"),
      ) as Watched;
      expect(json.order_completed_by_word).toBe("no");
      expect(resultOf(json, "tracking.ga4-purchase")?.status).toBe("could_not_test");
      expect(store.state.orders).toEqual([]);
      await expectNoBrowser(port);
      expect(store.trackingSink.hits()).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "refuses before any page opens when an element of the journey is not in the map: exit 2, no report, no payment",
    async () => {
      const store = await startDemoStore({ variants: ["lists"] });
      closers.push(() => store.close());
      const port = await freePort();
      const project = await watchProject(store.address, scratch, {
        map: (map) => {
          const elements = map.elements as Record<string, unknown>;
          delete elements["search.input"];
        },
      });
      const { io, run } = startWatch(
        [
          "--scenario",
          "clicked-from-search",
          "--config",
          project.config,
          "--map",
          project.map,
          "--scenarios",
          project.scenarios,
          "--no-sandbox",
          "--tracking",
          project.tracking,
          "--report-dir",
          path.join(project.dir, "watched"),
        ],
        port,
        answers("yes"),
      );
      const code = await run;
      expect(code).toBe(2);
      expect(io.stderr()).toContain("search.input");
      expect(fs.existsSync(path.join(project.dir, "watched"))).toBe(false);
      expect(store.state.requestCounts["POST /payment"] ?? 0).toBe(0);
      expect(store.state.requestCounts["POST /order"] ?? 0).toBe(0);
      await expectNoBrowser(port);
      expect(store.trackingSink.hits()).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "without --scenario, hands the window over at the first page and writes that in the report",
    async () => {
      const store = await startDemoStore({ variants: ["lists"] });
      closers.push(() => store.close());
      const port = await freePort();
      const project = await watchProject(store.address, scratch);
      const { io, run, started } = startWatch(
        [
          "--config",
          project.config,
          "--map",
          project.map,
          "--scenarios",
          project.scenarios,
          "--no-sandbox",
          "--tracking",
          project.tracking,
          "--report-dir",
          path.join(project.dir, "watched"),
        ],
        port,
        answers("yes", "no"),
      );
      const browser = await theTurn(io, port, started);
      const page = await pageAt(browser, store.address);
      await page.close();
      const code = await run;
      expect(code, io.stderr()).toBe(0);
      const json = JSON.parse(
        fs.readFileSync(path.join(project.dir, "watched", "watched.json"), "utf8"),
      ) as Watched;
      expect(json).toMatchObject({ where: "first_page", journey: null });
      expect(io.stdout()).toContain(
        "Meyar opened the store and handed the window to a person at its first page.",
      );
      await expectNoBrowser(port);
      expect(store.trackingSink.hits()).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "ends by the time limit, with a fraction of a minute: the questions and the report come",
    async () => {
      const store = await startDemoStore({ variants: ["lists"] });
      closers.push(() => store.close());
      const port = await freePort();
      const project = await watchProject(store.address, scratch);
      const answer = answers("yes", "no");
      const { io, run } = startWatch(
        [
          "--config",
          project.config,
          "--map",
          project.map,
          "--scenarios",
          project.scenarios,
          "--no-sandbox",
          "--tracking",
          project.tracking,
          "--max-minutes",
          "0.05",
          "--report-dir",
          path.join(project.dir, "watched"),
        ],
        port,
        answer,
      );
      const code = await run;
      expect(code, io.stderr()).toBe(0);
      expect(answer.prompts()).toHaveLength(2);
      const json = JSON.parse(
        fs.readFileSync(path.join(project.dir, "watched", "watched.json"), "utf8"),
      ) as Watched;
      expect(json.ending).toBe("time_limit");
      await expectNoBrowser(port);
      expect(store.trackingSink.hits()).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "pays at the bank's page after the handover: the card, the bank's words, the typed details and the number are in no file",
    async () => {
      const store = await startDemoStore({ variants: ["lists", "payment-at-bank"] });
      closers.push(() => store.close());
      const port = await freePort();
      const project = await watchProject(store.address, scratch);
      const { io, run, started } = startWatch(
        [
          "--scenario",
          "clicked-from-search",
          "--config",
          project.config,
          "--map",
          project.map,
          "--scenarios",
          project.scenarios,
          "--no-sandbox",
          "--tracking",
          project.tracking,
          "--report-dir",
          path.join(project.dir, "watched"),
        ],
        port,
        answers("yes", "yes"),
      );
      const browser = await theTurn(io, port, started);
      const checkout = await pageAt(browser, store.address);
      for (const [name, value] of Object.entries(ADDRESS)) {
        await checkout.locator(`form[action="/payment"] [name="${name}"]`).fill(value);
      }
      await checkout.locator('form[action="/payment"] button[type=submit]').click();
      await checkout.locator("#gateway-frame").waitFor();
      await checkout.locator('input[value="card"]').check();
      const frame = checkout.frameLocator("#gateway-frame");
      await frame.locator("#number").fill(TEST_CARDS.succeeds);
      await frame.locator("#expiry").fill("12/30");
      await frame.locator("#cvc").fill("123");
      await frame.getByRole("button", { name: "Pay" }).click();
      await poll(
        async () =>
          (await checkout.locator("#gateway-status").textContent()) === "succeeded"
            ? true
            : undefined,
        "the charge",
      );
      await checkout.locator(".payment-form button[type=submit]").click();
      const bank = await pageAt(browser, store.otherSite.address);
      await bank.locator(`text=${BANK_CODE_FIELD}`).waitFor();
      const purchase = purchaseSent(bank);
      await bank.locator("#bank-return").click();
      await purchase;
      await poll(async () => (store.state.orders.length === 1 ? true : undefined), "the order");
      await checkout.close();
      const code = await run;
      expect(code, io.stderr()).toBe(0);

      // The planted words of the bank, the other site's host, the typed details, the card and the order's number.
      const secrets = [
        BANK_NAME,
        BANK_CARD_NUMBER,
        BANK_CODE_FIELD,
        new URL(store.otherSite.address).host,
        TEST_CARDS.succeeds,
        store.state.orders[0]?.orderNumber ?? "",
        ...Object.values(ADDRESS).filter((value) => value.length > 3),
      ];
      const written = filesUnder(path.join(project.dir, "watched"));
      expect(written.length).toBeGreaterThan(0);
      const texts = [
        io.stdout(),
        io.stderr(),
        ...written.map((file) => fs.readFileSync(file, "utf8")),
      ];
      // The search finds what it looks for: the store's own host is in the report.
      expect(texts.join("\n")).toContain(new URL(store.address).host);
      for (const secret of secrets) {
        expect(secret.length, secret).toBeGreaterThan(0);
        for (const text of texts) expect(text, secret).not.toContain(secret);
      }
      await expectNoBrowser(port);
      expect(store.trackingSink.hits()).toBe(0);
    },
    TIMEOUT,
  );
});
