import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FileError } from "../src/files.js";
import { approvePersonas } from "../src/personas/approve.js";
import {
  type Condition,
  conditionsOf,
  loadPersonas,
  type Persona,
  parsePersonas,
  personaHash,
  personaStatus,
  requireApprovedPersona,
  unsupported,
  WEB_CONDITIONS,
} from "../src/personas/load.js";
import { PERSONAS_FILE } from "../src/personas/schema.js";
import {
  ANDROID_FONT_SCALE,
  resolveScreen,
  SCREEN_PRESETS,
  TEXT_SIZE_PIXELS,
} from "../src/personas/screens.js";
import { RunError } from "../src/scan/errors.js";

const FILE = PERSONAS_FILE;
const TODAY = "2026-12-07";
const HASH = `sha256:${"a".repeat(64)}`;
const OTHER = `sha256:${"b".repeat(64)}`;
const PERSONAS_DIR = fileURLToPath(new URL("../src/personas", import.meta.url));

const ONE = `version: 1
personas:
  - id: small-phone-ar-largest
    title: Small phone, Arabic, largest text, dark mode
    screen: phone-small
    language: ar
    text_size: largest
    dark_mode: true
`;

// Two personas with comments around them, so the tests can see that nothing else changes.
const TWO = `# Personas for this project. Comments stay.
version: 1
personas:
  # The first one.
  - id: a-persona
    title: First
    screen: phone
    language: en
    text_size: normal
    dark_mode: false

  # The second one.
  - id: b-persona
    title: Second
    screen: tablet
    language: ar
    text_size: large
    dark_mode: true
`;

function byId(list: readonly Persona[], id: string): Persona {
  const found = list.find((persona) => persona.id === id);
  if (found === undefined) throw new Error(`no ${id} in the test file`);
  return found;
}

/** The message of a file that is refused; fails the test if it is accepted. */
function refusal(text: string): string {
  try {
    parsePersonas(FILE, text);
  } catch (error) {
    expect(error).toBeInstanceOf(FileError);
    return (error as Error).message;
  }
  throw new Error("the file was accepted");
}

/** The first persona's fields with one line replaced, for the refusals that need one bad value. */
function withLine(from: string, to: string): string {
  if (!ONE.includes(from)) throw new Error(`the test text has no line ${from}`);
  return ONE.replace(from, to);
}

