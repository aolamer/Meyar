import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig, unconfirmedOf } from "../src/config/load.js";
import { loadMap } from "../src/map/load.js";
import {
  approvalStatus,
  loadScenarios,
  parseScenarios,
  type Scenario,
  scenarioHash,
} from "../src/run/scenario.js";

/**
 * The files of release 0.3.3, copied as text into fixtures/files-0-3-3 (CI clones shallowly, so the
 * test cannot read git). The hard-coded hashes were computed with the code as it was before the
 * optional fields were added.
 */
const FIXTURES = path.resolve(import.meta.dirname, "fixtures/files-0-3-3");
const WEB_HASH = "sha256:b87c5a91861f473401f7c3d46a46aa866f5e05f701d660f3449688446c7754fd";
const APP_HASH = "sha256:14975fe664437f52a65eb1428b9eee743df00890186ab17619c3e6167963cf55";

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function scratchFile(name: string, text: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "files-0-3-3-"));
  created.push(dir);
  const file = path.join(dir, name);
  fs.writeFileSync(file, text);
  return file;
}

function journey(scenarios: readonly Scenario[], id: string): Scenario {
  const found = scenarios.find((scenario) => scenario.id === id);
  if (found === undefined) throw new Error(`journey ${id} is missing from the fixture`);
  return found;
}

const SCENARIOS_WEB = path.join(FIXTURES, "demo-store.scenarios.yaml");
const SCENARIOS_APP = path.join(FIXTURES, "demo-app.scenarios.yaml");

describe("the files of release 0.3.3 still load", () => {
  it("loads the demo store config, scenarios and map", () => {
    expect(loadConfig(path.join(FIXTURES, "demo-store.config.yaml")).mode).toBe("builder");
    expect(loadScenarios(SCENARIOS_WEB, "web")).toHaveLength(1);
    expect(Object.keys(loadMap(path.join(FIXTURES, "demo-store.map.json")).elements)).toHaveLength(
      24,
    );
  });

  it("loads the demo app config and its android journeys", () => {
    expect(loadConfig(path.join(FIXTURES, "demo-app.config.yaml")).mode).toBe("builder");
    expect(loadScenarios(SCENARIOS_APP, "android")).toHaveLength(4);
  });

  it("keeps every approval approved, and the hashes unchanged", () => {
    const web = loadScenarios(SCENARIOS_WEB, "web");
    const app = loadScenarios(SCENARIOS_APP, "android");
    for (const scenario of [...web, ...app]) {
      expect(approvalStatus(scenario)).toBe("approved");
    }
    expect(
      scenarioHash("product-to-checkout", journey(web, "product-to-checkout").steps, "web"),
    ).toBe(WEB_HASH);
    expect(
      scenarioHash(
        "checkout-contact-forms",
        journey(app, "checkout-contact-forms").steps,
        "android",
      ),
    ).toBe(APP_HASH);
  });

  it("gives a journey without a language null", () => {
    for (const scenario of loadScenarios(SCENARIOS_WEB, "web")) {
      expect(scenario.language).toBeNull();
    }
  });
});

describe("the language of a journey", () => {
  it("makes an approved journey changed when a language is added", () => {
    const text = fs.readFileSync(SCENARIOS_WEB, "utf8");
    const withLanguage = text.replace(
      "    from: product-to-checkout\n",
      "    from: product-to-checkout\n    language: ar\n",
    );
    expect(withLanguage).not.toBe(text);
    const [scenario] = parseScenarios("demo-store.scenarios.yaml", withLanguage, "web");
    expect(scenario?.language).toBe("ar");
    expect(approvalStatus(scenario as Scenario)).toBe("changed");
  });

  it("gives two languages two different hashes, both different from no language", () => {
    const steps = journey(loadScenarios(SCENARIOS_APP, "android"), "product-to-checkout").steps;
    const none = scenarioHash("x", steps, "android");
    const arabic = scenarioHash("x", steps, "android", "ar");
    const english = scenarioHash("x", steps, "android", "en");
    expect(arabic).not.toBe(english);
    expect(arabic).not.toBe(none);
    expect(english).not.toBe(none);
  });

  it("refuses a code that is not two lower-case letters, naming the field", () => {
    const text = fs.readFileSync(SCENARIOS_WEB, "utf8");
    const bad = text.replace(
      "    from: product-to-checkout\n",
      "    from: product-to-checkout\n    language: Arabic\n",
    );
    expect(() => parseScenarios("demo-store.scenarios.yaml", bad, "web")).toThrow(/language/u);
  });
});

describe("the unconfirmed list of the config", () => {
  it("is empty when the config has none", () => {
    const config = loadConfig(path.join(FIXTURES, "demo-store.config.yaml"));
    expect(unconfirmedOf(config)).toEqual([]);
  });

  it("gives the listed names", () => {
    const file = scratchFile(
      "meyar.config.yaml",
      "version: 1\nmode: builder\ncountries: [SA]\nunconfirmed: [stage, vat_registered]\n",
    );
    expect(unconfirmedOf(loadConfig(file))).toEqual(["stage", "vat_registered"]);
  });

  it("refuses a name that cannot be unconfirmed, naming the field", () => {
    const file = scratchFile(
      "meyar.config.yaml",
      "version: 1\nmode: builder\ncountries: [SA]\nunconfirmed: [colour]\n",
    );
    expect(() => loadConfig(file)).toThrow(/unconfirmed/u);
  });

  it("refuses a name given twice, naming the field", () => {
    const file = scratchFile(
      "meyar.config.yaml",
      "version: 1\nmode: builder\ncountries: [SA]\nunconfirmed: [stage, stage]\n",
    );
    expect(() => loadConfig(file)).toThrow(/unconfirmed/u);
  });
});

describe("the accepted record of the map", () => {
  const MAP = JSON.parse(
    fs.readFileSync(path.join(FIXTURES, "demo-store.map.json"), "utf8"),
  ) as Record<string, unknown>;
  const GOOD = {
    on: "2026-12-12",
    how: "chat",
    hash: `sha256:${"a".repeat(64)}`,
  };

  it("is absent in a map of 0.3.3", () => {
    expect(MAP.accepted).toBeUndefined();
  });

  it("accepts a well-formed record", () => {
    const file = scratchFile("meyar.map.json", JSON.stringify({ ...MAP, accepted: GOOD }));
    expect(loadMap(file).elements).toBeDefined();
  });

  it("refuses a wrong date, naming the field", () => {
    const file = scratchFile(
      "meyar.map.json",
      JSON.stringify({ ...MAP, accepted: { ...GOOD, on: "12 Dec" } }),
    );
    expect(() => loadMap(file)).toThrow(/accepted/u);
  });

  it("refuses a hash that is not sha256 with 64 hex digits, naming the field", () => {
    const file = scratchFile(
      "meyar.map.json",
      JSON.stringify({ ...MAP, accepted: { ...GOOD, hash: "sha256:abc" } }),
    );
    expect(() => loadMap(file)).toThrow(/accepted/u);
  });

  it("refuses an unknown key, naming the field", () => {
    const file = scratchFile(
      "meyar.map.json",
      JSON.stringify({ ...MAP, accepted: { ...GOOD, by: "amer" } }),
    );
    expect(() => loadMap(file)).toThrow(/accepted/u);
  });
});
