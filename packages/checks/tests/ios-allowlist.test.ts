import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEBUG_DEFAULT_KEYS, DEBUG_LAUNCH_ARGUMENTS } from "../src/ios/sim.js";
import { IOS_OPERATIONS } from "../src/ios/types.js";
import {
  DEBUG_LOG_OPERATIONS,
  debugLogPredicate,
  matchesAllowedCommand,
  matchesAllowedLink,
} from "./support/ios-allowlist.js";

const IOS_DIR = fileURLToPath(new URL("../src/ios", import.meta.url));
const SIM_FILE = path.join(IOS_DIR, "sim.ts");

const UDID = "0F1E2D3C-4B5A-4968-8776-A5B4C3D2E1F0";
const APP = "dev.meyar.demo.store";
const HELPER = "dev.meyar.helper";
const RUNNER = "dev.meyar.helper.xctrunner";
/** A screenshot's file: in the private folder the sink makes for one picture (`sim.ts`, `screenshot`). */
const SHOT = "/var/folders/k2/T/meyar-shot-Ab12Cd/shot-1.png";
/** The debug log's argument lists (research 12): the launch, the stream of one executable, and the two defaults. */
const LAUNCH_DEBUG = ["simctl", "launch", UDID, APP, ...DEBUG_LAUNCH_ARGUMENTS];
const DEBUG_PREDICATE = debugLogPredicate("DemoStore");
const LOG_STREAM = [
  "simctl",
  "spawn",
  UDID,
  "log",
  "stream",
  "--level",
  "debug",
  "--style",
  "ndjson",
  "--predicate",
  DEBUG_PREDICATE,
];
const logStreamOf = (executable: string): string[] => [
  ...LOG_STREAM.slice(0, -1),
  debugLogPredicate(executable),
];
const defaultWrite = (key: string): string[] => [
  "simctl",
  "spawn",
  UDID,
  "defaults",
  "write",
  APP,
  key,
  "-bool",
  "YES",
];
const defaultDelete = (key: string): string[] => [
  "simctl",
  "spawn",
  UDID,
  "defaults",
  "delete",
  APP,
  key,
];

/** Operations the sink must never have, by name (contracts/surface-and-simulator.md, "What is never exposed"). */
const NEVER_OPERATIONS = [
  "install",
  "uninstall",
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
  "devicectl",
  "xcdevice",
  "raw",
  "command",
  "run",
  "exec",
  "shell",
];

/** Argument lists the sink makes, each with the operation it belongs to. Written from research.md section 3 and F1. */
const ALLOWED: readonly (readonly [string, readonly string[], string])[] = [
  ["xcrun", ["simctl", "list", "devices", "-j"], "devices"],
  ["xcrun", ["simctl", "list", "devices", "available", "-j"], "devices"],
  ["xcodebuild", ["-version"], "toolsVersion"],
  ["xcrun", ["simctl", "appinfo", UDID, APP], "appInfo"],
  ["xcrun", ["simctl", "ui", UDID, "content_size"], "contentSize"],
  ["xcrun", ["simctl", "ui", UDID, "appearance"], "appearance"],
  [
    "xcrun",
    ["simctl", "spawn", UDID, "defaults", "read", "NSGlobalDomain", "AppleLanguages"],
    "languages",
  ],
  [
    "xcrun",
    ["simctl", "spawn", UDID, "defaults", "read", "NSGlobalDomain", "AppleLocale"],
    "languages",
  ],
  ["xcrun", ["simctl", "launch", UDID, APP], "launchApp"],
  ["xcrun", ["simctl", "appinfo", UDID, APP], "appInfo"],
  ["xcrun", LAUNCH_DEBUG, "launchWithDebugArguments"],
  ["xcrun", LOG_STREAM, "logStream"],
  ...DEBUG_DEFAULT_KEYS.flatMap((key): (readonly [string, readonly string[], string])[] => [
    ["xcrun", defaultWrite(key), "debugDefaultsWrite"],
    ["xcrun", defaultDelete(key), "debugDefaultsDelete"],
  ]),
  ["xcrun", ["simctl", "terminate", UDID, APP], "stopApp"],
  ["xcrun", ["simctl", "io", UDID, "screenshot", "--type=png", SHOT], "screenshot"],
  [
    "xcodebuild",
    [
      "build-for-testing",
      "-project",
      "helper-ios/MeyarHelper.xcodeproj",
      "-scheme",
      "MeyarHelper",
      "-sdk",
      "iphonesimulator",
      "-destination",
      "platform=iOS Simulator,name=iPhone 17",
      "-derivedDataPath",
      "/tmp/meyar-helper/build",
      "CODE_SIGNING_ALLOWED=NO",
    ],
    "helperBuild",
  ],
  [
    "xcodebuild",
    [
      "build-for-testing",
      "-project",
      "/work/helper/MeyarHelper.xcodeproj",
      "-scheme",
      "MeyarHelper",
      "-destination",
      "generic/platform=iOS Simulator",
      "-derivedDataPath",
      "/work/cache/derived",
      "CODE_SIGNING_ALLOWED=NO",
    ],
    "helperBuild",
  ],
  [
    "xcodebuild",
    ["test-without-building", "-xctestrun", "/tmp/meyar-helper/MeyarHelper.xctestrun"],
    "helperStart",
  ],
  [
    "xcodebuild",
    [
      "test-without-building",
      "-xctestrun",
      "/tmp/meyar-helper/MeyarHelper.xctestrun",
      "-destination",
      `id=${UDID}`,
    ],
    "helperStart",
  ],
  [
    "xcodebuild",
    [
      "test-without-building",
      "-xctestrun",
      "/tmp/meyar-helper/MeyarHelper.xctestrun",
      "-destination",
      `id=${UDID}`,
      "-resultBundlePath",
      "/tmp/meyar-helper-abc/helper.xcresult",
    ],
    "helperStart",
  ],
  ["xcrun", ["simctl", "uninstall", UDID, RUNNER], "helperStop"],
];

