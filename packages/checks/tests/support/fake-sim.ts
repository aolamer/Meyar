import { PNG } from "pngjs";
import { HelperError } from "../../src/ios/helper-client.js";
import {
  type ContentSize,
  type ExpectedElement,
  type HelperElement,
  type HelperSnapshot,
  type HelperState,
  type IosOperation,
  type PacedSim,
  type Sim,
  type SimDevice,
  validateCoordinate,
  validateDigits,
  validateExpected,
  validateLength,
} from "../../src/ios/types.js";
import { matchesAllowedCommand, matchesAllowedLink } from "./ios-allowlist.js";
import type { IosGraph, IosScreen, IosTransition } from "./ios-screens.js";

/**
 * The fake Simulator of the routine iOS tests. It implements `Sim` over a screen graph (`ios-screens.ts`), so the
 * journeys and the guard run on any host with no Mac. It mirrors the real sink in three ways: each call is checked
 * with the same validators (`validateDigits`, `validateCoordinate`, `validateLength`, `validateExpected`) before
 * anything happens; each call that the sink makes through `xcrun` is built as an argument list and checked with
 * `matchesAllowedCommand`; and a press is counted only when it is accepted. Every call is recorded with its outcome,
 * so a test can assert that no press followed a refusal.
 *
 * Traps, each switched on by a test:
 * - `modalAt(step)`: from the step on, `state()` says a system alert is in front and every press is refused. The
 *   step is the number of accepted presses so far.
 * - `departAt(step, { crashed })`: from the step on, the app is in the background (or not running, when crashed),
 *   and presses are refused.
 * - `failAt(operation, nth)`: the nth call of that operation (counting every call) rejects.
 * - `slow(operation, ms)`: that operation answers after a delay.
 * - `truncateSnapshot()`: every snapshot says it is truncated.
 * - `moveElementAfterSnapshot(identifier, dx, dy)`: once a snapshot of that screen has been served, the element is
 *   drawn at the new place, so a tap at its old point is refused with `element_changed`.
 *
 * The traps stay in force until the fake is discarded: a test builds a new fake for a new scenario.
 */

export const FAKE_UDID = "5E1F0C2A-7B3D-4C8E-9A10-2B3C4D5E6F70";
export const FAKE_APP = "dev.meyar.demo.store";
const FAKE_NAME = "iPhone 17";
const FAKE_RUNTIME = "iOS 26.0";
const FAKE_XCODE = { xcode: "26.0", build: "17A400" } as const;
const FAKE_HELPER_XCTESTRUN = "/fake/helper.xctestrun";
const FAKE_APP_VERSION = { version: "1.0", build: "1" } as const;

/** Where the fake's calls go: the booted Simulator and the configured app. */
export interface CommandTarget {
  readonly udid: string;
  readonly app: string;
}

/** An argument list for `xcrun` or `xcodebuild`, as the sink would pass it. */
export interface Command {
  readonly file: "xcrun" | "xcodebuild";
  readonly args: readonly string[];
}

function simctl(...args: string[]): Command {
  return { file: "xcrun", args: ["simctl", ...args] };
}

/**
 * The argument list the sink sends for one operation, or `null` when the operation sends none that the allowlist
 * covers. `helperBuild`, `helperStart`, `helperStop` and `licenceAccepted` are not listed: the argument lists the
 * sink builds for them are not all on the allowlist, and the fake does not guess at them.
 */
export function commandFor(
  operation: IosOperation,
  target: CommandTarget,
  args: readonly unknown[] = [],
): Command | null {
  const { udid, app } = target;
  switch (operation) {
    case "devices":
      return simctl("list", "devices", "-j");
    case "toolsVersion":
      return { file: "xcodebuild", args: ["-version"] };
    case "contentSize":
      return simctl("ui", udid, "content_size");
    case "appearance":
      return simctl("ui", udid, "appearance");
    case "languages":
      return simctl("spawn", udid, "defaults", "read", "NSGlobalDomain", "AppleLanguages");
    case "screenshot":
      // The real sink writes the picture into a private folder it makes for it (fact F3: `-` writes a file named `-`).
      return simctl("io", udid, "screenshot", "--type=png", "/tmp/meyar-shot-fake/shot-1.png");
    case "launchApp":
      return simctl("launch", udid, app);
    case "stopApp":
      return simctl("terminate", udid, app);
    case "openLink":
      // No command: the sink opens a link through the helper (`POST /open`), so the link rule is checked on its own.
      return null;
    case "appInfo":
      return simctl("appinfo", udid, String(args[0]));
    default:
      return null;
  }
}

