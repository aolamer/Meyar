import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  type AdbOptions,
  createAdb,
  quoteForDeviceShell,
  type Runner,
  type RunResult,
} from "../src/android/adb.js";
import {
  type Adb,
  AdbError,
  type AllowedProperty,
  type AllowedSetting,
  REFUSED_SCHEMES,
} from "../src/android/types.js";
import { RECORDED_DIR, readRecorded } from "./support/recorded.js";

const SERIAL = "emulator-5554";
const PKG = "dev.meyar.demo.store";

interface Call {
  readonly file: string;
  readonly args: string[];
  readonly timeoutMs: number;
}

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** The recorded output without the `exit N` header line the spike's recorder wrote in front of it. */
function recordedOutput(relative: string): string {
  return readRecorded(relative).split("\n").slice(1).join("\n");
}

function recorder(reply: Partial<RunResult> = {}): { calls: Call[]; run: Runner } {
  const calls: Call[] = [];
  const run: Runner = async (file, args, options) => {
    calls.push({ file, args: [...args], timeoutMs: options.timeoutMs });
    return {
      code: 0,
      stdout: new Uint8Array(),
      stderr: "",
      timedOut: false,
      missing: false,
      ...reply,
    };
  };
  return { calls, run };
}

function sink(
  reply: Partial<RunResult> = {},
  options: Partial<AdbOptions> = {},
): { adb: Adb; calls: Call[] } {
  const rec = recorder(reply);
  const adb = createAdb({ serial: SERIAL, run: rec.run, ...options });
  return { adb, calls: rec.calls };
}

/** The argument lists one operation sends, with a reply that lets every operation finish. */
async function sentBy(
  operation: (adb: Adb) => Promise<unknown>,
  reply: Partial<RunResult> = {},
): Promise<string[][]> {
  const { adb, calls } = sink(reply);
  await operation(adb);
  return calls.map((call) => call.args);
}

function shell(...parts: string[]): string[] {
  return ["-s", SERIAL, "shell", ...parts];
}

describe("the argument list of each operation", () => {
  it("starts every device call with -s and the serial, and never with -e or -d", async () => {
    const lists = await sentBy((adb) => adb.tap(1, 2));
    expect(lists).toEqual([["-s", SERIAL, "shell", "input", "tap", "1", "2"]]);
    expect(lists[0]?.[0]).toBe("-s");
    expect(lists.flat()).not.toContain("-e");
    expect(lists.flat()).not.toContain("-d");
  });

  it("sends devices as devices -l, with no serial", async () => {
    expect(await sentBy((adb) => adb.devices())).toEqual([["devices", "-l"]]);
  });

  it("reads the dump and the screenshot through exec-out", async () => {
    const xml = readRecorded("01-dump/dump-tty.txt");
    expect(await sentBy((adb) => adb.dump(), { stdout: bytes(xml) })).toEqual([
      ["-s", SERIAL, "exec-out", "uiautomator", "dump", "/dev/tty"],
    ]);
    const png = readFileSync(path.join(RECORDED_DIR, "09-timings", "screenshot.png"));
    expect(await sentBy((adb) => adb.screenshot(), { stdout: png })).toEqual([
      ["-s", SERIAL, "exec-out", "screencap", "-p"],
    ]);
  });

  it("sends each input operation as one shell input call", async () => {
    expect(await sentBy((adb) => adb.typeDigits("0123456789+966"))).toEqual([
      shell("input", "text", "0123456789+966"),
    ]);
    expect(await sentBy((adb) => adb.tab())).toEqual([shell("input", "keyevent", "KEYCODE_TAB")]);
    expect(await sentBy((adb) => adb.back())).toEqual([shell("input", "keyevent", "KEYCODE_BACK")]);
    expect(await sentBy((adb) => adb.swipe(10, 20, 30, 40))).toEqual([
      shell("input", "swipe", "10", "20", "30", "40", "300"),
    ]);
  });

  it("starts an app only by a named deep link, and reads the package facts", async () => {
    expect(await sentBy((adb) => adb.openDeepLink("meyardemo://spike", PKG))).toEqual([
      shell(
        "am",
        "start",
        "-W",
        "-a",
        "android.intent.action.VIEW",
        "-d",
        "meyardemo://spike",
        PKG,
      ),
    ]);
    expect(await sentBy((adb) => adb.stopApp(PKG))).toEqual([shell("am", "force-stop", PKG)]);
    expect(await sentBy((adb) => adb.processRunning(PKG))).toEqual([shell("pidof", PKG)]);
    expect(await sentBy((adb) => adb.property("ro.boot.qemu"))).toEqual([
      shell("getprop", "ro.boot.qemu"),
    ]);
    expect(await sentBy((adb) => adb.displaySize())).toEqual([shell("wm", "size")]);
    expect(await sentBy((adb) => adb.setting("global", "window_animation_scale"))).toEqual([
      shell("settings", "get", "global", "window_animation_scale"),
    ]);
    expect(await sentBy((adb) => adb.nightMode())).toEqual([shell("cmd", "uimode", "night")]);
    expect(await sentBy((adb) => adb.windows())).toEqual([shell("dumpsys", "window", "displays")]);
    expect(await sentBy((adb) => adb.packageInfo(PKG))).toEqual([shell("dumpsys", "package", PKG)]);
    expect(await sentBy((adb) => adb.installed(PKG))).toEqual([
      shell("pm", "list", "packages", PKG),
    ]);
  });

  it("sends clearField as MOVE_END then length plus two deletes", async () => {
    const { adb, calls } = sink();
    await adb.clearField(14);
    expect(calls).toHaveLength(17);
    const keys = calls.map((call) => call.args[call.args.length - 1]);
    expect(keys[0]).toBe("KEYCODE_MOVE_END");
    expect(keys.slice(1).every((key) => key === "KEYCODE_DEL")).toBe(true);
    expect(calls[0]?.args).toEqual(shell("input", "keyevent", "KEYCODE_MOVE_END"));
  });

  it("sends zero deletes plus two for an empty field", async () => {
    const { adb, calls } = sink();
    await adb.clearField(0);
    expect(calls).toHaveLength(3);
  });
});

