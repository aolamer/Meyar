import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ADB_OPERATIONS, createAdb, type Runner, type Streamer } from "../src/android/adb.js";
import { type Adb, AdbError } from "../src/android/types.js";
import { isAllowed } from "./support/adb-allowlist.js";

const SERIAL = "emulator-5554";
const PKG = "dev.meyar.demo.store";

const EXPECTED_OPERATIONS = [
  "back",
  "clearField",
  "clearLog",
  "debugProperty",
  "devices",
  "displaySize",
  "dump",
  "installed",
  "logStream",
  "nightMode",
  "openDeepLink",
  "packageInfo",
  "processRunning",
  "property",
  "screenshot",
  "setDebugProperty",
  "setting",
  "stopApp",
  "swipe",
  "tab",
  "tap",
  "typeDigits",
  "windows",
];

/** Every reply is a PNG signature followed by a complete, empty dump: every operation then finishes without error. */
const stubReply = new Uint8Array([
  0x89,
  0x50,
  0x4e,
  0x47,
  0x0d,
  0x0a,
  0x1a,
  0x0a,
  ...new TextEncoder().encode("<hierarchy></hierarchy>"),
]);

function stub(): { calls: string[][]; run: Runner; stream: Streamer } {
  const calls: string[][] = [];
  const run: Runner = async (_file, args) => {
    calls.push([...args]);
    return { code: 0, stdout: stubReply, stderr: "", timedOut: false, missing: false };
  };
  // A stand-in stream: it records its argument list and never prints a line.
  const stream: Streamer = (_file, args) => {
    calls.push([...args]);
    return { ended: Promise.resolve(), stop: async () => undefined };
  };
  return { calls, run, stream };
}

describe("the sink's operations", () => {
  it("has exactly the operations listed, and no others", () => {
    const adb = createAdb({ serial: SERIAL, run: stub().run });
    expect(Object.keys(adb).sort()).toEqual([...ADB_OPERATIONS].sort());
    expect([...ADB_OPERATIONS].sort()).toEqual([...EXPECTED_OPERATIONS].sort());
  });

  it("sends only argument lists the allowlist accepts, for every operation", async () => {
    const { calls, run, stream } = stub();
    const adb: Adb = createAdb({ serial: SERIAL, run, stream });
    await adb.devices();
    await adb.dump();
    await adb.screenshot();
    await adb.tap(1, 2);
    await adb.typeDigits("0123+4");
    await adb.clearField(3);
    await adb.tab();
    await adb.back();
    await adb.swipe(1, 2, 3, 4);
    await adb.openDeepLink("meyardemo://spike", PKG);
    await adb.stopApp(PKG);
    await adb.processRunning(PKG);
    await adb.property("ro.boot.qemu");
    await adb.displaySize();
    await adb.setting("system", "font_scale");
    await adb.nightMode();
    await adb.windows();
    await adb.packageInfo(PKG);
    await adb.installed(PKG);
    await adb.debugProperty("log.tag.FA-SVC");
    await adb.setDebugProperty("debug.firebase.analytics.app", PKG);
    await adb.setDebugProperty("debug.firebase.analytics.app", ".none.");
    await adb.setDebugProperty("debug.firebase.analytics.app", "");
    await adb.setDebugProperty("log.tag.FA", "VERBOSE");
    await adb.setDebugProperty("log.tag.FA-SVC", "");
    await adb.clearLog();
    expect(calls.length).toBeGreaterThanOrEqual(ADB_OPERATIONS.length);
    for (const args of calls) {
      expect(isAllowed(args), args.join(" ")).toBe(true);
    }
  });
});

