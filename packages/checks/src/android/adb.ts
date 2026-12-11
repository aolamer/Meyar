import { type ChildProcess, spawn } from "node:child_process";
import { parseDevices } from "./device.js";
import {
  type Adb,
  AdbError,
  ALLOWED_PROPERTIES,
  ALLOWED_SETTINGS,
  type AllowedProperty,
  DEBUG_PROPERTIES,
  type DebugProperty,
  type LogStream,
  type NightMode,
  REFUSED_SCHEMES,
  type StartResult,
} from "./types.js";

/**
 * The one sink: the only module that starts the `adb` program. It exposes typed operations and nothing else.
 * The contract is `specs/003-android-app-testing/contracts/surface-and-adb.md` (section 3) and the calls it may
 * make are listed in `research.md` section 6. Arguments are passed as a list, never through a host shell.
 */

/** What a finished (or killed, or never started) program reported. */
export interface RunResult {
  readonly code: number | null;
  readonly stdout: Uint8Array;
  readonly stderr: string;
  readonly timedOut: boolean;
  /** The program could not be started (for example ENOENT). */
  readonly missing: boolean;
}

/** Starts one program with an argument list. The tests pass a recording stand-in; nothing else replaces it. */
export type Runner = (
  file: string,
  args: readonly string[],
  options: { timeoutMs: number },
) => Promise<RunResult>;

/**
 * Starts one long-running program and passes each line of its standard output to `onLine`. Only the `logcat` stream
 * uses it. The tests pass a stand-in; nothing else replaces it.
 */
export type Streamer = (
  file: string,
  args: readonly string[],
  onLine: (line: string) => void,
) => LogStream;

