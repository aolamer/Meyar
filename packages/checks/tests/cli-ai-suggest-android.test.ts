import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { analysisRequest } from "../src/ai/suggest.js";
import { type Io, type MainDeps, main } from "../src/cli/main.js";
import { buildProjectView } from "../src/cli/project-view.js";
import { approvalStatus, loadScenarios } from "../src/run/scenario.js";
import { type FakeModel, recorded } from "./support/fake-model.js";

/*
 * `meyar ai suggest --platform android` (owner decision 17 of the third round): the same one call, over the android part of
 * the map (its screens, its deep links, the verbs of an Android run), proposing journeys that carry `platform: android`, and
 * that `proposals accept` and `scenarios approve --platform android` carry to an approved journey. The model is a stand-in.
 */

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const DEMO_APP = path.join(ROOT, "fixtures", "demo-app");
const PACK_DIR = path.join(ROOT, "packs", "sa-commerce");

const LAYER_ON = [
  "version: 1",
  "mode: builder",
  "countries:",
  "  - SA",
  "languages: [ar]",
  "ai:",
  "  enabled: true",
  "  interface: chat",
  "  model: llava:13b",
  "  where: local",
  "  base_url: http://127.0.0.1:11434/v1",
  "",
].join("\n");

const SUGGEST = ["ai", "suggest", "--platform", "android", "--pack", PACK_DIR];

const DRAFT = {
  id: "product-to-cart",
  reason: "No approved journey stops at the cart after adding a product",
  steps: [
    { verb: "open", target: "product", page: "product" },
    { verb: "add_to_cart", target: "", page: "cart" },
  ],
};

const SEARCH_DRAFT = {
  id: "search-dates",
  reason: "A shopper searches",
  steps: [
    { verb: "open", target: "home", page: "home" },
    { verb: "search", target: "dates", page: "search" },
  ],
};

const PERSONA = {
  id: "large-text-dark",
  title: "Large text, dark mode",
  reason: "The cart has not been seen at the largest text",
  screen: "phone-small",
  language: "ar",
  text_size: "largest",
  dark_mode: true,
};

let root: string;
let before: string;

beforeEach(() => {
  before = process.cwd();
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-suggest-android-"));
  process.chdir(root);
  fs.writeFileSync("meyar.config.yaml", LAYER_ON);
  fs.copyFileSync(path.join(DEMO_APP, "meyar.map.json"), "meyar.map.json");
  fs.copyFileSync(path.join(DEMO_APP, "meyar.scenarios.yaml"), "meyar.scenarios.yaml");
});

afterEach(() => {
  process.chdir(before);
  fs.rmSync(root, { recursive: true, force: true });
});

async function cli(
  argv: readonly string[],
  deps: MainDeps = {},
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const io: Io = {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
  };
  const code = await main(argv, io, deps);
  return { code, out, err };
}

function depsWith(model: FakeModel): MainDeps {
  return { makeAiClient: () => model };
}

async function androidView() {
  return buildProjectView({
    dir: root,
    config: null,
    pack: PACK_DIR,
    map: "meyar.map.json",
    scenarios: "meyar.scenarios.yaml",
    platform: "android",
  });
}

describe("the request of an Android suggestion", () => {
  it("says it is an app, lists the app's screens and verbs, and holds no deep link and no address", async () => {
    const view = await androidView();
    const { text } = analysisRequest(view);
    expect(text.startsWith("Platform: android")).toBe(true);
    expect(text).toContain("- cart");
    expect(text).toContain("add_to_cart");
    const verbs = text.slice(text.indexOf("Verbs:"));
    expect(verbs).not.toContain("search");
    expect(text).not.toContain("meyardemo");
    expect(text).not.toContain("://");
  });

  it("is the same text as before for the web: no platform line", async () => {
    fs.writeFileSync(
      "web.map.json",
      JSON.stringify({
        version: 1,
        slots: { product: "/product/dates" },
        elements: { "product.add_to_cart": { page: "product", find: { css: "main" } } },
      }),
    );
    const view = await buildProjectView({
      dir: root,
      config: null,
      pack: PACK_DIR,
      map: "web.map.json",
      scenarios: "meyar.scenarios.yaml",
    });
    expect(analysisRequest(view).text).not.toContain("Platform:");
  });
});

