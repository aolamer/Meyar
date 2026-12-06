import type { BetaFallbackMessageIterationUsage } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { describe, expect, it } from "vitest";
import {
  assertSelectableModel,
  billResponse,
  isSelectableModel,
  ratesFor,
  reservationRates,
  SELECTABLE_MODELS,
  tokenCostMicroUsd,
} from "../src/llm/prices.js";
import { RunError } from "../src/scan/errors.js";
import { betaUsage, messageIteration } from "./helpers/beta-usage.js";

const OPUS_5_5 = {
  input: 4_000_000,
  output: 20_000_000,
  cacheWrite5m: 5_000_000,
  cacheWrite1h: 8_000_000,
  cacheRead: 200_000,
};
const SONNET_5_5 = {
  input: 2_000_000,
  output: 10_000_000,
  cacheWrite5m: 2_500_000,
  cacheWrite1h: 4_000_000,
  cacheRead: 100_000,
};
const HAIKU_UP_TO_100K = {
  input: 100_000,
  output: 500_000,
  cacheWrite5m: 125_000,
  cacheWrite1h: 200_000,
  cacheRead: 10_000,
};
const HAIKU_ABOVE_100K = {
  input: 500_000,
  output: 2_500_000,
  cacheWrite5m: 625_000,
  cacheWrite1h: 1_000_000,
  cacheRead: 50_000,
};
const OPUS_5 = {
  input: 5_000_000,
  output: 25_000_000,
  cacheWrite5m: 6_250_000,
  cacheWrite1h: 10_000_000,
  cacheRead: 500_000,
};
const SONNET_5 = {
  input: 2_000_000,
  output: 10_000_000,
  cacheWrite5m: 2_500_000,
  cacheWrite1h: 4_000_000,
  cacheRead: 200_000,
};

describe("price table (research R2, checked 2026-12-05)", () => {
  it("prices the three selectable models", () => {
    expect(ratesFor("claude-opus-5-5", 1)).toEqual(OPUS_5_5);
    expect(ratesFor("claude-sonnet-5-5", 1)).toEqual(SONNET_5_5);
  });

  it("prices Haiku 5.5 by prompt length, up to and above 100000 tokens", () => {
    expect(ratesFor("claude-haiku-5-5", 100_000)).toEqual(HAIKU_UP_TO_100K);
    expect(ratesFor("claude-haiku-5-5", 100_001)).toEqual(HAIKU_ABOVE_100K);
  });

  it("prices the three models that only appear after a fallback", () => {
    expect(ratesFor("claude-opus-5", 1)).toEqual(OPUS_5);
    expect(ratesFor("claude-opus-4-8", 1)).toEqual(OPUS_5);
    expect(ratesFor("claude-sonnet-5", 1)).toEqual(SONNET_5);
  });

  it("prices any other model at the highest rate of every column, never zero", () => {
    const unknown = ratesFor("claude-not-in-the-table", 1);
    expect(unknown).toEqual({
      input: 5_000_000,
      output: 25_000_000,
      cacheWrite5m: 6_250_000,
      cacheWrite1h: 10_000_000,
      cacheRead: 500_000,
    });
    expect(ratesFor("constructor", 1)).toEqual(unknown);
  });

  it("reserves a request for a non-Haiku model at the highest rate, and Haiku at its tier", () => {
    expect(reservationRates("claude-opus-5-5", 1)).toEqual(ratesFor("claude-x", 1));
    expect(reservationRates("claude-sonnet-5-5", 1)).toEqual(ratesFor("claude-x", 1));
    expect(reservationRates("claude-haiku-5-5", 100_001)).toEqual(HAIKU_ABOVE_100K);
    expect(reservationRates("claude-haiku-5-5", 100_000)).toEqual(HAIKU_UP_TO_100K);
  });
});

describe("selectable models", () => {
  it("lists exactly the three models a user may choose", () => {
    expect([...SELECTABLE_MODELS]).toEqual([
      "claude-opus-5-5",
      "claude-sonnet-5-5",
      "claude-haiku-5-5",
    ]);
  });

  it("accepts the three selectable models and refuses every other name", () => {
    for (const model of SELECTABLE_MODELS) {
      expect(isSelectableModel(model)).toBe(true);
      expect(assertSelectableModel(model)).toBe(model);
    }
    for (const model of ["claude-opus-5", "claude-opus-4-8", "claude-sonnet-5", "", "gpt-x"]) {
      expect(isSelectableModel(model)).toBe(false);
      expect(() => assertSelectableModel(model)).toThrow(RunError);
    }
  });

  it("reports a refused model with a fixed code", () => {
    try {
      assertSelectableModel("claude-opus-5");
      expect.unreachable("a fallback-only model must not be selectable");
    } catch (error) {
      expect(error).toBeInstanceOf(RunError);
      expect((error as RunError).code).toBe("invalid_options");
    }
  });
});

