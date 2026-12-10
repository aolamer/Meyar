// The pure pieces of the iOS spike recorder (research section 16, facts F1 to F17). Node 22 built-ins only.
// Everything here runs without a Simulator, so the unit test can import it; record.mjs is the sequence of
// checks that uses it. Nothing in this file reads or writes a secret.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { performance } from "node:perf_hooks";

export const DEMO_APP_ID = "dev.meyar.demo.store";
export const RUNNER_IDS = Object.freeze(["dev.meyar.helper", "dev.meyar.helper.xctrunner"]);

// The seventeen facts, in the order the recorder runs them. Each one's folder is `<NN>-<name>`.
export const CHECKS = Object.freeze([
  { id: "F1", name: "simctl-help" },
  { id: "F2", name: "devices-and-bootstatus" },
  { id: "F3", name: "screenshot" },
  { id: "F4", name: "loopback-reach" },
  { id: "F5", name: "runner-start-and-relaunch" },
  { id: "F6", name: "app-version" },
  { id: "F7", name: "swiftui-container-frame" },
  { id: "F8", name: "label-and-value-rtl" },
  { id: "F9", name: "apple-pay-sheet" },
  { id: "F10", name: "system-links" },
  { id: "F11", name: "alert-app-state" },
  { id: "F12", name: "leave-field" },
  { id: "F13", name: "snapshot-depth-and-time" },
  { id: "F14", name: "readings" },
  { id: "F15", name: "request-timing" },
  { id: "F16", name: "runner-identifier-and-removal" },
  { id: "F17", name: "device-types-and-points" },
  { id: "F18", name: "sheet-process-probe" },
  { id: "F19", name: "permission-alert-wait" },
  { id: "F20", name: "keyboard-leave" },
  { id: "F21", name: "app-leave-buttons" },
]);

// The three device types of research section 8 (F17), named as `simctl list devicetypes` prints them.
export const DEVICE_TYPE_NAMES = Object.freeze([
  "iPhone SE (3rd generation)",
  "iPhone 17",
  "iPad (11-inch) (A16)",
]);

const SAFE_NAME = /^[A-Za-z0-9._-]+$/;
const UDID = /^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/;
const SECRET_KEY = /TOKEN|SECRET|PASSWORD/i;

// A folder or file name the recorder writes: letters, digits, `.`, `_` and `-`, never a leading dot, so
// Windows can check the output out.
export function assertSafeName(name) {
  if (typeof name !== "string" || !SAFE_NAME.test(name) || name.startsWith(".")) {
    throw new Error(`unsafe name: ${JSON.stringify(name)}`);
  }
  return name;
}

// `checkFolderName(1, "simctl-help")` is "01-simctl-help".
export function checkFolderName(index, name) {
  if (!Number.isInteger(index) || index < 1 || index > 99) {
    throw new RangeError(`check number out of range: ${index}`);
  }
  return assertSafeName(`${String(index).padStart(2, "0")}-${name}`);
}

export function checkNumber(id) {
  const match = /^F([1-9][0-9]?)$/.exec(String(id));
  if (!match) throw new Error(`not a check id: ${id}`);
  return Number(match[1]);
}

export function folderForCheck(id) {
  const check = CHECKS.find((c) => c.id === id);
  if (!check) throw new Error(`unknown check: ${id}`);
  return checkFolderName(checkNumber(id), check.name);
}

// Replaces every copy of each secret with a fixed marker. Empty secrets are ignored.
export function redact(text, secrets = []) {
  let out = String(text);
  for (const secret of secrets) {
    if (secret) out = out.split(secret).join("<redacted>");
  }
  return out;
}

export function quoteArg(value) {
  const text = String(value);
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(text)) return text;
  return `'${text.replaceAll("'", "'\\''")}'`;
}

// The text of command.txt for one process: the environment variables it was given (a secret's value is
// never shown) and then the program and its arguments, one line.
export function commandText({ file, args = [], env = {}, secrets = [] }) {
  const lines = Object.keys(env)
    .sort()
    .map((key) => `${key}=${SECRET_KEY.test(key) ? "<redacted>" : quoteArg(env[key])}`);
  lines.push([file, ...args].map(quoteArg).join(" "));
  return redact(`${lines.join("\n")}\n`, secrets).trimEnd();
}

// 128 random bits, hex, new for each run.
export function newToken(bytes = 16) {
  return randomBytes(bytes).toString("hex");
}

