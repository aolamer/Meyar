import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FileError } from "../src/files.js";
import { loadPack, loadRuleText } from "../src/pack/load.js";
import { ElementsFileSchema } from "../src/pack/schema.js";

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A copy of the real pack with elements.yaml replaced. */
function packWithElements(text: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-pack-"));
  created.push(dir);
  fs.cpSync(REAL_PACK, dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "elements.yaml"), text);
  return dir;
}

const ELEMENTS = new Map([
  ["signals.failed_calls", { type: "signal" as const, signal: "failed_calls" as const }],
]) as never;
const NO_CONSTANTS = new Map<string, number>();

describe("a signal element", () => {
  it("accepts a signal that names its kind", () => {
    const parsed = ElementsFileSchema.safeParse({
      version: 1,
      elements: { "signals.failed_calls": { type: "signal", signal: "failed_calls" } },
    });
    expect(parsed.success).toBe(true);
  });

  it("is refused without a signal", () => {
    const parsed = ElementsFileSchema.safeParse({
      version: 1,
      elements: { "signals.failed_calls": { type: "signal" } },
    });
    expect(parsed.success).toBe(false);
  });

  it("is refused with a signal name that is not one of the two kinds", () => {
    const parsed = ElementsFileSchema.safeParse({
      version: 1,
      elements: { "signals.x": { type: "signal", signal: "network" } },
    });
    expect(parsed.success).toBe(false);
  });

  it("refuses a signal on any other element type", () => {
    const parsed = ElementsFileSchema.safeParse({
      version: 1,
      elements: { "checkout.total": { type: "money", signal: "failed_calls" } },
    });
    expect(parsed.success).toBe(false);
  });
});

describe("a rule that names a call", () => {
  const rule = (measure: string, extra = "") => `id: project.delivery-estimate
title:
  ar: تقدير التوصيل يجيب
  en: The delivery estimate answers
needs: [call.delivery_estimate]
measure: ${measure}
expect: { at_most: 299 }
severity: advice
${extra}`;
  const load = (text: string) =>
    loadRuleText(
      "rules/project.delivery-estimate.yaml",
      text,
      new Map() as never,
      NO_CONSTANTS,
      "project",
    );

  it("loads with no elements.yaml entry, measured as its status", () => {
    const loaded = load(rule("{ element: call.delivery_estimate, as: status }"));
    expect(loaded.measure).toEqual({ element: "call.delivery_estimate", as: "status" });
    expect(loaded.needs[0]?.layer).toBe("browser");
  });

  it("uses made as its bare reading when it is measured by id", () => {
    const text = `id: project.delivery-estimate
title:
  ar: تقدير
  en: Estimate
needs: [call.delivery_estimate]
measure: call.delivery_estimate
expect: { equals: 1 }
severity: advice
`;
    expect(load(text).measure.as).toBe("made");
  });

  it("refuses a reading a call does not have", () => {
    expect(() => load(rule("{ element: call.delivery_estimate, as: value }"))).toThrow(FileError);
    expect(() => load(rule("{ element: call.delivery_estimate, as: order }"))).toThrow(FileError);
  });

  it("refuses a zero reading, which a call has not", () => {
    const text = `id: project.delivery-estimate
title:
  ar: تقدير
  en: Estimate
needs:
  - element: call.delivery_estimate
    if_zero: not_applicable
measure: { element: call.delivery_estimate, as: made }
expect: { equals: 1 }
severity: advice
`;
    expect(() => load(text)).toThrow(/no zero reading/u);
  });

  it("refuses the tracking-only readings", () => {
    for (const as of ["times", "matches", "before_consent"]) {
      expect(() => load(rule(`{ element: call.delivery_estimate, as: ${as} }`))).toThrow(FileError);
    }
  });
});

describe("a rule that names a signal", () => {
  it("loads its failed calls as a signal reading", () => {
    const text = `id: signals.failed-calls
title:
  ar: لا يفشل طلب
  en: No call fails
needs: [signals.failed_calls]
measure: { element: signals.failed_calls, as: failed_calls }
expect: { at_most: 0 }
severity: advice
applies_to: { platforms: [web] }
`;
    const loaded = loadRuleText("rules/signals.failed-calls.yaml", text, ELEMENTS, NO_CONSTANTS);
    expect(loaded.measure.as).toBe("failed_calls");
  });
});

describe("elements.yaml and call ids", () => {
  it("refuses an entry whose id starts with call., naming the file and the line", () => {
    const dir = packWithElements(
      "version: 1\nelements:\n  checkout.total:\n    type: money\n  call.delivery_estimate:\n    type: text\n",
    );
    let error: unknown;
    try {
      loadPack(dir);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(FileError);
    // The line of the entry's value, as the other element errors report it.
    expect((error as FileError).line).toBe(6);
    expect((error as FileError).message).toMatch(/built-in call/u);
  });
});
