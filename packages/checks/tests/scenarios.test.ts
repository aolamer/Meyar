import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseCommand } from "../src/cli/args.js";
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
  stepToFile,
  verbsOf,
  verbsUnavailableOn,
} from "../src/run/scenario.js";
import { RunError } from "../src/scan/errors.js";
import { candidatesFor, writeApprovals } from "../src/scenarios/approve.js";
import { MAX_PROPOSALS, proposeScenarios, renderProposals } from "../src/scenarios/propose.js";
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
    // Every verb the engine has is built now, so the verb that is not built yet is made up for this test.
    const future = {
      ...(first as NonNullable<typeof first>),
      id: "search-journey",
      slots: [],
      steps: [{ verb: "teleport" as never, target: "cart.open", page: null, variant: null }],
    };
    const { proposals, skipped } = proposeScenarios({
      templates: [future],
      profile,
      slots,
      existing: new Set(),
    });
    expect(proposals).toEqual([]);
    expect(skipped[0]?.why).toMatch(/verb teleport, which is not available yet/u);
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
      "three-of-one-product",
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

describe("the iOS journeys of a mixed file", () => {
  const MIXED = `version: 1
scenarios:
  - id: web-one
    title: On the web
    steps:
      - open: /
        page: home
  - id: app-one
    title: In the Android app
    platform: android
    steps:
      - open: /product/a
        page: product
      - add_to_cart: true
        page: cart
  - id: ios-one
    title: In the iOS app
    platform: ios
    steps:
      - open: /product/a
        page: product
      - add_to_cart: true
        page: cart
`;

  it("an iOS journey loads and runs only on ios", () => {
    const file = write(scratch(), "meyar.scenarios.yaml", MIXED);
    expect(loadScenarios(file, "ios").map((scenario) => scenario.id)).toEqual(["ios-one"]);
    expect(loadScenarios(file, "ios")[0]?.platform).toBe("ios");
    expect(loadScenarios(file, "web").map((scenario) => scenario.id)).toEqual(["web-one"]);
    expect(loadScenarios(file, "android").map((scenario) => scenario.id)).toEqual(["app-one"]);
  });

  it("an iOS journey may use every verb an Android journey may use", () => {
    expect(verbsOf("ios")).toEqual(verbsOf("android"));
    expect(verbsOf("ios")).not.toContain("search");
    expect(verbsOf("web")).toContain("search");
  });

  it("refuses an iOS journey that uses search, with the iOS message", () => {
    const iosOnly = write(
      scratch(),
      "meyar.scenarios.yaml",
      `version: 1
scenarios:
  - id: ios-search
    title: Searches on iOS
    platform: ios
    steps:
      - search: dates
        page: search
`,
    );
    expect(() => loadScenarios(iosOnly, "ios")).toThrow(
      "Journey ios-search uses search, which is not available on iOS.",
    );
  });

  it("an iOS journey and an Android journey with the same steps have different fingerprints", () => {
    const steps = [{ verb: "checkout" as const, target: null, page: null, variant: null }];
    expect(scenarioHash("a", steps, "ios")).not.toBe(scenarioHash("a", steps, "android"));
    expect(scenarioHash("a", steps, "ios")).not.toBe(scenarioHash("a", steps, "web"));
    expect(scenarioHash("a", steps, "ios")).not.toBe(scenarioHash("a", steps));
  });

  it("an approved iOS journey verifies only against ios in the fingerprint", () => {
    const steps = [
      { verb: "open" as const, target: "/product/a", page: "product", variant: null },
      { verb: "add_to_cart" as const, target: null, page: "cart", variant: null },
    ];
    const approvedWith = (hash: string) => `version: 1
scenarios:
  - id: ios-one
    title: In the iOS app
    platform: ios
    approved:
      on: 2026-12-06
      hash: ${hash}
    steps:
      - open: /product/a
        page: product
      - add_to_cart: true
        page: cart
`;
    const right = write(
      scratch(),
      "right.yaml",
      approvedWith(scenarioHash("ios-one", steps, "ios")),
    );
    expect(loadScenarios(right, "ios").map(approvalStatus)).toEqual(["approved"]);
    const wrong = write(
      scratch(),
      "wrong.yaml",
      approvedWith(scenarioHash("ios-one", steps, "android")),
    );
    expect(loadScenarios(wrong, "ios").map(approvalStatus)).toEqual(["changed"]);
  });

  it("an edited iOS journey is refused with the approve command for ios", () => {
    const steps = loadScenarios(write(scratch(), "meyar.scenarios.yaml", MIXED), "ios")[0]?.steps;
    const file = write(
      scratch(),
      "meyar.scenarios.yaml",
      `version: 1
scenarios:
  - id: ios-one
    title: In the iOS app
    platform: ios
    approved:
      on: 2026-12-06
      hash: ${scenarioHash("ios-one", steps ?? [], "ios")}
    steps:
      - open: /product/EVIL
        page: product
`,
    );
    expect(() => loadApprovedScenarios(file, "ios")).toThrow(
      "Journey ios-one was changed after it was approved. Run: meyar scenarios approve ios-one --platform ios",
    );
  });

  it("approving the iOS journey changes nothing else in the file", () => {
    const file = write(scratch(), "meyar.scenarios.yaml", MIXED);
    const before = fs.readFileSync(file, "utf8");
    // The library does what `meyar scenarios approve --platform ios` will do once that command takes the platform.
    const written = writeApprovals(
      file,
      candidatesFor(loadScenarios(file, "ios"), null),
      "2026-12-07",
    );
    expect(written.stamped).toEqual(["ios-one"]);
    const after = fs.readFileSync(file, "utf8");
    expect(after).not.toBe(before);
    // Everything before the iOS journey, the web and Android ones, is byte for byte as it was.
    const start = before.indexOf("  - id: ios-one");
    expect(start).toBeGreaterThan(0);
    expect(after.slice(0, start)).toBe(before.slice(0, start));
    expect(loadScenarios(file, "ios").map(approvalStatus)).toEqual(["approved"]);
    expect(loadScenarios(file, "web").map(approvalStatus)).toEqual(["unapproved"]);
    expect(loadScenarios(file, "android").map(approvalStatus)).toEqual(["unapproved"]);
  });
});

