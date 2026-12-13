import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  approvedEntrySteps,
  ENTRY_FILE,
  type EntryStep,
  entryHash,
  entryStatus,
  loadEntry,
  parseEntry,
} from "../src/entry/load.js";
import { FileError } from "../src/files.js";

const FILE = ENTRY_FILE;
const HASH = `sha256:${"a".repeat(64)}`;

/** The example of data-model.md, with its placeholder hash written as a full 64-digit hash. */
const EXAMPLE = `version: 1
steps:
  - id: language-ar
    kind: language            # close | country | language | store
    value: "السعودية، عربي"    # what was chosen; not for close
    language: ar              # serves journeys in this language; optional
    pages: any                # or a list of page names
    expect: { role: dialog }  # a web find, as in the map; must be the cover or inside it
    do:
      - press: { role: button, name: "السعودية عربي" }
    approved: { on: 2026-12-13, how: chat, hash: "${HASH}" }
`;

/** A whole file: the version line and the given step lines. */
function doc(steps: string): string {
  return `version: 1\nsteps:\n${steps}`;
}

/**
 * A valid step, not approved. In a document its lines are 3 (id) to 11 (the choose action):
 * kind 4, value 5, language 6, pages 7, expect 8, do 9, press 10, choose 11.
 */
const BASE = `  - id: lang
    kind: language
    value: ar
    language: ar
    pages: any
    expect: { role: dialog }
    do:
      - press: { role: button, name: Arabic }
      - choose: { find: { role: combobox, name: Country }, option: Saudi }
`;

/** The approval line of a step in a document: line 12 when the step is BASE. */
function approvalLine(hash: string): string {
  return `    approved: { on: 2026-12-13, how: chat, hash: "${hash}" }\n`;
}

/** The hash of the step's content as the file has it now. */
function hashOf(body: string): string {
  const [step] = parseEntry(FILE, doc(body));
  if (step === undefined) throw new Error("the test step did not parse");
  return entryHash(step);
}

/** The FileError a text raises. Fails the test when the text is accepted. */
function refusal(text: string): FileError {
  try {
    parseEntry(FILE, text);
  } catch (error) {
    if (error instanceof FileError) return error;
    throw error;
  }
  throw new Error("expected the text to be refused");
}

/** The one step of a document that has exactly one. */
function onlyStep(text: string): EntryStep {
  const steps = parseEntry(FILE, text);
  const [step] = steps;
  if (steps.length !== 1 || step === undefined) throw new Error("expected one step");
  return step;
}

describe("the example of the data model", () => {
  it("loads, with its Arabic value and name, its language and its approval", () => {
    const [step] = parseEntry(FILE, EXAMPLE);
    expect(step?.id).toBe("language-ar");
    expect(step?.kind).toBe("language");
    expect(step?.value).toBe("السعودية، عربي");
    expect(step?.language).toBe("ar");
    expect(step?.pages).toBe("any");
    expect(step?.do).toEqual([{ press: { role: "button", name: "السعودية عربي" } }]);
    expect(step?.approval).toEqual({ on: "2026-12-13", how: "chat", hash: HASH });
  });
});

