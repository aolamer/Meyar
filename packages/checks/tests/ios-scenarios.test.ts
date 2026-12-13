import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type Io, type MainDeps, main } from "../src/cli/main.js";
import { loadMap } from "../src/map/load.js";
import { loadPack } from "../src/pack/load.js";
import { normalizeProfile } from "../src/profile.js";
import { approvalStatus, loadScenarios } from "../src/run/scenario.js";
import { proposeScenarios } from "../src/scenarios/propose.js";
import { FakeSim } from "./support/fake-sim.js";
import { IOS_FIXTURES, loadIosGraph } from "./support/ios-screens.js";

/**
 * The iOS side of the journeys: propose, approve and refuse. Every run here stops before the Simulator is touched, or
 * runs on the fake Simulator; no Mac is needed. The Android twins are in scenarios.test.ts and cli-android-tools.test.ts.
 */

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const FIXTURES = path.join(IOS_FIXTURES, "scenarios");
const MAP = path.join(FIXTURES, "meyar.map.json");
const MIXED = path.join(FIXTURES, "mixed.yaml");
const JOURNEY = path.join(IOS_FIXTURES, "journey");
const CONFIG = path.join(JOURNEY, "meyar.config.yaml");
const CLEAN = loadIosGraph(path.join(JOURNEY, "clean"));

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function scratch(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-ios-scn-"));
  created.push(dir);
  return dir;
}

/**
 * A copy of the Saudi pack with iOS switched on for one more template (a temporary stand-in, the pack itself is not
 * edited). `extra` adds that many iOS templates of one slot, for the cap of eight.
 */
function iosPack(extra = 0): string {
  const dir = path.join(scratch(), "pack");
  fs.cpSync(REAL_PACK, dir, { recursive: true });
  replaceIn(
    path.join(dir, "scenarios", "two-products-to-checkout.yaml"),
    "  countries: [SA]\n",
    "  countries: [SA]\n  platforms: [web, ios]\n",
  );
  for (let n = 1; n <= extra; n += 1) {
    fs.writeFileSync(
      path.join(dir, "scenarios", `ios-extra-${n}.yaml`),
      [
        `id: ios-extra-${n}`,
        "title: { ar: اختبار, en: Extra journey }",
        "applies_to:",
        "  countries: [SA]",
        "  platforms: [ios]",
        "slots: [product]",
        "steps:",
        '  - open: "{product}"',
        "    page: product",
        "  - checkout",
        "",
      ].join("\n"),
    );
  }
  return dir;
}

function replaceIn(file: string, from: string, to: string): void {
  const text = fs.readFileSync(file, "utf8");
  if (!text.includes(from)) throw new Error(`${from} is not in ${file}`);
  fs.writeFileSync(file, text.replace(from, to));
}

interface Outcome {
  readonly code: number;
  readonly out: string;
  readonly err: string;
  readonly sim: FakeSim;
  readonly connects: number;
}

/** One CLI call with a fresh fake Simulator behind the iOS sink; the host is macOS. */
async function cli(argv: string[], graph = CLEAN, answers: string[] = []): Promise<Outcome> {
  let out = "";
  let err = "";
  let connects = 0;
  const sim = new FakeSim(graph);
  const io: Io = {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
    ask: async () => answers.shift() ?? "",
  };
  const deps: MainDeps = {
    iosConnect: () => {
      connects += 1;
      return sim;
    },
    platform: "darwin",
  };
  const code = await main(argv, io, deps);
  return { code, out, err, sim, connects };
}

function proposeArgs(out: string, pack: string, scenarios: string): string[] {
  return [
    "scenarios",
    "propose",
    "--platform",
    "ios",
    "--config",
    CONFIG,
    "--map",
    MAP,
    "--pack",
    pack,
    "--scenarios",
    scenarios,
    "--out",
    out,
  ];
}

