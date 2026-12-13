import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import { loadConfig } from "../src/config/load.js";
import { parseEntry } from "../src/entry/load.js";
import { loadMap } from "../src/map/load.js";
import { loadPack } from "../src/pack/load.js";
import { withProjectRules } from "../src/pack/overlay.js";
import { parsePersonas } from "../src/personas/load.js";
import { parseScenarios } from "../src/run/scenario.js";
import { parsePicks } from "../src/setup/picks.js";
import { mapPagesOf, parseTrackingPlan, validatePlan } from "../src/signals/plan.js";

/**
 * Spec 010, FR-044: every YAML and JSON example a reader may copy loads against the shipped pack. In 0.3.2 the tracking
 * example named an element that the pack did not have. An example of a kind this file does not know fails too.
 */
const ROOT = path.resolve(import.meta.dirname, "../../..");
const PACK_DIR = path.join(ROOT, "packs", "sa-commerce");
const DEMO_MAP = path.join(ROOT, "fixtures", "demo-store", "meyar.map.json");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-docs-examples-"));
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));

interface Example {
  readonly at: string;
  readonly language: "yaml" | "json";
  readonly text: string;
}

function documents(): string[] {
  const all = ["docs", "plugins/meyar", "agents"].flatMap((folder) =>
    fs
      .readdirSync(path.join(ROOT, folder), { recursive: true, encoding: "utf8" })
      .map((name) => path.posix.join(folder, name.split(path.sep).join("/"))),
  );
  // docs/pivot is the record of past decisions: its drafts are not for copying.
  const guides = all.filter((name) => name.endsWith(".md") && !name.startsWith("docs/pivot/"));
  return ["README.md", ...guides.sort()];
}

function examplesOf(file: string): Example[] {
  const text = fs.readFileSync(path.join(ROOT, file), "utf8").replaceAll("\r\n", "\n");
  return [...text.matchAll(/^( *)```(yaml|yml|json)\n([\s\S]*?)^ *```$/gmu)].map((found) => ({
    at: `${file}:${text.slice(0, found.index).split("\n").length}`,
    language: found[2] === "json" ? "json" : "yaml",
    text: (found[3] ?? "").replaceAll(new RegExp(`^${found[1] ?? ""}`, "gmu"), ""),
  }));
}

function write(name: string, text: string): string {
  const file = path.join(fs.mkdtempSync(path.join(scratch, "one-")), name);
  fs.writeFileSync(file, text);
  return file;
}

/** The example inside a copy of the shipped pack, whose elements a rule and a journey need. */
function packWith(change: (dir: string) => void): void {
  const dir = path.join(fs.mkdtempSync(path.join(scratch, "pack-")), "sa-commerce");
  fs.cpSync(PACK_DIR, dir, { recursive: true });
  change(dir);
  loadPack(dir);
}

function checkMap(value: Record<string, unknown>): void {
  const pack = loadPack(PACK_DIR);
  const map = loadMap(write("meyar.map.json", JSON.stringify(value)));
  const named = [map.elements, map.android?.elements ?? {}, map.ios?.elements ?? {}];
  for (const element of named.flatMap((part) => Object.keys(part))) {
    expect([...pack.elements.keys()], "an element of the shipped pack").toContain(element);
  }
}

const EMPTY_MAP = { version: 1, store: "example", slots: {}, elements: {} };
/** The words a reader replaces, with a value of the kind asked for. */
const PLACEHOLDERS: Readonly<Record<string, string>> = {
  "<the name the service gives the model>": "a-model",
  "<the address of the service>": "http://127.0.0.1:11434/v1",
  "05XXXXXXXX": "0512345678",
};
const CONFIG_KEYS = [
  "target",
  "explore",
  "android",
  "ios",
  "apps",
  "ai",
  "tracking",
  "contact",
  "watch",
  "orders",
];

