import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type HelperClient, type HelperConnection, HelperError } from "../src/ios/helper-client.js";
import {
  CALL_MS,
  createSim,
  FIRST_CALL_MS,
  type Runner,
  type RunResult,
  type SimOptions,
  START_CAP_MS,
  STOP_GRACE_MS,
  type StartedProcess,
  type Starter,
} from "../src/ios/sim.js";
import { type ExpectedElement, IOS_OPERATIONS, IosRunError, type Sim } from "../src/ios/types.js";
import { matchesAllowedCommand } from "./support/ios-allowlist.js";

const UDID = "1A2B3C4D-1111-2222-3333-444455556666";
const APP = "dev.meyar.demo.store";
const TOKEN = "ab".repeat(16);
const PORT = 40123;
const SCREEN = { width: 390, height: 844 };
const EXPECT: ExpectedElement = { type: "button", identifier: "checkout", label: "Checkout" };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0]);
const NO_OUTPUT = new Uint8Array();

interface Call {
  readonly file: string;
  readonly args: readonly string[];
  readonly timeoutMs: number;
}

interface Start {
  readonly file: string;
  readonly args: readonly string[];
  /** The variables the start added to the process's environment: the port, the token and the app. */
  readonly env: Readonly<Record<string, string>>;
  /** The `.xctestrun` the start names, as Xcode wrote it. */
  readonly xctestrun: string;
}

interface Request {
  readonly name: string;
  readonly args: readonly unknown[];
}

interface Setup {
  /** Overrides the answer of one program; `undefined` keeps the standard answer. */
  readonly answer?: (file: string, args: readonly string[]) => Partial<RunResult> | undefined;
  /** False: the helper's health check always fails. */
  readonly healthy?: boolean;
  /** False: the build writes no `.xctestrun`. */
  readonly producesProduct?: boolean;
  /** The output the started helper process reports. */
  readonly output?: string;
  /** What the helper does with a link: `refused` (a reason), or `broken` (no answer). Anything else opens it. */
  readonly link?: "refused" | "broken" | "late";
  /** The states of the app the helper reports, one per `state` call; the last one repeats. Default: always in front. */
  readonly appStates?: readonly string[];
  /** How many of the first `state` calls, and how many of the first link calls, the helper answers `busy`. */
  readonly busyStates?: number;
  /** The first `state` calls the helper answers `late` (it started and ran past its deadline) instead of `busy`. */
  readonly lateStates?: number;
  readonly busyLinks?: number;
  /** The first `snapshot` calls the helper answers `late` (the tree took longer than the helper's deadline). */
  readonly lateSnapshots?: number;
  /** How far the fake clock moves during each `state` call, as a slow helper's read does. Default: not at all. */
  readonly stateMs?: number;
}

interface FakeProcess extends StartedProcess {
  kills: number;
  exit(code?: number | null): void;
}

interface Harness {
  readonly sim: Sim;
  readonly calls: Call[];
  readonly starts: Start[];
  readonly requests: Request[];
  readonly connections: HelperConnection[];
  readonly processes: FakeProcess[];
  readonly cache: string;
  /** The fake clock, which moves only when the sim sleeps. */
  readonly now: () => number;
}

let scratch: string;

beforeEach(() => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-ios-sim-test-"));
});

