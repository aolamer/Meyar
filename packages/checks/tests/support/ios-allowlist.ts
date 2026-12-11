/**
 * The argument lists the iOS sink may send to `xcrun` and `xcodebuild`, written from specs/005-ios-app-testing/research.md
 * section 3 and the spike's fact F1 (section 16). The sink never uses a shell: each call is a file and a list of
 * arguments, and this matcher checks that list token by token, so a shell string, a command name hidden in one token or
 * a control character cannot pass. The matcher knows the shape of an identifier, not which app is configured; the
 * sink holds the configured identifier and is the one that must pass it.
 */

export type CommandMatch = { ok: true; operation: string } | { ok: false; reason: string };

const UDID = /^[0-9A-Fa-f]{8}-(?:[0-9A-Fa-f]{4}-){3}[0-9A-Fa-f]{12}$/u;
const BUNDLE_ID = /^[A-Za-z][A-Za-z0-9-]*(?:\.[A-Za-z0-9-]+)+$/u;
const LINK = /^([a-z][a-z0-9+.-]*):\/\/[^\s]{1,280}$/u;
const SCHEME_NAME = /^[A-Za-z0-9_.-]{1,64}$/u;
// The build names no device: `generic/platform=iOS Simulator` (the first macOS build used it and was green, so the helper
// is built once for every Simulator). A named device is allowed too.
const DESTINATION =
  /^(?:generic\/platform=iOS Simulator|platform=iOS Simulator,name=[^,]{1,100})$/u;
const ANY_CONTROL = /\p{Cc}/u;

/**
 * The Simulator's test runner: the only identifier the sink may uninstall. Xcode installs the runner under this
 * identifier (fact F16 of specs/005-ios-app-testing/spike.md); the helper's own application is never uninstalled.
 */
const HELPER_IDS: readonly string[] = ["dev.meyar.helper.xctrunner"];

/**
 * A screenshot's file: an absolute path in the private folder the sink makes for one picture, named `shot-<n>.png`.
 * The folder's name carries the sink's prefix, so a path anywhere else (including `-`, which `simctl` reads as a file
 * named `-` in the working folder) is refused.
 */
const SHOT_FILE = /^(?:\/|[A-Za-z]:[\\/]).*[\\/]meyar-shot-[^\\/]{1,64}[\\/]shot-\d{1,6}\.png$/u;

/** The `defaults` keys the language reading may read, both read only. */
const LANGUAGE_KEYS: readonly string[] = ["AppleLanguages", "AppleLocale"];

/**
 * The debug log's operations (spec 008, research 12). They are not `Sim` operations: they belong to the debug-log sink
 * (`createDebugLogSink` in sim.ts), which only a run with a tracking plan makes.
 */
export const DEBUG_LOG_OPERATIONS: readonly string[] = [
  "launchWithDebugArguments",
  "logStream",
  "debugDefaultsWrite",
  "debugDefaultsDelete",
];

/** The three launch arguments the debug log passes, in this order and no other (research 12). */
const DEBUG_LAUNCH_ARGUMENTS: readonly string[] = [
  "-FIRAnalyticsDebugEnabled",
  "-FIRDebugEnabled",
  "-FIRAnalyticsVerboseLoggingEnabled",
];

/** The two debug user defaults the fallback writes and deletes, in the app's domain (research 12). */
const DEBUG_DEFAULT_KEYS: readonly string[] = [
  "/google/firebase/debug_mode",
  "/google/measurement/debug_mode",
];

/** The executable name a log predicate may name: letters, digits, space, `.`, `-` and `_`, up to 100 characters. */
const DEBUG_EXECUTABLE = /^[A-Za-z0-9 ._-]{1,100}$/u;

/** The predicate of the debug log for one executable (sim.ts builds the same text). */
export function debugLogPredicate(executable: string): string {
  return `subsystem == "com.google.firebase" AND category == "[FirebaseAnalytics]" AND process == "${executable}"`;
}

/** The URL schemes that are never opened, whatever the configured list says (contracts/surface-and-simulator.md). */
const REFUSED_SCHEMES: ReadonlySet<string> = new Set([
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
]);

/** The `simctl` verbs that change the Simulator or the Mac, named so the refusal can say why. */
const NEVER_SIMCTL: ReadonlySet<string> = new Set([
  "boot",
  "shutdown",
  "erase",
  "delete",
  "clone",
  "privacy",
  "keychain",
  "push",
  "pbcopy",
  "pbpaste",
  "addmedia",
  "location",
  "status_bar",
  "install",
  "devicectl",
  "xcdevice",
]);

/** The `xcodebuild build-for-testing` options the sink may pass, each with the test its value must pass. */
const BUILD_VALUES: ReadonlyMap<string, (value: string | undefined) => boolean> = new Map([
  ["-project", isPath],
  ["-scheme", (value) => value !== undefined && SCHEME_NAME.test(value)],
  ["-sdk", (value) => value === "iphonesimulator"],
  ["-derivedDataPath", isPath],
  ["-destination", (value) => value !== undefined && DESTINATION.test(value)],
]);