describe("the debug property and logcat calls", () => {
  const DEBUG_ARGS: string[][] = [
    ["-s", SERIAL, "shell", "getprop", "debug.firebase.analytics.app"],
    ["-s", SERIAL, "shell", "getprop", "log.tag.FA"],
    ["-s", SERIAL, "shell", "getprop", "log.tag.FA-SVC"],
    ["-s", SERIAL, "shell", "setprop", "debug.firebase.analytics.app", PKG],
    ["-s", SERIAL, "shell", "setprop", "debug.firebase.analytics.app", ".none."],
    ["-s", SERIAL, "shell", "setprop", "debug.firebase.analytics.app", "''"],
    ["-s", SERIAL, "shell", "setprop", "log.tag.FA", "VERBOSE"],
    ["-s", SERIAL, "shell", "setprop", "log.tag.FA-SVC", "INFO"],
    ["-s", SERIAL, "shell", "setprop", "log.tag.FA", "''"],
    ["-s", SERIAL, "logcat", "-c"],
    ["-s", SERIAL, "logcat", "-v", "epoch", "--pid", "4242", "-s", "FA", "FA-SVC"],
  ];

  it.each(DEBUG_ARGS.map((args) => [args.join(" "), args] as const))(
    "accepts %s",
    (_label, args) => {
      expect(isAllowed(args)).toBe(true);
    },
  );

  const REFUSED: string[][] = [
    ["-s", SERIAL, "shell", "getprop", "ro.debuggable"],
    ["-s", SERIAL, "shell", "getprop", "log.tag.FA.extra"],
    ["-s", SERIAL, "shell", "setprop", "ro.debuggable", "1"],
    ["-s", SERIAL, "shell", "setprop", "debug.firebase.analytics.app", "a b"],
    ["-s", SERIAL, "shell", "setprop", "debug.firebase.analytics.app", ".none.;reboot"],
    ["-s", SERIAL, "shell", "setprop", "log.tag.FA", "VERBOSE;reboot"],
    ["-s", SERIAL, "shell", "setprop", "log.tag.FA", "VERBOSE 1"],
    ["-s", SERIAL, "shell", "setprop", "log.tag.FA", "A".repeat(17)],
    ["-s", SERIAL, "shell", "setprop", "log.tag.FA", "1234"],
    ["-s", SERIAL, "shell", "setprop", "log.tag.WTF", "VERBOSE"],
    ["-s", SERIAL, "logcat"],
    ["-s", SERIAL, "logcat", "-v", "epoch", "-s", "FA", "FA-SVC"],
    ["-s", SERIAL, "logcat", "-v", "epoch", "--pid", "4242", "-s", "FA"],
    ["-s", SERIAL, "logcat", "-v", "epoch", "--pid", "4242", "-s", "FA", "FA-SVC", "*:V"],
    ["-s", SERIAL, "logcat", "-b", "all", "-c"],
    ["-s", SERIAL, "logcat", "-c", "-d"],
  ];

  it.each(REFUSED.map((args) => [args.join(" "), args] as const))("refuses %s", (_label, args) => {
    expect(isAllowed(args)).toBe(false);
  });

  it("refuses a property, a value or a tag outside the list before any process starts", async () => {
    const { calls, run, stream } = stub();
    const adb = createAdb({ serial: SERIAL, run, stream });
    await expect(adb.setDebugProperty("ro.debuggable" as never, "1")).rejects.toBeInstanceOf(
      AdbError,
    );
    await expect(adb.setDebugProperty("log.tag.FA", "VERBOSE 1")).rejects.toBeInstanceOf(AdbError);
    await expect(
      adb.setDebugProperty("debug.firebase.analytics.app", "a;b"),
    ).rejects.toBeInstanceOf(AdbError);
    await expect(adb.debugProperty("ro.debuggable" as never)).rejects.toBeInstanceOf(AdbError);
    expect(calls).toEqual([]);
  });

  it("finds the app's pid with pidof, then starts the stream with exactly the allowed tokens", async () => {
    const started: string[][] = [];
    const run: Runner = async () => ({
      code: 0,
      stdout: new TextEncoder().encode("4242\n"),
      stderr: "",
      timedOut: false,
      missing: false,
    });
    const stream: Streamer = (_file, args) => {
      started.push([...args]);
      return { ended: Promise.resolve(), stop: async () => undefined };
    };
    const adb = createAdb({ serial: SERIAL, run, stream });
    const handle = await adb.logStream(PKG, () => undefined);
    expect(handle).not.toBeNull();
    expect(started).toEqual([
      ["-s", SERIAL, "logcat", "-v", "epoch", "--pid", "4242", "-s", "FA", "FA-SVC"],
    ]);
    expect(isAllowed(started[0] ?? [])).toBe(true);
  });

  it("starts no stream when the app has no process", async () => {
    const started: string[][] = [];
    const run: Runner = async () => ({
      code: 1,
      stdout: new Uint8Array(),
      stderr: "",
      timedOut: false,
      missing: false,
    });
    const stream: Streamer = (_file, args) => {
      started.push([...args]);
      return { ended: Promise.resolve(), stop: async () => undefined };
    };
    const adb = createAdb({ serial: SERIAL, run, stream });
    expect(await adb.logStream(PKG, () => undefined)).toBeNull();
    expect(started).toEqual([]);
  });
});

