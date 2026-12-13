import type { Mode, Stage } from "../profile.js";

/** How many calendar days a test-order confirmation holds. Renewed by the developer, never by the tool. */
export const TEST_ORDER_DAYS = 90;

/** The part of a config that the confirmation reads: the stage, the mode and the watch block. */
export interface WatchInput {
  readonly mode: Mode;
  readonly stage?: Stage;
  readonly watch?: { readonly confirmed_test_orders: string };
}

export type TestOrderConfirmation =
  | { readonly state: "missing" }
  | { readonly state: "refused"; readonly reason: "live" | "audit" | "research" }
  | { readonly state: "future"; readonly date: string }
  | { readonly state: "expired"; readonly date: string }
  | { readonly state: "confirmed"; readonly date: string; readonly days: number };

const DAY_MS = 86_400_000;

/** Whole days since 1970-01-01 for a yyyy-mm-dd date, counted in UTC so no time zone can shift it. */
export function dayNumber(isoDate: string): number {
  const [year, month, day] = isoDate.split("-").map(Number);
  return Math.round(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1) / DAY_MS);
}

/** True for a yyyy-mm-dd date that exists: 2026-02-30 is refused, though its shape is right. */
export function isRealIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === (month ?? 1) - 1 &&
    date.getUTCDate() === day
  );
}

/** Why no watched window may open for this profile, or null when one may. */
export function watchRefusal(config: {
  readonly mode: Mode;
  readonly stage?: Stage;
}): "live" | "audit" | "research" | null {
  if (config.stage === "live") return "live";
  if (config.mode === "audit" || config.mode === "research") return config.mode;
  return null;
}

/**
 * Where the developer's dated confirmation that a store takes test orders stands today. `today` is
 * an input: this function never reads the clock, so it can be tested at any date.
 */
export function testOrderConfirmation(config: WatchInput, today: string): TestOrderConfirmation {
  // First: where no window ever opens, "add a confirmation" would be the wrong advice.
  const reason = watchRefusal(config);
  if (reason !== null) return { state: "refused", reason };
  const watch = config.watch;
  if (watch === undefined) return { state: "missing" };

  const date = watch.confirmed_test_orders;
  const days = dayNumber(today) - dayNumber(date);
  if (days < 0) return { state: "future", date };
  if (days > TEST_ORDER_DAYS) return { state: "expired", date };
  return { state: "confirmed", date, days };
}
