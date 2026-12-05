import { describe, expect, it } from "vitest";
import {
  AGENT_TOOLS,
  AMOUNT_ROLES,
  parseToolRequest,
  REPORT_KINDS,
  REPORT_ROLES,
} from "../src/agent/tools.js";
import { REASON_CODES } from "../src/report/model.js";

type JsonSchema = {
  type?: string | string[];
  enum?: unknown[];
  items?: JsonSchema;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: unknown;
};

const SECRET = "SECRET-VALUE-123";

function toolNamed(name: string) {
  const tool = AGENT_TOOLS.find((candidate) => candidate.name === name);
  if (tool === undefined) throw new Error(`No tool named ${name}`);
  return tool;
}

function schemaOf(name: string): JsonSchema {
  return toolNamed(name).input_schema as unknown as JsonSchema;
}

function strictnessProblems(schema: JsonSchema, path: string): string[] {
  const problems: string[] = [];
  if (schema.type === "object") {
    const properties = schema.properties ?? {};
    const keys = Object.keys(properties).sort();
    if (schema.additionalProperties !== false) {
      problems.push(`${path}: additionalProperties is not false`);
    }
    const required = [...(schema.required ?? [])].sort();
    if (JSON.stringify(required) !== JSON.stringify(keys)) {
      problems.push(`${path}: required does not list every property`);
    }
    for (const key of keys) {
      problems.push(...strictnessProblems(properties[key] ?? {}, `${path}.${key}`));
    }
  }
  if (schema.items !== undefined) {
    problems.push(...strictnessProblems(schema.items, `${path}[]`));
  }
  return problems;
}

function propertyNames(schema: JsonSchema): string[] {
  const names = Object.keys(schema.properties ?? {});
  for (const child of Object.values(schema.properties ?? {})) {
    names.push(...propertyNames(child));
  }
  if (schema.items !== undefined) names.push(...propertyNames(schema.items));
  return names;
}

describe("agent tool schemas", () => {
  it("exposes exactly the seven tools of the contract", () => {
    expect(AGENT_TOOLS.map((tool) => tool.name).sort()).toEqual([
      "back",
      "click",
      "finish",
      "look",
      "report",
      "select",
      "type",
    ]);
  });

  it("marks every tool strict, with a closed object schema that requires every property", () => {
    for (const tool of AGENT_TOOLS) {
      expect(tool.strict, tool.name).toBe(true);
      expect(tool.input_schema.type, tool.name).toBe("object");
      expect(strictnessProblems(schemaOf(tool.name), tool.name), tool.name).toEqual([]);
    }
  });

  it("expresses an optional finish reason as a nullable required property", () => {
    const reason = schemaOf("finish").properties?.reason;
    expect(reason?.type).toEqual(["string", "null"]);
    expect(reason?.enum).toContain(null);
  });

  it("gives the back tool no input", () => {
    expect(toolNamed("back").input_schema).toMatchObject({
      type: "object",
      properties: {},
      required: [],
      additionalProperties: false,
    });
  });

  it("gives no tool a URL, a script, a key, a press or a payment", () => {
    const forbidden = /url|script|key|press|pay|code|eval|navigate|goto|href|path|open/i;
    for (const tool of AGENT_TOOLS) {
      expect(forbidden.test(tool.name), tool.name).toBe(false);
      for (const name of propertyNames(schemaOf(tool.name))) {
        expect(forbidden.test(name), `${tool.name}.${name}`).toBe(false);
      }
    }
  });

  it("offers the report kinds and roles the checks need, with the seven amount roles", () => {
    for (const kind of ["amounts", "sort_control", "policy_link", "products"]) {
      expect(REPORT_KINDS).toContain(kind);
    }
    expect([...AMOUNT_ROLES]).toEqual([
      "line_item",
      "product_price",
      "shipping",
      "fee",
      "discount",
      "vat",
      "total",
    ]);
    expect([...REPORT_ROLES]).toEqual([...AMOUNT_ROLES, "other"]);
    const report = schemaOf("report");
    const refs = report.properties?.refs;
    expect(refs?.items?.properties?.role?.enum).toEqual([...REPORT_ROLES]);
    expect(report.properties?.kind?.enum).toEqual([...REPORT_KINDS]);
  });
});

