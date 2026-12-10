#!/usr/bin/env node
// The iOS spike recorder (research section 16, facts F1 to F17). It runs on a macOS CI runner with a booted
// Simulator, runs each check in its own folder under --out, and writes summary.json. It is a fixture script:
// the one place where raw `xcrun simctl` and `xcodebuild` are called. The product never calls them.
//
// Usage: node record.mjs --udid <id> --port <n> --app <DemoStore.app> --helper-xctestrun <file> [--out <dir>]
//        node record.mjs --list
//
// --udid         the booted Simulator (xcrun simctl list devices -j)
// --port         the loopback port the helper listens on (chosen by the CI job)
// --app          the demo app bundle; only its base name is written down, and it is not installed here
// --helper-xctestrun  the .xctestrun file that `xcodebuild build-for-testing` wrote, used as it is. The
//                run's port, token and app come from TEST_RUNNER_MEYAR_PORT, TEST_RUNNER_MEYAR_TOKEN and
//                TEST_RUNNER_MEYAR_APP in this spike. The production design writes them into a private
//                file for each run instead (contracts/helper-protocol.md section 2).
// --out          the folder for the checks and summary.json (default fixtures/demo-ios-app/recorded)
// --list         print the checks and their folders, then exit
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import {
  APP_FETCH_PORT,
  appStateOf,
  buildSummary,
  CHECKS,
  checkEntry,
  commandText,
  DEMO_APP_ID,
  deviceTypePresence,
  execStep,
  executionOrder,
  findByIdentifier,
  findDevice,
  folderForCheck,
  labelAndValue,
  modalOf,
  newToken,
  parseAppVersion,
  parseArgs,
  parseBundleIds,
  parseDeviceTypes,
  parseJson,
  pngSize,
  RUNNER_IDS,
  redact,
  runnerEnvironment,
  runnerIds,
  runtimeName,
  snapshotStats,
  startFetchServer,
  startTimed,
  validateOptions,
} from "./record-lib.mjs";

