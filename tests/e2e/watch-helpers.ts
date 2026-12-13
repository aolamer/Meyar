import fs from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { type Io, main } from "../../packages/checks/src/cli/main.js";
import { DEMO_CONFIG_FILE } from "./helpers.js";

// Spec 010 (US8, T102): the stand-in for the person and the project of `meyar watch` on the demo store. The journeys, the
// map and the plan are those of scenarios-any.test.ts (the lists variant), with one `purchase` event added to the plan.

const ROOT = path.resolve(import.meta.dirname, "../..");
const DEMO_DIR = path.join(ROOT, "fixtures", "demo-store");
const JOURNEYS = path.join(ROOT, "examples", "journeys");
const SCENARIOS = path.join(JOURNEYS, "ten-scenarios.yaml");
/** The ten examples, approved in each project as scenarios-any.test.ts approves them. */
const TEN = [
  "clicked-from-search",
  "added-from-recommendations",
  "came-from-banner",
  "filtered-then-sized",
  "coupon-lowers-total",
  "three-of-one",
  "changed-their-mind",
  "switched-language",
  "came-from-campaign",
  "saved-then-added",
];

/** The bought-from-search chain of the examples, which the test's plan extends with a purchase link. */
const CHAIN_LINKS =
  "    then: [add_to_cart, begin_checkout]\n    carries: [items.item_list_id, items.search_term]";
const PURCHASE_LINKS =
  "    then: [add_to_cart, begin_checkout, purchase]\n    carries: [items.item_list_id, items.search_term]";
const PURCHASE_EVENT = [
  "",
  "  # The order's confirmation: the event the person's order sends (T102).",
  "  - id: ga4-purchase",
  "    platform: ga4",
  "    name: purchase",
  "    on: { step: place_order }",
  "    params:",
  "      currency: SAR",
  "      value: { type: number }",
  "",
].join("\n");

/** The shopper's details the person types at the checkout. */
export const ADDRESS: Readonly<Record<string, string>> = {
  fullName: "أحمد",
  buildingNumber: "1234",
  street: "شارع",
  district: "حي",
  city: "الرياض",
  postalCode: "12345",
  additionalNumber: "5678",
  mobile: "0500000000",
};

