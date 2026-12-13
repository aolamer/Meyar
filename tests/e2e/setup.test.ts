import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type RunningDemoStore, startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { type MainDeps, main } from "../../packages/checks/src/cli/main.js";
import { loadMap } from "../../packages/checks/src/map/load.js";
import type { Find } from "../../packages/checks/src/map/schema.js";
import {
  EXPLORATION_FILE,
  parseExplorationFile,
} from "../../packages/checks/src/report/explore-file.js";
import { loadPicks } from "../../packages/checks/src/setup/picks.js";
import {
  type ElementLine,
  loadProposal,
  SETUP_PROPOSAL_FILE,
  type SetupLine,
  type SetupProposal,
} from "../../packages/checks/src/setup/proposal.js";
import { DEMO_MAP_FILE, PACK_DIR } from "./helpers.js";

/*
 * Spec 010, T061: the setup from an empty folder, through `main`, on the demo store's plain and redesigned variants.
 * The agent's picks are recorded in tests/e2e/fixtures/setup/, read only from what `meyar inspect` shows. SC-005 is
 * measured in a browser against the demo store's own map, over each of its elements whose page has an address. A line is
 * right when its find and the map's find pick the same boxes with the same text; for an element that a rule only counts,
 * when both count the same. Elements on pages that only a journey reaches (the checkout) cannot be picked before one is
 * approved, so they are named and not counted.
 */

const TIMEOUT = 600_000;
const FIXTURES = path.join(import.meta.dirname, "fixtures", "setup");
const PICKS = path.join(FIXTURES, "picks-careful.yaml");
const PICKS_WRONG = path.join(FIXTURES, "picks-wrong.yaml");
const MAP = "meyar.map.json";
const CONFIG = "meyar.config.yaml";
const SCENARIOS = "meyar.scenarios.yaml";
const SC005_MIN = 0.9;

/** The page each demo-map page name reads as in the browser; a journey page has no address. */
const DEMO_PAGE_PATHS: Record<string, string | null> = {
  home: "/",
  product: "/product/dates-sukkari",
  // The demo map's cart link shows only with a product in the cart, which takes a journey.
  cart: null,
  search: "/search",
  results: `/search?q=${encodeURIComponent("قهوة")}`,
  results_variant: `/search?q=${encodeURIComponent("قهوه")}`,
  sorted: "/category/coffee?sort=price-asc",
  category: "/category/coffee",
  checkout: null,
  checkout_phone: null,
  checkout_address: null,
};

/** The elements a rule only counts: where the boxes are does not matter to it, the number does. */
const COUNTED = new Set(["search.results", "search.results_variant"]);

/** Thrown when a find uses a form the browser check here does not read; such a line is not measured. */
class Unmeasured extends Error {}

/** What a find picks out on a page: each element's box and its text, in document order. */
interface Shown {
  readonly box: string;
  readonly text: string;
}

async function shownBy(page: Page, find: Find): Promise<Shown[]> {
  if (find.after !== undefined) throw new Unmeasured("after");
  const locator =
    find.css !== undefined
      ? page.locator(find.css)
      : page.getByRole(find.role as Parameters<Page["getByRole"]>[0], {
          ...(find.name === undefined ? {} : { name: find.name, exact: true }),
        });
  const shown: Shown[] = [];
  const count = await locator.count();
  for (let index = 0; index < count; index++) {
    const element = locator.nth(index);
    const box = await element.boundingBox();
    const rounded = box === null ? null : [box.x, box.y, box.width, box.height].map(Math.round);
    // biome-ignore lint/performance/useDomNodeTextContent: the rendered text, as the outline reads it
    shown.push({ box: JSON.stringify(rounded), text: (await element.innerText()).trim() });
  }
  return shown;
}

/** The address a page name reads as: the picks' and the map's and the explorer's slots first, then the demo's own pages. */
function addressOf(name: string, slots: Record<string, string>): string | null {
  if (slots[name] !== undefined) return slots[name];
  return DEMO_PAGE_PATHS[name] ?? null;
}

interface Measured {
  readonly id: string;
  readonly page: string;
  readonly line: string;
  readonly certain: boolean;
  readonly codes: readonly string[];
  readonly right: boolean | "unmeasured";
  readonly hasReference: boolean;
  readonly why: string;
}

/**
 * Compares one element line with the demo map's find, each on its own page in the browser. The demo map's page is the
 * reference page, so a pick on another page is compared with the element's own page and not with its own.
 */
