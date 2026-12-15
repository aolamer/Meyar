import type { HelperState, Sim } from "./types.js";

/**
 * The guard of the iOS surface: one reading of the helper's `state`, judged before every press and after every step
 * that did something (contracts/surface-and-simulator.md section 5; research.md section 4, layer 3). It is the iOS
 * counterpart of Android's foreground check. A reading that cannot be had, or that is not clearly fine, refuses: the
 * surface presses nothing when it is unsure (Principle I).
 *
 * The reading carries only kinds (`alert`, `sheet`, `unknown`), never text from the app or from a system window, so the
 * verdict carries no text either. It names no app: it is enough that the app under test is not in front.
 */

/** What the guard decided. `departure` names no package: the surface knows the app's identifier and adds it. */
export type GuardVerdict =
  | { readonly state: "clear" }
  | { readonly state: "wall"; readonly reason: "system_window" }
  | { readonly state: "departure"; readonly crashed: boolean }
  | { readonly state: "unreadable"; readonly reason: "failed" | "stale" | "unknown_state" };

/**
 * When the last input was made and what time it is. A reading is fresh only when no input was made at or after the
 * moment the request for it started, so an input made while the request is in flight makes the reading stale.
 * `lastInput` reports minus infinity before any input.
 */
export interface Freshness {
  readonly lastInput: () => number;
  readonly now: () => number;
}

const NEVER = Number.NEGATIVE_INFINITY;

const DEFAULT_FRESHNESS: Freshness = {
  lastInput: () => NEVER,
  now: () => Date.now(),
};

/**
 * Asks the helper for its state once and judges it. A failed or timed-out request is `unreadable` (the sink's own
 * timeout surfaces as a rejection); so is a reading older than the last input. Nothing else is called.
 */
export async function guard(
  sim: Pick<Sim, "state">,
  freshness: Freshness = DEFAULT_FRESHNESS,
): Promise<GuardVerdict> {
  const requestedAt = freshness.now();
  let reading: HelperState;
  try {
    reading = await sim.state();
  } catch {
    return { state: "unreadable", reason: "failed" };
  }
  if (freshness.lastInput() >= requestedAt) return { state: "unreadable", reason: "stale" };
  return judge(reading);
}

/** Judges one reading. Pure: the table of contracts/surface-and-simulator.md section 5, with unknown as refusal. */
export function judge(reading: HelperState): GuardVerdict {
  const app: unknown = typeof reading === "object" && reading !== null ? reading.app : undefined;
  const modal: unknown =
    typeof reading === "object" && reading !== null ? reading.modal : undefined;
  if (app === "notRunning") return { state: "departure", crashed: true };
  // The app not in front is a departure whatever a system window shows: the window belongs to another app.
  if (app === "background") return { state: "departure", crashed: false };
  if (app !== "foreground") return { state: "unreadable", reason: "unknown_state" };
  if (modal === "none") return { state: "clear" };
  if (modal === "alert" || modal === "sheet") return { state: "wall", reason: "system_window" };
  return { state: "unreadable", reason: "unknown_state" };
}

/** How often `untilInFront` asks, and for how long it starts a new reading: every half second, for twenty seconds. */
const IN_FRONT_POLL_MS = 500;
const IN_FRONT_MS = 20_000;

/**
 * Waits, after a launch, until the helper says the app is in front. Reads only: nothing is pressed. A launch returns
 * before the app is in front on a slow machine, and a reading taken at once said the app had left (run 49625276710). No
 * reading starts after twenty seconds, so the wait ends by then and one reading. True when the app came to the front;
 * false when it did not in time, and the caller's own guard reading then judges the screen as it is.
 */
export async function untilInFront(
  sim: Pick<Sim, "state">,
  sleep: (ms: number) => Promise<void>,
  now: () => number,
): Promise<boolean> {
  const until = now() + IN_FRONT_MS;
  for (;;) {
    const reading = await sim.state().catch(() => null);
    if (reading?.app === "foreground") return true;
    if (now() + IN_FRONT_POLL_MS >= until) return false;
    await sleep(IN_FRONT_POLL_MS);
  }
}
