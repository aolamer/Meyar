import type { BetaUsage } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { Usage } from "../report/model.js";
import {
  addCounts,
  assertSelectableModel,
  billResponse,
  NO_COUNTS,
  promptTokens,
  reservationRates,
  type SelectableModel,
  type TokenCounts,
  tokenCostMicroUsd,
} from "./prices.js";

export type LimitReason = "cost" | "tokens" | "time";

export interface BudgetLimits {
  maxCostUsd: number;
  maxMinutes: number;
  maxTokens: number | null;
}

export interface MeterRequest {
  /** A conservative count of the prompt: input, cache writes and cache reads together. */
  estimatedInputTokens: number;
  /** The max_tokens the request is sent with. */
  maxOutputTokens: number;
}

/** One request's place in the meter. Settle it exactly once, with its usage or its worst case. */
export interface Reservation {
  settle(usage: BetaUsage, responseModel: string): void;
  settleWorstCase(): void;
}

export type MeterDecision =
  | { allowed: true; reservation: Reservation }
  | { allowed: false; limit: LimitReason };

/** What a navigator may use: the right to ask for a request, and nothing else. */
export interface BudgetPort {
  reserve(request: MeterRequest): MeterDecision;
}

export interface BudgetMeterOptions {
  model: string;
  limits: BudgetLimits;
  clock?: () => number;
}

const MICRO_PER_USD = 1_000_000;
const MS_PER_MINUTE = 60_000;

interface Reserved {
  tokens: number;
  micro: number;
}

/**
 * The only place that decides a refusal. Money is kept in integer micro-dollars. A request is
 * reserved at its worst case before it is sent, so the cost cap holds even when a response is
 * late or its usage is unknown. A refusal is final for the meter: later requests get the same
 * reason.
 */
export class BudgetMeter implements BudgetPort {
  readonly #model: SelectableModel;
  readonly #capMicroUsd: number;
  readonly #maxTokens: number | null;
  readonly #clock: () => number;
  readonly #deadline: number;
  #spentMicroUsd = 0;
  #pendingMicroUsd = 0;
  #pendingTokens = 0;
  #counts: TokenCounts = NO_COUNTS;
  #requests = 0;
  #limitReached: LimitReason | null = null;

  constructor(options: BudgetMeterOptions) {
    this.#model = assertSelectableModel(options.model);
    this.#capMicroUsd = Math.round(options.limits.maxCostUsd * MICRO_PER_USD);
    this.#maxTokens = options.limits.maxTokens;
    this.#clock = options.clock ?? Date.now;
    this.#deadline = this.#clock() + Math.round(options.limits.maxMinutes * MS_PER_MINUTE);
  }

  reserve(request: MeterRequest): MeterDecision {
    if (this.#limitReached !== null) return { allowed: false, limit: this.#limitReached };
    const reserved = this.#reservedFor(request);
    const limit = this.#blockingLimit(reserved);
    if (limit !== null) {
      this.#limitReached = limit;
      return { allowed: false, limit };
    }
    this.#pendingTokens += reserved.tokens;
    this.#pendingMicroUsd += reserved.micro;
    let open = true;
    const release = (): void => {
      if (!open) throw new Error("A reservation can be settled only once");
      open = false;
      this.#pendingTokens -= reserved.tokens;
      this.#pendingMicroUsd -= reserved.micro;
    };
    return {
      allowed: true,
      reservation: {
        settle: (usage, responseModel) => {
          if (!open) throw new Error("A reservation can be settled only once");
          const bill = billResponse(usage, responseModel);
          release();
          this.#record(bill.counts, bill.costMicroUsd);
        },
        settleWorstCase: () => {
          release();
          this.#record(
            {
              ...NO_COUNTS,
              inputTokens: request.estimatedInputTokens,
              outputTokens: request.maxOutputTokens,
            },
            reserved.micro,
          );
        },
      },
    };
  }

  usage(): Usage {
    const counts = this.#counts;
    return {
      model: this.#model,
      requests: this.#requests,
      inputTokens: counts.inputTokens,
      cacheWriteTokens: counts.cacheWrite5mTokens + counts.cacheWrite1hTokens,
      cacheReadTokens: counts.cacheReadTokens,
      outputTokens: counts.outputTokens,
      estimatedCostUsd: this.#spentMicroUsd / MICRO_PER_USD,
      limitReached: this.#limitReached,
    };
  }

  #reservedFor(request: MeterRequest): Reserved {
    const rates = reservationRates(this.#model, request.estimatedInputTokens);
    // The prompt may be billed as a cache write, so the higher of input and one-hour write applies.
    const promptRate = Math.max(rates.input, rates.cacheWrite1h);
    const micro =
      tokenCostMicroUsd(request.estimatedInputTokens, promptRate) +
      tokenCostMicroUsd(request.maxOutputTokens, rates.output);
    return { tokens: request.estimatedInputTokens + request.maxOutputTokens, micro };
  }

  #blockingLimit(reserved: Reserved): LimitReason | null {
    if (this.#clock() >= this.#deadline) return "time";
    if (
      this.#maxTokens !== null &&
      this.#usedTokens() + this.#pendingTokens + reserved.tokens > this.#maxTokens
    ) {
      return "tokens";
    }
    if (this.#spentMicroUsd + this.#pendingMicroUsd + reserved.micro > this.#capMicroUsd) {
      return "cost";
    }
    return null;
  }

  #usedTokens(): number {
    return promptTokens(this.#counts) + this.#counts.outputTokens;
  }

  #record(counts: TokenCounts, micro: number): void {
    this.#spentMicroUsd += micro;
    this.#counts = addCounts(this.#counts, counts);
    this.#requests += 1;
  }
}
