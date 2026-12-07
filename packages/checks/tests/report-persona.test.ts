import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { PersonaRecord } from "../src/browser/persona.js";
import { formatReport } from "../src/cli/format.js";
import { loadRuns, runDetail, runSummaries } from "../src/dashboard/runs.js";
import { normalizeProfile } from "../src/profile.js";
import { esc, renderHtml } from "../src/report/html.js";
import { renderJunit, xml } from "../src/report/junit.js";
import { PERSONA_LABEL, personaText } from "../src/report/text.js";
import {
  countResults,
  REPORT_VERSION,
  type RuleResult,
  type RunReport,
  scoreOf,
} from "../src/run/types.js";

const GOLDEN = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "tests",
  "e2e",
  "golden",
  "clean.json",
);
const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function persona(fields: Partial<PersonaRecord> = {}): PersonaRecord {
  return {
    id: "small-phone-ar-largest",
    screen: { width: 360, height: 640, scale: 2 },
    language: "ar",
    textSize: "largest",
    textSizePixels: 21,
    darkMode: true,
    applied: ["viewport", "language", "dark_mode", "text_size"],
    verified: ["viewport", "language", "dark_mode", "text_size"],
    ...fields,
  };
}

const EXAMPLE =
  "small-phone-ar-largest: screen 360x640 at 2x, Arabic, text size largest (the browser's default text is 21 px; text with a fixed pixel size does not follow it), dark mode";

function result(fields: Partial<RuleResult> & Pick<RuleResult, "ruleId" | "status">): RuleResult {
  return {
    title: { ar: "عنوان القاعدة", en: "A rule title" },
    severity: "blocker",
    reason: null,
    measured: null,
    expected: null,
    elements: [],
    scenario: null,
    legal: false,
    source: null,
    ...fields,
  };
}

/** A web report; the persona key is added only when the caller passes one. */
function report(extra: Partial<RunReport> = {}): RunReport {
  const results = [result({ ruleId: "checkout.vat", status: "pass" })];
  return {
    reportVersion: REPORT_VERSION,
    generatedAt: "2026-12-06T10:30:00.000Z",
    tool: { name: "meyar", version: "0.1.0" },
    pack: { id: "sa-commerce", version: "0.1.0", currency: "SAR" },
    store: "http://127.0.0.1:3000",
    profile: normalizeProfile({
      countries: ["SA"],
      mode: "builder",
      stage: "pre_launch",
      languages: ["ar", "en"],
    }),
    results,
    steps: [],
    blockedNavigations: [],
    counts: countResults(results),
    score: scoreOf(results),
    timedOut: false,
    evidence: [],
    ...extra,
  };
}

describe("personaText: the sentence the report states", () => {
  it("writes the example in English, in the brief's order", () => {
    expect(personaText(persona({ language: "ar" })).en).toBe(EXAMPLE);
  });

  it("states each text size with its pixels", () => {
    const sizes = [
      ["small", 14],
      ["normal", 16],
      ["large", 18],
      ["largest", 21],
    ] as const;
    for (const [textSize, pixels] of sizes) {
      const text = personaText(persona({ textSize, textSizePixels: pixels })).en;
      expect(text).toContain(`text size ${textSize} (the browser's default text is ${pixels} px;`);
    }
  });

  it("has no pixel clause when no page was opened", () => {
    const text = personaText(persona({ textSizePixels: null })).en;
    expect(text).not.toContain("default text");
    expect(text).toBe(
      "small-phone-ar-largest: screen 360x640 at 2x, Arabic, text size largest, dark mode",
    );
  });

  it("says dark mode only when the persona is dark", () => {
    expect(personaText(persona({ darkMode: true })).en.endsWith(", dark mode")).toBe(true);
    expect(personaText(persona({ darkMode: false })).en).not.toContain("dark mode");
    expect(personaText(persona({ darkMode: false })).en).toContain(
      "(the browser's default text is 21 px",
    );
  });

  it("says English for an English persona", () => {
    expect(personaText(persona({ language: "en", darkMode: false, textSizePixels: null })).en).toBe(
      "small-phone-ar-largest: screen 360x640 at 2x, English, text size largest",
    );
  });

  it("writes the Arabic with Arabic words, no undefined, and the same numbers", () => {
    const ar = personaText(persona()).ar;
    expect(ar).toMatch(/[؀-ۿ]/u);
    expect(ar).not.toContain("undefined");
    expect(ar).toContain("small-phone-ar-largest");
    expect(ar).toContain("360x640");
    expect(ar).toContain("21");
  });

  it("writes the Arabic dark-mode and light-mode words apart", () => {
    const dark = personaText(persona({ darkMode: true })).ar;
    const light = personaText(persona({ darkMode: false })).ar;
    expect(dark.length).toBeGreaterThan(light.length);
  });

  it("copies an id with hyphens as it is", () => {
    expect(personaText(persona({ id: "a-b-c" })).en.startsWith("a-b-c: screen")).toBe(true);
  });

  it("exports the persona label in both languages", () => {
    expect(PERSONA_LABEL).toEqual({ ar: "الشخصية", en: "Persona" });
  });
});