/** Polls until the read gives a value; never a fixed sleep. */
export async function poll<T>(read: () => Promise<T | undefined>, what: string): Promise<T> {
  const deadline = Date.now() + 60_000;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

export async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

/** True while something answers on the debugging port. */
export async function portAnswers(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/version`);
    return response.ok;
  } catch {
    return false;
  }
}

/** The stand-in: a second client on the window's browser, which reaches the window over the debugging port. */
export async function connect(port: number): Promise<Browser> {
  return poll(async () => {
    try {
      return await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    } catch {
      return undefined;
    }
  }, "the window's debugging port");
}

/** The window's page at an address prefix, once it is there. */
export async function pageAt(browser: Browser, prefix: string): Promise<Page> {
  return poll(async () => {
    const pages = browser.contexts().flatMap((context) => context.pages());
    return pages.find((page) => page.url().startsWith(prefix));
  }, `a page at ${prefix}`);
}

/** The person's answers, in order. Once they run out a question gets no answer, as a closed terminal gives none. */
export function answers(...given: Array<string | null>): {
  ask: (prompt: string) => Promise<string | null>;
  prompts: () => string[];
} {
  const left = [...given];
  const seen: string[] = [];
  return {
    ask: async (prompt) => {
      seen.push(prompt);
      return left.length === 0 ? null : (left.shift() ?? null);
    },
    prompts: () => seen,
  };
}

export interface Captured extends Io {
  stdout(): string;
  stderr(): string;
}

export function capture(): Captured {
  let out = "";
  let err = "";
  return {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
    stdout: () => out,
    stderr: () => err,
  };
}

/** The deps of a watched window that a test drives: no real screen, and the debugging port the stand-in reaches. */
export function watchDeps(port: number) {
  return {
    interactive: true,
    hasScreen: true,
    watchHeaded: false,
    watchLaunchArgs: [`--remote-debugging-port=${port}`],
    today: "2026-12-13",
  };
}

/** Runs the command in a folder, as a developer would: the approval is written there too. */
export async function inFolder(dir: string, run: () => Promise<number>): Promise<number> {
  const before = process.cwd();
  process.chdir(dir);
  try {
    return await run();
  } finally {
    process.chdir(before);
  }
}

/**
 * A project folder: the demo profile pointed at the store, the lists variant's map with the examples' own elements, the
 * rules, the plan (the examples' plus a purchase event, linked from the search chain), and the one approved journey.
 */
export async function watchProject(
  storeAddress: string,
  scratch: string[],
  edit: { readonly map?: (map: Record<string, unknown>) => void } = {},
): Promise<{ dir: string; scenarios: string; config: string; map: string; tracking: string }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-watch-e2e-"));
  scratch.push(dir);
  const profile = fs.readFileSync(DEMO_CONFIG_FILE, "utf8");
  const config = path.join(dir, "meyar.config.yaml");
  fs.writeFileSync(
    config,
    `${profile}target:\n  url: ${storeAddress}/\nwatch:\n  confirmed_test_orders: 2026-12-10\n`,
  );
  const map = JSON.parse(fs.readFileSync(path.join(DEMO_DIR, "meyar.map.lists.json"), "utf8")) as {
    elements: Record<string, unknown>;
  };
  const own = JSON.parse(fs.readFileSync(path.join(JOURNEYS, "own-elements.map.json"), "utf8")) as {
    elements: Record<string, unknown>;
  };
  map.elements = { ...map.elements, ...own.elements };
  edit.map?.(map);
  const mapFile = path.join(dir, "meyar.map.json");
  fs.writeFileSync(mapFile, JSON.stringify(map, null, 2));
  fs.cpSync(path.join(DEMO_DIR, "shapes"), path.join(dir, "shapes"), { recursive: true });
  fs.cpSync(path.join(JOURNEYS, "meyar-rules"), path.join(dir, "meyar-rules"), { recursive: true });
  const tracking = path.join(dir, "meyar.tracking.yaml");
  const plan = fs.readFileSync(path.join(JOURNEYS, "meyar.tracking.yaml"), "utf8");
  if (!plan.includes(CHAIN_LINKS))
    throw new Error("the examples' search chain changed: update watch-helpers.ts");
  // The event goes in the events list, before the chains; a line after the chains would be read as one.
  if (plan.split("\nchains:\n").length !== 2)
    throw new Error("the examples' plan has no single chains list");
  const withEvent = plan.replace("\nchains:\n", `${PURCHASE_EVENT}\nchains:\n`);
  fs.writeFileSync(tracking, withEvent.replace(CHAIN_LINKS, PURCHASE_LINKS));
  // The ten journeys are approved together in the folder, as `meyar scenarios approve` does for a developer: the plan
  // names the pages of all of them, and a plan that names an unapproved page is refused.
  const approved = await inFolder(dir, () =>
    main(["scenarios", "approve", ...TEN, "--from", SCENARIOS, "--yes"], capture()),
  );
  if (approved !== 0) throw new Error("the approval of the ten journeys failed");
  return {
    dir,
    scenarios: path.join(dir, "meyar.scenarios.yaml"),
    config,
    map: mapFile,
    tracking,
  };
}

/**
 * The person's part at the checkout: the address, cash on delivery, and the order. Returns once the page has sent its
 * purchase event and Meyar has answered it, so that the window is not closed before the event is recorded.
 */
export async function orderAsPerson(page: Page): Promise<void> {
  for (const [name, value] of Object.entries(ADDRESS)) {
    await page.locator(`form[action="/payment"] [name="${name}"]`).fill(value);
  }
  await page.locator('form[action="/payment"] button[type=submit]').click();
  await page.waitForURL(/\/payment/u);
  await page.locator('input[name="paymentMethod"][value="cod"]').check();
  const purchase = purchaseSent(page);
  await page.locator(".payment-form button[type=submit]").click();
  await purchase;
}

/** Resolves once the confirmation page has sent its purchase event and Meyar has answered it. Call it before the press. */
export async function purchaseSent(page: Page): Promise<void> {
  const sent = await page.context().waitForEvent("request", {
    // The tag sends its event name in the body: `en=purchase` first, then the event's parameters.
    predicate: (request) =>
      request.url().includes("/g/collect") && (request.postData() ?? "").startsWith("en=purchase"),
    timeout: 60_000,
  });
  await sent.response();
}

/** Every file under a folder, at any depth. */
export function filesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(full) : [full];
  });
}
