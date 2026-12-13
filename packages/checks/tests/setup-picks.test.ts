import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { entryStatus } from "../src/entry/load.js";
import { FileError } from "../src/files.js";
import { loadPicks, parsePicks } from "../src/setup/picks.js";

const FILE = "meyar.picks.yaml";

/** A whole good file in YAML: one element, one slot, one entry step. */
const GOOD_YAML = `version: 1
elements:
  checkout.vat:
    page: checkout
    find: { role: button, name: "Continue" }
    reason: "Moves the shopper on from the cart."
slots:
  product:
    path: /product/dates-sukkari
    reason: "A product page with a price and a buy button."
entry:
  - id: language-ar
    kind: language
    value: "عربي"
    language: ar
    pages: any
    expect: { role: dialog }
    do:
      - press: { role: button, name: "عربي" }
    reason: "The cover asks for a language; the journey is tested in Arabic."
`;

/** The same file as JSON, built from one object so the two cannot drift. */
const GOOD_OBJECT = {
  version: 1,
  elements: {
    "checkout.vat": {
      page: "checkout",
      find: { role: "button", name: "Continue" },
      reason: "Moves the shopper on from the cart.",
    },
  },
  slots: {
    product: {
      path: "/product/dates-sukkari",
      reason: "A product page with a price and a buy button.",
    },
  },
  entry: [
    {
      id: "language-ar",
      kind: "language",
      value: "عربي",
      language: "ar",
      pages: "any",
      expect: { role: "dialog" },
      do: [{ press: { role: "button", name: "عربي" } }],
      reason: "The cover asks for a language; the journey is tested in Arabic.",
    },
  ],
};

/** The refusal a text gets; fails the test when the text is accepted. */
function refusal(text: string): FileError {
  try {
    parsePicks(FILE, text);
  } catch (error) {
    if (error instanceof FileError) return error;
    throw error;
  }
  throw new Error("the picks were accepted, and a refusal was expected");
}

/** A one-element file whose element has the given lines after its reason (lines 4 to 6 are the element). */
function withElement(extra: string, reason = "Moves the shopper on from the cart."): string {
  return `version: 1
elements:
  checkout.vat:
    page: checkout
    find: { role: button, name: "Continue" }
    reason: "${reason}"
${extra}`;
}

describe("a full picks file", () => {
  it("gives equal picks in YAML and in JSON", () => {
    const fromYaml = parsePicks(FILE, GOOD_YAML);
    const fromJson = parsePicks(FILE, JSON.stringify(GOOD_OBJECT, null, 2));
    expect(fromYaml).toEqual(fromJson);
    expect(fromYaml.elements).toEqual([
      {
        id: "checkout.vat",
        page: "checkout",
        find: { role: "button", name: "Continue" },
        reason: "Moves the shopper on from the cart.",
      },
    ]);
    expect(fromYaml.slots).toEqual([
      {
        name: "product",
        path: "/product/dates-sukkari",
        reason: "A product page with a price and a buy button.",
      },
    ]);
  });

  it("gives every entry pick a null approval, and the step is not approved", () => {
    const picks = parsePicks(FILE, GOOD_YAML);
    expect(picks.entry).toHaveLength(1);
    const [pick] = picks.entry;
    expect(pick?.step.approval).toBeNull();
    expect(pick?.reason).toBe("The cover asks for a language; the journey is tested in Arabic.");
    expect(pick === undefined ? "missing" : entryStatus(pick.step)).toBe("unapproved");
  });

  it("accepts a reason of exactly 200 characters", () => {
    const reason = "a".repeat(200);
    expect(parsePicks(FILE, withElement("", reason)).elements).toHaveLength(1);
  });

  it("refuses a reason of 201 characters, at its line", () => {
    const error = refusal(withElement("", "a".repeat(201)));
    expect(error.message).toContain("reason is 1 to 200 characters");
    expect(error.line).toBe(6);
  });
});

describe("the keys a pick may not say", () => {
  for (const key of ["absent", "certain", "approved", "approval", "accepted", "hash"]) {
    it(`refuses ${key} on an element, at its line, with the message`, () => {
      const error = refusal(withElement(`    ${key}: true\n`));
      expect(error.message).toContain(
        `A pick cannot say ${key}: the tool checks it and the developer confirms it. Remove this line.`,
      );
      expect(error.line).toBe(7);
    });
  }

  it("refuses a slot key and an entry step key with the same message", () => {
    const slot = `version: 1
slots:
  product:
    path: /product
    reason: "A product page."
    hash: sha256
`;
    expect(refusal(slot).message).toContain("A pick cannot say hash");
    const step = `version: 1
entry:
  - id: language-ar
    kind: language
    value: ar
    language: ar
    pages: any
    expect: { role: dialog }
    do: [{ press: { role: button, name: "ar" } }]
    approved: { on: 2026-12-13, how: chat, hash: "sha256:${"a".repeat(64)}" }
    reason: "The cover asks for a language."
`;
    const error = refusal(step);
    expect(error.message).toContain("A pick cannot say approved");
    expect(error.line).toBe(10);
  });

  it("refuses absent inside a find, with the same message", () => {
    const error = refusal(
      withElement("").replace(
        'find: { role: button, name: "Continue" }',
        "find: { role: button, absent: true }",
      ),
    );
    expect(error.message).toContain("A pick cannot say absent");
  });
});