describe("refusals, each with its line", () => {
  const twentyOne = Array.from({ length: 21 }, (_, index) =>
    BASE.replace("id: lang", `id: s${index}`),
  ).join("");
  const fivePresses = "      - press: { role: button, name: Ok }\n".repeat(5);

  const cases: [string, string, number, RegExp][] = [
    ["an empty steps list", "version: 1\nsteps: []\n", 2, /1 to 20 steps/u],
    ["more than 20 steps", doc(twentyOne), 3, /1 to 20 steps/u],
    ["an id with capitals", doc(BASE.replace("id: lang", "id: Lang")), 3, /lower-case/u],
    ["two steps with one id", doc(`${BASE}${BASE}`), 12, /appears twice/u],
    [
      "a close step with a value",
      doc(BASE.replace("kind: language", "kind: close")),
      5,
      /close step has no value/u,
    ],
    [
      "a country step with no value",
      doc(BASE.replace("    value: ar\n", "").replace("kind: language", "kind: country")),
      3,
      /needs a value/u,
    ],
    [
      "a value of 121 characters",
      doc(BASE.replace("value: ar", `value: ${"x".repeat(121)}`)),
      5,
      /1 to 120 characters/u,
    ],
    [
      "an unknown kind",
      doc(BASE.replace("kind: language", "kind: popup")),
      4,
      /close, country, language or store/u,
    ],
    [
      "a language that is not two letters",
      doc(BASE.replace("language: ar", "language: arabic")),
      6,
      /two lower-case letters/u,
    ],
    ["an empty pages list", doc(BASE.replace("pages: any", "pages: []")), 7, /pages is any/u],
    [
      "a pages list of 21 names",
      doc(
        BASE.replace(
          "pages: any",
          `pages: [${Array.from({ length: 21 }, (_, i) => `p${i}`).join(", ")}]`,
        ),
      ),
      7,
      /pages is any/u,
    ],
    [
      "an expect with css and role",
      doc(BASE.replace("{ role: dialog }", "{ css: .x, role: dialog }")),
      8,
      /either css, or a role/u,
    ],
    [
      "no actions",
      doc(BASE.replace(/ {4}do:\n(?: {6}- .*\n)+/u, "    do: []\n")),
      9,
      /1 to 4 actions/u,
    ],
    [
      "five actions",
      doc(BASE.replace(/ {4}do:\n(?: {6}- .*\n)+/u, `    do:\n${fivePresses}`)),
      10,
      /1 to 4 actions/u,
    ],
    [
      "an action that types",
      doc(
        BASE.replace(
          "      - choose",
          "      - type: { role: textbox, name: Search }\n      - choose",
        ),
      ),
      11,
      /never types/u,
    ],
    [
      "an action with a fill key",
      doc(BASE.replace("      - press", "      - fill: { role: textbox, name: Q }\n      - press")),
      10,
      /never types/u,
    ],
    [
      "an action with both press and choose",
      doc(
        BASE.replace(
          "      - press: { role: button, name: Arabic }",
          "      - press: { role: button, name: Arabic }\n        choose: { find: { role: combobox, name: Country }, option: Saudi }",
        ),
      ),
      10,
      /exactly one of press or choose/u,
    ],
    [
      "an empty action",
      doc(BASE.replace("      - press: { role: button, name: Arabic }", "      - {}")),
      10,
      /exactly one of press or choose/u,
    ],
    [
      "an option of 201 characters",
      doc(BASE.replace("option: Saudi", `option: ${"x".repeat(201)}`)),
      11,
      /option is 1 to 200/u,
    ],
    [
      "an approval with how by email",
      doc(`${BASE}${approvalLine(HASH).replace("chat", "email")}`),
      12,
      /how is chat or terminal/u,
    ],
    [
      "an approval with a bad hash",
      doc(`${BASE}${approvalLine("sha256:abc")}`),
      12,
      /64 lower-case hex digits/u,
    ],
    [
      "an approval with a bad date",
      doc(`${BASE}${approvalLine(HASH).replace("2026-12-13", "13 Dec")}`),
      12,
      /a date such as/u,
    ],
    ["an unknown key on a step", doc(`${BASE}    popup: true\n`), 3, /Unrecognized|popup/u],
    ["a version other than 1", doc(BASE).replace("version: 1", "version: 2"), 1, /version is 1/u],
  ];

  it.each(cases)("refuses %s", (_name, text, line, pattern) => {
    const error = refusal(text);
    expect(error.line).toBe(line);
    expect(error.message).toMatch(pattern);
  });

  it("names the file and the line in its message", () => {
    expect(refusal(doc(BASE.replace("kind: language", "kind: close"))).message).toMatch(
      new RegExp(`^${ENTRY_FILE}:5:`, "u"),
    );
  });
});

