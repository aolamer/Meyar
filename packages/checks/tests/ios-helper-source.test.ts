import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { HELPER_ROUTES } from "../src/ios/helper-client.js";
import { REFUSED_SCHEMES } from "../src/ios/scheme.js";

// Text checks over helper-ios/, the XCUITest runner's Swift source. They read files only, so they run the same on
// Linux and Windows. Every read normalises line endings, so a Windows checkout counts the same lines.

const ROOT = path.resolve(import.meta.dirname, "../../..");
const HELPER = path.join(ROOT, "helper-ios");
const CONTRACT = path.join(ROOT, "specs", "005-ios-app-testing", "contracts", "helper-protocol.md");
const SOURCE_DIR = "Sources/MeyarHelper/";
const SERVER = `${SOURCE_DIR}Server.swift`;
const ROUTES = `${SOURCE_DIR}Routes.swift`;
const STATE = `${SOURCE_DIR}State.swift`;
const TEST_FILE = "Tests/MeyarHelperTests.swift";
const SOURCES_LINE_LIMIT = 650;
const TEST_LINE_LIMIT = 40;

// What each Swift file may import. Only Server.swift may touch the network.
const IMPORT_ALLOWLIST: Record<string, string[]> = {
  [SERVER]: ["Foundation", "Network"],
  [ROUTES]: ["Foundation", "XCTest"],
  [`${SOURCE_DIR}Snapshot.swift`]: ["Foundation", "XCTest"],
  [STATE]: ["Foundation", "UIKit", "XCTest"],
  [TEST_FILE]: ["Foundation", "XCTest"],
};

// Names of networking, file, pasteboard, keychain and private-data APIs that no file may mention at all.
const FORBIDDEN_NAMES = [
  "Security",
  "SecItem",
  "Keychain",
  "UIPasteboard",
  "NSPasteboard",
  "FileManager",
  "contentsOf",
  "fileURLWithPath",
  "URLSession",
  "CFNetwork",
  "Contacts",
  "Photos",
  "CoreLocation",
  "HealthKit",
];
const FORBIDDEN_NAME_RE = new RegExp(`\\b(?:${FORBIDDEN_NAMES.join("|")})\\b`, "g");

// Addresses that would bind every interface.
const ANY_ADDRESS_RE = /0\.0\.0\.0|IPv4Address\.any|IPv6Address\.any|INADDR_ANY|"(?:::|\[::\])"/g;

// A reverse-DNS bundle identifier written as a string literal.
const BUNDLE_ID_RE = /"[a-z][a-z0-9]*(\.[A-Za-z][A-Za-z0-9-]*){2,}"/g;
// The helper's own identifier is allowed everywhere. The app under test is named by MEYAR_APP, not written here.
const OWN_BUNDLE_ID = "dev.meyar.helper";
const SPRINGBOARD = "com.apple.springboard";

// A call to a logging function, or a method on a Logger held in a variable. The opening parenthesis ends the match.
const LOG_CALL_RE =
  /(?<![\w.])(?:print|NSLog|os_log|Logger)\s*\(|\w*[Ll]og\w*\.(?:debug|info|notice|error|fault|warning|critical|log|trace)\s*\(/g;
// The only values a log call may interpolate or name: a route name, a method, a status code and a path.
const LOG_VALUES = ["route", "method", "status", "path"];

// The only key the helper names is delete. Digits, plus signs and delete are the only keys it sends.
const KEY_RE = /\btypeKey\b|XCUIKeyboardKey\.(\w+)|\.tab\b|\.return\b/g;

// Phrases the README must contain in its "never" list, each as a case-insensitive pattern with a label for reports.
const README_PHRASES: [RegExp, string][] = [
  [/\bnever\b/i, "never"],
  [/\blogs?\b/i, "logs"],
  [/pasteboard/i, "pasteboard"],
  [/keychain/i, "keychain"],
  [/app other than/i, "other app"],
];

const normalise = (text: string): string => text.replace(/\r\n/g, "\n");

function lineCount(text: string): number {
  const lines = normalise(text).split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines.length;
}

// Every text file of helper-ios that the rules read, keyed by its path from helper-ios/ with forward slashes.
function helperFiles(): Map<string, string> {
  const files = new Map<string, string>();
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(swift|md|yml|template)$/.test(entry.name)) {
        const key = path.relative(HELPER, full).split(path.sep).join("/");
        files.set(key, normalise(fs.readFileSync(full, "utf8")));
      }
    }
  };
  walk(HELPER);
  return files;
}

