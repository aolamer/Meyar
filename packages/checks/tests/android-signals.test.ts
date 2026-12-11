import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAdb, type Runner, type Streamer } from "../src/android/adb.js";
import {
  AndroidSurface,
  APP_LOG_PROPERTIES,
  type AppLogDevice,
  type AppLogProperty,
  AppLogSession,
  appLogDeviceOf,
} from "../src/android/session.js";
import type { LogStream } from "../src/android/types.js";
import { type Adb, AdbError } from "../src/android/types.js";
import { SignalRecorder } from "../src/signals/recorder.js";
import { isAllowed } from "./support/adb-allowlist.js";

/**
 * The app debug log session (T042). The shared fake adb cannot answer the property and `logcat` calls, so the device
 * here is a stand-in for the `AppLogDevice` the session takes. It records every call and keeps the three properties in
 * memory, so a test can read them as they are before, during and after a run.
 */

const APP = "dev.meyar.demo.store";
const SERIAL = "emulator-5554";
const START_MS = Date.parse("2026-12-11T10:00:00.000Z");
const PLANNED = {
  name: "add_to_cart",
  platform: "firebase",
  params: ["currency", "value"],
} as const;

/** A fake log device with its own properties, the stream's line callback, and every call it received. */
function fakeDevice(initial: Partial<Record<AppLogProperty, string | null>> = {}) {
  const values = new Map<AppLogProperty, string>(
    APP_LOG_PROPERTIES.map((name) => [name, initial[name] ?? ""]),
  );
  const unreadable = new Set<AppLogProperty>(
    APP_LOG_PROPERTIES.filter((name) => initial[name] === null),
  );
  const calls: string[] = [];
  const streams: { app: string; onLine: (line: string) => void; stopped: boolean }[] = [];
  let failSet: AppLogProperty | null = null;
  const device: AppLogDevice = {
    async readProperty(name) {
      calls.push(`read ${name}`);
      if (unreadable.has(name)) return null;
      return values.get(name) ?? "";
    },
    async setProperty(name, value) {
      calls.push(`set ${name}`);
      if (failSet === name) throw new Error("setprop refused");
      values.set(name, value);
    },
    async streamLog(app, onLine): Promise<LogStream | null> {
      // The sink finds the app's pid itself: no process, no stream.
      if (app !== APP) return null;
      calls.push("stream");
      const entry = { app, onLine, stopped: false };
      streams.push(entry);
      let finish: () => void = () => undefined;
      const ended = new Promise<void>((resolve) => {
        finish = resolve;
      });
      return {
        ended,
        async stop() {
          entry.stopped = true;
          finish();
        },
      };
    },
  };
  return {
    device,
    values,
    calls,
    streams,
    failSetOn(name: AppLogProperty) {
      failSet = name;
    },
  };
}

function recorderFor(): SignalRecorder {
  return new SignalRecorder({
    identifying: [],
    plannedParams: (platform, name) =>
      platform === PLANNED.platform && name === PLANNED.name ? [...PLANNED.params] : [],
    send: false,
  });
}

/** The real clock, read before a test fakes `Date`: the surface's settle waits on it, and a frozen one never ends. */
const realNow = Date.now.bind(Date);
const realClock = { now: () => realNow(), sleep: async () => undefined };

/**
 * The surface's own sink. The log session never uses it; `open` does, once, to start the app. The stub starts the app
 * and then answers every dump with a read error, which `open` takes as "the screen is not read yet" (no network, no device).
 */
const stubAdb = {
  async openDeepLink() {
    return { ok: true, activity: null } as const;
  },
  async dump() {
    throw new AdbError("unreadable", "no dump in the test");
  },
} as unknown as Adb;

function surfaceWith(
  device: AppLogDevice,
  options: {
    serial?: string;
    capMs?: number;
    source?: EventEmitter;
    exit?: (code: number) => void;
  } = {},
) {
  const recorder = recorderFor();
  const surface = new AndroidSurface({
    adb: stubAdb,
    app: APP,
    clock: realClock,
    appLog: {
      device,
      serial: "serial" in options ? options.serial : SERIAL,
      app: APP,
      recorder,
      plannedParams: (platform, name) =>
        platform === PLANNED.platform && name === PLANNED.name ? [...PLANNED.params] : [],
      identifying: [],
      startMs: START_MS,
      capMs: options.capMs ?? 60_000,
      signalSource: options.source,
      exit: options.exit,
    },
  });
  return { surface, recorder };
}

