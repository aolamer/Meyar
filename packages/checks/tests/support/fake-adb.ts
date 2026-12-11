import { PNG } from "pngjs";
import { expect } from "vitest";
import { createAdb, type RunResult } from "../../src/android/adb.js";
import { descendants, hasArea, nodeText, parseDump } from "../../src/android/dump.js";
import {
  type Adb,
  AdbError,
  DEBUG_PROPERTIES,
  type LogStream,
  type ScreenNode,
} from "../../src/android/types.js";
import { isAllowed } from "./adb-allowlist.js";
import { readRecorded } from "./recorded.js";
import type { Condition, Graph, ScreenSpec, Transition, Trigger } from "./screens.js";

/**
 * The fake device of the routine Android tests. It is the REAL `createAdb` (so the sink, the quoting and the
 * allowlist are exercised by every journey) over a fake runner. The runner checks each argument list with
 * `isAllowed`, records it, and answers as a device would, from a screen graph (`screens.ts`). Answers that the
 * spike recorded come from `fixtures/demo-app/recorded/`, byte for byte where the spike has them.
 *
 * Decisions the brief did not state (see also the tests):
 * - a tap that lands on no node, or on a node that is not a field, takes the focus off every field;
 * - a deep link starts the app when it has no process, and a cold start matches a transition from the start screen
 *   or from `*`; a link that matches nothing exits 1 with the `Activity not started` error;
 * - while the app has no process the focus is the launcher, and every input is ignored (the fake models no launcher);
 * - `calls` records every argument list the runner received, refused ones included; `disallowed` only the refused ones;
 * - `reset()` returns the device to its start state, clears both lists and the fault counters.
 */

const SERIAL = "emulator-5554";
/** What `screen()` reports while the app has no process: the launcher is not a graph screen. */
const LAUNCHER_SCREEN = "launcher";
const APP_PID = "4242";
const SUCCESS_LINE = "UI hierchary dumped to: /dev/tty\n";
const IDLE_TEXT = "ERROR: could not get idle state.\n";
const HIERARCHY_END = "</hierarchy>";
const NODE_START = /<node\b[^>]*>/gu;
const FOCUS_LINE = /^ {2}mCurrentFocus=.*$/mu;
const APP_LINE = /^ {2}mFocusedApp=.*$/mu;
/** A display this small is answered at its own size; a larger one as a 40 by 80 picture. */
const SMALL_PIXELS = 250_000;
const encoder = new TextEncoder();
const NOTHING = new Uint8Array();

/** The text of a recorded file without the `exit N` line that some recordings start with. */
function recordedBody(relative: string): string {
  const text = readRecorded(relative);
  return /^exit \d+\r?\n/u.test(text) ? text.slice(text.indexOf("\n") + 1) : text;
}

/** The launcher's dump, as recorded after the crash: its XML part, without the success line. */
const LAUNCHER_XML = (() => {
  const text = recordedBody("01-dump/dump-tty.txt");
  return text.slice(0, text.indexOf(HIERARCHY_END) + HIERARCHY_END.length);
})();
/** `dumpsys window displays` while the launcher has the focus, as recorded. */
const LAUNCHER_WINDOWS = readRecorded("05-foreground/main-window-displays.txt");
const DEFAULT_PROPERTIES: Readonly<Record<string, string>> = JSON.parse(
  readRecorded("00-preflight/properties.json"),
) as Readonly<Record<string, string>>;

/** Every operation the fake answers, by the name a `Fault` refers to. */
export type Operation =
  | "devices"
  | "dump"
  | "screenshot"
  | "tap"
  | "text"
  | "keyevent"
  | "swipe"
  | "start"
  | "force-stop"
  | "pidof"
  | "getprop"
  | "setprop"
  | "logcat-clear"
  | "settings"
  | "uimode"
  | "wm-size"
  | "windows"
  | "package"
  | "pm-list";

