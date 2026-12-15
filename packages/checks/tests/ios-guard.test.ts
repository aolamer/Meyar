import { describe, expect, it } from "vitest";
import { type Freshness, guard, judge, untilInFront } from "../src/ios/guard.js";
import type { HelperState, Sim } from "../src/ios/types.js";

const SCREEN = { width: 402, height: 874, scale: 3 };

function state(overrides: Partial<HelperState>): HelperState {
  return { app: "foreground", modal: "none", keyboardUp: false, screen: SCREEN, ...overrides };
}

/** A Sim whose only used call is `state`; it counts the calls so a test can see that nothing else was asked. */
function simReturning(answer: HelperState | Error): {
  sim: Pick<Sim, "state">;
  calls: () => number;
} {
  let count = 0;
  const sim = {
    state: () => {
      count += 1;
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
  } as Pick<Sim, "state">;
  return { sim, calls: () => count };
}

/** A clock that stays put, and an input that was made before the reading started. */
const settled: Freshness = { lastInput: () => 0, now: () => 100 };

describe("guard: the five rows of the table", () => {
  it("clears the app in front with no system window", async () => {
    const { sim, calls } = simReturning(state({ app: "foreground", modal: "none" }));
    expect(await guard(sim, settled)).toEqual({ state: "clear" });
    expect(calls()).toBe(1);
  });

  it("stops at a system window over the app", async () => {
    const { sim } = simReturning(state({ app: "foreground", modal: "alert" }));
    expect(await guard(sim, settled)).toEqual({ state: "wall", reason: "system_window" });
  });

  it("reports a departure when the app is in the background", async () => {
    const { sim } = simReturning(state({ app: "background", modal: "none" }));
    expect(await guard(sim, settled)).toEqual({ state: "departure", crashed: false });
  });

  it("reports a crash when the app is not running", async () => {
    const { sim } = simReturning(state({ app: "notRunning", modal: "none" }));
    expect(await guard(sim, settled)).toEqual({ state: "departure", crashed: true });
  });

  it("refuses an unknown app state", async () => {
    const { sim } = simReturning(state({ app: "unknown" }));
    expect(await guard(sim, settled)).toEqual({ state: "unreadable", reason: "unknown_state" });
  });
});

describe("guard: modals", () => {
  it("treats a sheet over the app as a system window", async () => {
    const { sim } = simReturning(state({ app: "foreground", modal: "sheet" }));
    expect(await guard(sim, settled)).toEqual({ state: "wall", reason: "system_window" });
  });

  it("refuses an unknown modal over the app rather than clearing it", async () => {
    const { sim } = simReturning(state({ app: "foreground", modal: "unknown" }));
    expect(await guard(sim, settled)).toEqual({ state: "unreadable", reason: "unknown_state" });
  });

  it("reports a departure, not a wall, when a modal shows with the app in the background", () => {
    expect(judge(state({ app: "background", modal: "alert" }))).toEqual({
      state: "departure",
      crashed: false,
    });
  });
});

describe("guard: readings that cannot be trusted", () => {
  it("refuses when the request fails or times out", async () => {
    const { sim, calls } = simReturning(new Error("helper did not answer"));
    expect(await guard(sim, settled)).toEqual({ state: "unreadable", reason: "failed" });
    expect(calls()).toBe(1);
  });

  it("refuses a stale reading: an input was made while the request was in flight", async () => {
    const clock = 100;
    let inputAt = Number.NEGATIVE_INFINITY;
    const inFlight = {
      state: async () => {
        // The shopper's tap lands while the helper's answer is on its way.
        inputAt = clock + 1;
        return state({ app: "foreground", modal: "none" });
      },
    } as Pick<Sim, "state">;
    const freshness: Freshness = { lastInput: () => inputAt, now: () => clock };
    expect(await guard(inFlight, freshness)).toEqual({ state: "unreadable", reason: "stale" });
  });

  it("accepts a reading taken after the last input", async () => {
    const { sim } = simReturning(state({ app: "foreground", modal: "none" }));
    const freshness: Freshness = { lastInput: () => 50, now: () => 100 };
    expect(await guard(sim, freshness)).toEqual({ state: "clear" });
  });

  it("refuses a state whose fields are not the helper's values", () => {
    const garbled = { app: "launching", modal: "none" } as unknown as HelperState;
    expect(judge(garbled)).toEqual({ state: "unreadable", reason: "unknown_state" });
    expect(judge(null as unknown as HelperState)).toEqual({
      state: "unreadable",
      reason: "unknown_state",
    });
  });
});

describe("guard: a state carries no text from any window", () => {
  it("the verdict holds none of the words a helper might send beside the state", async () => {
    // The spike's helper also sent a `springboard` string; the guard must not carry it into its verdict.
    const withText = {
      ...state({ app: "foreground", modal: "alert" }),
      springboard: "Allow Location Access for this app?",
    } as HelperState;
    const { sim } = simReturning(withText);
    const verdict = await guard(sim, settled);
    expect(verdict).toEqual({ state: "wall", reason: "system_window" });
    expect(JSON.stringify(verdict)).not.toContain("Allow");
  });
});

describe("untilInFront: the wait after a launch (run 49625276710)", () => {
  /**
   * A Sim whose `state` gives the answers in order, then the last one again (an Error answer rejects), on a clock that
   * moves only when the wait sleeps or a reading takes `readMs`.
   */
  function simAnswering(
    answers: readonly (HelperState | Error)[],
    readMs = 0,
  ): {
    sim: Pick<Sim, "state">;
    calls: () => number;
    sleep: (ms: number) => Promise<void>;
    now: () => number;
  } {
    let count = 0;
    let clock = 0;
    const sim = {
      state: () => {
        const answer = answers[Math.min(count, answers.length - 1)] as HelperState | Error;
        count += 1;
        clock += readMs;
        return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
      },
    } as Pick<Sim, "state">;
    return {
      sim,
      calls: () => count,
      sleep: async (ms) => {
        clock += ms;
      },
      now: () => clock,
    };
  }

  it("waits while the app is not yet in front, or the reading fails, and stops at the first reading in front", async () => {
    const fake = simAnswering([
      state({ app: "notRunning" }),
      new Error("busy"),
      state({ app: "background" }),
      state({ app: "foreground" }),
    ]);
    expect(await untilInFront(fake.sim, fake.sleep, fake.now)).toBe(true);
    expect(fake.calls()).toBe(4);
    expect(fake.now()).toBe(1500);
  });

  it("starts no reading after twenty seconds, and says the app did not come to the front", async () => {
    const fake = simAnswering([state({ app: "background" })]);
    expect(await untilInFront(fake.sim, fake.sleep, fake.now)).toBe(false);
    expect(fake.calls()).toBe(40);
    expect(fake.now()).toBeLessThan(20_000);
  });

  it("is bounded by the clock, not by a count, when each reading itself takes long", async () => {
    // A busy helper: the sink's own read asks again for about 15 s before it gives up.
    const fake = simAnswering([new Error("busy")], 15_500);
    expect(await untilInFront(fake.sim, fake.sleep, fake.now)).toBe(false);
    expect(fake.calls()).toBe(2);
    expect(fake.now()).toBeLessThanOrEqual(20_000 + 15_500);
  });

  it("asks once when the app is already in front", async () => {
    const fake = simAnswering([state({ app: "foreground" })]);
    expect(await untilInFront(fake.sim, fake.sleep, fake.now)).toBe(true);
    expect(fake.calls()).toBe(1);
  });
});
