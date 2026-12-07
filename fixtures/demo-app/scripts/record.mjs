#!/usr/bin/env node
// Spike recorder (research.md section 20). Runs the thirteen checks against ONE running Android emulator that already
// has the spike app installed, with raw adb, and writes every raw output under --out. It is a fixture script, not the
// product: it installs nothing, reboots nothing, clears nothing and types only digits and `+`. The one setting it
// changes is the night mode, in fact 14, and it puts it back: the product's sink has no setter, so this is the only
// way to see every word the device prints for it.
//
//   node fixtures/demo-app/scripts/record.mjs --serial emulator-5554 [--out DIR] [--package PKG] [--ping-port 4199] [--runs 20]
//   node fixtures/demo-app/scripts/record.mjs --self-test

import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  centreOf,
  decodeXmlEntities,
  deviceState,
  findNodes,
  findOnPath,
  firstIsLeftOfSecond,
  focusLines,
  isQemu,
  isSafeUri,
  isTypeableText,
  isValidPackage,
  isValidPort,
  isValidSerial,
  parseBounds,
  parseNodes,
  pngSize,
  quoteForDeviceShell,
  redactHostPaths,
  settled,
  stats,
  withoutRotation,
} from "./record-lib.mjs";

const DEFAULTS = {
  out: "fixtures/demo-app/recorded",
  package: "dev.meyar.demo.store",
  pingPort: 4199,
  runs: 20,
};
const SPIKE_URI = "meyardemo://spike";
const ADB_TIMEOUT_MS = 20_000;
const TOOL_TIMEOUT_MS = 120_000;
const TIME_CAP_MS = 10 * 60_000;
const SETTLE_GAP_MS = 400;
const SETTLE_WINDOW_MS = 10_000;
const MAX_BUFFER = 64 * 1024 * 1024;
const PREFLIGHT_PROPS = [
  "ro.build.version.release",
  "ro.build.version.sdk",
  "ro.boot.qemu",
  "ro.kernel.qemu",
  "persist.sys.locale",
  "ro.product.locale",
];
const SETTINGS_READS = [
  ["system", "font_scale"],
  ["global", "window_animation_scale"],
  ["global", "transition_animation_scale"],
  ["global", "animator_duration_scale"],
];
const TAGS = [
  "row",
  "row_first",
  "row_second",
  "field_mobile",
  "btn_ok",
  "ping_result",
  "open_settings",
];
const ATTRIBUTES_OF_INTEREST = [
  "resource-id",
  "drawing-order",
  "hint",
  "class",
  "text",
  "content-desc",
  "bounds",
  "clickable",
  "focusable",
  "focused",
  "enabled",
  "password",
  "scrollable",
  "package",
];

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Runs a program without a shell. Never rejects: the caller reads the code, the timeout flag and the output. */
function runCmd(
  file,
  args,
  { timeoutMs = ADB_TIMEOUT_MS, deadline = Number.POSITIVE_INFINITY } = {},
) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) {
    return Promise.resolve({
      code: 1,
      timedOut: false,
      spawnError: "time cap reached",
      stdout: Buffer.alloc(0),
      stderr: "",
    });
  }
  const timeout = Math.min(timeoutMs, remaining);
  return new Promise((done) => {
    execFile(
      file,
      args,
      { timeout, maxBuffer: MAX_BUFFER, encoding: "buffer", windowsHide: true },
      (err, stdout, stderr) => {
        const timedOut = Boolean(err?.killed);
        const spawnError = err && typeof err.code === "string" ? err.message : null;
        const code = err ? (typeof err.code === "number" ? err.code : 1) : 0;
        done({
          code,
          timedOut,
          spawnError,
          stdout: stdout ?? Buffer.alloc(0),
          stderr: String(stderr ?? ""),
        });
      },
    );
  });
}

const textOf = (result) => result.stdout.toString("utf8");

function lastLine(text) {
  const lines = text.trimEnd().split("\n");
  return lines[lines.length - 1];
}

function requireRun(result, what) {
  if (result.timedOut) {
    throw new Error(`${what} timed out after ${ADB_TIMEOUT_MS} ms`);
  }
  if (result.spawnError) {
    throw new Error(`${what} could not run: ${result.spawnError}`);
  }
}

function fail(code, message) {
  process.stderr.write(`record: ${message}\n`);
  process.exitCode = code;
}

// ---------------------------------------------------------------------------------------------------------------------
// Self-test: pure helpers only, no device.