describe("the dump", () => {
  it("returns the recorded XML up to the last closing tag, without the success line", async () => {
    const { adb } = sink({ stdout: bytes(readRecorded("01-dump/dump-tty.txt")) });
    const xml = await adb.dump();
    expect(xml.endsWith("</hierarchy>")).toBe(true);
    expect(xml.startsWith("<?xml")).toBe(true);
    expect(xml).not.toContain("dumped to");
  });

  it("reports not_settled for the idle-state error", async () => {
    const { adb } = sink({ stdout: bytes("ERROR: could not get idle state\n") });
    await expect(adb.dump()).rejects.toMatchObject({ kind: "not_settled" });
  });

  it("reports unreadable for a null root, empty text and a truncated dump", async () => {
    const cases = [
      "ERROR: null root node returned by UiTestAutomationBridge.\n",
      "",
      `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0"><node index="0"`,
    ];
    for (const text of cases) {
      const { adb } = sink({ stdout: bytes(text) });
      await expect(adb.dump()).rejects.toMatchObject({ kind: "unreadable" });
    }
  });
});

describe("the screenshot", () => {
  it("accepts a PNG and refuses other bytes", async () => {
    const png = readFileSync(path.join(RECORDED_DIR, "09-timings", "screenshot.png"));
    const { adb: good } = sink({ stdout: png });
    const taken = await good.screenshot();
    expect(taken.length).toBe(png.length);
    const { adb: bad } = sink({ stdout: bytes("not a png") });
    await expect(bad.screenshot()).rejects.toMatchObject({ kind: "unreadable" });
  });
});

describe("openDeepLink", () => {
  it("reads the recorded start as ok with the activity", async () => {
    const { adb } = sink({ stdout: bytes(recordedOutput("06-start/am-start-view.txt")) });
    expect(await adb.openDeepLink("meyardemo://spike", PKG)).toEqual({
      ok: true,
      activity: "dev.meyar.demo.store/.SpikeActivity",
    });
  });

  it("reads the recorded launcher refusal as not ok", async () => {
    const { adb } = sink({
      code: 1,
      stdout: bytes(recordedOutput("06-start/am-start-launcher.txt")),
    });
    const result = await adb.openDeepLink("meyardemo://spike", PKG);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason.startsWith("Error")).toBe(true);
  });

  it("refuses every refused scheme and a bad package, before any process starts", async () => {
    for (const scheme of REFUSED_SCHEMES) {
      const { adb, calls } = sink();
      await expect(adb.openDeepLink(`${scheme}://x/y`, PKG)).rejects.toMatchObject({
        kind: "refused",
      });
      expect(calls).toHaveLength(0);
    }
    const upper = sink();
    await expect(upper.adb.openDeepLink("INTENT://x", PKG)).rejects.toMatchObject({
      kind: "refused",
    });
    expect(upper.calls).toHaveLength(0);
    for (const badPackage of ["notapackage", "dev.meyar.demo.store; rm"]) {
      const { adb, calls } = sink();
      await expect(adb.openDeepLink("meyardemo://spike", badPackage)).rejects.toMatchObject({
        kind: "refused",
      });
      expect(calls).toHaveLength(0);
    }
  });
});

