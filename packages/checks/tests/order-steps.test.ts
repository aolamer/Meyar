import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { parseCommand } from "../src/cli/args.js";
import { chooseForRun } from "../src/cli/choice.js";
import type { Io } from "../src/cli/io.js";
import { main } from "../src/cli/main.js";
import { FileError } from "../src/files.js";
import { loadPack } from "../src/pack/load.js";
import { normalizeProfile } from "../src/profile.js";
import type { ChoiceInput } from "../src/run/choice.js";
import { runChecksWithSignals } from "../src/run/run.js";
import { type RunnerInput, runScenario } from "../src/run/runner.js";
import {
  approvalStatus,
  hasOrderSteps,
  isRunnable,
  journeyText,
  ORDER_REFUSAL,
  orderRefusal,
  orderSteps,
  parseScenarios,
  type Scenario,
  scenarioHash,
} from "../src/run/scenario.js";
import { checkAndroidMap, checkMap, inspectStore } from "../src/run/tools.js";
import { RunError } from "../src/scan/errors.js";
import { loadTemplates } from "../src/scenarios/template.js";

/**
 * The order steps of a journey (spec 010, contracts/orders.md, FR-084, O-S1): what the file accepts, the rules a
 * journey with one keeps, the approval fingerprint, and the refusal every other command gives before a browser starts.
 */

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A journey file's text: one journey with the steps given, in the file's own YAML. */
function journeyFile(steps: string, extra = ""): string {
  return `version: 1\nscenarios:\n  - id: buy\n    title: Buy\n${extra}    steps:\n${steps}\n`;
}

const GOOD_STEPS = `      - sign_in: test_account
      - open: /
        page: home
      - add_to_cart: true
        page: product
      - checkout: true
        page: checkout
      - place_order: card`;

function parse(text: string, platform: "web" | "android" | "ios" = "web") {
  return parseScenarios("meyar.scenarios.yaml", text, platform, true);
}

function lineOf(text: string): number {
  try {
    parse(text);
  } catch (error) {
    if (error instanceof FileError) return error.line;
    throw error;
  }
  throw new Error("the journey was accepted, but a refusal was expected");
}

describe("the order steps of a journey file", () => {
  it("reads sign_in and place_order, in the order the file gives them", () => {
    const [journey] = parse(journeyFile(GOOD_STEPS));
    expect(journey?.steps.map((step) => step.verb)).toEqual([
      "sign_in",
      "open",
      "add_to_cart",
      "checkout",
      "place_order",
    ]);
    expect(journey?.steps[4]?.target).toBe("card");
    expect(journeyText(journey?.steps ?? [])).toContain("sign in with the test account");
    expect(journeyText(journey?.steps ?? [])).toContain("place an order with card");
  });

  it("reads place_order with method and expect declined, and says the payment should be refused", () => {
    const steps = GOOD_STEPS.replace(
      "      - place_order: card",
      "      - place_order:\n          method: card\n          expect: declined",
    );
    const [journey] = parse(journeyFile(steps));
    expect(journey?.steps[4]).toMatchObject({
      verb: "place_order",
      target: "card",
      expect: "declined",
    });
    expect(journeyText(journey?.steps ?? [])).toContain("expecting the payment to be declined");
  });

  it("refuses a sign_in with any value but test_account", () => {
    expect(() => parse(journeyFile(GOOD_STEPS.replace("test_account", "owner")))).toThrow(
      FileError,
    );
  });

  it("refuses an expect other than declined", () => {
    const steps = GOOD_STEPS.replace(
      "      - place_order: card",
      "      - place_order:\n          method: card\n          expect: accepted",
    );
    expect(() => parse(journeyFile(steps))).toThrow(FileError);
  });

  it("refuses a method name that is not a payment method's name, such as a card number", () => {
    const steps = GOOD_STEPS.replace("place_order: card", "place_order: 4111-1111");
    expect(() => parse(journeyFile(steps))).toThrow(FileError);
  });

  it("refuses place_order before the last step, on its own line", () => {
    const steps = `      - open: /
        page: home
      - checkout: true
        page: checkout
      - place_order: card
      - open: /
        page: home`;
    expect(() => parse(journeyFile(steps))).toThrow(/place_order is the last step/u);
    expect(lineOf(journeyFile(steps))).toBe(10);
  });

  it("refuses a second place_order in one journey", () => {
    const steps = `${GOOD_STEPS}\n      - place_order: card`;
    expect(() => parse(journeyFile(steps))).toThrow(/at most one order/u);
  });

  it("refuses place_order without a checkout step before it", () => {
    const steps = `      - open: /
        page: home
      - place_order: card`;
    expect(() => parse(journeyFile(steps))).toThrow(/needs a checkout step before it/u);
  });

  it("refuses a second sign_in", () => {
    const steps = `      - sign_in: test_account\n${GOOD_STEPS}`;
    expect(() => parse(journeyFile(steps))).toThrow(/signs in once/u);
  });

  it("refuses a sign_in after the checkout", () => {
    const steps = `      - checkout: true
        page: checkout
      - sign_in: test_account
      - place_order: card`;
    expect(() => parse(journeyFile(steps))).toThrow(/comes before checkout/u);
  });

  it("refuses an order step in an Android or an iOS journey, on the step's line", () => {
    const text = journeyFile(GOOD_STEPS, "    platform: android\n");
    expect(() => parse(text, "android")).toThrow(/runs on the web only/u);
    expect(() => parse(text, "android")).toThrow(FileError);
  });
});

