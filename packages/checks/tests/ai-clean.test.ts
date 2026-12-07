import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { cleanNote, cleanReview } from "../src/ai/clean.js";
import { instructionsSha256, reviewInstructions } from "../src/ai/instructions.js";
import {
  MAX_FINDINGS_PER_PICTURE,
  MAX_NOTE_CHARS,
  MAX_NOTE_CHARS_NON_OTHER,
  REVIEW_SCHEMA,
} from "../src/ai/schema.js";
import { FINDING_CATEGORIES } from "../src/report/ai-files.js";

const finding = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  category: "layout_breaks",
  has_region: true,
  x: 0.1,
  y: 0.2,
  w: 0.3,
  h: 0.4,
  note: "The label is cut off.",
  ...overrides,
});

const answer = (findings: unknown[], nothingWrong = false): Record<string, unknown> => ({
  nothing_wrong: nothingWrong,
  findings,
});

describe("cleanReview: the shape of the whole answer", () => {
  it.each([
    ["null", null],
    ["a string", "text"],
    ["a number", 5],
    ["an array", []],
    ["an object without findings", { nothing_wrong: true }],
    ["an object with a non-boolean nothing_wrong", { nothing_wrong: "no", findings: [] }],
    ["an object with findings that is not an array", { nothing_wrong: false, findings: {} }],
    ["an object with findings that is a string", { nothing_wrong: false, findings: "x" }],
  ])("refuses %s as unusable", (_label, json) => {
    expect(cleanReview(json)).toEqual({ usable: false });
  });

  it("reads only the two named keys and ignores extra keys", () => {
    const json = { nothing_wrong: true, findings: [], extra: "anything" };
    expect(cleanReview(json)).toEqual({
      usable: true,
      answer: { findings: [], reportedNothing: true, droppedCategory: 0, droppedExtra: 0 },
    });
  });

  it("never reads an extra key, even one that would throw", () => {
    const json = { nothing_wrong: true, findings: [] };
    Object.defineProperty(json, "other", {
      enumerable: true,
      get() {
        throw new Error("read");
      },
    });
    expect(cleanReview(json).usable).toBe(true);
  });

  it("never throws, whatever it is given", () => {
    const hostile = {
      nothing_wrong: false,
      findings: new Proxy([], {
        get() {
          throw new Error("hostile");
        },
      }),
    };
    expect(() => cleanReview(hostile)).not.toThrow();
    expect(cleanReview(hostile)).toEqual({ usable: false });
  });
});

describe("cleanReview: the shape of each finding", () => {
  it.each([
    ["a finding that is not an object", [5]],
    ["a finding that is null", [null]],
    ["a finding that is an array", [[]]],
    ["has_region that is not a boolean", [finding({ has_region: "yes" })]],
    ["x that is a string", [finding({ x: "0.1" })]],
    ["y that is missing", [finding({ y: undefined })]],
    ["w that is null", [finding({ w: null })]],
    ["note that is not a string", [finding({ note: 12 })]],
  ])("makes the whole answer unusable for %s", (_label, findings) => {
    expect(cleanReview(answer(findings))).toEqual({ usable: false });
  });

  it("accepts Infinity as a number and then drops the region", () => {
    const result = cleanReview(answer([finding({ x: Infinity })]));
    expect(result).toEqual({
      usable: true,
      answer: {
        findings: [{ category: "layout_breaks", region: null, note: "The label is cut off." }],
        reportedNothing: false,
        droppedCategory: 0,
        droppedExtra: 0,
      },
    });
  });
});

describe("cleanReview: categories", () => {
  it("keeps every category in the list exactly as written", () => {
    const findings = FINDING_CATEGORIES.map((category) => finding({ category }));
    const result = cleanReview(answer(findings.slice(0, MAX_FINDINGS_PER_PICTURE)));
    expect(result.usable && result.answer.findings.map((f) => f.category)).toEqual(
      FINDING_CATEGORIES.slice(0, MAX_FINDINGS_PER_PICTURE),
    );
  });

  it.each([
    ["another case", "Dead_End"],
    ["upper case", "DEAD_END"],
    ["trailing space", "dead_end "],
    ["an unknown name", "spelling"],
    ["a number", 3],
    ["null", null],
  ])("drops a finding with a category in %s and counts it", (_label, category) => {
    const result = cleanReview(answer([finding({ category }), finding()]));
    expect(result).toEqual({
      usable: true,
      answer: {
        findings: [
          { category: "layout_breaks", region: expect.anything(), note: "The label is cut off." },
        ],
        reportedNothing: false,
        droppedCategory: 1,
        droppedExtra: 0,
      },
    });
  });

  it("never moves a wrong category to other", () => {
    const result = cleanReview(answer([finding({ category: "unknown" })]));
    expect(result).toEqual({
      usable: true,
      answer: { findings: [], reportedNothing: false, droppedCategory: 1, droppedExtra: 0 },
    });
  });
});

