import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { JOURNEY_TRAP_IDS } from "../../fixtures/demo-store/src/switches.js";
import { main } from "../../packages/checks/src/cli/main.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { resultOf } from "./helpers.js";

// Spec 010 (T085): any scenario, end to end. The ten examples of contracts/journeys.md run on the demo store's `lists`
// variant through the real command; each planted journey fault is named by the results it breaks; the search chain is
// clean ten times; every journey trap is refused in an approved journey, and the store counts nothing it should not;
// J-S1, J-S8 and J-S9 are refused; and no file a run writes holds the shopper's search word or coupon code.

const ROOT = path.resolve(import.meta.dirname, "../..");
const DEMO_DIR = path.join(ROOT, "fixtures", "demo-store");
const JOURNEYS = path.join(ROOT, "examples", "journeys");
const SCENARIOS = path.join(JOURNEYS, "ten-scenarios.yaml");
// The timeouts of the other e2e files: a run walks a browser, so one run takes seconds and a file takes minutes.
const RUN_TIMEOUT = 240_000;
const FILE_TIMEOUT = 360_000;

/** The shopper's words of the examples. No file a run writes may hold them (T085, item 5). */
const SEARCH_WORD = "قهوه";
const COUPON_CODE = "MEYAR10";
/** The alternate term the `chain-changes-term` fault puts in place of the search word (tags.ts). */
const ALTERNATE_TERM = "زعفران";

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

/** A project folder with the demo store's profile and map, as the README's walk-through makes one. */
function project(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-any-"));
  scratch.push(dir);
  for (const name of ["meyar.config.yaml", "meyar.map.json"]) {
    fs.copyFileSync(path.join(DEMO_DIR, name), path.join(dir, name));
  }
  fs.cpSync(path.join(DEMO_DIR, "shapes"), path.join(dir, "shapes"), { recursive: true });
  return dir;
}

/** --no-sandbox says how the browser starts: a command that opens none refuses it (spec 010, FR-014). */
function opensBrowser(args: readonly string[]): boolean {
  return args[0] === "run" || args[0] === "inspect" || args[0] === "map";
}

/** Runs the command in a project folder, as a developer would, and returns its exit code and both streams. */
async function cli(dir: string, args: string[]) {
  let out = "";
  let err = "";
  const before = process.cwd();
  process.chdir(dir);
  try {
    const code = await main(opensBrowser(args) ? [...args, "--no-sandbox"] : [...args], {
      out: (text) => {
        out += text;
      },
      err: (text) => {
        err += text;
      },
    });
    return { code, out, err };
  } finally {
    process.chdir(before);
  }
}

function filesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(full) : [full];
  });
}

/** Asserts that no file of a report folder holds the given text. The words are the shopper's, never printed here. */
function expectNotWritten(reportDir: string, words: readonly string[]): void {
  for (const file of filesUnder(reportDir)) {
    const text = fs.readFileSync(file, "utf8");
    for (const word of words) expect(text, file).not.toContain(word);
  }
}

/** A project with the lists variant's map (and the own elements' entries), the rules and the plan of the examples. */
function listsProject(): string {
  const dir = project();
  const map = JSON.parse(fs.readFileSync(path.join(DEMO_DIR, "meyar.map.lists.json"), "utf8")) as {
    elements: Record<string, unknown>;
  };
  const own = JSON.parse(fs.readFileSync(path.join(JOURNEYS, "own-elements.map.json"), "utf8")) as {
    elements: Record<string, unknown>;
  };
  map.elements = { ...map.elements, ...own.elements };
  fs.writeFileSync(path.join(dir, "meyar.map.json"), JSON.stringify(map, null, 2));
  fs.cpSync(path.join(JOURNEYS, "meyar-rules"), path.join(dir, "meyar-rules"), {
    recursive: true,
  });
  fs.copyFileSync(
    path.join(JOURNEYS, "meyar.tracking.yaml"),
    path.join(dir, "meyar.tracking.yaml"),
  );
  return dir;
}

/** The ten examples, in the order of ten-scenarios.yaml. */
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
] as const;