/** Argument lists the sink must never send, with the reason that a human reviewer would give. */
const REFUSED: readonly (readonly [string, string, readonly string[]])[] = [
  ["a setting set through ui", "xcrun", ["simctl", "ui", UDID, "content_size", "extra-large"]],
  ["appearance set to dark", "xcrun", ["simctl", "ui", UDID, "appearance", "dark"]],
  ["appearance with a value", "xcrun", ["simctl", "ui", UDID, "appearance", "light"]],
  ["ui with another setting", "xcrun", ["simctl", "ui", UDID, "increase_contrast"]],
  ["boot", "xcrun", ["simctl", "boot", UDID]],
  ["bootstatus", "xcrun", ["simctl", "bootstatus", UDID, "-b"]],
  ["shutdown", "xcrun", ["simctl", "shutdown", UDID]],
  ["erase", "xcrun", ["simctl", "erase", UDID]],
  ["delete", "xcrun", ["simctl", "delete", UDID]],
  ["clone", "xcrun", ["simctl", "clone", UDID, "copy"]],
  ["privacy", "xcrun", ["simctl", "privacy", UDID, "grant", "photos", APP]],
  ["keychain", "xcrun", ["simctl", "keychain", UDID, "reset"]],
  ["push", "xcrun", ["simctl", "push", UDID, APP, "/tmp/payload.json"]],
  ["pbcopy", "xcrun", ["simctl", "pbcopy", UDID]],
  ["addmedia", "xcrun", ["simctl", "addmedia", UDID, "/tmp/photo.jpg"]],
  ["location", "xcrun", ["simctl", "location", UDID, "set", "24.7,46.7"]],
  ["status_bar", "xcrun", ["simctl", "status_bar", UDID, "override"]],
  ["install of the app", "xcrun", ["simctl", "install", UDID, "/tmp/App.app"]],
  ["uninstall of another app", "xcrun", ["simctl", "uninstall", UDID, "com.apple.mobilesafari"]],
  ["uninstall of the runner's prefix", "xcrun", ["simctl", "uninstall", UDID, `${HELPER}.other`]],
  ["uninstall of the configured app", "xcrun", ["simctl", "uninstall", UDID, APP]],
  ["devicectl", "xcrun", ["devicectl", "list", "devices"]],
  ["xcdevice", "xcrun", ["xcdevice", "list"]],
  ["a raw simctl command", "xcrun", ["simctl", "help"]],
  ["a simctl list without -j", "xcrun", ["simctl", "list"]],
  ["spawn of another command", "xcrun", ["simctl", "spawn", UDID, "sh", "-c", "id"]],
  [
    "spawn that writes a default",
    "xcrun",
    ["simctl", "spawn", UDID, "defaults", "write", "NSGlobalDomain", "AppleLanguages", "fr"],
  ],
  [
    "spawn of another domain",
    "xcrun",
    ["simctl", "spawn", UDID, "defaults", "read", "com.apple.springboard"],
  ],
  ["io to a file", "xcrun", ["simctl", "io", UDID, "screenshot", "/tmp/shot.png"]],
  [
    "io to a file outside the private folder",
    "xcrun",
    ["simctl", "io", UDID, "screenshot", "--type=png", "/tmp/shot-1.png"],
  ],
  [
    "io to standard output as a dash",
    "xcrun",
    ["simctl", "io", UDID, "screenshot", "--type=png", "-"],
  ],
  [
    "io with the type as two arguments",
    "xcrun",
    ["simctl", "io", UDID, "screenshot", "--type", "png", SHOT],
  ],
  [
    "io with a second file",
    "xcrun",
    ["simctl", "io", UDID, "screenshot", "--type=png", SHOT, "/tmp/x.png"],
  ],
  ["uninstall of the helper's application", "xcrun", ["simctl", "uninstall", UDID, HELPER]],
  [
    "test-without-building with the token as an argument",
    "xcodebuild",
    ["test-without-building", "-xctestrun", "/tmp/a.xctestrun", "TEST_RUNNER_MEYAR_TOKEN=abc"],
  ],
  ["io recordVideo", "xcrun", ["simctl", "io", UDID, "recordVideo", "/tmp/v.mov"]],
  // No command opens a link: `simctl openurl` of a custom scheme makes iOS ask «Open in "<app>"?» and nothing may answer.
  // The sink opens a link through the helper (POST /open); the link rule is `matchesAllowedLink`, tested below.
  ["openurl of a declared scheme", "xcrun", ["simctl", "openurl", UDID, "meyardemo://spike"]],
  ["openurl of tel", "xcrun", ["simctl", "openurl", UDID, "tel://0551234567"]],
  ["openurl of https", "xcrun", ["simctl", "openurl", UDID, "https://example.com"]],
  ["openurl of mailto", "xcrun", ["simctl", "openurl", UDID, "mailto://a@b.c"]],
  ["openurl of itms-apps", "xcrun", ["simctl", "openurl", UDID, "itms-apps://apps.apple.com/x"]],
  ["openurl of file", "xcrun", ["simctl", "openurl", UDID, "file:///etc/passwd"]],
  ["openurl of prefs", "xcrun", ["simctl", "openurl", UDID, "prefs:root=PRIVACY"]],
  ["openurl with no scheme", "xcrun", ["simctl", "openurl", UDID, "example.com"]],
  ["openurl with a space", "xcrun", ["simctl", "openurl", UDID, "meyardemo://a b"]],
  [
    "openurl of 300 characters",
    "xcrun",
    ["simctl", "openurl", UDID, `meyardemo://${"a".repeat(300)}`],
  ],
  ["launch with an argument", "xcrun", ["simctl", "launch", UDID, APP, "--reset"]],
  ["launch with a fourth debug argument", "xcrun", [...LAUNCH_DEBUG, "-FIRExtra"]],
  [
    "launch with the debug arguments in another order",
    "xcrun",
    [
      "simctl",
      "launch",
      UDID,
      APP,
      "-FIRDebugEnabled",
      ...DEBUG_LAUNCH_ARGUMENTS.slice(0, 1),
      DEBUG_LAUNCH_ARGUMENTS[2] ?? "",
    ],
  ],
  ["launch with only two debug arguments", "xcrun", LAUNCH_DEBUG.slice(0, -1)],
  ["log stream of a quoted executable name", "xcrun", logStreamOf('Demo"Store')],
  ["log stream of a backslash in the name", "xcrun", logStreamOf("Demo\\Store")],
  ["log stream of a plus in the name", "xcrun", logStreamOf("Demo+Store")],
  ["log stream of a 101-character name", "xcrun", logStreamOf("a".repeat(101))],
  [
    "log stream at the info level",
    "xcrun",
    [...LOG_STREAM.slice(0, 6), "info", ...LOG_STREAM.slice(7)],
  ],
  ["log stream with another flag", "xcrun", [...LOG_STREAM, "--color", "none"]],
  [
    "log stream with another predicate",
    "xcrun",
    [...LOG_STREAM.slice(0, -1), 'subsystem == "com.google.firebase"'],
  ],
  [
    "log collect",
    "xcrun",
    ["simctl", "spawn", UDID, "log", "collect", "--output", "/tmp/x.logarchive"],
  ],
  ["log show", "xcrun", ["simctl", "spawn", UDID, "log", "show", "--last", "1m"]],
  [
    "defaults write with -string",
    "xcrun",
    [...defaultWrite(DEBUG_DEFAULT_KEYS[0] ?? "").slice(0, -2), "-string", "YES"],
  ],
  [
    "defaults write with -bool NO",
    "xcrun",
    [...defaultWrite(DEBUG_DEFAULT_KEYS[0] ?? "").slice(0, -1), "NO"],
  ],
  ["defaults write of another key", "xcrun", defaultWrite("/google/firebase/other_mode")],
  ["defaults delete of another key", "xcrun", defaultDelete("/google/firebase/other_mode")],
  [
    "defaults write of a debug key in NSGlobalDomain",
    "xcrun",
    [
      "simctl",
      "spawn",
      UDID,
      "defaults",
      "write",
      "NSGlobalDomain",
      DEBUG_DEFAULT_KEYS[0] ?? "",
      "-bool",
      "YES",
    ],
  ],
  [
    "defaults delete of a debug key in NSGlobalDomain",
    "xcrun",
    ["simctl", "spawn", UDID, "defaults", "delete", "NSGlobalDomain", DEBUG_DEFAULT_KEYS[1] ?? ""],
  ],
  [
    "defaults write in Apple's domain",
    "xcrun",
    [
      "simctl",
      "spawn",
      UDID,
      "defaults",
      "write",
      "com.apple.springboard",
      DEBUG_DEFAULT_KEYS[0] ?? "",
      "-bool",
      "YES",
    ],
  ],
  [
    "defaults delete with an extra argument",
    "xcrun",
    [...defaultDelete(DEBUG_DEFAULT_KEYS[0] ?? ""), "-x"],
  ],
  [
    "defaults read of a debug key",
    "xcrun",
    ["simctl", "spawn", UDID, "defaults", "read", APP, DEBUG_DEFAULT_KEYS[0] ?? ""],
  ],
  ["launch with a bad identifier", "xcrun", ["simctl", "launch", UDID, "not an id"]],
  ["terminate with no identifier", "xcrun", ["simctl", "terminate", UDID]],
  ["a bundle identifier with a newline", "xcrun", ["simctl", "launch", UDID, `${APP}\n`]],
  ["a NUL in an argument", "xcrun", ["simctl", "launch", UDID, `${APP}\0`]],
  ["a shell string as one token", "xcrun", ["simctl list devices -j"]],
  ["a shell program", "/bin/sh", ["-c", "xcrun simctl list devices -j"]],
  ["sh by name", "sh", ["-c", "id"]],
  ["another program", "curl", ["https://example.com"]],
  ["a path to xcrun", "/usr/bin/xcrun", ["simctl", "list", "devices", "-j"]],
  ["build without signing off", "xcodebuild", ["build-for-testing", "-scheme", "MeyarHelper"]],
  [
    "build with an archive flag",
    "xcodebuild",
    ["build-for-testing", "-exportArchive", "CODE_SIGNING_ALLOWED=NO"],
  ],
  ["build with signing on", "xcodebuild", ["build-for-testing", "CODE_SIGNING_ALLOWED=YES"]],
  ["archive", "xcodebuild", ["archive", "-scheme", "MeyarHelper"]],
  ["license accept", "xcodebuild", ["-license", "accept"]],
  ["version with an argument", "xcodebuild", ["-version", "-sdk"]],
  [
    "test-without-building with extra flags",
    "xcodebuild",
    ["test-without-building", "-xctestrun", "/tmp/a.xctestrun", "-quiet"],
  ],
  [
    "test-without-building on a destination that is not a Simulator identifier",
    "xcodebuild",
    ["test-without-building", "-xctestrun", "/tmp/a.xctestrun", "-destination", "platform=iOS"],
  ],
  [
    "test-without-building with a second destination",
    "xcodebuild",
    [
      "test-without-building",
      "-xctestrun",
      "/tmp/a.xctestrun",
      "-destination",
      `id=${UDID}`,
      "-destination",
      `id=${UDID}`,
    ],
  ],
  [
    "test-without-building with a result bundle and no destination",
    "xcodebuild",
    [
      "test-without-building",
      "-xctestrun",
      "/tmp/a.xctestrun",
      "-resultBundlePath",
      "/tmp/m/h.xcresult",
    ],
  ],
  [
    "test-without-building with a result bundle that looks like a flag",
    "xcodebuild",
    [
      "test-without-building",
      "-xctestrun",
      "/tmp/a.xctestrun",
      "-destination",
      `id=${UDID}`,
      "-resultBundlePath",
      "-quiet",
    ],
  ],
  [
    "test-without-building with a derived data path",
    "xcodebuild",
    [
      "test-without-building",
      "-xctestrun",
      "/tmp/a.xctestrun",
      "-destination",
      `id=${UDID}`,
      "-derivedDataPath",
      "/tmp/d",
    ],
  ],
  ["test with no xctestrun", "xcodebuild", ["test", "-scheme", "MeyarHelper"]],
];