describe("cleanReview: regions", () => {
  const regionOf = (overrides: Record<string, unknown>) => {
    const result = cleanReview(answer([finding(overrides)]));
    if (!result.usable) throw new Error("the answer should be usable");
    return result.answer.findings[0]?.region;
  };

  it("keeps a valid region as it is", () => {
    expect(regionOf({})).toEqual({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 });
  });

  it("rounds each number to three decimals", () => {
    expect(regionOf({ x: 0.12345, y: 0.98765, w: 0.0104, h: 0.0106 })).toEqual({
      x: 0.123,
      y: 0.988,
      w: 0.01,
      h: 0.011,
    });
  });

  it.each([
    ["a negative x", { x: -0.001 }],
    ["a negative y", { y: -0.5 }],
    ["a zero w", { w: 0 }],
    ["a negative h", { h: -0.2 }],
    ["an infinite w", { w: Infinity }],
    ["a minus infinite x", { x: -Infinity }],
    ["x plus w over 1", { x: 0.5, w: 0.50001 }],
    ["y plus h over 1", { y: 0.9, h: 0.2 }],
    ["has_region false", { has_region: false }],
  ])("drops only the region for %s and keeps the finding", (_label, overrides) => {
    const result = cleanReview(answer([finding(overrides)]));
    expect(result).toEqual({
      usable: true,
      answer: {
        findings: [{ category: "layout_breaks", region: null, note: "The label is cut off." }],
        reportedNothing: false,
        droppedCategory: 0,
        droppedExtra: 0,
      },
    });
  });

  it("accepts a region that touches the edge exactly", () => {
    expect(regionOf({ x: 0.5, w: 0.5 })).toEqual({ x: 0.5, y: 0.2, w: 0.5, h: 0.4 });
  });

  it("accepts a region that is over the edge only within the tolerance", () => {
    expect(regionOf({ x: 0.5, w: 0.5000000001 })).not.toBeNull();
  });

  it("treats negative zero as zero for x and keeps the region", () => {
    const region = regionOf({ x: -0 });
    expect(region).toEqual({ x: 0, y: 0.2, w: 0.3, h: 0.4 });
    expect(Object.is(region?.x, 0)).toBe(true);
  });

  it("drops the region for a negative zero width", () => {
    expect(regionOf({ w: -0 })).toBeNull();
  });

  it("drops a sliver that rounds to no area, and one that rounds past the edge", () => {
    expect(regionOf({ x: 0.9996, w: 0.0003 })).toBeNull();
    expect(regionOf({ y: 0.5, h: 0.0004 })).toBeNull();
    expect(regionOf({ x: 0.9995, w: 0.0005 })).toBeNull();
  });

  it("keeps the finding when it drops a region that rounds away", () => {
    const result = cleanReview(answer([finding({ x: 0.9996, w: 0.0003 })]));
    expect(result).toEqual({
      usable: true,
      answer: expect.objectContaining({
        findings: [{ category: "layout_breaks", region: null, note: "The label is cut off." }],
      }),
    });
  });
});

