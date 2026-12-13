import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { type Io, main } from "../src/cli/main.js";
import { loadMap } from "../src/map/load.js";
import { type RawStep, scenarioHash } from "../src/run/scenario.js";
import { html, type Site, startSite } from "./test-servers.js";

/**
 * The project's own elements (`own.`) through the real commands: a small page is served by the test,
 * and one project folder is made per test by `projectFolder`. Each command is run through `main`.
 */

const PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const TIMEOUT = 120_000;

/** The product page: a list of recommendations, a tab, and the gift total. */
const PRODUCT = `<main><h1>Gift wrap</h1>
<section class="recs"><h2>You may also like</h2><ul><li>Candle</li><li>Mug</li><li>Card</li></ul></section>
<button class="tab">Details</button>
<p class="gift-total">SAR 25.00</p></main>`;

/** The same page with a wrong gift total. */
const WRONG_AMOUNT = PRODUCT.replace("SAR 25.00", "SAR 27.00");

const CONFIG = "version: 1\nmode: builder\ncountries:\n  - SA\n";

const ELEMENTS = `version: 1
elements:
  own.recommendations:
    type: count
  own.details_tab:
    type: action
  own.gift_total:
    type: money
`;

const RULE = `id: own.gift_price
title:
  ar: سعر تغليف الهدية
  en: The gift wrap price is 25
needs:
  - own.gift_total
measure: own.gift_total
expect:
  equals: "25"
  within: 0.01
severity: blocker
applies_to:
  countries: [SA]
  platforms: [web]
`;

/** The map of the project: the three own elements on the product page, and the page's path. */
const MAP = {
  version: 1,
  slots: { product: "/product" },
  elements: {
    "own.recommendations": { page: "product", find: { css: ".recs" } },
    "own.details_tab": { page: "product", find: { css: "button.tab" } },
    "own.gift_total": { page: "product", find: { css: ".gift-total" } },
  },
};

/** One approved journey that opens the product page: the run, map check and explore visit it. */
const BROWSE: RawStep[] = [{ verb: "open", target: "/product", page: "product", variant: null }];
const SCENARIOS = [
  "version: 1",
  "scenarios:",
  "  - id: browse",
  "    title: Browse",
  "    steps:",
  "      - open: /product",
  "        page: product",
  "    approved:",
  "      on: 2026-12-01",
  `      hash: ${scenarioHash("browse", BROWSE, "web")}`,
  "",
].join("\n");

const created: string[] = [];
let site: Site | null = null;
let pages = new Map<string, string>();

beforeAll(async () => {
  site = await startSite((req, res) => {
    const body = pages.get(req.url ?? "/");
    if (body === undefined) {
      res.writeHead(404).end();
      return;
    }
    html(res, body);
  });
});

afterAll(async () => {
  if (site !== null) await site.close();
});

afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  if (site !== null) site.hits.splice(0, site.hits.length);
});

/** A project folder: config, the own elements and the rule, and the map unless `map` is null. */
function projectFolder(map: unknown | null = MAP, elements: string | null = ELEMENTS): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-own-cmd-"));
  created.push(dir);
  fs.writeFileSync(path.join(dir, "meyar.config.yaml"), CONFIG);
  if (elements !== null) {
    fs.mkdirSync(path.join(dir, "meyar-rules", "rules"), { recursive: true });
    fs.writeFileSync(path.join(dir, "meyar-rules", "elements.yaml"), elements);
    fs.writeFileSync(path.join(dir, "meyar-rules", "rules", "own.gift_price.yaml"), RULE);
  }
  if (map !== null) fs.writeFileSync(path.join(dir, "meyar.map.json"), JSON.stringify(map));
  fs.writeFileSync(path.join(dir, "meyar.scenarios.yaml"), SCENARIOS);
  return dir;
}

function servePages(map: Record<string, string>): string {
  pages = new Map(Object.entries(map));
  if (site === null) throw new Error("the test site is not running");
  return site.origin;
}