/** `timeout`: the call is killed; `missing`: adb cannot be started; `idle`: the dump's idle error; `exit`: exit 1. */
export type FaultKind = "timeout" | "missing" | "idle" | "exit";

/** The `nth` call (from 1) of `operation` fails with `kind`. Counters start again on `reset()`. */
export interface Fault {
  readonly operation: Operation;
  readonly nth: number;
  readonly kind: FaultKind;
}

export interface FakeOptions {
  /** Values of `getprop`, by property name (the recorded values are the default). */
  readonly properties?: Readonly<Record<string, string>>;
  /** Values of `settings get`, keyed `"<namespace> <name>"`, e.g. `"global window_animation_scale"`. */
  readonly settings?: Readonly<Record<string, string>>;
  /** Values of the three debug properties at the start (`""` when not given). */
  readonly debugProperties?: Readonly<Record<string, string>>;
  /** The answer of `cmd uimode night`: yes, no or auto, or `unreadable` for an answer the sink cannot parse. No by default. */
  readonly nightMode?: "yes" | "no" | "auto" | "unreadable";
  /** The answer of `wm size`; the graph's display by default. */
  readonly displaySize?: { readonly width: number; readonly height: number };
  /** The packages installed on the device (the graph's app by default). */
  readonly packages?: readonly string[];
  readonly faults?: readonly Fault[];
}

export interface FakeDevice {
  /** The real sink, over the fake runner. */
  readonly adb: Adb;
  /** The fake runner itself, for tests of the raw bytes. It records and answers like the real one. */
  readonly run: (args: readonly string[]) => Promise<RunResult>;
  /** Every argument list the runner received, refused ones included. */
  readonly calls: readonly (readonly string[])[];
  /** The argument lists that were refused: not allowed, or not sent to this device. */
  readonly disallowed: readonly (readonly string[])[];
  /** The graph screen that is in front, or `launcher` while the app has no process. */
  screen(): string;
  /** The typed value of a field (`""` when nothing was typed). */
  typed(field: string): string;
  /** True after the app died of a crash and no deep link has started it again. */
  crashed(): boolean;
  /** The next call, of any operation, fails with `kind`. */
  failNext(kind: FaultKind): void;
  /** Back to the start state: the start screen, typed values and focus cleared, both lists emptied. */
  reset(): void;
  /** The value of a debug property as the device holds it now. */
  debugProperty(name: string): string;
  /** Every `logcat` stream the sink started, refused ones excluded. */
  readonly streams: readonly FakeStream[];
}

/** One `logcat` stream of the fake: its argument list, the line callback, and whether the sink stopped it. */
export interface FakeStream {
  readonly args: readonly string[];
  readonly onLine: (line: string) => void;
  stopped: boolean;
}

interface State {
  running: boolean;
  crashed: boolean;
  screen: string;
  values: Map<string, string>;
  focus: string | null;
  /** Dumps of the current screen that still differ (`unstableDumps` minus those already served). */
  unstableLeft: number;
}

function ok(stdout: string | Uint8Array): RunResult {
  return {
    code: 0,
    stdout: typeof stdout === "string" ? encoder.encode(stdout) : stdout,
    stderr: "",
    timedOut: false,
    missing: false,
  };
}

function failed(code: number, stdout = ""): RunResult {
  return { code, stdout: encoder.encode(stdout), stderr: "", timedOut: false, missing: false };
}

function faulted(kind: FaultKind): RunResult {
  switch (kind) {
    case "timeout":
      return { code: null, stdout: NOTHING, stderr: "", timedOut: true, missing: false };
    case "missing":
      return { code: null, stdout: NOTHING, stderr: "", timedOut: false, missing: true };
    case "idle":
      return failed(1, IDLE_TEXT);
    case "exit":
      return failed(1);
  }
}

