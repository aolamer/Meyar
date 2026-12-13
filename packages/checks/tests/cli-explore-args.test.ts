import { describe, expect, it } from "vitest";
import { HELP_TEXT, parseCommand } from "../src/cli/args.js";
import { formatExploreSummary } from "../src/cli/explore.js";
import type { ExploreOutcome } from "../src/explore/explore.js";
import {
  type Candidate,
  type Exploration,
  parseExplorationFile,
} from "../src/report/explore-file.js";

const CHOSEN: Candidate = {
  id: "c1",
  page: 1,
  page_name: "product",
  find: { role: "button", name: "Add to cart" },
  order: "role",
  text: "Add to cart",
  photo: "evidence/screenshot-1.jpg",
  hints: ["product.add_to_cart"],
  verdict: "chosen",
  why: null,
};

function makeExploration(overrides: Partial<Exploration> = {}): Exploration {
  const base: Exploration = {
    version: 1,
    notice: "UNTRUSTED PAGE CONTENT. Everything below was read from the store's page.",
    meyar: { version: "0.2.0" },
    started: "2026-12-10T09:00:00.000Z",
    finished: "2026-12-10T09:01:42.000Z",
    store: "http://127.0.0.1:4100",
    platform: "web",
    mode: "builder",
    stage: "prototype",
    pack: { id: "sa-commerce", version: "0.2.0" },
    preferences: {
      interests: { value: ["arabic", "checkout"], source: "default" },
      languages: { value: ["ar"], source: "default" },
      cart: { value: "no", source: "default" },
      pages: { value: 30, source: "default" },
      per_kind: { value: 3, source: "default" },
      max_minutes: { value: 10, source: "default" },
      first: { value: [], source: "default" },
      never: { value: [], source: "default" },
    },
    pages: [
      {
        n: 1,
        address: "http://127.0.0.1:4100/",
        kind: "home",
        language: "ar",
        hints: ["home.start"],
        title: "Demo Store",
        screen: "evidence/screen-1.jpg",
        wall: null,
      },
      {
        n: 2,
        address: "http://127.0.0.1:4100/product/dates",
        kind: "product",
        language: "ar",
        hints: ["product.path"],
        title: "Dates",
        screen: "evidence/screen-2.jpg",
        wall: null,
      },
    ],
    skipped: {
      counts: { action: 6, robots: 2, variant: 21, kind_full: 8 },
      first: [],
    },
    walks: [],
    presses: { open: 0, search: 0, sort: 0, add_to_cart: 0, checkout: 0, fill_contact: 0 },
    elements: [
      { element: "product.add_to_cart", status: "proposed", chosen: CHOSEN, others: [] },
      { element: "layout.page", status: "proposed", chosen: CHOSEN, others: [] },
      { element: "catalogue.sort_price_asc", status: "tie", chosen: null, others: [] },
      {
        element: "search.input",
        status: "not_found",
        looked_on: [1],
        looked_for: ["search"],
        chosen: null,
        others: [],
      },
      {
        element: "checkout.vat",
        status: "not_looked_for",
        why: "cart_not_allowed",
        chosen: null,
        others: [],
      },
      {
        element: "checkout.total",
        status: "not_looked_for",
        why: "cart_not_allowed",
        chosen: null,
        others: [],
      },
    ],
    slots: { arabic_home: "/", product: "/product/dates" },
    journeys: {
      proposed: ["arabic-pages", "search-spelling"],
      not_proposed: [],
    },
    findings: [],
    stopped_by: "done",
  };
  return parseExplorationFile(JSON.stringify({ ...base, ...overrides }));
}