describe("journeys for Android", () => {
  const ANDROID_TEMPLATE_IDS = [
    "arabic-pages",
    "checkout-contact-forms",
    "product-to-checkout",
    "search-arabic-spelling",
    "sort-by-price",
    "two-products-to-checkout",
  ];
  const templatesForAndroid = loadPack(REAL_PACK).templates.filter((template) =>
    ANDROID_TEMPLATE_IDS.includes(template.id),
  );
  const arabicProfile = normalizeProfile({ countries: ["SA"], languages: ["ar"] });
  const androidSlots = {
    product: "/product/a",
    second_product: "/product/b",
    category: "/category/dates",
    arabic_home: "/ar",
    search_page: "/search",
    search_term: "dates",
  };

  it("proposes the templates that include android and whose android slots are filled", () => {
    const { proposals, skipped } = proposeScenarios({
      templates: templatesForAndroid,
      profile: arabicProfile,
      platform: "android",
      slots: androidSlots,
      existing: new Set(),
    });
    expect(proposals.map((proposal) => proposal.id).sort()).toEqual([
      "arabic-pages",
      "checkout-contact-forms",
      "product-to-checkout",
      "sort-by-price",
    ]);
    expect(proposals.every((proposal) => proposal.platform === "android")).toBe(true);
    // The web-only templates do not apply to Android, so they are not listed at all.
    expect(skipped).toEqual([]);
  });

  it("lists a template that fits Android but lacks an android slot, with the reason", () => {
    const { proposals, skipped } = proposeScenarios({
      templates: templatesForAndroid,
      profile: arabicProfile,
      platform: "android",
      slots: { product: "/product/a", arabic_home: "/ar" },
      existing: new Set(),
    });
    expect(proposals.map((proposal) => proposal.id)).toEqual(
      expect.arrayContaining(["product-to-checkout", "arabic-pages"]),
    );
    expect(skipped).toContainEqual({
      id: "sort-by-price",
      why: "needs slots.category in the store map",
    });
  });

  it("proposes at most eight Android journeys at once", () => {
    const [first] = templatesForAndroid;
    const many = Array.from({ length: 12 }, (_value, index) => ({
      ...(first as NonNullable<typeof first>),
      id: `app${index}`,
      appliesTo: {
        ...(first as NonNullable<typeof first>).appliesTo,
        platforms: ["android" as const],
      },
      slots: [],
      steps: [{ verb: "checkout" as const, target: null, page: null, variant: null }],
    }));
    const { proposals, skipped } = proposeScenarios({
      templates: many,
      profile: arabicProfile,
      platform: "android",
      slots: {},
      existing: new Set(),
    });
    expect(proposals).toHaveLength(MAX_PROPOSALS);
    expect(skipped).toHaveLength(4);
  });

  it("refuses to propose an id already in the file, and says so when it is another platform's", () => {
    const { skipped } = proposeScenarios({
      templates: templatesForAndroid,
      profile: arabicProfile,
      platform: "android",
      slots: androidSlots,
      existing: new Set(["product-to-checkout"]),
      existingOnOtherPlatform: new Set(["product-to-checkout"]),
    });
    expect(skipped).toContainEqual({
      id: "product-to-checkout",
      why: "already in the scenarios file (a journey of another platform; use another file with --scenarios)",
    });
  });

  it("writes platform android into an Android proposal and nothing new into a web one", () => {
    const web = proposeScenarios({
      templates: templatesForAndroid,
      profile: arabicProfile,
      slots: androidSlots,
      existing: new Set(),
    });
    const webText = renderProposals(web.proposals, "2026-12-06");
    expect(webText).not.toMatch(/platform/u);
    const app = proposeScenarios({
      templates: templatesForAndroid,
      profile: arabicProfile,
      platform: "android",
      slots: androidSlots,
      existing: new Set(),
    });
    expect(renderProposals(app.proposals, "2026-12-06")).toMatch(/platform: android/u);
  });

  it("the platform option takes web, android or ios and nothing else, and only on scenarios", () => {
    const status = parseCommand(["scenarios", "status", "--platform", "android"]);
    expect(status).toMatchObject({ command: "scenarios", args: { platform: "android" } });
    const web = parseCommand(["scenarios", "status"]);
    expect(web).toMatchObject({ command: "scenarios", args: { platform: "web" } });
    expect(parseCommand(["scenarios", "status", "--platform", "ios"])).toMatchObject({
      command: "scenarios",
      args: { platform: "ios" },
    });
    expect(parseCommand(["scenarios", "status", "--platform", "windows"])).toEqual({
      command: "error",
      message: "--platform is one of web, android, ios.",
    });
    expect(parseCommand(["run", "https://x.test", "--platform", "android"])).toMatchObject({
      command: "error",
    });
  });

  const ANDROID_FILE = `version: 1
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
  - id: app-two
    title: In the app, not yet approved
    platform: android
    steps:
      - open: /product/b
        page: product
`;

  it("status for Android lists only Android journeys, and the web status only web ones", async () => {
    const file = write(scratch(), "meyar.scenarios.yaml", ANDROID_FILE);
    const app = await cli(["scenarios", "status", "--platform", "android", "--scenarios", file]);
    expect(app.code).toBe(0);
    expect(app.out).toMatch(/app-one/u);
    expect(app.out).toMatch(/app-two/u);
    expect(app.out).not.toMatch(/web-one/u);
    const web = await cli(["scenarios", "status", "--scenarios", file]);
    expect(web.out).toMatch(/web-one/u);
    expect(web.out).not.toMatch(/app-one|app-two/u);
  });

  it("an approved Android journey that was edited shows CHANGED, an unapproved one NOT APPROVED", async () => {
    const file = write(scratch(), "meyar.scenarios.yaml", ANDROID_FILE);
    const approve = await cli([
      "scenarios",
      "approve",
      "app-one",
      "--platform",
      "android",
      "--scenarios",
      file,
    ]);
    expect(approve.code).toBe(0);
    expect(loadScenarios(file, "android").map(approvalStatus)).toEqual(["approved", "unapproved"]);
    const status = await cli(["scenarios", "status", "--platform", "android", "--scenarios", file]);
    expect(status.out).toMatch(/approved\s+app-one/u);
    expect(status.out).toMatch(/NOT APPROVED\s+app-two/u);
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("/product/a", "/product/EVIL"));
    expect(loadScenarios(file, "android").map(approvalStatus)).toEqual(["changed", "unapproved"]);
    const changed = await cli([
      "scenarios",
      "status",
      "--platform",
      "android",
      "--scenarios",
      file,
    ]);
    expect(changed.out).toMatch(/CHANGED\s+app-one/u);
  });

  it("refuses an Android journey that uses search, at load, naming the journey", () => {
    const file = write(
      scratch(),
      "meyar.scenarios.yaml",
      `version: 1\nscenarios:\n  - id: app-search\n    title: Search in the app\n    platform: android\n    steps:\n      - search: dates\n        page: search\n`,
    );
    expect(() => loadScenarios(file, "android")).toThrow(
      /Journey app-search uses search, which is not available on Android\./u,
    );
    // The whole file is checked whatever platform is asked for.
    expect(() => loadScenarios(file)).toThrow(FileError);
  });

  it("the web proposal file of the pack's journeys is unchanged by the Android option", () => {
    const web = loadPack(REAL_PACK).templates.filter((template) =>
      ["product-to-checkout", "two-products-to-checkout"].includes(template.id),
    );
    const { proposals } = proposeScenarios({
      templates: web,
      profile: normalizeProfile({ countries: ["SA"], languages: ["ar", "en"] }),
      slots: { product: "/product/a", second_product: "/product/b" },
      existing: new Set(),
    });
    expect(renderProposals(proposals, "2026-12-06")).not.toMatch(/platform/u);
  });
});