/** Loads the example as the file it is a part of, by the keys it holds. Returns the kind, or throws. */
function load(example: Example): string {
  let { text } = example;
  for (const [words, value] of Object.entries(PLACEHOLDERS)) text = text.replaceAll(words, value);
  if (example.language === "json") {
    const value = (
      text.trimStart().startsWith("{") ? JSON.parse(text) : JSON.parse(`{${text}}`)
    ) as Record<string, unknown>;
    const keys = Object.keys(value);
    if (keys.includes("answers")) return "answers of a reader";
    if (keys.includes("elements")) checkMap(value);
    else if (keys.every((key) => ["calls", "android", "ios"].includes(key)))
      checkMap({ ...EMPTY_MAP, ...value });
    else checkMap({ ...EMPTY_MAP, elements: value });
    return "map";
  }
  const value = parse(text) as Record<string, unknown>;
  const keys = Object.keys(value);
  const has = (...names: string[]): boolean => names.every((name) => keys.includes(name));
  if (has("events")) {
    const problems = validatePlan(
      parseTrackingPlan("meyar.tracking.yaml", text),
      loadPack(PACK_DIR),
      mapPagesOf(loadMap(DEMO_MAP)),
      [],
    );
    expect(problems).toEqual([]);
    return "plan";
  }
  if (has("personas")) {
    parsePersonas("meyar.personas.yaml", text);
    return "personas";
  }
  if (has("needs", "measure")) {
    packWith((dir) => {
      const own = parse(fs.readFileSync(path.join(dir, "pack.yaml"), "utf8")) as {
        constants?: Record<string, number>;
      };
      // The rule is the shipped one under its own id, and "rate" is the constant of the pack example beside it.
      own.constants = { ...own.constants, rate: 0.15 };
      fs.writeFileSync(path.join(dir, "pack.yaml"), stringify(own));
      fs.writeFileSync(
        path.join(dir, "rules", "checkout.example.yaml"),
        stringify({ ...value, id: "checkout.example" }),
      );
    });
    return "rule";
  }
  if (has("slots", "steps")) {
    packWith((dir) =>
      fs.writeFileSync(
        path.join(dir, "scenarios", "example.yaml"),
        stringify({ ...value, id: "example" }),
      ),
    );
    return "journey of a pack";
  }
  if (has("scenarios")) {
    expect(parseScenarios("meyar.scenarios.yaml", text).length).toBeGreaterThan(0);
    return "journeys";
  }
  if (has("steps") && isEntryFile(value)) {
    // Spec 010: an entry file (meyar.entry.yaml), whose steps press or choose; a journey has no kind or expect.
    expect(parseEntry("meyar.entry.yaml", text).length).toBeGreaterThan(0);
    return "entry steps";
  }
  if (has("steps")) {
    const file = { version: 1, scenarios: [{ id: "example", title: "Example", ...value }] };
    expect(parseScenarios("meyar.scenarios.yaml", stringify(file))).toHaveLength(1);
    return "journey";
  }
  if (has("countries", "currency")) {
    packWith((dir) => fs.writeFileSync(path.join(dir, "pack.yaml"), withShippedConstants(value)));
    return "pack";
  }
  if (
    has("elements") &&
    Object.keys(value.elements as object).every((id) => id.startsWith("own."))
  ) {
    // The project's own elements (meyar-rules/elements.yaml). A pack may not define an own. id.
    const project = fs.mkdtempSync(path.join(scratch, "project-"));
    fs.mkdirSync(path.join(project, "meyar-rules"));
    fs.writeFileSync(path.join(project, "meyar-rules", "elements.yaml"), text);
    withProjectRules(loadPack(PACK_DIR), project);
    return "own elements";
  }
  if (
    has("elements") &&
    Object.values(value.elements as Record<string, object>).every((item) => "reason" in item)
  ) {
    // The agent's picks (meyar.picks.yaml): each one has its reason, which a pack's element never has.
    expect(parsePicks("meyar.picks.yaml", text).elements.length).toBeGreaterThan(0);
    return "picks";
  }
  if (has("elements")) {
    packWith((dir) => {
      const file = path.join(dir, "elements.yaml");
      const own = parse(fs.readFileSync(file, "utf8")) as { elements: Record<string, unknown> };
      const shown = value.elements as Record<string, unknown>;
      fs.writeFileSync(file, stringify({ ...own, elements: { ...own.elements, ...shown } }));
    });
    return "elements";
  }
  if (keys.every((key) => CONFIG_KEYS.includes(key))) {
    loadConfig(
      write(
        "meyar.config.yaml",
        `version: 1\nmode: builder\ncountries: [SA]\nlanguages: [en]\n${text}`,
      ),
    );
    return "config";
  }
  throw new Error(`An example of a kind this test does not know: ${keys.join(", ")}`);
}

/** True for a file whose steps are entry steps: each has a kind and what it expects. */
function isEntryFile(value: Record<string, unknown>): boolean {
  const steps = Array.isArray(value.steps) ? (value.steps as Record<string, unknown>[]) : [];
  return steps.length > 0 && steps.every((step) => "kind" in step && "expect" in step);
}

/** The example's pack.yaml with the constants that the shipped rules name. */
function withShippedConstants(value: Record<string, unknown>): string {
  const own = parse(fs.readFileSync(path.join(PACK_DIR, "pack.yaml"), "utf8")) as {
    constants?: Record<string, number>;
  };
  return stringify({
    ...value,
    constants: { ...own.constants, ...(value.constants as Record<string, number>) },
  });
}

describe("the examples in the documents", () => {
  const examples = documents().flatMap(examplesOf);

  it("are found", () => {
    expect(examples.length).toBeGreaterThan(20);
    expect(examples.some((example) => example.at.startsWith("docs/tracking.md"))).toBe(true);
  });

  // Spec 010, FR-045: the journeys page's blocks are loaded like the others (T084).
  it("include the blocks of docs/journeys.md and docs/tracking.md's chains", () => {
    const journeys = examples.filter((example) => example.at.startsWith("docs/journeys.md"));
    expect(journeys.length).toBeGreaterThanOrEqual(2);
    expect(examples.some((example) => example.text.includes("chains:"))).toBe(true);
  });

  for (const example of examples) {
    it(`${example.at} loads`, () => {
      expect(load(example)).not.toBe("");
    });
  }
});