export function checkEntry({ id, name, ok, ms, folder, error }) {
  const entry = { id, name, ok: ok === true, ms: Math.round(ms ?? 0), folder };
  if (error !== undefined && error !== null) entry.error = String(error);
  return entry;
}

export function buildSummary({
  xcodeVersion = null,
  iosRuntime = null,
  deviceName = null,
  udid = null,
  checks = [],
  f15 = {},
}) {
  return {
    xcodeVersion,
    iosRuntime,
    deviceName,
    udid,
    checks: checks.map(checkEntry),
    f15: {
      simctlCalls: f15.simctlCalls ?? [],
      helperRequests: f15.helperRequests ?? [],
    },
  };
}

// The command-line options. `--list` needs no other option.
export function parseArgs(argv) {
  const keys = {
    "--udid": "udid",
    "--out": "out",
    "--app": "app",
    "--helper-xctestrun": "helperXctestrun",
    "--port": "port",
  };
  const opts = { list: false, out: "fixtures/demo-ios-app/recorded" };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--list") {
      opts.list = true;
      continue;
    }
    const key = keys[arg];
    if (!key) throw new Error(`unknown argument: ${arg}`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`${arg} needs a value`);
    opts[key] = value;
    i++;
  }
  return opts;
}

// Throws with a message that names the bad option. Returns the options with the port as a number.
export function validateOptions(opts) {
  for (const key of ["udid", "app", "helperXctestrun", "port"]) {
    if (!opts[key])
      throw new Error(`missing option: --${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`);
  }
  if (!UDID.test(opts.udid)) throw new Error("--udid is not a Simulator identifier");
  const port = Number(opts.port);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error("--port must be an integer from 1024 to 65535");
  }
  return { ...opts, port };
}

// `simctl list devices -j`: the device with this identifier, or null.
export function findDevice(devicesJson, udid) {
  const groups = devicesJson?.devices ?? {};
  for (const [runtime, list] of Object.entries(groups)) {
    if (!Array.isArray(list)) continue;
    for (const device of list) {
      if (device?.udid === udid) {
        return {
          name: device.name ?? null,
          udid,
          state: device.state ?? null,
          runtime,
          isAvailable: device.isAvailable === true,
        };
      }
    }
  }
  return null;
}

// "com.apple.CoreSimulator.SimRuntime.iOS-26-4" becomes "iOS 26.4". Anything else is returned unchanged.
export function runtimeName(identifier) {
  const text = String(identifier ?? "");
  const match = /SimRuntime\.([A-Za-z]+)-(\d+(?:-\d+)*)$/.exec(text);
  if (!match) return text || null;
  return `${match[1]} ${match[2].replaceAll("-", ".")}`;
}

// `simctl list devicetypes`: lines such as "iPhone 17 (com.apple.CoreSimulator.SimDeviceType.iPhone-17)".
export function parseDeviceTypes(text) {
  const types = [];
  for (const line of String(text).split(/\r?\n/)) {
    const match = /^(.+?) \((com\.apple\.CoreSimulator\.SimDeviceType\.[^)\s]+)\)\s*$/.exec(
      line.trim(),
    );
    if (match) types.push({ name: match[1].trim(), identifier: match[2] });
  }
  return types;
}

export function deviceTypePresence(types) {
  const names = new Set(types.map((t) => t.name));
  return Object.fromEntries(DEVICE_TYPE_NAMES.map((name) => [name, names.has(name)]));
}

// Reads one key of a property list. Accepts the old text form (`key = "value";`) and the XML form.
function plistValue(text, key) {
  const source = String(text);
  const old = new RegExp(`"?${key}"?\\s*=\\s*(?:"([^"]*)"|([^;"\\s]+))\\s*;`).exec(source);
  if (old) return old[1] ?? old[2];
  const xml = new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(source);
  return xml ? xml[1] : null;
}

// `simctl appinfo <udid> <bundle>`: the app's short version and build number.
export function parseAppVersion(text) {
  return {
    version: plistValue(text, "CFBundleShortVersionString"),
    build: plistValue(text, "CFBundleVersion"),
  };
}