describe("journeys for iOS", () => {
  const IOS_TEMPLATE_IDS = ["product-to-checkout", "two-products-to-checkout"];
  const profile = normalizeProfile({ countries: ["SA"], languages: ["ar"] });
  const iosSlots = { product: "meyardemo://product/a", second_product: "meyardemo://product/b" };

  it("writes platform ios into an iOS proposal, so it loads as an iOS journey and not a web one", () => {
    const templates = loadPack(REAL_PACK).templates.filter((template) =>
      IOS_TEMPLATE_IDS.includes(template.id),
    );
    const { proposals } = proposeScenarios({
      templates,
      profile,
      platform: "ios",
      slots: iosSlots,
      existing: new Set(),
    });
    expect(proposals.map((proposal) => proposal.id)).toEqual(["product-to-checkout"]);
    const text = renderProposals(proposals, "2026-12-07");
    expect(text).toMatch(/platform: ios/u);
    expect(text).not.toMatch(/platform: android/u);
    const file = write(scratch(), "meyar.scenarios.proposed.yaml", text);
    expect(loadScenarios(file, "ios").map((scenario) => scenario.platform)).toEqual(["ios"]);
    expect(loadScenarios(file, "web")).toEqual([]);
  });
});

describe("the consent step", () => {
  const journey = (steps: string, platform = ""): string => `version: 1
scenarios:
  - id: consented
    title: After the banner
${platform}    steps:
${steps}`;

  it("loads as a consent step, with its page when the journey names one", () => {
    const file = write(
      scratch(),
      "meyar.scenarios.yaml",
      journey("      - consent: accept\n      - consent: accept\n        page: home\n"),
    );
    const [scenario] = loadScenarios(file);
    expect(scenario?.steps).toEqual([
      { verb: "consent", target: "accept", page: null, variant: null },
      { verb: "consent", target: "accept", page: "home", variant: null },
    ]);
  });

  it("refuses a consent step that is not accept, a bare consent and an unknown key", () => {
    for (const steps of [
      "      - consent: reject\n",
      "      - consent\n",
      "      - consent: accept\n        when: now\n",
    ]) {
      const file = write(scratch(), "meyar.scenarios.yaml", journey(steps));
      expect(() => loadScenarios(file), steps).toThrow(FileError);
    }
  });

  it("is a step of its own in the fingerprint: an accept with or without a page changes it", () => {
    const accept = { verb: "consent" as const, target: "accept", page: null, variant: null };
    expect(scenarioHash("a", [accept])).not.toBe(scenarioHash("a", [{ ...accept, page: "home" }]));
    expect(scenarioHash("a", [accept])).not.toBe(
      scenarioHash("a", [{ verb: "open" as const, target: "/", page: null, variant: null }]),
    );
    expect(scenarioHash("a", [accept])).not.toBe(
      scenarioHash("a", [{ ...accept, target: "reject" }]),
    );
  });

  it("is written back as the step the project wrote", () => {
    const accept = { verb: "consent" as const, target: "accept", page: null, variant: null };
    expect(stepToFile(accept)).toEqual({ consent: "accept" });
    expect(stepToFile({ ...accept, page: "home" })).toEqual({ consent: "accept", page: "home" });
  });

  it("is refused in an Android journey, which has no consent step yet", () => {
    const file = write(
      scratch(),
      "meyar.scenarios.yaml",
      journey("      - consent: accept\n", "    platform: android\n"),
    );
    expect(() => loadScenarios(file, "android")).toThrow(
      /consent, which is not available on Android/u,
    );
  });
});