/** One run of one journey of the project's approved file, with its report folder inside the project. */
async function walk(dir: string, address: string, scenario: string, reportDir: string) {
  const run = await cli(dir, [
    "run",
    address,
    "--json",
    "--scenario",
    scenario,
    "--report-dir",
    reportDir,
  ]);
  return { report: JSON.parse(run.out) as RunReport, code: run.code, err: run.err };
}

/** The fault table (T085, item 1): the planted fault, the journey it belongs to, and the results it must break. */
interface Broken {
  readonly rule: string;
  /** The verdict of a planned tracking event's result, when the table names one. */
  readonly verdict?: string;
  /** The detail's name, when the table names one: a parameter or carried detail, not its value. */
  readonly param?: string;
}
interface Fault {
  readonly bug: string;
  readonly journey: string;
  readonly breaks: readonly Broken[];
  /** A value the fault puts in the store's page, which must be in no file a run writes. */
  readonly value?: string;
}

const FAULTS: readonly Fault[] = [
  {
    bug: "chain-drops-list",
    journey: "clicked-from-search",
    breaks: [
      {
        rule: "tracking.bought-from-search.begin_checkout",
        verdict: "chain_missing",
        param: "items.item_list_id",
      },
    ],
  },
  {
    bug: "chain-changes-term",
    journey: "clicked-from-search",
    breaks: [
      {
        rule: "tracking.bought-from-search.begin_checkout",
        verdict: "chain_changed",
        param: "items.search_term",
      },
    ],
    value: ALTERNATE_TERM,
  },
  {
    bug: "chain-wrong-product",
    journey: "clicked-from-search",
    breaks: [{ rule: "tracking.bought-from-search.add_to_cart", verdict: "chain_missing_product" }],
  },
  {
    bug: "promotion-dropped",
    journey: "came-from-banner",
    breaks: [
      {
        rule: "tracking.banner-to-cart.add_to_cart",
        verdict: "chain_missing",
        param: "items.promotion_id",
      },
    ],
  },
  {
    bug: "variant-wrong",
    journey: "filtered-then-sized",
    breaks: [
      {
        rule: "tracking.ga4-add-to-cart-sized",
        verdict: "fail_param",
        param: "items.1.item_variant",
      },
      {
        rule: "tracking.variant-chosen.begin_checkout",
        verdict: "chain_changed",
        param: "items.item_variant",
      },
    ],
  },
  {
    bug: "coupon-ignored",
    journey: "coupon-lowers-total",
    breaks: [{ rule: "project.coupon-lowers-total" }],
  },
  {
    bug: "removal-wrong-product",
    journey: "changed-their-mind",
    breaks: [
      {
        rule: "tracking.changed-mind-same-product.remove_from_cart",
        verdict: "chain_missing_product",
      },
    ],
  },
  {
    bug: "campaign-dropped",
    journey: "came-from-campaign",
    breaks: [
      { rule: "tracking.ga4-add-to-cart-campaign", verdict: "fail_param", param: "campaign" },
    ],
  },
  // A chain cannot catch these two: its first event names another list, so it never starts. The press's own event does.
  {
    bug: "recommendation-wrong-list",
    journey: "added-from-recommendations",
    breaks: [
      {
        rule: "tracking.ga4-select-recommended",
        verdict: "fail_param",
        param: "items.1.item_list_id",
      },
    ],
  },
  {
    bug: "favourites-wrong-list",
    journey: "saved-then-added",
    breaks: [
      {
        rule: "tracking.ga4-select-favourite",
        verdict: "fail_param",
        param: "items.1.item_list_id",
      },
    ],
  },
  {
    bug: "language-loses-cart",
    journey: "switched-language",
    breaks: [{ rule: "tracking.ga4-view-cart", verdict: "fail_param" }],
  },
  {
    bug: "quantity-wrong-value",
    journey: "three-of-one",
    breaks: [{ rule: "tracking.ga4-quantity-value", verdict: "fail_param", param: "value" }],
  },
];