/** The `logcat -v epoch` line of one event the app logged (research 12), at `epochSeconds`. */
function feLine(epochSeconds: number, name: string, params: string): string {
  return `${epochSeconds.toFixed(3)} 4242 4242 I FA      : Logging event (FE): ${name}(_ac), Bundle[{${params}}]`;
}

// The visits and the events share one clock, `Date.now() - START_MS`: the clock of the Date is held at the run's start.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START_MS);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("switching on", () => {
  it("keeps the previous values, sets the three properties for the app, and leaves the device's log as it is", async () => {
    const fake = fakeDevice({ "debug.firebase.analytics.app": "", "log.tag.FA": "INFO" });
    const { surface } = surfaceWith(fake.device);
    await surface.begin();
    expect(fake.values.get("debug.firebase.analytics.app")).toBe(APP);
    expect(fake.values.get("log.tag.FA")).toBe("VERBOSE");
    expect(fake.values.get("log.tag.FA-SVC")).toBe("VERBOSE");
    expect(fake.calls.slice(0, 3)).toEqual([
      "read debug.firebase.analytics.app",
      "read log.tag.FA",
      "read log.tag.FA-SVC",
    ]);
    expect(fake.calls.some((call) => call.startsWith("clear"))).toBe(false);
    await surface.close();
  });

  it("is refused, and sets nothing, when the device is not an emulator", async () => {
    const fake = fakeDevice();
    const { surface } = surfaceWith(fake.device, { serial: "192.168.1.9:5555" });
    await surface.begin();
    expect(surface.appLogRefusal).toMatch(/emulator/u);
    expect(fake.calls.filter((call) => call.startsWith("set"))).toEqual([]);
  });

  it("is refused, and sets nothing, when a previous value cannot be read", async () => {
    const fake = fakeDevice({ "log.tag.FA": null });
    const { surface } = surfaceWith(fake.device);
    await surface.begin();
    expect(surface.appLogRefusal).toMatch(/log\.tag\.FA/u);
    expect(fake.calls.filter((call) => call.startsWith("set"))).toEqual([]);
  });

  it("is never switched on without a plan: no device call, and no signals", async () => {
    const fake = fakeDevice();
    const surface = new AndroidSurface({ adb: stubAdb, app: APP, clock: realClock, appLog: null });
    await surface.begin();
    await surface.open("dev.meyar.demo://cart");
    await surface.close();
    expect(fake.calls).toEqual([]);
    expect(surface.signals).toBeUndefined();
    expect(surface.appLogRefusal).toBeNull();
  });
});