// `simctl listapps <udid>`: every CFBundleIdentifier in the listing, once each.
export function parseBundleIds(text) {
  const source = String(text);
  const ids = new Set();
  const old = /CFBundleIdentifier"?\s*=\s*(?:"([^"]*)"|([^;"\s]+))\s*;/g;
  const xml = /<key>CFBundleIdentifier<\/key>\s*<string>([^<]*)<\/string>/g;
  for (const match of source.matchAll(old)) ids.add(match[1] ?? match[2]);
  for (const match of source.matchAll(xml)) ids.add(match[1]);
  return [...ids];
}

// The identifiers that belong to the helper runner, and only those. Removal may name nothing else.
export function runnerIds(ids) {
  return ids.filter((id) => RUNNER_IDS.includes(id));
}

// The pixel size of a PNG from its IHDR chunk, or null when the bytes are not a PNG.
export function pngSize(bytes) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length < 24) return null;
  if (!signature.every((byte, i) => buf[i] === byte)) return null;
  if (buf.toString("ascii", 12, 16) !== "IHDR") return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

// The helper's snapshot is `{ elements: [...], truncated }`. Its shape is what F13 confirms.
export function snapshotElements(snapshot) {
  return Array.isArray(snapshot?.elements) ? snapshot.elements : [];
}

export function findByIdentifier(snapshot, identifier) {
  return snapshotElements(snapshot).find((e) => e?.identifier === identifier) ?? null;
}

export function snapshotStats(snapshot) {
  const elements = snapshotElements(snapshot);
  let maxDepth = 0;
  for (const element of elements) {
    if (Number.isFinite(element?.depth) && element.depth > maxDepth) maxDepth = element.depth;
  }
  return { count: elements.length, maxDepth, truncated: snapshot?.truncated === true };
}

// A label and its value in one row: both found, the label earlier in reading order, and whether the label
// sits to the right of the value (right-to-left).
export function labelAndValue(snapshot, labelId, valueId) {
  const elements = snapshotElements(snapshot);
  const li = elements.findIndex((e) => e?.identifier === labelId);
  const vi = elements.findIndex((e) => e?.identifier === valueId);
  const label = li >= 0 ? elements[li] : null;
  const value = vi >= 0 ? elements[vi] : null;
  const bothFrames = label?.frame && value?.frame;
  return {
    labelFound: li >= 0,
    valueFound: vi >= 0,
    labelFirst: li >= 0 && vi >= 0 && li < vi,
    rightToLeft: bothFrames ? label.frame.x > value.frame.x : null,
  };
}

// The helper's `/state` reports the app as a string in `app` ("foreground", "background", "notRunning",
// "unknown"). The other spellings are fallbacks for a reading shaped differently.
export function appStateOf(json) {
  if (typeof json?.app === "string") return json.app;
  return json?.state ?? json?.appState ?? json?.app?.state ?? null;
}

// `modal` in `/state`: "none", "alert", "sheet" or "unknown".
export function modalOf(json) {
  return json?.modal ?? null;
}

// The order the checks run in. The checks that leave a system sheet, an alert or a link's hand-off on
// screen (F10, F9, F11) run last among the helper checks, each followed by a relaunch. The summary is
// still written in F1 to F17 order.
export const EXECUTION_ORDER = Object.freeze([
  "F1",
  "F2",
  "F3",
  "F4",
  "F5",
  "F6",
  "F7",
  "F8",
  "F12",
  "F13",
  "F14",
  "F15",
  "F16",
  "F17",
  "F9",
  "F18",
  "F19",
  "F11",
  "F20",
  "F10",
  "F21",
]);

export function executionOrder() {
  return EXECUTION_ORDER.map((id) => {
    const check = CHECKS.find((c) => c.id === id);
    if (!check) throw new Error(`unknown check in execution order: ${id}`);
    return check;
  });
}

// The demo app's `spike_fetch` button requests this fixed address (SpikeScreen.swift). Nothing about it can
// be passed in, so the recorder listens on the same one.
export const APP_FETCH_HOST = "127.0.0.1";
export const APP_FETCH_PORT = 4100;
export const APP_FETCH_PATH = "/api/stats";

// Listens on the app's fetch address and answers GET /api/stats with a small JSON body. It keeps only the
// method and the path of each request: never the headers or the body. Rejects when the port is taken.
export function startFetchServer({ host = APP_FETCH_HOST, port = APP_FETCH_PORT } = {}) {
  const seen = [];
  const server = createServer((req, res) => {
    const path = String(req.url ?? "").split("?")[0];
    seen.push({ method: req.method, path });
    req.resume();
    if (req.method === "GET" && path === APP_FETCH_PATH) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end('{"orders":0}');
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      resolve({
        seen,
        port: server.address().port,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

// The environment the UI-test runner needs. xcodebuild forwards to the test process only the variables whose
// names start with TEST_RUNNER_, and strips that prefix; any other variable never reaches the runner.
export function runnerEnvironment({ port, token, app }) {
  return {
    TEST_RUNNER_MEYAR_PORT: String(port),
    TEST_RUNNER_MEYAR_TOKEN: token,
    TEST_RUNNER_MEYAR_APP: app,
  };
}

export function parseJson(text) {
  try {
    return JSON.parse(String(text));
  } catch {
    return null;
  }
}

function launch(file, args, options) {
  const started = performance.now();
  const out = [];
  const err = [];
  const state = { settled: false, timedOut: false, exited: false };
  let resolveDone;
  const done = new Promise((resolve) => {
    resolveDone = resolve;
  });
  const finish = (code, signal, error) => {
    if (state.settled) return;
    state.settled = true;
    state.exited = true;
    const stdoutBytes = Buffer.concat(out);
    const stderrText = Buffer.concat(err).toString("utf8");
    resolveDone({
      code: code ?? null,
      signal: signal ?? null,
      timedOut: state.timedOut,
      ms: Math.round(performance.now() - started),
      error,
      stdout: stdoutBytes.toString("utf8"),
      stderr: stderrText,
      stdoutBytes,
    });
  };
  let child;
  try {
    child = spawn(file, args, {
      env: options.env ?? process.env,
      cwd: options.cwd,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
  } catch (error) {
    finish(null, null, error.message);
    return { pid: undefined, done, state, kill: () => {}, timeout: () => {}, stop: () => {} };
  }
  child.stdout.on("data", (chunk) => out.push(chunk));
  child.stderr.on("data", (chunk) => err.push(chunk));
  child.on("error", (error) => finish(null, null, error.message));
  child.on("close", (code, signal) => finish(code, signal));
  const kill = (signal) => {
    if (!state.settled) child.kill(signal);
  };
  return {
    pid: child.pid,
    done,
    state,
    kill,
    // Marks the run as timed out and kills the child; the result then reports `timedOut: true`.
    timeout: () => {
      if (state.settled) return;
      state.timedOut = true;
      kill("SIGKILL");
    },
    stop: () => kill("SIGTERM"),
  };
}

// Runs a program with an argument list (never through a shell), waits for it, and never rejects: a missing
// program, a non-zero exit, a signal and a timeout are all in the result. A timeout kills the child with
// SIGKILL and sets `timedOut`.
export function run(file, args = [], options = {}) {
  const job = launch(file, args, options);
  if (!(Number.isFinite(options.timeoutMs) && options.timeoutMs > 0)) return job.done;
  const timer = setTimeout(() => job.timeout(), options.timeoutMs);
  return job.done.then((result) => {
    clearTimeout(timer);
    return result;
  });
}

// Starts a program that is meant to keep running (the helper's runner). Its result arrives on `done` when it
// ends; `stop()` sends SIGTERM and `hasExited()` says whether it has already ended.
export function startTimed(file, args = [], options = {}) {
  const job = launch(file, args, options);
  return {
    pid: job.pid,
    done: job.done,
    stop: job.stop,
    kill: job.kill,
    hasExited: () => job.state.exited,
  };
}

// One recorded process: the step a check keeps for its folder. It is ok when the exit code is 0, or when
// `mayFail` says a non-zero exit is expected (a `terminate` of an app that is not running).
export async function execStep(file, args = [], options = {}) {
  const {
    env,
    cwd,
    timeoutMs = 60_000,
    binaryName = null,
    mayFail = false,
    secrets = [],
    displayArgs = args,
  } = options;
  const result = await run(file, args, {
    timeoutMs,
    cwd,
    env: env ? { ...process.env, ...env } : undefined,
  });
  return {
    command: commandText({ file, args: displayArgs, env, secrets }),
    ok: mayFail || result.code === 0,
    code: result.code,
    signal: result.signal,
    timedOut: result.timedOut,
    ms: result.ms,
    stdout: result.stdout,
    stderr: result.error ? `${result.stderr}\n${result.error}` : result.stderr,
    stdoutBytes: result.stdoutBytes,
    binaryName,
  };
}