// The "METHOD path" pairs the Swift source registers, read from `case ("GET", "/health"):` lines.
function registeredRoutes(sources: ReadonlyMap<string, string>): string[] {
  const found: string[] = [];
  for (const text of sources.values()) {
    for (const m of text.matchAll(/case\s*\(\s*"([A-Z]+)"\s*,\s*"([^"]+)"\s*\)/g)) {
      found.push(`${m[1]} ${m[2]}`);
    }
  }
  if (found.length === 0) {
    throw new Error(
      'no route found: the Swift sources must register routes as case ("GET", "/health") lines',
    );
  }
  return found;
}

// The "METHOD path" pairs in the table of section 4 of the contract.
function contractRoutes(markdown: string): string[] {
  const text = normalise(markdown);
  const section = /^## 4\. [\s\S]*?(?=^## 5\.)/m.exec(text)?.[0] ?? "";
  const routes = [...section.matchAll(/^\|\s*`(GET|POST) ([^`]+)`/gm)].map(
    (m) => `${m[1]} ${m[2]}`,
  );
  if (routes.length === 0) throw new Error("no route found in section 4 of the contract");
  return routes;
}

function routeFindings(registered: string[], expected: string[]): string[] {
  const have = new Set(registered);
  const want = new Set(expected);
  return [
    ...expected.filter((route) => !have.has(route)).map((route) => `missing ${route}`),
    ...registered.filter((route) => !want.has(route)).map((route) => `unlisted ${route}`),
  ];
}

function importsOf(text: string): string[] {
  return [...text.matchAll(/^\s*(?:@\w+\s+)?import\s+(\w+)/gm)].map((m) => m[1] ?? "");
}

function importFindings(sources: ReadonlyMap<string, string>): string[] {
  const out: string[] = [];
  for (const [file, text] of sources) {
    const allowed = IMPORT_ALLOWLIST[file];
    if (allowed === undefined) {
      out.push(`${file} is not in the import allowlist`);
      continue;
    }
    for (const name of importsOf(text)) {
      if (!allowed.includes(name)) out.push(`${file} imports ${name}`);
    }
  }
  return out;
}

function keyFindings(file: string, text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(KEY_RE)) {
    if (m[1] !== "delete") out.push(`${file} names key ${m[0]}`);
  }
  return out;
}

function forbiddenNameFindings(sources: ReadonlyMap<string, string>): string[] {
  const out: string[] = [];
  for (const [file, text] of sources) {
    for (const m of text.matchAll(FORBIDDEN_NAME_RE)) out.push(`${file} names ${m[0]}`);
  }
  return out;
}

function bindFindings(sources: ReadonlyMap<string, string>): string[] {
  const out: string[] = [];
  const server = sources.get(SERVER) ?? "";
  if (!/127\.0\.0\.1|IPv4Address\.loopback/.test(server)) {
    out.push(`${SERVER} does not bind the loopback address`);
  }
  for (const [file, text] of sources) {
    for (const m of text.matchAll(ANY_ADDRESS_RE)) out.push(`${file} names any-address ${m[0]}`);
  }
  return out;
}

function bundleFindings(file: string, text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(BUNDLE_ID_RE)) {
    const id = m[0].slice(1, -1);
    if (id === OWN_BUNDLE_ID) continue;
    if (id === SPRINGBOARD && file === STATE) continue;
    out.push(`${file} names bundle identifier ${id}`);
  }
  return out;
}

function lineCountOf(sources: ReadonlyMap<string, string>, file: string): number {
  return lineCount(sources.get(file) ?? "");
}

function sizeFindings(sources: ReadonlyMap<string, string>): string[] {
  const out: string[] = [];
  let total = 0;
  for (const [file, text] of sources) {
    if (file.startsWith(SOURCE_DIR)) total += lineCount(text);
  }
  if (total >= SOURCES_LINE_LIMIT) {
    out.push(`the four sources total ${total} lines, limit under ${SOURCES_LINE_LIMIT}`);
  }
  if (!sources.has(TEST_FILE)) {
    out.push(`${TEST_FILE} is missing`);
  } else if (lineCountOf(sources, TEST_FILE) >= TEST_LINE_LIMIT) {
    out.push(
      `${TEST_FILE} has ${lineCountOf(sources, TEST_FILE)} lines, limit under ${TEST_LINE_LIMIT}`,
    );
  }
  return out;
}

// The text between an opening parenthesis and its match, skipping anything inside string literals.
function argumentText(text: string, open: number): string | undefined {
  let depth = 0;
  let inString = false;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
    } else if (c === "(") {
      depth++;
    } else if (c === ")") {
      depth--;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  return undefined;
}

function loggingFindings(file: string, text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(LOG_CALL_RE)) {
    const name = m[0].replace(/\s*\($/, "");
    const where = `${file}: ${name} call`;
    const args = argumentText(text, (m.index ?? 0) + m[0].length - 1);
    if (args === undefined) {
      out.push(`${where} is not closed`);
      continue;
    }
    for (const interpolation of args.matchAll(/\\\(([^)]*)\)/g)) {
      const value = (interpolation[1] ?? "").trim();
      if (!LOG_VALUES.includes(value)) out.push(`${where} interpolates ${value}`);
    }
    // Outside the string literals, the only words allowed are the route name, method, status and path.
    const bare = args.replace(/"(?:\\.|[^"\\])*"/g, " ");
    for (const word of bare.matchAll(/[A-Za-z_]\w*/g)) {
      if (!LOG_VALUES.includes(word[0])) out.push(`${where} takes ${word[0]}`);
    }
  }
  return out;
}

function readmeFindings(text: string): string[] {
  return README_PHRASES.filter(([pattern]) => !pattern.test(text)).map(
    ([, label]) => `README.md does not say "${label}"`,
  );
}

const FILES = helperFiles();
const SWIFT = new Map([...FILES].filter(([file]) => file.endsWith(".swift")));
const README = FILES.get("README.md") ?? "";

describe("the helper's route table", () => {
  it("the registered routes equal the contract's section 4", () => {
    const expected = contractRoutes(fs.readFileSync(CONTRACT, "utf8"));
    expect(routeFindings(registeredRoutes(SWIFT), expected)).toEqual([]);
  });

  it("no Swift file imports a network, file, pasteboard or keychain API outside the allowlist", () => {
    expect([...importFindings(SWIFT), ...forbiddenNameFindings(SWIFT)]).toEqual([]);
  });

  it("the helper binds 127.0.0.1 and never an any-address", () => {
    expect(bindFindings(SWIFT)).toEqual([]);
  });

  it("no file names a bundle identifier except the helper's own and SpringBoard in State.swift", () => {
    const findings = [...FILES].flatMap(([file, text]) => bundleFindings(file, text));
    expect(findings).toEqual([]);
  });

  it("the four sources are under 650 lines and the Swift test file is under 40", () => {
    expect(sizeFindings(SWIFT)).toEqual([]);
  });

  it("no log call takes anything but a route name, method, status or path", () => {
    expect([...SWIFT].flatMap(([file, text]) => loggingFindings(file, text))).toEqual([]);
  });

  it("the README says what the helper never does: logs, pasteboard, keychain and other apps", () => {
    expect(readmeFindings(README)).toEqual([]);
  });

  it("no Swift file names a key but delete: digits, plus signs and delete are the only keys sent", () => {
    expect([...SWIFT].flatMap(([file, text]) => keyFindings(file, text))).toEqual([]);
  });
});

describe("each detector catches what it claims", () => {
  it("reads routes in the case form and fails loudly when there are none", () => {
    const swift = new Map([
      [
        ROUTES,
        `switch (request.method, request.path) {\ncase ("GET", "/health"):\ncase ("POST", "/tap"):`,
      ],
    ]);
    expect(registeredRoutes(swift)).toEqual(["GET /health", "POST /tap"]);
    expect(() => registeredRoutes(new Map([[ROUTES, "let x = 1"]]))).toThrow(/no route found/);
  });

  it("reads the section 4 table of the contract", () => {
    const markdown = [
      "## 4. Routes",
      "| Route | Does |",
      "|---|---|",
      "| `GET /health` | x |",
      "| `POST /tap` `{ x }` | y |",
      "## 5. Never",
      "| `GET /not-a-route` | z |",
    ].join("\n");
    expect(contractRoutes(markdown)).toEqual(["GET /health", "POST /tap"]);
    expect(routeFindings(["GET /health"], ["GET /health", "POST /tap"])).toEqual([
      "missing POST /tap",
    ]);
    expect(routeFindings(["GET /x"], ["GET /health"])).toEqual([
      "missing GET /health",
      "unlisted GET /x",
    ]);
  });

  it("flags a bad import and a file outside the allowlist", () => {
    const swift = new Map([
      [ROUTES, "import Foundation\nimport Network"],
      [`${SOURCE_DIR}Extra.swift`, "import XCTest"],
    ]);
    expect(importFindings(swift)).toEqual([
      `${ROUTES} imports Network`,
      `${SOURCE_DIR}Extra.swift is not in the import allowlist`,
    ]);
    expect(forbiddenNameFindings(new Map([[ROUTES, "let p = UIPasteboard.general"]]))).toEqual([
      `${ROUTES} names UIPasteboard`,
    ]);
  });

  it("flags an any-address bind and a missing loopback bind", () => {
    const good = new Map([[SERVER, "let h = IPv4Address.loopback"]]);
    expect(bindFindings(good)).toEqual([]);
    const bad = new Map([[SERVER, 'let h = "0.0.0.0"']]);
    expect(bindFindings(bad)).toEqual([
      `${SERVER} does not bind the loopback address`,
      `${SERVER} names any-address 0.0.0.0`,
    ]);
  });

  it("allows the helper's own bundle identifier everywhere and SpringBoard only in State.swift", () => {
    expect(bundleFindings(ROUTES, '"dev.meyar.helper"')).toEqual([]);
    expect(bundleFindings(STATE, '"com.apple.springboard"')).toEqual([]);
    expect(bundleFindings(ROUTES, '"com.apple.springboard"')).toEqual([
      `${ROUTES} names bundle identifier com.apple.springboard`,
    ]);
  });

  it("counts a 650-line source set as too long and a 40-line test file as too long", () => {
    const long = new Map([
      [SERVER, "x\n".repeat(650)],
      [TEST_FILE, "x\n".repeat(10)],
    ]);
    expect(sizeFindings(long)).toEqual(["the four sources total 650 lines, limit under 650"]);
    const tall = new Map([
      [SERVER, "x\n".repeat(499)],
      [TEST_FILE, "x\n".repeat(40)],
    ]);
    expect(sizeFindings(tall)).toEqual([`${TEST_FILE} has 40 lines, limit under 40`]);
    const ok = new Map([
      [SERVER, "x\n".repeat(499)],
      [TEST_FILE, "x\n".repeat(39)],
    ]);
    expect(sizeFindings(ok)).toEqual([]);
  });

  it("flags a log line that leaks a token, and allows a route name and a status", () => {
    expect(loggingFindings(ROUTES, String.raw`print("\(token)")`)).toEqual([
      `${ROUTES}: print call interpolates token`,
    ]);
    expect(loggingFindings(ROUTES, String.raw`print("\(route) \(status)")`)).toEqual([]);
    expect(loggingFindings(ROUTES, `NSLog("%@", body)`)).toEqual([
      `${ROUTES}: NSLog call takes body`,
    ]);
  });

  it("flags a named key other than delete", () => {
    expect(keyFindings(ROUTES, "typeText(XCUIKeyboardKey.delete.rawValue)")).toEqual([]);
    expect(keyFindings(ROUTES, "typeKey(.tab)\nXCUIKeyboardKey.return")).toEqual([
      `${ROUTES} names key typeKey`,
      `${ROUTES} names key .tab`,
      `${ROUTES} names key XCUIKeyboardKey.return`,
    ]);
  });

  it("flags a README that leaves out one of the never-phrases", () => {
    expect(
      readmeFindings("It never logs, touches the pasteboard, keychain or any app other than it."),
    ).toEqual([]);
    expect(readmeFindings("It never does anything.")).toEqual([
      'README.md does not say "logs"',
      'README.md does not say "pasteboard"',
      'README.md does not say "keychain"',
      'README.md does not say "other app"',
    ]);
  });
});

describe("the helper and the Mac agree on what is refused and how long a call may take", () => {
  const routes = SWIFT.get(ROUTES) ?? "";

  it("refuses, in Swift, the very schemes the Mac refuses even when declared", () => {
    const literal =
      /static let refusedSchemes: Set<String> = Set\("([^"]+)"/u.exec(routes)?.[1] ?? "";
    expect(literal.split(" ").sort()).toEqual([...REFUSED_SCHEMES].sort());
  });

  it("opens no link before it has looked at the refused list", () => {
    expect(routes).toMatch(/declared\.contains\(scheme\), !refusedSchemes\.contains\(scheme\)/u);
  });

  it("answers a call past its deadline `late` once it has started, and `busy` while it has not", () => {
    expect(routes).toContain('"reason": "late"');
    expect(routes).toMatch(/return started \? late\(\) : busy\(\)/u);
  });

  it("is waited for by the Mac longer than its own deadline, for every route that waits on the app", () => {
    const deadlineOf = (route: string): number => {
      const block = new RegExp(
        `case \\("(?:GET|POST)", "${route}"\\):[\\s\\S]*?MainThread\\.run\\(seconds: (\\d+)`,
        "u",
      );
      return Number(block.exec(routes)?.[1] ?? Number.NaN);
    };
    const waits: ReadonlyArray<readonly [route: string, key: keyof typeof HELPER_ROUTES]> = [
      ["/state", "state"],
      ["/snapshot", "snapshot"],
      ["/tap", "tap"],
      ["/leave-field", "leaveField"],
      ["/activate", "activate"],
      ["/open", "open"],
    ];
    for (const [route, key] of waits) {
      const helperSeconds = deadlineOf(route);
      expect(Number.isFinite(helperSeconds), route).toBe(true);
      expect(HELPER_ROUTES[key].timeoutMs, route).toBeGreaterThan(helperSeconds * 1000);
    }
    // A swipe: the helper waits 5 s and the swipe's duration, the Mac 7 s and the duration.
    expect(routes).toMatch(/MainThread\.run\(seconds: 5 \+ Double\(ms\) \/ 1000\)/u);
    expect(HELPER_ROUTES.swipe.timeoutMs).toBeGreaterThan(5_000);
  });
});