describe("the approval of a journey with an order step", () => {
  const journey = (steps: string): Scenario => parse(journeyFile(steps))[0] as Scenario;

  it("covers the step, its method and its expect: a change makes the approval stale", () => {
    const plain = journey(GOOD_STEPS);
    const hash = scenarioHash(plain.id, plain.steps, plain.platform, plain.language ?? null);
    const approved: Scenario = { ...plain, approval: { on: "2026-12-01", hash } };
    expect(approvalStatus(approved)).toBe("approved");
    const otherMethod = journey(GOOD_STEPS.replace("place_order: card", "place_order: wallet"));
    expect(scenarioHash(otherMethod.id, otherMethod.steps)).not.toBe(hash);
    const declined = journey(
      GOOD_STEPS.replace(
        "      - place_order: card",
        "      - place_order:\n          method: card\n          expect: declined",
      ),
    );
    expect(scenarioHash(declined.id, declined.steps)).not.toBe(hash);
    expect({ ...approved, steps: declined.steps }).toMatchObject({ approval: { hash } });
    expect(approvalStatus({ ...approved, steps: declined.steps })).toBe("changed");
  });

  it("leaves the fingerprint of a journey without order steps as it was", () => {
    const plain = parse(
      journeyFile(
        "      - open: /\n        page: home\n      - checkout: true\n        page: checkout",
      ),
    )[0] as Scenario;
    const hash = scenarioHash(plain.id, [
      { verb: "open", target: "/", page: "home", variant: null },
      { verb: "checkout", target: null, page: "checkout", variant: null },
    ]);
    expect(scenarioHash(plain.id, plain.steps)).toBe(hash);
  });
});

describe("which journeys have an order step, and the refusal they get", () => {
  const plain = parse(journeyFile("      - open: /\n        page: home"))[0] as Scenario;
  const ordered = parse(journeyFile(GOOD_STEPS))[0] as Scenario;

  it("lists every order step with its journey and its 1-based step number", () => {
    expect(orderSteps([plain, ordered])).toEqual([
      { id: "buy", step: 1, verb: "sign_in" },
      { id: "buy", step: 5, verb: "place_order" },
    ]);
  });

  it("a journey with an order step is not runnable, and the others are", () => {
    expect(hasOrderSteps(ordered)).toBe(true);
    expect(isRunnable(ordered)).toBe(false);
    expect(isRunnable(plain)).toBe(true);
  });

  it("the refusal names the journey, its step and the one command that places an order", () => {
    const [first] = orderSteps([ordered]);
    expect(first).toBeDefined();
    const text = orderRefusal(first as NonNullable<typeof first>);
    expect(text).toContain("buy");
    expect(text).toContain("step 1");
    expect(text).toContain(ORDER_REFUSAL);
    expect(ORDER_REFUSAL).toBe("only meyar orders run places an order");
  });
});