describe("restoring", () => {
  const PREVIOUS: Partial<Record<AppLogProperty, string>> = {
    "debug.firebase.analytics.app": "dev.other.app",
    "log.tag.FA": "INFO",
    "log.tag.FA-SVC": "WARN",
  };

  it("puts every property back on a normal end, and stops the stream", async () => {
    const fake = fakeDevice(PREVIOUS);
    const { surface } = surfaceWith(fake.device);
    await surface.begin();
    await surface.open("dev.meyar.demo://cart");
    await surface.close();
    expect(fake.values.get("debug.firebase.analytics.app")).toBe("dev.other.app");
    expect(fake.values.get("log.tag.FA")).toBe("INFO");
    expect(fake.values.get("log.tag.FA-SVC")).toBe("WARN");
    expect(fake.streams[0]?.stopped).toBe(true);
    expect(surface.appLogRestoreFailures).toEqual([]);
  });

  it("restores an empty previous value as empty", async () => {
    const fake = fakeDevice({
      "debug.firebase.analytics.app": "",
      "log.tag.FA": "",
      "log.tag.FA-SVC": "",
    });
    const { surface } = surfaceWith(fake.device);
    await surface.begin();
    await surface.close();
    for (const name of APP_LOG_PROPERTIES) expect(fake.values.get(name)).toBe("");
  });

  it("restores on the time cap, without a close", async () => {
    vi.useFakeTimers();
    const fake = fakeDevice(PREVIOUS);
    const { surface } = surfaceWith(fake.device, { capMs: 5_000 });
    await surface.begin();
    expect(fake.values.get("log.tag.FA")).toBe("VERBOSE");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fake.values.get("debug.firebase.analytics.app")).toBe("dev.other.app");
    expect(fake.values.get("log.tag.FA")).toBe("INFO");
    expect(fake.values.get("log.tag.FA-SVC")).toBe("WARN");
  });

  it("restores when the wall ends the run, as the run's close does", async () => {
    const fake = fakeDevice(PREVIOUS);
    const { surface } = surfaceWith(fake.device);
    await surface.begin();
    // A wall ends the step's run through the same close the run makes in its finally.
    await surface.close();
    expect(fake.values.get("log.tag.FA-SVC")).toBe("WARN");
  });

  it("restores when the run crashes, through its finally", async () => {
    const fake = fakeDevice(PREVIOUS);
    const { surface } = surfaceWith(fake.device);
    await surface.begin();
    await expect(
      (async () => {
        try {
          throw new Error("the run crashed");
        } finally {
          await surface.close();
        }
      })(),
    ).rejects.toThrow("the run crashed");
    expect(fake.values.get("debug.firebase.analytics.app")).toBe("dev.other.app");
    expect(fake.values.get("log.tag.FA")).toBe("INFO");
  });

  it("restores on SIGINT, then exits with the interrupt's code", async () => {
    const fake = fakeDevice(PREVIOUS);
    const source = new EventEmitter();
    const exit = vi.fn();
    const { surface } = surfaceWith(fake.device, { source, exit });
    await surface.begin();
    await surface.open("dev.meyar.demo://cart");
    source.emit("SIGINT");
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(130));
    expect(fake.values.get("debug.firebase.analytics.app")).toBe("dev.other.app");
    expect(fake.values.get("log.tag.FA")).toBe("INFO");
    expect(fake.values.get("log.tag.FA-SVC")).toBe("WARN");
    expect(fake.streams[0]?.stopped).toBe(true);
  });

  it("puts the properties back when a set fails part way, and does not leave the run switched on", async () => {
    const fake = fakeDevice(PREVIOUS);
    fake.failSetOn("log.tag.FA");
    const { surface } = surfaceWith(fake.device);
    await surface.begin();
    expect(surface.appLogRefusal).toMatch(/could not be set/u);
    expect(fake.values.get("log.tag.FA")).toBe("INFO");
    expect(fake.values.get("log.tag.FA-SVC")).toBe("WARN");
  });
});

