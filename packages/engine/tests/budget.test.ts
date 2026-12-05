import { describe, expect, it } from "vitest";
import { type BudgetLimits, BudgetMeter, type MeterDecision } from "../src/llm/budget.js";
import { RunError } from "../src/scan/errors.js";
import { betaUsage, messageIteration } from "./helpers/beta-usage.js";

const NO_TOKEN_CAP: BudgetLimits = { maxCostUsd: 4, maxMinutes: 15, maxTokens: null };

function meterWith(
  limits: Partial<BudgetLimits>,
  clock: { now: number } = { now: 0 },
  model = "claude-opus-5-5",
): BudgetMeter {
  return new BudgetMeter({
    model,
    limits: { ...NO_TOKEN_CAP, ...limits },
    clock: () => clock.now,
  });
}

function expectAllowed(decision: MeterDecision): void {
  expect(decision).toMatchObject({ allowed: true });
}

describe("BudgetMeter cost cap", () => {
  it("allows a request whose worst case lands exactly on the cap", () => {
    // Opus is reserved at the highest output rate, 25 micro-dollars per token: 1000 × 25 = 25_000
    const meter = meterWith({ maxCostUsd: 0.025 });
    expectAllowed(meter.reserve({ estimatedInputTokens: 0, maxOutputTokens: 1000 }));
  });

  it("refuses a request that would pass the cap by one micro-dollar", () => {
    const meter = meterWith({ maxCostUsd: 0.025 });
    expect(meter.reserve({ estimatedInputTokens: 0, maxOutputTokens: 1001 })).toEqual({
      allowed: false,
      limit: "cost",
    });
  });

  it("counts the estimated input at the highest input-side rate, not only the output", () => {
    // 1000 estimated input tokens at max(input 5, one-hour write 10) = 10 per token: 10_000
    // plus 100 output tokens at 25 per token: 2_500. Total 12_500.
    const meter = meterWith({ maxCostUsd: 0.0125 });
    expectAllowed(meter.reserve({ estimatedInputTokens: 1000, maxOutputTokens: 100 }));
    const tighter = meterWith({ maxCostUsd: 0.0124 });
    expect(tighter.reserve({ estimatedInputTokens: 1000, maxOutputTokens: 100 })).toEqual({
      allowed: false,
      limit: "cost",
    });
  });

  it("counts reservations still in flight, so two overlapping requests cannot both pass", () => {
    const meter = meterWith({ maxCostUsd: 0.05 });
    const first = meter.reserve({ estimatedInputTokens: 0, maxOutputTokens: 1000 });
    expectAllowed(first);
    expectAllowed(meter.reserve({ estimatedInputTokens: 0, maxOutputTokens: 1000 }));
    expect(meter.reserve({ estimatedInputTokens: 0, maxOutputTokens: 1000 })).toEqual({
      allowed: false,
      limit: "cost",
    });
  });

  it("counts recorded spending against the cap", () => {
    const meter = meterWith({ maxCostUsd: 0.025 });
    const decision = meter.reserve({ estimatedInputTokens: 0, maxOutputTokens: 100 });
    if (!decision.allowed) throw new Error("the first request must be allowed");
    // 100 output tokens actually used: 2_000 micro-dollars, so 23_000 of the cap is left
    decision.reservation.settle(betaUsage({ output_tokens: 100 }), "claude-opus-5-5");
    expectAllowed(meter.reserve({ estimatedInputTokens: 0, maxOutputTokens: 900 }));
    expect(meter.reserve({ estimatedInputTokens: 0, maxOutputTokens: 1000 })).toEqual({
      allowed: false,
      limit: "cost",
    });
  });

  it("prices Haiku's estimate at the tier of the estimated prompt", () => {
    // Cap 0.1 = 100_000 micro-dollars.
    // 100_000 tokens are at the lower tier: max(input 0.10, one-hour write 0.20) = 0.20 each, so 20_000.
    const lower = meterWith({ maxCostUsd: 0.1 }, { now: 0 }, "claude-haiku-5-5");
    expectAllowed(lower.reserve({ estimatedInputTokens: 100_000, maxOutputTokens: 0 }));
    // 100_001 tokens are at the upper tier: max(0.50, 1.00) = 1.00 each, so 100_001 > 100_000.
    const upper = meterWith({ maxCostUsd: 0.1 }, { now: 0 }, "claude-haiku-5-5");
    expect(upper.reserve({ estimatedInputTokens: 100_001, maxOutputTokens: 0 })).toEqual({
      allowed: false,
      limit: "cost",
    });
  });
});