describe("renderHtml: the persona in the header", () => {
  it("states the sentence once, escaped, in the header", () => {
    const html = renderHtml(report({ persona: persona() }), { evidence: new Map(), diff: null });
    const sentence = esc(EXAMPLE);
    expect(html.split(sentence).length - 1).toBe(1);
    expect(html).toContain(esc(PERSONA_LABEL.en));
  });

  it("escapes a hand-made id with markup", () => {
    const html = renderHtml(report({ persona: persona({ id: "a<b" }) }), {
      evidence: new Map(),
      diff: null,
    });
    expect(html).toContain("a&lt;b:");
    expect(html).not.toContain("a<b:");
  });

  it("renders a report without a persona byte for byte as the same report with the line taken out", () => {
    const options = { evidence: new Map(), diff: null };
    const without = renderHtml(report(), options);
    const withPersona = renderHtml(report({ persona: persona() }), options);
    const sentence = esc(EXAMPLE);
    const lines = withPersona.split("\n");
    const personaLines = lines.filter((line) => line.includes(sentence));
    expect(personaLines).toHaveLength(1);
    expect(lines.filter((line) => line !== personaLines[0]).join("\n")).toBe(without);
    expect(without).not.toContain(esc(PERSONA_LABEL.en));
  });
});

describe("formatReport: the persona line", () => {
  it("puts one Persona line right after the Meyar line when a persona is present", () => {
    const lines = formatReport(report({ persona: persona() })).split("\n");
    const meyar = lines.findIndex((line) => line.startsWith("Meyar "));
    expect(lines[meyar + 1]).toBe(`Persona ${EXAMPLE}`);
  });

  it("has no Persona line without a persona", () => {
    const text = formatReport(report());
    expect(text.split("\n").some((line) => line.startsWith("Persona"))).toBe(false);
  });
});

describe("renderJunit: the persona property", () => {
  it("adds a persona property with the English sentence when a persona is present", () => {
    const xmlText = renderJunit(report({ persona: persona() }));
    expect(xmlText).toContain(`<property name="persona" value="${xml(EXAMPLE)}"/>`);
  });

  it("has no persona property without one, and the rest of the file is unchanged", () => {
    const without = renderJunit(report());
    expect(without).not.toContain('name="persona"');
    const withPersona = renderJunit(report({ persona: persona() }));
    const line = `      <property name="persona" value="${xml(EXAMPLE)}"/>`;
    expect(
      withPersona
        .split("\n")
        .filter((entry) => entry !== line)
        .join("\n"),
    ).toBe(without);
  });

  it("escapes a hostile id in the property value", () => {
    const xmlText = renderJunit(report({ persona: persona({ id: 'a"<b' }) }));
    expect(xmlText).not.toContain('a"<b');
    expect(xmlText).toContain("a&quot;&lt;b");
  });
});

/** Writes a report folder holding the golden report with the given persona value, and loads it as a dashboard run. */
async function runWithPersona(value: unknown) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-persona-"));
  scratch.push(dir);
  const golden = JSON.parse(fs.readFileSync(GOLDEN, "utf8")) as Record<string, unknown>;
  if (value !== undefined) golden.persona = value;
  fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify(golden));
  const [run] = await loadRuns([dir]);
  if (run === undefined) throw new Error("no run loaded");
  return run;
}

describe("the dashboard: the persona of a run", () => {
  it("reads a real persona record: the id and the whole English sentence", async () => {
    const run = await runWithPersona(persona());
    expect(runSummaries([run])[0]?.persona).toEqual({
      id: "small-phone-ar-largest",
      text: EXAMPLE,
    });
    expect(runDetail(run).header.persona).toEqual({
      id: "small-phone-ar-largest",
      text: EXAMPLE,
    });
  });

  it("shows a hand-edited text size as text", async () => {
    const run = await runWithPersona(persona({ textSize: "huge" as PersonaRecord["textSize"] }));
    expect(runSummaries([run])[0]?.persona?.text).toContain("text size huge");
  });

  it("gives null when the id is a number", async () => {
    const run = await runWithPersona({ ...persona(), id: 7 });
    expect(runSummaries([run])[0]?.persona).toBeNull();
  });

  it("gives null when the screen is a string", async () => {
    const run = await runWithPersona({ ...persona(), screen: "360x640" });
    expect(runSummaries([run])[0]?.persona).toBeNull();
  });

  it("gives null when darkMode is a string", async () => {
    const run = await runWithPersona({ ...persona(), darkMode: "yes" });
    expect(runDetail(run).header.persona).toBeNull();
  });

  it("gives null when the language is not ar or en", async () => {
    const run = await runWithPersona({ ...persona(), language: "fr" });
    expect(runSummaries([run])[0]?.persona).toBeNull();
  });

  it("gives null when textSizePixels is neither a number nor null", async () => {
    const run = await runWithPersona({ ...persona(), textSizePixels: "21" });
    expect(runSummaries([run])[0]?.persona).toBeNull();
  });

  it("gives null when there is no persona", async () => {
    const run = await runWithPersona(undefined);
    expect(runSummaries([run])[0]?.persona).toBeNull();
    expect(runDetail(run).header.persona).toBeNull();
  });
});
