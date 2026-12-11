import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FIRST_RECORD_WAIT_MS, IosLogSession, IosSignals, IosSurface } from "../src/ios/session.js";
import {
  createDebugLogSink,
  createSim,
  DEBUG_DEFAULT_KEYS,
  DEBUG_LAUNCH_ARGUMENTS,
  type DebugLogSink,
  type LogStarter,
  type Runner,
  type RunResult,
} from "../src/ios/sim.js";
import type { Sim } from "../src/ios/types.js";
import { SignalRecorder } from "../src/signals/recorder.js";
import { matchesAllowedCommand } from "./support/ios-allowlist.js";

// The iOS debug log (spec 008, research 12) against a fake `xcrun`: every call is recorded, the log stream is a stand-in
// the test feeds lines into, and the wait after a launch is a stand-in that moves the stream on. No Simulator is touched.

const UDID = "1A2B3C4D-1111-2222-3333-444455556666";
const APP = "dev.meyar.demo.store";
const EXECUTABLE = "DemoStore";
// As `simctl appinfo` prints it (fixtures/demo-ios-app/recorded): a plain name bare, an identifier with dots in quotes.
const APP_INFO = `{\n    CFBundleExecutable = ${EXECUTABLE};\n    CFBundleIdentifier = "${APP}";\n}\n`;
const WAIT_POLLS = FIRST_RECORD_WAIT_MS / 500;
const RECORDED = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../fixtures/demo-ios-app/recorded",
);

interface Call {
  readonly file: string;
  readonly args: readonly string[];
}

interface Stream {
  readonly args: readonly string[];
  readonly onLine: (line: string) => void;
  stops: number;
}

/** A fake `xcrun`: it records each call and answers 0, except what `answer` changes. */
function fakeRun(
  calls: Call[],
  answer?: (args: readonly string[]) => Partial<RunResult> | undefined,
): Runner {
  return async (file, args) => {
    // Every call the fake makes is checked against the allowlist, as the sink's other calls are (ios-allowlist.ts).
    const verdict = matchesAllowedCommand(file, args);
    if (!verdict.ok) throw new Error(`the allowlist refuses the call: ${verdict.reason}`);
    calls.push({ file, args: [...args] });
    const base: RunResult = {
      code: 0,
      stdout: new Uint8Array(),
      stderr: "",
      timedOut: false,
      missing: false,
    };
    const override = answer?.(args) ?? {};
    if (args[1] === "appinfo" && override.code === undefined && override.stdout === undefined) {
      return { ...base, stdout: Buffer.from(APP_INFO) };
    }
    return { ...base, ...override };
  };
}

/** A fake `log stream`: each start is kept, with the function the lines go to and the number of stops. */
function fakeLog(streams: Stream[]): LogStarter {
  return (file, args, onLine) => {
    const verdict = matchesAllowedCommand(file, args);
    if (!verdict.ok) throw new Error(`the allowlist refuses the stream: ${verdict.reason}`);
    const stream: Stream = { args: [...args], onLine, stops: 0 };
    streams.push(stream);
    return {
      exited: new Promise<number | null>(() => undefined),
      stop: () => {
        stream.stops += 1;
      },
    };
  };
}