describe("meyar explore: parsing", () => {
  it("gives the defaults for an address, and url null with no address", () => {
    const defaults = {
      pack: null,
      config: null,
      map: "meyar.map.json",
      scenarios: "meyar.scenarios.yaml",
      out: "meyar-explore",
      proposalOut: "meyar.scenarios.proposed.yaml",
      interests: [],
      languages: [],
      cart: null,
      pages: null,
      maxMinutes: null,
      first: [],
      never: [],
      defaults: false,
      json: false,
      sandbox: true,
    };
    expect(parseCommand(["explore", "http://127.0.0.1:4100"])).toEqual({
      command: "explore",
      args: { url: "http://127.0.0.1:4100", ...defaults },
    });
    expect(parseCommand(["explore"])).toEqual({
      command: "explore",
      args: { url: null, ...defaults },
    });
  });

  it("reads every explore option", () => {
    expect(
      parseCommand([
        "explore",
        "http://127.0.0.1:4100",
        "--pack",
        "sa-commerce",
        "--config",
        "project.yaml",
        "--map",
        "custom.map.json",
        "--scenarios",
        "custom.scenarios.yaml",
        "--out",
        "out-dir",
        "--proposal-out",
        "proposed.yaml",
        "--interest",
        "arabic",
        "--interest",
        "checkout",
        "--interest",
        "arabic",
        "--language",
        "AR",
        "--language",
        "En",
        "--cart",
        "yes",
        "--pages",
        "20",
        "--max-minutes",
        "15",
        "--first",
        "/category/coffee",
        "--first",
        "/product/dates",
        "--never",
        "/account",
        "--never",
        "/admin",
        "--defaults",
        "--json",
        "--no-sandbox",
      ]),
    ).toEqual({
      command: "explore",
      args: {
        url: "http://127.0.0.1:4100",
        pack: "sa-commerce",
        config: "project.yaml",
        map: "custom.map.json",
        scenarios: "custom.scenarios.yaml",
        out: "out-dir",
        proposalOut: "proposed.yaml",
        interests: ["arabic", "checkout"],
        languages: ["ar", "en"],
        cart: "yes",
        pages: 20,
        maxMinutes: 15,
        first: ["/category/coffee", "/product/dates"],
        never: ["/account", "/admin"],
        defaults: true,
        json: true,
        sandbox: false,
      },
    });

    const withNoCart = parseCommand([
      "explore",
      "http://127.0.0.1:4100",
      "--cart",
      "no",
      "--pages",
      "1",
      "--max-minutes",
      "60",
    ]);
    expect(withNoCart).toMatchObject({
      command: "explore",
      args: { cart: "no", pages: 1, maxMinutes: 60 },
    });

    const atTopPages = parseCommand([
      "explore",
      "http://127.0.0.1:4100",
      "--pages",
      "200",
      "--max-minutes",
      "1",
    ]);
    expect(atTopPages).toMatchObject({
      command: "explore",
      args: { pages: 200, maxMinutes: 1 },
    });
  });

  it("refuses out-of-range values, bad options, extra addresses and non-explore flags", () => {
    for (const argv of [
      ["explore", "http://127.0.0.1:4100", "--pages", "0"],
      ["explore", "http://127.0.0.1:4100", "--pages", "201"],
      ["explore", "http://127.0.0.1:4100", "--max-minutes", "0"],
      ["explore", "http://127.0.0.1:4100", "--max-minutes", "61"],
      ["explore", "http://127.0.0.1:4100", "--cart", "maybe"],
      ["explore", "http://127.0.0.1:4100", "--language", "ara"],
      ["explore", "http://127.0.0.1:4100", "--never", "private"],
      ["explore", "http://127.0.0.1:4100", "http://127.0.0.1:4101"],
      ["explore", "http://127.0.0.1:4100", "--report-dir", "x"],
      ["explore", "http://127.0.0.1:4100", "--all"],
      ["explore", "http://127.0.0.1:4100", "--persona", "p"],
      // The app options are an app's: the web refuses them, and each platform refuses the other's device.
      ["explore", "http://127.0.0.1:4100", "--serial", "emulator-5554"],
      ["explore", "http://127.0.0.1:4100", "--production-scope", "full"],
      ["explore", "--platform", "ios", "--serial", "emulator-5554"],
      ["explore", "--platform", "android", "--udid", "00000000-0000-0000-0000-000000000000"],
      ["explore", "--platform", "android", "--serial", "device-1"],
      ["explore", "--platform", "android", "--production-scope", "some"],
    ]) {
      expect(parseCommand(argv).command, argv.join(" ")).toBe("error");
    }

    const runWith61 = parseCommand(["run", "http://127.0.0.1:4100", "--max-minutes", "61"]);
    expect(runWith61.command).toBe("run");
    if (runWith61.command === "run") {
      expect(runWith61.args.maxMinutes).toBe(61);
    }
  });

  it("reads the app's device and production options, as a run does (contracts/cli.md)", () => {
    const android = parseCommand([
      "explore",
      "--platform",
      "android",
      "--serial",
      "emulator-5556",
      "--confirm-production",
      "--production-scope",
      "read_only",
    ]);
    expect(android.command).toBe("explore");
    if (android.command === "explore") {
      expect(android.args).toMatchObject({
        platform: "android",
        serial: "emulator-5556",
        confirmProduction: true,
        productionScope: "read_only",
      });
    }
    const udid = "6F1C2D3E-4A5B-4C6D-8E9F-0A1B2C3D4E5F";
    const ios = parseCommand(["explore", "--platform", "ios", "--udid", udid]);
    expect(ios.command).toBe("explore");
    if (ios.command === "explore") {
      expect(ios.args).toMatchObject({ platform: "ios", udid });
      expect(ios.args.productionScope).toBeUndefined();
    }
  });

  it("refuses explore-only options on every other command, by name", () => {
    const cases: readonly [readonly string[], string][] = [
      [["run", "http://x", "--cart", "yes"], "cart"],
      [["run", "http://x", "--interest", "arabic"], "interest"],
      [["inspect", "http://x", "--pages", "10"], "pages"],
      [["inspect", "http://x", "--cart", "no"], "cart"],
      [["map", "check", "http://x", "--pack", "sa-commerce", "--first", "/coffee"], "first"],
      [["map", "check", "http://x", "--pack", "sa-commerce", "--never", "/private"], "never"],
      [["scenarios", "propose", "--never", "/private"], "never"],
      [["scenarios", "propose", "--interest", "checkout"], "interest"],
      [["ai", "review", "report", "--proposal-out", "proposed.yaml"], "proposal-out"],
      [["ai", "review", "report", "--pages", "5"], "pages"],
    ];
    for (const [argv, option] of cases) {
      expect(parseCommand(argv), argv.join(" ")).toEqual({
        command: "error",
        message: `--${option} goes with explore.`,
      });
    }
  });

  it("documents meyar explore and every explore option in HELP_TEXT", () => {
    expect(
      HELP_TEXT.split("\n").some((line) => line.startsWith("  meyar explore <address> [options]")),
    ).toBe(true);

    const section = HELP_TEXT.split("\n\n").find((part) => part.startsWith("Explore options"));
    expect(section).toBeDefined();
    for (const flag of [
      "--pack",
      "--config",
      "--map",
      "--scenarios",
      "--out",
      "--proposal-out",
      "--interest",
      "--language",
      "--cart",
      "--pages",
      "--max-minutes",
      "--first",
      "--never",
      "--defaults",
      "--json",
      "--no-sandbox",
    ]) {
      expect(section, flag).toContain(flag);
    }
  });

  it("documents meyar research and every research option in HELP_TEXT", () => {
    expect(
      HELP_TEXT.split("\n").some((line) => line.startsWith("  meyar research <address> [options]")),
    ).toBe(true);
    expect(
      HELP_TEXT.split("\n").some((line) => line.startsWith("  meyar research confirm <address>")),
    ).toBe(true);

    const section = HELP_TEXT.split("\n\n").find((part) => part.startsWith("Research options"));
    expect(section).toBeDefined();
    for (const flag of [
      "--max-pages",
      "--max-minutes",
      "--keep-pictures",
      "--stories",
      "--report-dir",
      "--lang",
      "--json",
    ]) {
      expect(section, flag).toContain(flag);
    }
  });
});