describe("BudgetMeter token cap", () => {
  it("refuses when the estimated prompt and the output limit would pass the token cap", () => {
    const meter = meterWith({ maxTokens: 1000 });
    expect(meter.reserve({ estimatedInputTokens: 900, maxOutputTokens: 200 })).toEqual({
      allowed: false,
      limit: "tokens",
    });
  });

  it("allows a request that lands exactly on the token cap", () => {
    const meter = meterWith({ maxTokens: 1000 });
    expectAllowed(meter.reserve({ estimatedInputTokens: 500, maxOutputTokens: 500 }));
  });

  it("counts every token category already used", () => {
    const meter = meterWith({ maxTokens: 1000 });
    const decision = meter.reserve({ estimatedInputTokens: 100, maxOutputTokens: 100 });
    if (!decision.allowed) throw new Error("the first request must be allowed");
    decision.reservation.settle(
      betaUsage({
        input_tokens: 200,
        cache_creation_input_tokens: 100,
        cache_read_input_tokens: 100,
        output_tokens: 100,
      }),
      "claude-opus-5-5",
    );
    // 500 used; a new request of 400 + 200 = 600 would pass 1000
    expect(meter.reserve({ estimatedInputTokens: 400, maxOutputTokens: 200 })).toEqual({
      allowed: false,
      limit: "tokens",
    });
  });

  it("allows a request that fits in the tokens still left", () => {
    const meter = meterWith({ maxTokens: 1000 });
    const decision = meter.reserve({ estimatedInputTokens: 100, maxOutputTokens: 100 });
    if (!decision.allowed) throw new Error("the first request must be allowed");
    decision.reservation.settle(
      betaUsage({
        input_tokens: 200,
        cache_creation_input_tokens: 100,
        cache_read_input_tokens: 100,
        output_tokens: 100,
      }),
      "claude-opus-5-5",
    );
    // 500 used; 400 + 100 = 500 more lands exactly on 1000
    expectAllowed(meter.reserve({ estimatedInputTokens: 400, maxOutputTokens: 100 }));
  });

  it("has no token cap when none is set", () => {
    const meter = meterWith({ maxTokens: null, maxCostUsd: 1000 });
    expectAllowed(meter.reserve({ estimatedInputTokens: 10_000_000, maxOutputTokens: 1 }));
  });
});

describe("BudgetMeter deadline", () => {
  it("allows requests until the deadline and refuses from the deadline on", () => {
    const clock = { now: 1_000 };
    const meter = meterWith({ maxMinutes: 1 }, clock);
    clock.now = 60_999;
    expectAllowed(meter.reserve({ estimatedInputTokens: 0, maxOutputTokens: 1 }));
    clock.now = 61_000;
    expect(meter.reserve({ estimatedInputTokens: 0, maxOutputTokens: 1 })).toEqual({
      allowed: false,
      limit: "time",
    });
  });
});

