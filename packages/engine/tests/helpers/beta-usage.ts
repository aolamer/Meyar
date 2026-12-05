import type {
  BetaMessageIterationUsage,
  BetaUsage,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";

export function betaUsage(overrides: Partial<BetaUsage> = {}): BetaUsage {
  return {
    cache_creation: null,
    cache_creation_input_tokens: null,
    cache_read_input_tokens: null,
    fallback_credit: null,
    inference_geo: null,
    input_tokens: 0,
    iterations: null,
    output_tokens: 0,
    output_tokens_details: null,
    server_tool_use: null,
    service_tier: null,
    speed: null,
    ...overrides,
  };
}

export function messageIteration(
  overrides: Partial<BetaMessageIterationUsage> = {},
): BetaMessageIterationUsage {
  return {
    type: "message",
    model: null,
    cache_creation: null,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
    input_tokens: 0,
    output_tokens: 0,
    ...overrides,
  };
}