/** The time of an epoch millisecond in the form `log stream` writes: `2026-12-11 10:00:00.123456+0000`. */
function stampOf(ms: number): string {
  const iso = new Date(ms).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)}.${iso.slice(20, 23)}000+0000`;
}

/** One `log stream` record holding one analytics event, as the app writes it (research 12). */
function eventRecord(ms: number, lines: readonly string[] = []): string {
  const message = [
    "11.5.0 - [FirebaseAnalytics][I-ACS023051] Logging event: origin, name, params: app, add_to_cart (_ac), {",
    "  value (_v) = 57.5;",
    "  currency (_c) = SAR;",
    "  user_id (_uid) = u-private-123;",
    "  coupon (_cp) = SECRET-CODE;",
    ...lines,
    "}",
  ].join("\n");
  return JSON.stringify({ eventMessage: message, timestamp: stampOf(ms) });
}

function labelsOf(calls: readonly Call[]): string[] {
  const labels: string[] = [];
  for (const { args } of calls) {
    if (args[1] === "launch") labels.push("launch");
    else if (args[1] === "terminate") labels.push("terminate");
    else if (args.includes("defaults")) {
      labels.push(args[args.indexOf("defaults") + 1] ?? "");
    }
  }
  return labels;
}

/** The sim and the debug-log sink of one run, both answered by the same fake `xcrun` and the same fake log stream. */
function makeSim(
  calls: Call[],
  streams: Stream[],
  options: { answer?: Parameters<typeof fakeRun>[1]; debug?: boolean } = {},
): { sim: Sim; sink: DebugLogSink } {
  const run = fakeRun(calls, options.answer);
  const sim = createSim({
    udid: UDID,
    app: APP,
    urlSchemes: [],
    helperProject: "helper-ios/MeyarHelper.xcodeproj",
    helperVersion: "1",
    run,
    ...(options.debug === false ? {} : { debugArguments: DEBUG_LAUNCH_ARGUMENTS }),
  });
  const sink = createDebugLogSink({ udid: UDID, app: APP, run, startLog: fakeLog(streams) });
  return { sim, sink };
}

/** The plan names two parameters of `add_to_cart` and none of anything else. */
function plannedParams(_platform: string, name: string): readonly string[] {
  return name === "add_to_cart" ? ["value", "currency"] : [];
}

function recorderOf(): SignalRecorder {
  return new SignalRecorder({ identifying: [], plannedParams, send: false });
}

function sessionOf(
  sink: DebugLogSink,
  sim: Sim,
  signals: IosSignals,
  sleep: (ms: number) => Promise<void>,
): IosLogSession {
  return new IosLogSession({
    sink,
    sim,
    signals,
    endpoint: "firebase-app",
    plannedParams: plannedParams,
    identifying: [],
    sleep,
  });
}

describe("the app's executable", () => {
  for (const xcode of ["xcode-26.6", "xcode-27.2"]) {
    it(`reads the name from the appinfo output recorded under ${xcode}, where it is not quoted (T051)`, async () => {
      const recorded = readFileSync(
        path.join(RECORDED, xcode, "06-app-version", "stdout.txt"),
        "utf8",
      );
      const output = recorded.slice(recorded.indexOf("{"), recorded.indexOf("\n}\n") + 3);
      const calls: Call[] = [];
      const { sink } = makeSim(calls, [], {
        answer: (args) =>
          args.includes("appinfo") ? { stdout: new TextEncoder().encode(output) } : undefined,
      });
      expect(await sink.executableName()).toBe("DemoStore");
    });
  }

  it("reads a quoted name too", async () => {
    const { sink } = makeSim([], [], {
      answer: (args) =>
        args.includes("appinfo")
          ? { stdout: new TextEncoder().encode('{\n    CFBundleExecutable = "Demo Store";\n}\n') }
          : undefined,
    });
    expect(await sink.executableName()).toBe("Demo Store");
  });
});

describe("the launch", () => {
  it("passes the debug arguments after the bundle identifier when the run has a plan", async () => {
    const calls: Call[] = [];
    const { sim } = makeSim(calls, []);
    expect(await sim.launchApp()).toBe("ok");
    expect(calls.at(-1)?.args).toEqual([
      "simctl",
      "launch",
      UDID,
      APP,
      "-FIRAnalyticsDebugEnabled",
      "-FIRDebugEnabled",
      "-FIRAnalyticsVerboseLoggingEnabled",
    ]);
  });

  it("launches with no argument when nothing was asked for, and refuses a malformed one", async () => {
    const calls: Call[] = [];
    const { sim } = makeSim(calls, [], { debug: false });
    await sim.launchApp();
    expect(calls.at(-1)?.args).toEqual(["simctl", "launch", UDID, APP]);
    expect(() =>
      createSim({
        udid: UDID,
        app: APP,
        urlSchemes: [],
        helperProject: "helper-ios/MeyarHelper.xcodeproj",
        helperVersion: "1",
        debugArguments: ["-FIR Debug Enabled"],
      }),
    ).toThrow();
  });
});

describe("nothing switched on without a plan", () => {
  it("starts no log stream and records nothing when the surface has no session", async () => {
    const calls: Call[] = [];
    const streams: Stream[] = [];
    const { sim } = makeSim(calls, streams, { debug: false });
    const surface = new IosSurface({ sim, app: APP });
    expect(surface.signals).toBeUndefined();
    expect(surface.logSession).toBeUndefined();
    await surface.close();
    expect(streams).toEqual([]);
    expect(calls.some((call) => call.args.includes("defaults"))).toBe(false);
  });
});

describe("the log session", () => {
  it("reads the arguments' records, feeds them, and writes no defaults when a record comes", async () => {
    const calls: Call[] = [];
    const streams: Stream[] = [];
    const { sim, sink } = makeSim(calls, streams);
    const recorder = recorderOf();
    const signals = new IosSignals(recorder, Date.now());
    const session = sessionOf(sink, sim, signals, async () => {
      streams[0]?.onLine(eventRecord(Date.now()));
    });

    signals.openVisit({ scenario: "buy", step: 2, page: null });
    expect(await session.start()).toBe("started");

    expect(streams).toHaveLength(1);
    const predicate = streams[0]?.args.at(-1) ?? "";
    expect(streams[0]?.args.slice(0, 9)).toEqual([
      "simctl",
      "spawn",
      UDID,
      "log",
      "stream",
      "--level",
      "debug",
      "--style",
      "ndjson",
    ]);
    expect(predicate).toContain('category == "[FirebaseAnalytics]"');
    expect(predicate).toContain(`process == "${EXECUTABLE}"`);
    expect(session.fallbackUsed).toBe(false);
    expect(labelsOf(calls)).toEqual(["launch"]);
    expect(session.state).toBe("started");
  });

  it("puts a read record on the visit open at its time, keeps only planned parameters, and no record text", async () => {
    const calls: Call[] = [];
    const streams: Stream[] = [];
    const { sim, sink } = makeSim(calls, streams);
    const recorder = recorderOf();
    const signals = new IosSignals(recorder, Date.now());
    // The app's event arrives while the first-record wait runs, so no fallback is needed.
    const session = sessionOf(sink, sim, signals, async () => {
      streams[0]?.onLine(eventRecord(Date.now(), ["  coupon2 (_c2) = TOKEN-XYZ;"]));
    });

    signals.openVisit({ scenario: "buy", step: 2, page: null });
    expect(await session.start()).toBe("started");
    await session.stop();

    const visits = recorder.visits();
    const step2 = visits.find((visit) => visit.step === 2);
    expect(step2?.tracking).toHaveLength(1);
    const event = step2?.tracking[0];
    expect(event?.name).toBe("add_to_cart");
    expect(event?.platform).toBe("firebase");
    expect(event?.params).toEqual({ value: 57.5, currency: "SAR" });
    expect(event?.identifying).toEqual(["user_id"]);
    expect(event?.otherNames).toEqual(["coupon", "coupon2"]);

    const everything = JSON.stringify(visits);
    expect(everything).not.toContain("u-private-123");
    expect(everything).not.toContain("SECRET-CODE");
    expect(everything).not.toContain("TOKEN-XYZ");
  });

  it("falls back when no record comes in time: writes the defaults, restarts the app, and names it", async () => {
    const calls: Call[] = [];
    const streams: Stream[] = [];
    const { sim, sink } = makeSim(calls, streams);
    const recorder = recorderOf();
    const signals = new IosSignals(recorder, Date.now());
    let waits = 0;
    const session = sessionOf(sink, sim, signals, async () => {
      waits += 1;
    });

    expect(await session.start()).toBe("started");
    expect(waits).toBe(WAIT_POLLS);
    expect(session.fallbackUsed).toBe(true);
    expect(labelsOf(calls)).toEqual([
      "launch",
      ...DEBUG_DEFAULT_KEYS.map(() => "write"),
      "terminate",
      "launch",
    ]);
    const writes = calls.filter((call) => call.args.includes("write"));
    expect(writes.map((call) => call.args.slice(-4))).toEqual(
      DEBUG_DEFAULT_KEYS.map((key) => [APP, key, "-bool", "YES"]),
    );
  });

  it("deletes the defaults and stops the stream when the run closes, after a fallback", async () => {
    const calls: Call[] = [];
    const streams: Stream[] = [];
    const { sim, sink } = makeSim(calls, streams);
    const recorder = recorderOf();
    const signals = new IosSignals(recorder, Date.now());
    const session = sessionOf(sink, sim, signals, async () => undefined);

    await session.start();
    const surface = new IosSurface({ sim, app: APP, logSession: session });
    expect(surface.signals).toBe(signals);
    await surface.close();
    await surface.close();

    expect(streams[0]?.stops).toBe(1);
    expect(labelsOf(calls).filter((label) => label === "delete")).toHaveLength(
      DEBUG_DEFAULT_KEYS.length,
    );
    expect(
      calls.filter((call) => call.args.includes("delete")).map((call) => call.args.at(-1)),
    ).toEqual(DEBUG_DEFAULT_KEYS);
    await session.stop();
    expect(labelsOf(calls).filter((label) => label === "delete")).toHaveLength(
      DEBUG_DEFAULT_KEYS.length,
    );
  });

  it("does not delete defaults that were never written, and stops the stream on close", async () => {
    const calls: Call[] = [];
    const streams: Stream[] = [];
    const { sim, sink } = makeSim(calls, streams);
    const recorder = recorderOf();
    const signals = new IosSignals(recorder, Date.now());
    const session = sessionOf(sink, sim, signals, async () => {
      streams[0]?.onLine(eventRecord(Date.now()));
    });

    await session.start();
    await session.stop();
    expect(streams[0]?.stops).toBe(1);
    expect(calls.some((call) => call.args.includes("delete"))).toBe(false);
  });

  it("cleans up when the defaults cannot be written: the error goes out and the stream is stopped", async () => {
    const calls: Call[] = [];
    const streams: Stream[] = [];
    const { sim, sink } = makeSim(calls, streams, {
      answer: (args) => (args.includes("write") ? { code: 1 } : undefined),
    });
    const recorder = recorderOf();
    const signals = new IosSignals(recorder, Date.now());
    const session = sessionOf(sink, sim, signals, async () => undefined);

    await expect(session.start()).rejects.toThrow();
    expect(streams[0]?.stops).toBe(1);
    expect(calls.filter((call) => call.args.includes("delete"))).toHaveLength(
      DEBUG_DEFAULT_KEYS.length,
    );
  });

  it("ignores a record that comes after the session stopped", async () => {
    const calls: Call[] = [];
    const streams: Stream[] = [];
    const { sim, sink } = makeSim(calls, streams);
    const recorder = recorderOf();
    const signals = new IosSignals(recorder, Date.now());
    const session = sessionOf(sink, sim, signals, async () => undefined);
    signals.openVisit({ scenario: "buy", step: 1, page: null });
    await session.start();
    await session.stop();
    streams[0]?.onLine(eventRecord(Date.now()));
    expect(recorder.visits().flatMap((visit) => visit.tracking)).toEqual([]);
  });

  it("gives an unavailable state, and no stream, when the app's executable cannot be read", async () => {
    const calls: Call[] = [];
    const streams: Stream[] = [];
    const { sim, sink } = makeSim(calls, streams, {
      answer: (args) => (args[1] === "appinfo" ? { code: 1 } : undefined),
    });
    const recorder = recorderOf();
    const session = sessionOf(sink, sim, new IosSignals(recorder), async () => undefined);
    expect(await session.start()).toBe("unavailable");
    expect(session.state).toBe("unavailable");
    expect(streams).toEqual([]);
  });
});
