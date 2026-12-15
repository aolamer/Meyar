import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { debugLog } from "../debug.js";
import {
  isSimulatorIdentifier,
  parseAppearance,
  parseAppInfo,
  parseAppleLanguages,
  parseContentSize,
  parseSimctlDevices,
} from "./device.js";
import {
  BUILD_CAP_MS,
  buildArgs,
  buildLogPath,
  cacheFolder,
  newToken,
  startArgs,
} from "./helper-build.js";
import {
  createHelperClient,
  type HelperClient,
  type HelperConnection,
  HelperError,
  type ScreenBounds,
} from "./helper-client.js";
import { REFUSED_SCHEMES } from "./scheme.js";
import {
  type HelperBuild,
  type HelperState,
  helperBuildCapError,
  helperBuildFailedError,
  helperSilentError,
  type Sim,
  type SimDevice,
  simctlSlowError,
  validateCoordinate,
  validateDigits,
  validateExpected,
  validateLength,
  xcodeMissingError,
} from "./types.js";

// The one module that starts `xcrun` or `xcodebuild` and opens a connection to the helper. Every call is a program and
// a list of arguments with no host shell, and every call has a timeout that kills it. The argument lists are the ones
// `tests/support/ios-allowlist.ts` allows; the tests check each call against that list. The app's identifier is held
// here, so no caller can pass one to an operation that would act on another app.

/** The first `simctl` call of a run: a cold Simulator can take minutes to answer. */
export const FIRST_CALL_MS = 240_000;
/** The timeout of every other call. */
export const CALL_MS = 30_000;
/**
 * How long the helper may take to answer its first health check after it starts. The first answer of a recorded run
 * took 67.5 seconds on a freshly started Simulator, so the cap leaves room for a slow first start.
 */
export const START_CAP_MS = 180_000;
/** How long the helper may take to exit after it is asked to shut down, before it is killed. */
export const STOP_GRACE_MS = 10_000;

const XCRUN = "xcrun";
const XCODEBUILD = "xcodebuild";
/**
 * The helper's test runner: the one application the sink ever uninstalls. Xcode installs the runner under this
 * identifier, not under the identifier of the helper's own application.
 */
const HELPER_BUNDLE = "dev.meyar.helper.xctrunner";
/** The prefix of the private folder that one screenshot is written into, and removed from, in the system's temp folder. */
const SHOT_FOLDER_PREFIX = "meyar-shot-";

/** The prefix of the private folder that one helper start writes its result bundle into, in the system's temp folder. */
const RESULT_FOLDER_PREFIX = "meyar-helper-";
const HEALTH_POLL_MS = 250;
/** After the app is started for a link, the helper is asked every half second, up to ten seconds, whether it runs. */
const RUNNING_POLL_MS = 500;
const RUNNING_LOOKS = 20;
/**
 * How long a call that the helper answered `busy` is tried again: the helper still has an earlier call unfinished, which
 * is what an app that has just been started does to the first calls on a slow machine (on a GitHub runner 34 of 77 cases
 * lost their first step to it). 30 looks of half a second for a read.
 */
const BUSY_POLL_MS = 500;
const BUSY_LOOKS = 30;
/**
 * How long opening a link, the first step of every journey, keeps asking a busy helper: 40 seconds from the start of the
 * open, for all its calls together. On a GitHub runner the helper stayed busy for 20 to 30 seconds at the start of a case,
 * and a journey lost its first step to 15 (runs 49541068401 and 49625276710). `busy` says the call did not start, so
 * asking again opens nothing twice. No call of the open starts after these 40 seconds, well inside the step's own limit
 * (a minute, IOS_STEP_LIMIT_MS): a step given up as failed cannot send its link into the next journey.
 */
const OPEN_BUSY_MS = 40_000;
/**
 * The debug launch arguments of research 12. They take effect only when the app starts, so a run that finds the app
 * already running gets the fallback (session.ts).
 */
export const DEBUG_LAUNCH_ARGUMENTS: readonly string[] = [
  "-FIRAnalyticsDebugEnabled",
  "-FIRDebugEnabled",
  "-FIRAnalyticsVerboseLoggingEnabled",
];
/** The two debug user defaults of the fallback (research 12). Each is written as a boolean `YES` in the app's domain. */
export const DEBUG_DEFAULT_KEYS: readonly string[] = [
  "/google/firebase/debug_mode",
  "/google/measurement/debug_mode",
];
/** A debug argument: a dash and a name, nothing else, so no value reaches `simctl` that the sink did not write. */
const DEBUG_ARGUMENT_PATTERN = /^-[A-Za-z][A-Za-z0-9]{0,99}$/u;
/**
 * The executable name the log predicate names. It goes into a predicate between double quotes, so only letters, digits,
 * space, `.`, `-` and `_` are kept, up to 100 characters (the allowlist, tests/support/ios-allowlist.ts, checks the same).
 */