/** The static checks read the same comment-free, string-free text the sink file is judged by. */
type Rule = {
  label: string;
  allowed: readonly string[];
  imports: readonly string[];
  calls: readonly string[];
  importedNames: readonly string[];
};

const CHILD_PROCESS_MODULES = ["node:child_process", "child_process"];
const NETWORK_MODULES = [
  "node:http",
  "http",
  "node:https",
  "https",
  "node:net",
  "net",
  "node:dgram",
  "dgram",
  "node:tls",
  "tls",
];
const FS_MODULES = ["node:fs", "fs", "node:fs/promises", "fs/promises"];
const FS_WRITE_NAMES = [
  "writeFile",
  "writeFileSync",
  "appendFile",
  "appendFileSync",
  "mkdir",
  "mkdirSync",
  "mkdtemp",
  "mkdtempSync",
  "rm",
  "rmSync",
  "rmdir",
  "rmdirSync",
  "unlink",
  "unlinkSync",
  "copyFile",
  "copyFileSync",
  "cp",
  "cpSync",
  "rename",
  "renameSync",
  "truncate",
  "truncateSync",
  "chmod",
  "chmodSync",
  "symlink",
  "symlinkSync",
  "utimes",
  "utimesSync",
  "createWriteStream",
  "writeSync",
];