function selfTestCases() {
  const cases = [];
  const check = (name, actual, expected) => {
    const same = JSON.stringify(actual) === JSON.stringify(expected);
    cases.push({
      name,
      ok: same,
      detail: same ? "" : `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    });
  };

  check("serial guard accepts emulator-5554", isValidSerial("emulator-5554"), true);
  check("serial guard rejects 192.168.1.9:5555", isValidSerial("192.168.1.9:5555"), false);
  check("serial guard rejects R58M123ABC", isValidSerial("R58M123ABC"), false);
  check("serial guard rejects emulator-", isValidSerial("emulator-"), false);
  check("serial guard rejects emulator-5554x", isValidSerial("emulator-5554x"), false);
  check("serial guard rejects a missing serial", isValidSerial(undefined), false);

  check("package name accepts dev.meyar.demo.store", isValidPackage("dev.meyar.demo.store"), true);
  check("package name rejects a shell fragment", isValidPackage("dev.x; rm -rf /"), false);
  check("port accepts 4199 and refuses 0", [isValidPort(4199), isValidPort(0)], [true, false]);

  check("bounds parse to numbers", parseBounds("[100,200][300,400]"), [100, 200, 300, 400]);
  check("bounds refuse a malformed value", parseBounds("[100,200]"), null);
  check("centre of a box", centreOf([100, 200, 300, 400]), [200, 300]);
  check("first box left of second", firstIsLeftOfSecond([0, 0, 10, 10], [50, 0, 60, 10]), true);

  const png = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
  png.writeUInt32BE(13, 8);
  png.write("IHDR", 12, "ascii");
  png.writeUInt32BE(3, 16);
  png.writeUInt32BE(2, 20);
  check("PNG size reads the IHDR width and height", pngSize(png), { width: 3, height: 2 });
  check(
    "PNG size refuses a non-PNG buffer",
    pngSize(Buffer.from("not a png at all, just text")),
    null,
  );

  check("median, min and max of an odd list", stats([5, 1, 3]), {
    count: 3,
    min: 1,
    median: 3,
    max: 5,
  });
  check("median of an even list averages the middle pair", stats([1, 2, 3, 4]).median, 2.5);
  check("stats of an empty list are null", stats([]), {
    count: 0,
    min: null,
    median: null,
    max: null,
  });

  const uri = `meyardemo://spike?ltr=1&x="a'b" $(echo no)`;
  const quoted = quoteForDeviceShell(uri);
  const roundTrip = execFileSync("/bin/sh", ["-c", `printf %s ${quoted}`]).toString("utf8");
  check("shell quoting round-trips a URI with & ? quotes and a substitution", roundTrip, uri);
  check("shell quoting leaves a plain word alone", quoteForDeviceShell("input"), "input");
  check("shell quoting leaves digits and plus alone", quoteForDeviceShell("+966"), "+966");

  check("typeable text accepts digits and plus", isTypeableText("+966"), true);
  check("typeable text refuses letters", isTypeableText("abc"), false);
  check("typeable text refuses an empty string", isTypeableText(""), false);

  check("deep link accepts meyardemo://spike?ping=1", isSafeUri("meyardemo://spike?ping=1"), true);
  check("deep link refuses intent:", isSafeUri("intent://x#Intent;end"), false);
  check("deep link refuses javascript:", isSafeUri("javascript://x"), false);
  check("deep link refuses file:", isSafeUri("file:///sdcard/x"), false);
  check("deep link refuses a space", isSafeUri("meyardemo://spike x"), false);

  check("XML entities decode", decodeXmlEntities("&quot;x&amp;y&#10;"), '"x&y\n');

  const xml =
    '<hierarchy><node index="0" text="" resource-id="row" bounds="[0,0][10,10]" rotation="0"/>' +
    '<node resource-id="dev.meyar.demo.store:id/btn_ok" text="OK" bounds="[1,2][3,4]"/></hierarchy>';
  check("nodes parse with their attributes", parseNodes(xml)[1].text, "OK");
  check(
    "a bare resource-id and a prefixed one both match",
    [findNodes(xml, "row").length, findNodes(xml, "btn_ok").length],
    [1, 1],
  );
  check(
    "settled ignores the rotation attribute",
    settled(xml, xml.replace('rotation="0"', 'rotation="90"')),
    true,
  );
  check("settled is false for different content", settled(xml, xml.replace("OK", "No")), false);
  check(
    "settled is false for a dump that is not a dump",
    settled("ERROR: could not get idle state.", "ERROR"),
    false,
  );
  check("rotation is removed", withoutRotation('<a rotation="1" b="2"/>'), '<a b="2"/>');

  check(
    "focus lines are extracted from dumpsys text",
    focusLines(
      "  mCurrentFocus=Window{1 u0 dev.meyar.demo.store/.MainActivity}\n  mFocusedApp=ActivityRecord{x}\n  other=1",
    ),
    [
      "mCurrentFocus=Window{1 u0 dev.meyar.demo.store/.MainActivity}",
      "mFocusedApp=ActivityRecord{x}",
    ],
  );
  check(
    "device state is read from adb devices -l",
    deviceState("List of devices attached\nemulator-5554 device product:sdk\n", "emulator-5554"),
    "device",
  );
  check(
    "an unlisted serial has no state",
    deviceState("List of devices attached\n", "emulator-5554"),
    null,
  );
  check("QEMU flag reads ro.boot.qemu", isQemu({ "ro.boot.qemu": "1" }), true);
  check(
    "QEMU flag refuses a physical device",
    isQemu({ "ro.boot.qemu": "0", "ro.kernel.qemu": "" }),
    false,
  );
  check(
    "the adb host path is redacted",
    redactHostPaths("Android Debug Bridge version 1.0.41\nInstalled as /usr/bin/adb\n"),
    "Android Debug Bridge version 1.0.41\nInstalled as <redacted>\n",
  );
  return cases;
}

function runSelfTest() {
  const cases = selfTestCases();
  let failed = 0;
  for (const c of cases) {
    if (c.ok) {
      process.stdout.write(`ok    ${c.name}\n`);
    } else {
      failed += 1;
      process.stdout.write(`FAIL  ${c.name}: ${c.detail}\n`);
    }
  }
  process.stdout.write(`self-test: ${cases.length - failed} of ${cases.length} passed\n`);
  return failed === 0 ? 0 : 1;
}

// ---------------------------------------------------------------------------------------------------------------------
// Device session.

function createSession({ serial, pkg, outDir, deadline }) {
  const adbWith = (args, opts) => runCmd("adb", ["-s", serial, ...args], { deadline, ...opts });
  const shell = (...parts) => adbWith(["shell", ...parts.map(quoteForDeviceShell)]);
  const shellText = async (what, ...parts) => {
    const result = await shell(...parts);
    requireRun(result, what);
    return textOf(result);
  };
  const dumpTty = async () => {
    const result = await adbWith(["exec-out", "uiautomator", "dump", "/dev/tty"]);
    requireRun(result, "uiautomator dump");
    return textOf(result);
  };
  const waitSettled = async (maxMs = SETTLE_WINDOW_MS) => {
    const until = Date.now() + maxMs;
    let previous = await dumpTty();
    while (Date.now() < until) {
      await sleep(SETTLE_GAP_MS);
      const current = await dumpTty();
      if (settled(previous, current)) {
        return { ok: true, xml: current };
      }
      previous = current;
    }
    return { ok: false, xml: previous };
  };
  // The MAIN/LAUNCHER form did not resolve on API 36 (recorded in fact 06), so the app is started by its deep link.
  const startLauncher = () => openUri(SPIKE_URI);
  const openUri = (uri) => {
    if (!isSafeUri(uri)) {
      throw new Error("refused: deep link failed the URI check");
    }
    return shellText(
      "am start (view)",
      "am",
      "start",
      "-W",
      "-a",
      "android.intent.action.VIEW",
      "-d",
      uri,
      pkg,
    );
  };
  const forceStop = () => shellText("am force-stop", "am", "force-stop", pkg);
  const tap = (x, y) => {
    if (!Number.isInteger(x) || !Number.isInteger(y)) {
      throw new Error("refused: tap coordinates must be integers");
    }
    return shellText("input tap", "input", "tap", String(x), String(y));
  };
  const keyevent = (name) => shellText(`input keyevent ${name}`, "input", "keyevent", name);
  const typeDigits = (text) => {
    if (!isTypeableText(text)) {
      throw new Error("refused: only digits and + can be typed");
    }
    return shellText("input text", "input", "text", text);
  };
  const windowDisplays = async () =>
    shellText("dumpsys window displays", "dumpsys", "window", "displays");
  const resetApp = async () => {
    await forceStop();
    await startLauncher();
    await waitSettled();
  };
  return {
    serial,
    pkg,
    outDir,
    deadline,
    adbWith,
    shell,
    shellText,
    dumpTty,
    waitSettled,
    startLauncher,
    openUri,
    forceStop,
    tap,
    keyevent,
    typeDigits,
    windowDisplays,
    resetApp,
  };
}

/** Tap the centre of the first node with the tag; throws when the tag is not on screen. */
function centreOfTag(xml, tag) {
  const node = findNodes(xml, tag)[0];
  if (!node) {
    throw new Error(`${tag} is not on screen`);
  }
  const bounds = parseBounds(node.bounds);
  if (!bounds) {
    throw new Error(`${tag} has no readable bounds`);
  }
  return centreOf(bounds);
}

function boundsOfTag(xml, tag) {
  const node = findNodes(xml, tag)[0];
  return node ? parseBounds(node.bounds) : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// The recorder.

async function runMain(args) {
  const serial = args.serial;
  const pkg = args.package ?? DEFAULTS.package;
  const pingPort = args["ping-port"] === undefined ? DEFAULTS.pingPort : Number(args["ping-port"]);
  const runs = args.runs === undefined ? DEFAULTS.runs : Number(args.runs);
  const outDir = resolve(args.out ?? DEFAULTS.out);

  const deadline = Date.now() + TIME_CAP_MS;
  const session = createSession({ serial, pkg, outDir, deadline });
  const {
    adbWith,
    shell,
    shellText,
    dumpTty,
    waitSettled,
    openUri,
    forceStop,
    startLauncher,
    tap,
    keyevent,
    typeDigits,
    windowDisplays,
  } = session;

  const summary = { serial, package: pkg, preflight: { ok: false }, facts: [], timing: null };
  const props = {};
  const timings = { runs: 0, settledRuns: 0, dumpMs: [], screenshotMs: [], settleMs: [] };
  const records = [];

  /** Runs one fact in its own folder. A failure is recorded for that fact and the run goes on. */
  async function runFact(num, name, body, { reset = true } = {}) {
    const dirName = `${num}-${name}`;
    const dir = join(outDir, dirName);
    mkdirSync(dir, { recursive: true });
    const rec = { fact: dirName, ok: true, files: [], notes: [] };
    const save = (file, data) => {
      writeFileSync(join(dir, file), data);
      rec.files.push(`${dirName}/${file}`);
    };
    const note = (text) => rec.notes.push(text);
    try {
      if (Date.now() >= deadline) {
        throw new Error("time cap reached before this fact");
      }
      if (reset) {
        try {
          await session.resetApp();
        } catch (err) {
          note(`reset before this fact failed: ${err.message}`);
        }
      }
      await body({ save, note, dir, dirName });
    } catch (err) {
      rec.ok = false;
      rec.error = String(err?.message ?? err);
    }
    writeFileSync(join(dir, "result.json"), `${JSON.stringify(rec, null, 2)}\n`);
    records.push(rec);
    return rec;
  }

  // 00 preflight: runs first and decides the exit code. Nothing else is run if it fails.
  mkdirSync(outDir, { recursive: true });
  const pre = await runFact(
    "00",
    "preflight",
    async ({ save, note }) => {
      const version = await runCmd("adb", ["version"], { deadline });
      requireRun(version, "adb version");
      save("adb-version.txt", redactHostPaths(textOf(version)));
      const devices = await runCmd("adb", ["devices", "-l"], { deadline });
      requireRun(devices, "adb devices -l");
      save("adb-devices-l.txt", textOf(devices));
      const state = deviceState(textOf(devices), serial);
      note(`serial state in adb devices: ${state}`);
      if (state !== "device") {
        throw new Error(`refused: the serial is not an attached device (state ${state})`);
      }
      for (const key of PREFLIGHT_PROPS) {
        props[key] = (await shellText(`getprop ${key}`, "getprop", key)).trim();
      }
      save("properties.json", `${JSON.stringify(props, null, 2)}\n`);
      if (!isQemu(props)) {
        throw new Error(
          "refused: ro.boot.qemu and ro.kernel.qemu are not 1, so this is not an emulator",
        );
      }
      note(
        `qemu: ${props["ro.boot.qemu"] || props["ro.kernel.qemu"]}; sdk ${props["ro.build.version.sdk"]}`,
      );
      save("wm-size.txt", await shellText("wm size", "wm", "size"));
      for (const [namespace, key] of SETTINGS_READS) {
        const value = (
          await shellText(`settings get ${namespace} ${key}`, "settings", "get", namespace, key)
        ).trim();
        save(`settings-${namespace}-${key}.txt`, `${value}\n`);
      }
    },
    { reset: false },
  );
  summary.preflight.ok = pre.ok;
  if (!pre.ok) {
    summary.facts = records;
    writeFileSync(join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
    fail(2, `preflight failed: ${pre.error}`);
    return;
  }

  // 01 dump: the tty route, the compressed tty route, and the file route with the leftover check.
  await runFact("01", "dump", async ({ save, note }) => {
    const tty = await adbWith(["exec-out", "uiautomator", "dump", "/dev/tty"]);
    requireRun(tty, "uiautomator dump /dev/tty");
    save("dump-tty.txt", textOf(tty));
    note(`tty route trailing line: ${lastLine(textOf(tty))}`);

    const compressed = await adbWith([
      "exec-out",
      "uiautomator",
      "dump",
      "--compressed",
      "/dev/tty",
    ]);
    requireRun(compressed, "uiautomator dump --compressed");
    save("dump-tty-compressed.txt", textOf(compressed));
    note(`compressed tty trailing line: ${lastLine(textOf(compressed))}`);

    const leftoverBefore = await shell("ls", "/sdcard/mdump.xml");
    save(
      "file-ls-before.txt",
      `exit ${leftoverBefore.code}\n${textOf(leftoverBefore)}${leftoverBefore.stderr}`,
    );

    const written = await shell("uiautomator", "dump", "/sdcard/mdump.xml");
    requireRun(written, "uiautomator dump to file");
    save("file-dump-stdout.txt", textOf(written));
    note(`file route trailing line: ${lastLine(textOf(written))}`);

    const cat = await adbWith(["exec-out", "cat", "/sdcard/mdump.xml"]);
    requireRun(cat, "cat of the file dump");
    save("file-dump.xml", textOf(cat));

    const removed = await shell("rm", "/sdcard/mdump.xml");
    save("file-rm.txt", `exit ${removed.code}\n${textOf(removed)}${removed.stderr}`);

    const after = await shell("ls", "/sdcard/mdump.xml");
    const afterText = `${textOf(after)}${after.stderr}`;
    save("file-ls-after-rm.txt", `exit ${after.code}\n${afterText}`);
    const left = after.code === 0 && !/No such file/i.test(afterText);
    note(`file left on the device after rm: ${left}`);
  });

  // 02 attributes: which attributes the tagged nodes carry on the spike screen.
  await runFact("02", "attributes", async ({ save, note }) => {
    await openUri(SPIKE_URI);
    const shot = await waitSettled();
    note(`settled: ${shot.ok}`);
    save("dump.txt", shot.xml);
    const table = {};
    for (const tag of TAGS) {
      const nodes = findNodes(shot.xml, tag);
      if (nodes.length === 0) {
        table[tag] = null;
        note(`${tag}: not on this screen`);
        continue;
      }
      const present = ATTRIBUTES_OF_INTEREST.filter((attr) => attr in nodes[0]);
      table[tag] = { resourceId: nodes[0]["resource-id"], attributes: present };
      note(`${tag} resource-id="${nodes[0]["resource-id"]}" attributes: ${present.join(", ")}`);
    }
    const allAttributes = [
      ...new Set(parseNodes(shot.xml).flatMap((node) => Object.keys(node))),
    ].sort();
    note(`attribute names on every node: ${allAttributes.join(", ")}`);
    save("attributes.json", `${JSON.stringify({ tagged: table, allAttributes }, null, 2)}\n`);
  });

  // 03 tags: which tags exist and in what order, with row_first before row_second in the logical order.
  await runFact("03", "tags", async ({ save, note }) => {
    await openUri(SPIKE_URI);
    const shot = await waitSettled();
    note(`settled: ${shot.ok}`);
    save("dump.txt", shot.xml);
    const nodes = parseNodes(shot.xml);
    const found = {};
    for (const tag of TAGS) {
      const matches = findNodes(shot.xml, tag);
      found[tag] = matches.length;
    }
    const index = (tag) =>
      nodes.findIndex(
        (node) => node["resource-id"] === tag || (node["resource-id"] ?? "").endsWith(`:id/${tag}`),
      );
    const firstIndex = index("row_first");
    const secondIndex = index("row_second");
    const orderOk = firstIndex >= 0 && secondIndex >= 0 && firstIndex < secondIndex;
    note(`counts: ${JSON.stringify(found)}`);
    note(`row_first precedes row_second in document order: ${orderOk}`);
    save(
      "tags.json",
      `${JSON.stringify({ found, rowFirstPrecedesRowSecond: orderOk }, null, 2)}\n`,
    );
  });

  // 04 typing: focus, digits, Tab, clear. The field is tapped again before clearing because Tab moved focus away.
  await runFact("04", "typing", async ({ save, note }) => {
    await openUri(SPIKE_URI);
    const start = await waitSettled();
    const [x, y] = centreOfTag(start.xml, "field_mobile");
    await tap(x, y);
    const afterTap = await waitSettled();
    save("dump-after-tap.txt", afterTap.xml);
    note(`field_mobile focused after tap: ${findNodes(afterTap.xml, "field_mobile")[0]?.focused}`);

    const digits = "0123456789";
    await typeDigits(digits);
    const afterDigits = await waitSettled();
    save("dump-after-digits.txt", afterDigits.xml);
    const typedDigits = findNodes(afterDigits.xml, "field_mobile")[0]?.text ?? "";
    note(`field text after digits: "${typedDigits}"`);

    const plus = "+966";
    await typeDigits(plus);
    const afterPlus = await waitSettled();
    save("dump-after-plus.txt", afterPlus.xml);
    const typedAll = findNodes(afterPlus.xml, "field_mobile")[0]?.text ?? "";
    note(`field text after +966: "${typedAll}"`);

    await keyevent("KEYCODE_TAB");
    const afterTab = await waitSettled();
    save("dump-after-tab.txt", afterTab.xml);
    note(`field_mobile focused after Tab: ${findNodes(afterTab.xml, "field_mobile")[0]?.focused}`);

    const [rx, ry] = centreOfTag(afterTab.xml, "field_mobile");
    await tap(rx, ry);
    const refocused = await waitSettled();
    const focusNow = findNodes(refocused.xml, "field_mobile")[0]?.focused;
    note(`field_mobile focused before clearing: ${focusNow}`);
    if (focusNow !== "true") {
      throw new Error("refused to clear: field_mobile is not focused");
    }
    await keyevent("KEYCODE_MOVE_END");
    const deletes = digits.length + plus.length + 2;
    for (let i = 0; i < deletes; i += 1) {
      await keyevent("KEYCODE_DEL");
    }
    const cleared = await waitSettled();
    save("dump-after-clear.txt", cleared.xml);
    note(
      `field text after clear: "${findNodes(cleared.xml, "field_mobile")[0]?.text ?? ""}" (deletes sent: ${deletes})`,
    );
  });

  // 05 foreground: the window and focus lines for the app, the permission dialog, and Settings.
  await runFact("05", "foreground", async ({ save, note }) => {
    await startLauncher();
    const main = await waitSettled();
    const mainWindows = await windowDisplays();
    save("main-window-displays.txt", mainWindows);
    save("main-dump.txt", main.xml);
    note(`main focus: ${JSON.stringify(focusLines(mainWindows))}`);

    await openUri(`${SPIKE_URI}?permission=1`);
    const permission = await waitSettled();
    const permissionWindows = await windowDisplays();
    save("permission-window-displays.txt", permissionWindows);
    save("permission-dump.txt", permission.xml);
    note(`permission focus: ${JSON.stringify(focusLines(permissionWindows))}`);

    await openUri(`${SPIKE_URI}?settings=1`);
    const beforeSettings = await waitSettled();
    const [sx, sy] = centreOfTag(beforeSettings.xml, "open_settings");
    await tap(sx, sy);
    await sleep(2000);
    const settings = await waitSettled();
    const settingsWindows = await windowDisplays();
    save("settings-window-displays.txt", settingsWindows);
    save("settings-dump.txt", settings.xml);
    note(`settings focus: ${JSON.stringify(focusLines(settingsWindows))}`);
    const alive = await shell("pidof", pkg);
    save("pidof-while-away.txt", `exit ${alive.code}\n${textOf(alive)}${alive.stderr}`);
    note(`pidof ${pkg} while Settings is in front: exit ${alive.code}`);
  });

  // 06 start: the launcher form (expected to fail on API 36), the deep link start and force-stop, verbatim.
  await runFact("06", "start", async ({ save, note }) => {
    const launcher = await shell(
      "am",
      "start",
      "-W",
      "-a",
      "android.intent.action.MAIN",
      "-c",
      "android.intent.category.LAUNCHER",
      "-p",
      pkg,
    );
    save("am-start-launcher.txt", `exit ${launcher.code}\n${textOf(launcher)}${launcher.stderr}`);
    note(`launcher start exit ${launcher.code}`);
    const view = await shell(
      "am",
      "start",
      "-W",
      "-a",
      "android.intent.action.VIEW",
      "-d",
      SPIKE_URI,
      pkg,
    );
    save("am-start-view.txt", `exit ${view.code}\n${textOf(view)}${view.stderr}`);
    note(`view start exit ${view.code}`);
    const stop = await shell("am", "force-stop", pkg);
    save("am-force-stop.txt", `exit ${stop.code}\n${textOf(stop)}${stop.stderr}`);
  });

  // 07 cleartext: the app asks 10.0.2.2:<port>/ping; a local server records whether it was hit.
  await runFact("07", "cleartext", async ({ save, note }) => {
    let hits = 0;
    const server = createServer((req, res) => {
      if (req.method === "GET" && req.url === "/ping") {
        hits += 1;
        res.writeHead(200, { "content-type": "text/plain" });
        res.end("pong");
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise((listening, failListen) => {
      server.once("error", failListen);
      server.listen(pingPort, "127.0.0.1", () => listening());
    });
    try {
      await openUri(`${SPIKE_URI}?ping=1`);
      const until = Date.now() + 8000;
      let result = null;
      let xml = "";
      while (Date.now() < until) {
        xml = await dumpTty();
        const node = findNodes(xml, "ping_result")[0];
        if (node && /\b(ok|fail)\b/i.test(node.text ?? "")) {
          result = node.text;
          break;
        }
        await sleep(500);
      }
      save("dump.txt", xml);
      save(
        "ping-result.json",
        `${JSON.stringify({ pingResultText: result, serverHits: hits }, null, 2)}\n`,
      );
      note(`ping_result text: ${JSON.stringify(result)}; server hits: ${hits}`);
    } finally {
      server.closeAllConnections?.();
      await new Promise((closed) => server.close(() => closed()));
    }
  });

  // 08 direction: the row's bounds in the app as it is, and with the UI forced left to right.
  await runFact("08", "direction", async ({ save, note }) => {
    const readings = {};
    for (const [label, uri] of [
      ["rtl", SPIKE_URI],
      ["ltr", `${SPIKE_URI}?ltr=1`],
    ]) {
      await openUri(uri);
      const shot = await waitSettled();
      save(`${label}-dump.txt`, shot.xml);
      const first = boundsOfTag(shot.xml, "row_first");
      const second = boundsOfTag(shot.xml, "row_second");
      readings[label] = {
        first,
        second,
        firstIsLeftOfSecond: first && second ? firstIsLeftOfSecond(first, second) : null,
      };
      note(
        `${label}: row_first ${JSON.stringify(first)} row_second ${JSON.stringify(second)} firstIsLeftOfSecond ${readings[label].firstIsLeftOfSecond}`,
      );
    }
    const direction = {
      rtl: {
        first: readings.rtl.first,
        second: readings.rtl.second,
        firstIsLeftOfSecond: readings.rtl.firstIsLeftOfSecond,
      },
      ltr: {
        first: readings.ltr.first,
        second: readings.ltr.second,
        firstIsLeftOfSecond: readings.ltr.firstIsLeftOfSecond,
      },
      firstIsLeftOfSecond: readings.rtl.firstIsLeftOfSecond,
    };
    save("direction.json", `${JSON.stringify(direction, null, 2)}\n`);
  });

  // 09 timings: dump, screenshot and settle check, repeated --runs times.
  await runFact("09", "timings", async ({ save, note }) => {
    await openUri(SPIKE_URI);
    await waitSettled();
    let firstPng = null;
    for (let i = 0; i < runs; i += 1) {
      let started = Date.now();
      await dumpTty();
      timings.dumpMs.push(Date.now() - started);

      started = Date.now();
      const shot = await adbWith(["exec-out", "screencap", "-p"]);
      requireRun(shot, "screencap");
      timings.screenshotMs.push(Date.now() - started);
      if (firstPng === null) {
        firstPng = shot.stdout;
      }

      started = Date.now();
      const a = await dumpTty();
      await sleep(SETTLE_GAP_MS);
      const b = await dumpTty();
      timings.settleMs.push(Date.now() - started);
      timings.runs += 1;
      if (settled(a, b)) {
        timings.settledRuns += 1;
      }
    }
    if (firstPng) {
      save("screenshot.png", firstPng);
      note(`screenshot size: ${JSON.stringify(pngSize(firstPng))}`);
    }
    const result = {
      runs: timings.runs,
      settledRuns: timings.settledRuns,
      dumpMs: stats(timings.dumpMs),
      screenshotMs: stats(timings.screenshotMs),
      settleMs: stats(timings.settleMs),
    };
    save("timings.json", `${JSON.stringify(result, null, 2)}\n`);
    note(
      `dump median ${result.dumpMs.median} ms; screenshot median ${result.screenshotMs.median} ms; settle median ${result.settleMs.median} ms`,
    );
  });

  // 10 sdk: sdkmanager --list lines for the two packages the project needs. Read only; nothing is installed.
  await runFact("10", "sdk", async ({ save, note }) => {
    const sdkmanager = findOnPath("sdkmanager");
    if (!sdkmanager) {
      save("sdk-note.txt", "sdkmanager not on PATH\n");
      note("sdkmanager not on PATH");
      return;
    }
    const listing = await runCmd(sdkmanager, ["--list"], { timeoutMs: TOOL_TIMEOUT_MS, deadline });
    const wanted = ["platforms;android-37", "system-images;android-36;google_apis;x86_64"];
    const lines = textOf(listing)
      .split("\n")
      .filter((line) => wanted.some((name) => line.includes(name)));
    save("sdk-matches.txt", `${lines.join("\n")}\n`);
    note(`sdkmanager --list exit ${listing.code}; matching lines ${lines.length}`);
  });

  // 11 accel: whether this machine can run the emulator with acceleration.
  await runFact("11", "accel", async ({ save, note }) => {
    const emulator = findOnPath("emulator");
    if (!emulator) {
      save("accel-note.txt", "emulator not on PATH\n");
      note("emulator not on PATH");
      return;
    }
    const check = await runCmd(emulator, ["-accel-check"], {
      timeoutMs: TOOL_TIMEOUT_MS,
      deadline,
    });
    save("accel-check.txt", `exit ${check.code}\n${textOf(check)}${check.stderr}`);
    note(`emulator -accel-check exit ${check.code}`);
  });

  // 12 package: the installed package's version lines, and the QEMU readings from preflight.
  await runFact("12", "package", async ({ save, note }) => {
    const dump = await shellText("dumpsys package", "dumpsys", "package", pkg);
    save("dumpsys-package.txt", dump);
    const lines = dump.split("\n").filter((line) => /versionName|versionCode|targetSdk/.test(line));
    save("package-lines.txt", `${lines.join("\n")}\n`);
    save(
      "qemu-properties.json",
      `${JSON.stringify({ "ro.boot.qemu": props["ro.boot.qemu"], "ro.kernel.qemu": props["ro.kernel.qemu"] }, null, 2)}\n`,
    );
    note(`package lines: ${lines.map((line) => line.trim()).join(" | ")}`);
  });

  // 13 crash: the app crashes after its first frame; then one BACK press, to see the "has stopped" dialog.
  await runFact("13", "crash", async ({ save, note }) => {
    await openUri(`${SPIKE_URI}?crash=1`);
    await sleep(4000);
    const crashWindows = await windowDisplays();
    save("crash-window-displays.txt", crashWindows);
    note(`crash focus: ${JSON.stringify(focusLines(crashWindows))}`);
    const xml = await dumpTty();
    save("crash-dump.txt", xml);
    note(`"has stopped" text on the screen: ${/has stopped/i.test(xml)}`);
    const pid = await shell("pidof", pkg);
    save("pidof.txt", `exit ${pid.code}\n${textOf(pid)}${pid.stderr}`);
    const logcat = await shell("logcat", "-d", "-b", "crash");
    const tail = textOf(logcat).trimEnd().split("\n").slice(-40).join("\n");
    save("logcat-crash-tail.txt", `${tail}\n`);

    await keyevent("KEYCODE_BACK");
    await sleep(1500);
    const afterBack = await windowDisplays();
    save("after-back-window-displays.txt", afterBack);
    const afterBackDump = await dumpTty();
    save("after-back-dump.txt", afterBackDump);
    note(`after BACK focus: ${JSON.stringify(focusLines(afterBack))}`);
    await forceStop();
  });

  // 14 night mode (spec 004, T009): what `cmd uimode night` and the settings print in each state the emulator can be in,
  // which the Android persona's dark-mode check reads, and one plain full-screen capture of the app with no outline.
  await runFact("14", "night-mode", async ({ save, note }) => {
    const raw = (result) => `exit ${result.code}\n${textOf(result)}${result.stderr}`;
    const readNight = async (label) => {
      const read = await shell("cmd", "uimode", "night");
      save(`read-${label}.txt`, raw(read));
      const setting = await shell("settings", "get", "secure", "ui_night_mode");
      save(`setting-${label}.txt`, raw(setting));
      note(
        `${label}: cmd uimode night -> ${JSON.stringify(textOf(read).trim())}; ui_night_mode -> ${JSON.stringify(textOf(setting).trim())}`,
      );
      return textOf(read);
    };
    const original = await readNight("original");
    const uimode = await shell("dumpsys", "uimode");
    save("dumpsys-uimode.txt", raw(uimode));
    const originalMode =
      /Night mode:\s*(yes|no|auto)/iu.exec(original)?.[1]?.toLowerCase() ?? "auto";
    try {
      for (const mode of ["yes", "no", "auto"]) {
        const set = await shell("cmd", "uimode", "night", mode);
        save(`set-${mode}.txt`, raw(set));
        await sleep(1500);
        await readNight(`after-${mode}`);
      }
    } finally {
      const back = await shell("cmd", "uimode", "night", originalMode);
      save("restore.txt", raw(back));
      note(`night mode put back to ${originalMode}: exit ${back.code}`);
    }
    await openUri(SPIKE_URI);
    await waitSettled();
    const shot = await adbWith(["exec-out", "screencap", "-p"]);
    requireRun(shot, "screencap");
    save("plain-screen.png", shot.stdout);
    note(`plain capture size: ${JSON.stringify(pngSize(shot.stdout))}`);
    save("wm-size.txt", await shellText("wm size", "wm", "size"));
  });

  summary.facts = records;
  summary.timing = {
    runs: timings.runs,
    settledRuns: timings.settledRuns,
    dumpMs: stats(timings.dumpMs),
    screenshotMs: stats(timings.screenshotMs),
    settleMs: stats(timings.settleMs),
  };
  writeFileSync(join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  process.stdout.write(
    `recorded ${records.length} facts (${records.filter((r) => r.ok).length} ok) into ${outDir}\n`,
  );
  process.exitCode = 0;
}

async function main() {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        serial: { type: "string" },
        out: { type: "string" },
        package: { type: "string" },
        "ping-port": { type: "string" },
        runs: { type: "string" },
        "self-test": { type: "boolean" },
      },
      strict: true,
      allowPositionals: false,
    }));
  } catch (err) {
    fail(2, `argument error: ${err.message}`);
    return;
  }

  if (values["self-test"]) {
    process.exitCode = runSelfTest();
    return;
  }
  if (values.serial === undefined) {
    fail(2, "--serial is required (for example --serial emulator-5554)");
    return;
  }
  if (!isValidSerial(values.serial)) {
    fail(2, "refused: the serial must look like emulator-<digits>; no adb was run");
    return;
  }
  if (values.package !== undefined && !isValidPackage(values.package)) {
    fail(2, "refused: --package is not a valid Android package name");
    return;
  }
  if (values["ping-port"] !== undefined && !isValidPort(Number(values["ping-port"]))) {
    fail(2, "refused: --ping-port must be a port number from 1 to 65535");
    return;
  }
  const runs = values.runs === undefined ? DEFAULTS.runs : Number(values.runs);
  if (!Number.isInteger(runs) || runs < 1 || runs > 100) {
    fail(2, "refused: --runs must be an integer from 1 to 100");
    return;
  }

  await runMain({ ...values, runs });
}

main().catch((err) => {
  process.stderr.write(`record: unexpected error: ${err?.message ?? err}\n`);
  process.exitCode = 1;
});