/** The refusal a journey file gets: the error itself, so a test can read its line and message. */
function refusalOf(file: string): FileError {
  try {
    loadScenarios(file);
  } catch (error) {
    if (error instanceof FileError) return error;
    throw error;
  }
  throw new Error("the journey file was accepted");
}

describe("a journey file that holds what only a template may hold", () => {
  const head = "version: 1\nscenarios:\n  - id: copied\n    title: Add a product\n";
  const steps = "    steps:\n      - open: /product/a\n        page: product\n";

  it("refuses slots on its own line, and says to run propose", () => {
    const file = write(scratch(), "meyar.scenarios.yaml", `${head}    slots: [product]\n${steps}`);
    const refusal = refusalOf(file);
    expect(refusal.line).toBe(5);
    expect(refusal.message).toMatch(
      /`slots` belongs to a rule pack's template, not to a project's journey\. Run meyar scenarios propose/u,
    );
  });

  it("names slots first when other unknown keys are present too", () => {
    const file = write(
      scratch(),
      "meyar.scenarios.yaml",
      `${head}    slots: [product]\n    script: 1\n${steps}`,
    );
    expect(refusalOf(file).message).toMatch(/`slots` belongs to a rule pack's template/u);
  });

  it("keeps the message of another unknown key", () => {
    const file = write(scratch(), "meyar.scenarios.yaml", `${head}    script: 1\n${steps}`);
    expect(refusalOf(file).message).not.toMatch(/slots/u);
  });

  it("refuses a title with one text per language, on its own line", () => {
    const file = write(
      scratch(),
      "meyar.scenarios.yaml",
      `version: 1\nscenarios:\n  - id: copied\n    title: { ar: عنوان, en: Title }\n${steps}`,
    );
    const refusal = refusalOf(file);
    expect(refusal.line).toBe(4);
    expect(refusal.message).toMatch(
      /A journey's title is one text\. A title per language belongs to a rule pack's template: run meyar scenarios propose/u,
    );
  });

  it("refuses a step that still holds a placeholder, on the line of the step", () => {
    const file = write(
      scratch(),
      "meyar.scenarios.yaml",
      `${head}    steps:\n      - open: "{product}"\n        page: product\n`,
    );
    const refusal = refusalOf(file);
    expect(refusal.line).toBe(6);
    expect(refusal.message).toMatch(/placeholder \{product\}/u);
    expect(refusal.message).toMatch(/Run meyar scenarios propose/u);
  });

  it("refuses the same placeholder in a web journey that names its platform", () => {
    const file = write(
      scratch(),
      "meyar.scenarios.yaml",
      `${head}    platform: web\n    steps:\n      - open: "{product}"\n        page: product\n`,
    );
    expect(refusalOf(file).message).toMatch(/placeholder \{product\}/u);
  });

  it("loads an open with a blank in an Android or an iOS journey, which the map fills at run time", () => {
    for (const platform of ["android", "ios"] as const) {
      const file = write(
        scratch(),
        "meyar.scenarios.yaml",
        `${head}    platform: ${platform}\n    steps:\n      - open: "{product}"\n        page: product\n`,
      );
      expect(loadScenarios(file, platform).map((s) => s.steps[0]?.target)).toEqual(["{product}"]);
    }
  });

  it("loads a web search for {x}, which is the developer's own text", () => {
    const file = write(
      scratch(),
      "meyar.scenarios.yaml",
      `${head}    steps:\n      - search: "{x}"\n        page: search\n`,
    );
    expect(loadScenarios(file)[0]?.steps[0]).toMatchObject({ verb: "search", target: "{x}" });
  });
});

describe("the language of a journey through approval", () => {
  const ARABIC = `version: 1
scenarios:
  - id: arabic-home
    title: Open the Arabic home page
    language: ar
    steps:
      - open: /ar
        page: home
`;

  it("keeps the language when an unapproved journey is stamped, and it stays approved", () => {
    const file = write(scratch(), "meyar.scenarios.yaml", ARABIC);
    writeApprovals(file, candidatesFor(loadScenarios(file), null), "2026-12-13");
    expect(loadScenarios(file).map((scenario) => scenario.language)).toEqual(["ar"]);
    expect(loadScenarios(file).map(approvalStatus)).toEqual(["approved"]);
  });

  it("keeps the language of a journey added from a proposal file, and it stays approved", () => {
    const proposed = write(scratch(), "meyar.scenarios.proposed.yaml", ARABIC);
    const target = path.join(scratch(), "meyar.scenarios.yaml");
    writeApprovals(target, candidatesFor([], loadScenarios(proposed)), "2026-12-13");
    expect(loadScenarios(target).map((scenario) => scenario.language)).toEqual(["ar"]);
    expect(loadScenarios(target).map(approvalStatus)).toEqual(["approved"]);
  });
});

describe("the language a developer sees before approving", () => {
  const ARABIC = `version: 1
scenarios:
  - id: arabic-home
    title: Open the Arabic home page
    language: ar
    steps:
      - open: /ar
        page: home
`;

  it("names the language in the status list and in status --json, only when the file has one", async () => {
    const file = write(scratch(), "meyar.scenarios.yaml", ARABIC);
    const text = await cli(["scenarios", "status", "--scenarios", file]);
    expect(text.out).toContain("arabic-home  open /ar [language: ar]");
    const json = await cli(["scenarios", "status", "--json", "--scenarios", file]);
    expect(JSON.parse(json.out)).toEqual([expect.objectContaining({ language: "ar" })]);
    const plain = write(
      scratch(),
      "meyar.scenarios.yaml",
      ARABIC.replace("    language: ar\n", ""),
    );
    const plainText = await cli(["scenarios", "status", "--scenarios", plain]);
    expect(plainText.out).not.toContain("[language");
    const plainJson = await cli(["scenarios", "status", "--json", "--scenarios", plain]);
    expect(JSON.parse(plainJson.out)[0]).not.toHaveProperty("language");
  });

  it("names the language in the question before a yes", async () => {
    const file = write(scratch(), "meyar.scenarios.yaml", ARABIC);
    const result = await cli(["scenarios", "approve", "--scenarios", file], ["no"]);
    expect(result.asked.join("")).toContain("arabic-home  open /ar [language: ar]? (yes/no)");
  });

  it("treats a proposal in another language as a different journey", () => {
    const existing = loadScenarios(write(scratch(), "a.yaml", ARABIC));
    const english = loadScenarios(
      write(scratch(), "b.yaml", ARABIC.replace("language: ar", "language: en")),
    );
    expect(candidatesFor(existing, english).map((candidate) => candidate.kind)).toEqual([
      "differs",
    ]);
  });
});