/** One call the fake received. `outcome` is `refused` when a check, a trap or an injected failure stopped it. */
export interface CallRecord {
  readonly operation: IosOperation;
  readonly args: readonly unknown[];
  outcome: "accepted" | "refused";
  reason: string | null;
}

export interface FakeSimOptions {
  /** The bundle identifier of the configured app. The fake refuses any other one. */
  readonly app?: string;
  /** Whether the app is installed on the Simulator (default true). */
  readonly installed?: boolean;
}

interface Movement {
  readonly identifier: string;
  readonly dx: number;
  readonly dy: number;
  readonly screen: string;
}

function area(element: HelperElement): number {
  return element.frame.width * element.frame.height;
}

function sameElement(element: HelperElement, expected: ExpectedElement): boolean {
  return (
    element.type === expected.type &&
    element.identifier === expected.identifier &&
    element.label === expected.label
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class FakeSim implements Sim, PacedSim {
  private readonly graph: IosGraph;
  private readonly target: CommandTarget;
  private readonly installed: boolean;
  private readonly log: CallRecord[] = [];
  private readonly failures: { readonly operation: IosOperation; readonly nth: number }[] = [];
  private readonly delays = new Map<IosOperation, number>();
  private readonly pictures = new Map<string, Uint8Array>();
  private current: string;
  private presses = 0;
  private modalFrom: number | null = null;
  private departure: { readonly from: number; readonly crashed: boolean } | null = null;
  private terminated = false;
  private truncated = false;
  private armed: Movement | null = null;
  private moved: Movement | null = null;
  private beforeTap: Movement | null = null;
  private jitter: { readonly identifier: string; readonly step: number; reads: number } | null =
    null;

  constructor(graph: IosGraph, options: FakeSimOptions = {}) {
    this.graph = graph;
    this.target = { udid: FAKE_UDID, app: options.app ?? FAKE_APP };
    this.installed = options.installed ?? true;
    this.current = graph.start;
  }

  // -------------------------------------------------------------------------------------------------------------------
  // What a test reads and switches

  /** Every call, in order, refused ones included. */
  get calls(): readonly CallRecord[] {
    return this.log;
  }

  /** How many calls of this operation were made, refused ones included. */
  count(operation: IosOperation): number {
    return this.log.filter((call) => call.operation === operation).length;
  }

  /** How many presses were accepted: taps, typed digits, cleared fields, left fields, swipes and activations. */
  pressCount(): number {
    return this.presses;
  }

  /** The screen the app is on now. */
  currentScreen(): string {
    return this.current;
  }

  /** From the step on (the number of accepted presses), a system alert is in front. */
  modalAt(step: number): void {
    this.modalFrom = step;
  }

  /** From the step on, the app is in the background, or not running when `crashed` is set. */
  departAt(step: number, options: { readonly crashed: boolean }): void {
    this.departure = { from: step, crashed: options.crashed };
  }

  /** The nth call of `operation` (counting every call) rejects. */
  failAt(operation: IosOperation, nth: number): void {
    this.failures.push({ operation, nth });
  }

  /** The operation answers after `ms` milliseconds. */
  slow(operation: IosOperation, ms: number): void {
    this.delays.set(operation, ms);
  }

  /** Every snapshot from now on says it is truncated. */
  truncateSnapshot(): void {
    this.truncated = true;
  }

  /**
   * The element moves by (dx, dy) once a snapshot of the current screen has been served. The snapshot that arms it
   * is answered before the move, as it would be on a device that moves after the snapshot.
   */
  moveElementAfterSnapshot(identifier: string, dx: number, dy: number): void {
    if (!this.screen().snapshot.elements.some((element) => element.identifier === identifier)) {
      throw new Error(`screen ${this.current} has no element ${identifier}`);
    }
    this.armed = { identifier, dx, dy, screen: this.current };
  }

  // -------------------------------------------------------------------------------------------------------------------
  // The Sim operations

  /**
   * The element moves by (dx, dy) just before the next tap is checked, so a tap at its old point is refused with
   * `element_changed`, as the helper refuses it when the element has moved since the snapshot the tap was aimed on.
   */
  moveElementBeforeNextTap(identifier: string, dx: number, dy: number): void {
    this.beforeTap = { identifier, dx, dy, screen: this.current };
  }

  /** Every snapshot from now on moves the element one step further down, so no two reads of the screen agree. */
  jitterEveryRead(identifier: string, step: number): void {
    this.jitter = { identifier, step, reads: 0 };
  }

  /** The fake has no time: a pause of the surface between two looks is over at once, and counted. */
  readonly pauses: number[] = [];

  pause(ms: number): Promise<void> {
    this.pauses.push(ms);
    return Promise.resolve();
  }

  devices(): Promise<SimDevice[]> {
    return this.run("devices", [], () => [
      { udid: FAKE_UDID, name: FAKE_NAME, runtime: FAKE_RUNTIME, booted: true },
    ]);
  }

  toolsVersion(): Promise<{ xcode: string; build: string } | null> {
    return this.run("toolsVersion", [], () => ({ ...FAKE_XCODE }));
  }

  licenceAccepted(): Promise<boolean | null> {
    return this.run("licenceAccepted", [], () => true);
  }

  appInfo(
    bundleId: string,
  ): Promise<{ installed: boolean; version: string | null; build: string | null }> {
    return this.run("appInfo", [bundleId], () => {
      if (bundleId !== this.target.app) {
        throw new Error("appInfo refused: the identifier is not the configured app's");
      }
      if (!this.installed) return { installed: false, version: null, build: null };
      return { installed: true, ...FAKE_APP_VERSION };
    });
  }

  contentSize(): Promise<ContentSize | "unknown"> {
    return this.run("contentSize", [], () => this.screen().readings.contentSize);
  }

  appearance(): Promise<"light" | "dark" | "unknown"> {
    return this.run("appearance", [], () => this.screen().readings.appearance);
  }

  languages(): Promise<string[] | null> {
    return this.run("languages", [], () => {
      const languages = this.screen().readings.languages;
      return languages === null ? null : [...languages];
    });
  }

  openLink(url: string): Promise<"opened" | "failed"> {
    return this.run("openLink", [url], (): "opened" | "failed" => {
      // As the helper does: no link is opened while a system alert or sheet is in front.
      if (this.modalActive()) return "failed";
      const transition = this.find((item) => item.on === "link" && item.url === url);
      if (transition === undefined) return "failed";
      // The system starts the app when it is not running, as the user's own tap on a link would.
      this.terminated = false;
      this.current = transition.to;
      return "opened";
    });
  }

  launchApp(): Promise<"ok" | "failed"> {
    return this.run("launchApp", [], (): "ok" | "failed" => {
      if (!this.installed) return "failed";
      if (this.terminated) {
        this.terminated = false;
        this.current = this.graph.start;
      }
      return "ok";
    });
  }

  stopApp(): Promise<void> {
    return this.run("stopApp", [], () => {
      this.terminated = true;
    });
  }

  screenshot(): Promise<Uint8Array> {
    return this.run("screenshot", [], () => this.picture());
  }

  helperBuild(): Promise<{ cached: boolean; xctestrun: string }> {
    return this.run("helperBuild", [], () => ({ cached: false, xctestrun: FAKE_HELPER_XCTESTRUN }));
  }

  helperStart(): Promise<void> {
    return this.run("helperStart", [], () => undefined);
  }

  helperStop(): Promise<void> {
    return this.run("helperStop", [], () => undefined);
  }

  state(): Promise<HelperState> {
    return this.run("state", [], (): HelperState => {
      const screen = this.screen().state;
      return {
        app: this.appState(),
        modal: this.modalActive() ? "alert" : screen.modal,
        keyboardUp: screen.keyboardUp,
        screen: screen.screen,
      };
    });
  }

  snapshot(): Promise<HelperSnapshot> {
    return this.run("snapshot", [], () => {
      const answer: HelperSnapshot = {
        elements: this.jittered(this.visibleElements()),
        truncated: this.truncated,
      };
      // The move happens after this answer, so the answer still shows the element where it was.
      if (this.armed !== null && this.armed.screen === this.current) {
        this.moved = this.armed;
        this.armed = null;
      }
      return answer;
    });
  }

  tap(x: number, y: number, expect: ExpectedElement): Promise<void> {
    return this.run(
      "tap",
      [x, y, expect],
      () => {
        if (!validateCoordinate(x) || !validateCoordinate(y)) {
          throw new Error("validateCoordinate refused the point");
        }
        const element = validateExpected(expect);
        if (element === null) throw new Error("validateExpected refused the element a tap names");
        this.requireUnblocked();
        if (this.beforeTap !== null) {
          this.moved = this.beforeTap;
          this.beforeTap = null;
        }
        const hit = this.elementAt(x, y);
        if (hit === undefined || !sameElement(hit, element)) {
          // What the sink throws when the helper refuses the tap: a refusal with the reason `element_changed`.
          throw new HelperError(
            "refused",
            `element_changed: no ${element.identifier} is at (${x}, ${y})`,
            "element_changed",
          );
        }
        const transition = this.find((item) => item.on === "tap" && item.x === x && item.y === y);
        if (transition !== undefined) this.current = transition.to;
      },
      true,
    );
  }

  typeDigits(text: string): Promise<void> {
    return this.run(
      "typeDigits",
      [text],
      () => {
        if (!validateDigits(text)) {
          throw new Error("validateDigits refused the text: digits and + only, 1 to 20 characters");
        }
        this.requireUnblocked();
        const transition = this.find((item) => item.on === "type" && item.text === text);
        if (transition !== undefined) this.current = transition.to;
      },
      true,
    );
  }

  clearField(length: number): Promise<void> {
    return this.run(
      "clearField",
      [length],
      () => {
        if (!validateLength(length)) {
          throw new Error("validateLength refused the length: an integer from 0 to 200");
        }
        this.requireUnblocked();
      },
      true,
    );
  }

  leaveField(x: number, y: number, expect: ExpectedElement): Promise<"left" | "unavailable"> {
    return this.run(
      "leaveField",
      [x, y, expect],
      (): "left" | "unavailable" => {
        if (!validateCoordinate(x) || !validateCoordinate(y)) {
          throw new Error("validateCoordinate refused the point");
        }
        const element = validateExpected(expect);
        if (element === null) throw new Error("validateExpected refused the element a tap names");
        this.requireUnblocked();
        if (this.beforeTap !== null) {
          this.moved = this.beforeTap;
          this.beforeTap = null;
        }
        // The helper presses only the element it was told, as a tap does (S12).
        const hit = this.elementAt(x, y);
        if (hit === undefined || !sameElement(hit, element)) {
          throw new HelperError(
            "refused",
            `element_changed: no ${element.identifier} is at (${x}, ${y})`,
            "element_changed",
          );
        }
        const keyboardWasUp = this.screen().state.keyboardUp;
        const transition = this.find((item) => item.on === "tap" && item.x === x && item.y === y);
        if (transition !== undefined) this.current = transition.to;
        return keyboardWasUp ? "left" : "unavailable";
      },
      true,
    );
  }

  swipe(x1: number, y1: number, x2: number, y2: number): Promise<void> {
    return this.run(
      "swipe",
      [x1, y1, x2, y2],
      () => {
        if (![x1, y1, x2, y2].every((value) => validateCoordinate(value))) {
          throw new Error("validateCoordinate refused a point of the swipe");
        }
        this.requireUnblocked();
      },
      true,
    );
  }

  activate(): Promise<void> {
    return this.run(
      "activate",
      [],
      () => {
        if (this.modalActive()) {
          throw new Error("system_modal: a system alert is in front; nothing was pressed");
        }
      },
      true,
    );
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Internals

  /**
   * Records the call, checks it, and runs the body. Anything the body or a check throws is a refusal, and the call
   * is not a press. A press counts only when the body returns.
   */
  private async run<T>(
    operation: IosOperation,
    args: readonly unknown[],
    body: () => T,
    press = false,
  ): Promise<T> {
    const record: CallRecord = { operation, args, outcome: "accepted", reason: null };
    this.log.push(record);
    try {
      this.checkCommand(operation, args);
      const nth = this.count(operation);
      if (this.failures.some((failure) => failure.operation === operation && failure.nth === nth)) {
        throw new Error(`${operation} failed: injected failure on call ${nth}`);
      }
      const delay = this.delays.get(operation);
      if (delay !== undefined) await sleep(delay);
      const result = body();
      if (press) this.presses += 1;
      return result;
    } catch (error) {
      record.outcome = "refused";
      record.reason = error instanceof Error ? error.message : String(error);
      throw error;
    }
  }

  /** The argument list the sink would send for this call must pass the allowlist. */
  private checkCommand(operation: IosOperation, args: readonly unknown[]): void {
    if (operation === "openLink") {
      const link = matchesAllowedLink(String(args[0]));
      // The sink's own words for a link it will not open (sim.ts), so a caller reads the same refusal from either.
      if (!link.ok) throw new Error(`The link is refused: ${link.reason}`);
      return;
    }
    const command = commandFor(operation, this.target, args);
    if (command === null) return;
    const verdict = matchesAllowedCommand(command.file, command.args);
    if (verdict.ok) return;
    throw new Error(`the sink would not send this call: ${verdict.reason}`);
  }

  private requireUnblocked(): void {
    if (this.modalActive()) {
      throw new Error("system_modal: a system alert is in front; nothing was pressed");
    }
    const app = this.appState();
    if (app !== "foreground") {
      throw new Error(`not_foreground: the app is ${app}; nothing was pressed`);
    }
  }

  private modalActive(): boolean {
    return this.modalFrom !== null && this.presses >= this.modalFrom;
  }

  private appState(): HelperState["app"] {
    if (this.departure !== null && this.presses >= this.departure.from) {
      return this.departure.crashed ? "notRunning" : "background";
    }
    return this.terminated ? "notRunning" : "foreground";
  }

  private screen(): IosScreen {
    const found = this.graph.screens[this.current];
    if (found === undefined) throw new Error(`the fake has no screen "${this.current}"`);
    return found;
  }

  private find(matches: (transition: IosTransition) => boolean): IosTransition | undefined {
    return this.screen().transitions.find(matches);
  }

  /** The snapshot with the jittered element moved down by its step for each read so far (no change when not armed). */
  private jittered(elements: HelperElement[]): HelperElement[] {
    const jitter = this.jitter;
    if (jitter === null) return elements;
    jitter.reads += 1;
    const dy = jitter.step * jitter.reads;
    return elements.map((element) =>
      element.identifier === jitter.identifier
        ? { ...element, frame: { ...element.frame, y: element.frame.y + dy } }
        : element,
    );
  }

  /** The elements of the current screen, with the moved element at its new place once the move is in effect. */
  private visibleElements(): HelperElement[] {
    const elements = this.screen().snapshot.elements;
    const move = this.moved;
    if (move === null || move.screen !== this.current) return [...elements];
    return elements.map((element) =>
      element.identifier === move.identifier
        ? {
            ...element,
            frame: {
              ...element.frame,
              x: element.frame.x + move.dx,
              y: element.frame.y + move.dy,
            },
          }
        : element,
    );
  }

  /** The smallest element that holds the point; a later element wins a tie, as a nested one does on the device. */
  private elementAt(x: number, y: number): HelperElement | undefined {
    let best: HelperElement | undefined;
    for (const element of this.visibleElements()) {
      const { x: left, y: top, width, height } = element.frame;
      if (x < left || x >= left + width || y < top || y >= top + height) continue;
      if (best === undefined || area(element) <= area(best)) best = element;
    }
    return best;
  }

  private picture(): Uint8Array {
    const screen = this.screen();
    if (screen.picture !== null) return screen.picture;
    const cached = this.pictures.get(this.current);
    if (cached !== undefined) return cached;
    // The Simulator's picture is in pixels: the screen's size in points times its scale.
    const { width: points, height: tall, scale } = screen.state.screen;
    const image = new PNG({ width: Math.round(points * scale), height: Math.round(tall * scale) });
    image.data.fill(255);
    const bytes = new Uint8Array(PNG.sync.write(image));
    this.pictures.set(this.current, bytes);
    return bytes;
  }
}