describe("the reason of a pick", () => {
  it("is required", () => {
    const text = `version: 1
elements:
  checkout.vat:
    page: checkout
    find: { role: button, name: "Continue" }
`;
    const error = refusal(text);
    expect(error.message).toContain("reason is 1 to 200 characters");
    expect(error.line).toBe(4);
  });

  it("is refused when it is only spaces", () => {
    expect(refusal(withElement("", "   ")).message).toContain("reason is 1 to 200 characters");
  });

  it("is refused with a tab or a line break inside it", () => {
    const tab = refusal(withElement("", "one\\ttwo"));
    expect(tab.message).toContain("one line");
    const lines = refusal(withElement("", "one\\ntwo"));
    expect(lines.message).toContain("one line");
  });

  it("is refused with a bidi override character", () => {
    const error = refusal(withElement("", "shows ‮ backwards"));
    expect(error.message).toContain("one line");
  });
});

describe("ids and keys", () => {
  it("refuses an element id the map would not know", () => {
    const error = refusal(withElement("").replace("checkout.vat", "Checkout"));
    expect(error.message).toContain("an element id is lower-case words joined by dots");
    expect(error.line).toBe(4);
  });

  it("refuses __proto__ as an unknown id", () => {
    const error = refusal(withElement("").replace("checkout.vat", "__proto__"));
    expect(error.message).toContain("unknown id __proto__");
  });

  it("refuses constructor and prototype as unknown ids", () => {
    for (const word of ["constructor", "prototype"]) {
      const error = refusal(withElement("").replace("checkout.vat", word));
      expect(error.message).toContain(`unknown id ${word}`);
    }
  });

  it("refuses an unknown key with its place in the file", () => {
    const error = refusal(withElement("    confidence: high\n"));
    // The line is the element's: the loaders name the object, and the message names the key.
    expect(error.message).toContain("confidence");
    expect(error.line).toBe(4);
  });

  it.each([
    "https://other.example/x",
    "//other.example/x",
    "/\\\\other.example",
    "yourapp://home",
    "product/coffee",
  ])("refuses a slot path that is not a path of the store: %s", (address) => {
    const text = JSON.stringify({
      version: 1,
      slots: { product: { path: address, reason: "A product page." } },
    });
    expect(refusal(text).message).toContain("a path of the store itself");
  });

  it("refuses a slot path with a control character", () => {
    const text = `version: 1
slots:
  product:
    path: "/product\\tx"
    reason: "A product page."
`;
    const error = refusal(text);
    expect(error.message).toContain("no control characters");
    expect(error.line).toBe(4);
  });
});

describe("the entry steps of a picks file", () => {
  it("refuses more than 20 steps", () => {
    const step = (id: number) => ({
      id: `step-${id}`,
      kind: "close",
      pages: "any",
      expect: { role: "dialog" },
      do: [{ press: { role: "button", name: "Close" } }],
      reason: "Closes the cover.",
    });
    const steps = Array.from({ length: 21 }, (_, index) => step(index));
    const error = refusal(JSON.stringify({ version: 1, entry: steps }));
    expect(error.message).toContain("entry is 0 to 20 steps");
  });

  it("refuses two steps with one id", () => {
    const step = `  - id: close-cover
    kind: close
    pages: any
    expect: { role: dialog }
    do: [{ press: { role: button, name: "Close" } }]
    reason: "Closes the cover."
`;
    const error = refusal(`version: 1\nentry:\n${step}${step}`);
    expect(error.message).toContain("The entry step close-cover appears twice");
  });

  it("refuses a close step that has a value, by the entry step's own rule", () => {
    const text = `version: 1
entry:
  - id: close-cover
    kind: close
    value: nope
    pages: any
    expect: { role: dialog }
    do: [{ press: { role: button, name: "Close" } }]
    reason: "Closes the cover."
`;
    expect(refusal(text).message).toContain("a close step has no value");
  });

  it("refuses a step that types, by the entry step's own rule", () => {
    const text = `version: 1
entry:
  - id: close-cover
    kind: close
    pages: any
    expect: { role: dialog }
    do: [{ type: { role: textbox }, text: "x" }]
    reason: "Closes the cover."
`;
    expect(refusal(text).message).toContain("an entry step never types");
  });
});

describe("the size and the presence of a picks file", () => {
  it("refuses more than 200 elements", () => {
    const elements: Record<string, unknown> = {};
    for (let index = 0; index < 201; index += 1) {
      elements[`page.item${index}`] = {
        page: "page",
        find: { role: "button", name: "Go" },
        reason: "A button.",
      };
    }
    expect(refusal(JSON.stringify({ version: 1, elements })).message).toContain(
      "at most 200 elements",
    );
  });

  it("refuses more than 50 slots", () => {
    const slots: Record<string, unknown> = {};
    for (let index = 0; index < 51; index += 1) {
      slots[`slot_${index}`] = { path: "/p", reason: "A page." };
    }
    expect(refusal(JSON.stringify({ version: 1, slots })).message).toContain("at most 50 slots");
  });

  it("says what an empty file may hold", () => {
    const error = refusal("");
    expect(error.message).toContain("An empty picks file");
    expect(error.message).toContain("elements, slots and entry steps");
  });

  it("refuses a file with no pick in it", () => {
    expect(refusal("version: 1\n").message).toContain("needs at least one pick");
  });
});

describe("loadPicks", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "picks-"));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("reads a good file", () => {
    const file = path.join(dir, FILE);
    fs.writeFileSync(file, GOOD_YAML);
    expect(loadPicks(file)).toEqual(parsePicks(file, GOOD_YAML));
  });

  it("refuses a missing file, because the user named it", () => {
    expect(() => loadPicks(path.join(dir, "missing.yaml"))).toThrow(FileError);
  });
});
