import Anthropic, { type ClientOptions } from "@anthropic-ai/sdk";
import type {
  BetaMessage,
  BetaMessageParam,
  BetaToolUnion,
  MessageCreateParamsNonStreaming,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { SelectableModel } from "./prices.js";

export const MAX_OUTPUT_TOKENS = 8000;
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";
const FALLBACK_MODELS: readonly SelectableModel[] = ["claude-opus-5-5", "claude-sonnet-5-5"];

export type AnthropicFetch = NonNullable<ClientOptions["fetch"]>;

export interface AnthropicClientOptions {
  apiKey?: string;
  fetch?: AnthropicFetch;
  maxRetries?: number;
}

/** Credentials come from the environment unless an API key is given. */
export function createAnthropicClient(options: AnthropicClientOptions = {}): Anthropic {
  return new Anthropic({
    apiKey: options.apiKey,
    fetch: options.fetch,
    maxRetries: options.maxRetries,
  });
}

export interface TurnParts {
  model: SelectableModel;
  system: string;
  tools: BetaToolUnion[];
  messages: BetaMessageParam[];
}

export function turnParams(turn: TurnParts): MessageCreateParamsNonStreaming {
  const fallback = FALLBACK_MODELS.includes(turn.model)
    ? { betas: [FALLBACK_BETA], fallbacks: "default" as const }
    : {};
  return {
    model: turn.model,
    max_tokens: MAX_OUTPUT_TOKENS,
    system: turn.system,
    tools: turn.tools,
    messages: turn.messages,
    tool_choice: { type: "auto" },
    output_config: { effort: "medium" },
    cache_control: { type: "ephemeral" },
    ...fallback,
  };
}

/** One request, with no retry of its own: the SDK's default retries apply. */
export function sendTurn(
  client: Anthropic,
  params: MessageCreateParamsNonStreaming,
  signal: AbortSignal,
): Promise<BetaMessage> {
  return client.beta.messages.create(params, { signal });
}

/** A status, connection or credential failure, as one of the SDK's error classes. */
export function isServiceFailure(error: unknown): boolean {
  return error instanceof Anthropic.AnthropicError;
}

/** True when the signal was aborted by a time limit (AbortSignal.timeout), not by a stop. */
export function isTimeoutAbort(signal: AbortSignal): boolean {
  const reason: unknown = signal.reason;
  return reason instanceof Error && reason.name === "TimeoutError";
}
