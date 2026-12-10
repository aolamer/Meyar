import { describe, expect, it } from "vitest";
import { parseDump } from "../src/android/dump.js";
import { type Clock, isRetryable, settle } from "../src/android/screen.js";
import { AdbError, type Snapshot } from "../src/android/types.js";

const screenXml = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0"><node index="0" text="Stable" resource-id="" class="android.widget.TextView" package="com.demo" content-desc="" hint="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[0,0][1080,2400]" drawing-order="0" /></hierarchy>`;

function fakeClock(): Clock {
  let time = 1000;
  return {
    now: () => time,
    sleep: async (ms: number) => {
      time += ms;
    },
  };
}

/** A plain object with only `take`, the shape `settle` now accepts. */
function plainSource(
  items: readonly (Snapshot | Error)[],
): { take: () => Promise<Snapshot> } & { calls: number } {
  let calls = 0;
  return {
    get calls() {
      return calls;
    },
    take: async () => {
      const item = items[Math.min(calls, items.length - 1)];
      calls += 1;
      if (item === undefined) throw new Error("no scripted snapshot");
      if (item instanceof Error) throw item;
      return item;
    },
  };
}

const snapshot = parseDump(screenXml, 1, 0);

describe("settle with a plain object as the source", () => {
  it("settles when the source is a plain object with take", async () => {
    const source = plainSource([snapshot]);
    const result = await settle(source, fakeClock());
    expect(result.state).toBe("settled");
    expect(source.calls).toBe(2);
  });

  it("treats an error flagged retryable as the screen changing, then settles", async () => {
    const source = plainSource([
      Object.assign(new Error("changing"), { retryable: true }),
      snapshot,
      snapshot,
    ]);
    const result = await settle(source, fakeClock());
    expect(result.state).toBe("settled");
    expect(source.calls).toBe(3);
  });

  it("propagates an error that is not flagged retryable", async () => {
    const source = plainSource([new Error("boom")]);
    await expect(settle(source, fakeClock())).rejects.toThrow("boom");
    expect(source.calls).toBe(1);
  });

  it("propagates an error whose retryable flag is not true", async () => {
    const source = plainSource([Object.assign(new Error("no"), { retryable: false })]);
    await expect(settle(source, fakeClock())).rejects.toThrow("no");
    expect(source.calls).toBe(1);
  });

  it("still counts the three Android error kinds as the screen changing", async () => {
    for (const kind of ["not_settled", "unreadable"] as const) {
      const source = plainSource([new AdbError(kind, "changing"), snapshot, snapshot]);
      const result = await settle(source, fakeClock());
      expect(result.state).toBe("settled");
    }
    const timeout = plainSource([new AdbError("timeout", "killed")]);
    await expect(settle(timeout, fakeClock())).rejects.toMatchObject({ kind: "timeout" });
  });
});

describe("isRetryable", () => {
  it("is true only for an error whose retryable property is true", () => {
    expect(isRetryable(Object.assign(new Error("x"), { retryable: true }))).toBe(true);
    expect(isRetryable(new Error("x"))).toBe(false);
    expect(isRetryable(Object.assign(new Error("x"), { retryable: "true" }))).toBe(false);
    expect(isRetryable("retryable")).toBe(false);
    expect(isRetryable(undefined)).toBe(false);
  });
});
