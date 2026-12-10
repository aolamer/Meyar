import { describe, expect, it } from "vitest";
// The recorder's helper is plain JavaScript with no declaration file; it is imported as untyped on purpose.
// @ts-expect-error TS7016: a .mjs fixture script without types
import * as lib from "../../../fixtures/demo-ios-app/scripts/record-lib.mjs";

const TOKEN = "9f2c7a1e0b4d4f6a8c3e5b7d1a2f4e6c";

describe("recorder folder names", () => {
  it("numbers the twenty-one checks 01 to 21 in order, each name safe for Windows", () => {
    const folders = lib.CHECKS.map((c: { id: string }) => lib.folderForCheck(c.id));
    expect(folders).toHaveLength(21);
    folders.forEach((folder: string, i: number) => {
      expect(folder).toMatch(new RegExp(`^${String(i + 1).padStart(2, "0")}-[A-Za-z0-9._-]+$`));
    });
  });

  it("builds a folder name from a number and a name", () => {
    expect(lib.checkFolderName(1, "simctl-help")).toBe("01-simctl-help");
    expect(lib.checkFolderName(17, "device-types-and-points")).toBe("17-device-types-and-points");
  });

  it("refuses a name with a space, a colon, a path separator or a leading dot", () => {
    for (const bad of ["a b", "a:b", "a/b", "a\\b", ".hidden", "<x>"]) {
      expect(() => lib.assertSafeName(bad)).toThrow();
    }
    expect(lib.assertSafeName("ok.name_1-2")).toBe("ok.name_1-2");
  });

  it("refuses an unknown check id", () => {
    expect(() => lib.folderForCheck("F99")).toThrow();
  });
});

describe("token redaction", () => {
  it("never writes the token into command.txt, even when it was an argument or an environment value", () => {
    const text = lib.commandText({
      file: "xcodebuild",
      args: ["test-without-building", "-xctestrun", "run.xctestrun", `--leak=${TOKEN}`],
      env: { MEYAR_PORT: "4100", MEYAR_TOKEN: TOKEN },
      secrets: [TOKEN],
    });
    expect(text).not.toContain(TOKEN);
    expect(text).toContain("MEYAR_TOKEN=<redacted>");
    expect(text).toContain("MEYAR_PORT=4100");
    expect(text).toContain("xcodebuild test-without-building -xctestrun run.xctestrun");
  });

  it("gives the runner its three values under the TEST_RUNNER_ prefix, shows the token redacted, and passes no bare MEYAR_ name", () => {
    const env = lib.runnerEnvironment({ port: 4100, token: TOKEN, app: "dev.meyar.demo.store" });
    expect(Object.keys(env).sort()).toEqual([
      "TEST_RUNNER_MEYAR_APP",
      "TEST_RUNNER_MEYAR_PORT",
      "TEST_RUNNER_MEYAR_TOKEN",
    ]);
    const text = lib.commandText({
      file: "xcodebuild",
      args: ["test-without-building", "-xctestrun", "helper.xctestrun", "-destination", "id=U1"],
      env,
      secrets: [TOKEN],
    });
    expect(text).toContain("TEST_RUNNER_MEYAR_PORT=4100");
    expect(text).toContain("TEST_RUNNER_MEYAR_APP=dev.meyar.demo.store");
    expect(text).toContain("TEST_RUNNER_MEYAR_TOKEN=<redacted>");
    expect(text).not.toContain(TOKEN);
    expect(text).not.toMatch(/(^|\n)MEYAR_/);
  });

  it("redacts every copy in arbitrary text and ignores an empty secret", () => {
    expect(lib.redact(`a ${TOKEN} b ${TOKEN}`, [TOKEN])).toBe("a <redacted> b <redacted>");
    expect(lib.redact("unchanged", [""])).toBe("unchanged");
  });

  it("quotes an argument with a space and keeps a plain one as it is", () => {
    expect(lib.quoteArg("plain-1.2")).toBe("plain-1.2");
    expect(lib.quoteArg("it's here")).toBe("'it'\\''s here'");
  });

  it("makes a new token of 128 bits (32 hex characters) each time", () => {
    const a = lib.newToken();
    const b = lib.newToken();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toBe(b);
  });
});