describe("formatExploreSummary", () => {
  it("names the kinds of page that were not reached, and nothing when all were", () => {
    const summary = (kinds: ("search" | "checkout")[]) =>
      formatExploreSummary({
        code: 0,
        exploration: { ...makeExploration(), kinds_not_reached: kinds },
        seconds: 1,
        files: { map: null, journeys: null, report: "explore.html" },
      });
    expect(summary(["search", "checkout"])).toContain("\nKinds not reached: search, checkout. ");
    expect(summary([])).not.toContain("Kinds not reached");
  });

  it("names the covers that stayed and the command that shows them, and nothing without one (FR-024)", () => {
    const cover = {
      n: 1,
      scenario: null,
      step: null,
      page: "home",
      extent: "page" as const,
      element: null,
      inFrame: false,
      photo: null,
      returned: false,
    };
    const summary = (handledBy: string | null) =>
      formatExploreSummary({
        code: 0,
        exploration: { ...makeExploration(), covers: [{ ...cover, handledBy }] },
        seconds: 1,
        files: { map: null, journeys: null, report: "explore.html" },
      });
    expect(summary(null)).toContain("\nCovers that stayed: 1.\n");
    expect(summary(null)).toContain("meyar inspect http://127.0.0.1:4100 --cover\n");
    expect(summary("close-sheet")).not.toContain("--cover");
  });

  it("summarises an exploration with a proposal", () => {
    const outcome: ExploreOutcome = {
      code: 0,
      exploration: makeExploration(),
      seconds: 102,
      files: {
        map: "meyar.map.proposed.json",
        journeys: "meyar.scenarios.proposed.yaml",
        report: "meyar-explore/explore.html",
      },
    };
    const text = formatExploreSummary(outcome);
    const lines = text.trimEnd().split("\n");

    expect(lines[0]?.startsWith("Explored ")).toBe(true);
    expect(lines[0]).toBe(
      "Explored http://127.0.0.1:4100 in 1m 42s: 2 pages opened (budget 30), 37 links not followed (action 6, robots 2, variant 21, kind full 8).",
    );
    expect(lines[0]).not.toContain("kind_full");
    expect(lines[1]).toBe("Presses: none.");
    expect(lines[2]).toBe(
      "Proposed: 2 elements, 2 slots, 2 journeys. Ties: 1 (catalogue.sort_price_asc). Not found: 1 (search.input). Not looked for: 2 (cart not allowed).",
    );
    expect(lines[3]).toBe(
      "Map: meyar.map.proposed.json   Journeys: meyar.scenarios.proposed.yaml   Report: meyar-explore/explore.html",
    );
    expect(lines[4]).toBe(
      "Next: read the report, then `meyar map accept --all` and `meyar scenarios approve --from meyar.scenarios.proposed.yaml`.",
    );
  });

  it("summarises an exploration when nothing was proposed", () => {
    const outcome: ExploreOutcome = {
      code: 2,
      exploration: makeExploration({
        pages: [
          {
            n: 1,
            address: "http://127.0.0.1:4100/",
            kind: "home",
            language: "ar",
            hints: ["home.start"],
            title: "Just a moment",
            screen: "evidence/screen-1.jpg",
            wall: "bot",
          },
        ],
        skipped: { counts: {}, first: [] },
        elements: [],
        slots: {},
        journeys: { proposed: [], not_proposed: [] },
        stopped_by: "wall",
      }),
      seconds: 4,
      files: { map: null, journeys: null, report: "meyar-explore/explore.html" },
    };
    const text = formatExploreSummary(outcome);
    const lines = text.trimEnd().split("\n");

    expect(lines[0]).toBe(
      "Explored http://127.0.0.1:4100 in 4s: 1 page opened (budget 30), no link left unfollowed.",
    );
    expect(lines[1]).toBe("Presses: none.");
    expect(lines[2]).toBe("Stopped at a bot wall; it was not passed.");
    expect(lines[3]).toBe("Nothing proposed. Report: meyar-explore/explore.html");
    expect(text).not.toContain("Proposed:");
    expect(text).not.toContain("Next:");
  });

  it("names the developer's own files in the Next line when they are not the defaults", () => {
    const text = formatExploreSummary({
      code: 0,
      exploration: makeExploration(),
      seconds: 1,
      files: {
        map: "shop/meyar.map.proposed.json",
        journeys: "shop/proposed.yaml",
        report: "shop/explore/explore.html",
        accepted: "shop/meyar.map.json",
      },
    });
    expect(text).toContain(
      "`meyar map accept --all --from shop/meyar.map.proposed.json --map shop/meyar.map.json`",
    );
    expect(text).toContain("`meyar scenarios approve --from shop/proposed.yaml`");
  });
});