describe("token cost in micro-dollars", () => {
  it("rounds each charge up to a whole micro-dollar", () => {
    expect(tokenCostMicroUsd(1, 100_000)).toBe(1);
    expect(tokenCostMicroUsd(3, 100_000)).toBe(1);
    expect(tokenCostMicroUsd(10, 100_000)).toBe(1);
    expect(tokenCostMicroUsd(11, 100_000)).toBe(2);
    expect(tokenCostMicroUsd(1_000_000, 2_500_000)).toBe(2_500_000);
    expect(tokenCostMicroUsd(0, 2_500_000)).toBe(0);
  });

  it("refuses token counts that are not safe non-negative integers", () => {
    expect(() => tokenCostMicroUsd(-1, 1)).toThrow(RangeError);
    expect(() => tokenCostMicroUsd(1.5, 1)).toThrow(RangeError);
  });
});

describe("billing a response", () => {
  it("bills the top-level counts when there are no iterations", () => {
    const bill = billResponse(
      betaUsage({
        input_tokens: 1000,
        output_tokens: 500,
        cache_creation_input_tokens: 100,
        cache_creation: { ephemeral_1h_input_tokens: 40, ephemeral_5m_input_tokens: 60 },
        cache_read_input_tokens: 200,
      }),
      "claude-opus-5-5",
    );
    expect(bill.counts).toEqual({
      inputTokens: 1000,
      cacheWrite5mTokens: 60,
      cacheWrite1hTokens: 40,
      cacheReadTokens: 200,
      outputTokens: 500,
    });
    // 1000×4 + 500×20 + 60×5 + 40×8 + 200×0.2, in micro-dollars
    expect(bill.costMicroUsd).toBe(14_660);
  });

  it("treats cache writes without a split as 5-minute writes", () => {
    const bill = billResponse(
      betaUsage({ input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 10 }),
      "claude-opus-5-5",
    );
    expect(bill.counts.cacheWrite5mTokens).toBe(10);
    expect(bill.counts.cacheWrite1hTokens).toBe(0);
    expect(bill.costMicroUsd).toBe(50);
  });

  it("bills an empty iterations list from the top-level counts", () => {
    const bill = billResponse(betaUsage({ input_tokens: 1000, iterations: [] }), "claude-opus-5-5");
    expect(bill.counts.inputTokens).toBe(1000);
    expect(bill.costMicroUsd).toBe(4_000);
  });

  it("sums the iterations and never adds the top-level counts again", () => {
    const fallback: BetaFallbackMessageIterationUsage = {
      type: "fallback_message",
      model: "claude-opus-5",
      cache_creation: null,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      input_tokens: 1000,
      output_tokens: 100,
    };
    const bill = billResponse(
      betaUsage({
        input_tokens: 999_999,
        output_tokens: 999_999,
        iterations: [
          messageIteration({ model: null, input_tokens: 1000, output_tokens: 500 }),
          fallback,
        ],
      }),
      "claude-opus-5-5",
    );
    expect(bill.counts.inputTokens).toBe(2000);
    expect(bill.counts.outputTokens).toBe(600);
    // opus-5-5: 1000×4 + 500×20 = 14_000; opus-5 (fallback): 1000×5 + 100×25 = 7_500
    expect(bill.costMicroUsd).toBe(21_500);
  });

  it("bills a compaction iteration at the response model", () => {
    const bill = billResponse(
      betaUsage({
        iterations: [
          {
            type: "compaction",
            cache_creation: null,
            cache_creation_input_tokens: 0,
            cache_read_input_tokens: 0,
            input_tokens: 100,
            output_tokens: 10,
          },
        ],
      }),
      "claude-sonnet-5-5",
    );
    // sonnet-5-5: 100×2 + 10×10
    expect(bill.counts.inputTokens).toBe(100);
    expect(bill.costMicroUsd).toBe(300);
  });

  it("prices each Haiku iteration at the tier of its own prompt", () => {
    const bill = billResponse(
      betaUsage({
        iterations: [
          messageIteration({
            model: "claude-haiku-5-5",
            input_tokens: 50_000,
            cache_creation_input_tokens: 30_000,
            cache_creation: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 30_000 },
            cache_read_input_tokens: 20_001,
            output_tokens: 0,
          }),
        ],
      }),
      "claude-haiku-5-5",
    );
    // prompt is 100_001 tokens, so the above-100K tier applies:
    // 50000×0.50 + 30000×0.625 + ceil(20001×0.05) = 25000 + 18750 + 1001
    expect(bill.costMicroUsd).toBe(44_751);
  });

  it("prices a Haiku prompt of exactly 100000 tokens at the lower tier", () => {
    const bill = billResponse(
      betaUsage({
        iterations: [messageIteration({ model: "claude-haiku-5-5", input_tokens: 100_000 })],
      }),
      "claude-haiku-5-5",
    );
    expect(bill.costMicroUsd).toBe(10_000);
  });
});
