/**
 * Where a run is on the way to buying. The phase only moves forward, whatever a page or a scenario
 * says, and nothing in Meyar moves it past `payment-latched`: there is no phase in which a payment
 * is made, because no verb pays.
 */
export type SafetyPhaseName = "browse" | "cart" | "checkout" | "payment-latched";

const ORDER: SafetyPhaseName[] = ["browse", "cart", "checkout", "payment-latched"];

const RANK = new Map<SafetyPhaseName, number>(ORDER.map((name, index) => [name, index]));

function rank(phase: SafetyPhaseName): number {
  return RANK.get(phase) as number;
}

/** True when the current phase is the target or a stricter one. */
export function isAtLeast(current: SafetyPhaseName, target: SafetyPhaseName): boolean {
  return rank(current) >= rank(target);
}

export class PhaseController {
  #current: SafetyPhaseName = "browse";

  get current(): SafetyPhaseName {
    return this.#current;
  }

  /** Moves forward only; a move to the same phase or an earlier one is refused. */
  advanceTo(phase: SafetyPhaseName): boolean {
    if (!RANK.has(phase) || rank(phase) <= rank(this.#current)) return false;
    this.#current = phase;
    return true;
  }
}