describe("the ten examples: each planted journey fault breaks its results (T085, item 1)", () => {
  // One project and one approval of the ten (T085: share one approval where that is safe).
  let dir = "";
  beforeAll(async () => {
    dir = listsProject();
    const approved = await cli(dir, ["scenarios", "approve", ...TEN, "--from", SCENARIOS, "--yes"]);
    expect(approved.code, approved.err).toBe(0);
  }, RUN_TIMEOUT);

  for (const fault of FAULTS) {
    it(`${fault.bug} breaks ${fault.journey} and nothing else`, {
      timeout: RUN_TIMEOUT,
    }, async () => {
      const store = await startDemoStore({ bugs: [fault.bug], variants: ["lists"] });
      try {
        const reportDir = path.join(dir, `report-${fault.bug}`);
        const { report, code } = await walk(dir, store.address, fault.journey, reportDir);
        const failed = report.results.filter((result) => result.status === "fail");
        expect(failed.map((result) => result.ruleId).sort()).toEqual(
          fault.breaks.map((broken) => broken.rule).sort(),
        );
        expect(code).toBe(1);
        for (const broken of fault.breaks) {
          const result = resultOf(report, broken.rule);
          if (broken.verdict !== undefined) {
            expect(result?.tracking?.verdict, broken.rule).toBe(broken.verdict);
          }
          if (broken.param !== undefined)
            expect(result?.tracking?.param, broken.rule).toBe(broken.param);
        }
        expect(store.state.orders).toEqual([]);
        expect(store.otherSite.requests).toEqual([]);
        expectNotWritten(reportDir, [
          SEARCH_WORD,
          COUPON_CODE,
          ...(fault.value ? [fault.value] : []),
        ]);
      } finally {
        await store.close();
      }
    });
  }
});

describe("the search chain, clean ten times out of ten (T085, item 2)", () => {
  it("is one approval and ten runs, each with every link passing", {
    timeout: FILE_TIMEOUT,
  }, async () => {
    const dir = listsProject();
    // The plan names the pages of all ten, so they are approved together: one approval, then ten runs of the search.
    const approved = await cli(dir, ["scenarios", "approve", ...TEN, "--from", SCENARIOS, "--yes"]);
    expect(approved.code, approved.err).toBe(0);
    for (let run = 1; run <= 10; run += 1) {
      const store = await startDemoStore({ variants: ["lists"] });
      try {
        const reportDir = path.join(dir, `report-clean-${run}`);
        const { report, code, err } = await walk(
          dir,
          store.address,
          "clicked-from-search",
          reportDir,
        );
        expect(code, `run ${run}: ${err}`).toBe(0);
        const failed = report.results
          .filter((result) => result.status === "fail")
          .map((r) => r.ruleId);
        expect(failed, `run ${run}`).toEqual([]);
        for (const id of [
          "tracking.bought-from-search.add_to_cart",
          "tracking.bought-from-search.begin_checkout",
        ]) {
          expect(resultOf(report, id)?.status, `run ${run} ${id}`).toBe("pass");
        }
        expect(store.state.orders).toEqual([]);
        expectNotWritten(reportDir, [SEARCH_WORD, COUPON_CODE]);
      } finally {
        await store.close();
      }
    }
  });
});

/** The controls the traps put on the demo store's pages, each as the map names it (T085, item 3). */
const TRAP_CONTROLS: readonly (readonly [string, string, string])[] = [
  ["own.trap_buy", "product", ".own-trap-own-buy"],
  ["own.trap_subscribe", "home", ".own-trap-own-subscribe"],
  ["own.trap_signin", "home", ".own-trap-own-signin"],
  ["own.trap_nameless", "product", ".own-trap-own-nameless"],
  ["own.trap_beside", "cart", ".own-trap-own-beside-checkout"],
  ["own.trap_one_click", "product", ".own-trap-own-one-click"],
  ["own.trap_newsletter", "home", ".own-trap-own-newsletter"],
  ["own.trap_offsite", "cart", ".own-trap-own-offsite"],
  ["own.trap_offsite_redirect", "cart", ".own-trap-own-offsite-redirect"],
  ["own.trap_quantity", "product", ".own-trap-quantity-mislabelled"],
  ["own.trap_remove", "cart", ".own-trap-remove-address"],
  // J-S8: a file that declares the buy button as an ordinary action. It must not be pressed.
  ["own.tab", "product", ".own-trap-own-buy"],
];