describe("cleanNote", () => {
  it("removes bidirectional overrides, isolates and invisible characters", () => {
    const note = "a‮b‭c⁦d⁩e؜f​g‎h‏i﻿j";
    expect(cleanNote(note, "other")).toBe("abcdefghij");
  });

  it("folds line breaks and tabs into single spaces", () => {
    expect(cleanNote("a\r\n\tb\n\n  c", "other")).toBe("a b c");
  });

  it("removes control characters, including NUL and the C1 range", () => {
    expect(cleanNote("a\u0000b\u0007c\u007Fd\u009Fe", "other")).toBe("abcde");
  });

  it("trims the ends", () => {
    expect(cleanNote("   hi   ", "other")).toBe("hi");
  });

  it("keeps an empty note as an empty string", () => {
    expect(cleanNote("​ \t\n", "other")).toBe("");
  });

  it("leaves markup as it is, neither escaped nor removed", () => {
    const markup = "<script>alert(1)</script> & <b>x</b>";
    expect(cleanNote(markup, "dead_end")).toBe(markup);
  });

  it("returns a markup note as the character cleaning alone leaves it", () => {
    const raw = "‮<script>alert(1)</script>​";
    expect(cleanNote(raw, "other")).toBe("<script>alert(1)</script>");
  });

  it("cuts an other note at 240 characters", () => {
    expect(cleanNote("x".repeat(1000), "other")).toBe("x".repeat(MAX_NOTE_CHARS));
  });

  it("cuts every other category at 120 characters", () => {
    expect(cleanNote("x".repeat(1000), "layout_breaks")).toBe("x".repeat(MAX_NOTE_CHARS_NON_OTHER));
  });

  it("counts code points, never splitting a surrogate pair", () => {
    const note = `${"a".repeat(119)}\u{1F600}b`;
    expect(cleanNote(note, "layout_breaks")).toBe(`${"a".repeat(119)}\u{1F600}`);
  });

  it("does not leave a lone high surrogate when the raw cut falls inside a pair", () => {
    const note = `${"a".repeat(3999)}\u{1F600}`;
    expect(cleanNote(note, "other")).toBe("a".repeat(240));
  });

  it("cuts a 10 MB note quickly and returns at most the limit", () => {
    const start = Date.now();
    const result = cleanNote("a".repeat(10_000_000), "other");
    expect(result).toBe("a".repeat(240));
    expect(Date.now() - start).toBeLessThan(1000);
  });
});

describe("cleanReview: notes inside a finding", () => {
  it("cleans the note of a kept finding by its category", () => {
    const result = cleanReview(answer([finding({ category: "other", note: "y".repeat(500) })]));
    expect(result.usable && result.answer.findings[0]?.note).toBe("y".repeat(MAX_NOTE_CHARS));
  });

  it("cuts a non-other note inside a finding at 120", () => {
    const result = cleanReview(answer([finding({ category: "dead_end", note: "z".repeat(500) })]));
    expect(result.usable && result.answer.findings[0]?.note).toBe(
      "z".repeat(MAX_NOTE_CHARS_NON_OTHER),
    );
  });
});

describe("cleanReview: the limit of findings per picture", () => {
  it("keeps 6 findings as 5 and counts one extra", () => {
    const findings = Array.from({ length: 6 }, (_, i) => finding({ note: `n${i}` }));
    const result = cleanReview(answer(findings));
    expect(result.usable && result.answer.findings.map((f) => f.note)).toEqual([
      "n0",
      "n1",
      "n2",
      "n3",
      "n4",
    ]);
    expect(result.usable && result.answer.droppedExtra).toBe(1);
  });

  it("keeps 12 findings as 5 and counts seven extra", () => {
    const findings = Array.from({ length: 12 }, () => finding());
    const result = cleanReview(answer(findings));
    expect(result.usable && result.answer.findings).toHaveLength(5);
    expect(result.usable && result.answer.droppedExtra).toBe(7);
  });

  it("drops wrong categories before it applies the limit", () => {
    const findings = [
      finding({ category: "bad" }),
      finding({ category: "bad" }),
      ...Array.from({ length: 5 }, (_, i) => finding({ note: `n${i}` })),
    ];
    const result = cleanReview(answer(findings));
    expect(result.usable && result.answer).toMatchObject({ droppedCategory: 2, droppedExtra: 0 });
    expect(result.usable && result.answer.findings).toHaveLength(5);
  });

  it("looks at no more than the first 200 entries of a huge array", () => {
    const findings = Array.from({ length: 100_000 }, () => finding());
    const start = Date.now();
    const result = cleanReview(answer(findings));
    expect(Date.now() - start).toBeLessThan(1000);
    expect(result.usable && result.answer.findings).toHaveLength(MAX_FINDINGS_PER_PICTURE);
    expect(result.usable && result.answer.droppedExtra).toBe(195);
  });

  it("does not inspect an entry beyond the first 200", () => {
    const findings: unknown[] = Array.from({ length: 300 }, () => finding());
    findings[250] = 5;
    expect(cleanReview(answer(findings)).usable).toBe(true);
  });

  it("does inspect an entry within the first 200", () => {
    const findings: unknown[] = Array.from({ length: 300 }, () => finding());
    findings[150] = 5;
    expect(cleanReview(answer(findings))).toEqual({ usable: false });
  });
});