const EXECUTABLE_PATTERN = /^[A-Za-z0-9 ._-]{1,100}$/u;
/** The longest line of `log stream` the sink keeps. A longer one is dropped whole and the stream goes on. */
const LOG_LINE_CAP_BYTES = 1024 * 1024;
const FIREBASE_LOG_PREDICATE =
  'subsystem == "com.google.firebase" AND category == "[FirebaseAnalytics]"';
const LOG_CAP_BYTES = 200 * 1024;
const OUTPUT_CAP_BYTES = 64 * 1024;
const SWIPE_MS = 300;
const PNG_SIGNATURE: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const BUNDLE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9-]*(?:\.[A-Za-z0-9-]+)+$/u;
const SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*$/u;
// biome-ignore lint/suspicious/noControlCharactersInRegex: the link must refuse control characters, that is the point
const DEEP_LINK_PATTERN = /^[a-z][a-z0-9+.-]*:\/\/[^\s\u0000-\u001f]{1,280}$/u;

const MESSAGES = {
  udid: "The Simulator identifier is not a UUID.",
  app: "The configured app is not a bundle identifier.",
  scheme: "A declared URL scheme must be a lower-case scheme name.",
  otherApp:
    "Only the configured app is asked about; the bundle identifier is not the configured one.",
  link: "The link is refused: its scheme is not a declared one, or it is never opened.",
  point: "A point is not a finite number of points from 0 to 20000.",
  expect: "The element a tap names is missing or too long.",
  digits: "The text is not 1 to 20 digits or plus signs.",
  length: "The length is not a whole number from 0 to 200.",
  debugArguments: "A debug launch argument is not a dash and a name.",
  executable: "The app's executable name is not a plain name.",
  defaults: "The app's debug defaults could not be written.",
  stoppedWhileStarting: "The helper was stopped while it started.",
  notRunning: "The helper is not running.",
  alreadyRunning: "The helper is already running.",
  xcrunMissing: "xcrun could not be started. Install Xcode and select it with xcode-select.",
  xcodebuildMissing:
    "xcodebuild could not be started. Install Xcode and select it with xcode-select.",
  unreadable: "The Simulator did not give a reading.",
  shotFailed: "The Simulator could not take a screenshot.",
  notPng: "The screenshot is not a PNG.",
} as const;

/** The outcome of one program: what it printed and how it ended. */
export interface RunResult {
  readonly code: number | null;
  readonly stdout: Uint8Array;
  readonly stderr: string;
  readonly timedOut: boolean;
  /** The program could not be started (for example ENOENT). */
  readonly missing: boolean;
}

/** Starts one program with an argument list and waits for it. The tests pass a recording stand-in. */
export type Runner = (
  file: string,
  args: readonly string[],
  options: { timeoutMs: number },
) => Promise<RunResult>;

/** The long-running helper process. Its output is the last 64 KB of what it printed. */
export interface StartedProcess {
  readonly exited: Promise<number | null>;
  readonly output: () => string;
  kill(): void;
}

/** What a started process gets besides the environment of Meyar's own process. */
export interface StartOptions {
  /** Variables added to the environment of the process. The run's port and token travel here, never in an argument. */
  readonly env: Readonly<Record<string, string>>;
}

/** Starts a long-running program. The tests pass a recording stand-in. */
export type Starter = (
  file: string,
  args: readonly string[],
  options: StartOptions,
) => StartedProcess;

export interface SimOptions {
  /** A booted Simulator. Refused unless it has the form of a Simulator identifier. */
  readonly udid: string;
  /** The configured app's bundle identifier. Every operation that names an app uses this one. */
  readonly app: string;
  /** The declared URL schemes, in lower case. */
  readonly urlSchemes: readonly string[];
  /** The `.xcodeproj` of the helper. */
  readonly helperProject: string;
  /** The helper's version, part of the cache key. */
  readonly helperVersion: string;
  /** The folder of the build cache. Defaults to what `cacheFolder` gives for this helper and Xcode version. */
  readonly cacheParent?: string;
  readonly run?: Runner;
  readonly start?: Starter;
  readonly connect?: (connection: HelperConnection) => HelperClient;
  readonly freePort?: () => Promise<number>;
  readonly random?: (bytes: number) => Uint8Array;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
  /** The timeout of every call after the first `simctl` call. Defaults to `CALL_MS`. */
  readonly callTimeoutMs?: number;
  /**
   * Added to every launch of the app. A run with a tracking plan passes `DEBUG_LAUNCH_ARGUMENTS` (research 12); any other
   * run passes nothing, so the app starts as it always does.
   */
  readonly debugArguments?: readonly string[];
}