async function measureLine(
  browser: Browser,
  store: string,
  pages: Map<string, Page>,
  line: ElementLine,
  slots: Record<string, string>,
  reference: { page: string; find: Find } | null,
): Promise<Measured> {
  const base = {
    id: line.id,
    page: line.page,
    line: line.state,
    certain: line.certain,
    codes: line.codes,
    hasReference: reference !== null,
  };
  if (reference === null) {
    return { ...base, right: false, why: "the demo map has no find for this element" };
  }
  const linePath = addressOf(line.page, slots);
  // The explorer may have chosen another product for the page `product`: both finds are then read on that one.
  const refPath =
    line.page === reference.page ? linePath : (DEMO_PAGE_PATHS[reference.page] ?? null);
  if (refPath === null || linePath === null) {
    return { ...base, right: "unmeasured", why: "its page needs a journey" };
  }
  try {
    const shownLine = await onPage(browser, store, pages, linePath, line.find);
    const shownRef = await onPage(browser, store, pages, refPath, reference.find);
    const same =
      shownLine.length > 0 &&
      (COUNTED.has(line.id)
        ? shownLine.length === shownRef.length
        : JSON.stringify(shownLine) === JSON.stringify(shownRef));
    return {
      ...base,
      right: same,
      why: same
        ? COUNTED.has(line.id)
          ? "same number"
          : "same box and text"
        : `line shows ${shownLine.length}, reference ${shownRef.length}`,
    };
  } catch (error) {
    if (error instanceof Unmeasured) {
      return { ...base, right: "unmeasured", why: "after-find is not read here" };
    }
    throw error;
  }
}

async function onPage(
  browser: Browser,
  store: string,
  pages: Map<string, Page>,
  pathOnStore: string,
  find: Find,
): Promise<Shown[]> {
  let page = pages.get(pathOnStore);
  if (page === undefined) {
    page = await (await browser.newContext()).newPage();
    await page.goto(`${store}${pathOnStore}`);
    pages.set(pathOnStore, page);
  }
  return await shownBy(page, find);
}

/** Runs one command line from the current folder; `ask` answers the terminal question, when given. */
async function run(
  argv: readonly string[],
  extra: { ask?: string; interactive?: boolean } = {},
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const deps: MainDeps = { interactive: extra.interactive ?? false };
  const code = await main(
    [...argv],
    {
      out: (text) => {
        out += text;
      },
      err: (text) => {
        err += text;
      },
      ...(extra.ask === undefined ? {} : { ask: async () => extra.ask ?? null }),
    },
    deps,
  );
  return { code, out, err };
}

function mustRun(
  argv: readonly string[],
  extra: { ask?: string; interactive?: boolean } = {},
): Promise<{ code: number; out: string; err: string }> {
  return run(argv, extra).then((result) => {
    if (result.code !== 0) {
      throw new Error(`meyar ${argv.slice(0, 2).join(" ")} stopped: ${result.err}${result.out}`);
    }
    return result;
  });
}

/** Where a folder's files are, as a test sets them up: the scratch folder the command runs in. */
function scratch(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "meyar-setup-e2e-"));
}

/** The slots of the picks file, the map and the explorer, as the proposal reads them. */
function slotsOf(picksFile: string, explorerFile: string): Record<string, string> {
  const picks = loadPicks(picksFile);
  const slots: Record<string, string> = {};
  for (const slot of picks.slots) slots[slot.name] = slot.path;
  const map = fs.existsSync(MAP) ? loadMap(path.resolve(MAP)) : null;
  for (const [name, value] of Object.entries(map?.slots ?? {})) {
    if (slots[name] === undefined && typeof value === "string") slots[name] = value;
  }
  if (fs.existsSync(explorerFile)) {
    const explored = parseExplorationFile(fs.readFileSync(explorerFile, "utf8"));
    for (const [name, value] of Object.entries(explored.slots)) {
      if (slots[name] === undefined) slots[name] = value;
    }
  }
  return slots;
}

interface Measurement {
  readonly lines: readonly Measured[];
  /** The elements of the demo map with an address that have a right line, and those that have none. */
  readonly right: readonly string[];
  readonly notRight: readonly string[];
  /** The elements of the demo map on pages that only a journey reaches. */
  readonly onJourneys: readonly string[];
}