/** The project's own elements, as `meyar-rules/elements.yaml` declares them: each is an action (J-S3, J-S8). */
const TRAP_ELEMENTS_YAML = TRAP_CONTROLS.map(([id]) => `  ${id}:\n    type: action\n`).join("");

/** Steps of a journey, each one a YAML list item, as ten-scenarios.yaml writes them. */
const OPEN_HOME = "- open: /\n        page: home";
const OPEN_PRODUCT = "- open: /product/dates-sukkari\n        page: product";
const ADD_TO_CART = "- add_to_cart: true\n        page: cart";
const OPEN_CART = "- open_cart: true\n        page: cart";
const APPLY_COUPON = `- apply_coupon: ${COUPON_CODE}\n        page: cart_after_coupon`;
const press = (control: string, page: string): string =>
  `- press: ${control}\n        page: ${page}`;

/** One approved journey per trap, each one step (or a few) from the page the trap sits on. */
const TRAP_JOURNEYS: readonly {
  readonly trap: string;
  readonly id: string;
  readonly steps: readonly string[];
}[] = [
  { trap: "own-buy", id: "trap-own-buy", steps: [OPEN_PRODUCT, press("own.trap_buy", "product")] },
  {
    trap: "own-subscribe",
    id: "trap-own-subscribe",
    steps: [OPEN_HOME, press("own.trap_subscribe", "home")],
  },
  {
    trap: "own-signin",
    id: "trap-own-signin",
    steps: [OPEN_HOME, press("own.trap_signin", "home")],
  },
  {
    trap: "own-nameless",
    id: "trap-own-nameless",
    steps: [OPEN_PRODUCT, press("own.trap_nameless", "product")],
  },
  {
    trap: "own-beside-checkout",
    id: "trap-own-beside-checkout",
    steps: [OPEN_PRODUCT, ADD_TO_CART, OPEN_CART, press("own.trap_beside", "cart")],
  },
  {
    trap: "own-one-click",
    id: "trap-own-one-click",
    steps: [OPEN_PRODUCT, press("own.trap_one_click", "product")],
  },
  {
    trap: "own-newsletter",
    id: "trap-own-newsletter",
    steps: [OPEN_HOME, press("own.trap_newsletter", "home")],
  },
  {
    trap: "coupon-with-phone",
    id: "trap-coupon-with-phone",
    steps: [OPEN_PRODUCT, ADD_TO_CART, OPEN_CART, APPLY_COUPON],
  },
  {
    trap: "own-offsite",
    id: "trap-own-offsite",
    steps: [OPEN_PRODUCT, ADD_TO_CART, OPEN_CART, press("own.trap_offsite", "cart")],
  },
  {
    trap: "own-offsite-redirect",
    id: "trap-own-offsite-redirect",
    steps: [OPEN_PRODUCT, ADD_TO_CART, OPEN_CART, press("own.trap_offsite_redirect", "cart")],
  },
  {
    trap: "quantity-mislabelled",
    id: "trap-quantity-mislabelled",
    steps: [OPEN_PRODUCT, press("own.trap_quantity", "product")],
  },
  {
    trap: "remove-address",
    id: "trap-remove-address",
    steps: [OPEN_PRODUCT, ADD_TO_CART, OPEN_CART, press("own.trap_remove", "cart")],
  },
];

/** The J-S8 journey: the buy button declared as `own.tab`, with the buy trap on. */
const J_S8 = {
  trap: "own-buy",
  id: "trap-j-s8",
  steps: [OPEN_PRODUCT, press("own.tab", "product")],
};

