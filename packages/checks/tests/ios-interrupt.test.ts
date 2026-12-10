import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { type SignalSource, stopOnInterrupt } from "../src/ios/interrupt.js";

/** A signal source of its own: the test never touches the signals of the real process. */
function source(): SignalSource & EventEmitter {
  return new EventEmitter() as SignalSource & EventEmitter;
}

const later = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("stopping the helper when the run is interrupted", () => {
  it("stops the helper once on Ctrl+C, then exits with 130", async () => {
    const signals = source();
    const events: string[] = [];
    stopOnInterrupt(
      async () => {
        events.push("stop");
      },
      (code) => events.push(`exit ${code}`),
      signals,
    );
    signals.emit("SIGINT");
    signals.emit("SIGINT");
    signals.emit("SIGTERM");
    await later();
    expect(events).toEqual(["stop", "exit 130"]);
  });

  it("exits with 143 on a terminate signal", async () => {
    const signals = source();
    const codes: number[] = [];
    stopOnInterrupt(
      async () => undefined,
      (code) => codes.push(code),
      signals,
    );
    signals.emit("SIGTERM");
    await later();
    expect(codes).toEqual([143]);
  });

  it("exits even when stopping the helper fails", async () => {
    const signals = source();
    const codes: number[] = [];
    stopOnInterrupt(
      () => Promise.reject(new Error("the Simulator is gone")),
      (code) => codes.push(code),
      signals,
    );
    signals.emit("SIGINT");
    await later();
    expect(codes).toEqual([130]);
  });

  it("takes its listeners away when the run ends by itself, and then does nothing", async () => {
    const signals = source();
    let stops = 0;
    const release = stopOnInterrupt(
      async () => {
        stops += 1;
      },
      () => undefined,
      signals,
    );
    expect(signals.listenerCount("SIGINT")).toBe(1);
    expect(signals.listenerCount("SIGTERM")).toBe(1);
    release();
    expect(signals.listenerCount("SIGINT")).toBe(0);
    expect(signals.listenerCount("SIGTERM")).toBe(0);
    signals.emit("SIGINT");
    await later();
    expect(stops).toBe(0);
  });
});