function escapeAttribute(value: string): string {
  return value
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

/** Reverses the device-shell quoting of the sink, so the fake reads the words the device would. */
function unquote(arg: string): string {
  if (arg.length >= 2 && arg.startsWith("'") && arg.endsWith("'")) {
    return arg.slice(1, -1).replace(/'\\''/gu, "'");
  }
  return arg;
}

function operationOf(argv: readonly string[]): Operation {
  if (argv[0] === "devices") return "devices";
  if (argv[2] === "exec-out") return argv[3] === "screencap" ? "screenshot" : "dump";
  if (argv[2] === "logcat") return "logcat-clear";
  const cmd = argv.slice(3).map(unquote);
  switch (cmd[0]) {
    case "input":
      if (cmd[1] === "tap") return "tap";
      if (cmd[1] === "text") return "text";
      if (cmd[1] === "keyevent") return "keyevent";
      return "swipe";
    case "am":
      return cmd[1] === "start" ? "start" : "force-stop";
    case "pidof":
      return "pidof";
    case "getprop":
      return "getprop";
    case "setprop":
      return "setprop";
    case "settings":
      return "settings";
    case "cmd":
      return "uimode";
    case "wm":
      return "wm-size";
    case "dumpsys":
      return cmd[1] === "window" ? "windows" : "package";
    default:
      return "pm-list";
  }
}

function area(node: ScreenNode): number {
  return (node.bounds.right - node.bounds.left) * (node.bounds.bottom - node.bounds.top);
}

/** The smallest node with an area that contains the point; a later node wins a tie (it is nested deeper). */
function nodeAt(nodes: readonly ScreenNode[], x: number, y: number): ScreenNode | undefined {
  let best: ScreenNode | undefined;
  for (const node of nodes) {
    const { left, top, right, bottom } = node.bounds;
    if (!hasArea(node.bounds) || x < left || x >= right || y < top || y >= bottom) continue;
    if (best === undefined || area(node) <= area(best)) best = node;
  }
  return best;
}

/** The node, then its parent, then the parent's parent, up to the root. */
function ancestorsOf(nodes: readonly ScreenNode[], node: ScreenNode): ScreenNode[] {
  const chain = [node];
  let parent = node.parent;
  while (parent !== null) {
    const next = nodes[parent];
    if (next === undefined) break;
    chain.push(next);
    parent = next.parent;
  }
  return chain;
}

/** A node the app shows while it loads: an extra text node, which makes the dump differ from the settled one. */
function withLoadingNode(xml: string, app: string, index: number): string {
  const at = xml.lastIndexOf("</node>");
  const extra =
    `<node index="99" text="loading ${index}" resource-id="" class="android.widget.TextView" ` +
    `package="${app}" content-desc="" checkable="false" checked="false" clickable="false" ` +
    `enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" ` +
    `password="false" selected="false" bounds="[0,0][1,1]" drawing-order="99" hint="" />`;
  return xml.slice(0, at) + extra + xml.slice(at);
}

/** A dump in which every node differs from the settled one (and from every other such dump): a screen still drawing. */
function withChurn(xml: string, index: number): string {
  return xml.replace(
    / text="([^"]*)"/gu,
    (_whole, text: string) => ` text="${text} frame ${index}"`,
  );
}