function allow(operation: string): CommandMatch {
  return { ok: true, operation };
}

function refuse(reason: string): CommandMatch {
  return { ok: false, reason };
}

function isPath(value: string | undefined): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 1024;
}

function isUdid(value: string | undefined): value is string {
  return typeof value === "string" && UDID.test(value);
}

function isBundleId(value: string | undefined): value is string {
  return typeof value === "string" && BUNDLE_ID.test(value) && value.length <= 200;
}

function sameTokens(actual: readonly string[], expected: readonly string[]): boolean {
  return actual.length === expected.length && expected.every((token, i) => actual[i] === token);
}

/**
 * The link a call may open, matched as the contract's shape and then by its scheme against the refused list. The sink
 * opens it through the helper (`POST /open`), not with a command: `simctl openurl` of a custom scheme makes iOS ask
 * «Open in "<app>"?» and nothing may answer (the first Simulator proofs), so no command opens a link.
 */
export function matchesAllowedLink(url: string | undefined): CommandMatch {
  if (typeof url !== "string") return refuse("a link needs a URL");
  const match = LINK.exec(url);
  if (match === null)
    return refuse("the link is not a scheme and a link of 280 characters or less");
  const scheme = (match[1] ?? "").toLowerCase();
  if (REFUSED_SCHEMES.has(scheme)) return refuse(`a link never opens the ${scheme}: scheme`);
  return allow("openLink");
}

/**
 * The debug log's three `spawn` forms: `log stream` with the Firebase predicate of one executable, and the write and
 * the delete of the two debug defaults of one app. Anything else starting with `log` or `defaults` is refused by the
 * caller. Returns null when the command is none of these.
 */
function matchDebugSpawn(command: readonly string[]): CommandMatch | null {
  const [first, second] = command;
  if (first === "log") {
    if (second !== "stream") return refuse("simctl spawn log is allowed only as log stream");
    const [, , ...flags] = command;
    if (
      flags.length !== 6 ||
      !sameTokens(flags.slice(0, 5), ["--level", "debug", "--style", "ndjson", "--predicate"])
    ) {
      return refuse("log stream takes only the debug log's level, style and predicate");
    }
    const predicate = flags[5] ?? "";
    const prefix = debugLogPredicate("");
    const head = prefix.slice(0, -1);
    if (!predicate.startsWith(head) || !predicate.endsWith('"')) {
      return refuse("log stream's predicate is not the Firebase analytics predicate");
    }
    const executable = predicate.slice(head.length, -1);
    if (!DEBUG_EXECUTABLE.test(executable) || predicate !== debugLogPredicate(executable)) {
      return refuse("log stream's executable name is not a plain name");
    }
    return allow("logStream");
  }
  if (first !== "defaults") return null;
  const [, , bundle, key, ...rest] = command;
  // The sink holds the configured app and passes only its identifier; the list cannot know which app that is, so it
  // refuses the domains that are never the app's: Apple's own, and the helper's.
  const domainRefused = bundle?.startsWith("com.apple.") || HELPER_IDS.includes(bundle ?? "");
  if (!isBundleId(bundle) || domainRefused || !DEBUG_DEFAULT_KEYS.includes(key ?? "")) {
    return refuse("defaults is allowed only for the two debug keys of one app");
  }
  if (second === "write") {
    if (sameTokens(rest, ["-bool", "YES"])) return allow("debugDefaultsWrite");
    return refuse("a debug default is written only as -bool YES");
  }
  if (second === "delete") {
    return rest.length === 0
      ? allow("debugDefaultsDelete")
      : refuse("a debug default is deleted with no argument after its key");
  }
  return refuse(`defaults ${second ?? ""} is not allowed for the debug log`);
}

