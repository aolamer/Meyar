import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { describe, expect, it } from "vitest";
import { z } from "zod";

const Judgment = z.object({
  verdict: z.enum(["pass", "fail", "could_not_test"]),
  confidence: z.number().min(0).max(1),
  note: z.string().max(200).nullable(),
});

describe("zodOutputFormat with a Zod 4 schema", () => {
  it("accepts the schema and builds a json_schema output format without any request", () => {
    const format = zodOutputFormat(Judgment);
    expect(format.type).toBe("json_schema");
    const props = format.schema.properties as
      | Record<string, { type?: string; enum?: string[] }>
      | undefined;
    expect(props?.verdict?.enum).toEqual(["pass", "fail", "could_not_test"]);
    expect(props?.confidence?.type).toBe("number");
    expect(format.schema.additionalProperties).toBe(false);
  });

  it("parses model content against the schema locally", () => {
    const format = zodOutputFormat(Judgment);
    const parsed = format.parse(JSON.stringify({ verdict: "fail", confidence: 0.5, note: null }));
    expect(parsed).toEqual({ verdict: "fail", confidence: 0.5, note: null });
    expect(() => format.parse(JSON.stringify({ verdict: "maybe", confidence: 2 }))).toThrow();
    expect(() => format.parse("not json")).toThrow();
  });
});