describe("meyar scenarios propose --platform ios", () => {
  it("proposes the templates that include ios, each as an iOS journey, and runs none", async () => {
    const dir = scratch();
    const out = path.join(dir, "proposed.yaml");
    const result = await cli(proposeArgs(out, REAL_PACK, path.join(dir, "meyar.scenarios.yaml")));
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    // Nothing is connected, nothing is pressed or launched.
    expect(result.connects).toBe(0);
    expect(result.sim.calls).toEqual([]);
    // The real pack has four templates that include ios; three fit this map (it has no category slot).
    const text = fs.readFileSync(out, "utf8");
    expect(text).toMatch(/platform: ios/u);
    expect(text).not.toMatch(/platform: android/u);
    expect(text).not.toMatch(/two-products-to-checkout|search-arabic-spelling/u);
    // The proposal loads as an iOS journey and not as a web one: the platform is written for every app.
    expect(loadScenarios(out, "ios").map((scenario) => scenario.id)).toEqual([
      "arabic-pages",
      "checkout-contact-forms",
      "product-to-checkout",
    ]);
    expect(loadScenarios(out, "web")).toEqual([]);
    expect(result.out).toMatch(/Wrote .*\. Nothing runs yet[\s\S]*--platform ios/u);
  });

  it("lists a template that fits iOS but lacks an ios slot, with the reason, and never proposes one without ios", () => {
    const templates = loadPack(iosPack()).templates;
    const profile = normalizeProfile({ countries: ["SA"], languages: ["ar"] });
    const { proposals, skipped } = proposeScenarios({
      templates,
      profile,
      platform: "ios",
      slots: loadMap(MAP).ios?.slots ?? {},
      existing: new Set(),
    });
    expect(proposals.map((proposal) => proposal.id).sort()).toEqual([
      "arabic-pages",
      "checkout-contact-forms",
      "product-to-checkout",
      "two-products-to-checkout",
    ]);
    expect(proposals.every((proposal) => proposal.platform === "ios")).toBe(true);
    // The one that fits but has no category in the iOS part of the map is listed with the reason.
    expect(skipped).toEqual([
      { id: "sort-by-price", why: "needs slots.category in the store map" },
    ]);
    // The web and Android template that does not include ios is neither proposed nor listed.
    const ids = [...proposals.map((p) => p.id), ...skipped.map((s) => s.id)];
    expect(ids).not.toContain("search-arabic-spelling");
  });

  it("proposes at most eight iOS journeys at once, and names the ones held back", async () => {
    const dir = scratch();
    const out = path.join(dir, "proposed.yaml");
    const result = await cli(proposeArgs(out, iosPack(9), path.join(dir, "meyar.scenarios.yaml")));
    expect(result.code).toBe(0);
    expect(result.connects).toBe(0);
    expect(loadScenarios(out, "ios")).toHaveLength(8);
    expect(result.out).toMatch(/skipped {2}ios-extra-9: more than 8 proposals at once/u);
  });

  it("does not propose an id already in the scenarios file, on any platform", async () => {
    const dir = scratch();
    const scenarios = path.join(dir, "meyar.scenarios.yaml");
    fs.copyFileSync(MIXED, scenarios);
    const out = path.join(dir, "proposed.yaml");
    const result = await cli(proposeArgs(out, REAL_PACK, scenarios));
    expect(result.code).toBe(0);
    // The file has none of the pack's ids yet, so the iOS ones are proposed; web-one and app-one are other platforms' ids.
    expect(loadScenarios(out, "ios").map((scenario) => scenario.id)).toEqual([
      "arabic-pages",
      "checkout-contact-forms",
      "product-to-checkout",
    ]);
  });
});