/** A long-running `log stream`: its end is asked for once, and its exit is awaited. */
export interface LogStream {
  readonly exited: Promise<number | null>;
  stop(): void;
}

/** Starts `xcrun` with an argument list and calls `onLine` for each line it prints, until the stream is stopped. */
export type LogStarter = (
  file: string,
  args: readonly string[],
  onLine: (line: string) => void,
) => LogStream;

/**
 * The debug log's calls the sink makes beyond the `Sim` operations: the app's executable name, the log stream, and the
 * two debug user defaults of the fallback (research 12). The session (session.ts) is their one caller. They are not
 * operations of `Sim`: the surface's interface is unchanged, and only a run with a tracking plan is given them.
 */
export interface DebugLogSink {
  /** The app's executable name from its install record, or null when none can be read. */
  executableName(): Promise<string | null>;
  /** Starts `log stream` for the app's process and the Firebase analytics category. Each line goes to `onLine`. */
  startLogStream(executable: string, onLine: (line: string) => void): LogStream;
  /** Writes the two debug user defaults of the app. A failure is thrown; the keys written so far are still deleted. */
  writeDebugDefaults(): Promise<void>;
  /** Deletes the debug user defaults written by `writeDebugDefaults`. Best effort, and a no-op when none were written. */
  deleteDebugDefaults(): Promise<void>;
}

interface Session {
  readonly cache: string;
  readonly build: HelperBuild;
}

interface Running {
  readonly proc: StartedProcess;
  readonly client: HelperClient;
  /** The private folder of the helper's result bundle; removed when the helper stops. */
  readonly resultFolder: string;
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

/** The real starter: the program with no host shell, its standard input closed, and its output kept as a short tail. */
const defaultStarter: Starter = (file, args, options) => {
  let child: ChildProcess;
  try {
    child = spawn(file, [...args], {
      shell: false,
      windowsHide: true,
      env: { ...process.env, ...options.env },
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    return { exited: Promise.resolve(null), output: () => "", kill: () => undefined };
  }
  let tail = Buffer.alloc(0);
  const keep = (chunk: Buffer): void => {
    tail = Buffer.concat([tail, chunk]);
    if (tail.length > OUTPUT_CAP_BYTES) tail = tail.subarray(tail.length - OUTPUT_CAP_BYTES);
  };
  child.stdout?.on("data", keep);
  child.stderr?.on("data", keep);
  const exited = new Promise<number | null>((resolve) => {
    child.on("error", () => resolve(null));
    child.on("close", (code: number | null) => resolve(code));
  });
  return {
    exited,
    output: () => tail.toString("utf8"),
    kill: () => {
      child.kill("SIGKILL");
    },
  };
};

/**
 * The real log starter: the program with no host shell, its output read line by line as text. A line over the cap is
 * dropped whole, and the lines after it are read again from the next newline.
 */
const defaultLogStarter: LogStarter = (file, args, onLine) => {
  let child: ChildProcess;
  try {
    child = spawn(file, [...args], {
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    return { exited: Promise.resolve(null), stop: () => undefined };
  }
  let pending = "";
  let skipping = false;
  child.stdout?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => {
    let rest = chunk;
    for (;;) {
      const cut = rest.indexOf("\n");
      if (cut < 0) {
        if (!skipping) {
          pending += rest;
          if (Buffer.byteLength(pending, "utf8") > LOG_LINE_CAP_BYTES) {
            pending = "";
            skipping = true;
          }
        }
        return;
      }
      if (!skipping) {
        const line = pending + rest.slice(0, cut);
        pending = "";
        try {
          onLine(line);
        } catch {
          // A line that cannot be read is dropped; the stream goes on.
        }
      }
      skipping = false;
      pending = "";
      rest = rest.slice(cut + 1);
    }
  });
  // `log stream` never ends by itself; stderr is not read, and a full pipe would only slow it, so it is drained.
  child.stderr?.resume();
  const exited = new Promise<number | null>((resolve) => {
    child.on("error", () => resolve(null));
    child.on("close", (code: number | null) => resolve(code));
  });
  return {
    exited,
    stop: () => {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    },
  };
};

/** The executable name in an `simctl appinfo` answer (a plist, legacy or XML form), or null. */
function executableOf(text: string): string | null {
  // The old-style list `simctl appinfo` prints quotes a value only when it needs them: a plain name is bare
  // (`CFBundleExecutable = DemoStore;`, recorded under both Xcode versions). T051: the quoted form alone read no name.
  const legacy = /"?CFBundleExecutable"?\s*=\s*(?:"([^"]*)"|([^\s";]+))\s*;/u.exec(text);
  const xml = /<key>CFBundleExecutable<\/key>\s*<string>([^<]*)<\/string>/u.exec(text);
  const name = (legacy?.[1] ?? legacy?.[2] ?? xml?.[1] ?? "").trim();
  return name === "" ? null : name;
}