const RULES: readonly Rule[] = [
  {
    label: "a child process",
    allowed: ["sim.ts"],
    imports: CHILD_PROCESS_MODULES,
    calls: [],
    importedNames: [],
  },
  {
    label: "a network connection",
    allowed: ["sim.ts", "helper-client.ts"],
    imports: NETWORK_MODULES,
    calls: ["fetch"],
    importedNames: [],
  },
  {
    label: "a file write",
    allowed: ["sim.ts", "helper-build.ts"],
    imports: [],
    calls: FS_WRITE_NAMES,
    importedNames: FS_WRITE_NAMES,
  },
];

/**
 * The code of one source file with its comments blanked, and its string literals either kept (for the module names an
 * import names) or emptied (so a word inside a string is not read as code).
 */
function codeOf(source: string, keepStrings: boolean): string {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const ch = source[i] ?? "";
    const next = source[i + 1] ?? "";
    if (ch === "/" && next === "/") {
      const end = source.indexOf("\n", i);
      const stop = end === -1 ? source.length : end;
      out += " ".repeat(stop - i);
      i = stop;
    } else if (ch === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      const stop = end === -1 ? source.length : end + 2;
      out += source.slice(i, stop).replace(/[^\n]/gu, " ");
      i = stop;
    } else if (ch === '"' || ch === "'" || ch === "`") {
      const stop = endOfString(source, i);
      const literal = source.slice(i, stop);
      out += keepStrings ? literal : `${ch}${ch}`;
      i = stop;
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

/** The index just after the string literal that starts at `start`; a quote string ends at its line's end. */
function endOfString(source: string, start: number): number {
  const quote = source[start];
  let j = start + 1;
  while (j < source.length) {
    const ch = source[j];
    if (ch === "\\") {
      j += 2;
    } else if (ch === quote) {
      return j + 1;
    } else if (ch === "\n" && quote !== "`") {
      return j;
    } else {
      j++;
    }
  }
  return source.length;
}

/** The module names a file imports, in the order written (static, re-export, dynamic and require). */
function importedModules(source: string): string[] {
  const code = codeOf(source, true);
  const names: string[] = [];
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?[^;]*?\bfrom\s*["']([^"']+)["']/gu,
    /\bimport\s*["']([^"']+)["']/gu,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/gu,
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/gu,
  ];
  for (const pattern of patterns) {
    for (const match of code.matchAll(pattern)) {
      if (match[1] !== undefined) names.push(match[1]);
    }
  }
  return names;
}

/** The names a file takes from a file-system module with braces, for example `import { writeFile } from "node:fs"`. */
function namesFromFs(source: string): string[] {
  const code = codeOf(source, true);
  const names: string[] = [];
  const pattern = /\bimport\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/gu;
  for (const match of code.matchAll(pattern)) {
    if (!FS_MODULES.includes(match[2] ?? "")) continue;
    for (const part of (match[1] ?? "").split(",")) {
      const name = part.trim().split(/\s+as\s+/u)[0];
      if (name !== undefined && name !== "") names.push(name);
    }
  }
  return names;
}

/** The rules one file breaks; `file` is its name under src/ios, with `/` between folders. Empty when it complies. */
function violations(file: string, source: string): string[] {
  const out: string[] = [];
  const modules = importedModules(source);
  const called = codeOf(source, false);
  const fsNames = namesFromFs(source);
  const base = file.split("/").pop() ?? file;

  for (const rule of RULES) {
    if (rule.allowed.includes(base)) continue;
    for (const mod of modules) {
      if (rule.imports.includes(mod))
        out.push(`${file} imports ${mod}: ${rule.label} is not allowed here`);
    }
    for (const name of rule.calls) {
      const call = new RegExp(`(?<![\\w$])${name}\\s*\\(`, "u");
      if (call.test(called)) out.push(`${file} calls ${name}(: ${rule.label} is not allowed here`);
    }
    for (const name of fsNames) {
      if (rule.importedNames.includes(name)) {
        out.push(
          `${file} imports ${name} from a file-system module: ${rule.label} is not allowed here`,
        );
      }
    }
  }
  return out;
}

function listSourceFiles(): string[] {
  return (fs.readdirSync(IOS_DIR, { recursive: true }) as string[])
    .map((entry) => entry.split(path.sep).join("/"))
    .filter((entry) => entry.endsWith(".ts") && !entry.endsWith(".d.ts"))
    .sort();
}

describe("the rule for a link the sink opens through the helper", () => {
  it.each(["meyardemo://spike", "com.example.app://item/42?x=1"])("accepts %s", (link) => {
    expect(matchesAllowedLink(link)).toEqual({ ok: true, operation: "openLink" });
  });

  it.each([
    "tel://0551234567",
    "https://example.com",
    "mailto://a@b.c",
    "itms-apps://apps.apple.com/x",
    "file:///etc/passwd",
    "prefs:root=PRIVACY",
    "example.com",
    "meyardemo://a b",
    `meyardemo://${"a".repeat(300)}`,
  ])("refuses %s", (link) => {
    expect(matchesAllowedLink(link).ok).toBe(false);
  });

  it("refuses a missing link", () => {
    expect(matchesAllowedLink(undefined).ok).toBe(false);
  });
});

describe("the sink's operations", () => {
  it("has exactly the operations of IOS_OPERATIONS, and no others", () => {
    // The interface lives in types.ts (next to the compile-time guard); sim.ts implements it and cannot add to it.
    const text = fs.readFileSync(path.join(IOS_DIR, "types.ts"), "utf8");
    const start = text.indexOf("export interface Sim {");
    expect(start, "types.ts must declare export interface Sim").toBeGreaterThanOrEqual(0);
    const end = text.indexOf("\n}", start);
    const body = text.slice(start, end);
    const methods = [...body.matchAll(/^ {2}(\w+)\s*\(/gmu)].map((match) => match[1] ?? "");
    expect([...methods].sort()).toEqual([...IOS_OPERATIONS].sort());
  });

  it.skipIf(!fs.existsSync(SIM_FILE))(
    "sim.ts returns the interface of types.ts and declares none",
    () => {
      const text = fs.readFileSync(SIM_FILE, "utf8");
      expect(text).not.toMatch(/export interface Sim\b/u);
      expect(text).toMatch(/Promise<Sim>|\): Sim\b/u);
    },
  );

  it("has no duplicate operation names", () => {
    expect(new Set(IOS_OPERATIONS).size).toBe(IOS_OPERATIONS.length);
  });

  it.each(NEVER_OPERATIONS)("does not name the never-exposed operation %s", (name) => {
    expect(IOS_OPERATIONS as readonly string[]).not.toContain(name);
  });

  it("names only operations of IOS_OPERATIONS in the argument table", () => {
    const names = new Set(ALLOWED.map(([, , operation]) => operation));
    for (const operation of names) {
      const known = [...IOS_OPERATIONS, ...DEBUG_LOG_OPERATIONS] as readonly string[];
      expect(known, operation).toContain(operation);
    }
  });
});

describe("the source files under src/ios", () => {
  it("finds the source files of the module", () => {
    expect(listSourceFiles()).toContain("types.ts");
  });

  it("imports child processes, the network and file writes only where the allowlist says", () => {
    const found: string[] = [];
    for (const file of listSourceFiles()) {
      const source = fs.readFileSync(path.join(IOS_DIR, ...file.split("/")), "utf8");
      found.push(...violations(file, source));
    }
    expect(found).toEqual([]);
  });

  it("ignores a forbidden name in a comment or a string", () => {
    const source = [
      '// import { spawn } from "node:child_process";',
      "/* await fetch(url); writeFile(p, d); */",
      'const text = "fetch(url) and writeFile(p)";',
    ].join("\n");
    expect(violations("device.ts", source)).toEqual([]);
  });

  it("flags a forbidden import, a dynamic import, a require and a call", () => {
    expect(violations("device.ts", 'import { spawn } from "node:child_process";')).not.toEqual([]);
    expect(violations("tree.ts", 'const net = await import("node:net");')).not.toEqual([]);
    expect(violations("tree.ts", 'const http = require("http");')).not.toEqual([]);
    expect(violations("guard.ts", "await fetch(url);")).not.toEqual([]);
  });

  it("allows a write only in helper-build.ts and sim.ts", () => {
    const write = 'import { writeFile } from "node:fs/promises";\nawait writeFile(p, data);';
    expect(violations("helper-build.ts", write)).toEqual([]);
    expect(violations("sim.ts", write)).toEqual([]);
    expect(violations("helper-client.ts", write)).not.toEqual([]);
    expect(violations("scheme.ts", "await fs.promises.rm(p);")).not.toEqual([]);
  });

  it("allows a network connection only in sim.ts and helper-client.ts", () => {
    expect(violations("helper-client.ts", 'import http from "node:http";')).toEqual([]);
    expect(violations("tree.ts", 'import http from "node:http";')).not.toEqual([]);
  });

  it("allows a child process only in sim.ts", () => {
    expect(violations("sim.ts", 'import { spawn } from "node:child_process";')).toEqual([]);
    expect(
      violations("helper-client.ts", 'import { spawn } from "node:child_process";'),
    ).not.toEqual([]);
  });
});

describe("the debug log's constants", () => {
  it("are the two debug keys and the three launch arguments of research 12, as the list has them", () => {
    expect(DEBUG_DEFAULT_KEYS).toEqual([
      "/google/firebase/debug_mode",
      "/google/measurement/debug_mode",
    ]);
    expect(DEBUG_LAUNCH_ARGUMENTS).toEqual([
      "-FIRAnalyticsDebugEnabled",
      "-FIRDebugEnabled",
      "-FIRAnalyticsVerboseLoggingEnabled",
    ]);
  });
});

describe("the argument-list matcher", () => {
  it.each(ALLOWED)("allows %s %j", (file, args, operation) => {
    const result = matchesAllowedCommand(file, args);
    expect(result).toEqual({ ok: true, operation });
  });

  it.each(REFUSED)("refuses %s", (_label, file, args) => {
    const result = matchesAllowedCommand(file, args);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason.length).toBeGreaterThan(0);
  });

  it.each(
    NEVER_OPERATIONS.filter((name) => !["raw", "command", "run", "exec", "shell"].includes(name)),
  )("refuses the simctl verb %s", (verb) => {
    expect(matchesAllowedCommand("xcrun", ["simctl", verb, UDID]).ok).toBe(false);
  });

  it("refuses a file that is not xcrun or xcodebuild, whatever the arguments", () => {
    expect(matchesAllowedCommand("sh", ["-c", "simctl list devices -j"]).ok).toBe(false);
  });
});