describe("meyar scenarios approve --platform ios", () => {
  it("approves the named iOS journey and changes no other platform's journey, byte for byte", async () => {
    const dir = scratch();
    const file = path.join(dir, "meyar.scenarios.yaml");
    fs.copyFileSync(MIXED, file);
    const before = fs.readFileSync(file, "utf8");
    const result = await cli([
      "scenarios",
      "approve",
      "ios-one",
      "--platform",
      "ios",
      "--scenarios",
      file,
    ]);
    expect(result).toMatchObject({ code: 0, err: "" });
    // The journey's steps are shown before the approval is written (spec 010, FR-070), and only the named one's.
    expect(result.out).toMatch(/^ios-one {2}open /u);
    expect(result.out).not.toContain("note: page");
    expect(result.out).not.toMatch(/^ios-two/mu);
    expect(result.out.endsWith("\nApproved: ios-one\nNot approved: ios-two (not named)\n")).toBe(
      true,
    );
    const after = fs.readFileSync(file, "utf8");
    expect(after).not.toBe(before);
    // The web journey and the Android journey are the same text as before.
    const blockOf = (text: string, from: string, to: string | null): string =>
      text.slice(text.indexOf(from), to === null ? undefined : text.indexOf(to));
    expect(blockOf(after, "  - id: web-one", "  - id: app-one")).toBe(
      blockOf(before, "  - id: web-one", "  - id: app-one"),
    );
    expect(blockOf(after, "  - id: app-one", "  - id: ios-one")).toBe(
      blockOf(before, "  - id: app-one", "  - id: ios-one"),
    );
    // The other iOS journey was not named, so it is still waiting and its text is unchanged.
    expect(blockOf(after, "  - id: ios-two", null)).toBe(blockOf(before, "  - id: ios-two", null));
    expect(loadScenarios(file, "ios").map(approvalStatus)).toEqual(["approved", "unapproved"]);
    expect(loadScenarios(file, "web").map(approvalStatus)).toEqual(["unapproved"]);
    expect(loadScenarios(file, "android").map(approvalStatus)).toEqual(["unapproved"]);
  });

  it("status for iOS lists the iOS journeys only, and the web status none of them", async () => {
    const dir = scratch();
    const file = path.join(dir, "meyar.scenarios.yaml");
    fs.copyFileSync(MIXED, file);
    const ios = await cli(["scenarios", "status", "--platform", "ios", "--scenarios", file]);
    expect(ios.code).toBe(0);
    expect(ios.out).toMatch(/NOT APPROVED\s+ios-one/u);
    expect(ios.out).toMatch(/NOT APPROVED\s+ios-two/u);
    expect(ios.out).not.toMatch(/web-one|app-one/u);
    expect(ios.out).toMatch(/meyar scenarios approve <id> --platform ios/u);
    const web = await cli(["scenarios", "status", "--scenarios", file]);
    expect(web.out).toMatch(/web-one/u);
    expect(web.out).not.toMatch(/ios-one|ios-two|app-one/u);
  });
});

