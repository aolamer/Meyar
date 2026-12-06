import type {
  BetaCacheCreation,
  BetaUsage,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { RunError } from "../scan/errors.js";

/** The only model names a user may choose. Any other name is an error. */
export const SELECTABLE_MODELS = [
  "claude-opus-5-5",
  "claude-sonnet-5-5",
  "claude-haiku-5-5",
] as const;
export type SelectableModel = (typeof SELECTABLE_MODELS)[number];

/**
 * Prices in micro-dollars per million tokens (USD per million tokens × 1,000,000). Whole numbers
 * only, so cost arithmetic is exact. Checked 2026-12-05 against the official pricing page.
 */
export interface TokenRates {
  input: number;
  output: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  cacheRead: number;
}

const HAIKU = "claude-haiku-5-5";
export const HAIKU_TIER_LIMIT_TOKENS = 100_000;

const HAIKU_UP_TO_LIMIT: TokenRates = {
  input: 100_000,
  output: 500_000,
  cacheWrite5m: 125_000,
  cacheWrite1h: 200_000,
  cacheRead: 10_000,
};

const HAIKU_ABOVE_LIMIT: TokenRates = {
  input: 500_000,
  output: 2_500_000,
  cacheWrite5m: 625_000,
  cacheWrite1h: 1_000_000,
  cacheRead: 50_000,
};

const FLAT_RATES: ReadonlyMap<string, TokenRates> = new Map<string, TokenRates>([
  [
    "claude-opus-5-5",
    {
      input: 4_000_000,
      output: 20_000_000,
      cacheWrite5m: 5_000_000,
      cacheWrite1h: 8_000_000,
      cacheRead: 200_000,
    },
  ],
  [
    "claude-sonnet-5-5",
    {
      input: 2_000_000,
      output: 10_000_000,
      cacheWrite5m: 2_500_000,
      cacheWrite1h: 4_000_000,
      cacheRead: 100_000,
    },
  ],
  [
    // Appears only when the service falls back; never selectable.
    "claude-opus-5",
    {
      input: 5_000_000,
      output: 25_000_000,
      cacheWrite5m: 6_250_000,
      cacheWrite1h: 10_000_000,
      cacheRead: 500_000,
    },
  ],
  [
    "claude-opus-4-8",
    {
      input: 5_000_000,
      output: 25_000_000,
      cacheWrite5m: 6_250_000,
      cacheWrite1h: 10_000_000,
      cacheRead: 500_000,
    },
  ],
  [
    "claude-sonnet-5",
    {
      input: 2_000_000,
      output: 10_000_000,
      cacheWrite5m: 2_500_000,
      cacheWrite1h: 4_000_000,
      cacheRead: 200_000,
    },
  ],
]);

function worstOf(rows: readonly TokenRates[]): TokenRates {
  const worst: TokenRates = {
    input: 0,
    output: 0,
    cacheWrite5m: 0,
    cacheWrite1h: 0,
    cacheRead: 0,
  };
  for (const row of rows) {
    worst.input = Math.max(worst.input, row.input);
    worst.output = Math.max(worst.output, row.output);
    worst.cacheWrite5m = Math.max(worst.cacheWrite5m, row.cacheWrite5m);
    worst.cacheWrite1h = Math.max(worst.cacheWrite1h, row.cacheWrite1h);
    worst.cacheRead = Math.max(worst.cacheRead, row.cacheRead);
  }
  return worst;
}

/** Any model name the table does not know is priced at the highest rate of every column. */
const UNKNOWN_RATES: TokenRates = worstOf([
  ...FLAT_RATES.values(),
  HAIKU_UP_TO_LIMIT,
  HAIKU_ABOVE_LIMIT,
]);

export function isSelectableModel(model: string): model is SelectableModel {
  return (SELECTABLE_MODELS as readonly string[]).includes(model);
}

export function assertSelectableModel(model: string): SelectableModel {
  if (isSelectableModel(model)) return model;
  throw new RunError(
    "invalid_options",
    `The model must be one of: ${SELECTABLE_MODELS.join(", ")}`,
  );
}

/** The rates that apply to one request. Haiku is tiered by the request's prompt length. */
export function ratesFor(model: string, promptTokens: number): TokenRates {
  if (model === HAIKU) {
    return promptTokens > HAIKU_TIER_LIMIT_TOKENS ? HAIKU_ABOVE_LIMIT : HAIKU_UP_TO_LIMIT;
  }
  return FLAT_RATES.get(model) ?? UNKNOWN_RATES;
}

/**
 * The rates a request is reserved at before it is sent. A service fallback can bill a request at
 * any flat model, and fallback is not sent for Haiku, so only Haiku keeps its own rates.
 */
export function reservationRates(model: SelectableModel, promptTokens: number): TokenRates {
  return model === HAIKU ? ratesFor(model, promptTokens) : UNKNOWN_RATES;
}

export interface TokenCounts {
  inputTokens: number;
  cacheWrite5mTokens: number;
  cacheWrite1hTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
}

/** Input, cache writes and cache reads: the prompt length that decides Haiku's tier. */
export function promptTokens(counts: TokenCounts): number {
  return (
    counts.inputTokens +
    counts.cacheWrite5mTokens +
    counts.cacheWrite1hTokens +
    counts.cacheReadTokens
  );
}

const MICRO_PER_MILLION = 1_000_000;

/** Micro-dollars for a token count, rounded up. Integer arithmetic only. */
export function tokenCostMicroUsd(tokens: number, microUsdPerMillion: number): number {
  if (!Number.isSafeInteger(tokens) || tokens < 0) {
    throw new RangeError("A token count must be a non-negative safe integer");
  }
  const product = tokens * microUsdPerMillion;
  if (!Number.isSafeInteger(product)) {
    throw new RangeError("A token cost is out of the safe integer range");
  }
  return ceilDiv(product, MICRO_PER_MILLION);
}

/** Smallest integer q with q × denominator ≥ numerator, for safe integers. */
function ceilDiv(numerator: number, denominator: number): number {
  let quotient = Math.floor(numerator / denominator);
  while (quotient * denominator > numerator) quotient -= 1;
  while (quotient * denominator < numerator) quotient += 1;
  return quotient;
}

export function costMicroUsd(counts: TokenCounts, rates: TokenRates): number {
  return (
    tokenCostMicroUsd(counts.inputTokens, rates.input) +
    tokenCostMicroUsd(counts.cacheWrite5mTokens, rates.cacheWrite5m) +
    tokenCostMicroUsd(counts.cacheWrite1hTokens, rates.cacheWrite1h) +
    tokenCostMicroUsd(counts.cacheReadTokens, rates.cacheRead) +
    tokenCostMicroUsd(counts.outputTokens, rates.output)
  );
}

export interface ResponseBill {
  counts: TokenCounts;
  costMicroUsd: number;
}

/** The part of a response's usage that both the top level and each iteration carry. */
interface CountsSource {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation?: BetaCacheCreation | null;
}

function countsOf(source: CountsSource): TokenCounts {
  const split = source.cache_creation;
  const oneHour = split?.ephemeral_1h_input_tokens ?? 0;
  const writes = Math.max(
    source.cache_creation_input_tokens ?? 0,
    oneHour + (split?.ephemeral_5m_input_tokens ?? 0),
  );
  return {
    inputTokens: source.input_tokens,
    cacheWrite5mTokens: writes - oneHour,
    cacheWrite1hTokens: oneHour,
    cacheReadTokens: source.cache_read_input_tokens ?? 0,
    outputTokens: source.output_tokens,
  };
}

export function addCounts(a: TokenCounts, b: TokenCounts): TokenCounts {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    cacheWrite5mTokens: a.cacheWrite5mTokens + b.cacheWrite5mTokens,
    cacheWrite1hTokens: a.cacheWrite1hTokens + b.cacheWrite1hTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    outputTokens: a.outputTokens + b.outputTokens,
  };
}

export const NO_COUNTS: TokenCounts = {
  inputTokens: 0,
  cacheWrite5mTokens: 0,
  cacheWrite1hTokens: 0,
  cacheReadTokens: 0,
  outputTokens: 0,
};

/**
 * Bills one response. When the response lists iterations, they are the billing record: each is
 * priced at its own model, and the top-level counts are not added again. A compaction iteration
 * names no model and is billed at the response's model. Cache writes without a split are billed
 * as 5-minute writes.
 */
export function billResponse(usage: BetaUsage, responseModel: string): ResponseBill {
  const entries = usage.iterations ?? [];
  const parts =
    entries.length > 0
      ? entries.map((entry) => ({
          model: entry.type !== "compaction" && entry.model ? entry.model : responseModel,
          counts: countsOf(entry),
        }))
      : [{ model: responseModel, counts: countsOf(usage) }];

  let counts = NO_COUNTS;
  let micro = 0;
  for (const part of parts) {
    counts = addCounts(counts, part.counts);
    micro += costMicroUsd(part.counts, ratesFor(part.model, promptTokens(part.counts)));
  }
  return { counts, costMicroUsd: micro };
}