describe("the hash of an entry step", () => {
  it("is the same whatever the order of keys in the file", () => {
    const reordered = `  - do:
      - press: { name: Arabic, role: button }
      - choose: { option: Saudi, find: { name: Country, role: combobox } }
    expect: { role: dialog }
    pages: any
    language: ar
    value: ar
    kind: language
    id: lang
`;
    expect(hashOf(reordered)).toBe(hashOf(BASE));
  });

  it("depends on the order of actions", () => {
    const swapped = BASE.replace(
      "      - press: { role: button, name: Arabic }\n      - choose: { find: { role: combobox, name: Country }, option: Saudi }\n",
      "      - choose: { find: { role: combobox, name: Country }, option: Saudi }\n      - press: { role: button, name: Arabic }\n",
    );
    expect(hashOf(swapped)).not.toBe(hashOf(BASE));
  });

  it("leaves out approved, so a date or a way of approval edited by hand does not change it", () => {
    // Only the content is approved: the date and the way of the approval may be edited without a new hash.
    const before = onlyStep(doc(BASE + approvalLine(hashOf(BASE))));
    const edited = doc(
      BASE +
        approvalLine(hashOf(BASE)).replace("2026-12-13", "2026-01-01").replace("chat", "terminal"),
    );
    const after = onlyStep(edited);
    expect(entryHash(after)).toBe(entryHash(before));
    expect(entryStatus(after)).toBe("approved");
  });
});

describe("the status of an entry step", () => {
  it("is unapproved with no approval, and approved with the matching approval", () => {
    expect(entryStatus(onlyStep(doc(BASE)))).toBe("unapproved");
    expect(entryStatus(onlyStep(doc(BASE + approvalLine(hashOf(BASE)))))).toBe("approved");
  });

  // Each change is made to the step and the approval of the base step is kept, so only the content differs.
  const changes: [string, string, string][] = [
    ["the kind", "kind: language", "kind: store"],
    ["the value", "value: ar", "value: en"],
    ["the language", "language: ar", "language: en"],
    ["the language removed", "    language: ar\n", ""],
    ["the pages", "pages: any", "pages: [checkout]"],
    ["the expect", "{ role: dialog }", "{ role: alertdialog }"],
    ["a press name", "name: Arabic", "name: English"],
    ["a press role", "press: { role: button", "press: { role: link"],
    ["a choose option", "option: Saudi", "option: Egypt"],
    ["a choose find name", "name: Country", "name: Region"],
    ["an action added", "    do:\n", "    do:\n      - press: { role: button, name: Ok }\n"],
    [
      "a press changed to a choose",
      "press: { role: button, name: Arabic }",
      "choose: { find: { role: button, name: Arabic }, option: Arabic }",
    ],
  ];

  it.each(changes)("is changed when %s changes", (_name, from, to) => {
    expect(BASE).toContain(from);
    const changed = doc(BASE.replace(from, to) + approvalLine(hashOf(BASE)));
    expect(entryStatus(onlyStep(changed))).toBe("changed");
  });

  it("is changed when the approval's hash is not the step's", () => {
    const other = `sha256:${"b".repeat(64)}`;
    expect(entryStatus(onlyStep(doc(BASE + approvalLine(other))))).toBe("changed");
  });
});

describe("approvedEntrySteps", () => {
  it("keeps only the approved steps, in file order", () => {
    const first = BASE.replace("id: lang", "id: first");
    const second = BASE.replace("id: lang", "id: second");
    const third = BASE.replace("id: lang", "id: third");
    const text = doc(
      `${first}${approvalLine(hashOf(first))}${second}${third}${approvalLine(hashOf(third))}`,
    );
    const ids = approvedEntrySteps(parseEntry(FILE, text)).map((step) => step.id);
    expect(ids).toEqual(["first", "third"]);
  });
});

describe("loading the file", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "entry-"));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("gives an empty list when the file is missing", () => {
    expect(loadEntry(path.join(dir, FILE))).toEqual([]);
  });

  it("reads the example from disk", () => {
    const file = path.join(dir, FILE);
    fs.writeFileSync(file, EXAMPLE);
    expect(loadEntry(file).map((step) => step.id)).toEqual(["language-ar"]);
  });

  it("stops with the line of a file that does not fit", () => {
    const file = path.join(dir, FILE);
    fs.writeFileSync(file, doc(BASE.replace("kind: language", "kind: popup")));
    expect(() => loadEntry(file)).toThrow(FileError);
    expect(() => loadEntry(file)).toThrow(/:4:/u);
  });
});