const SIMCTL_MS = 60_000;
const HELPER_MS = 5_000;
const RUNNER_START_MS = 120_000;
const RUNNER_STOP_MS = 30_000;
const RECOVER_MS = 20_000;
const TYPE_MS = 90_000;
const LINK_SETTLE_MS = 3_000;
// The demo app shows its spike screen (the one every check of this recorder reads) only when it is launched with this
// argument; without it the app is the store.
const SPIKE_ARG = "-meyar-spike";
const SCHEME_LINKS = [
  "tel:+966500000000",
  "mailto:test@example.com",
  "itms-apps://itunes.apple.com/app/id0",
  "https://example.com",
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const round = (ms) => Math.round(ms);
const messageOf = (error) => String(error?.message ?? error);

// One check's folder. Every file goes through `redact`, so the helper's token never reaches disk.
class Recording {
  constructor({ id, name, folderName, folder, secrets }) {
    this.id = id;
    this.name = name;
    this.folderName = folderName;
    this.folder = folder;
    this.secrets = secrets;
    this.steps = [];
    this.outcome = null;
  }

  addStep(step) {
    this.steps.push(step);
    return step;
  }

  // A simctl or xcodebuild call, made with the folder as its working directory.
  async step(file, args, options = {}) {
    // spawn reports a missing working directory as "ENOENT" for the program itself, so the folder must exist first.
    await mkdir(this.folder, { recursive: true });
    const step = await execStep(file, args, {
      cwd: this.folder,
      secrets: this.secrets,
      ...options,
    });
    return this.addStep(step);
  }

  // A helper request that has already been made (see httpOnce). The token is never written; a body is
  // written only when `keepBody` is true, so a check can keep a sheet's or an alert's text out of the folder.
  addHttp(cx, attempt, { keepBody = true } = {}) {
    const bodyNote = attempt.sentBody ? ` with body ${attempt.sentBody}` : "";
    const stdout = keepBody ? attempt.body : `<${Buffer.byteLength(attempt.body)} bytes, not kept>`;
    return this.addStep({
      command: `${attempt.method} ${attempt.route} on http://127.0.0.1:${cx.port} with X-Meyar-Token=<redacted>${bodyNote}`,
      ok: attempt.status === 200 && attempt.json?.ok !== false,
      code: attempt.status,
      signal: null,
      timedOut: attempt.error === "timeout",
      ms: attempt.ms,
      stdout,
      stderr: attempt.error ?? "",
      stdoutBytes: Buffer.alloc(0),
      binaryName: null,
    });
  }

  async writeText(name, text) {
    await mkdir(this.folder, { recursive: true });
    await writeFile(path.join(this.folder, name), redact(text, this.secrets));
  }

  async writeJson(name, value) {
    await this.writeText(name, `${JSON.stringify(value ?? null, null, 2)}\n`);
  }

  async writeBytes(name, bytes) {
    await mkdir(this.folder, { recursive: true });
    await writeFile(path.join(this.folder, name), bytes);
  }

  // Writes command.txt, stdout.txt, stderr.txt, exit.json and result.json from the steps so far. Calling it
  // again after a step is added rewrites all of them.
  async finish(outcome = this.outcome ?? {}) {
    this.outcome = outcome;
    const steps = this.steps;
    const commands = steps.length
      ? `${steps.map((s) => s.command).join("\n")}\n`
      : "no process or request was sent\n";
    const stdoutText = steps
      .map((s) => {
        const body = s.binaryName
          ? `<${s.stdoutBytes.length} bytes, kept in ${s.binaryName}>`
          : s.stdout;
        return `$ ${s.command}\n${body}`;
      })
      .join("\n");
    const stderrText = steps.map((s) => `$ ${s.command}\n${s.stderr}`).join("\n");
    const failed = steps.find((s) => !s.ok);
    const exit = {
      code: failed ? (failed.code ?? null) : 0,
      signal: failed?.signal ?? null,
      ms: steps.reduce((total, s) => total + (s.ms || 0), 0),
      steps: steps.map((s) => ({
        command: s.command,
        ok: s.ok,
        code: s.code,
        signal: s.signal,
        timedOut: s.timedOut,
        ms: s.ms,
      })),
    };
    await this.writeText("command.txt", commands);
    await this.writeText("stdout.txt", stdoutText);
    await this.writeText("stderr.txt", stderrText);
    await this.writeJson("exit.json", exit);
    const entry = checkEntry({
      id: this.id,
      name: this.name,
      ok: outcome.ok,
      ms: outcome.ms ?? exit.ms,
      folder: this.folderName,
      error: outcome.error,
    });
    const { ok, ms, error, ...details } = outcome;
    await this.writeJson("result.json", { ...entry, details });
    return entry;
  }
}

// One helper request, made now and not recorded yet. The token goes in the header only.
async function httpOnce(cx, route, { method = "GET", body, timeoutMs = HELPER_MS } = {}) {
  const started = performance.now();
  const sentBody = body === undefined ? null : JSON.stringify(body);
  try {
    const headers = { "X-Meyar-Token": cx.token };
    if (sentBody !== null) headers["Content-Type"] = "application/json";
    const response = await fetch(`http://127.0.0.1:${cx.port}${route}`, {
      method,
      headers,
      body: sentBody ?? undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    return {
      method,
      route,
      sentBody,
      status: response.status,
      body: text,
      json: parseJson(text),
      ms: round(performance.now() - started),
      error: null,
    };
  } catch (error) {
    return {
      method,
      route,
      sentBody,
      status: null,
      body: "",
      json: null,
      ms: round(performance.now() - started),
      error: error?.name === "TimeoutError" ? "timeout" : "request failed",
    };
  }
}

function screenOf(json) {
  return json?.screen ?? json?.screenSize ?? null;
}

function simctl(rec, args, options = {}) {
  return rec.step("xcrun", ["simctl", ...args], { timeoutMs: SIMCTL_MS, ...options });
}

// Reads /state into the folder and returns the reading with the fields the checks use.
async function readState(rec, cx) {
  const attempt = await httpOnce(cx, "/state");
  rec.addHttp(cx, attempt);
  return {
    status: attempt.status,
    json: attempt.json,
    keyboardUp: attempt.json?.keyboardUp ?? null,
  };
}

// One press through a spike-only route. Its outcome is `ok` only when the helper answered 200 with ok true.
async function press(rec, cx, route, body, timeoutMs = HELPER_MS) {
  const attempt = await httpOnce(cx, route, { method: "POST", body, timeoutMs });
  rec.addHttp(cx, attempt);
  return { status: attempt.status, ok: attempt.status === 200 && attempt.json?.ok === true };
}

// SPIKE round 2: which process owns what is on the screen. The helper answers with counts, never a text.
const SYSTEM_BUNDLES = [
  "com.apple.PassbookUIService",
  "com.apple.springboard",
  "com.apple.SafariViewService",
  "com.apple.mobilesafari",
  "com.apple.Preferences",
  "com.apple.AppStore",
  "com.apple.ShareSheet",
  "com.apple.Passbook",
];

async function probe(rec, cx, bundles = SYSTEM_BUNDLES) {
  const attempt = await httpOnce(cx, "/probe", {
    method: "POST",
    body: { bundles },
    timeoutMs: 30_000,
  });
  rec.addHttp(cx, attempt);
  return { status: attempt.status, ms: attempt.ms, apps: attempt.json?.apps ?? null };
}

async function ensureForeground(rec, cx) {
  const before = await readState(rec, cx);
  if (appStateOf(before.json) === "foreground" && modalOf(before.json) === "none") return;
  await simctl(rec, ["launch", cx.udid, DEMO_APP_ID, SPIKE_ARG]);
  await sleep(LINK_SETTLE_MS);
}

// Terminates and relaunches the demo app, then waits until /state reports it in front with no modal.
// Recorded; if the app does not come back, `ok` is false and the run goes on.
async function recoverApp(rec, cx) {
  await simctl(rec, ["terminate", cx.udid, DEMO_APP_ID], { mayFail: true });
  await simctl(rec, ["launch", cx.udid, DEMO_APP_ID, SPIKE_ARG]);
  const started = performance.now();
  let attempt = null;
  while (performance.now() - started < RECOVER_MS) {
    attempt = await httpOnce(cx, "/state");
    if (appStateOf(attempt.json) === "foreground" && modalOf(attempt.json) === "none") break;
    await sleep(1_000);
  }
  if (attempt) rec.addHttp(cx, attempt);
  const back = appStateOf(attempt?.json) === "foreground" && modalOf(attempt?.json) === "none";
  return { ok: back, state: attempt?.json ?? null };
}

// Brings the demo app back to the front WITHOUT terminating it (`simctl launch` of a running app), then waits
// until /state reports it in front with no modal, and reads one snapshot. Recorded; never throws.
async function returnToApp(rec, cx) {
  const started = performance.now();
  await simctl(rec, ["launch", cx.udid, DEMO_APP_ID, SPIKE_ARG], { mayFail: true });
  let attempt = null;
  while (performance.now() - started < RECOVER_MS) {
    attempt = await httpOnce(cx, "/state", { timeoutMs: 10_000 });
    rec.addHttp(cx, attempt);
    if (appStateOf(attempt.json) === "foreground" && modalOf(attempt.json) === "none") break;
    await sleep(1_000);
  }
  const ok = appStateOf(attempt?.json) === "foreground" && modalOf(attempt?.json) === "none";
  const ms = round(performance.now() - started);
  let snapshotBytes = null;
  if (ok) {
    const snap = await httpOnce(cx, "/snapshot", { timeoutMs: 10_000 });
    rec.addHttp(cx, snap, { keepBody: false });
    snapshotBytes = snap.status === 200 ? Buffer.byteLength(snap.body) : null;
  }
  return { ok, ms, snapshotBytes };
}

// Each check: the folder's steps, then an outcome. `ok` means the check ran to the end and got the data it
// asked for; what the data proves is read from the recordings (spike.md), not from `ok`.
const CHECK_BODIES = {
  async F1(rec) {
    const topics = [
      [],
      ["io"],
      ["ui"],
      ["launch"],
      ["openurl"],
      ["spawn"],
      ["appinfo"],
      ["listapps"],
    ];
    for (const topic of topics) await simctl(rec, ["help", ...topic]);
    return { ok: rec.steps.every((s) => s.ok) };
  },

  async F2(rec, cx) {
    const list = await simctl(rec, ["list", "devices", "-j"]);
    const device = findDevice(parseJson(list.stdout), cx.udid);
    if (device) cx.device = device;
    await rec.writeJson("device.json", device);
    const boot = await simctl(rec, ["bootstatus", cx.udid]);
    return {
      ok: list.ok && boot.ok && device !== null,
      error: device ? undefined : "the udid is not in list devices -j",
      device,
      firstCallMs: list.ms,
    };
  },

  async F3(rec, cx) {
    const toFile = await simctl(rec, ["io", cx.udid, "screenshot", "--type=png", "screenshot.png"]);
    const toStdout = await simctl(rec, ["io", cx.udid, "screenshot", "--type=png", "-"], {
      binaryName: "screenshot-stdout.png",
    });
    const fileBytes = await readFile(path.join(rec.folder, "screenshot.png")).catch(() => null);
    const filePixels = fileBytes ? pngSize(fileBytes) : null;
    const stdoutPixels = toStdout.stdoutBytes.length ? pngSize(toStdout.stdoutBytes) : null;
    if (toStdout.stdoutBytes.length)
      await rec.writeBytes("screenshot-stdout.png", toStdout.stdoutBytes);
    return {
      ok: toFile.ok && toStdout.ok && filePixels !== null && stdoutPixels !== null,
      error: filePixels && stdoutPixels ? undefined : "a picture was missing or not a PNG",
      pixelsFile: filePixels,
      pixelsStdout: stdoutPixels,
    };
  },

  // The demo app's `spike_fetch` button requests http://127.0.0.1:4100/api/stats (SpikeScreen.swift). The
  // recorder listens there for the length of this check, presses the button, and reads the result on screen.
  async F4(rec, cx) {
    let server;
    try {
      server = await startFetchServer();
    } catch (error) {
      return {
        ok: false,
        error: `port ${APP_FETCH_PORT} is taken, so the app's request cannot be answered (${error.code ?? "listen error"})`,
      };
    }
    try {
      await ensureForeground(rec, cx);
      const tap = await press(rec, cx, "/tap", { identifier: "spike_fetch" });
      const started = performance.now();
      while (server.seen.length === 0 && performance.now() - started < 5_000) await sleep(250);
      await sleep(1_000);
      const snap = await httpOnce(cx, "/snapshot");
      rec.addHttp(cx, snap, { keepBody: false });
      const result = findByIdentifier(snap.json, "spike_fetch_result");
      const seen = [...server.seen];
      await rec.writeJson("loopback-seen.json", seen);
      return {
        ok: tap.ok && snap.status === 200 && seen.length > 0,
        error: seen.length > 0 ? undefined : "no request reached the loopback server within 5 s",
        pressed: tap.ok,
        loopbackSeen: seen,
        fetchResult: { label: result?.label ?? null, value: result?.value ?? null },
      };
    } finally {
      await server.close();
    }
  },

  async F5(rec, cx) {
    for (const step of cx.setupSteps) rec.addStep(step);
    cx.runnerStep = rec.addStep(cx.runnerStep);
    const setupAttempt = cx.setupHealth;
    if (setupAttempt) rec.addHttp(cx, setupAttempt);
    const relaunch = await simctl(rec, ["terminate", cx.udid, DEMO_APP_ID], { mayFail: true });
    const relaunched = await simctl(rec, ["launch", cx.udid, DEMO_APP_ID, SPIKE_ARG]);
    const after = await httpOnce(cx, "/health");
    rec.addHttp(cx, after);
    return {
      ok: cx.setupOk === true && relaunch.ok && relaunched.ok && after.status === 200,
      error: cx.setupOk ? undefined : (cx.setupError ?? "the helper did not answer /health"),
      startupMs: cx.startupMs,
      survivedRelaunch: after.status === 200,
      note: "build time is timed by the CI build step, before this recorder starts; not measured here",
    };
  },

  async F6(rec, cx) {
    const info = await simctl(rec, ["appinfo", cx.udid, DEMO_APP_ID]);
    // Round 5: on iOS 26.5 `appinfo` printed no CFBundleShortVersionString. Does `listapps` print it?
    await simctl(rec, ["listapps", cx.udid], { mayFail: true });
    const parsed = parseAppVersion(info.stdout);
    const exists = await stat(cx.appPath).then(
      () => true,
      () => false,
    );
    await rec.writeJson("app.json", { bundle: cx.appBasename, present: exists, ...parsed });
    return {
      ok: info.ok && parsed.version !== null,
      error: parsed.version ? undefined : "no version in appinfo",
    };
  },

  async F7(rec, cx) {
    await ensureForeground(rec, cx);
    const snap = await httpOnce(cx, "/snapshot");
    rec.addHttp(cx, snap);
    const element = findByIdentifier(snap.json, "order_summary");
    await rec.writeJson("order-summary.json", element);
    return {
      ok: snap.status === 200 && element !== null && element.frame != null,
      error: element ? undefined : "no element with identifier order_summary in the snapshot",
      frame: element?.frame ?? null,
    };
  },

  async F8(rec, cx) {
    await ensureForeground(rec, cx);
    const snap = await httpOnce(cx, "/snapshot");
    rec.addHttp(cx, snap);
    const pair = labelAndValue(snap.json, "row_subtotal_label", "row_subtotal_value");
    return {
      ok: snap.status === 200 && pair.labelFound && pair.valueFound,
      error:
        pair.labelFound && pair.valueFound
          ? undefined
          : "the subtotal label or value is not in the snapshot",
      ...pair,
    };
  },

  // The Apple Pay sheet. It is the last helper check's neighbour: the app is relaunched after it.
  async F9(rec, cx) {
    await ensureForeground(rec, cx);
    const baseline = await httpOnce(cx, "/snapshot");
    rec.addHttp(cx, baseline, { keepBody: true });
    const tap = await press(rec, cx, "/tap", { identifier: "spike_apple_pay" });
    await sleep(3_000);
    const state = await readState(rec, cx);
    const shot = await simctl(rec, ["io", cx.udid, "screenshot", "--type=png", "sheet.png"]);
    const snap = await httpOnce(cx, "/snapshot");
    rec.addHttp(cx, snap, { keepBody: true });
    const back = await recoverApp(rec, cx);
    return {
      ok: tap.ok && state.status === 200 && shot.ok,
      error: tap.ok ? undefined : `the press of spike_apple_pay was refused (status ${tap.status})`,
      pressed: tap.ok,
      modal: modalOf(state.json),
      springboard: state.json?.springboard ?? null,
      snapshotStatus: snap.status,
      snapshotBytes: Buffer.byteLength(snap.body),
      baselineBytes: Buffer.byteLength(baseline.body),
      recovered: back.ok,
      notRecorded: "the text a sheet shows",
    };
  },

  async F10(rec, cx) {
    const seen = [];
    let allOpened = true;
    for (const url of SCHEME_LINKS) {
      const opened = await simctl(rec, ["openurl", cx.udid, url]);
      await sleep(LINK_SETTLE_MS);
      const attempt = await httpOnce(cx, "/state");
      rec.addHttp(cx, attempt);
      seen.push({
        url,
        opened: opened.ok,
        state: appStateOf(attempt.json),
        modal: modalOf(attempt.json),
        reading: attempt.json,
      });
      allOpened = allOpened && opened.ok;
      await simctl(rec, ["terminate", cx.udid, DEMO_APP_ID], { mayFail: true });
      await simctl(rec, ["launch", cx.udid, DEMO_APP_ID, SPIKE_ARG]);
      await sleep(LINK_SETTLE_MS);
    }
    await rec.writeJson("link-states.json", seen);
    const back = await recoverApp(rec, cx);
    return {
      ok: allOpened && seen.every((s) => s.state !== null),
      error: seen.every((s) => s.state !== null)
        ? undefined
        : "a /state reading was missing after a link",
      links: seen,
      recovered: back.ok,
      notRecorded: "the share sheet and the Face ID prompt (no route opens them)",
    };
  },

  // Round 2, F9: the Apple Pay sheet is drawn (round 1's picture) but /state said modal none. Which process owns it?
  async F18(rec, cx) {
    await ensureForeground(rec, cx);
    const before = await probe(rec, cx);
    const tap = await press(rec, cx, "/tap", { identifier: "spike_apple_pay" });
    const series = [];
    for (const waitMs of [2_000, 3_000, 5_000]) {
      await sleep(waitMs);
      const state = await readState(rec, cx);
      series.push({ afterMs: waitMs, state: state.json, probe: await probe(rec, cx) });
    }
    const shot = await simctl(rec, ["io", cx.udid, "screenshot", "--type=png", "sheet.png"]);
    const snap = await httpOnce(cx, "/snapshot");
    rec.addHttp(cx, snap, { keepBody: true });
    await rec.writeJson("series.json", { before, series });
    const back = await recoverApp(rec, cx);
    return {
      ok: tap.ok && shot.ok && series.every((entry) => entry.probe.apps !== null),
      error: tap.ok ? undefined : `the press of spike_apple_pay was refused`,
      pressed: tap.ok,
      snapshotStatus: snap.status,
      recovered: back.ok,
    };
  },

  // Round 2, F11: the permission alert did not show in round 1 (3 s). Wait longer, read the state and SpringBoard.
  async F19(rec, cx) {
    await ensureForeground(rec, cx);
    const tap = await press(rec, cx, "/tap", { identifier: "spike_notification_permission" });
    const series = [];
    for (let i = 1; i <= 10; i++) {
      await sleep(2_000);
      const state = await readState(rec, cx);
      series.push({ afterMs: i * 2_000, state: state.json });
    }
    const board = await probe(rec, cx, ["com.apple.springboard"]);
    const shot = await simctl(rec, ["io", cx.udid, "screenshot", "--type=png", "alert.png"]);
    await rec.writeJson("series.json", { series, board });
    const back = await recoverApp(rec, cx);
    return {
      ok: tap.ok && shot.ok,
      error: tap.ok ? undefined : "the press of spike_notification_permission was refused",
      pressed: tap.ok,
      everModal: series.some((entry) => modalOf(entry.state) !== "none"),
      recovered: back.ok,
    };
  },

  // Round 2, F12: typing took longer than 5 s on the CI Mac. How long, and what puts the keyboard away afterwards?
  async F20(rec, cx) {
    await ensureForeground(rec, cx);
    const attempts = [];
    const typed = await httpOnce(cx, "/type", {
      method: "POST",
      body: { identifier: "spike_field", text: "123" },
      timeoutMs: TYPE_MS,
    });
    rec.addHttp(cx, typed);
    const afterType = await readState(rec, cx);
    const ways = [
      ["tab", "/key", { key: "tab" }],
      ["tap-on-a-label", "/tap", { identifier: "spike_fetch_result" }],
      ["tap-on-a-button-row", "/tap", { identifier: "spike_neutral" }],
      ["return-key", "/type", { identifier: "spike_field", text: "\n" }],
    ];
    let up = afterType.keyboardUp;
    for (const [name, route, body] of ways) {
      if (up !== true) {
        // Bring the keyboard back: a tap on the field itself.
        await press(rec, cx, "/tap", { identifier: "spike_field" }, TYPE_MS);
        await sleep(1_000);
      }
      const pressed = await press(rec, cx, route, body, TYPE_MS);
      await sleep(1_000);
      const after = await readState(rec, cx);
      attempts.push({ way: name, pressed: pressed.ok, keyboardUp: after.keyboardUp });
      up = after.keyboardUp;
    }
    await rec.writeJson("attempts.json", {
      typedStatus: typed.status,
      typedMs: typed.ms,
      afterType: afterType.keyboardUp,
      attempts,
    });
    const back = await recoverApp(rec, cx);
    return {
      ok: typed.status === 200,
      error: typed.status === 200 ? undefined : `typing was not answered (status ${typed.status})`,
      typedMs: typed.ms,
      worked: attempts.filter((a) => a.keyboardUp === false).map((a) => a.way),
      recovered: back.ok,
    };
  },

  // Round 2, F10: the app's own buttons that leave it (the share sheet, a call, mail, the App Store, Safari, Settings).
  async F21(rec, cx) {
    const buttons = [
      "spike_share",
      "spike_tel",
      "spike_mail",
      "spike_appstore",
      "spike_safari",
      "spike_settings",
    ];
    const rows = [];
    for (const id of buttons) {
      await ensureForeground(rec, cx);
      const tap = await press(rec, cx, "/tap", { identifier: id });
      await sleep(LINK_SETTLE_MS);
      // A departing app may make the helper wait: give each answer up to 30 s and record how long it took.
      const stateAttempt = await httpOnce(cx, "/state", { timeoutMs: 30_000 });
      rec.addHttp(cx, stateAttempt);
      const apps = await probe(rec, cx, [
        "com.apple.springboard",
        "com.apple.mobilesafari",
        "com.apple.Preferences",
        "com.apple.AppStore",
        "com.apple.ShareSheet",
        "com.apple.PassbookUIService",
      ]);
      await simctl(rec, ["io", cx.udid, "screenshot", "--type=png", `${id}.png`], {
        mayFail: true,
      });
      const snap = await httpOnce(cx, "/snapshot", { timeoutMs: 30_000 });
      rec.addHttp(cx, snap, { keepBody: true });
      const health = await httpOnce(cx, "/health");
      rec.addHttp(cx, health);
      // Coming back without terminating: `simctl launch` of a running app brings it to the front. How long
      // until the helper answers `foreground` again, and does the app still show the screen it left?
      const comeBack = await returnToApp(rec, cx);
      rows.push({
        id,
        pressed: tap.ok,
        state: stateAttempt.json,
        stateStatus: stateAttempt.status,
        stateMs: stateAttempt.ms,
        apps: apps.apps,
        probeMs: apps.ms,
        snapshotStatus: snap.status,
        snapshotMs: snap.ms,
        snapshotBytes: Buffer.byteLength(snap.body),
        healthStatusAfter: health.status,
        returned: comeBack.ok,
        returnMs: comeBack.ms,
        returnedSnapshotBytes: comeBack.snapshotBytes,
      });
      await recoverApp(rec, cx);
    }
    await rec.writeJson("buttons.json", rows);
    return { ok: rows.every((row) => row.pressed), buttons: rows.map((row) => row.id) };
  },

  // The permission alert. It is the last helper check: the app is relaunched after it.
  async F11(rec, cx) {
    await ensureForeground(rec, cx);
    const tap = await press(rec, cx, "/tap", { identifier: "spike_notification_permission" });
    await sleep(3_000);
    const state = await readState(rec, cx);
    const shot = await simctl(rec, ["io", cx.udid, "screenshot", "--type=png", "alert.png"]);
    const snap = await httpOnce(cx, "/snapshot");
    rec.addHttp(cx, snap, { keepBody: false });
    const back = await recoverApp(rec, cx);
    const modal = modalOf(state.json);
    return {
      ok: tap.ok && state.status === 200 && shot.ok,
      error: tap.ok
        ? undefined
        : `the press of spike_notification_permission was refused (status ${tap.status})`,
      pressed: tap.ok,
      modal,
      snapshotStatus: snap.status,
      alertAsExpected: modal === "alert" && snap.status === 409,
      recovered: back.ok,
    };
  },

  // Leaving a field: the spike's /key tab first, then a tap on a neutral element if the keyboard stays up.
  async F12(rec, cx) {
    await ensureForeground(rec, cx);
    // Round 1 gave up after 5 s and the helper was still typing (a 503 for the next call): the wait is long now.
    const typed = await press(
      rec,
      cx,
      "/type",
      { identifier: "spike_field", text: "abc" },
      TYPE_MS,
    );
    const afterType = await readState(rec, cx);
    const tab = await press(rec, cx, "/key", { key: "tab" });
    const afterTab = await readState(rec, cx);
    let neutral = null;
    let afterNeutral = null;
    if (afterTab.keyboardUp === true) {
      neutral = await press(rec, cx, "/tap", { identifier: "spike_neutral" });
      afterNeutral = await readState(rec, cx);
    }
    let worked = "none";
    if (afterTab.keyboardUp === false) worked = "tab";
    else if (afterNeutral?.keyboardUp === false) worked = "tap on spike_neutral";
    return {
      ok: typed.ok && afterType.status === 200 && afterTab.status === 200,
      error: typed.ok ? undefined : `typing into spike_field was refused (status ${typed.status})`,
      typed: typed.ok,
      keyboardUpAfterType: afterType.keyboardUp,
      tab: tab.ok,
      keyboardUpAfterTab: afterTab.keyboardUp,
      neutralTap: neutral ? neutral.ok : null,
      keyboardUpAfterNeutral: afterNeutral ? afterNeutral.keyboardUp : null,
      worked,
    };
  },

  async F13(rec, cx) {
    await ensureForeground(rec, cx);
    const shots = [];
    let first = null;
    for (let i = 0; i < 3; i++) {
      const attempt = await httpOnce(cx, "/snapshot");
      rec.addHttp(cx, attempt);
      shots.push({
        status: attempt.status,
        ms: attempt.ms,
        ...(attempt.json ? snapshotStats(attempt.json) : {}),
      });
      if (i === 0) first = attempt.json;
    }
    if (first) await rec.writeJson("snapshot.json", first);
    const pick = (id) => {
      const el = findByIdentifier(first, id);
      return el
        ? { frame: el.frame ?? null, label: el.label ?? null, value: el.value ?? null }
        : null;
    };
    return {
      ok: shots.every((s) => s.status === 200),
      shots,
      clipped: pick("spike_clipped"),
      unclipped: pick("spike_unclipped"),
    };
  },

  async F14(rec, cx) {
    const contentSize = await simctl(rec, ["ui", cx.udid, "content_size"]);
    const appearance = await simctl(rec, ["ui", cx.udid, "appearance"]);
    const languages = await simctl(rec, [
      "spawn",
      cx.udid,
      "defaults",
      "read",
      "NSGlobalDomain",
      "AppleLanguages",
    ]);
    return {
      ok: contentSize.ok && appearance.ok && languages.ok,
      contentSize: contentSize.stdout.trim(),
      appearance: appearance.stdout.trim(),
      languages: languages.stdout.trim(),
    };
  },

  async F15(rec, cx) {
    for (let i = 0; i < 3; i++) {
      const step = await simctl(rec, ["list", "devices", "-j"]);
      cx.f15.simctlCalls.push({ command: "simctl list devices -j", ms: step.ms });
    }
    for (let i = 0; i < 3; i++) {
      const step = await simctl(rec, ["ui", cx.udid, "appearance"]);
      cx.f15.simctlCalls.push({ command: "simctl ui <udid> appearance", ms: step.ms });
    }
    let helperOk = true;
    for (const route of ["/health", "/state"]) {
      for (let i = 0; i < 3; i++) {
        const attempt = await httpOnce(cx, route);
        rec.addHttp(cx, attempt);
        cx.f15.helperRequests.push({ path: route, ms: attempt.ms });
        helperOk = helperOk && attempt.status === 200;
      }
    }
    return { ok: helperOk && rec.steps.every((s) => s.ok), simctlCalls: cx.f15.simctlCalls.length };
  },

  async F16(rec, cx) {
    const listing = await simctl(rec, ["listapps", cx.udid]);
    const ids = parseBundleIds(listing.stdout);
    const runners = runnerIds(ids);
    cx.runnerIdsAtInstall = runners;
    await rec.writeJson("runner-ids.json", {
      runnerIds: runners,
      demoAppListed: ids.includes(DEMO_APP_ID),
    });
    return {
      ok: listing.ok && runners.length > 0,
      error: runners.length > 0 ? undefined : "no helper runner identifier in listapps",
      runnerIds: runners,
    };
  },

  async F17(rec, cx) {
    const listing = await simctl(rec, ["list", "devicetypes"]);
    const types = parseDeviceTypes(listing.stdout);
    const present = deviceTypePresence(types);
    const attempt = await httpOnce(cx, "/state");
    rec.addHttp(cx, attempt);
    await rec.writeJson("device-types.json", { present, listed: types.length });
    return {
      ok: listing.ok && types.length > 0 && attempt.status === 200,
      error: types.length > 0 ? undefined : "simctl list devicetypes printed no device type",
      present,
      measuredDevice: cx.device?.name ?? null,
      screen: screenOf(attempt.json),
      notMeasured:
        "only the booted Simulator's screen is read; another device type needs a boot, which this recorder does not start",
    };
  },
};

// Before the checks: the app is launched, the helper runner is started, and /health is polled until it
// answers. F5 records these steps; they are made here so that the checks after it have a helper.
async function setUp(cx) {
  cx.setupSteps = [];
  const launch = await execStep("xcrun", ["simctl", "launch", cx.udid, DEMO_APP_ID, SPIKE_ARG], {
    cwd: cx.out,
    timeoutMs: SIMCTL_MS,
  });
  cx.setupSteps.push(launch);

  // xcodebuild forwards only TEST_RUNNER_ variables to the runner, so the names carry that prefix.
  const env = runnerEnvironment({ port: cx.port, token: cx.token, app: DEMO_APP_ID });
  const args = [
    "test-without-building",
    "-xctestrun",
    cx.xctestrun,
    "-destination",
    `id=${cx.udid}`,
  ];
  const displayArgs = [
    "test-without-building",
    "-xctestrun",
    cx.appBasenameOfXctestrun,
    "-destination",
    `id=${cx.udid}`,
  ];
  const job = startTimed("xcodebuild", args, {
    cwd: cx.out,
    env: { ...process.env, ...env },
  });
  cx.runner = job;
  cx.runnerStep = {
    command: commandText({ file: "xcodebuild", args: displayArgs, env, secrets: [cx.token] }),
    // Counts as ok while it runs; tearDown sets the real result when the runner has stopped.
    ok: true,
    code: null,
    signal: null,
    timedOut: false,
    ms: 0,
    stdout: "the runner is still running; its output is added when the run ends",
    stderr: "",
    stdoutBytes: Buffer.alloc(0),
    binaryName: null,
    stopRequested: false,
  };

  const started = performance.now();
  let attempt = null;
  while (performance.now() - started < RUNNER_START_MS) {
    if (job.hasExited()) break;
    attempt = await httpOnce(cx, "/health");
    if (attempt.status === 200) break;
    await sleep(1_000);
  }
  cx.setupHealth = attempt;
  cx.setupOk = attempt?.status === 200;
  cx.startupMs = cx.setupOk ? round(performance.now() - started) : null;
  if (!cx.setupOk) {
    cx.setupError = job.hasExited()
      ? "the runner exited before the helper answered /health"
      : "the helper did not answer /health before the start cap";
  }
}

// After the checks: the runner is stopped and its output is kept in F5; the runner identifiers are removed
// (F16) and nothing else is uninstalled. Failures here are recorded, never thrown.
async function tearDown(cx, recs, entries) {
  if (cx.runner) {
    cx.runnerStep.stopRequested = true;
    cx.runner.stop();
    let result = await Promise.race([cx.runner.done, sleep(RUNNER_STOP_MS).then(() => null)]);
    if (!result) {
      cx.runner.kill("SIGKILL");
      result = await cx.runner.done;
    }
    Object.assign(cx.runnerStep, {
      ok:
        result.code === 0 ||
        (cx.runnerStep.stopRequested && ["SIGTERM", "SIGKILL"].includes(result.signal)),
      code: result.code,
      signal: result.signal,
      timedOut: result.timedOut,
      ms: result.ms,
      stdout: result.stdout,
      stderr: result.error ? `${result.stderr}\n${result.error}` : result.stderr,
    });
    const rec5 = recs.get("F5");
    if (rec5) await refinish(rec5, entries);
  }

  const rec16 = recs.get("F16");
  if (rec16) {
    let uninstallsOk = true;
    for (const id of cx.runnerIdsAtInstall ?? []) {
      if (!RUNNER_IDS.includes(id)) continue;
      const step = await rec16.step("xcrun", ["simctl", "uninstall", cx.udid, id], {
        timeoutMs: SIMCTL_MS,
      });
      uninstallsOk = uninstallsOk && step.ok;
    }
    const listing = await rec16.step("xcrun", ["simctl", "listapps", cx.udid], {
      timeoutMs: SIMCTL_MS,
    });
    const remaining = runnerIds(parseBundleIds(listing.stdout));
    const before = rec16.outcome ?? {};
    await refinish(rec16, entries, {
      ...before,
      ok: before.ok === true && uninstallsOk && listing.ok && remaining.length === 0,
      error:
        remaining.length === 0 ? before.error : "a helper runner identifier is still installed",
      removedRunnerIds: cx.runnerIdsAtInstall ?? [],
      remainingRunnerIds: remaining,
    });
  }
}

async function refinish(rec, entries, outcome = rec.outcome) {
  const entry = await rec.finish(outcome);
  const index = entries.findIndex((e) => e.id === entry.id);
  if (index >= 0) entries[index] = entry;
  return entry;
}

async function main(argv) {
  const parsed = parseArgs(argv);
  if (parsed.list) {
    for (const check of CHECKS) console.log(`${check.id}  ${folderForCheck(check.id)}`);
    return 0;
  }
  const opts = validateOptions(parsed);
  const token = newToken();
  const out = path.resolve(opts.out);
  const appPath = path.resolve(opts.app);
  const xctestrun = path.resolve(opts.helperXctestrun);
  await stat(xctestrun).catch(() => {
    throw new Error("--helper-xctestrun does not exist");
  });
  await mkdir(out, { recursive: true });
  // The file Xcode wrote for the helper, kept as it is: the product fills a template shaped like it (spec 005, T033).
  await copyFile(xctestrun, path.join(out, "built.xctestrun"));

  const cx = {
    udid: opts.udid,
    port: opts.port,
    token,
    out,
    xctestrun,
    appPath,
    // Only the base names go into command.txt, so no user's directory is written down.
    appBasename: path.basename(appPath),
    appBasenameOfXctestrun: path.basename(xctestrun),
    device: null,
    f15: { simctlCalls: [], helperRequests: [] },
    runner: null,
    runnerStep: null,
    setupSteps: [],
    setupOk: false,
    setupHealth: null,
    setupError: null,
    startupMs: null,
    runnerIdsAtInstall: [],
  };
  const secrets = [token];
  const version = await execStep("xcodebuild", ["-version"], { cwd: out, timeoutMs: 120_000 });
  const xcodeVersion = version.ok ? version.stdout.split(/\r?\n/)[0].trim() : null;

  const recs = new Map();
  const entries = [];
  try {
    await setUp(cx);
    // The run order differs from F1 to F17 only where a check leaves a sheet or an alert up (see
    // EXECUTION_ORDER in record-lib.mjs). The summary is still written in F1 to F17 order.
    for (const check of executionOrder()) {
      const folderName = folderForCheck(check.id);
      const rec = new Recording({
        id: check.id,
        name: check.name,
        folderName,
        folder: path.join(out, folderName),
        secrets,
      });
      recs.set(check.id, rec);
      const started = performance.now();
      let outcome;
      try {
        outcome = await CHECK_BODIES[check.id](rec, cx);
      } catch (error) {
        outcome = { ok: false, error: messageOf(error) };
      }
      outcome = { ...outcome, ms: round(performance.now() - started) };
      const entry = await rec.finish(outcome);
      entries.push(entry);
      console.log(`${check.id} ${check.name}: ${entry.ok ? "ok" : "not ok"} (${outcome.ms} ms)`);
    }
  } finally {
    await tearDown(cx, recs, entries);
  }
  entries.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));

  const summary = buildSummary({
    xcodeVersion,
    iosRuntime: cx.device ? runtimeName(cx.device.runtime) : null,
    deviceName: cx.device?.name ?? null,
    udid: opts.udid,
    checks: entries,
    f15: cx.f15,
  });
  await writeFile(
    path.join(out, "summary.json"),
    redact(`${JSON.stringify(summary, null, 2)}\n`, secrets),
  );
  console.log(`wrote ${path.join(out, "summary.json")}`);
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    console.error(messageOf(error));
    process.exitCode = 2;
  },
);
