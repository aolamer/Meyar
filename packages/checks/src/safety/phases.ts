export type SafetyPhaseName =
  | "browse"
  | "cart"
  | "checkout"
  | "payment-latched"
  | "paying"
  | "post-payment";

/**
 * The phases a navigator may ask for. Paying is missing on purpose: it is
 * reached only through the paying capability that test-mode code holds.
 */
export type NavigatorPhaseRequest = "browse" | "cart" | "checkout" | "payment-latched";

export interface NavigatorPhaseControl {
  readonly current: SafetyPhaseName;
  request(phase: NavigatorPhaseRequest): boolean;
}

export interface PayingCapability {
  enterPaying(): boolean;
  endPaying(): boolean;
}

const ORDER: SafetyPhaseName[] = [
  "browse",
  "cart",
  "checkout",
  "payment-latched",
  "paying",
  "post-payment",
];

const NAVIGATOR_REQUESTABLE: NavigatorPhaseRequest[] = [
  "browse",
  "cart",
  "checkout",
  "payment-latched",
];

const RANK = new Map<SafetyPhaseName, number>(ORDER.map((name, index) => [name, index]));

function rank(phase: SafetyPhaseName): number {
  return RANK.get(phase) as number;
}

/** True when the current phase is the target or a stricter one. */
export function isAtLeast(current: SafetyPhaseName, target: SafetyPhaseName): boolean {
  return rank(current) >= rank(target);
}

/**
 * Phases only move to the right, whatever a page or a navigator says. A
 * controller cannot take itself into paying: that needs the capability made
 * together with it, which only the code that runs a test payment holds.
 */
export class PhaseController {
  #current: SafetyPhaseName = "browse";
  #navigatorControl: NavigatorPhaseControl | null = null;

  static withPayingCapability(): { phases: PhaseController; paying: PayingCapability } {
    const phases = new PhaseController();
    const paying: PayingCapability = {
      enterPaying(): boolean {
        if (phases.#current !== "payment-latched") return false;
        phases.#current = "paying";
        return true;
      },
      endPaying(): boolean {
        if (phases.#current !== "paying") return false;
        phases.#current = "post-payment";
        return true;
      },
    };
    return { phases, paying };
  }

  get current(): SafetyPhaseName {
    return this.#current;
  }

  advanceTo(phase: SafetyPhaseName): boolean {
    if (phase === "paying" || phase === "post-payment") return false;
    return this.#moveForward(phase);
  }

  forNavigator(): NavigatorPhaseControl {
    if (this.#navigatorControl === null) {
      const controller = this;
      this.#navigatorControl = {
        get current(): SafetyPhaseName {
          return controller.#current;
        },
        request(phase: NavigatorPhaseRequest): boolean {
          if (!NAVIGATOR_REQUESTABLE.includes(phase)) return false;
          return controller.#moveForward(phase);
        },
      };
    }
    return this.#navigatorControl;
  }

  #moveForward(phase: SafetyPhaseName): boolean {
    if (rank(phase) <= rank(this.#current)) return false;
    this.#current = phase;
    return true;
  }
}