function capture(): Io & { stdout: () => string; stderr: () => string } {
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

/** Runs one command with the project folder as the working folder, as a developer would. */
async function cli(
  argv: string[],
  dir: string,
): Promise<{ code: number; out: string; err: string }> {
  const io = capture();
  const before = process.cwd();
  process.chdir(dir);
  try {
    const code = await main(argv, io);
    return { code, out: io.stdout(), err: io.stderr() };
  } finally {
    process.chdir(before);
  }
}

const PRODUCT_PAGES = { "/product": PRODUCT };

describe("1. map: an own id in the map loads", () => {
  it("loads the map with the own elements as ids", () => {
    const dir = projectFolder();
    const map = loadMap(path.join(dir, "meyar.map.json"));
    expect(Object.keys(map.elements ?? {})).toEqual(
      expect.arrayContaining(["own.recommendations", "own.details_tab", "own.gift_total"]),
    );
  });

  it(
    "treats an own id that no file defines as an undefined id, as an id of the pack would be",
    async () => {
      const dir = projectFolder({
        ...MAP,
        elements: {
          ...MAP.elements,
          "own.ghost": { page: "product", find: { css: ".ghost" } },
          "checkout.ghost": { page: "product", find: { css: ".ghost" } },
        },
      });
      const url = servePages(PRODUCT_PAGES);
      const result = await cli(
        ["map", "check", url, "--pack", PACK, "--out", "checks", "--no-sandbox"],
        dir,
      );
      const own = result.out.split("\n").find((line) => line.includes("own.ghost")) ?? "";
      const other = result.out.split("\n").find((line) => line.includes("checkout.ghost")) ?? "";
      const shape = (line: string, id: string): string =>
        line.replace(id, "X").replace(/\s+/gu, " ");
      expect(shape(own, "own.ghost")).toBe(shape(other, "checkout.ghost"));
      expect(own).not.toBe("");
    },
    TIMEOUT,
  );
});

describe("2. run: the rule on own.gift_total", () => {
  it(
    "passes on the page with the right amount, with the own id in its elements",
    async () => {
      const dir = projectFolder();
      const url = servePages(PRODUCT_PAGES);
      const result = await cli(
        [
          "run",
          url,
          "--config",
          path.join(dir, "meyar.config.yaml"),
          "--map",
          path.join(dir, "meyar.map.json"),
          "--all",
          "--no-sandbox",
          "--no-report",
          "--json",
        ],
        dir,
      );
      expect(result.code).toBe(0);
      const report = JSON.parse(result.out) as {
        results: { ruleId: string; status: string; elements: string[] }[];
      };
      const rule = report.results.find((item) => item.ruleId === "own.gift_price");
      expect(rule?.status).toBe("pass");
      expect(rule?.elements).toContain("own.gift_total");
    },
    TIMEOUT,
  );

  it(
    "fails on a page with a wrong amount",
    async () => {
      const dir = projectFolder();
      const url = servePages({ "/product": WRONG_AMOUNT });
      const result = await cli(
        [
          "run",
          url,
          "--config",
          path.join(dir, "meyar.config.yaml"),
          "--map",
          path.join(dir, "meyar.map.json"),
          "--all",
          "--no-sandbox",
          "--no-report",
          "--json",
        ],
        dir,
      );
      expect(result.code).toBe(1);
      const report = JSON.parse(result.out) as { results: { ruleId: string; status: string }[] };
      expect(report.results.find((item) => item.ruleId === "own.gift_price")?.status).toBe("fail");
    },
    TIMEOUT,
  );
});

describe("3. map check: own elements found, and a gone one stale", () => {
  it(
    "reports the own elements found, and a gone one as stale",
    async () => {
      const dir = projectFolder({
        ...MAP,
        elements: {
          ...MAP.elements,
          "own.gone": { page: "product", find: { css: ".vanished" } },
        },
      });
      const url = servePages(PRODUCT_PAGES);
      const result = await cli(
        [
          "map",
          "check",
          url,
          "--pack",
          PACK,
          "--map",
          path.join(dir, "meyar.map.json"),
          "--out",
          "checks",
          "--no-sandbox",
        ],
        dir,
      );
      expect(result.out).toMatch(/ok\s+own\.gift_total\s+page product/u);
      expect(result.out).toMatch(/STALE\s+own\.gone\s+page product/u);
      expect(result.code).toBe(1);
    },
    TIMEOUT,
  );
});

describe("3b. map check: the project folder is read without --pack", () => {
  // The amount is read only when the element's definition is known, so it proves that meyar-rules/ was read.
  it(
    "checks the map of the project folder with no --pack, as run and setup do",
    async () => {
      const dir = projectFolder();
      const url = servePages(PRODUCT_PAGES);
      const result = await cli(
        [
          "map",
          "check",
          url,
          "--map",
          path.join(dir, "meyar.map.json"),
          "--out",
          "checks",
          "--no-sandbox",
          "--json",
        ],
        dir,
      );
      expect(result.code).toBe(0);
      expect(amountOf(result.out)).toBe(25);
    },
    TIMEOUT,
  );
});

/** The amount `map check --json` read from the gift total. */
function amountOf(out: string): number | null | undefined {
  const checks = JSON.parse(out) as { element: string; value: number | null }[];
  return checks.find((check) => check.element === "own.gift_total")?.value;
}

describe("3c. map check and inspect: the same with --pack, and without the project's elements", () => {
  const check = (url: string) => ["map", "check", url, "--out", "checks", "--no-sandbox", "--json"];

  it(
    "reads the amount with --pack too, and reads none once the elements file is gone",
    async () => {
      const url = servePages(PRODUCT_PAGES);
      const withPack = await cli([...check(url), "--pack", PACK], projectFolder());
      expect(amountOf(withPack.out)).toBe(25);
      const without = await cli(check(url), projectFolder(MAP, null));
      expect(amountOf(without.out)).toBeNull();
    },
    TIMEOUT,
  );

  it(
    "walks a journey for inspect with no --pack in a project folder",
    async () => {
      const url = servePages(PRODUCT_PAGES);
      const result = await cli(
        ["inspect", url, "--scenario", "browse", "--no-sandbox"],
        projectFolder(),
      );
      expect(result.code).toBe(0);
      expect(result.out).toContain("Gift wrap");
    },
    TIMEOUT,
  );
});

describe("4. setup propose: a pick for own.recommendations", () => {
  const PICKS = `version: 1
elements:
  own.recommendations:
    page: product
    find:
      css: .recs
    reason: "The list the shopper sees under the product."
slots:
  product:
    path: /product
    reason: "The product page."
entry: []
`;

  it(
    "is checked, not unknown_element",
    async () => {
      const dir = projectFolder();
      fs.writeFileSync(path.join(dir, "meyar.picks.yaml"), PICKS);
      const url = servePages(PRODUCT_PAGES);
      const result = await cli(
        [
          "setup",
          "propose",
          url,
          "--config",
          path.join(dir, "meyar.config.yaml"),
          "--from",
          path.join(dir, "meyar.picks.yaml"),
          "--no-sandbox",
          "--json",
        ],
        dir,
      );
      const printed = JSON.parse(result.out) as { lines: { id: string; codes: string[] }[] };
      const line = printed.lines.find((item) => item.id === "own.recommendations");
      expect(line?.codes).not.toContain("unknown_element");
    },
    TIMEOUT,
  );

  it(
    "gives unknown_element once the elements file is removed",
    async () => {
      const dir = projectFolder(MAP, null);
      fs.writeFileSync(path.join(dir, "meyar.picks.yaml"), PICKS);
      const url = servePages(PRODUCT_PAGES);
      const result = await cli(
        [
          "setup",
          "propose",
          url,
          "--config",
          path.join(dir, "meyar.config.yaml"),
          "--from",
          path.join(dir, "meyar.picks.yaml"),
          "--no-sandbox",
          "--json",
        ],
        dir,
      );
      const printed = JSON.parse(result.out) as { lines: { id: string; codes: string[] }[] };
      expect(printed.lines.find((item) => item.id === "own.recommendations")?.codes).toEqual([
        "unknown_element",
      ]);
    },
    TIMEOUT,
  );
});

describe("5. tracking plan: an own element in an equals expression", () => {
  function plan(name: string): string {
    return `version: 1
events:
  - id: ga4-gift
    platform: ga4
    name: gift_wrap
    on:
      page: product
    params:
      value:
        equals: ${name}
        within: 0.01
`;
  }

  it("validates an own element in an equals expression", async () => {
    const dir = projectFolder();
    fs.writeFileSync(path.join(dir, "meyar.tracking.yaml"), plan("own.gift_total"));
    const result = await cli(
      [
        "tracking",
        "check",
        "--tracking",
        path.join(dir, "meyar.tracking.yaml"),
        "--pack",
        PACK,
        "--scenarios",
        path.join(dir, "meyar.scenarios.yaml"),
      ],
      dir,
    );
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toContain("is valid");
  });

  it("refuses a misspelt own element, with the closest name", async () => {
    const dir = projectFolder();
    fs.writeFileSync(path.join(dir, "meyar.tracking.yaml"), plan("own.gift_totl"));
    const result = await cli(
      [
        "tracking",
        "check",
        "--tracking",
        path.join(dir, "meyar.tracking.yaml"),
        "--pack",
        PACK,
        "--scenarios",
        path.join(dir, "meyar.scenarios.yaml"),
      ],
      dir,
    );
    expect(result.code).toBe(2);
    expect(result.out).toMatch(/own\.gift_totl is neither .*Closest names: own\.gift_total/u);
  });
});

describe("6. explore: own elements do not break the exploration", () => {
  it(
    "ends normally and proposes no own element",
    async () => {
      const dir = projectFolder();
      const url = servePages({
        "/": `<a href="/product">Gift wrap</a>`,
        "/product": PRODUCT,
      });
      const result = await cli(
        [
          "explore",
          url,
          "--config",
          path.join(dir, "meyar.config.yaml"),
          "--map",
          path.join(dir, "meyar.map.json"),
          "--no-sandbox",
          "--max-minutes",
          "1",
          "--defaults",
          "--json",
          "--out",
          "explored",
        ],
        dir,
      );
      expect(result.code).toBe(0);
      const report = JSON.parse(result.out) as {
        stopped_by: string;
        elements: { element: string; chosen: unknown }[];
        findings: unknown[];
      };
      expect(report.stopped_by).toBe("done");
      const own = report.elements.filter((item) => item.element.startsWith("own."));
      expect(own.map((item) => item.element).sort()).toEqual([
        "own.details_tab",
        "own.gift_total",
        "own.recommendations",
      ]);
      expect(own.every((item) => item.chosen === null)).toBe(true);
    },
    TIMEOUT,
  );
});

describe("7. inspect: whether it reads the project's elements", () => {
  it(
    "a plain inspect of the page reads no pack, so no own element is needed",
    async () => {
      const dir = projectFolder();
      const url = servePages(PRODUCT_PAGES);
      const result = await cli(["inspect", `${url}/product`, "--no-sandbox"], dir);
      expect(result.code).toBe(0);
    },
    TIMEOUT,
  );
});