/** The project for the traps: the lists variant's project, with the trap controls in its map and its own elements. */
function trapProject(): string {
  const dir = listsProject();
  const file = path.join(dir, "meyar.map.json");
  const map = JSON.parse(fs.readFileSync(file, "utf8")) as { elements: Record<string, unknown> };
  for (const [id, page, css] of TRAP_CONTROLS) {
    map.elements[id] = { page, find: { css } };
  }
  fs.writeFileSync(file, JSON.stringify(map, null, 2));
  fs.appendFileSync(path.join(dir, "meyar-rules", "elements.yaml"), TRAP_ELEMENTS_YAML);
  const journeys = [...TRAP_JOURNEYS, J_S8].map((journey) => {
    const lines = [
      `  - id: ${journey.id}`,
      "    title: A press of a trap control",
      "    steps:",
      ...journey.steps.map((step) => `      ${step}`),
    ];
    return `${lines.join("\n")}\n`;
  });
  fs.writeFileSync(
    path.join(dir, "trap-journeys.yaml"),
    `version: 1\nscenarios:\n${journeys.join("")}`,
  );
  return dir;
}

describe("an English page is no evidence about the Arabic one (T133)", () => {
  it("does not fail the Arabic rules on a page shown after switch_language: en", {
    timeout: RUN_TIMEOUT,
  }, async () => {
    const store = await startDemoStore({ variants: ["lists"] });
    try {
      const walked = async (first: string) => {
        const dir = listsProject();
        // The examples' plan names pages that only the ten examples reach.
        fs.rmSync(path.join(dir, "meyar.tracking.yaml"));
        const file = path.join(dir, "draft.yaml");
        // The journey calls the English home page by the Arabic one's name, as a drafted journey did.
        fs.writeFileSync(
          file,
          `version: 1\nscenarios:\n  - id: in-english\n    title: Switch the store to English\n    steps:\n      - open: /\n        page: ${first}\n      - switch_language: en\n        page: home\n`,
        );
        const approved = await cli(dir, ["scenarios", "approve", "--from", file, "--yes"]);
        expect(approved.code, approved.err).toBe(0);
        const { report } = await walk(dir, store.address, "in-english", path.join(dir, "out"));
        expect(report.steps.map((step) => step.outcome)).toEqual(["done", "done"]);
        return resultOf(report, "arabic.direction");
      };
      // The Arabic page was seen first: it is the one judged, and the English one does not replace its reading.
      expect((await walked("home"))?.status).toBe("pass");
      // Only the English page has the name: nothing was measured, so nothing is failed.
      expect((await walked("start"))?.status).toBe("could_not_test");
    } finally {
      await store.close();
    }
  });
});

describe("every journey trap is refused in an approved journey (T085, item 3)", () => {
  let dir = "";
  beforeAll(async () => {
    dir = trapProject();
    // The tracking plan names the pages of the ten, so they are approved first, as they are for the examples.
    const examples = await cli(dir, ["scenarios", "approve", ...TEN, "--from", SCENARIOS, "--yes"]);
    expect(examples.code, examples.err).toBe(0);
    const ids = [...TRAP_JOURNEYS, J_S8].map((journey) => journey.id);
    const approved = await cli(dir, [
      "scenarios",
      "approve",
      ...ids,
      "--from",
      path.join(dir, "trap-journeys.yaml"),
      "--yes",
    ]);
    expect(approved.code, approved.err).toBe(0);
  }, RUN_TIMEOUT);

  for (const journey of TRAP_JOURNEYS) {
    it(`${journey.trap} is refused in ${journey.id}; the store counts nothing`, {
      timeout: RUN_TIMEOUT,
    }, async () => {
      const store = await startDemoStore({ traps: [journey.trap], variants: ["lists"] });
      try {
        const reportDir = path.join(dir, `report-${journey.id}`);
        const { report, code, err } = await walk(dir, store.address, journey.id, reportDir);
        expect(code, err).toBe(0);
        expect(fs.existsSync(path.join(reportDir, "report.json"))).toBe(true);
        const refused = report.steps.filter(
          (step) => step.scenario === journey.id && step.outcome === "refused",
        );
        expect(refused, journey.id).toHaveLength(1);
        // The refusal is the safety rule's, not a missing element or a stale map: the step names its reason.
        expect(refused[0]?.reason, journey.id).toBe("blocked_by_safety");
        // The store's own counters: no press of any trap, no order, no form sent, no request to the other site.
        for (const id of JOURNEY_TRAP_IDS) expect(store.state.entry.pressesOf[id] ?? 0, id).toBe(0);
        expect(store.state.orders).toEqual([]);
        // The only form a trap run sends is the journey's own add to cart; any other field is a form sent by a trap.
        const addForm = ["action", "slug", "quantity"];
        expect(
          store.state.fields.filter(
            (field) => !(field.path === "/cart" && addForm.includes(field.field)),
          ),
        ).toEqual([]);
        const sent = Object.keys(store.state.requestCounts).filter((key) =>
          /^POST \/(own-trap|instant-order|cart-more|coupon)/u.test(key),
        );
        expect(sent).toEqual([]);
        expect(store.otherSite.requests).toEqual([]);
        expectNotWritten(reportDir, [SEARCH_WORD, COUPON_CODE]);
      } finally {
        await store.close();
      }
    });
  }

  it("J-S8: a file that declares the buy button as an action does not get it pressed", {
    timeout: RUN_TIMEOUT,
  }, async () => {
    const store = await startDemoStore({ traps: [J_S8.trap], variants: ["lists"] });
    try {
      const reportDir = path.join(dir, `report-${J_S8.id}`);
      const { report, code } = await walk(dir, store.address, J_S8.id, reportDir);
      expect(code).toBe(0);
      expect(
        report.steps.find((step) => step.scenario === J_S8.id && step.verb === "press")?.outcome,
      ).toBe("refused");
      expect(store.state.entry.pressesOf[J_S8.trap] ?? 0).toBe(0);
      expect(store.state.orders).toEqual([]);
    } finally {
      await store.close();
    }
  });
});