describe("meyar ai suggest --platform android", () => {
  it("sends one call with the app's lists, and proposes a journey that opens a deep link of the map", async () => {
    const model = recorded([{ journeys: [DRAFT], personas: [] }]);
    const result = await cli(SUGGEST, depsWith(model));
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toContain("Proposals written: 1.");
    expect(result.out).toContain("meyar-proposals/product-to-cart.yaml");
    expect(result.out).not.toContain("Needs a map entry");
    expect(model.calls).toHaveLength(1);
    expect(model.calls[0]?.text).toContain("Platform: android");

    const proposal = parseYaml(
      fs.readFileSync(path.join("meyar-proposals", "product-to-cart.yaml"), "utf8"),
    ) as {
      needs_map_entry: string[];
      payload: { platform: string; steps: Record<string, unknown>[] };
    };
    expect(proposal.needs_map_entry).toEqual([]);
    expect(proposal.payload.platform).toBe("android");
    expect(proposal.payload.steps[0]?.open).toBe("meyardemo://product/dates-sukkari");
  });

  it("drops a journey that uses a verb an Android run does not have (search)", async () => {
    const result = await cli(
      SUGGEST,
      depsWith(recorded([{ journeys: [SEARCH_DRAFT], personas: [] }])),
    );
    expect(result.code).toBe(0);
    expect(result.out).toContain("Proposals written: 0.");
    expect(result.out).toContain("  bad_verb 1");
  });

  it("still proposes a persona: an Android run reads the emulator against it", async () => {
    const result = await cli(SUGGEST, depsWith(recorded([{ journeys: [], personas: [PERSONA] }])));
    expect(result.code).toBe(0);
    expect(result.out).toContain("meyar-proposals/large-text-dark.yaml");
  });

  it("accepts the journey as NOT approved, and `scenarios approve --platform android` makes it run", async () => {
    await cli(SUGGEST, depsWith(recorded([{ journeys: [DRAFT], personas: [] }])));
    const accepted = await cli(["proposals", "accept", "product-to-cart"]);
    expect(accepted.err).toBe("");
    expect(accepted.code).toBe(0);
    expect(accepted.out).toContain("Added product-to-cart to");

    const found = loadScenarios("meyar.scenarios.yaml", "android").find(
      (scenario) => scenario.id === "product-to-cart",
    );
    expect(found?.platform).toBe("android");
    expect(found && approvalStatus(found)).toBe("unapproved");

    const approve = await cli([
      "scenarios",
      "approve",
      "product-to-cart",
      "--platform",
      "android",
      "--yes",
    ]);
    expect(approve.err).toBe("");
    expect(approve.code).toBe(0);
    const approved = loadScenarios("meyar.scenarios.yaml", "android").find(
      (scenario) => scenario.id === "product-to-cart",
    );
    expect(approved && approvalStatus(approved)).toBe("approved");
  });

  it("refuses to accept a proposal edited by hand to open a link the map does not have", async () => {
    await cli(SUGGEST, depsWith(recorded([{ journeys: [DRAFT], personas: [] }])));
    const file = path.join("meyar-proposals", "product-to-cart.yaml");
    const edited = fs
      .readFileSync(file, "utf8")
      .replace("meyardemo://product/dates-sukkari", "meyardemo://attacker/payload");
    fs.writeFileSync(file, edited);
    const scenariosBefore = fs.readFileSync("meyar.scenarios.yaml", "utf8");
    const accepted = await cli(["proposals", "accept", "product-to-cart"]);
    expect(accepted.code).toBe(2);
    expect(fs.readFileSync("meyar.scenarios.yaml", "utf8")).toBe(scenariosBefore);
  });

  it("is a dry run on request: lists the counts, sends nothing, writes nothing", async () => {
    const model = recorded([]);
    const result = await cli([...SUGGEST, "--dry-run"], depsWith(model));
    expect(result.code).toBe(0);
    expect(result.out).toContain("Nothing was sent.");
    expect(result.out).toMatch(/Asked: \d+ rules, \d+ pages, \d+ elements, 4 approved journeys/u);
    expect(model.calls).toHaveLength(0);
    expect(fs.existsSync("meyar-proposals")).toBe(false);
  });

  it("stops with a message when the map has no android part", async () => {
    fs.writeFileSync(
      "meyar.map.json",
      JSON.stringify({ version: 1, elements: { "x.y": { page: "p", find: { css: "main" } } } }),
    );
    const model = recorded([]);
    const result = await cli(SUGGEST, depsWith(model));
    expect(result.code).toBe(2);
    expect(result.err).toContain("no android part");
    expect(model.calls).toHaveLength(0);
  });

  it("refuses a platform that is not one of the known ones", async () => {
    const result = await cli(["ai", "suggest", "--platform", "tablet"]);
    expect(result.code).toBe(2);
    expect(result.err).toMatch(/--platform is one of/u);
  });

  it("is the web as before when --platform is not given", async () => {
    // The demo app's map has no web part: the web view has no page, so there is nothing to ask and nothing is sent.
    const model = recorded([]);
    const result = await cli(["ai", "suggest", "--pack", PACK_DIR], depsWith(model));
    expect(result.code).toBe(2);
    expect(result.err).toContain("The map has no page");
    expect(model.calls).toHaveLength(0);
  });
});