describe("BudgetMeter refusals", () => {
  it("keeps refusing with the same reason once a limit has been reached", () => {
    const clock = { now: 0 };
    const meter = meterWith({ maxMinutes: 1, maxTokens: null }, clock);
    clock.now = 60_000;
    expect(meter.reserve({ estimatedInputTokens: 0, maxOutputTokens: 0 })).toEqual({
      allowed: false,
      limit: "time",
    });
    clock.now = 0;
    expect(meter.reserve({ estimatedInputTokens: 0, maxOutputTokens: 0 })).toEqual({
      allowed: false,
      limit: "time",
    });
    expect(meter.usage().limitReached).toBe("time");
  });

  it("names the cost limit when the cost cap is reached first", () => {
    const meter = meterWith({ maxCostUsd: 0.025, maxTokens: 1_000_000 });
    expectAllowed(meter.reserve({ estimatedInputTokens: 0, maxOutputTokens: 1000 }));
    expect(meter.usage().limitReached).toBeNull();
    expect(meter.reserve({ estimatedInputTokens: 0, maxOutputTokens: 1000 })).toEqual({
      allowed: false,
      limit: "cost",
    });
    expect(meter.usage().limitReached).toBe("cost");
  });
});

describe("BudgetMeter accounting", () => {
  it("starts at zero with no limit reached", () => {
    expect(meterWith({}).usage()).toEqual({
      model: "claude-opus-5-5",
      requests: 0,
      inputTokens: 0,
      cacheWriteTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      limitReached: null,
    });
  });

  it("records a response from its iterations once and counts one request", () => {
    const meter = meterWith({});
    const decision = meter.reserve({ estimatedInputTokens: 0, maxOutputTokens: 0 });
    if (!decision.allowed) throw new Error("the request must be allowed");
    decision.reservation.settle(
      betaUsage({
        input_tokens: 999_999,
        output_tokens: 999_999,
        iterations: [
          messageIteration({ model: null, input_tokens: 1000, output_tokens: 500 }),
          {
            type: "fallback_message",
            model: "claude-opus-5",
            cache_creation: null,
            cache_creation_input_tokens: 0,
            cache_read_input_tokens: 0,
            input_tokens: 1000,
            output_tokens: 100,
          },
        ],
      }),
      "claude-opus-5-5",
    );
    expect(meter.usage()).toEqual({
      model: "claude-opus-5-5",
      requests: 1,
      inputTokens: 2000,
      cacheWriteTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 600,
      estimatedCostUsd: 0.0215,
      limitReached: null,
    });
  });

  it("charges the reserved worst case when a request's usage is unknown", () => {
    const meter = meterWith({});
    const decision = meter.reserve({ estimatedInputTokens: 1000, maxOutputTokens: 100 });
    if (!decision.allowed) throw new Error("the request must be allowed");
    decision.reservation.settleWorstCase();
    // 1000 × 10 + 100 × 25 = 12_500 micro-dollars
    expect(meter.usage()).toMatchObject({
      requests: 1,
      inputTokens: 1000,
      outputTokens: 100,
      estimatedCostUsd: 0.0125,
    });
  });

  it("refuses a second settlement of the same reservation", () => {
    const meter = meterWith({});
    const decision = meter.reserve({ estimatedInputTokens: 0, maxOutputTokens: 0 });
    if (!decision.allowed) throw new Error("the request must be allowed");
    decision.reservation.settleWorstCase();
    expect(() => decision.reservation.settle(betaUsage(), "claude-opus-5-5")).toThrow();
    expect(() => decision.reservation.settleWorstCase()).toThrow();
  });

  it("adds small charges exactly, with no rounding drift", () => {
    const meter = meterWith({}, { now: 0 }, "claude-haiku-5-5");
    for (let i = 0; i < 10; i += 1) {
      const decision = meter.reserve({ estimatedInputTokens: 1, maxOutputTokens: 0 });
      if (!decision.allowed) throw new Error("the request must be allowed");
      decision.reservation.settle(betaUsage({ input_tokens: 1 }), "claude-haiku-5-5");
    }
    // Each single input token at Haiku's lower tier costs ceil(0.10) = 1 micro-dollar
    expect(meter.usage()).toMatchObject({
      requests: 10,
      inputTokens: 10,
      estimatedCostUsd: 0.00001,
    });
  });
});

describe("BudgetMeter model", () => {
  it("refuses to be built for a model that cannot be chosen", () => {
    expect(() => meterWith({}, { now: 0 }, "claude-opus-5")).toThrow(RunError);
  });
});