function matchSimctl(args: readonly string[]): CommandMatch {
  if (args[0] !== "simctl") return refuse("xcrun is used only for simctl");
  const [, verb, ...rest] = args;

  if (verb === "list") {
    const devices =
      sameTokens(rest, ["devices", "-j"]) || sameTokens(rest, ["devices", "available", "-j"]);
    return devices
      ? allow("devices")
      : refuse(`simctl list ${rest.join(" ")} is not on the allowlist`);
  }

  if (verb === "ui") {
    const [udid, setting, ...value] = rest;
    if (!isUdid(udid) || (setting !== "content_size" && setting !== "appearance")) {
      return refuse("simctl ui is allowed only for content_size and appearance, with no value");
    }
    if (value.length > 0) return refuse(`simctl ui ${setting} with a value would set a setting`);
    return allow(setting === "content_size" ? "contentSize" : "appearance");
  }

  if (verb === "io") {
    const [udid, what, ...flags] = rest;
    const [type, file, ...extra] = flags;
    const picture = type === "--type=png" && extra.length === 0 && SHOT_FILE.test(file ?? "");
    if (isUdid(udid) && what === "screenshot" && picture) return allow("screenshot");
    return refuse(
      "simctl io is allowed only as a PNG screenshot written into the sink's private folder",
    );
  }

  if (verb === "spawn") {
    const [udid, ...command] = rest;
    const key = command[3];
    const read = sameTokens(command.slice(0, 3), ["defaults", "read", "NSGlobalDomain"]);
    if (isUdid(udid) && read && command.length === 4 && LANGUAGE_KEYS.includes(key ?? "")) {
      return allow("languages");
    }
    if (isUdid(udid)) {
      const debug = matchDebugSpawn(command);
      if (debug !== null) return debug;
    }
    return refuse(
      "simctl spawn is allowed only for the read of NSGlobalDomain's language keys and the debug log (research 12)",
    );
  }

  if (verb === "launch" || verb === "terminate" || verb === "appinfo") {
    const [udid, app, ...extra] = rest;
    if (
      verb === "launch" &&
      isUdid(udid) &&
      isBundleId(app) &&
      sameTokens(extra, DEBUG_LAUNCH_ARGUMENTS)
    ) {
      return allow("launchWithDebugArguments");
    }
    if (!isUdid(udid) || !isBundleId(app) || extra.length > 0) {
      return refuse(`simctl ${verb} takes a Simulator and one bundle identifier, and nothing else`);
    }
    if (verb === "launch") return allow("launchApp");
    if (verb === "terminate") return allow("stopApp");
    return allow("appInfo");
  }

  if (verb === "uninstall") {
    const [udid, app, ...extra] = rest;
    if (!isUdid(udid) || extra.length > 0 || !HELPER_IDS.includes(app ?? "")) {
      return refuse("simctl uninstall is allowed only for the runner's own identifier");
    }
    return allow("helperStop");
  }

  if (verb !== undefined && NEVER_SIMCTL.has(verb))
    return refuse(`simctl ${verb} is never exposed`);
  return refuse(`simctl ${verb ?? ""} is not on the allowlist`);
}

const SIMULATOR_DESTINATION =
  /^id=[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/u;

function matchBuild(args: readonly string[]): CommandMatch {
  let signingOff = false;
  for (let i = 0; i < args.length; i++) {
    const token = args[i] ?? "";
    if (token === "CODE_SIGNING_ALLOWED=NO") {
      signingOff = true;
      continue;
    }
    const check = BUILD_VALUES.get(token);
    if (check === undefined) return refuse(`xcodebuild build-for-testing does not take ${token}`);
    const value = args[i + 1];
    if (!check(value ?? ""))
      return refuse(`xcodebuild ${token} has a value the sink does not pass`);
    i++;
  }
  if (!signingOff) return refuse("xcodebuild build-for-testing must pass CODE_SIGNING_ALLOWED=NO");
  return allow("helperBuild");
}

function matchXcodebuild(args: readonly string[]): CommandMatch {
  const [first, ...rest] = args;
  if (first === "-version") {
    return rest.length === 0
      ? allow("toolsVersion")
      : refuse("xcodebuild -version takes no argument");
  }
  if (first === "test-without-building") {
    // The destination names the one booted Simulator by its identifier (the recorded start, fact F5, passes it; with
    // several Simulators of one name xcodebuild would otherwise pick the first).
    const [flag, file, ...extra] = rest;
    const named = extra[0] === "-destination" && SIMULATOR_DESTINATION.test(extra[1] ?? "");
    const after = named ? extra.slice(2) : extra;
    // The result bundle goes to a private folder of the sink's (S11), so that Xcode's own log is not left in derived data.
    const bundle =
      after.length === 0 ||
      (named &&
        after.length === 2 &&
        after[0] === "-resultBundlePath" &&
        isPath(after[1]) &&
        !after[1].startsWith("-"));
    const destination = extra.length === 0 || named;
    if (flag === "-xctestrun" && isPath(file) && destination && bundle) return allow("helperStart");
    return refuse(
      "xcodebuild test-without-building is allowed only with -xctestrun <file> and, optionally, -destination id=<Simulator> and -resultBundlePath <file>",
    );
  }
  if (first === "build-for-testing") return matchBuild(rest);
  return refuse(`xcodebuild ${first ?? ""} is not on the allowlist`);
}

/**
 * True when one call is one the sink may make: `file` is `xcrun` or `xcodebuild`, and `args` is one of the argument
 * lists of research.md section 3. Returns the operation the call belongs to, or the reason it is refused.
 */
export function matchesAllowedCommand(file: string, args: readonly string[]): CommandMatch {
  for (const token of [file, ...args]) {
    if (typeof token !== "string") return refuse("an argument is not a string");
    if (ANY_CONTROL.test(token))
      return refuse("an argument holds a newline, a NUL or another control character");
  }
  if (file === "xcrun") return matchSimctl(args);
  if (file === "xcodebuild") return matchXcodebuild(args);
  return refuse(`${file} is not xcrun or xcodebuild; no other program is started`);
}