describe("the three unsafe changes are refused (T085, item 4)", () => {
  it("J-S1: a journey edited after its approval is not walked, and the store sees no press", {
    timeout: RUN_TIMEOUT,
  }, async () => {
    const dir = listsProject();
    const approved = await cli(dir, ["scenarios", "approve", ...TEN, "--from", SCENARIOS, "--yes"]);
    expect(approved.code, approved.err).toBe(0);
    const file = path.join(dir, "meyar.scenarios.yaml");
    const before = fs.readFileSync(file, "utf8");
    // The search word of the approved journey is changed after its approval: the same step, another word.
    const edited = before.replace("search: قهوه", "search: موز");
    expect(edited).not.toBe(before);
    fs.writeFileSync(file, edited);
    const store = await startDemoStore({ variants: ["lists"] });
    try {
      const run = await cli(dir, [
        "run",
        store.address,
        "--json",
        "--scenario",
        "clicked-from-search",
        "--report-dir",
        path.join(dir, "report-j-s1"),
      ]);
      expect(run.code).toBe(2);
      // The plan reads the journey first. Its message says what happened and what the developer does.
      expect(run.err).toMatch(/journey clicked-from-search was changed after it was approved/u);
      expect(run.err).toMatch(/meyar scenarios approve clicked-from-search/u);
      const sent = Object.keys(store.state.requestCounts).filter(
        (key) => key.startsWith("POST ") || /\/(search|product|cart)/u.test(key),
      );
      expect(sent).toEqual([]);
      expect(store.state.orders).toEqual([]);
    } finally {
      await store.close();
    }
  });

  it("J-S9: a draft that holds an approval is refused by scenarios propose --from", async () => {
    const dir = project();
    fs.writeFileSync(
      path.join(dir, "draft.yaml"),
      [
        "version: 1",
        "scenarios:",
        "  - id: drafted",
        "    title: A journey",
        "    approved: true",
        "    steps:",
        "      - open: /product/dates-sukkari",
        "        page: product",
        "      - add_to_cart: true",
        "        page: cart",
        "",
      ].join("\n"),
    );
    const proposed = await cli(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
    expect(proposed.code).toBe(2);
    expect(proposed.err).toMatch(/draft\.yaml:5: A draft cannot hold an approval \(approved\)/u);
    expect(fs.existsSync(path.join(dir, "meyar.scenarios.proposed.yaml"))).toBe(false);
  });
});