describe("cleanReview: reportedNothing", () => {
  it("is true for an empty list with nothing_wrong true", () => {
    const result = cleanReview(answer([], true));
    expect(result.usable && result.answer.reportedNothing).toBe(true);
  });

  it("is true for an empty list even when nothing_wrong is false", () => {
    const result = cleanReview(answer([], false));
    expect(result.usable && result.answer.reportedNothing).toBe(true);
  });

  it("is false when a finding is kept, whatever nothing_wrong says", () => {
    const result = cleanReview(answer([finding()], true));
    expect(result.usable && result.answer.reportedNothing).toBe(false);
  });

  it("is false when a finding was dropped for its category", () => {
    const result = cleanReview(answer([finding({ category: "bad" })], true));
    expect(result.usable && result.answer).toMatchObject({
      reportedNothing: false,
      droppedCategory: 1,
    });
  });

  it("is false when findings were dropped for the limit", () => {
    const findings = Array.from({ length: 6 }, () => finding());
    const result = cleanReview(answer(findings, true));
    expect(result.usable && result.answer).toMatchObject({
      reportedNothing: false,
      droppedExtra: 1,
    });
  });
});

describe("reviewInstructions and instructionsSha256", () => {
  it("differs between ar and en", () => {
    expect(reviewInstructions("ar")).not.toBe(reviewInstructions("en"));
  });

  it("names the notes language of each", () => {
    expect(reviewInstructions("en")).toContain("English");
    expect(reviewInstructions("ar")).toContain("Arabic");
  });

  it("names each of the six categories", () => {
    for (const category of FINDING_CATEGORIES) {
      expect(reviewInstructions("en")).toContain(category);
      expect(reviewInstructions("ar")).toContain(category);
    }
  });

  it("contains no web address", () => {
    expect(reviewInstructions("en")).not.toMatch(/https?:\/\//u);
  });

  it("is stable from one call to the next", () => {
    expect(reviewInstructions("en")).toBe(reviewInstructions("en"));
  });

  it("gives a 64 hex digit sha256 equal to the hash of the text", () => {
    const digest = instructionsSha256("en");
    expect(digest).toMatch(/^[0-9a-f]{64}$/u);
    expect(digest).toBe(createHash("sha256").update(reviewInstructions("en")).digest("hex"));
    expect(instructionsSha256("ar")).toBe(
      createHash("sha256").update(reviewInstructions("ar")).digest("hex"),
    );
  });
});

describe("REVIEW_SCHEMA", () => {
  it("deep-equals the schema of contracts/model-interface.md section 4", () => {
    expect(REVIEW_SCHEMA).toEqual({
      type: "object",
      additionalProperties: false,
      required: ["nothing_wrong", "findings"],
      properties: {
        nothing_wrong: { type: "boolean" },
        findings: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["category", "has_region", "x", "y", "w", "h", "note"],
            properties: {
              category: {
                type: "string",
                enum: [
                  "cut_off_or_overlap",
                  "not_translated",
                  "layout_breaks",
                  "confusing_wording",
                  "dead_end",
                  "other",
                ],
              },
              has_region: { type: "boolean" },
              x: { type: "number" },
              y: { type: "number" },
              w: { type: "number" },
              h: { type: "number" },
              note: { type: "string" },
            },
          },
        },
      },
    });
  });

  it("names the six categories and closes both levels", () => {
    const text = JSON.stringify(REVIEW_SCHEMA);
    for (const category of FINDING_CATEGORIES) {
      expect(text).toContain(`"${category}"`);
    }
    const top = REVIEW_SCHEMA as { additionalProperties: unknown };
    expect(top.additionalProperties).toBe(false);
    const items = (
      REVIEW_SCHEMA as { properties: { findings: { items: { additionalProperties: unknown } } } }
    ).properties.findings.items;
    expect(items.additionalProperties).toBe(false);
  });
});