describe("quoteForDeviceShell", () => {
  it("returns a safe word unchanged and quotes the rest", () => {
    expect(quoteForDeviceShell("dev.meyar-1:2")).toBe("dev.meyar-1:2");
    expect(quoteForDeviceShell("a&b")).toBe("'a&b'");
    expect(quoteForDeviceShell("it's")).toBe("'it'\\''s'");
    expect(quoteForDeviceShell("two words")).toBe("'two words'");
  });

  it("refuses an empty string, a newline and a NUL", () => {
    expect(() => quoteForDeviceShell("")).toThrow(AdbError);
    expect(() => quoteForDeviceShell("a\nb")).toThrow(AdbError);
    expect(() => quoteForDeviceShell("a\u0000b")).toThrow(AdbError);
  });
});

describe("refusals before any process starts", () => {
  it("refuses digits that are not digits or plus, or too long, without calling the runner", async () => {
    for (const text of ["abc", "", "12 34", "1234567890123456789012", "1\n"]) {
      const { adb, calls } = sink();
      await expect(adb.typeDigits(text)).rejects.toMatchObject({ kind: "refused" });
      expect(calls).toHaveLength(0);
    }
  });

  it("refuses coordinates and lengths outside their ranges", async () => {
    const { adb, calls } = sink();
    await expect(adb.tap(-1, 0)).rejects.toMatchObject({ kind: "refused" });
    await expect(adb.tap(20001, 0)).rejects.toMatchObject({ kind: "refused" });
    await expect(adb.tap(1.5, 0)).rejects.toMatchObject({ kind: "refused" });
    await expect(adb.clearField(201)).rejects.toMatchObject({ kind: "refused" });
    await expect(adb.swipe(0, 0, 0, 20001)).rejects.toMatchObject({ kind: "refused" });
    expect(calls).toHaveLength(0);
  });

  it("refuses property and setting names that are not listed, without calling the runner", async () => {
    const { adb, calls } = sink();
    const property: string = "ro.debuggable";
    const setting: string = "development_settings_enabled";
    await expect(adb.property(property as AllowedProperty)).rejects.toMatchObject({
      kind: "refused",
    });
    await expect(adb.setting("global", setting as AllowedSetting)).rejects.toMatchObject({
      kind: "refused",
    });
    expect(calls).toHaveLength(0);
  });

  it("refuses every operation but devices for a serial that is not emulator-<digits>", async () => {
    const serials: (string | undefined)[] = [
      undefined,
      "192.168.1.9:5555",
      "emulator-",
      "emulator-5554x",
    ];
    const operations: ((adb: Adb) => Promise<unknown>)[] = [
      (adb) => adb.dump(),
      (adb) => adb.screenshot(),
      (adb) => adb.tap(1, 1),
      (adb) => adb.typeDigits("1"),
      (adb) => adb.clearField(1),
      (adb) => adb.tab(),
      (adb) => adb.back(),
      (adb) => adb.swipe(1, 1, 2, 2),
      (adb) => adb.openDeepLink("meyardemo://spike", PKG),
      (adb) => adb.stopApp(PKG),
      (adb) => adb.processRunning(PKG),
      (adb) => adb.property("ro.boot.qemu"),
      (adb) => adb.displaySize(),
      (adb) => adb.setting("system", "font_scale"),
      (adb) => adb.windows(),
      (adb) => adb.packageInfo(PKG),
      (adb) => adb.installed(PKG),
    ];
    for (const serial of serials) {
      for (const operation of operations) {
        const rec = recorder();
        const adb = createAdb({ serial, run: rec.run });
        await expect(operation(adb)).rejects.toMatchObject({ kind: "refused" });
        expect(rec.calls).toHaveLength(0);
      }
    }
  });
});

describe("typing digits", () => {
  it("types only the digits given", async () => {
    expect(await sentBy((adb) => adb.typeDigits("+966512345678"))).toEqual([
      shell("input", "text", "+966512345678"),
    ]);
  });
});

