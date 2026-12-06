import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type Io, main } from "../src/cli/main.js";
import { FileError } from "../src/files.js";
import { loadPack } from "../src/pack/load.js";
import { normalizeProfile } from "../src/profile.js";
import {
  ANDROID_VERBS,
  approvalStatus,
  journeyText,
  loadApprovedScenarios,
  loadScenarios,
  scenarioHash,
  verbsUnavailableOn,
} from "../src/run/scenario.js";
import { RunError } from "../src/scan/errors.js";
import { MAX_PROPOSALS, proposeScenarios } from "../src/scenarios/propose.js";
import { fillTemplate, loadTemplates } from "../src/scenarios/template.js";

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
function scratch(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-scn-"));
  created.push(dir);
  return dir;
}
function write(dir: string, name: string, text: string): string {
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

async function cli(args: string[], answers: string[] = []) {
  let out = "";
  let err = "";
  const asked: string[] = [];
  const io: Io = {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
    ask: async (prompt) => {
      asked.push(prompt);
      return answers.shift() ?? "";
    },
  };
  const code = await main(args, io);
  return { code, out, err, asked };
}

const HAND_WRITTEN = `# My journeys. Kept as written.
version: 1
scenarios:
  # the main one
  - id: main-journey
    title: Add a product and open the checkout
    steps:
      - open: /product/a
        page: product
      - add_to_cart: true
        page: cart
      - checkout
  - id: second
    title: Open the home page
    steps:
      - open: /
        page: home
`;

describe("scenario templates in a pack", () => {
  it("the Saudi pack carries its templates", () => {
    const pack = loadPack(REAL_PACK);
    expect(pack.templates.map((template) => template.id)).toEqual(
      expect.arrayContaining(["product-to-checkout", "two-products-to-checkout", "arabic-pages"]),
    );
    expect(pack.templates.find((t) => t.id === "product-to-checkout")?.slots).toEqual(["product"]);
    expect(pack.templates.find((t) => t.id === "arabic-pages")?.slots).toEqual(["arabic_home"]);
  });

  it("fills the blanks from the store's slots, or refuses when one is missing", () => {
    const template = loadPack(REAL_PACK).templates.find((t) => t.id === "product-to-checkout");
    expect(template).toBeDefined();
    const steps = fillTemplate(template as never, { product: "/product/x" });
    expect(steps?.[0]).toMatchObject({ verb: "open", target: "/product/x", page: "product" });
    expect(fillTemplate(template as never, {})).toBeNull();
  });

  function templateIn(text: string, name = "t.yaml"): () => unknown {
    const dir = scratch();
    write(dir, `scenarios/${name}`, text);
    return () => loadTemplates(dir);
  }
  const TITLE = "title: { ar: عنوان, en: Title }\n";

  it("refuses a template that uses a slot it did not list, or lists one it does not use", () => {
    expect(templateIn(`id: t\n${TITLE}steps:\n  - open: "{product}"\n    page: product\n`)).toThrow(
      /\{product\} is used in a step but not listed/u,
    );
    expect(
      templateIn(`id: t\n${TITLE}slots: [product]\nsteps:\n  - open: /x\n    page: product\n`),
    ).toThrow(/slot product is listed but no step uses it/u);
  });

  it("refuses a template not named after its id, an unknown field and a title in one language", () => {
    expect(templateIn(`id: t\n${TITLE}steps: [checkout]\n`, "other.yaml")).toThrow(FileError);
    expect(templateIn(`id: t\n${TITLE}steps: [checkout]\nscript: 1\n`)).toThrow(FileError);
    expect(templateIn("id: t\ntitle: { en: Only }\nsteps: [checkout]\n")).toThrow(FileError);
  });
});

describe("what gets proposed", () => {
  // The two checkout journeys: the pack's other templates need slots of their own.
  const templates = loadPack(REAL_PACK).templates.filter((template) =>
    ["product-to-checkout", "two-products-to-checkout"].includes(template.id),
  );
  const profile = normalizeProfile({ countries: ["SA"], languages: ["ar", "en"] });
  const slots = { product: "/product/a", second_product: "/product/b" };

  it("proposes every template that fits, filled from the map", () => {
    const { proposals, skipped } = proposeScenarios({
      templates,
      profile,
      slots,
      existing: new Set(),
    });
    expect(proposals.map((proposal) => proposal.id)).toEqual([
      "product-to-checkout",
      "two-products-to-checkout",
    ]);
    expect(journeyText(proposals[0]?.steps ?? [])).toBe("open /product/a → add to cart → checkout");
    expect(skipped).toEqual([]);
  });

  it("writes the titles in the project's first language", () => {
    const arabic = proposeScenarios({ templates, profile, slots, existing: new Set() });
    expect(arabic.proposals[0]?.title).toMatch(/[؀-ۿ]/u);
    const english = proposeScenarios({
      templates,
      profile: normalizeProfile({ countries: ["SA"], languages: ["en"] }),
      slots,
      existing: new Set(),
    });
    expect(english.proposals[0]?.title).toBe("Add a product to the cart and open the checkout");
  });

  it("says what a template needs when the map lacks a slot, and never guesses a path", () => {
    const { proposals, skipped } = proposeScenarios({
      templates,
      profile,
      slots: { product: "/product/a" },
      existing: new Set(),
    });
    expect(proposals.map((proposal) => proposal.id)).toEqual(["product-to-checkout"]);
    expect(skipped).toEqual([
      { id: "two-products-to-checkout", why: "needs slots.second_product in the store map" },
    ]);
  });

  it("leaves out a template for another country and one already in the file", () => {
    const abroad = proposeScenarios({
      templates,
      profile: normalizeProfile({ countries: ["AE"] }),
      slots,
      existing: new Set(),
    });
    expect(abroad.proposals).toEqual([]);
    const known = proposeScenarios({
      templates,
      profile,
      slots,
      existing: new Set(["product-to-checkout"]),
    });
    expect(known.proposals.map((proposal) => proposal.id)).toEqual(["two-products-to-checkout"]);
    expect(known.skipped[0]?.why).toBe("already in the scenarios file");
  });

  it("proposes at most eight at once", () => {
    const [first] = templates;
    const many = Array.from({ length: 12 }, (_value, index) => ({
      ...(first as NonNullable<typeof first>),
      id: `t${index}`,
      slots: [],
      steps: [{ verb: "checkout" as const, target: null, page: null, variant: null }],
    }));
    const { proposals, skipped } = proposeScenarios({
      templates: many,
      profile,
      slots,
      existing: new Set(),
    });
    expect(proposals).toHaveLength(MAX_PROPOSALS);
    expect(skipped).toHaveLength(4);
  });

  it("holds back a template whose verb the engine cannot run yet", () => {
    const [first] = templates;
    const future = {
      ...(first as NonNullable<typeof first>),
      id: "search-journey",
      slots: [],
      steps: [{ verb: "open_result" as const, target: null, page: null, variant: null }],
    };
    const { proposals, skipped } = proposeScenarios({
      templates: [future],
      profile,
      slots,
      existing: new Set(),
    });
    expect(proposals).toEqual([]);
    expect(skipped[0]?.why).toMatch(/verb open_result, which is not available yet/u);
  });
});

describe("the approval of a scenario", () => {
  it("is a fingerprint of the id and the steps, and a new title does not change it", () => {
    const steps = [{ verb: "checkout" as const, target: null, page: null, variant: null }];
    expect(scenarioHash("a", steps)).toBe(scenarioHash("a", steps));
    expect(scenarioHash("a", steps)).not.toBe(scenarioHash("b", steps));
    expect(scenarioHash("a", steps)).not.toBe(
      scenarioHash("a", [{ verb: "open" as const, target: "/", page: "home", variant: null }]),
    );
    expect(scenarioHash("a", steps)).toMatch(/^sha256:[0-9a-f]{64}$/u);
  });

  it("a hand-written scenario is not approved, and a run would refuse it", () => {
    const file = write(scratch(), "meyar.scenarios.yaml", HAND_WRITTEN);
    expect(loadScenarios(file).map(approvalStatus)).toEqual(["unapproved", "unapproved"]);
    expect(() => loadApprovedScenarios(file)).toThrow(
      /main-journey \(not approved\), second \(not approved\)/u,
    );
    expect(() => loadApprovedScenarios(file)).toThrow(RunError);
  });
});

describe("meyar scenarios approve", () => {
  it("stamps the scenarios and leaves every other line of the file as written", async () => {
    const dir = scratch();
    const file = write(dir, "meyar.scenarios.yaml", HAND_WRITTEN);
    const result = await cli(["scenarios", "approve", "main-journey", "--scenarios", file]);
    expect(result.code).toBe(0);
    expect(result.out).toMatch(/Approved: main-journey/u);
    const text = fs.readFileSync(file, "utf8");
    expect(text).toMatch(/^# My journeys\. Kept as written\./u);
    expect(text).toContain("  # the main one\n");
    expect(text).toMatch(/approved:\n\s+on: \d{4}-\d{2}-\d{2}\n\s+hash: sha256:[0-9a-f]{64}/u);
    // The other scenario was not named, so it is still waiting.
    expect(loadScenarios(file).map(approvalStatus)).toEqual(["approved", "unapproved"]);
    expect(() => loadApprovedScenarios(file)).toThrow(/second \(not approved\)/u);
  });

  it("--yes approves what is waiting and asks nothing", async () => {
    const file = write(scratch(), "meyar.scenarios.yaml", HAND_WRITTEN);
    const result = await cli(["scenarios", "approve", "--yes", "--scenarios", file]);
    expect(result.asked).toEqual([]);
    expect(loadApprovedScenarios(file)).toHaveLength(2);
  });

  it("asks about each scenario, and an answer other than yes leaves it unapproved", async () => {
    const file = write(scratch(), "meyar.scenarios.yaml", HAND_WRITTEN);
    const result = await cli(["scenarios", "approve", "--scenarios", file], ["yes", ""]);
    expect(result.asked).toHaveLength(2);
    expect(result.asked[0]).toContain("main-journey  open /product/a → add to cart → checkout");
    expect(loadScenarios(file).map(approvalStatus)).toEqual(["approved", "unapproved"]);
    expect(result.out).toMatch(/Not approved: second/u);
  });

  it("detects a scenario changed after approval, and approves the new steps only when named", async () => {
    const file = write(scratch(), "meyar.scenarios.yaml", HAND_WRITTEN);
    await cli(["scenarios", "approve", "--yes", "--scenarios", file]);
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("/product/a", "/product/EVIL"));
    expect(loadScenarios(file).map(approvalStatus)).toEqual(["changed", "approved"]);
    expect(() => loadApprovedScenarios(file)).toThrow(
      /main-journey \(changed after it was approved on \d{4}/u,
    );
    const status = await cli(["scenarios", "status", "--scenarios", file]);
    expect(status.out).toMatch(/CHANGED\s+main-journey/u);
    // --yes does not re-approve a changed scenario.
    const yes = await cli(["scenarios", "approve", "--yes", "--scenarios", file]);
    expect(yes.out).toMatch(/Nothing approved/u);
    expect(loadScenarios(file).map(approvalStatus)).toEqual(["changed", "approved"]);
    const named = await cli(["scenarios", "approve", "main-journey", "--scenarios", file]);
    expect(named.out).toMatch(/Approved: main-journey/u);
    expect(loadApprovedScenarios(file)).toHaveLength(2);
  });

  it("a proposal with the id of an approved scenario never replaces it unasked", async () => {
    const dir = scratch();
    const file = write(dir, "meyar.scenarios.yaml", HAND_WRITTEN);
    await cli(["scenarios", "approve", "--yes", "--scenarios", file]);
    const before = fs.readFileSync(file, "utf8");
    const proposal = write(
      dir,
      "proposed.yaml",
      `version: 1\nscenarios:\n  - id: main-journey\n    title: Other\n    steps:\n      - open: /product/z\n        page: product\n`,
    );
    const yes = await cli([
      "scenarios",
      "approve",
      "--yes",
      "--from",
      proposal,
      "--scenarios",
      file,
    ]);
    expect(yes.out).toMatch(/Not approved: main-journey \(has other steps/u);
    expect(fs.readFileSync(file, "utf8")).toBe(before);
    await cli(["scenarios", "approve", "main-journey", "--from", proposal, "--scenarios", file]);
    expect(
      loadApprovedScenarios(file).find((scenario) => scenario.id === "main-journey")?.steps[0]
        ?.target,
    ).toBe("/product/z");
  });

  it("refuses an id that is not waiting, and nobody-to-ask without --yes", async () => {
    const file = write(scratch(), "meyar.scenarios.yaml", HAND_WRITTEN);
    expect((await cli(["scenarios", "approve", "nope", "--scenarios", file])).code).toBe(2);
    let err = "";
    const code = await main(["scenarios", "approve", "--scenarios", file], {
      out: () => {},
      err: (text) => {
        err += text;
      },
    });
    expect(code).toBe(2);
    expect(err).toMatch(/Nobody can be asked/u);
  });
});

describe("meyar scenarios propose", () => {
  function project(slots: Record<string, string>): string {
    const dir = scratch();
    write(dir, "meyar.map.json", JSON.stringify({ version: 1, slots, elements: {} }));
    write(
      dir,
      "meyar.config.yaml",
      "version: 1\nmode: builder\ncountries: [SA]\nlanguages: [en]\n",
    );
    return dir;
  }
  const inDir = async (dir: string, args: string[]) => {
    const before = process.cwd();
    process.chdir(dir);
    try {
      return await cli(args);
    } finally {
      process.chdir(before);
    }
  };

  it("writes a proposal file and never touches the approved scenarios", async () => {
    const dir = project({ product: "/product/a", second_product: "/product/b" });
    const approved = write(dir, "meyar.scenarios.yaml", HAND_WRITTEN);
    const result = await inDir(dir, ["scenarios", "propose"]);
    expect(result.code).toBe(0);
    expect(result.out).toMatch(/proposed product-to-checkout/u);
    expect(fs.readFileSync(approved, "utf8")).toBe(HAND_WRITTEN);
    const proposal = loadScenarios(path.join(dir, "meyar.scenarios.proposed.yaml"));
    // Only the templates whose slots the map fills: the category, search and Arabic ones are skipped.
    expect(proposal.map((scenario) => scenario.id)).toEqual([
      "checkout-contact-forms",
      "product-to-checkout",
      "two-products-to-checkout",
    ]);
    expect(proposal.every((scenario) => scenario.approval === null)).toBe(true);
    // A proposal file is not something a run will read: it has no approval.
    expect(() => loadApprovedScenarios(path.join(dir, "meyar.scenarios.proposed.yaml"))).toThrow(
      RunError,
    );
  });

  it("says what is missing instead of proposing a guess", async () => {
    const dir = project({});
    const result = await inDir(dir, ["scenarios", "propose"]);
    expect(result.out).toMatch(
      /skipped\s+product-to-checkout: needs slots\.product in the store map/u,
    );
    expect(result.out).toMatch(/Nothing to propose/u);
    expect(fs.existsSync(path.join(dir, "meyar.scenarios.proposed.yaml"))).toBe(false);
  });
});

describe("the platform of a journey", () => {
  const DEMO_SCENARIOS = path.resolve(
    import.meta.dirname,
    "../../../fixtures/demo-store/meyar.scenarios.yaml",
  );
  const ANDROID_JOURNEY = `version: 1
scenarios:
  - id: web-one
    title: On the web
    steps:
      - open: /
        page: home
  - id: app-one
    title: In the app
    platform: android
    steps:
      - open: /product/a
        page: product
      - add_to_cart: true
        page: cart
`;

  it("the committed web approvals of the demo store still verify", () => {
    const scenarios = loadScenarios(DEMO_SCENARIOS);
    expect(scenarios.length).toBeGreaterThan(0);
    expect(scenarios.every((scenario) => scenario.platform === "web")).toBe(true);
    expect(scenarios.map(approvalStatus)).toEqual(scenarios.map(() => "approved"));
  });

  it("the journeys of examples/ load as web journeys, unapproved as before", () => {
    const file = path.resolve(import.meta.dirname, "../../../examples/journeys/full-checkout.yaml");
    const scenarios = loadScenarios(file);
    expect(scenarios.every((scenario) => scenario.platform === "web")).toBe(true);
    expect(scenarios.map(approvalStatus)).toEqual(["unapproved"]);
  });

  it("a web journey's fingerprint is the one it always had", () => {
    const steps = [{ verb: "checkout" as const, target: null, page: null, variant: null }];
    expect(scenarioHash("a", steps, "web")).toBe(scenarioHash("a", steps));
  });

  it("an Android journey's fingerprint covers its platform", () => {
    const steps = [{ verb: "checkout" as const, target: null, page: null, variant: null }];
    expect(scenarioHash("a", steps, "android")).not.toBe(scenarioHash("a", steps));
  });

  it("loads only the journeys of the platform asked for, the web by default", () => {
    const file = write(scratch(), "meyar.scenarios.yaml", ANDROID_JOURNEY);
    expect(loadScenarios(file).map((scenario) => scenario.id)).toEqual(["web-one"]);
    expect(loadScenarios(file, "web").map((scenario) => scenario.id)).toEqual(["web-one"]);
    const app = loadScenarios(file, "android");
    expect(app.map((scenario) => scenario.id)).toEqual(["app-one"]);
    expect(app[0]?.platform).toBe("android");
  });

  it("an approved Android journey verifies only against its own platform in the fingerprint", () => {
    const steps = loadScenarios(
      write(scratch(), "meyar.scenarios.yaml", ANDROID_JOURNEY),
      "android",
    )[0]?.steps;
    const approved = (hash: string) =>
      ANDROID_JOURNEY.replace(
        "    steps:\n      - open: /product/a",
        `    approved:\n      on: 2026-12-06\n      hash: ${hash}\n    steps:\n      - open: /product/a`,
      );
    const right = write(
      scratch(),
      "right.yaml",
      approved(scenarioHash("app-one", steps ?? [], "android")),
    );
    expect(loadScenarios(right, "android").map(approvalStatus)).toEqual(["approved"]);
    const wrong = write(scratch(), "wrong.yaml", approved(scenarioHash("app-one", steps ?? [])));
    expect(loadScenarios(wrong, "android").map(approvalStatus)).toEqual(["changed"]);
  });

  it("names the verbs a platform does not have, and Android has no search", () => {
    expect(ANDROID_VERBS).not.toContain("search");
    expect(ANDROID_VERBS).toContain("add_to_cart");
    const steps = [
      { verb: "open" as const, target: "/", page: "home", variant: null },
      { verb: "search" as const, target: "dates", page: "search", variant: null },
      { verb: "search" as const, target: "dates", page: "search", variant: null },
    ];
    expect(verbsUnavailableOn("android", steps)).toEqual(["search"]);
    expect(verbsUnavailableOn("web", steps)).toEqual([]);
  });
});