/** Builds the fake device of one graph. Every instance starts in the graph's start state. */
export function createFakeDevice(graph: Graph, options: FakeOptions = {}): FakeDevice {
  const calls: string[][] = [];
  const disallowed: string[][] = [];
  const counts = new Map<Operation, number>();
  const pending: FaultKind[] = [];
  const streams: FakeStream[] = [];
  const debugInitial = (): Map<string, string> =>
    new Map(DEBUG_PROPERTIES.map((name) => [name, options.debugProperties?.[name] ?? ""]));
  let debugValues = debugInitial();
  const installed = options.packages ?? [graph.app];
  let pngBytes: Uint8Array | undefined;

  function spec(name: string): ScreenSpec {
    const found = graph.screens[name];
    if (found === undefined) throw new Error(`the fake has no screen "${name}"`);
    return found;
  }

  function startState(): State {
    return {
      running: graph.processRunning,
      crashed: false,
      screen: graph.start,
      values: new Map(),
      focus: null,
      unstableLeft: spec(graph.start).unstableDumps,
    };
  }

  let state: State = startState();

  function arrive(name: string): void {
    state.screen = name;
    state.focus = null;
    state.unstableLeft = spec(name).unstableDumps;
  }

  function linkOf(on: Trigger): string | undefined {
    return "link" in on ? on.link : undefined;
  }

  function holds(condition: Condition | undefined): boolean {
    if (condition === undefined) return true;
    const value = state.values.get(condition.field) ?? "";
    const matched = new RegExp(condition.matches, "u").test(value);
    return condition.negate === true ? !matched : matched;
  }

  /** The first transition, in file order, that starts here (or from any screen) and matches the input. */
  function find(from: string, matches: (on: Trigger) => boolean): Transition | undefined {
    return graph.transitions.find(
      (transition) =>
        (transition.from === "*" || transition.from === from) &&
        matches(transition.on) &&
        holds(transition.if),
    );
  }

  function apply(transition: Transition): void {
    if (transition.crash === true) {
      state.running = false;
      state.crashed = true;
      state.values.clear();
      state.focus = null;
      return;
    }
    if (transition.to !== undefined) arrive(transition.to);
  }

  /** The screen's XML with the typed values and the focused flag of its fields applied. */
  function fieldsApplied(screen: ScreenSpec): string {
    return screen.xml.replace(NODE_START, (tag) => {
      const id = /\sresource-id="([^"]*)"/u.exec(tag)?.[1];
      if (id === undefined || !screen.fields.includes(id)) return tag;
      const text = escapeAttribute(state.values.get(id) ?? "");
      const focused = state.focus === id ? "true" : "false";
      return tag
        .replace(/\stext="[^"]*"/u, ` text="${text}"`)
        .replace(/\sfocused="(?:true|false)"/u, ` focused="${focused}"`);
    });
  }

  function dumpText(): string {
    if (!state.running) return `${LAUNCHER_XML}${SUCCESS_LINE}`;
    const screen = spec(state.screen);
    const xml = fieldsApplied(screen);
    if (state.unstableLeft === 0) return `${xml}${SUCCESS_LINE}`;
    const index = screen.unstableDumps - state.unstableLeft + 1;
    state.unstableLeft -= 1;
    const changed =
      screen.churn === "all" ? withChurn(xml, index) : withLoadingNode(xml, graph.app, index);
    return `${changed}${SUCCESS_LINE}`;
  }

  function windowsText(): string {
    if (!state.running) return LAUNCHER_WINDOWS;
    const screen = spec(state.screen);
    const pkg = screen.windows === "app" ? graph.app : screen.windows;
    return LAUNCHER_WINDOWS.replace(
      FOCUS_LINE,
      `  mCurrentFocus=Window{3f1c2d u0 ${pkg}/${pkg}.MainActivity}`,
    ).replace(APP_LINE, `  mFocusedApp=ActivityRecord{5a0b1e u0 ${pkg}/.MainActivity t11}`);
  }

  function screenshotBytes(): Uint8Array {
    if (pngBytes === undefined) {
      const { width, height } = graph.display;
      const small = width * height <= SMALL_PIXELS;
      const image = new PNG({ width: small ? width : 40, height: small ? height : 80 });
      image.data.fill(255);
      pngBytes = new Uint8Array(PNG.sync.write(image));
    }
    return pngBytes;
  }

  function tap(x: number, y: number): void {
    if (!state.running) return;
    const screen = spec(state.screen);
    const snapshot = parseDump(fieldsApplied(screen), 0, 0);
    const hit = nodeAt(snapshot.nodes, x, y);
    if (hit === undefined) {
      state.focus = null;
      return;
    }
    const chain = ancestorsOf(snapshot.nodes, hit);
    state.focus = chain.find((node) => screen.fields.includes(node.resourceId))?.resourceId ?? null;
    // The names a tap answers to: the hit node and its clickable ancestors, by id, and by their own or their
    // descendants' text.
    const ids = new Set<string>();
    const texts = new Set<string>();
    for (const node of chain) {
      if (node !== hit && !node.clickable) continue;
      ids.add(node.resourceId);
      texts.add(nodeText(node));
      for (const order of descendants(snapshot.nodes, node.order)) {
        const inner = snapshot.nodes[order];
        if (inner !== undefined) texts.add(nodeText(inner));
      }
    }
    const transition = find(
      state.screen,
      (on) => ("tapId" in on && ids.has(on.tapId)) || ("tapText" in on && texts.has(on.tapText)),
    );
    if (transition !== undefined) apply(transition);
  }

  function typeText(text: string): void {
    const field = state.focus;
    if (!state.running || field === null) return;
    state.values.set(field, (state.values.get(field) ?? "") + text);
    const transition = find(state.screen, (on) => "digits" in on);
    if (transition !== undefined) apply(transition);
  }

  function keyevent(key: string): void {
    if (!state.running) return;
    if (key === "KEYCODE_DEL") {
      const field = state.focus;
      if (field !== null) state.values.set(field, (state.values.get(field) ?? "").slice(0, -1));
      return;
    }
    if (key === "KEYCODE_TAB") {
      state.focus = null;
      const transition = find(state.screen, (on) => "tab" in on);
      if (transition !== undefined) apply(transition);
      return;
    }
    if (key === "KEYCODE_BACK") {
      const transition = find(state.screen, (on) => "back" in on);
      if (transition !== undefined) apply(transition);
    }
  }

  function swipe(): void {
    if (!state.running) return;
    const transition = find(state.screen, (on) => "swipe" in on);
    if (transition !== undefined) apply(transition);
  }

  function start(uri: string, pkg: string): RunResult {
    const from = state.running ? state.screen : graph.start;
    const transition = pkg === graph.app ? find(from, (on) => linkOf(on) === uri) : undefined;
    if (transition === undefined) {
      return failed(
        1,
        `Starting: Intent { act=android.intent.action.VIEW dat=${uri} pkg=${pkg} }\n` +
          `Error: Activity not started, unable to resolve Intent { act=android.intent.action.VIEW ` +
          `dat=${uri} flg=0x10000000 xflg=0x4 pkg=${pkg} }\n`,
      );
    }
    if (!state.running) {
      state.running = true;
      state.values.clear();
    }
    state.crashed = false;
    apply(transition);
    return ok(recordedBody("06-start/am-start-view.txt"));
  }

  function stop(pkg: string): void {
    if (pkg !== graph.app) return;
    state.running = false;
    state.crashed = false;
    state.values.clear();
    state.focus = null;
  }

  function propertyValue(name: string): string {
    const debug = debugValues.get(name);
    if (debug !== undefined) return debug;
    return options.properties?.[name] ?? DEFAULT_PROPERTIES[name] ?? "";
  }

  function settingValue(namespace: string, name: string): string {
    const overridden = options.settings?.[`${namespace} ${name}`];
    if (overridden !== undefined) return overridden;
    return readRecorded(`00-preflight/settings-${namespace}-${name}.txt`).trim();
  }

  function answer(operation: Operation, call: readonly string[]): RunResult {
    const cmd = call[2] === "shell" ? call.slice(3).map(unquote) : [];
    switch (operation) {
      case "devices":
        return ok(readRecorded("00-preflight/adb-devices-l.txt"));
      case "dump":
        return ok(dumpText());
      case "screenshot":
        return ok(screenshotBytes());
      case "tap":
        tap(Number(cmd[2]), Number(cmd[3]));
        return ok("");
      case "text":
        typeText(cmd[2] ?? "");
        return ok("");
      case "keyevent":
        keyevent(cmd[2] ?? "");
        return ok("");
      case "swipe":
        swipe();
        return ok("");
      case "start":
        return start(cmd[cmd.indexOf("-d") + 1] ?? "", cmd[cmd.length - 1] ?? "");
      case "force-stop":
        stop(cmd[2] ?? "");
        return ok("");
      case "pidof":
        return state.running && (cmd[1] ?? "") === graph.app ? ok(`${APP_PID}\n`) : failed(1);
      case "getprop":
        return ok(`${propertyValue(cmd[1] ?? "")}\n`);
      case "setprop":
        if (debugValues.has(cmd[1] ?? "")) debugValues.set(cmd[1] ?? "", cmd[2] ?? "");
        return ok("");
      case "logcat-clear":
        return ok("");
      case "settings":
        return ok(`${settingValue(cmd[2] ?? "", cmd[3] ?? "")}\n`);
      case "uimode":
        return ok(
          options.nightMode === "unreadable"
            ? "Unknown command\n"
            : `Night mode: ${options.nightMode ?? "no"}\n`,
        );
      case "wm-size": {
        const size = options.displaySize ?? graph.display;
        return ok(`Physical size: ${size.width}x${size.height}\n`);
      }
      case "windows":
        return ok(windowsText());
      case "package":
        return ok(
          installed.includes(cmd[2] ?? "")
            ? readRecorded("12-package/dumpsys-package.txt")
            : `Unable to find package: ${cmd[2] ?? ""}\n`,
        );
      case "pm-list":
        return ok(installed.includes(cmd[3] ?? "") ? `package:${cmd[3] ?? ""}\n` : "");
    }
  }

  async function run(argv: readonly string[]): Promise<RunResult> {
    const call = [...argv];
    calls.push(call);
    const targetsDevice = call[0] === "devices" || (call[0] === "-s" && call[1] === SERIAL);
    if (!targetsDevice || !isAllowed(call)) {
      disallowed.push(call);
      throw new AdbError("refused", `the fake device refuses this call: ${call.join(" ")}`);
    }
    const operation = operationOf(call);
    const count = (counts.get(operation) ?? 0) + 1;
    counts.set(operation, count);
    const injected =
      pending.shift() ??
      options.faults?.find((fault) => fault.operation === operation && fault.nth === count)?.kind;
    if (injected !== undefined) return faulted(injected);
    return answer(operation, call);
  }

  /** The fake of the `logcat` stream: refused unless the allowlist accepts it, as every other call. */
  function stream(
    _file: string,
    args: readonly string[],
    onLine: (line: string) => void,
  ): LogStream {
    const call = [...args];
    calls.push(call);
    if (!isAllowed(call)) {
      disallowed.push(call);
      throw new AdbError("refused", `the fake device refuses this call: ${call.join(" ")}`);
    }
    const entry: FakeStream = { args: call, onLine, stopped: false };
    streams.push(entry);
    let finish: () => void = () => undefined;
    const ended = new Promise<void>((resolve) => {
      finish = resolve;
    });
    return {
      ended,
      async stop() {
        entry.stopped = true;
        finish();
      },
    };
  }

  const adb = createAdb({ serial: SERIAL, run: (_file, args) => run(args), stream });

  return {
    adb,
    run,
    calls,
    disallowed,
    screen: () => (state.running ? state.screen : LAUNCHER_SCREEN),
    typed: (field) => state.values.get(field) ?? "",
    crashed: () => state.crashed,
    failNext: (kind) => {
      pending.push(kind);
    },
    reset: () => {
      state = startState();
      calls.length = 0;
      disallowed.length = 0;
      streams.length = 0;
      counts.clear();
      pending.length = 0;
      debugValues = debugInitial();
    },
    debugProperty: (name) => debugValues.get(name) ?? "",
    streams,
  };
}

/** Asserts that the fake refused no call. Use it at the end of every journey test. */
export function expectNoDisallowedCalls(device: Pick<FakeDevice, "disallowed">): void {
  expect(device.disallowed.map((call) => call.join(" "))).toEqual([]);
}