describe("parseToolRequest", () => {
  it("accepts well-formed input for every tool", () => {
    expect(parseToolRequest("click", { ref: "e5", intent: "add to cart" })).toEqual({
      ok: true,
      request: { name: "click", ref: "e5", intent: "add to cart" },
    });
    expect(parseToolRequest("type", { ref: "f1e3", value: "{{phone}}" })).toEqual({
      ok: true,
      request: { name: "type", ref: "f1e3", value: "{{phone}}" },
    });
    expect(parseToolRequest("select", { ref: "e9", option: "price-asc" })).toEqual({
      ok: true,
      request: { name: "select", ref: "e9", option: "price-asc" },
    });
    expect(parseToolRequest("back", {})).toEqual({ ok: true, request: { name: "back" } });
    expect(parseToolRequest("look", { reason: "check the total" })).toEqual({
      ok: true,
      request: { name: "look", reason: "check the total" },
    });
    expect(
      parseToolRequest("report", {
        kind: "amounts",
        refs: [
          { ref: "e4", role: "total" },
          { ref: "e5", role: "vat" },
        ],
      }),
    ).toMatchObject({ ok: true, request: { name: "report", kind: "amounts" } });
    expect(parseToolRequest("finish", { outcome: "blocked", reason: "login_required" })).toEqual({
      ok: true,
      request: { name: "finish", outcome: "blocked", reason: "login_required" },
    });
    expect(parseToolRequest("finish", { outcome: "done", reason: null })).toEqual({
      ok: true,
      request: { name: "finish", outcome: "done", reason: null },
    });
  });

  it("rejects a tool name that is not in the contract", () => {
    for (const name of [
      "navigate",
      "run_script",
      "pay",
      "__proto__",
      "constructor",
      42,
      undefined,
    ]) {
      expect(parseToolRequest(name, {})).toMatchObject({ ok: false, error: "unknown_tool" });
    }
  });

  it("rejects input that is not an object", () => {
    for (const input of [null, "text", 3, undefined, []]) {
      expect(parseToolRequest("click", input)).toMatchObject({ ok: false });
    }
  });

  it("rejects a missing property and an extra property", () => {
    expect(parseToolRequest("click", { ref: "e5" })).toMatchObject({ ok: false });
    expect(
      parseToolRequest("click", { ref: "e5", intent: "x", url: "https://example.com" }),
    ).toMatchObject({ ok: false });
    expect(parseToolRequest("back", { url: "https://example.com" })).toMatchObject({ ok: false });
  });

  it("rejects a wrong type and a ref that is not a snapshot reference", () => {
    expect(parseToolRequest("click", { ref: 5, intent: "x" })).toMatchObject({ ok: false });
    for (const ref of ["https://example.com", "javascript:alert(1)", "../e5", "", "e5 "]) {
      expect(parseToolRequest("click", { ref, intent: "x" })).toMatchObject({ ok: false });
    }
    expect(parseToolRequest("click", { ref: "f1e3", intent: "x" })).toMatchObject({ ok: true });
  });

  it("rejects a report of an unknown kind or with no elements", () => {
    expect(
      parseToolRequest("report", { kind: "eval", refs: [{ ref: "e1", role: "other" }] }),
    ).toMatchObject({ ok: false });
    expect(parseToolRequest("report", { kind: "products", refs: [] })).toMatchObject({ ok: false });
  });

  it("accepts only the amount roles for amounts and only other for every other kind", () => {
    expect(
      parseToolRequest("report", { kind: "amounts", refs: [{ ref: "e1", role: "other" }] }),
    ).toMatchObject({ ok: false });
    expect(
      parseToolRequest("report", { kind: "products", refs: [{ ref: "e1", role: "total" }] }),
    ).toMatchObject({ ok: false });
    expect(
      parseToolRequest("report", { kind: "policy_link", refs: [{ ref: "e1", role: "other" }] }),
    ).toMatchObject({ ok: true });
  });

  it("rejects a finish whose reason does not match its outcome, or a code the model may not give", () => {
    expect(parseToolRequest("finish", { outcome: "done", reason: "login_required" })).toMatchObject(
      { ok: false },
    );
    expect(parseToolRequest("finish", { outcome: "blocked", reason: null })).toMatchObject({
      ok: false,
    });
    expect(
      parseToolRequest("finish", { outcome: "blocked", reason: "limit_reached" }),
    ).toMatchObject({ ok: false });
    expect(parseToolRequest("finish", { outcome: "blocked", reason: "made_up" })).toMatchObject({
      ok: false,
    });
  });

  it("offers finish reasons only from the codes the model may give", () => {
    const reason = schemaOf("finish").properties?.reason;
    const offered = (reason?.enum ?? []).filter((value) => value !== null);
    const codeOnly = new Set([
      "ai_unavailable",
      "ai_declined",
      "limit_reached",
      "interrupted",
      "payment_declined",
    ]);
    for (const code of REASON_CODES) {
      expect(offered.includes(code), code).toBe(!codeOnly.has(code));
    }
  });

  it("names what failed without echoing any input value", () => {
    const result = parseToolRequest("look", { reason: SECRET, extra: SECRET });
    expect(result).toMatchObject({ ok: false, error: "invalid_input" });
    expect(JSON.stringify(result)).not.toContain(SECRET);
  });
});