describe("reading", () => {
  it("feeds a line to the reader, and records its event on the step's visit", async () => {
    const fake = fakeDevice();
    const { surface, recorder } = surfaceWith(fake.device);
    await surface.begin();
    surface.signals?.openVisit({ scenario: "buy", step: 1, page: "/product" });
    surface.signals?.landVisit("buy", "/product");
    await surface.open("dev.meyar.demo://product");
    const stream = fake.streams[0];
    expect(stream?.app).toBe(APP);
    // The first event arrives during step 1, the second during step 2.
    vi.setSystemTime(START_MS + 1_000);
    stream?.onLine(feLine(START_MS / 1000 + 1, "add_to_cart", "currency=SAR, value=57.5"));
    vi.setSystemTime(START_MS + 2_000);
    surface.signals?.openVisit({ scenario: "buy", step: 2, page: "/cart" });
    surface.signals?.landVisit("buy", "/cart");
    vi.setSystemTime(START_MS + 3_000);
    stream?.onLine(feLine(START_MS / 1000 + 3, "add_to_cart", "currency=SAR, value=12"));

    const visits = recorder.visits();
    expect(visits.map((visit) => visit.step)).toEqual([1, 2]);
    expect(visits[0]?.tracking.map((event) => event.name)).toEqual(["add_to_cart"]);
    expect(visits[0]?.tracking[0]?.platform).toBe("firebase");
    expect(visits[0]?.tracking[0]?.params).toEqual({ currency: "SAR", value: 57.5 });
    expect(visits[1]?.tracking[0]?.params).toEqual({ currency: "SAR", value: 12 });
    await surface.close();
  });

  it("places an event by when its line arrived, so an emulator clock behind the host's cannot put it on the step before (T051)", async () => {
    const fake = fakeDevice();
    const { surface, recorder } = surfaceWith(fake.device);
    await surface.begin();
    surface.signals?.openVisit({ scenario: "buy", step: 0, page: "/product" });
    await surface.open("dev.meyar.demo://product");
    vi.setSystemTime(START_MS + 2_000);
    surface.signals?.openVisit({ scenario: "buy", step: 1, page: "/cart" });
    // The tap of step 1 is logged at the emulator's 1.7 s, which is the host's 2.2 s: the emulator's clock lags.
    vi.setSystemTime(START_MS + 2_200);
    fake.streams[0]?.onLine(
      feLine(START_MS / 1000 + 1.7, "add_to_cart", "currency=SAR, value=57.5"),
    );
    const visits = recorder.visits();
    expect(visits[0]?.tracking).toEqual([]);
    expect(visits[1]?.tracking.map((event) => event.name)).toEqual(["add_to_cart"]);
    await surface.close();
  });

  it("keeps no line text: an unplanned value of the line never reaches the recorder", async () => {
    const fake = fakeDevice();
    const { surface, recorder } = surfaceWith(fake.device);
    await surface.begin();
    surface.signals?.openVisit({ scenario: "buy", step: 1, page: "/cart" });
    await surface.open("dev.meyar.demo://cart");
    fake.streams[0]?.onLine(
      feLine(START_MS / 1000 + 1, "add_to_cart", "currency=SAR, coupon=SECRET-CODE-7731"),
    );
    expect(JSON.stringify(recorder.visits())).not.toContain("SECRET-CODE-7731");
    // The reader has already split the line to the planned names, so the recorder holds the planned value only.
    expect(recorder.visits()[0]?.tracking[0]?.params).toEqual({ currency: "SAR" });
    await surface.close();
  });

  it("drops a line that is not an analytics line without recording anything", async () => {
    const fake = fakeDevice();
    const { surface, recorder } = surfaceWith(fake.device);
    await surface.begin();
    surface.signals?.openVisit({ scenario: "buy", step: 1, page: "/cart" });
    await surface.open("dev.meyar.demo://cart");
    fake.streams[0]?.onLine("01-01 00:00:00.000 1 1 I OtherTag: nothing to see");
    expect(recorder.visits()[0]?.tracking).toEqual([]);
    await surface.close();
  });
});

describe("the real device, built on the sink", () => {
  it("switches on and restores through allowed calls only, and starts the stream for the app's pid", async () => {
    const sent: string[][] = [];
    const streamed: string[][] = [];
    const run: Runner = async (_file, args) => {
      sent.push([...args]);
      const pidof = args.includes("pidof");
      const stdout = new TextEncoder().encode(pidof ? "4242\n" : "");
      return { code: 0, stdout, stderr: "", timedOut: false, missing: false };
    };
    const stream: Streamer = (_file, args) => {
      streamed.push([...args]);
      return { ended: Promise.resolve(), stop: async () => undefined };
    };
    const device = appLogDeviceOf(createAdb({ serial: SERIAL, run, stream }));
    const recorder = recorderFor();
    const session = new AppLogSession({
      device,
      serial: SERIAL,
      app: APP,
      recorder,
      plannedParams: () => [],
      identifying: [],
      startMs: START_MS,
      capMs: 60_000,
      signalSource: new EventEmitter(),
      exit: () => undefined,
    });
    expect(await session.start()).toEqual({ ok: true });
    await session.follow();
    await session.stop();
    expect(streamed).toEqual([
      ["-s", SERIAL, "logcat", "-v", "epoch", "--pid", "4242", "-s", "FA", "FA-SVC"],
    ]);
    // Start: the three properties set. Stop: each put back to its previous value, which was empty.
    const sets = sent.filter((args) => args.includes("setprop")).map((args) => args.slice(-2));
    expect(sets).toEqual([
      ["debug.firebase.analytics.app", APP],
      ["log.tag.FA", "VERBOSE"],
      ["log.tag.FA-SVC", "VERBOSE"],
      ["debug.firebase.analytics.app", "''"],
      ["log.tag.FA", "''"],
      ["log.tag.FA-SVC", "''"],
    ]);
    for (const args of [...sent, ...streamed]) {
      expect(isAllowed(args), args.join(" ")).toBe(true);
    }
  });
});