afterEach(() => {
  fs.rmSync(scratch, { recursive: true, force: true });
});

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** Every file under a folder, with its path. An empty list when the folder does not exist. */
function listFiles(folder: string): string[] {
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(folder, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}

/** The answer of a program when the test does not say otherwise: a success that builds what a build should build. */
function standardAnswer(file: string, args: readonly string[], setup: Setup): Partial<RunResult> {
  if (file === "xcodebuild" && args[0] === "-version") {
    return { stdout: bytes("Xcode 26.6\nBuild version 17F113\n") };
  }
  if (file === "xcodebuild" && args[0] === "build-for-testing") {
    const derived = args[args.indexOf("-derivedDataPath") + 1] ?? "";
    if (setup.producesProduct !== false) {
      const products = path.join(derived, "Build", "Products");
      fs.mkdirSync(products, { recursive: true });
      fs.writeFileSync(path.join(products, "MeyarHelper_iphonesimulator.xctestrun"), "<plist/>");
    }
    return {};
  }
  if (args[1] === "list") return { stdout: bytes('{"devices":{}}') };
  if (args[1] === "appinfo") {
    return { stdout: bytes(`{ CFBundleIdentifier = "${APP}"; CFBundleVersion = "34"; }`) };
  }
  if (args[1] === "ui" && args[3] === "content_size") return { stdout: bytes("medium\n") };
  if (args[1] === "ui" && args[3] === "appearance") return { stdout: bytes("dark\n") };
  if (args[1] === "spawn") {
    return { stdout: bytes('(\n    "en-US"\n)\n') };
  }
  return {};
}

function fakeProcess(output: string): FakeProcess {
  let finish: (code: number | null) => void = () => undefined;
  const proc: FakeProcess = {
    kills: 0,
    exited: new Promise<number | null>((resolve) => {
      finish = resolve;
    }),
    output: () => output,
    kill(): void {
      proc.kills += 1;
    },
    exit(code: number | null = 0): void {
      finish(code);
    },
  };
  return proc;
}

/** A helper client that records each request and answers the way a healthy helper does. */
function fakeClient(
  setup: Setup,
  requests: Request[],
  advance: (ms: number) => void,
): HelperClient {
  let stateCalls = 0;
  let linkCalls = 0;
  let snapshotCalls = 0;
  const log = (name: string, args: readonly unknown[]): void => {
    requests.push({ name, args });
  };
  const client = {
    health: async () => {
      log("health", []);
      if (setup.healthy === false) throw new Error("no answer");
      return { version: "1.0.0", app: APP };
    },
    state: async () => {
      log("state", []);
      advance(setup.stateMs ?? 0);
      if (stateCalls < (setup.busyStates ?? 0)) {
        stateCalls += 1;
        throw new HelperError("refused", "The helper refused the request (busy).", "busy");
      }
      if (stateCalls < (setup.lateStates ?? 0)) {
        stateCalls += 1;
        throw new HelperError("refused", "The helper refused the request (late).", "late");
      }
      const states = setup.appStates ?? ["foreground"];
      return {
        app: states[Math.min(stateCalls++, states.length - 1)] ?? "foreground",
        modal: "none",
        keyboardUp: false,
        screen: { ...SCREEN, scale: 3 },
      };
    },
    snapshot: async () => {
      log("snapshot", []);
      if (snapshotCalls < (setup.lateSnapshots ?? 0)) {
        snapshotCalls += 1;
        throw new HelperError("refused", "The helper refused the request (late).", "late");
      }
      return { elements: [], truncated: false };
    },
    tap: async (bounds: unknown, x: number, y: number, expect: unknown) => {
      log("tap", [bounds, x, y, expect]);
    },
    typeDigits: async (text: string) => {
      log("typeDigits", [text]);
    },
    clearField: async (length: number) => {
      log("clearField", [length]);
    },
    leaveField: async (bounds: unknown, x: number, y: number, expect: unknown) => {
      log("leaveField", [bounds, x, y, expect]);
      return "left";
    },
    swipe: async (bounds: unknown, x1: number, y1: number, x2: number, y2: number, ms: number) => {
      log("swipe", [bounds, x1, y1, x2, y2, ms]);
    },
    activate: async () => {
      log("activate", []);
    },
    openLink: async (url: string) => {
      log("openLink", [url]);
      if (linkCalls++ < (setup.busyLinks ?? 0)) {
        throw new HelperError("refused", "The helper refused the request (busy).", "busy");
      }
      if (setup.link === "refused") throw new HelperError("refused", "refused", "modal");
      if (setup.link === "late") throw new HelperError("refused", "late", "late");
      if (setup.link === "broken") throw new HelperError("timeout", "no answer");
    },
    shutdown: async () => {
      log("shutdown", []);
    },
  };
  return client as unknown as HelperClient;
}

/** A Sim with every process and connection faked; the clock only moves when the sim sleeps. */
function harness(setup: Setup = {}, overrides: Partial<SimOptions> = {}): Harness {
  const calls: Call[] = [];
  const starts: Start[] = [];
  const requests: Request[] = [];
  const connections: HelperConnection[] = [];
  const processes: FakeProcess[] = [];
  const cache = path.join(scratch, "cache");
  let clock = 0;

  const run: Runner = async (file, args, options) => {
    calls.push({ file, args: [...args], timeoutMs: options.timeoutMs });
    const custom = setup.answer?.(file, args);
    return {
      code: 0,
      stdout: NO_OUTPUT,
      stderr: "",
      timedOut: false,
      missing: false,
      ...standardAnswer(file, args, setup),
      ...custom,
    };
  };
  const start: Starter = (file, args, options) => {
    starts.push({ file, args: [...args], env: { ...options.env }, xctestrun: args[2] ?? "" });
    const proc = fakeProcess(setup.output ?? "");
    processes.push(proc);
    return proc;
  };
  const sim = createSim({
    udid: UDID,
    app: APP,
    urlSchemes: ["meyar"],
    helperProject: "/repo/helper-ios/MeyarHelper.xcodeproj",
    helperVersion: "1.0.0",
    cacheParent: cache,
    run,
    start,
    connect: (connection) => {
      connections.push(connection);
      return fakeClient(setup, requests, (ms) => {
        clock += ms;
      });
    },
    freePort: async () => PORT,
    random: (count) => new Uint8Array(count).fill(0xab),
    sleep: async (ms) => {
      clock += ms;
    },
    now: () => clock,
    ...overrides,
  });
  return { sim, calls, starts, requests, connections, processes, cache, now: () => clock };
}

/** Starts the helper and forgets the calls of the build and the start, so a test sees only its own. */
async function started(setup: Setup = {}, overrides: Partial<SimOptions> = {}): Promise<Harness> {
  const h = harness(setup, overrides);
  await h.sim.helperStart();
  h.requests.splice(0);
  h.calls.splice(0);
  return h;
}

function expectAllowed(call: Call, operation: string): void {
  expect(matchesAllowedCommand(call.file, call.args)).toEqual({ ok: true, operation });
}

// ---------------------------------------------------------------------------------------------------------------------

describe("the argument list of each operation", () => {
  it("runs devices as the one simctl list call", async () => {
    const h = harness();
    await h.sim.devices();
    expect(h.calls).toEqual([
      { file: "xcrun", args: ["simctl", "list", "devices", "-j"], timeoutMs: FIRST_CALL_MS },
    ]);
    expectAllowed(h.calls[0] as Call, "devices");
  });

  it("reads the Xcode version and its licence with the same command", async () => {
    const h = harness();
    expect(await h.sim.toolsVersion()).toEqual({ xcode: "26.6", build: "17F113" });
    expect(await h.sim.licenceAccepted()).toBe(true);
    for (const call of h.calls) {
      expect(call).toMatchObject({ file: "xcodebuild", args: ["-version"] });
      expectAllowed(call, "toolsVersion");
    }
    // The first call of a run may be slow (a Simulator just restarted on a GitHub runner took over 30 s): it gets the long
    // limit, the later ones the usual.
    expect(h.calls.map((call) => call.timeoutMs)).toEqual([FIRST_CALL_MS, CALL_MS]);
  });

  it("reads the app's information for the configured app only", async () => {
    const h = harness();
    expect(await h.sim.appInfo(APP)).toEqual({ installed: true, version: null, build: "34" });
    expect(h.calls[0]?.args).toEqual(["simctl", "appinfo", UDID, APP]);
    expectAllowed(h.calls[0] as Call, "appInfo");
  });

  it("reads the text size, the appearance and the language without passing a value", async () => {
    const h = harness();
    expect(await h.sim.contentSize()).toBe("medium");
    expect(await h.sim.appearance()).toBe("dark");
    expect(await h.sim.languages()).toEqual(["en-US"]);
    expect(h.calls.map((call) => call.args)).toEqual([
      ["simctl", "ui", UDID, "content_size"],
      ["simctl", "ui", UDID, "appearance"],
      ["simctl", "spawn", UDID, "defaults", "read", "NSGlobalDomain", "AppleLanguages"],
    ]);
    const operations = ["contentSize", "appearance", "languages"];
    for (const [index, call] of h.calls.entries()) {
      expectAllowed(call, operations[index] ?? "");
    }
  });

  it("opens a declared link through the helper, never with simctl openurl, and reports whether it opened", async () => {
    // `simctl openurl` of a custom scheme makes iOS ask «Open in "<app>"?» and nothing may answer: found on the first
    // Simulator proofs. The helper opens the link in the app, which raises no question.
    const h = await started();
    expect(await h.sim.openLink("meyar://basket?x=1")).toBe("opened");
    expect(h.requests).toEqual([
      { name: "state", args: [] },
      { name: "openLink", args: ["meyar://basket?x=1"] },
    ]);
    expect(h.calls).toEqual([]);
  });

  it("starts an app that is not running first, waits until the helper sees it, and then opens the link", async () => {
    const h = await started({ appStates: ["notRunning", "notRunning", "foreground"] });
    expect(await h.sim.openLink("meyar://basket")).toBe("opened");
    expect(h.calls.map((call) => call.args)).toEqual([["simctl", "launch", UDID, APP]]);
    expectAllowed(h.calls[0] as Call, "launchApp");
    expect(h.requests.map((request) => request.name)).toEqual([
      "state",
      "state",
      "state",
      "openLink",
    ]);
  });

  it("answers failed, and opens nothing, when the app cannot be started for the link", async () => {
    const h = await started({
      appStates: ["notRunning"],
      answer: (_file, args) => (args[1] === "launch" ? { code: 1 } : undefined),
    });
    expect(await h.sim.openLink("meyar://basket")).toBe("failed");
    expect(h.requests.map((request) => request.name)).toEqual(["state"]);
  });

  it("tries again while the helper is busy, for the state and for the link, and gives up after a bounded time", async () => {
    // A GitHub runner: the first calls after the app was started got `busy` because an earlier call was unfinished.
    const state = await started({ busyStates: 3 });
    expect(await state.sim.openLink("meyar://basket")).toBe("opened");
    expect(state.requests.map((request) => request.name)).toEqual([
      "state",
      "state",
      "state",
      "state",
      "openLink",
    ]);
    const link = await started({ busyLinks: 2 });
    expect(await link.sim.openLink("meyar://basket")).toBe("opened");
    expect(link.requests.filter((request) => request.name === "openLink")).toHaveLength(3);
    // Always busy: a try every half second for the open's 40 seconds (80), then the link is reported as not opened.
    const stuck = await started({ busyLinks: 1000 });
    expect(await stuck.sim.openLink("meyar://basket")).toBe("failed");
    expect(stuck.requests.filter((request) => request.name === "openLink")).toHaveLength(80);
  });

  it("sends no link once the open's 40 seconds are spent, well inside the step limit (review of 312aa8f)", async () => {
    // The helper stays busy longer than the open waits: no state reading comes, and the link is never sent, so a step
    // given up as failed cannot open its link in the middle of the next journey.
    const h = await started({ busyStates: 1000 });
    const began = h.now();
    // The refusal is passed on, as before: the surface takes it as a link not opened (session.ts `#openLink`).
    await expect(h.sim.openLink("meyar://basket")).rejects.toMatchObject({ reason: "busy" });
    expect(h.requests.some((request) => request.name === "openLink")).toBe(false);
    expect(h.now() - began).toBeLessThan(40_000);
  });

  it("waits longer for a busy helper when it opens a link than when it reads (runs 49541068401, 49625276710)", async () => {
    // On a GitHub runner the helper stayed busy for 20 to 30 seconds at the start of a case: 50 looks of half a second.
    const state = await started({ busyStates: 50 });
    expect(await state.sim.openLink("meyar://basket")).toBe("opened");
    expect(state.requests.filter((request) => request.name === "state")).toHaveLength(51);
    const link = await started({ busyLinks: 50 });
    expect(await link.sim.openLink("meyar://basket")).toBe("opened");
    expect(link.requests.filter((request) => request.name === "openLink")).toHaveLength(51);
    // A plain read keeps its own budget: 31 tries, then the refusal is passed on.
    const read = await started({ busyStates: 50 });
    await expect(read.sim.state()).rejects.toMatchObject({ code: "refused", reason: "busy" });
    expect(read.requests.filter((request) => request.name === "state")).toHaveLength(31);
  });

  it("starts no call of the open once a slow reading has spent its 40 seconds (review of c159732)", async () => {
    // The reading before the link returns after the budget: the link is not sent.
    const link = await started({ stateMs: 41_000 });
    expect(await link.sim.openLink("meyar://basket")).toBe("failed");
    expect(link.requests.some((request) => request.name === "openLink")).toBe(false);
    // The app is not running and the reading came late: the app is not started, and the link is not sent.
    const launch = await started({ stateMs: 41_000, appStates: ["notRunning"] });
    expect(await launch.sim.openLink("meyar://basket")).toBe("failed");
    expect(launch.calls.some((call) => call.args[1] === "launch")).toBe(false);
    expect(launch.requests.some((request) => request.name === "openLink")).toBe(false);
    // Started, and still not running when the budget ends: the readings stop at the budget, and the link is not sent.
    const running = await started({ stateMs: 15_000, appStates: ["notRunning"] });
    expect(await running.sim.openLink("meyar://basket")).toBe("failed");
    expect(running.calls.filter((call) => call.args[1] === "launch")).toHaveLength(1);
    expect(running.requests.filter((request) => request.name === "state")).toHaveLength(3);
    expect(running.requests.some((request) => request.name === "openLink")).toBe(false);
  });

  it("asks a state read again after `late`, but never a link: a link that started would open twice", async () => {
    const state = await started({ lateStates: 2 });
    expect(await state.sim.openLink("meyar://basket")).toBe("opened");
    expect(state.requests.filter((request) => request.name === "state")).toHaveLength(3);
    const link = await started({ link: "late" });
    expect(await link.sim.openLink("meyar://basket")).toBe("failed");
    expect(link.requests.filter((request) => request.name === "openLink")).toHaveLength(1);
  });

  it("asks a plain state or snapshot read again after `late` or `busy`, a bounded number of times", async () => {
    const snapshot = await started({ lateSnapshots: 2 });
    expect(await snapshot.sim.snapshot()).toEqual({ elements: [], truncated: false });
    expect(snapshot.requests.filter((request) => request.name === "snapshot")).toHaveLength(3);
    const state = await started({ busyStates: 2 });
    expect((await state.sim.state()).app).toBe("foreground");
    expect(state.requests.filter((request) => request.name === "state")).toHaveLength(3);
    const stuck = await started({ lateSnapshots: 1000 });
    await expect(stuck.sim.snapshot()).rejects.toMatchObject({ code: "refused", reason: "late" });
    expect(stuck.requests.filter((request) => request.name === "snapshot")).toHaveLength(31);
  });

  it("answers failed when the helper refuses the link, and passes any other failure on", async () => {
    const refused = await started({ link: "refused" });
    expect(await refused.sim.openLink("meyar://basket")).toBe("failed");
    const broken = await started({ link: "broken" });
    await expect(broken.sim.openLink("meyar://basket")).rejects.toThrow("no answer");
  });

  it("launches and terminates the configured app with no other argument", async () => {
    const h = harness({
      answer: (_file, args) => (args[1] === "terminate" ? { code: 1 } : undefined),
    });
    expect(await h.sim.launchApp()).toBe("ok");
    await h.sim.stopApp();
    expect(h.calls.map((call) => call.args)).toEqual([
      ["simctl", "launch", UDID, APP],
      ["simctl", "terminate", UDID, APP],
    ]);
    const operations = ["launchApp", "stopApp"];
    for (const [index, call] of h.calls.entries()) {
      expectAllowed(call, operations[index] ?? "");
    }
  });

  it("takes a PNG screenshot into a file in a private folder, reads it and removes the folder", async () => {
    // The fake `simctl` writes the picture to the path it is given, as the real one does.
    const h = harness({
      answer: (_file, args) => {
        if (args[1] === "io") fs.writeFileSync(args[5] ?? "", PNG);
        return undefined;
      },
    });
    expect(await h.sim.screenshot()).toEqual(PNG);
    const call = h.calls[0] as Call;
    expect(call.args.slice(0, 5)).toEqual(["simctl", "io", UDID, "screenshot", "--type=png"]);
    const file = call.args[5] ?? "";
    expect(path.basename(file)).toBe("shot-1.png");
    expect(path.basename(path.dirname(file))).toMatch(/^meyar-shot-/u);
    expect(fs.existsSync(path.dirname(file))).toBe(false);
    expectAllowed(call, "screenshot");
  });

  it("never passes a dash, so no file named - is written in the working folder", async () => {
    const h = harness({
      answer: (_file, args) => {
        if (args[1] === "io") fs.writeFileSync(args[5] ?? "", PNG);
        return undefined;
      },
    });
    await h.sim.screenshot();
    await h.sim.screenshot();
    expect(h.calls.map((call) => call.args.at(-1))).not.toContain("-");
    expect(h.calls.map((call) => path.basename(call.args.at(-1) ?? ""))).toEqual([
      "shot-1.png",
      "shot-2.png",
    ]);
  });

  it("refuses a screenshot that does not start with the PNG signature, and removes its folder", async () => {
    const h = harness({
      answer: (_file, args) => {
        if (args[1] === "io") fs.writeFileSync(args[5] ?? "", "not a picture");
        return undefined;
      },
    });
    await expect(h.sim.screenshot()).rejects.toThrow("not a PNG");
    const file = h.calls[0]?.args.at(-1) ?? "";
    expect(fs.existsSync(path.dirname(file))).toBe(false);
  });

  it("refuses a screenshot when simctl wrote no file", async () => {
    const h = harness({ answer: () => ({ code: 0 }) });
    await expect(h.sim.screenshot()).rejects.toThrow("could not take a screenshot");
  });

  it("builds the helper with the build arguments and the cache's derived data folder", async () => {
    const h = harness();
    const build = await h.sim.helperBuild();
    expect(build.cached).toBe(false);
    const buildCall = h.calls.find(
      (call) => call.file === "xcodebuild" && call.args[0] === "build-for-testing",
    );
    expect(buildCall?.args).toEqual([
      "build-for-testing",
      "-project",
      "/repo/helper-ios/MeyarHelper.xcodeproj",
      "-scheme",
      "MeyarHelper",
      "-destination",
      "generic/platform=iOS Simulator",
      "-derivedDataPath",
      path.join(h.cache, "derived"),
      "CODE_SIGNING_ALLOWED=NO",
    ]);
    expectAllowed(buildCall as Call, "helperBuild");
    expect(buildCall?.timeoutMs).toBe(600_000);
  });

  it("starts the helper with the test-without-building arguments and stops it with the one uninstall", async () => {
    const h = await started();
    expect(h.starts).toHaveLength(1);
    const start = h.starts[0] as Start;
    expect(start.file).toBe("xcodebuild");
    expect(start.args[0]).toBe("test-without-building");
    expect(start.args.slice(1, 2)).toEqual(["-xctestrun"]);
    expect(start.args.slice(3, 5)).toEqual(["-destination", `id=${UDID}`]);
    expect(start.args[5]).toBe("-resultBundlePath");
    expect(start.args).toHaveLength(7);
    expect(start.xctestrun).toBe(
      path.join(h.cache, "derived", "Build", "Products", "MeyarHelper_iphonesimulator.xctestrun"),
    );
    expect(matchesAllowedCommand(start.file, start.args)).toEqual({
      ok: true,
      operation: "helperStart",
    });

    await h.sim.helperStop();
    const uninstall = h.calls.find((call) => call.args[1] === "uninstall");
    expect(uninstall?.args).toEqual(["simctl", "uninstall", UDID, "dev.meyar.helper.xctrunner"]);
    expectAllowed(uninstall as Call, "helperStop");
    expect(h.calls.filter((call) => call.args[1] === "uninstall")).toHaveLength(1);
  });
});

describe("refused inputs throw before any process or request starts", () => {
  const REFUSED_SCHEMES = [
    "http",
    "https",
    "tel",
    "sms",
    "mailto",
    "facetime",
    "itms-apps",
    "itms-services",
    "maps",
    "prefs",
    "app-settings",
    "shortcuts",
    "file",
    "javascript",
    "data",
  ];

  it.each(REFUSED_SCHEMES)(
    "refuses the never-opened scheme %s even when it is declared",
    async (scheme) => {
      const h = harness({}, { urlSchemes: [scheme] });
      await expect(h.sim.openLink(`${scheme}://x`)).rejects.toThrow("The link is refused");
      expect(h.calls).toEqual([]);
    },
  );

  it.each([
    ["an undeclared scheme", "other://x"],
    ["a control character", "meyar://a\nb"],
    ["281 characters", `meyar://${"a".repeat(281)}`],
    ["an empty string", ""],
  ])("refuses a link with %s", async (_label, link) => {
    const h = harness();
    await expect(h.sim.openLink(link)).rejects.toThrow("The link is refused");
    expect(h.calls).toEqual([]);
  });

  it("accepts a link of exactly 280 characters after the scheme", async () => {
    const h = await started();
    await expect(h.sim.openLink(`meyar://${"a".repeat(280)}`)).resolves.toBe("opened");
  });

  it("refuses digits that are not 1 to 20 digits or plus signs", async () => {
    const h = await started();
    await expect(h.sim.typeDigits("12a")).rejects.toThrow();
    await expect(h.sim.typeDigits("")).rejects.toThrow();
    await expect(h.sim.typeDigits("1".repeat(21))).rejects.toThrow();
    expect(h.requests).toEqual([]);
  });

  it.each([NaN, -1, 20_001])("refuses the coordinate %s before a request", async (value) => {
    const h = await started();
    await expect(h.sim.tap(value, 10, EXPECT)).rejects.toThrow();
    await expect(h.sim.swipe(10, value, 20, 20)).rejects.toThrow();
    expect(h.requests).toEqual([]);
  });

  it("refuses a tap without an expected element, or with one whose label is 201 characters", async () => {
    const h = await started();
    await expect(h.sim.tap(10, 10, undefined as unknown as ExpectedElement)).rejects.toThrow();
    const long = { ...EXPECT, label: "x".repeat(201) };
    await expect(h.sim.tap(10, 10, long)).rejects.toThrow();
    expect(h.requests).toEqual([]);
  });

  it("refuses a clear of 201 characters and a clear of a negative length", async () => {
    const h = await started();
    await expect(h.sim.clearField(201)).rejects.toThrow();
    await expect(h.sim.clearField(-1)).rejects.toThrow();
    expect(h.requests).toEqual([]);
  });

  it("refuses an app information read about another app before any process starts", async () => {
    const h = harness();
    await expect(h.sim.appInfo("com.other.app")).rejects.toThrow();
    expect(h.calls).toEqual([]);
  });

  it("refuses a Simulator identifier that is not a UUID, and a bundle identifier that is not reverse DNS", () => {
    expect(() => harness({}, { udid: "not-a-uuid" })).toThrow();
    expect(() => harness({}, { app: "no spaces here" })).toThrow();
  });
});

describe("a hung process and the timeouts", () => {
  it("gives the first simctl call the long timeout and the next one the call timeout", async () => {
    const h = harness();
    await h.sim.devices();
    await h.sim.contentSize();
    expect(h.calls[0]?.timeoutMs).toBe(FIRST_CALL_MS);
    expect(h.calls[1]?.timeoutMs).toBe(CALL_MS);
  });

  it("uses the configured call timeout after the first call", async () => {
    const h = harness({}, { callTimeoutMs: 5_000 });
    await h.sim.devices();
    await h.sim.appearance();
    expect(h.calls[1]?.timeoutMs).toBe(5_000);
  });

  it("reports a simctl call that was killed as slow", async () => {
    const h = harness({ answer: () => ({ timedOut: true, code: null }) });
    await expect(h.sim.devices()).rejects.toBeInstanceOf(IosRunError);
    await expect(h.sim.devices()).rejects.toMatchObject({ code: "simctl_slow" });
  });

  it("reports a program that is missing as a plain error with a fixed message", async () => {
    const h = harness({ answer: () => ({ missing: true, code: null }) });
    await expect(h.sim.devices()).rejects.toThrow("xcrun could not be started");
  });

  it("gives a refused non-zero exit of the Xcode version a null answer", async () => {
    const h = harness({
      answer: (file, args) =>
        file === "xcodebuild" && args[0] === "-version"
          ? { code: 1, stderr: "You have not agreed to the Xcode license agreement." }
          : undefined,
    });
    expect(await h.sim.toolsVersion()).toBeNull();
    expect(await h.sim.licenceAccepted()).toBe(false);
  });

  it("answers a licence reading null when the text does not name the licence", async () => {
    const h = harness({
      answer: (file, args) =>
        file === "xcodebuild" && args[0] === "-version" ? { code: 2, stderr: "broken" } : undefined,
    });
    expect(await h.sim.licenceAccepted()).toBeNull();
  });

  it("kills a helper process that does not exit within the grace time", async () => {
    const h = await started();
    await h.sim.helperStop();
    expect(h.processes[0]?.kills).toBe(1);
  });

  it("does not kill a helper process that exits within the grace time", async () => {
    const h = harness({}, { sleep: () => new Promise<void>(() => undefined) });
    await h.sim.helperStart();
    h.processes[0]?.exit(0);
    await h.sim.helperStop();
    expect(h.processes[0]?.kills).toBe(0);
  });
});

describe("helperBuild", () => {
  it("answers from the cache when a build is already there, and runs nothing", async () => {
    const h = harness();
    const products = path.join(h.cache, "derived", "Build", "Products");
    fs.mkdirSync(products, { recursive: true });
    fs.writeFileSync(path.join(products, "MeyarHelper.xctestrun"), "<plist/>");
    const build = await h.sim.helperBuild();
    expect(build).toEqual({
      cached: true,
      xctestrun: path.join(products, "MeyarHelper.xctestrun"),
    });
    expect(h.calls.map((call) => call.args[0])).toEqual(["-version"]);
  });

  it("writes the build log and names it when the build fails", async () => {
    const h = harness({
      answer: (file, args) =>
        file === "xcodebuild" && args[0] === "build-for-testing"
          ? { code: 65, stderr: "error: the signing identity is missing" }
          : undefined,
    });
    const logPath = path.join(h.cache, "helper-build.log");
    await expect(h.sim.helperBuild()).rejects.toThrow(logPath);
    expect(fs.readFileSync(logPath, "utf8")).toContain("the signing identity is missing");
  });

  it("stops a build that runs past the ten-minute cap", async () => {
    const h = harness({
      answer: (file, args) =>
        file === "xcodebuild" && args[0] === "build-for-testing"
          ? { timedOut: true, code: null }
          : undefined,
    });
    await expect(h.sim.helperBuild()).rejects.toMatchObject({ code: "helper_build_cap" });
  });

  it("treats a build that produces no .xctestrun as a failed build", async () => {
    const h = harness({ producesProduct: false });
    const logPath = path.join(h.cache, "helper-build.log");
    await expect(h.sim.helperBuild()).rejects.toMatchObject({ code: "helper_build_failed" });
    expect(fs.existsSync(logPath)).toBe(true);
  });
});

describe("helperStart and helperStop", () => {
  it("passes the port, the token, the app and its declared schemes to the start in the environment, as TEST_RUNNER_ variables", async () => {
    const h = await started();
    const start = h.starts[0] as Start;
    expect(start.env).toEqual({
      TEST_RUNNER_MEYAR_PORT: String(PORT),
      TEST_RUNNER_MEYAR_TOKEN: TOKEN,
      TEST_RUNNER_MEYAR_APP: APP,
      TEST_RUNNER_MEYAR_SCHEMES: "meyar",
    });
    expect(h.connections[0]).toMatchObject({ port: PORT, token: TOKEN });
  });

  it("writes no run file: the start names the .xctestrun that Xcode wrote, and nothing is added to the cache", async () => {
    const h = await started();
    const start = h.starts[0] as Start;
    expect(fs.existsSync(start.xctestrun)).toBe(true);
    expect(fs.readFileSync(start.xctestrun, "utf8")).toBe("<plist/>");
    const written = listFiles(h.cache);
    expect(written.some((file) => file.endsWith(".xctestrun") && !file.includes("Products"))).toBe(
      false,
    );
    for (const file of written) {
      expect(fs.readFileSync(file, "utf8")).not.toContain(TOKEN);
    }
  });

  it("keeps the token out of every argument list", async () => {
    const h = await started();
    await h.sim.helperStop();
    for (const call of h.calls) expect(call.args.join(" ")).not.toContain(TOKEN);
    for (const start of h.starts) expect(start.args.join(" ")).not.toContain(TOKEN);
    expect(h.connections[0]?.token).toBe(TOKEN);
  });

  it("writes the log, with the token replaced, and kills the helper when the helper is silent", async () => {
    const h = harness({ healthy: false, output: `log ${TOKEN}` });
    const failure = h.sim.helperStart();
    await expect(failure).rejects.toMatchObject({ code: "helper_silent" });
    await expect(failure).rejects.toThrow(`${START_CAP_MS / 1000} seconds`);
    const logPath = path.join(h.cache, "helper-run.log");
    const log = fs.readFileSync(logPath, "utf8");
    expect(log).toContain("<token>");
    expect(log).not.toContain(TOKEN);
    expect(h.processes[0]?.kills).toBe(1);
    expect(h.calls.filter((call) => call.args[1] === "uninstall")).toHaveLength(1);
  });

  it("keeps the log of the first silent start when a later start is silent too", async () => {
    const h = harness({ healthy: false, output: `first ${TOKEN}` });
    await expect(h.sim.helperStart()).rejects.toMatchObject({ code: "helper_silent" });
    await expect(h.sim.helperStart()).rejects.toMatchObject({ code: "helper_silent" });
    expect(fs.readFileSync(path.join(h.cache, "helper-run.log"), "utf8")).toContain("first");
    expect(fs.existsSync(path.join(h.cache, "helper-run-2.log"))).toBe(true);
  });

  it("writes Xcode's result bundle into a private folder of the system's temp folder, and removes it when the helper stops", async () => {
    const h = await started();
    const bundle = (h.starts[0] as Start).args[6] ?? "";
    const folder = path.dirname(bundle);
    expect(path.basename(bundle)).toBe("helper.xcresult");
    expect(path.dirname(folder)).toBe(os.tmpdir());
    expect(path.basename(folder).startsWith("meyar-helper-")).toBe(true);
    expect(bundle.startsWith(h.cache)).toBe(false);
    expect(fs.existsSync(folder)).toBe(true);
    await h.sim.helperStop();
    expect(fs.existsSync(folder)).toBe(false);
  });

  it("removes that folder after a failed start too", async () => {
    const h = harness({ healthy: false });
    await expect(h.sim.helperStart()).rejects.toThrow();
    const folder = path.dirname((h.starts[0] as Start).args[6] ?? "");
    expect(path.basename(folder).startsWith("meyar-helper-")).toBe(true);
    expect(fs.existsSync(folder)).toBe(false);
  });

  it("kills the helper and removes it after a failed start", async () => {
    const h = harness({ healthy: false });
    await expect(h.sim.helperStart()).rejects.toThrow();
    expect(h.processes[0]?.kills).toBe(1);
    expect(h.calls.filter((call) => call.args[1] === "uninstall")).toHaveLength(1);
  });

  it("ends a helper that is still starting when a stop comes (a signal), and keeps nothing of it", async () => {
    const h = harness({ healthy: false });
    const starting = h.sim.helperStart();
    const failure = expect(starting).rejects.toThrow("stopped while it started");
    for (let turn = 0; turn < 200 && h.processes.length === 0; turn += 1) await Promise.resolve();
    expect(h.processes).toHaveLength(1);
    await h.sim.helperStop();
    await failure;
    const folder = path.dirname((h.starts[0] as Start).args[6] ?? "");
    expect(fs.existsSync(folder)).toBe(false);
    expect(h.processes[0]?.kills).toBeGreaterThanOrEqual(1);
    expect(h.calls.filter((call) => call.args[1] === "uninstall").length).toBeGreaterThanOrEqual(1);
    // The Simulator is not left holding a helper that nothing will stop.
    await expect(h.sim.helperStart()).rejects.toMatchObject({ code: "helper_silent" });
  });

  it("refuses a second start without a stop", async () => {
    const h = await started();
    await expect(h.sim.helperStart()).rejects.toThrow("already running");
  });

  it("stops safely any number of times, and when nothing was started", async () => {
    const h = harness();
    await expect(h.sim.helperStop()).resolves.toBeUndefined();
    const running = await started();
    await running.sim.helperStop();
    await expect(running.sim.helperStop()).resolves.toBeUndefined();
    expect(running.calls.filter((call) => call.args[1] === "uninstall")).toHaveLength(1);
  });

  it("waits the grace time, then kills a helper that has not exited", async () => {
    const waited: number[] = [];
    const h = await started(
      {},
      {
        sleep: async (ms) => {
          waited.push(ms);
        },
      },
    );
    await h.sim.helperStop();
    expect(waited).toContain(STOP_GRACE_MS);
    expect(h.processes[0]?.kills).toBe(1);
  });
});

describe("through the helper", () => {
  const WANTS_START = [
    ["state", (sim: Sim) => sim.state()],
    ["snapshot", (sim: Sim) => sim.snapshot()],
    ["tap", (sim: Sim) => sim.tap(10, 10, EXPECT)],
    ["typeDigits", (sim: Sim) => sim.typeDigits("12")],
    ["clearField", (sim: Sim) => sim.clearField(2)],
    ["leaveField", (sim: Sim) => sim.leaveField(10, 10, EXPECT)],
    ["swipe", (sim: Sim) => sim.swipe(1, 1, 2, 2)],
    ["activate", (sim: Sim) => sim.activate()],
    ["openLink", (sim: Sim) => sim.openLink("meyar://basket")],
  ] as const;

  it.each(WANTS_START)("refuses %s when the helper is not running", async (_name, call) => {
    const h = harness();
    await expect(call(h.sim)).rejects.toThrow("The helper is not running.");
    expect(h.calls).toEqual([]);
  });

  it("refuses a tap without an expected element before it reads the screen", async () => {
    const h = await started();
    await expect(h.sim.tap(10, 10, undefined as unknown as ExpectedElement)).rejects.toThrow();
    expect(h.requests).toEqual([]);
  });

  it("reads the screen first when no reading is cached, then taps with the bounds it read", async () => {
    const h = await started();
    await h.sim.tap(10, 20, EXPECT);
    expect(h.requests.map((request) => request.name)).toEqual(["state", "tap"]);
    expect(h.requests[1]?.args).toEqual([{ width: 390, height: 844 }, 10, 20, EXPECT]);
  });

  it("uses the cached bounds of the last state reading for a swipe", async () => {
    const h = await started();
    await h.sim.state();
    h.requests.splice(0);
    await h.sim.swipe(1, 2, 3, 4);
    expect(h.requests).toEqual([
      { name: "swipe", args: [{ width: 390, height: 844 }, 1, 2, 3, 4, 300] },
    ]);
  });

  it("passes the digits and the length it has checked, and nothing else", async () => {
    const h = await started();
    await h.sim.typeDigits("+4912");
    await h.sim.clearField(6);
    expect(h.requests).toEqual([
      { name: "typeDigits", args: ["+4912"] },
      { name: "clearField", args: [6] },
    ]);
  });

  it("creates a sim whose keys are exactly the operations of IOS_OPERATIONS", () => {
    const h = harness();
    expect(Object.keys(h.sim).sort()).toEqual([...IOS_OPERATIONS].sort());
  });
});

describe("no caller passes an identifier", () => {
  it("sends only the configured identifiers, the validated link and the validated digits", async () => {
    const h = await started({
      answer: (_file, args) => {
        if (args[1] === "io") fs.writeFileSync(args[5] ?? "", PNG);
        return undefined;
      },
    });
    await h.sim.openLink("meyar://basket?x=1");
    expect(h.requests.some((request) => request.name === "openLink")).toBe(true);
    await h.sim.typeDigits("12+3");
    await h.sim.appInfo(APP);
    await h.sim.launchApp();
    await h.sim.stopApp();
    await h.sim.screenshot();
    const fixed = new Set([
      "xcrun",
      "xcodebuild",
      "simctl",
      "list",
      "devices",
      "-j",
      "ui",
      "content_size",
      "appearance",
      "spawn",
      "defaults",
      "read",
      "NSGlobalDomain",
      "AppleLanguages",
      "appinfo",
      "launch",
      "terminate",
      "io",
      "screenshot",
      "--type=png",
      "-version",
      UDID,
      APP,
    ]);
    for (const call of h.calls) {
      for (const token of call.args) {
        // The one file the sink names is its own screenshot's, in its private folder.
        const picture = /meyar-shot-[^/\\]+[/\\]shot-\d+\.png$/u.test(token);
        expect(picture || fixed.has(token), `unexpected argument ${token}`).toBe(true);
      }
    }
    expect(h.calls.every((call) => matchesAllowedCommand(call.file, call.args).ok)).toBe(true);
  });
});