describe("meyar run --platform ios: the journeys that may run", () => {
  /** The iOS journey of the journey fixture, as committed, with its approval; its first open step is `link`. */
  const committed = fs.readFileSync(path.join(JOURNEY, "meyar.scenarios.yaml"), "utf8");
  const LINK = "meyardemo://product/dates-sukkari";

  function configAndMap(dir: string): { config: string; map: string } {
    fs.copyFileSync(CONFIG, path.join(dir, "meyar.config.yaml"));
    fs.copyFileSync(path.join(JOURNEY, "meyar.map.json"), path.join(dir, "meyar.map.json"));
    return {
      config: path.join(dir, "meyar.config.yaml"),
      map: path.join(dir, "meyar.map.json"),
    };
  }

  function runArgs(dir: string, scenarios: string): string[] {
    const { config, map } = configAndMap(dir);
    return [
      "run",
      "--platform",
      "ios",
      "--config",
      config,
      "--map",
      map,
      "--scenarios",
      scenarios,
      "--all",
      "--no-report",
    ];
  }

  /** The run first says in one line what it checks; the rest is what these tests are about. */
  function withoutChoiceLine(err: string): string {
    const line = /^Checking everything, chosen by [^\n]*\n/u;
    expect(err).toMatch(line);
    return err.replace(line, "");
  }

  it("refuses an approved journey that was edited, naming it, before the Simulator is touched", async () => {
    const dir = scratch();
    const scenarios = path.join(dir, "meyar.scenarios.yaml");
    // The first open step is changed; the approval stamp is the committed one, so the fingerprint no longer matches.
    fs.writeFileSync(scenarios, committed.replace(LINK, "meyardemo://product/EVIL"));
    const result = await cli(runArgs(dir, scenarios));
    expect(result.code).toBe(2);
    expect(result.out).toBe("");
    expect(withoutChoiceLine(result.err)).toBe(
      "Journey product-to-checkout was changed after it was approved. Run: meyar scenarios approve product-to-checkout --platform ios\n",
    );
    expect(result.sim.calls).toEqual([]);
    expect(result.sim.count("launchApp")).toBe(0);
    expect(result.sim.count("helperStart")).toBe(0);
  });

  it("refuses an iOS journey that was never approved, naming it, with the Simulator untouched", async () => {
    const dir = scratch();
    const scenarios = path.join(dir, "meyar.scenarios.yaml");
    fs.writeFileSync(
      scenarios,
      [
        "version: 1",
        "scenarios:",
        "  - id: product-to-checkout",
        "    title: Product to checkout",
        "    platform: ios",
        "    steps:",
        `      - open: "${LINK}"`,
        "        page: product",
        "      - add_to_cart: true",
        "        page: cart",
        "      - checkout",
        "",
      ].join("\n"),
    );
    const result = await cli(runArgs(dir, scenarios));
    expect(result.code).toBe(2);
    expect(withoutChoiceLine(result.err)).toBe(
      "Journey product-to-checkout is not approved. Run: meyar scenarios approve product-to-checkout --platform ios\n",
    );
    expect(result.sim.calls).toEqual([]);
    expect(result.sim.count("launchApp")).toBe(0);
    expect(result.sim.count("helperStart")).toBe(0);
  });

  it("in a mixed file runs only the iOS journey, and leaves the other platforms' journeys as they were", async () => {
    const dir = scratch();
    const scenarios = path.join(dir, "meyar.scenarios.yaml");
    // Without ios-two, which is not approved and would be refused: the run is about the approved iOS journey.
    const mixed = fs.readFileSync(MIXED, "utf8");
    fs.writeFileSync(scenarios, mixed.slice(0, mixed.indexOf("  - id: ios-two")));
    const approved = await cli([
      "scenarios",
      "approve",
      "ios-one",
      "--platform",
      "ios",
      "--scenarios",
      scenarios,
    ]);
    expect(approved.code).toBe(0);
    const beforeRun = fs.readFileSync(scenarios, "utf8");
    const result = await cli(runArgs(dir, scenarios), loadIosGraph(path.join(JOURNEY, "clean")));
    // This fixture's map lacks two elements, and the run says so; only the iOS journey may be named.
    const said = withoutChoiceLine(result.err)
      .split("\n")
      .filter((line) => line !== "");
    expect(said.filter((line) => !line.startsWith("journey ios-one, step "))).toEqual([]);
    // The only link the Simulator is asked to open is the iOS journey's; the web and Android paths never reach it.
    const links = result.sim.calls
      .filter((call) => call.operation === "openLink")
      .map((call) => call.args[0]);
    expect(links).toContain(LINK);
    expect(links.every((link) => link === LINK)).toBe(true);
    // A run writes no scenario file: the mixed file is byte for byte what the approval left.
    expect(fs.readFileSync(scenarios, "utf8")).toBe(beforeRun);
    expect(loadScenarios(scenarios, "web").map(approvalStatus)).toEqual(["unapproved"]);
    expect(loadScenarios(scenarios, "android").map(approvalStatus)).toEqual(["unapproved"]);
  }, 60_000);
});