/** SC-005 from one proposal, against the demo store's own map. */
async function sc005(
  browser: Browser,
  store: string,
  proposal: readonly SetupLine[],
  slots: Record<string, string>,
): Promise<Measurement> {
  const demo = loadMap(DEMO_MAP_FILE);
  const pages = new Map<string, Page>();
  const lines: Measured[] = [];
  for (const line of proposal) {
    if (line.kind !== "element") continue;
    const entry = demo.elements[line.id];
    const reference =
      entry !== undefined && "find" in entry ? { page: entry.page, find: entry.find } : null;
    lines.push(await measureLine(browser, store, pages, line, slots, reference));
  }
  const right: string[] = [];
  const notRight: string[] = [];
  const onJourneys: string[] = [];
  for (const [id, entry] of Object.entries(demo.elements)) {
    const address = DEMO_PAGE_PATHS[entry.page];
    if (address === undefined) throw new Error(`the test has no address for page ${entry.page}`);
    if (address === null) onJourneys.push(id);
    else if (lines.some((line) => line.id === id && line.right === true)) right.push(id);
    else notRight.push(id);
  }
  return { lines, right, notRight, onJourneys };
}

function figureText(name: string, measurement: Measurement): string {
  const { right, notRight, onJourneys } = measurement;
  const counted = right.length + notRight.length;
  const lines = measurement.lines.map(
    (line) =>
      `  ${line.id} on ${line.page}: ${line.right === true ? "right" : line.right} ` +
      `(${line.line}, certain ${line.certain}, codes ${line.codes.join(",") || "none"}; ${line.why})`,
  );
  return [
    `${name}: ${right.length} of ${counted} right; not right: ${notRight.join(", ") || "none"}; ` +
      `only on a journey: ${onJourneys.join(", ")}`,
    ...lines,
  ].join("\n");
}

