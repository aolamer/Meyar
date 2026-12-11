import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FileError } from "../src/files.js";
import {
  checkAnswer,
  checkShape,
  loadShape,
  MAX_SHAPE_ANSWER_BYTES,
  MAX_SHAPE_PATHS,
  type Shape,
} from "../src/signals/shape.js";

let dir: string;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-shape-"));
});

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

/** Writes a shape file in the temp folder and returns its path. */
function shapeFile(name: string, value: unknown): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, JSON.stringify(value));
  return file;
}

/** A shape nested `levels` deep: level 1 is the root object, each further level sits under `properties.a`. */
function nested(levels: number): unknown {
  let node: Record<string, unknown> = { type: "object" };
  for (let level = 1; level < levels; level += 1) node = { properties: { a: node } };
  return node;
}

describe("the keywords of the answer shape", () => {
  it("checks a single type, and a list of types", () => {
    expect(checkShape({ type: "string" }, "x")).toEqual({ errors: 0, paths: [] });
    expect(checkShape({ type: "string" }, 1)).toEqual({ errors: 1, paths: ["$"] });
    expect(checkShape({ type: ["string", "null"] }, null)).toEqual({ errors: 0, paths: [] });
    expect(checkShape({ type: ["string", "null"] }, 3)).toEqual({ errors: 1, paths: ["$"] });
  });

  it("tells integer from number, boolean and null apart", () => {
    expect(checkShape({ type: "integer" }, 3).errors).toBe(0);
    expect(checkShape({ type: "integer" }, 3.5).errors).toBe(1);
    expect(checkShape({ type: "number" }, 3.5).errors).toBe(0);
    expect(checkShape({ type: "number" }, "3").errors).toBe(1);
    expect(checkShape({ type: "boolean" }, false).errors).toBe(0);
    expect(checkShape({ type: "boolean" }, 0).errors).toBe(1);
    expect(checkShape({ type: "null" }, null).errors).toBe(0);
    expect(checkShape({ type: "null" }, undefined).errors).toBe(1);
  });

  it("does not take an array for an object, nor null for an object", () => {
    expect(checkShape({ type: "object" }, [])).toEqual({ errors: 1, paths: ["$"] });
    expect(checkShape({ type: "object" }, null)).toEqual({ errors: 1, paths: ["$"] });
    expect(checkShape({ type: "array" }, {})).toEqual({ errors: 1, paths: ["$"] });
  });

  it("counts a required field that is missing, and names it by path", () => {
    const shape: Shape = { type: "object", required: ["days", "price"] };
    expect(checkShape(shape, { days: 2 })).toEqual({ errors: 1, paths: ["$.price"] });
    expect(checkShape(shape, {})).toEqual({ errors: 2, paths: ["$.days", "$.price"] });
    expect(checkShape(shape, { days: 2, price: 9 })).toEqual({ errors: 0, paths: [] });
  });

  it("does not count an absent field that is not required", () => {
    const shape: Shape = { properties: { note: { type: "string" } } };
    expect(checkShape(shape, {})).toEqual({ errors: 0, paths: [] });
  });

  it("checks a present property against its type, by path", () => {
    const shape: Shape = { type: "object", properties: { days: { type: "integer" } } };
    expect(checkShape(shape, { days: "2" })).toEqual({ errors: 1, paths: ["$.days"] });
    expect(checkShape(shape, { days: 2 })).toEqual({ errors: 0, paths: [] });
  });

  it("checks every item of an array, with its index in the path", () => {
    const shape: Shape = {
      type: "object",
      required: ["items"],
      properties: {
        items: {
          type: "array",
          items: { type: "object", required: ["price"], properties: { price: { type: "number" } } },
        },
      },
    };
    const answer = { items: [{ price: 1 }, { price: "2" }, {}] };
    expect(checkShape(shape, answer)).toEqual({
      errors: 2,
      paths: ["$.items[1].price", "$.items[2].price"],
    });
  });

  it("does not check items of a value that is not an array", () => {
    const shape: Shape = { items: { type: "number" } };
    expect(checkShape(shape, { 0: "x" })).toEqual({ errors: 0, paths: [] });
  });

  it("writes a name that is not a plain word in brackets", () => {
    const shape: Shape = { required: ["unit price"] };
    expect(checkShape(shape, {})).toEqual({ errors: 1, paths: ['$["unit price"]'] });
  });

  it("lists at most 20 paths but counts every failure", () => {
    const required = Array.from({ length: 25 }, (_, i) => `f${i}`);
    const result = checkShape({ required }, {});
    expect(result.errors).toBe(25);
    expect(result.paths).toHaveLength(MAX_SHAPE_PATHS);
    expect(result.paths[0]).toBe("$.f0");
  });
});