describe("summary shape", () => {
  it("carries the per-check entries, the environment and the F15 timings, and no machine or user name", () => {
    const checks = lib.CHECKS.map((c: { id: string; name: string }, i: number) => ({
      id: c.id,
      name: c.name,
      ok: i % 2 === 0,
      ms: 12.4,
      folder: lib.folderForCheck(c.id),
    }));
    const summary = lib.buildSummary({
      xcodeVersion: "Xcode 26.6",
      iosRuntime: "iOS 26.4",
      deviceName: "iPhone 17",
      udid: "0A1B2C3D-0000-4000-8000-000000000000",
      checks,
      f15: { simctlCalls: [{ command: "simctl list devices -j", ms: 80 }], helperRequests: [] },
    });
    expect(Object.keys(summary).sort()).toEqual(
      ["checks", "deviceName", "f15", "iosRuntime", "udid", "xcodeVersion"].sort(),
    );
    expect(summary.checks).toHaveLength(21);
    expect(summary.checks[0]).toEqual({
      id: "F1",
      name: "simctl-help",
      ok: true,
      ms: 12,
      folder: "01-simctl-help",
    });
    expect(summary.checks[1].ok).toBe(false);
    expect(summary.f15.simctlCalls).toEqual([{ command: "simctl list devices -j", ms: 80 }]);
    expect(JSON.stringify(summary)).not.toMatch(/\/Users\/|\/home\//);
  });

  it("keeps the error of a failed check and leaves it out when there is none", () => {
    expect(
      lib.checkEntry({ id: "F9", name: "x", ok: false, ms: 1, folder: "09-x", error: "not run" }),
    ).toEqual({
      id: "F9",
      name: "x",
      ok: false,
      ms: 1,
      folder: "09-x",
      error: "not run",
    });
    expect(
      lib.checkEntry({ id: "F1", name: "y", ok: true, ms: 2, folder: "01-y" }),
    ).not.toHaveProperty("error");
  });
});

describe("options", () => {
  it("parses the flags and the list switch", () => {
    expect(lib.parseArgs(["--list"]).list).toBe(true);
    const opts = lib.parseArgs([
      "--udid",
      "u",
      "--port",
      "4100",
      "--app",
      "a.app",
      "--helper-xctestrun",
      "x",
    ]);
    expect(opts).toMatchObject({
      udid: "u",
      port: "4100",
      app: "a.app",
      helperXctestrun: "x",
      list: false,
    });
    expect(opts.out).toBe("fixtures/demo-ios-app/recorded");
  });

  it("refuses an unknown flag and a flag with no value", () => {
    expect(() => lib.parseArgs(["--token", "x"])).toThrow(/unknown argument/);
    expect(() => lib.parseArgs(["--udid"])).toThrow(/needs a value/);
  });

  it("validates the Simulator identifier and the port", () => {
    const base = {
      udid: "0A1B2C3D-0000-4000-8000-000000000000",
      app: "a.app",
      helperXctestrun: "x.xctestrun",
      port: "4100",
    };
    expect(lib.validateOptions(base).port).toBe(4100);
    expect(() => lib.validateOptions({ ...base, udid: "not-a-udid" })).toThrow(
      /Simulator identifier/,
    );
    expect(() => lib.validateOptions({ ...base, port: "80" })).toThrow(/port/);
  });
});

describe("parsers", () => {
  it("finds a device by identifier and names its runtime", () => {
    const json = {
      devices: {
        "com.apple.CoreSimulator.SimRuntime.iOS-26-4": [
          { name: "iPhone 17", udid: "U1", state: "Booted", isAvailable: true },
        ],
      },
    };
    expect(lib.findDevice(json, "U1")).toEqual({
      name: "iPhone 17",
      udid: "U1",
      state: "Booted",
      runtime: "com.apple.CoreSimulator.SimRuntime.iOS-26-4",
      isAvailable: true,
    });
    expect(lib.findDevice(json, "missing")).toBeNull();
    expect(lib.runtimeName("com.apple.CoreSimulator.SimRuntime.iOS-26-4")).toBe("iOS 26.4");
  });

  it("reads the device types with their names, including the brackets in them", () => {
    const text = [
      "iPhone SE (3rd generation) (com.apple.CoreSimulator.SimDeviceType.iPhone-SE-3rd-generation)",
      "iPhone 17 (com.apple.CoreSimulator.SimDeviceType.iPhone-17)",
      "iPad (11-inch) (A16) (com.apple.CoreSimulator.SimDeviceType.iPad-A16)",
      "not a device line",
    ].join("\n");
    const types = lib.parseDeviceTypes(text);
    expect(types.map((t: { name: string }) => t.name)).toEqual([
      "iPhone SE (3rd generation)",
      "iPhone 17",
      "iPad (11-inch) (A16)",
    ]);
    expect(lib.deviceTypePresence(types)).toEqual({
      "iPhone SE (3rd generation)": true,
      "iPhone 17": true,
      "iPad (11-inch) (A16)": true,
    });
  });

  it("reads the app version from both property-list forms", () => {
    expect(
      lib.parseAppVersion('CFBundleShortVersionString = "1.4";\nCFBundleVersion = "27";'),
    ).toEqual({
      version: "1.4",
      build: "27",
    });
    expect(
      lib.parseAppVersion(
        "<key>CFBundleShortVersionString</key>\n<string>2.0</string>\n<key>CFBundleVersion</key><string>5</string>",
      ),
    ).toEqual({ version: "2.0", build: "5" });
    expect(lib.parseAppVersion("nothing here")).toEqual({ version: null, build: null });
  });

  it("lists bundle identifiers once and keeps only the helper runner's", () => {
    const listing = [
      '"dev.meyar.helper.xctrunner" = { CFBundleIdentifier = "dev.meyar.helper.xctrunner"; };',
      '"dev.meyar.demo.store" = { CFBundleIdentifier = "dev.meyar.demo.store"; };',
      '"com.apple.mobilesafari" = { CFBundleIdentifier = "com.apple.mobilesafari"; };',
    ].join("\n");
    const ids = lib.parseBundleIds(listing);
    expect(ids).toEqual([
      "dev.meyar.helper.xctrunner",
      "dev.meyar.demo.store",
      "com.apple.mobilesafari",
    ]);
    expect(lib.runnerIds(ids)).toEqual(["dev.meyar.helper.xctrunner"]);
  });

  it("reads a PNG's pixel size from its header and refuses other bytes", () => {
    const png = Buffer.alloc(24);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
    png.write("IHDR", 12, "ascii");
    png.writeUInt32BE(1206, 16);
    png.writeUInt32BE(2622, 20);
    expect(lib.pngSize(png)).toEqual({ width: 1206, height: 2622 });
    expect(lib.pngSize(Buffer.from("not a picture at all, just text"))).toBeNull();
  });

  it("reads a snapshot's count, depth and the label and value of a row", () => {
    const snapshot = {
      truncated: false,
      elements: [
        {
          order: 0,
          depth: 0,
          identifier: "row_subtotal_label",
          frame: { x: 300, y: 10, width: 80, height: 20 },
        },
        {
          order: 1,
          depth: 2,
          identifier: "row_subtotal_value",
          frame: { x: 20, y: 10, width: 80, height: 20 },
        },
      ],
    };
    expect(lib.snapshotStats(snapshot)).toEqual({ count: 2, maxDepth: 2, truncated: false });
    expect(lib.labelAndValue(snapshot, "row_subtotal_label", "row_subtotal_value")).toEqual({
      labelFound: true,
      valueFound: true,
      labelFirst: true,
      rightToLeft: true,
    });
    expect(lib.labelAndValue({ elements: [] }, "a", "b").labelFound).toBe(false);
  });
});

describe("timed run wrapper", () => {
  const node = process.execPath;

  it("reports a success with its output and no timeout", async () => {
    const result = await lib.run(node, ["-e", "process.stdout.write('hello')"], {
      timeoutMs: 20_000,
    });
    expect(result.code).toBe(0);
    expect(result.signal).toBeNull();
    expect(result.timedOut).toBe(false);
    expect(result.stdout).toBe("hello");
    expect(result.ms).toBeGreaterThanOrEqual(0);
  });

  it("reports a non-zero exit without rejecting", async () => {
    const result = await lib.run(node, ["-e", "process.stderr.write('bad'); process.exit(3)"], {
      timeoutMs: 20_000,
    });
    expect(result.code).toBe(3);
    expect(result.stderr).toBe("bad");
    expect(result.timedOut).toBe(false);
  });

  it("kills a child that outlives its timeout and reports it as timed out", async () => {
    const result = await lib.run(node, ["-e", "setInterval(() => {}, 1000)"], { timeoutMs: 300 });
    expect(result.timedOut).toBe(true);
    expect(result.code).toBeNull();
    expect(result.signal).toBe("SIGKILL");
    expect(result.ms).toBeLessThan(10_000);
  });

  it("reports a program that does not exist as an error, not a throw", async () => {
    const result = await lib.run("/nonexistent/program-for-the-recorder-test", [], {
      timeoutMs: 5_000,
    });
    expect(result.code).toBeNull();
    expect(result.error).toBeTruthy();
  });

  it("stops a started program on request and reports how it ended", async () => {
    const job = lib.startTimed(node, ["-e", "setInterval(() => {}, 1000)"], {});
    expect(job.hasExited()).toBe(false);
    job.stop();
    const result = await job.done;
    expect(result.signal).toBe("SIGTERM");
    expect(job.hasExited()).toBe(true);
  });
});

describe("state readings", () => {
  it("reads the app state from the helper's string field app, with the older shapes as fallbacks", () => {
    expect(lib.appStateOf({ app: "foreground", modal: "none" })).toBe("foreground");
    expect(lib.appStateOf({ app: "background" })).toBe("background");
    expect(lib.appStateOf({ state: "foreground" })).toBe("foreground");
    expect(lib.appStateOf({ app: { state: "foreground" } })).toBe("foreground");
    expect(lib.appStateOf({})).toBeNull();
    expect(lib.appStateOf(null)).toBeNull();
  });

  it("reads the modal as none, alert, sheet or unknown", () => {
    expect(lib.modalOf({ modal: "alert" })).toBe("alert");
    expect(lib.modalOf({ modal: "none" })).toBe("none");
    expect(lib.modalOf({})).toBeNull();
  });
});

describe("execution order", () => {
  it("runs each of the twenty-one checks once; the checks that leave the app run last, F21 the very last", () => {
    const order = lib.executionOrder().map((c: { id: string }) => c.id);
    expect(order).toHaveLength(21);
    expect(new Set(order).size).toBe(21);
    expect(order.slice(-7)).toEqual(["F9", "F18", "F19", "F11", "F20", "F10", "F21"]);
    // The probes of the sheet and the alert (F18, F19) run before any check that leaves the app (F10, F21): after a
    // departure the helper did not answer again in record 4.
    expect(order.indexOf("F18")).toBeLessThan(order.indexOf("F10"));
    expect(order.indexOf("F19")).toBeLessThan(order.indexOf("F21"));
    expect(order.indexOf("F12")).toBeLessThan(order.indexOf("F9"));
    expect(order[order.length - 1]).toBe("F21");
  });
});

describe("loopback fetch server", () => {
  it("answers GET /api/stats with 200, and records only the method and the path of each request", async () => {
    const server = await lib.startFetchServer({ port: 0 });
    try {
      const ok = await fetch(`http://127.0.0.1:${server.port}/api/stats?x=1`, {
        headers: { "X-Secret": "do-not-keep" },
      });
      expect(ok.status).toBe(200);
      expect(await ok.json()).toEqual({ orders: 0 });
      await fetch(`http://127.0.0.1:${server.port}/other`, {
        method: "POST",
        body: "a body that must not be kept",
      });
      expect(server.seen).toEqual([
        { method: "GET", path: "/api/stats" },
        { method: "POST", path: "/other" },
      ]);
      expect(JSON.stringify(server.seen)).not.toMatch(/do-not-keep|body that must/);
    } finally {
      await server.close();
    }
  });

  it("rejects when the port is already taken", async () => {
    const first = await lib.startFetchServer({ port: 0 });
    try {
      await expect(lib.startFetchServer({ port: first.port })).rejects.toMatchObject({
        code: "EADDRINUSE",
      });
    } finally {
      await first.close();
    }
  });
});