describe("parsePersonas: the schema", () => {
  it("reads a full valid file with the screen resolved and no approval", () => {
    const [persona] = parsePersonas(FILE, ONE);
    expect(persona).toEqual({
      id: "small-phone-ar-largest",
      title: "Small phone, Arabic, largest text, dark mode",
      screen: { width: 360, height: 640, scale: 2 },
      screenName: "phone-small",
      language: "ar",
      text_size: "largest",
      dark_mode: true,
      approval: null,
    });
  });

  it("reads an approval stamp when one is written", () => {
    const text = `${ONE}    approved: { on: 2026-12-07, hash: ${HASH} }\n`;
    expect(parsePersonas(FILE, text)[0]?.approval).toEqual({ on: "2026-12-07", hash: HASH });
  });

  it("resolves a preset and the same explicit screen to the same size, and names only the preset", () => {
    const explicit = ONE.replace(
      "    screen: phone-small\n",
      "    screen: { width: 360, height: 640, scale: 2 }\n",
    );
    const [named] = parsePersonas(FILE, ONE);
    const [written] = parsePersonas(FILE, explicit);
    expect(written?.screen).toEqual(named?.screen);
    expect(named?.screenName).toBe("phone-small");
    expect(written?.screenName).toBeNull();
  });

  it("refuses an unknown key, naming the file and its line", () => {
    const message = refusal(
      withLine("    dark_mode: true\n", "    dark_mode: true\n    colour: red\n"),
    );
    expect(message).toMatch(/^meyar\.personas\.yaml:\d+: /u);
    expect(message).toMatch(/^meyar\.personas\.yaml:[1-9]\d*:/u);
  });

  it("refuses a direction key: the direction follows the language and is not set", () => {
    const message = refusal(
      withLine("    dark_mode: true\n", "    dark_mode: true\n    direction: rtl\n"),
    );
    expect(message).toMatch(/^meyar\.personas\.yaml:\d+: /u);
    expect(message).toMatch(/direction|Unrecognized/u);
  });

  it("refuses an unknown key inside an explicit screen and inside a stamp", () => {
    const explicit = ONE.replace(
      "    screen: phone-small\n",
      "    screen: { width: 360, height: 640, scale: 2, notch: true }\n",
    );
    expect(() => parsePersonas(FILE, explicit)).toThrow(FileError);
    const stamped = `${ONE}    approved: { on: 2026-12-07, hash: ${HASH}, by: me }\n`;
    expect(() => parsePersonas(FILE, stamped)).toThrow(FileError);
    const topLevel = `${ONE}extra: 1\n`;
    expect(() => parsePersonas(FILE, topLevel)).toThrow(FileError);
  });

  it("refuses a language that is not ar or en", () => {
    expect(refusal(withLine("language: ar", "language: fr"))).toMatch(
      /^meyar\.personas\.yaml:\d+: /u,
    );
  });

  it("refuses a text size that is not one of the four", () => {
    expect(refusal(withLine("text_size: largest", "text_size: huge"))).toMatch(
      /^meyar\.personas\.yaml:\d+: /u,
    );
  });

  it("refuses dark_mode that is not a boolean", () => {
    expect(refusal(withLine("dark_mode: true", 'dark_mode: "yes"'))).toMatch(
      /^meyar\.personas\.yaml:\d+: /u,
    );
  });

  it("refuses a scale that is not one of the allowed factors", () => {
    const explicit = withLine(
      "    screen: phone-small\n",
      "    screen: { width: 360, height: 640, scale: 2.2 }\n",
    );
    expect(refusal(explicit)).toMatch(/^meyar\.personas\.yaml:\d+: /u);
    const four = withLine(
      "    screen: phone-small\n",
      "    screen: { width: 360, height: 640, scale: 4 }\n",
    );
    expect(refusal(four)).toMatch(/^meyar\.personas\.yaml:\d+: /u);
  });

  it("refuses a width or height outside its range", () => {
    const narrow = withLine(
      "    screen: phone-small\n",
      "    screen: { width: 100, height: 640, scale: 2 }\n",
    );
    expect(refusal(narrow)).toMatch(/^meyar\.personas\.yaml:\d+: /u);
  });

  it("refuses an unknown preset name", () => {
    expect(refusal(withLine("screen: phone-small", "screen: watch"))).toMatch(
      /^meyar\.personas\.yaml:\d+: /u,
    );
  });

  it("refuses a duplicate id, naming the line of the second one", () => {
    const text = `${ONE}  - id: small-phone-ar-largest
    title: Again
    screen: phone
    language: en
    text_size: normal
    dark_mode: false
`;
    const message = refusal(text);
    expect(message).toMatch(/^meyar\.personas\.yaml:9:/u);
    expect(message).toMatch(/small-phone-ar-largest|duplicate|appears twice|unique/iu);
  });

  it("refuses more than 50 personas", () => {
    const entries = Array.from({ length: 51 }, (_, index) =>
      [
        `  - id: p-${index}`,
        "    title: One",
        "    screen: phone",
        "    language: en",
        "    text_size: normal",
        "    dark_mode: false",
      ].join("\n"),
    ).join("\n");
    expect(refusal(`version: 1\npersonas:\n${entries}\n`)).toMatch(/^meyar\.personas\.yaml:\d+: /u);
  });

  it("accepts exactly 50 personas", () => {
    const entries = Array.from({ length: 50 }, (_, index) =>
      [
        `  - id: p-${index}`,
        "    title: One",
        "    screen: phone",
        "    language: en",
        "    text_size: normal",
        "    dark_mode: false",
      ].join("\n"),
    ).join("\n");
    expect(parsePersonas(FILE, `version: 1\npersonas:\n${entries}\n`)).toHaveLength(50);
  });

  it("refuses an id that is not lower-case words joined by hyphens, or is too long", () => {
    expect(refusal(withLine("id: small-phone-ar-largest", "id: Small_Phone"))).toMatch(
      /^meyar\.personas\.yaml:\d+: /u,
    );
    const long = "a".repeat(61);
    expect(refusal(withLine("id: small-phone-ar-largest", `id: ${long}`))).toMatch(
      /^meyar\.personas\.yaml:\d+: /u,
    );
  });

  it("refuses a title longer than 120 characters, and a title that is not one line", () => {
    const long = "T".repeat(121);
    expect(
      refusal(withLine("title: Small phone, Arabic, largest text, dark mode", `title: ${long}`)),
    ).toMatch(/^meyar\.personas\.yaml:\d+: /u);
    expect(
      refusal(
        withLine("title: Small phone, Arabic, largest text, dark mode", 'title: "two\\nlines"'),
      ),
    ).toMatch(/^meyar\.personas\.yaml:\d+: /u);
  });

  it("refuses a file without version", () => {
    const text = ONE.replace("version: 1\n", "");
    expect(refusal(text)).toMatch(/^meyar\.personas\.yaml:\d+: /u);
  });

  it("returns an empty list for a missing file", () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "personas-missing-"));
    try {
      expect(loadPersonas(path.join(folder, FILE))).toEqual([]);
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe("screens", () => {
  it("has the three presets with their sizes", () => {
    expect(SCREEN_PRESETS["phone-small"]).toEqual({ width: 360, height: 640, scale: 2 });
    expect(SCREEN_PRESETS.phone).toEqual({ width: 360, height: 800, scale: 3 });
    expect(SCREEN_PRESETS.tablet).toEqual({ width: 800, height: 1280, scale: 2 });
  });

  it("resolves an explicit screen to itself and a preset to its size", () => {
    expect(resolveScreen({ width: 412, height: 915, scale: 2.5 })).toEqual({
      width: 412,
      height: 915,
      scale: 2.5,
    });
    expect(resolveScreen("tablet")).toEqual(SCREEN_PRESETS.tablet);
  });

  it("refuses a name that is not a preset", () => {
    expect(() => resolveScreen("watch")).toThrow();
  });

  it("has the text sizes in pixels and the Android font scales", () => {
    expect(TEXT_SIZE_PIXELS).toEqual({ small: 14, normal: 16, large: 18, largest: 21 });
    expect(ANDROID_FONT_SCALE).toEqual({ small: 0.85, normal: 1, large: 1.15, largest: 1.3 });
  });
});

describe("personaHash and personaStatus", () => {
  const base = parsePersonas(FILE, ONE)[0] as Persona;

  it("changes when id, screen, language, text size or dark mode changes", () => {
    const hash = personaHash(base);
    expect(personaHash({ ...base, id: "other-one" })).not.toBe(hash);
    expect(personaHash({ ...base, screen: { width: 360, height: 800, scale: 3 } })).not.toBe(hash);
    expect(personaHash({ ...base, language: "en" })).not.toBe(hash);
    expect(personaHash({ ...base, text_size: "small" })).not.toBe(hash);
    expect(personaHash({ ...base, dark_mode: false })).not.toBe(hash);
  });

  it("does not change with the title or the approval", () => {
    const hash = personaHash(base);
    expect(personaHash({ ...base, title: "Something else" })).toBe(hash);
    expect(personaHash({ ...base, approval: { on: "2026-12-08", hash: OTHER } })).toBe(hash);
  });

  it("is the same for a preset and the same explicit screen, and for keys written in another order", () => {
    const explicit = parsePersonas(
      FILE,
      ONE.replace(
        "    screen: phone-small\n",
        "    screen: { scale: 2, height: 640, width: 360 }\n",
      ),
    )[0] as Persona;
    expect(personaHash(explicit)).toBe(personaHash(base));
    const reordered = parsePersonas(
      FILE,
      `version: 1
personas:
  - dark_mode: true
    text_size: largest
    language: ar
    screen: phone-small
    title: Small phone, Arabic, largest text, dark mode
    id: small-phone-ar-largest
`,
    )[0] as Persona;
    expect(personaHash(reordered)).toBe(personaHash(base));
  });

  it("is unapproved with no stamp, approved with the right hash, changed with another", () => {
    expect(personaStatus(base)).toBe("unapproved");
    expect(personaStatus({ ...base, approval: { on: TODAY, hash: personaHash(base) } })).toBe(
      "approved",
    );
    expect(personaStatus({ ...base, approval: { on: TODAY, hash: OTHER } })).toBe("changed");
  });

  it("is changed after any of the five fields is edited following approval, and approved after a title edit", () => {
    const approved = { ...base, approval: { on: TODAY, hash: personaHash(base) } };
    expect(personaStatus({ ...approved, title: "New title" })).toBe("approved");
    expect(personaStatus({ ...approved, id: "renamed" })).toBe("changed");
    expect(personaStatus({ ...approved, screen: { width: 360, height: 800, scale: 3 } })).toBe(
      "changed",
    );
    expect(personaStatus({ ...approved, language: "en" })).toBe("changed");
    expect(personaStatus({ ...approved, text_size: "normal" })).toBe("changed");
    expect(personaStatus({ ...approved, dark_mode: false })).toBe("changed");
  });
});

describe("requireApprovedPersona", () => {
  const unapproved = parsePersonas(FILE, ONE);
  const approvedOne = [
    {
      ...byId(unapproved, "small-phone-ar-largest"),
      approval: { on: TODAY, hash: personaHash(byId(unapproved, "small-phone-ar-largest")) },
    },
  ];
  const changedOne = [
    {
      ...byId(unapproved, "small-phone-ar-largest"),
      approval: { on: TODAY, hash: OTHER },
    },
  ];

  it("names the file and the known ids when the persona is missing", () => {
    expect(() => requireApprovedPersona(unapproved, "nope", FILE)).toThrow(RunError);
    expect(() => requireApprovedPersona(unapproved, "nope", FILE)).toThrow(
      `${FILE}: no persona nope. Known: small-phone-ar-largest.`,
    );
  });

  it("refuses an unapproved persona, telling the developer how to approve it", () => {
    expect(() => requireApprovedPersona(unapproved, "small-phone-ar-largest", FILE)).toThrow(
      `${FILE}: persona small-phone-ar-largest is not approved. Read it, then: meyar personas approve small-phone-ar-largest`,
    );
  });

  it("refuses a changed persona, telling the developer how to approve it again", () => {
    expect(() => requireApprovedPersona(changedOne, "small-phone-ar-largest", FILE)).toThrow(
      `${FILE}: persona small-phone-ar-largest was changed after it was approved. Read it, then: meyar personas approve small-phone-ar-largest`,
    );
  });

  it("returns the persona when it is approved", () => {
    expect(requireApprovedPersona(approvedOne, "small-phone-ar-largest", FILE)).toBe(
      approvedOne[0],
    );
  });
});

describe("conditions", () => {
  const base = parsePersonas(FILE, ONE)[0] as Persona;

  it("names all four conditions for a persona that sets them, in order", () => {
    expect(conditionsOf(base)).toEqual(["screen", "language", "text_size", "dark_mode"]);
  });

  it("names each condition the available set does not cover", () => {
    const available = new Set<Condition>(["screen", "language"]);
    expect(unsupported(base, available)).toEqual(["text_size", "dark_mode"]);
  });

  it("supports all four on the web", () => {
    expect(WEB_CONDITIONS.size).toBe(4);
    expect(unsupported(base, WEB_CONDITIONS)).toEqual([]);
  });
});

describe("approvePersonas", () => {
  let folder: string;
  let file: string;

  beforeEach(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), "personas-approve-"));
    file = path.join(folder, FILE);
  });

  afterEach(() => {
    fs.rmSync(folder, { recursive: true, force: true });
  });

  it("stamps only the named persona and keeps every other byte, comment and order", async () => {
    fs.writeFileSync(file, TWO);
    const result = await approvePersonas(file, ["b-persona"], TODAY);
    expect(result).toEqual({ approved: ["b-persona"], unchanged: [] });
    const after = fs.readFileSync(file, "utf8");
    expect(after.startsWith("# Personas for this project. Comments stay.\n")).toBe(true);
    expect(after).toContain(
      "  # The first one.\n  - id: a-persona\n    title: First\n    screen: phone\n    language: en\n    text_size: normal\n    dark_mode: false\n",
    );
    expect(after).toContain("  # The second one.\n");
    expect(after).toMatch(/approved: \{ on: 2026-12-07, hash: sha256:[0-9a-f]{64} \}/u);
  });

  it("the stamp it writes is accepted by personaStatus", async () => {
    fs.writeFileSync(file, TWO);
    await approvePersonas(file, ["b-persona"], TODAY);
    const personas = loadPersonas(file);
    expect(personaStatus(byId(personas, "b-persona"))).toBe("approved");
    expect(personaStatus(byId(personas, "a-persona"))).toBe("unapproved");
  });

  it("replaces a stale stamp, leaving one approved entry", async () => {
    fs.writeFileSync(file, `${TWO}    approved: { on: 2026-01-01, hash: ${OTHER} }\n`);
    const result = await approvePersonas(file, ["b-persona"], TODAY);
    expect(result.approved).toEqual(["b-persona"]);
    const after = fs.readFileSync(file, "utf8");
    expect(after.match(/approved:/gu)).toHaveLength(1);
    expect(personaStatus(byId(loadPersonas(file), "b-persona"))).toBe("approved");
  });

  it("leaves a persona approved with the same hash alone and does not rewrite the file", async () => {
    const hash = personaHash(byId(parsePersonas(FILE, TWO), "b-persona"));
    fs.writeFileSync(file, `${TWO}    approved: { on: 2026-01-01, hash: ${hash} }\n`);
    const past = new Date("2020-01-01T00:00:00Z");
    fs.utimesSync(file, past, past);
    const before = fs.readFileSync(file, "utf8");
    const mtime = fs.statSync(file).mtimeMs;
    const result = await approvePersonas(file, ["b-persona"], TODAY);
    expect(result).toEqual({ approved: [], unchanged: ["b-persona"] });
    expect(fs.readFileSync(file, "utf8")).toBe(before);
    expect(fs.statSync(file).mtimeMs).toBe(mtime);
  });

  it("refuses an unknown id and writes nothing", async () => {
    fs.writeFileSync(file, TWO);
    const before = fs.readFileSync(file, "utf8");
    await expect(approvePersonas(file, ["b-persona", "nope"], TODAY)).rejects.toBeInstanceOf(
      RunError,
    );
    expect(fs.readFileSync(file, "utf8")).toBe(before);
  });

  it("refuses an invalid file before writing anything", async () => {
    const invalid = TWO.replace("language: en", "language: fr");
    fs.writeFileSync(file, invalid);
    await expect(approvePersonas(file, ["b-persona"], TODAY)).rejects.toBeInstanceOf(FileError);
    expect(fs.readFileSync(file, "utf8")).toBe(invalid);
  });

  it("checks the day is a real YYYY-MM-DD date", async () => {
    fs.writeFileSync(file, TWO);
    await expect(approvePersonas(file, ["b-persona"], "2026-02-30")).rejects.toBeInstanceOf(
      RunError,
    );
    await expect(approvePersonas(file, ["b-persona"], "7 Dec 2026")).rejects.toBeInstanceOf(
      RunError,
    );
    expect(fs.readFileSync(file, "utf8")).toBe(TWO);
  });

  it("does nothing for an empty list of ids", async () => {
    fs.writeFileSync(file, TWO);
    expect(await approvePersonas(file, [], TODAY)).toEqual({ approved: [], unchanged: [] });
    expect(fs.readFileSync(file, "utf8")).toBe(TWO);
  });
});

describe("personas folder boundary", () => {
  it("imports nothing from src/ai, src/browser, src/android or src/run (only scan/errors.js from scan)", () => {
    const files = fs.readdirSync(PERSONAS_DIR).filter((name) => name.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(0);
    const found: string[] = [];
    for (const name of files) {
      const source = fs.readFileSync(path.join(PERSONAS_DIR, name), "utf8");
      for (const match of source.matchAll(
        /\bfrom\s+"([^"]+)"|\bimport\s+"([^"]+)"|\bimport\(\s*"([^"]+)"\s*\)/gu,
      )) {
        const specifier = match[1] ?? match[2] ?? match[3] ?? "";
        if (!specifier.startsWith(".")) continue;
        const target = path.posix.normalize(path.posix.join("personas", specifier));
        if (["ai/", "browser/", "android/"].some((folder) => target.startsWith(folder))) {
          found.push(`${name} imports ${specifier}`);
        }
        if (target.startsWith("run/")) found.push(`${name} imports ${specifier}`);
      }
    }
    expect(found).toEqual([]);
  });
});