export interface AdbOptions {
  /** The program. Defaults to `adb`; a Windows path is passed unchanged. */
  readonly adbPath?: string;
  /** The emulator serial. Every call except `devices()` needs one that matches `emulator-<digits>`. */
  readonly serial?: string;
  readonly run?: Runner;
  /** The stream starter; the real one when absent. */
  readonly stream?: Streamer;
  readonly timeoutMs?: number;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: the link must refuse control characters, that is the point
export const DEEP_LINK_PATTERN = /^[a-z][a-z0-9+.-]*:\/\/[^\s\u0000-\u001f]{1,280}$/u;
export const PACKAGE_PATTERN = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/u;
export const DIGITS_PATTERN = /^[0-9+]{1,20}$/u;

/** Every operation of `Adb`, by name, for the allowlist test. */
export const ADB_OPERATIONS: readonly string[] = [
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

const SERIAL_PATTERN = /^emulator-\d+$/u;
const SAFE_SHELL_ARGUMENT = /^[A-Za-z0-9_@%+=:,./-]+$/u;
const DEFAULT_TIMEOUT_MS = 30_000;
const SLOW_TIMEOUT_MS = 20_000;
const MAX_COORDINATE = 20_000;
const MAX_CLEAR_LENGTH = 200;
const MAX_REASON_LENGTH = 200;
const PNG_SIGNATURE: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const HIERARCHY_END = "</hierarchy>";
const IDLE_ERROR = "could not get idle state";

type Keycode = "KEYCODE_MOVE_END" | "KEYCODE_DEL" | "KEYCODE_TAB" | "KEYCODE_BACK";

const decoder = new TextDecoder("utf-8");

function refuse(message: string): never {
  throw new AdbError("refused", message);
}

function decode(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

function checkPackage(pkg: string): void {
  if (!PACKAGE_PATTERN.test(pkg)) refuse("the package name is not valid");
}

function startsWithPng(bytes: Uint8Array): boolean {
  return (
    bytes.length >= PNG_SIGNATURE.length &&
    PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)
  );
}

function coordinate(value: number): string {
  if (!Number.isInteger(value) || value < 0 || value > MAX_COORDINATE) {
    refuse("a coordinate must be a whole number from 0 to 20000");
  }
  return String(value);
}

/**
 * Quotes one argument for the device's shell. `adb shell` joins its arguments into one string for the device, so
 * every argument goes through this. A safe word is returned unchanged; anything else is wrapped in single quotes.
 */
export function quoteForDeviceShell(arg: string): string {
  if (arg === "") refuse("an empty argument is refused");
  if (arg.includes("\u0000") || arg.includes("\n") || arg.includes("\r")) {
    refuse("an argument with a line break or a NUL character is refused");
  }
  if (SAFE_SHELL_ARGUMENT.test(arg)) return arg;
  return `'${arg.replace(/'/gu, "'\\''")}'`;
}

/** Keeps only the XML of a dump: from the first `<?xml` or `<hierarchy` to the last `</hierarchy>`. */
function extractDump(output: string): string {
  const starts = ["<?xml", "<hierarchy"]
    .map((marker) => output.indexOf(marker))
    .filter((index) => index >= 0);
  const end = output.lastIndexOf(HIERARCHY_END);
  if (starts.length > 0 && end >= 0) {
    const start = Math.min(...starts);
    if (start < end) return output.slice(start, end + HIERARCHY_END.length);
  }
  if (output.includes(IDLE_ERROR)) {
    throw new AdbError("not_settled", "the screen has no idle state yet");
  }
  throw new AdbError("unreadable", "the dump held no complete XML");
}

/** Reads `am start -W`: an `Error` line or a non-zero exit is a refusal; otherwise the activity, when printed. */
function startOutcome(result: RunResult): StartResult {
  const lines = decode(result.stdout).split(/\r?\n/u);
  const errorLine = lines.find((line) => line.startsWith("Error"));
  if (result.code !== 0 || errorLine !== undefined) {
    const reason =
      errorLine !== undefined
        ? errorLine.slice(0, MAX_REASON_LENGTH)
        : `exit ${result.code ?? "unknown"}`;
    return { ok: false, reason };
  }
  const activityPrefix = "Activity: ";
  const activityLine = lines.find((line) => line.startsWith(activityPrefix));
  return {
    ok: true,
    activity: activityLine === undefined ? null : activityLine.slice(activityPrefix.length).trim(),
  };
}

/** The real runner: an argument list, no host shell, bytes out, and a kill when the time is up. */
export const defaultRunner: Runner = (file, args, options) =>
  new Promise<RunResult>((resolve) => {
    const missing: RunResult = {
      code: null,
      stdout: new Uint8Array(),
      stderr: "",
      timedOut: false,
      missing: true,
    };
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let timedOut = false;
    let finished = false;
    let child: ChildProcess;
    try {
      child = spawn(file, [...args], {
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch {
      resolve(missing);
      return;
    }
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, options.timeoutMs);
    const finish = (result: RunResult): void => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve(result);
    };
    child.stdout?.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr?.on("data", (chunk: Buffer) => err.push(chunk));
    child.on("error", () => finish(missing));
    child.on("close", (code: number | null) =>
      finish({
        code,
        stdout: Buffer.concat(out),
        stderr: Buffer.concat(err).toString("utf8"),
        timedOut,
        missing: false,
      }),
    );
  });

/** The real stream starter: an argument list, no host shell, each stdout line passed on, and a kill when stopped. */
export const defaultStreamer: Streamer = (file, args, onLine) => {
  let child: ChildProcess;
  try {
    child = spawn(file, [...args], {
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    return { ended: Promise.resolve(), stop: () => Promise.resolve() };
  }
  let pending = "";
  child.stdout?.on("data", (chunk: Buffer) => {
    pending += chunk.toString("utf8");
    let end = pending.indexOf("\n");
    while (end >= 0) {
      onLine(pending.slice(0, end).replace(/\r$/u, ""));
      pending = pending.slice(end + 1);
      end = pending.indexOf("\n");
    }
  });
  // stderr is drained and dropped: it can name the device, and nothing here reads it.
  child.stderr?.resume();
  const ended = new Promise<void>((resolve) => {
    child.on("close", () => resolve());
    child.on("error", () => resolve());
  });
  return {
    ended,
    async stop() {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      await ended;
    },
  };
};

/** The debug property value a setting may take: the package, `.none.` or empty for the analytics property; letters for a tag. */
const DEBUG_APP_VALUE = /^(?:\.none\.|)$/u;
const DEBUG_TAG_VALUE = /^[A-Za-z]{0,16}$/u;

/** What `cmd uimode night` (no argument) printed, as the dark theme it names: `custom...` schedules count as auto; null when it names none. */
export function parseNightMode(text: string): NightMode | null {
  const match = /Night mode:\s*(yes|no|auto|custom\w*)/iu.exec(text);
  if (match === null) return null;
  const word = (match[1] ?? "").toLowerCase();
  return word === "yes" || word === "no" ? word : "auto";
}

/** Builds the sink. Every operation that touches a device needs an emulator serial, or it refuses before a process starts. */
export function createAdb(options: AdbOptions): Adb {
  const adbPath = options.adbPath ?? "adb";
  const run = options.run ?? defaultRunner;
  const stream = options.stream ?? defaultStreamer;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const slowTimeoutMs = Math.max(timeoutMs, SLOW_TIMEOUT_MS);

  const emulatorArgs = (rest: readonly string[]): string[] => {
    const serial = options.serial;
    if (serial === undefined || !SERIAL_PATTERN.test(serial)) {
      refuse("the sink only talks to an emulator serial (emulator-<digits>)");
    }
    return ["-s", serial, ...rest];
  };

  const shellArgs = (parts: readonly string[]): string[] =>
    emulatorArgs(["shell", ...parts.map(quoteForDeviceShell)]);

  const execute = async (args: readonly string[], limit: number): Promise<RunResult> => {
    const result = await run(adbPath, args, { timeoutMs: limit });
    if (result.missing) throw new AdbError("adb_missing", "the adb program could not be started");
    if (result.timedOut) throw new AdbError("timeout", `adb did not finish within ${limit} ms`);
    return result;
  };

  const succeed = async (args: readonly string[], limit = timeoutMs): Promise<RunResult> => {
    const result = await execute(args, limit);
    if (result.code !== 0) {
      throw new AdbError("failed", `adb exited with ${result.code ?? "no code"}`);
    }
    return result;
  };

  const keyevent = (key: Keycode): Promise<RunResult> =>
    succeed(shellArgs(["input", "keyevent", key]));

  const adb: Adb = {
    async devices() {
      const result = await succeed(["devices", "-l"]);
      return parseDevices(decode(result.stdout));
    },

    async dump() {
      const result = await execute(
        emulatorArgs(["exec-out", "uiautomator", "dump", "/dev/tty"]),
        slowTimeoutMs,
      );
      return extractDump(decode(result.stdout));
    },

    async screenshot() {
      const result = await execute(emulatorArgs(["exec-out", "screencap", "-p"]), slowTimeoutMs);
      if (!startsWithPng(result.stdout)) {
        throw new AdbError("unreadable", "the screenshot is not a PNG");
      }
      return result.stdout;
    },

    async tap(x, y) {
      await succeed(shellArgs(["input", "tap", coordinate(x), coordinate(y)]));
    },

    async typeDigits(input) {
      if (!DIGITS_PATTERN.test(input)) {
        refuse("only digits and + (up to 20 characters) can be typed");
      }
      await succeed(shellArgs(["input", "text", input]));
    },

    async clearField(length) {
      if (!Number.isInteger(length) || length < 0 || length > MAX_CLEAR_LENGTH) {
        refuse("a field length must be a whole number from 0 to 200");
      }
      await keyevent("KEYCODE_MOVE_END");
      for (let count = 0; count < length + 2; count++) {
        await keyevent("KEYCODE_DEL");
      }
    },

    async tab() {
      await keyevent("KEYCODE_TAB");
    },

    async back() {
      await keyevent("KEYCODE_BACK");
    },

    async swipe(x1, y1, x2, y2) {
      await succeed(
        shellArgs([
          "input",
          "swipe",
          coordinate(x1),
          coordinate(y1),
          coordinate(x2),
          coordinate(y2),
          "300",
        ]),
      );
    },

    async openDeepLink(uri, pkg) {
      checkPackage(pkg);
      if (!DEEP_LINK_PATTERN.test(uri)) refuse("the link is not allowed");
      const scheme = uri.slice(0, uri.indexOf(":")).toLowerCase();
      if ((REFUSED_SCHEMES as readonly string[]).includes(scheme)) {
        refuse("the link scheme is refused");
      }
      const result = await execute(
        shellArgs(["am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", uri, pkg]),
        timeoutMs,
      );
      return startOutcome(result);
    },

    async stopApp(pkg) {
      checkPackage(pkg);
      await succeed(shellArgs(["am", "force-stop", pkg]));
    },

    async processRunning(pkg) {
      checkPackage(pkg);
      const args = shellArgs(["pidof", pkg]);
      const result = await run(adbPath, args, { timeoutMs });
      if (result.missing || result.timedOut) return null;
      const output = decode(result.stdout).trim();
      if (result.code === 0 && /\d/u.test(output)) return true;
      if (result.code === 1 && output === "") return false;
      return null;
    },

    async property(name: AllowedProperty) {
      if (!(ALLOWED_PROPERTIES as readonly string[]).includes(name)) {
        refuse("that property is not on the list");
      }
      const result = await execute(shellArgs(["getprop", name]), timeoutMs);
      if (result.code !== 0) return null;
      const value = decode(result.stdout).trim();
      return value === "" ? null : value;
    },

    async displaySize() {
      const result = await execute(shellArgs(["wm", "size"]), timeoutMs);
      const output = decode(result.stdout);
      const size =
        /Override size: (\d+)x(\d+)/u.exec(output) ?? /Physical size: (\d+)x(\d+)/u.exec(output);
      if (size === null) return null;
      return { width: Number(size[1]), height: Number(size[2]) };
    },

    async setting(namespace, name) {
      if (!ALLOWED_SETTINGS.some((entry) => entry.namespace === namespace && entry.name === name)) {
        refuse("that setting is not on the list");
      }
      const result = await execute(shellArgs(["settings", "get", namespace, name]), timeoutMs);
      if (result.code !== 0) return null;
      const value = decode(result.stdout).trim();
      return value === "" || value === "null" ? null : value;
    },

    async nightMode() {
      // With no argument this only reads. The forms that take an argument (yes, no, auto) change the device and are never sent.
      const result = await execute(shellArgs(["cmd", "uimode", "night"]), timeoutMs);
      if (result.code !== 0) return null;
      return parseNightMode(decode(result.stdout));
    },

    async windows() {
      const result = await succeed(shellArgs(["dumpsys", "window", "displays"]));
      return decode(result.stdout);
    },

    async packageInfo(pkg) {
      checkPackage(pkg);
      const result = await succeed(shellArgs(["dumpsys", "package", pkg]));
      return decode(result.stdout);
    },

    async installed(pkg) {
      checkPackage(pkg);
      const result = await succeed(shellArgs(["pm", "list", "packages", pkg]));
      const wanted = `package:${pkg}`;
      return decode(result.stdout)
        .split(/\r?\n/u)
        .some((line) => line.trim() === wanted);
    },

    async debugProperty(name: DebugProperty) {
      if (!(DEBUG_PROPERTIES as readonly string[]).includes(name)) {
        refuse("that debug property is not on the list");
      }
      const result = await execute(shellArgs(["getprop", name]), timeoutMs);
      if (result.code !== 0) return null;
      return decode(result.stdout).trim();
    },

    async setDebugProperty(name: DebugProperty, value: string) {
      if (!(DEBUG_PROPERTIES as readonly string[]).includes(name)) {
        refuse("that debug property is not on the list");
      }
      const valid =
        name === "debug.firebase.analytics.app"
          ? DEBUG_APP_VALUE.test(value) || PACKAGE_PATTERN.test(value)
          : DEBUG_TAG_VALUE.test(value);
      if (!valid) refuse("that value is not allowed for this debug property");
      // `adb shell` joins its arguments, so an empty value would vanish: it is sent as the two quote marks.
      await succeed(emulatorArgs(["shell", "setprop", name, value === "" ? "''" : value]));
    },

    async clearLog() {
      await succeed(emulatorArgs(["logcat", "-c"]));
    },

    async logStream(pkg: string, onLine: (line: string) => void) {
      checkPackage(pkg);
      const found = await run(adbPath, shellArgs(["pidof", pkg]), { timeoutMs });
      if (found.missing || found.timedOut || found.code !== 0) return null;
      const pid = decode(found.stdout).trim().split(/\s+/u)[0] ?? "";
      if (!/^\d+$/u.test(pid)) return null;
      return stream(
        adbPath,
        emulatorArgs(["logcat", "-v", "epoch", "--pid", pid, "-s", "FA", "FA-SVC"]),
        onLine,
      );
    },
  };

  return adb;
}