/** A loopback port that is free now: listen on port 0, read the port, close. */
function defaultFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen({ host: "127.0.0.1", port: 0 }, () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

/** A timer that does not keep the process alive by itself: the child process does that while it runs. */
function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms).unref();
  });
}

function text(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("utf8");
}

function startsWithPng(bytes: Uint8Array): boolean {
  return PNG_SIGNATURE.every((byte, index) => bytes[index] === byte);
}

function isBundleId(value: string): boolean {
  return BUNDLE_ID_PATTERN.test(value) && value.length <= 200;
}

/** A program's answer that must be a success; any other exit is refused with the message. */
function succeeded(result: RunResult, message: string): RunResult {
  if (result.code !== 0) throw new Error(message);
  return result;
}

/** The `.xctestrun` files in a products folder, sorted. An empty list when the folder does not exist. */
function xctestrunsIn(folder: string): string[] {
  if (!fs.existsSync(folder)) return [];
  return fs
    .readdirSync(folder)
    .filter((name) => name.endsWith(".xctestrun"))
    .map((name) => path.join(folder, name))
    .sort();
}

/** Writes the tail of a build's output to the log, cut to the last 200 KB. */
function writeBuildLog(logPath: string, result: RunResult): void {
  const all = Buffer.concat([Buffer.from(result.stdout), Buffer.from(result.stderr, "utf8")]);
  const tail = all.subarray(Math.max(0, all.length - LOG_CAP_BYTES));
  fs.writeFileSync(logPath, tail, { mode: 0o600 });
}

/** How many logs of a silent start are kept; the sixth is overwritten, so the first five failures of a long run survive. */
const RUN_LOGS_KEPT = 6;

/**
 * Writes the helper's output to its log with the run's token replaced, so the log never carries the token. The file is
 * `helper-run.log` for the first silent start of a cache folder and `helper-run-2.log`, `-3.log` ... for the next ones, so
 * the first failure is not lost under the last.
 */
function writeRunLog(cache: string, output: string, token: string): string {
  fs.mkdirSync(cache, { recursive: true });
  let logPath = path.join(cache, "helper-run.log");
  for (let n = 2; n <= RUN_LOGS_KEPT && fs.existsSync(logPath); n += 1) {
    logPath = path.join(cache, `helper-run-${n}.log`);
  }
  fs.writeFileSync(logPath, output.split(token).join("<token>"), { mode: 0o600 });
  return logPath;
}

/** True when the link has the form of a deep link and its scheme is declared and not refused. */
function linkAllowed(url: string, declared: ReadonlySet<string>): boolean {
  if (!DEEP_LINK_PATTERN.test(url)) return false;
  const scheme = url.slice(0, url.indexOf(":"));
  return !REFUSED_SCHEMES.includes(scheme) && declared.has(scheme);
}

