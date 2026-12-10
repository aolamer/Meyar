import { describe, expect, it } from "vitest";
import {
  EvaluationError,
  ExpressionError,
  evaluateExpression,
  namesIn,
  parseExpression,
} from "../src/expr/expr.js";

function run(text: string, values: Record<string, number> = {}): number {
  return evaluateExpression(parseExpression(text), new Map(Object.entries(values)));
}

describe("expression language", () => {
  it("follows the usual order of operations", () => {
    expect(run("1 + 2 * 3")).toBe(7);
    expect(run("(1 + 2) * 3")).toBe(9);
    expect(run("10 - 4 - 3")).toBe(3);
    expect(run("8 / 4 / 2")).toBe(1);
    expect(run("-2 * -3")).toBe(6);
    expect(run(".5 + 0.25")).toBe(0.75);
  });

  it("reads dotted element names and constants", () => {
    const values = { "checkout.total": 83, rate: 0.15 };
    const result = run("checkout.total * rate / (1 + rate)", values);
    expect(result).toBeCloseTo(10.826, 3);
    expect(namesIn(parseExpression("checkout.total * rate / (1 + rate)"))).toEqual([
      "checkout.total",
      "rate",
    ]);
  });

  it("has round, abs, min and max", () => {
    expect(run("round(10.8261, 2)")).toBe(10.83);
    expect(run("round(2.5)")).toBe(3);
    expect(run("abs(-4)")).toBe(4);
    expect(run("min(3, 1, 2)")).toBe(1);
    expect(run("max(3, 1, 2)")).toBe(3);
  });

  it("rejects text that is not the language, at an offset", () => {
    for (const text of ["", "1 +", "(1", "1 2", "a b", "1 ; 2", "x[0]", "`1`", "1 ** 2", "$a"]) {
      expect(() => parseExpression(text), text).toThrow(ExpressionError);
    }
    expect(() => parseExpression("1 + @")).toThrow(/Unexpected character "@"/u);
    try {
      parseExpression("1 + @");
    } catch (error) {
      expect((error as ExpressionError).offset).toBe(4);
    }
  });

  it("has no way to reach code: calls, members and strings are refused", () => {
    for (const text of [
      "process.exit(1)",
      "constructor.constructor('return 1')()",
      "'a'",
      "a.b()",
      "eval(1)",
      "round(1, 2, 3)",
      "abs()",
    ]) {
      expect(() => parseExpression(text), text).toThrow(ExpressionError);
    }
  });

  it("limits length and nesting", () => {
    expect(() => parseExpression(`${"1+".repeat(200)}1`)).toThrow(/longer than/u);
    expect(() => parseExpression(`${"(".repeat(30)}1${")".repeat(30)}`)).toThrow(/nest/u);
  });

  it("fails evaluation for a missing value, division by zero and non-finite results", () => {
    expect(() => run("a + 1")).toThrow(EvaluationError);
    expect(() => run("1 / 0")).toThrow(/Division by zero/u);
    expect(() => run("1 / (2 - 2)")).toThrow(EvaluationError);
    expect(() => run("a * 1e999".replace("1e999", "1"), { a: Number.POSITIVE_INFINITY })).toThrow(
      /finite/u,
    );
  });
});