describe("the choice of a run with an order step", () => {
  const pack = loadPack(REAL_PACK);
  const profile = normalizeProfile({ countries: ["SA"] });
  const plain = parse(journeyFile("      - open: /\n        page: home"))[0] as Scenario;
  const ordered = { ...(parse(journeyFile(GOOD_STEPS))[0] as Scenario), id: "order-buy" };
  const input: ChoiceInput = {
    pack,
    profile,
    map: { version: 1, elements: {} },
    scenarios: [plain, ordered],
    plan: null,
  };
  const io = (): Io & { errs: string[] } => {
    const errs: string[] = [];
    return { out: () => {}, err: (text) => errs.push(text), errs };
  };

  it("refuses a journey the developer named, before any browser starts, with exit 2 and the journey's name", async () => {
    const parsed = parseCommand(["run", "--scenario", "order-buy"]);
    if (parsed.command !== "run") throw new Error("the run command was not parsed");
    const out = io();
    const error = await chooseForRun(parsed.args, input, undefined, null, out, {
      interactive: false,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(RunError);
    expect((error as RunError).message).toContain("order-buy");
    expect((error as RunError).message).toContain(ORDER_REFUSAL);
  });

  it("leaves a journey with an order step out of an --all run, with one line that says why", async () => {
    const parsed = parseCommand(["run", "--all"]);
    if (parsed.command !== "run") throw new Error("the run command was not parsed");
    const out = io();
    const chosen = await chooseForRun(parsed.args, input, undefined, null, out, {
      interactive: false,
    });
    expect("resolved" in chosen).toBe(true);
    if (!("resolved" in chosen)) return;
    expect(chosen.resolved.walk.map((scenario) => scenario.id)).toEqual(["buy"]);
    expect(out.errs.join("")).toContain("order-buy is left out");
    expect(out.errs.join("")).not.toContain("Name it");
    expect(out.errs.join("")).toContain(ORDER_REFUSAL);
  });
});

/** The project of a developer who approved an order journey, and a store that counts what reaches it. */
describe("no command but orders run takes the step: the store sees no request (O-S1)", () => {
  let store = "";
  let seen = 0;
  const server = http.createServer((_req, res) => {
    seen += 1;
    res.setHeader("content-type", "text/html");
    res.end("<!doctype html><title>Shop</title><h1>Shop</h1>");
  });
  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    store = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  const ordered = parse(journeyFile(GOOD_STEPS))[0] as Scenario;
  const approvedText = journeyFile(
    GOOD_STEPS,
    `    approved:\n      on: "2026-12-01"\n      hash: ${scenarioHash(ordered.id, ordered.steps, "web")}\n`,
  );

  function project(files: Record<string, string> = {}): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-order-steps-"));
    created.push(dir);
    const all = {
      "meyar.config.yaml": `version: 1\nmode: builder\ncountries: [SA]\nstage: pre_launch\ntarget:\n  url: ${store}\n`,
      "meyar.map.json": '{"version":1,"elements":{}}',
      "meyar.scenarios.yaml": approvedText,
      ...files,
    };
    for (const [name, text] of Object.entries(all)) fs.writeFileSync(path.join(dir, name), text);
    return dir;
  }

  async function cli(dir: string, args: string[]) {
    let out = "";
    let err = "";
    const before = process.cwd();
    process.chdir(dir);
    try {
      const code = await main(args, {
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

  it.each([
    ["run", () => ["run", store, "--scenario", "buy", "--no-sandbox"]],
    ["inspect", () => ["inspect", store, "--pack", REAL_PACK, "--scenario", "buy", "--no-sandbox"]],
  ])("%s refuses the journey the developer named, with exit 2", async (_name, args) => {
    seen = 0;
    const result = await cli(project(), args());
    expect(result.err).toContain(ORDER_REFUSAL);
    expect(result.err).toContain("buy");
    expect(result.code).toBe(2);
    expect(seen).toBe(0);
  });

  it("map check leaves the journey out, says why, and opens nothing for it", async () => {
    seen = 0;
    const result = await cli(project(), [
      "map",
      "check",
      store,
      "--pack",
      REAL_PACK,
      "--no-sandbox",
    ]);
    expect(result.err).toContain("buy is left out");
    expect(result.err).toContain(ORDER_REFUSAL);
    expect(seen).toBe(0);
  });

  it("the functions behind the commands refuse it as well, whoever calls them", async () => {
    seen = 0;
    const pack = loadPack(REAL_PACK);
    const map = { version: 1 as const, elements: {} };
    const common = { storeUrl: store, version: "0.0.0", sandbox: false };
    const journey = { ...ordered, approval: { on: "2026-12-01", hash: "unused" } };
    const outDir = project();
    const calls: Promise<unknown>[] = [
      inspectStore({ ...common, journey: { scenario: journey, pack, map } }),
      checkMap({ ...common, pack, map, scenarios: [journey], outDir }),
      checkAndroidMap({ android: {} as never, pack, map, scenarios: [journey], outDir }),
      runChecksWithSignals({
        ...common,
        pack,
        map,
        profile: normalizeProfile({ countries: ["SA"] }),
        scenarios: [journey],
        outDir,
      } as unknown as Parameters<typeof runChecksWithSignals>[0]),
      // The type refuses it too: this is what a caller in plain JavaScript meets.
      runScenario({ scenario: journey, surface: {} } as unknown as RunnerInput),
    ];
    for (const call of calls) await expect(call).rejects.toThrow(ORDER_REFUSAL);
    expect(seen).toBe(0);
  });

  const ORDERS = `orders:
  sandbox:
    address: https://uat.example.com
    methods: [card]
`;
  const config = (orders: string) =>
    `version: 1\nmode: builder\ncountries: [SA]\nstage: pre_launch\n${orders}`;

  it("a draft that orders is refused with its line until the profile has an orders block", async () => {
    const steps = GOOD_STEPS.replace("      - add_to_cart: true\n        page: product\n", "");
    const draft = journeyFile(`      - open: /login\n        page: sign_in\n${steps}`);
    const files = { "meyar.scenarios.yaml": "version: 1\nscenarios: []\n", "draft.yaml": draft };
    const args = ["scenarios", "propose", "--from", "draft.yaml"];
    const without = project({ ...files, "meyar.config.yaml": config("") });
    const refused = await cli(without, args);
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("draft.yaml:8: ");
    expect(refused.err).toContain("Add an orders block first");
    expect(fs.existsSync(path.join(without, "meyar.scenarios.proposed.yaml"))).toBe(false);

    const withBlock = project({ ...files, "meyar.config.yaml": config(ORDERS) });
    const taken = await cli(withBlock, args);
    expect(taken.err).toBe("");
    expect(taken.code).toBe(0);
    const proposed = fs.readFileSync(path.join(withBlock, "meyar.scenarios.proposed.yaml"), "utf8");
    expect(parse(proposed)[0]?.steps.map((step) => step.verb)).toContain("place_order");
  });

  it("a draft keeps the rules of the journey file, with the line of the step", async () => {
    const draft = journeyFile("      - place_order: card\n      - open: /\n        page: home");
    const dir = project({ "draft.yaml": draft, "meyar.config.yaml": config(ORDERS) });
    const result = await cli(dir, ["scenarios", "propose", "--from", "draft.yaml"]);
    expect(result.code).toBe(2);
    expect(result.err).toMatch(/draft\.yaml:6: place_order is the last step/u);
  });

  it("the approval says in words that it signs in and orders, where, and that a live order is real", async () => {
    const live = `  live:
    address: https://shop.example.com
    handover: [card]
    automatic: []
`;
    const scenarios = { "meyar.scenarios.yaml": journeyFile(GOOD_STEPS) };
    const args = ["scenarios", "approve", "--yes"];
    const both = project({ ...scenarios, "meyar.config.yaml": config(ORDERS + live) });
    const approved = await cli(both, args);
    expect(approved.err).toBe("");
    expect(approved.out).toContain("SIGNS IN with the test account");
    expect(approved.out).toContain("PLACES AN ORDER with card.");
    expect(approved.out).toContain("https://uat.example.com/, a test store");
    expect(approved.out).toContain("https://shop.example.com/. That order is REAL.");
    const none = project({ ...scenarios, "meyar.config.yaml": config("") });
    expect((await cli(none, args)).out).toContain("The profile has no orders block yet");
  });

  it("a journey without an order step says nothing of orders at its approval", async () => {
    const plain = journeyFile("      - open: /\n        page: home");
    const dir = project({ "meyar.scenarios.yaml": plain, "meyar.config.yaml": config(ORDERS) });
    const result = await cli(dir, ["scenarios", "approve", "--yes"]);
    expect(result.code).toBe(0);
    expect(result.out).not.toMatch(/order/iu);
  });

  it("a pack's template cannot hold an order step", () => {
    const dir = project();
    fs.mkdirSync(path.join(dir, "scenarios"));
    fs.writeFileSync(
      path.join(dir, "scenarios", "buy.yaml"),
      "id: buy\ntitle: { ar: شراء, en: Buy }\nsteps:\n  - checkout: true\n    page: checkout\n  - place_order: card\n",
    );
    expect(() => loadTemplates(dir)).toThrow(FileError);
  });
});