/** Builds the sink for one booted Simulator and one helper. Nothing starts until an operation is called. */
export function createSim(options: SimOptions): Sim {
  if (!isSimulatorIdentifier(options.udid)) throw new Error(MESSAGES.udid);
  if (!isBundleId(options.app)) throw new Error(MESSAGES.app);
  if (!options.urlSchemes.every((scheme) => SCHEME_PATTERN.test(scheme))) {
    throw new Error(MESSAGES.scheme);
  }
  const debugArguments: readonly string[] = options.debugArguments ?? [];
  if (!debugArguments.every((argument) => DEBUG_ARGUMENT_PATTERN.test(argument))) {
    throw new Error(MESSAGES.debugArguments);
  }
  const { udid, app, helperVersion } = options;
  const declared: ReadonlySet<string> = new Set(options.urlSchemes);
  const run = options.run ?? defaultRunner;
  const start = options.start ?? defaultStarter;
  const connect = options.connect ?? createHelperClient;
  const freePort = options.freePort ?? defaultFreePort;
  const random = options.random ?? randomBytes;
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const callMs = options.callTimeoutMs ?? CALL_MS;

  let firstSimctlPending = true;
  let firstVersionPending = true;
  let session: Session | undefined;
  let running: Running | undefined;
  /** The helper being started: a stop that comes before it answers (a signal) ends it too. */
  let starting: { readonly proc: StartedProcess; readonly resultFolder: string } | undefined;
  let bounds: ScreenBounds | undefined;
  let shots = 0;

  // -------------------------------------------------------------------------------------------------------------------
  // Programs

  /** One `xcrun simctl` call. The first one of the run gets the long timeout; a timeout is reported as slow. */
  async function simctl(args: readonly string[]): Promise<RunResult> {
    const limit = firstSimctlPending ? FIRST_CALL_MS : callMs;
    firstSimctlPending = false;
    const result = await run(XCRUN, ["simctl", ...args], { timeoutMs: limit });
    if (result.missing) throw new Error(MESSAGES.xcrunMissing);
    if (result.timedOut) throw simctlSlowError();
    return result;
  }

  /**
   * `xcodebuild -version`, or undefined when the program is missing or did not finish in time. The first call of a run gets
   * the long limit, as the first `simctl` call does: right after the Simulator was restarted on a GitHub runner it took more
   * than 30 s, and the run said Xcode was not found.
   */
  async function versionOutput(): Promise<RunResult | undefined> {
    const limit = firstVersionPending ? FIRST_CALL_MS : callMs;
    firstVersionPending = false;
    const result = await run(XCODEBUILD, ["-version"], { timeoutMs: limit });
    return result.missing || result.timedOut ? undefined : result;
  }

  async function readTools(): Promise<{ xcode: string; build: string } | null> {
    const result = await versionOutput();
    if (result === undefined || result.code !== 0) return null;
    const output = text(result.stdout);
    const xcode = /^Xcode\s+(\S+)/mu.exec(output)?.[1];
    const build = /^Build version\s+(\S+)/mu.exec(output)?.[1];
    return xcode === undefined || build === undefined ? null : { xcode, build };
  }

  async function readLicence(): Promise<boolean | null> {
    const result = await versionOutput();
    if (result === undefined) return null;
    if (result.code === 0) return true;
    const output = (text(result.stdout) + result.stderr).toLowerCase();
    return output.includes("license") ? false : null;
  }

  // -------------------------------------------------------------------------------------------------------------------
  // The build

  /** Compiles the helper into the cache, or reports a failed build with the path of its log. */
  async function compile(cache: string): Promise<Session> {
    const derived = path.join(cache, "derived");
    const argv = buildArgs({ project: options.helperProject, derivedData: derived });
    fs.mkdirSync(cache, { recursive: true });
    const result = await run(XCODEBUILD, argv, { timeoutMs: BUILD_CAP_MS });
    if (result.missing) throw new Error(MESSAGES.xcodebuildMissing);
    if (result.timedOut) throw helperBuildCapError();
    const logPath = buildLogPath(cache);
    const built = xctestrunsIn(path.join(derived, "Build", "Products"));
    const [only] = built;
    if (result.code !== 0 || built.length !== 1 || only === undefined) {
      writeBuildLog(logPath, result);
      throw helperBuildFailedError(logPath);
    }
    return { cache, build: { cached: false, xctestrun: only } };
  }

  /** The cached build when one exists, else a new build. */
  async function buildSession(): Promise<Session> {
    const tools = await readTools();
    if (tools === null) throw xcodeMissingError();
    const cache = options.cacheParent ?? cacheFolder(process.env, helperVersion, tools.xcode);
    const found = xctestrunsIn(path.join(cache, "derived", "Build", "Products"));
    const [only] = found;
    if (found.length === 1 && only !== undefined) {
      return { cache, build: { cached: true, xctestrun: only } };
    }
    return compile(cache);
  }

  async function buildAndRemember(): Promise<Session> {
    session = await buildSession();
    return session;
  }

  // -------------------------------------------------------------------------------------------------------------------
  // The helper's process

  /** Polls the health check until the helper answers, the process exits, or the start cap passes. */
  async function isAnswering(client: HelperClient, proc: StartedProcess): Promise<boolean> {
    let exited = false;
    void proc.exited.then(() => {
      exited = true;
    });
    const deadline = now() + START_CAP_MS;
    while (!exited) {
      const answered = await client.health().then(
        () => true,
        () => false,
      );
      if (answered) return true;
      if (now() >= deadline) return false;
      await sleep(HEALTH_POLL_MS);
    }
    return false;
  }

  /** Removes the helper from the Simulator. Its failure is ignored: the helper may already be gone. */
  async function uninstall(): Promise<void> {
    try {
      await simctl(["uninstall", udid, HELPER_BUNDLE]);
    } catch {
      // Nothing to do: a helper that is not installed is the goal.
    }
  }

  /**
   * Starts the helper with the one `xcodebuild` call of the start. The port, the token, the app's identifier and its
   * declared schemes go to that process as `TEST_RUNNER_MEYAR_*` variables: Xcode hands them to the runner with the prefix removed. They are in
   * no argument and in no file.
   */
  async function helperStart(): Promise<void> {
    if (running !== undefined) throw new Error(MESSAGES.alreadyRunning);
    const built = session ?? (await buildAndRemember());
    const token = newToken(random);
    let proc: StartedProcess | undefined;
    // Xcode's own log of the run is in the result bundle, and it names the digits typed: it goes into a folder of
    // ours that is removed when the helper stops, never into derived data.
    const resultFolder = fs.mkdtempSync(path.join(os.tmpdir(), RESULT_FOLDER_PREFIX));
    try {
      const port = await freePort();
      const env = {
        TEST_RUNNER_MEYAR_PORT: String(port),
        TEST_RUNNER_MEYAR_TOKEN: token,
        TEST_RUNNER_MEYAR_APP: app,
        TEST_RUNNER_MEYAR_SCHEMES: [...declared].join(","),
      };
      const resultBundle = path.join(resultFolder, "helper.xcresult");
      proc = start(
        XCODEBUILD,
        startArgs({ xctestrun: built.build.xctestrun, udid, resultBundle }),
        { env },
      );
      starting = { proc, resultFolder };
      const client = connect({ port, token });
      const answering = await isAnswering(client, proc);
      // `helperStop` came while it started: it has ended the process and removed the folder, and nothing is kept.
      if (starting?.proc !== proc) throw new Error(MESSAGES.stoppedWhileStarting);
      starting = undefined;
      if (answering) {
        running = { proc, client, resultFolder };
        return;
      }
    } catch (error) {
      starting = undefined;
      await discard(proc);
      removeFolder(resultFolder);
      throw error;
    }
    const logPath = writeRunLog(built.cache, proc?.output() ?? "", token);
    await discard(proc);
    removeFolder(resultFolder);
    throw helperSilentError(START_CAP_MS / 1000, logPath);
  }

  /** Removes a private folder of the sink's; a folder already gone is not an error. */
  function removeFolder(folder: string): void {
    fs.rmSync(folder, { recursive: true, force: true });
  }

  /** Kills a process that did not start properly and removes the helper. */
  async function discard(proc: StartedProcess | undefined): Promise<void> {
    proc?.kill();
    if (proc !== undefined) await uninstall();
  }

  async function helperStop(): Promise<void> {
    const current = running;
    const beginning = starting;
    running = undefined;
    starting = undefined;
    bounds = undefined;
    if (beginning !== undefined) {
      beginning.proc.kill();
      await uninstall();
      removeFolder(beginning.resultFolder);
    }
    if (current === undefined) return;
    await current.client.shutdown().catch(() => undefined);
    const exitedInTime = await Promise.race([
      current.proc.exited.then(() => true),
      sleep(STOP_GRACE_MS).then(() => false),
    ]);
    if (!exitedInTime) current.proc.kill();
    await uninstall();
    removeFolder(current.resultFolder);
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Through the helper

  function helper(): HelperClient {
    if (running === undefined) throw new Error(MESSAGES.notRunning);
    return running.client;
  }

  async function launch(): Promise<"ok" | "failed"> {
    const result = await simctl(["launch", udid, app, ...debugArguments]);
    return result.code === 0 ? "ok" : "failed";
  }

  async function readState(): Promise<HelperState> {
    const answer = await helper().state();
    bounds = { width: answer.screen.width, height: answer.screen.height };
    return answer;
  }

  /**
   * Runs a helper call again while the helper answers `busy`: an earlier call was unfinished, so this one did not start.
   * `late` means it did start and ran past its deadline; it is asked again only when it is a read (`again`), never a
   * link, which would open twice. Any other answer is passed on. It asks again BUSY_LOOKS times, or, given `until`, while
   * the next try would still start before that moment: no call starts after it.
   */
  async function whenFree<T>(
    call: () => Promise<T>,
    again: "busy" | "busy-or-late",
    until?: number,
  ): Promise<T> {
    for (let look = 0; ; look += 1) {
      try {
        return await call();
      } catch (error) {
        const reason =
          error instanceof HelperError && error.code === "refused" ? error.reason : undefined;
        const busy = reason === "busy" || (again === "busy-or-late" && reason === "late");
        const spent = until === undefined ? look >= BUSY_LOOKS : now() + BUSY_POLL_MS >= until;
        if (!busy || spent) throw error;
        debugLog("the helper is busy, the call is tried again");
        await sleep(BUSY_POLL_MS);
      }
    }
  }

  /** The screen size of the last state reading; one is taken first when there is none yet. */
  async function screenBounds(): Promise<ScreenBounds> {
    if (bounds === undefined) await readState();
    if (bounds === undefined) throw new Error(MESSAGES.unreadable);
    return bounds;
  }

  // -------------------------------------------------------------------------------------------------------------------
  // The operations

  return {
    async devices(): Promise<SimDevice[]> {
      const result = succeeded(await simctl(["list", "devices", "-j"]), MESSAGES.unreadable);
      return parseSimctlDevices(text(result.stdout));
    },

    toolsVersion: readTools,

    licenceAccepted: readLicence,

    async appInfo(bundleId) {
      if (bundleId !== app) throw new Error(MESSAGES.otherApp);
      const result = await simctl(["appinfo", udid, bundleId]);
      if (result.code !== 0) return { installed: false, version: null, build: null };
      return parseAppInfo(text(result.stdout), bundleId);
    },

    async contentSize() {
      const result = succeeded(await simctl(["ui", udid, "content_size"]), MESSAGES.unreadable);
      return parseContentSize(text(result.stdout));
    },

    async appearance() {
      const result = succeeded(await simctl(["ui", udid, "appearance"]), MESSAGES.unreadable);
      return parseAppearance(text(result.stdout));
    },

    async languages() {
      const command = ["spawn", udid, "defaults", "read", "NSGlobalDomain", "AppleLanguages"];
      const result = succeeded(await simctl(command), MESSAGES.unreadable);
      const first = parseAppleLanguages(text(result.stdout));
      return first === null ? null : [first];
    },

    async openLink(url) {
      if (!linkAllowed(url, declared)) throw new Error(MESSAGES.link);
      // Not `simctl openurl`: for a custom scheme iOS asks «Open in "<app>"?» and nothing may answer it. The helper opens
      // the link through the system, which raises no question. It does so for an app that runs: `simctl openurl` used to
      // start a stopped one, so the sink starts it first, as `simctl launch` does (the way the question was never raised).
      const target = helper();
      // One budget for every call of the open: none starts after it (OPEN_BUSY_MS).
      const until = now() + OPEN_BUSY_MS;
      if ((await whenFree(readState, "busy-or-late", until)).app === "notRunning") {
        if (now() >= until || (await launch()) !== "ok") {
          debugLog("openLink: the app could not be started");
          return "failed";
        }
        for (let look = 0; look < RUNNING_LOOKS && now() < until; look += 1) {
          if ((await whenFree(readState, "busy-or-late", until)).app !== "notRunning") break;
          await sleep(RUNNING_POLL_MS);
        }
      }
      if (now() >= until) {
        debugLog("openLink: the helper stayed busy, and the link is not sent");
        return "failed";
      }
      try {
        await whenFree(() => target.openLink(url), "busy", until);
        return "opened";
      } catch (error) {
        if (error instanceof HelperError && error.code === "refused") {
          debugLog("openLink: the helper refused the link", error);
          return "failed";
        }
        throw error;
      }
    },

    async launchApp() {
      return launch();
    },

    async stopApp() {
      // A non-zero exit is not an error here: the app may not be running.
      await simctl(["terminate", udid, app]);
    },

    async screenshot() {
      // `simctl io ... screenshot` writes to a file and prints nothing when the path is `-`: it wrote a file named `-`
      // in the working folder. So the picture goes into a private folder, is read back, and the folder is removed.
      const folder = fs.mkdtempSync(path.join(os.tmpdir(), SHOT_FOLDER_PREFIX));
      fs.chmodSync(folder, 0o700);
      shots += 1;
      const file = path.join(folder, `shot-${shots}.png`);
      try {
        succeeded(
          await simctl(["io", udid, "screenshot", "--type=png", file]),
          MESSAGES.shotFailed,
        );
        if (!fs.existsSync(file)) throw new Error(MESSAGES.shotFailed);
        const picture = new Uint8Array(fs.readFileSync(file));
        if (!startsWithPng(picture)) throw new Error(MESSAGES.notPng);
        return picture;
      } finally {
        fs.rmSync(folder, { recursive: true, force: true });
      }
    },

    async helperBuild() {
      session = await buildSession();
      return session.build;
    },

    helperStart,

    helperStop,

    // A read changes nothing, so a read the helper answers `busy` or `late` is asked again (a GitHub runner took more than
    // the helper's deadline for the first snapshot after the app started: record-9, run 47972927029).
    async state() {
      return whenFree(readState, "busy-or-late");
    },

    async snapshot() {
      return whenFree(() => helper().snapshot(), "busy-or-late");
    },

    async tap(x, y, expect) {
      const target = helper();
      if (!validateCoordinate(x) || !validateCoordinate(y)) throw new Error(MESSAGES.point);
      const named = validateExpected(expect);
      if (named === null) throw new Error(MESSAGES.expect);
      return target.tap(await screenBounds(), x, y, named);
    },

    async typeDigits(input) {
      const target = helper();
      if (!validateDigits(input)) throw new Error(MESSAGES.digits);
      return target.typeDigits(input);
    },

    async clearField(length) {
      const target = helper();
      if (!validateLength(length)) throw new Error(MESSAGES.length);
      return target.clearField(length);
    },

    async leaveField(x, y, expect) {
      const target = helper();
      if (!validateCoordinate(x) || !validateCoordinate(y)) throw new Error(MESSAGES.point);
      const named = validateExpected(expect);
      if (named === null) throw new Error(MESSAGES.expect);
      return target.leaveField(await screenBounds(), x, y, named);
    },

    async swipe(x1, y1, x2, y2) {
      const target = helper();
      if (![x1, y1, x2, y2].every((value) => validateCoordinate(value))) {
        throw new Error(MESSAGES.point);
      }
      return target.swipe(await screenBounds(), x1, y1, x2, y2, SWIPE_MS);
    },

    async activate() {
      return helper().activate();
    },
  };
}

/** What the debug-log sink is built from: the Simulator, the app, and the two programs it starts (tests pass stand-ins). */
export interface DebugLogSinkOptions {
  /** A booted Simulator. Refused unless it has the form of a Simulator identifier. */
  readonly udid: string;
  /** The configured app's bundle identifier. The debug defaults and the log predicate are for this app only. */
  readonly app: string;
  readonly run?: Runner;
  readonly startLog?: LogStarter;
}

/**
 * The debug-log calls of one app in one Simulator (research 12). Kept apart from `createSim`, so the `Sim` the surface
 * uses keeps exactly its operations. Nothing runs until a call is made.
 */
export function createDebugLogSink(options: DebugLogSinkOptions): DebugLogSink {
  if (!isSimulatorIdentifier(options.udid)) throw new Error(MESSAGES.udid);
  if (!isBundleId(options.app)) throw new Error(MESSAGES.app);
  const { udid, app } = options;
  const run = options.run ?? defaultRunner;
  const startLog = options.startLog ?? defaultLogStarter;
  /** True once the fallback began to write the debug defaults: a delete then removes what was written, even part of it. */
  let defaultsWritten = false;

  /** One `simctl spawn` of `defaults`, with the usual timeout. A program that cannot start gives a missing result. */
  function defaultsCall(args: readonly string[]): Promise<RunResult> {
    return run(XCRUN, ["simctl", "spawn", udid, "defaults", ...args], { timeoutMs: CALL_MS });
  }

  return {
    async executableName() {
      const result = await run(XCRUN, ["simctl", "appinfo", udid, app], { timeoutMs: CALL_MS });
      if (result.missing || result.timedOut || result.code !== 0) return null;
      const name = executableOf(text(result.stdout));
      return name !== null && EXECUTABLE_PATTERN.test(name) ? name : null;
    },

    startLogStream(executable, onLine) {
      if (!EXECUTABLE_PATTERN.test(executable)) throw new Error(MESSAGES.executable);
      const predicate = `${FIREBASE_LOG_PREDICATE} AND process == "${executable}"`;
      const args = [
        "simctl",
        "spawn",
        udid,
        "log",
        "stream",
        "--level",
        "debug",
        "--style",
        "ndjson",
        "--predicate",
        predicate,
      ];
      return startLog(XCRUN, args, onLine);
    },

    async writeDebugDefaults() {
      defaultsWritten = true;
      for (const key of DEBUG_DEFAULT_KEYS) {
        succeeded(await defaultsCall(["write", app, key, "-bool", "YES"]), MESSAGES.defaults);
      }
    },

    async deleteDebugDefaults() {
      if (!defaultsWritten) return;
      defaultsWritten = false;
      // A key that is already gone makes `defaults delete` exit non-zero; the others are still removed.
      for (const key of DEBUG_DEFAULT_KEYS) {
        await defaultsCall(["delete", app, key]);
      }
    },
  };
}