describe("forbidden argument lists", () => {
  const forbidden: string[][] = [
    ["-s", SERIAL, "install", "/tmp/app.apk"],
    ["-s", SERIAL, "uninstall", PKG],
    ["-s", SERIAL, "sideload", "/tmp/update.zip"],
    ["-s", SERIAL, "shell", "pm", "clear", PKG],
    ["-s", SERIAL, "shell", "settings", "put", "global", "window_animation_scale", "1"],
    ["-s", SERIAL, "shell", "setprop", "ro.debuggable", "1"],
    ["-s", SERIAL, "shell", "cmd", "uimode", "night", "yes"],
    ["-s", SERIAL, "shell", "cmd", "uimode", "night", "no"],
    ["-s", SERIAL, "shell", "cmd", "uimode", "night", "auto"],
    ["-s", SERIAL, "shell", "cmd", "uimode", "car", "yes"],
    ["-s", SERIAL, "shell", "cmd", "package", "install", "/tmp/app.apk"],
    ["-s", SERIAL, "shell", "wm", "size", "100x100"],
    ["-s", SERIAL, "shell", "wm", "density", "1"],
    ["-s", SERIAL, "emu", "kill"],
    ["-s", SERIAL, "reboot"],
    ["-s", SERIAL, "shell", "input", "keyevent", "KEYCODE_ENTER"],
    ["-s", SERIAL, "shell", "input", "keyevent", "KEYCODE_DPAD_CENTER"],
    ["-s", SERIAL, "shell", "input", "text", "abc"],
    ["-s", SERIAL, "shell", "am", "start", "-a", "android.intent.action.MAIN"],
    ["shell", "input", "tap", "1", "1"],
    ["-s", "192.168.1.9:5555", "shell", "input", "tap", "1", "1"],
  ];

  it.each(forbidden.map((args) => [args.join(" "), args] as const))(
    "refuses %s",
    (_label, args) => {
      expect(isAllowed(args)).toBe(false);
    },
  );
});

describe("the adb source", () => {
  it("contains none of the forbidden words", () => {
    const source = readFileSync(
      path.join(import.meta.dirname, "..", "src", "android", "adb.ts"),
      "utf8",
    );
    const forbiddenWords = [
      "install",
      "uninstall",
      "sideload",
      "reboot",
      "KEYCODE_ENTER",
      "KEYCODE_DPAD_CENTER",
      "testharness",
      "wipe-data",
    ];
    for (const word of forbiddenWords) {
      const pattern = new RegExp(`\\b${word}\\b`, "u");
      expect(pattern.test(source), word).toBe(false);
    }
  });

  it("names setprop once: in the debug property setter, which takes only the three names", () => {
    const source = readFileSync(
      path.join(import.meta.dirname, "..", "src", "android", "adb.ts"),
      "utf8",
    );
    expect(source.match(/"setprop"/gu)?.length).toBe(1);
  });
});
