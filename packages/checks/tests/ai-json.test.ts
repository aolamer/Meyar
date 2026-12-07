import { describe, expect, it } from "vitest";
import { MAX_ANSWER_CHARS, MAX_DEPTH, parseModelJson } from "../src/ai/client/json.js";

describe("the strict reader of a model's answer", () => {
  it("reads plain JSON", () => {
    expect(parseModelJson('{"a":[1,2,{"b":null}],"c":"x","d":true,"e":-1.5e2}')).toEqual({
      ok: true,
      json: { a: [1, 2, { b: null }], c: "x", d: true, e: -150 },
    });
  });

  it("reads strings by the standard: escapes and non-ASCII text", () => {
    const result = parseModelJson('{"note":"line\\nbreak \\u0627\\"q\\" ا"}');
    expect(result).toEqual({ ok: true, json: { note: 'line\nbreak ا"q" ا' } });
  });

  it("removes one surrounding code fence and nothing else", () => {
    expect(parseModelJson('```json\n{"a":1}\n```')).toEqual({ ok: true, json: { a: 1 } });
    expect(parseModelJson('```\n{"a":1}\n```')).toEqual({ ok: true, json: { a: 1 } });
    expect(parseModelJson('Here it is: {"a":1}').ok).toBe(false);
    expect(parseModelJson('{"a":1} and more').ok).toBe(false);
  });

  it("refuses a duplicated key, at any depth", () => {
    expect(parseModelJson('{"a":1,"a":2}').ok).toBe(false);
    expect(parseModelJson('{"x":{"a":1,"b":2,"a":3}}').ok).toBe(false);
    expect(parseModelJson('{"x":[{"a":1,"a":1}]}').ok).toBe(false);
  });

  it("keeps a key called __proto__ as data, never as a prototype", () => {
    const result = parseModelJson('{"__proto__":{"polluted":true}}');
    expect(result.ok).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("refuses nesting deeper than the limit and accepts the limit itself", () => {
    const deep = (levels: number) => "[".repeat(levels) + "]".repeat(levels);
    expect(parseModelJson(deep(MAX_DEPTH + 1)).ok).toBe(true);
    expect(parseModelJson(deep(MAX_DEPTH + 2)).ok).toBe(false);
    expect(parseModelJson(deep(10_000)).ok).toBe(false);
  });

  it("refuses an answer longer than the limit", () => {
    expect(parseModelJson(`"${"a".repeat(MAX_ANSWER_CHARS)}"`).ok).toBe(false);
  });

  it("refuses text that is not JSON", () => {
    for (const text of [
      "",
      "nope",
      "{",
      '{"a":}',
      "[1,]",
      '{"a":1,}',
      "{'a':1}",
      "NaN",
      "01",
      "1.",
      '"open',
      '{"a" 1}',
    ]) {
      expect(parseModelJson(text).ok, text).toBe(false);
    }
  });
});