describe("process and device answers", () => {
  it("reads pidof as running, not running, or unknown", async () => {
    const running = sink({ code: 0, stdout: bytes("4123\n") });
    expect(await running.adb.processRunning(PKG)).toBe(true);
    const gone = sink({ code: 1, stdout: new Uint8Array() });
    expect(await gone.adb.processRunning(PKG)).toBe(false);
    const failed = sink({ code: 2, stdout: new Uint8Array() });
    expect(await failed.adb.processRunning(PKG)).toBeNull();
    const missing = sink({ code: null, missing: true });
    expect(await missing.adb.processRunning(PKG)).toBeNull();
    const killed = sink({ code: null, timedOut: true });
    expect(await killed.adb.processRunning(PKG)).toBeNull();
  });

  it("matches an installed package on the whole line only", async () => {
    const other = sink({ stdout: bytes("package:dev.meyar.demo.store.debug\n") });
    expect(await other.adb.installed("dev.meyar.demo.store")).toBe(false);
    const exact = sink({ stdout: bytes("package:dev.meyar.demo.store\n") });
    expect(await exact.adb.installed("dev.meyar.demo.store")).toBe(true);
  });

  it("reads the display size from the override when present", async () => {
    const physical = sink({ stdout: bytes("Physical size: 1080x2400\n") });
    expect(await physical.adb.displaySize()).toEqual({ width: 1080, height: 2400 });
    const override = sink({
      stdout: bytes("Physical size: 1080x2400\nOverride size: 720x1600\n"),
    });
    expect(await override.adb.displaySize()).toEqual({ width: 720, height: 1600 });
    const none = sink({ stdout: new Uint8Array() });
    expect(await none.adb.displaySize()).toBeNull();
  });

  it("returns null for an empty or null setting and for an empty property", async () => {
    expect(
      await sink({ stdout: bytes("null\n") }).adb.setting("global", "window_animation_scale"),
    ).toBeNull();
    expect(
      await sink({ stdout: bytes("0.0\n") }).adb.setting("global", "window_animation_scale"),
    ).toBe("0.0");
    expect(await sink({ stdout: bytes("\n") }).adb.property("persist.sys.locale")).toBeNull();
    expect(await sink({ stdout: bytes("1\n") }).adb.property("ro.boot.qemu")).toBe("1");
  });

  it.each([
    ["Night mode: yes\n", "yes"],
    ["Night mode: no\n", "no"],
    ["Night mode: auto\n", "auto"],
    ["Night mode: custom_schedule\n", "auto"],
    ["Night mode: custom_bedtime\n", "auto"],
    ["night mode: YES\n", "yes"],
  ] as const)("reads the night mode from %j as %s", async (output, expected) => {
    expect(await sink({ stdout: bytes(output) }).adb.nightMode()).toBe(expected);
  });

  it.each([
    ["an answer it does not know", { stdout: bytes("Unknown command: night\n") }],
    ["an empty answer", { stdout: new Uint8Array() }],
    ["a failing command", { code: 255, stdout: bytes("Night mode: yes\n") }],
  ] as const)("gives null for the night mode on %s", async (_label, reply) => {
    expect(await sink(reply).adb.nightMode()).toBeNull();
  });

  it("sends only the reading form of the night mode, never one with an argument", async () => {
    const { adb, calls } = sink({ stdout: bytes("Night mode: no\n") });
    await adb.nightMode();
    await adb.nightMode();
    expect(calls).toHaveLength(2);
    for (const call of calls) expect(call.args.slice(-3)).toEqual(["cmd", "uimode", "night"]);
  });

  it("parses the recorded devices list as one emulator", async () => {
    const { adb } = sink({ stdout: bytes(readRecorded("00-preflight/adb-devices-l.txt")) });
    const devices = await adb.devices();
    expect(devices).toHaveLength(1);
    expect(devices[0]?.serial).toBe("emulator-5554");
    expect(devices[0]?.state).toBe("device");
    expect(devices[0]?.fields.model).toBe("sdk_gphone64_x86_64");
  });
});

describe("process failures", () => {
  it("maps a missing program, a timeout and a non-zero exit to their kinds", async () => {
    const missing = sink({ missing: true, code: null });
    await expect(missing.adb.devices()).rejects.toMatchObject({ kind: "adb_missing" });
    const slow = sink({ timedOut: true, code: null });
    await expect(slow.adb.devices()).rejects.toMatchObject({ kind: "timeout" });
    const failing = sink({ code: 1 });
    await expect(failing.adb.tap(1, 1)).rejects.toMatchObject({ kind: "failed" });
  });

  it("uses 30 seconds by default and at least 20 seconds for the dump and the screenshot", async () => {
    const xml = readRecorded("01-dump/dump-tty.txt");
    const defaults = sink({ stdout: bytes(xml) });
    await defaults.adb.tap(1, 1);
    await defaults.adb.dump();
    expect(defaults.calls.map((call) => call.timeoutMs)).toEqual([30000, 30000]);
    const short = sink({ stdout: bytes(xml) }, { timeoutMs: 5000 });
    await short.adb.devices();
    await short.adb.dump();
    expect(short.calls.map((call) => call.timeoutMs)).toEqual([5000, 20000]);
  });

  it("passes a Windows-style adb path unchanged as the file", async () => {
    const windowsPath = "C:\\Android\\platform-tools\\adb.exe";
    const { adb, calls } = sink({}, { adbPath: windowsPath });
    await adb.tap(1, 1);
    expect(calls[0]?.file).toBe(windowsPath);
  });
});