describe("loading a shape file", () => {
  it("reads a shape that uses the four keywords", () => {
    const file = shapeFile("ok.json", {
      type: "object",
      required: ["days"],
      properties: {
        days: { type: ["integer", "null"] },
        rows: { type: "array", items: { type: "string" } },
      },
    });
    const shape = loadShape(file);
    expect(checkShape(shape, { days: 3, rows: ["a"] })).toEqual({ errors: 0, paths: [] });
    expect(checkShape(shape, { days: "3" }).paths).toEqual(["$.days"]);
  });

  it.each([
    ["$ref", { $ref: "#/x" }],
    ["minLength", { type: "string", minLength: 2 }],
    ["enum", { enum: ["a"] }],
    ["additionalProperties", { type: "object", additionalProperties: false }],
    ["description", { description: "a note" }],
  ])("refuses the keyword %s, naming the file and the keyword", (keyword, body) => {
    const file = shapeFile(`refuse-${keyword.replace(/\W/g, "")}.json`, body);
    expect(() => loadShape(file)).toThrow(FileError);
    expect(() => loadShape(file)).toThrow(file);
    expect(() => loadShape(file)).toThrow(`"${keyword}"`);
  });

  it("refuses a keyword deep inside the shape, and points at its line", () => {
    const file = path.join(dir, "deep-refuse.json");
    fs.writeFileSync(
      file,
      '{\n  "type": "object",\n  "properties": {\n    "price": {\n      "type": "number",\n      "minimum": 0\n    }\n  }\n}\n',
    );
    try {
      loadShape(file);
      expect.unreachable("a keyword outside the subset must be refused");
    } catch (error) {
      expect(error).toBeInstanceOf(FileError);
      expect((error as FileError).line).toBe(6);
      expect((error as Error).message).toContain('"minimum"');
    }
  });

  it("refuses an unknown type name", () => {
    expect(() => loadShape(shapeFile("type-bad.json", { type: "date" }))).toThrow(FileError);
    expect(() => loadShape(shapeFile("type-dup.json", { type: ["string", "string"] }))).toThrow(
      FileError,
    );
  });

  it("accepts a shape nested exactly six levels deep, and refuses seven", () => {
    expect(() => loadShape(shapeFile("depth-6.json", nested(6)))).not.toThrow();
    const seven = shapeFile("depth-7.json", nested(7));
    expect(() => loadShape(seven)).toThrow(FileError);
    expect(() => loadShape(seven)).toThrow("deeper than 6");
  });

  it("counts items towards the depth limit too", () => {
    let node: unknown = { type: "string" };
    for (let level = 1; level < 7; level += 1) node = { items: node };
    expect(() => loadShape(shapeFile("items-7.json", node))).toThrow("deeper than 6");
  });

  it("refuses a file that cannot be read, and one that is not an object", () => {
    expect(() => loadShape(path.join(dir, "missing.json"))).toThrow(FileError);
    expect(() => loadShape(shapeFile("list.json", ["string"]))).toThrow(FileError);
  });
});

describe("checking an answer", () => {
  const shape: Shape = {
    type: "object",
    required: ["price"],
    properties: { price: { type: "number" } },
  };

  it("checks a JSON answer", () => {
    expect(checkAnswer(shape, "application/json", '{"price":3}')).toEqual({ errors: 0, paths: [] });
    expect(checkAnswer(shape, "application/json; charset=utf-8", '{"price":"3"}')).toEqual({
      errors: 1,
      paths: ["$.price"],
    });
  });

  it("checks any content type that names JSON, in any case", () => {
    expect(checkAnswer(shape, "application/problem+json", "{}")?.errors).toBe(1);
    expect(checkAnswer(shape, "Application/JSON", "{}")?.errors).toBe(1);
  });

  it("does not check an answer that is not JSON, and says so with null", () => {
    expect(checkAnswer(shape, "text/html", "<html></html>")).toBeNull();
    expect(checkAnswer(shape, null, '{"price":"x"}')).toBeNull();
  });

  it("checks an answer under 1 MB and not one at or above it", () => {
    const padding = "x".repeat(MAX_SHAPE_ANSWER_BYTES - 40);
    const under = `{"price":1,"pad":"${padding}"}`;
    expect(Buffer.byteLength(under, "utf8")).toBeLessThan(MAX_SHAPE_ANSWER_BYTES);
    expect(checkAnswer(shape, "application/json", under)).toEqual({ errors: 0, paths: [] });

    const over = `{"price":1,"pad":"${padding}xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"}`;
    expect(Buffer.byteLength(over, "utf8")).toBeGreaterThanOrEqual(MAX_SHAPE_ANSWER_BYTES);
    expect(checkAnswer(shape, "application/json", over)).toBeNull();
  });

  it("counts invalid JSON as one error at $", () => {
    expect(checkAnswer(shape, "application/json", '{"price":')).toEqual({
      errors: 1,
      paths: ["$"],
    });
    expect(checkAnswer(shape, "application/json", "")).toEqual({ errors: 1, paths: ["$"] });
  });

  it("never returns a value from the answer, even when it fails", () => {
    const secret = "SECRET-PRICE-TEXT-7731";
    const result = checkAnswer(
      shape,
      "application/json",
      `{"price":"${secret}","extra":"${secret}"}`,
    );
    expect(result).toEqual({ errors: 1, paths: ["$.price"] });
    expect(JSON.stringify(result)).not.toContain(secret);

    const broken = checkAnswer(shape, "application/json", `{"price": ${secret}`);
    expect(JSON.stringify(broken)).not.toContain(secret);
  });
});