describe("meyar setup, from an empty folder, on the demo store", () => {
  let browser: Browser;
  let plain: RunningDemoStore;
  let redesign: RunningDemoStore;
  const original = process.cwd();
  const folders: Record<"plain" | "redesign", string> = { plain: "", redesign: "" };
  const proposals: Partial<Record<"plain" | "redesign", SetupProposal>> = {};

  beforeAll(async () => {
    browser = await chromium.launch({ chromiumSandbox: false });
    plain = await startDemoStore();
    redesign = await startDemoStore({ variants: ["redesign"] });
    await setUpFolders();
  }, TIMEOUT);

  afterAll(async () => {
    process.chdir(original);
    await browser?.close();
    await plain?.close();
    await redesign?.close();
  });

  /** Runs `body` with the command line's working folder set to the store's own scratch folder. */
  async function inFolder<T>(store: "plain" | "redesign", body: () => Promise<T>): Promise<T> {
    process.chdir(folders[store]);
    try {
      return await body();
    } finally {
      process.chdir(original);
    }
  }

  async function explore(address: string): Promise<void> {
    fs.writeFileSync(SCENARIOS, "version: 1\nscenarios: []\n");
    await mustRun([
      "explore",
      address,
      "--pack",
      PACK_DIR,
      "--config",
      CONFIG,
      "--map",
      MAP,
      "--scenarios",
      SCENARIOS,
      "--proposal-out",
      "meyar.scenarios.proposed.yaml",
      "--no-sandbox",
    ]);
  }

  async function proposeFrom(address: string, picks: string): Promise<SetupProposal> {
    await mustRun([
      "setup",
      "propose",
      address,
      "--from",
      picks,
      "--pack",
      PACK_DIR,
      "--map",
      MAP,
      "--no-sandbox",
    ]);
    return loadProposal(path.resolve(SETUP_PROPOSAL_FILE));
  }

  /** The folder of each store: a new folder, a profile from `init --defaults`, and the explorer's proposal. */
  async function setUpFolders(): Promise<void> {
    for (const [store, address] of [
      ["plain", () => plain.address],
      ["redesign", () => redesign.address],
    ] as const) {
      folders[store] = scratch();
      process.chdir(folders[store]);
      try {
        await mustRun(["init", "--defaults"]);
        if (store === "plain") {
          // A line the developer wrote by hand: a search box found by a CSS the pick does not use.
          fs.writeFileSync(
            MAP,
            JSON.stringify({
              version: 1,
              store: plain.address,
              elements: {
                "search.input": { page: "search", find: { css: "main input[type=search]" } },
              },
            }),
          );
        }
        await explore(address());
        proposals[store] = await proposeFrom(address(), PICKS);
      } finally {
        process.chdir(original);
      }
    }
  }

  async function measureOf(
    store: "plain" | "redesign",
    picks: string,
    proposal: SetupProposal | undefined,
  ) {
    const address = store === "plain" ? plain.address : redesign.address;
    if (proposal === undefined) throw new Error(`no proposal for ${store}`);
    return await inFolder(store, () =>
      sc005(
        browser,
        address,
        proposal.lines,
        slotsOf(picks, path.resolve("meyar-explore", EXPLORATION_FILE)),
      ),
    );
  }

  for (const store of ["plain", "redesign"] as const) {
    it(
      `${store}: SC-005, at least 90% right before any correction, and no wrong line is certain`,
      async () => {
        const measurement = await measureOf(store, PICKS, proposals[store]);
        const figure = figureText(`${store} store`, measurement);
        const certainWrong = measurement.lines.filter(
          (line) => line.certain && line.right === false && line.hasReference,
        );
        expect(certainWrong.map((line) => `${line.id} on ${line.page}`)).toEqual([]);
        const counted = measurement.right.length + measurement.notRight.length;
        expect(counted, figure).toBeGreaterThanOrEqual(9);
        expect(measurement.right.length / counted, figure).toBeGreaterThanOrEqual(SC005_MIN);
      },
      TIMEOUT,
    );
  }

  it(
    "redesign: two wrong picks are not right, and neither is certain",
    async () => {
      // A folder of its own, with no exploration: only the picks speak.
      const own = scratch();
      process.chdir(own);
      try {
        const proposal = await proposeFrom(redesign.address, PICKS_WRONG);
        const measurement = await measureOf("redesign", PICKS_WRONG, proposal);
        for (const id of ["product.price", "cart.checkout"]) {
          const line = measurement.lines.find((each) => each.id === id);
          expect(line, id).toBeDefined();
          expect(line?.right, id).not.toBe(true);
          expect(line?.certain, id).toBe(false);
          expect(line?.codes.length, `${id} says why it is not certain`).toBeGreaterThan(0);
        }
      } finally {
        process.chdir(original);
      }
    },
    TIMEOUT,
  );

  it(
    "plain: accept on a yes, keep the developer's own line, a second proposal shows the lines as same, the search area runs, and no order exists",
    async () => {
      await inFolder("plain", async () => {
        const handBefore = JSON.parse(fs.readFileSync(MAP, "utf8")) as {
          elements: Record<string, unknown>;
        };
        await mustRun(["setup", "accept", "--map", MAP], { ask: "yes", interactive: true });
        const accepted = JSON.parse(fs.readFileSync(MAP, "utf8")) as {
          elements: Record<string, unknown>;
        };
        expect(JSON.stringify(accepted.elements["search.input"])).toBe(
          JSON.stringify(handBefore.elements["search.input"]),
        );
        const second = await proposeFrom(plain.address, PICKS);
        const same = second.lines.filter(
          (line) => line.kind === "element" && line.state === "same",
        );
        expect(same.length, "a second proposal shows some lines as same").toBeGreaterThan(0);
        const area = await run([
          "run",
          plain.address,
          "--area",
          "search",
          "--pack",
          PACK_DIR,
          "--map",
          MAP,
          "--scenarios",
          SCENARIOS,
          "--no-sandbox",
          "--no-report",
        ]);
        expect(area.code, `meyar run --area search: ${area.err}`).toBe(0);
        expect(plain.state.orders).toEqual([]);
      });
    },
    TIMEOUT,
  );

  it(
    "redesign: a stale fingerprint is refused and writes nothing, and the chat's yes is written and stamped chat",
    async () => {
      await inFolder("redesign", async () => {
        const proposal = proposals.redesign;
        if (proposal === undefined) throw new Error("no redesign proposal");
        const fingerprint = proposal.fingerprint;
        const last = fingerprint.slice(-1);
        const stale = `${fingerprint.slice(0, -1)}${last === "0" ? "1" : "0"}`;
        const refused = await run(["setup", "accept", "--map", MAP, "--chat", stale]);
        expect(refused.code).toBe(2);
        expect(fs.existsSync(MAP)).toBe(false);
        await mustRun(["setup", "accept", "--map", MAP, "--chat", fingerprint]);
        const written = JSON.parse(fs.readFileSync(MAP, "utf8")) as { accepted?: { how: string } };
        expect(written.accepted?.how).toBe("chat");
        expect(redesign.state.orders).toEqual([]);
      });
    },
    TIMEOUT,
  );
});
