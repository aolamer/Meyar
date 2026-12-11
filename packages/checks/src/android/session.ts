import type { ScreenshotSaver } from "../browser/screenshot.js";
import { debugLog } from "../debug.js";
import { type SignalSource, stopOnInterrupt } from "../interrupt.js";
import type { OutlineItem } from "../map/inspect.js";
import type { AndroidFind } from "../map/schema.js";
import type { AppLogRefusal } from "../run/types.js";
import type { ElementFacts } from "../safety/gate.js";
import type { DetectionResult } from "../safety/payment-detect.js";
import { isAtLeast, PhaseController } from "../safety/phases.js";
import { APP_LOG_PLATFORM, AppLogReader } from "../signals/app-log.js";
import type { SignalRecorder } from "../signals/recorder.js";
import type {
  CandidatesOptions,
  CandidatesResult,
  Departure,
  Environment,
  FoundMapElement,
  Handle,
  LayoutReading,
  Point,
  SafetyReading,
  Scope,
  Surface,
  SurfaceSignals,
} from "../surface/surface.js";
import { apartFromMoving, scrollLimitOn, swipeMovedNothing } from "./apart.js";
import { readDirection } from "./direction.js";
import { centre, DumpError, hasArea } from "./dump.js";
import { labelBefore, roleOf, toFacts } from "./facts.js";
import { candidateOf, labelCutOffBelow, resolveFind } from "./find.js";
import { checkForeground, recover } from "./foreground.js";
import { hasMovingPart, isMoving } from "./moving.js";
import { buildOutline } from "./outline.js";
import { detectPaymentOnScreen } from "./payment.js";
import {
  ANDROID_SETTLE_MIN_READS,
  type Clock,
  displayOf,
  isPartialList,
  listEndsOnScreen,
  listStartsOnScreen,
  realClock,
  SnapshotSource,
  sameScreen,
  scrollables,
  scrollUp,
  settle,
  swipeRegion,
} from "./screen.js";
import { capture } from "./shot.js";
import {
  type Adb,
  AdbError,
  type Bounds,
  DEBUG_PROPERTIES,
  type DebugProperty,
  type LogStream,
  type ScreenNode,
  type Snapshot,
} from "./types.js";
import { detectWall, systemWindowWall } from "./walls.js";

/** The swipes one lookup may make to find a node that is off the screen. */
const DEFAULT_SCROLL_LIMIT = 4;
/** An unknown focus is looked at up to this many times, in all, before it is believed. */
const FOCUS_LOOKS = 3;
const FOCUS_WAIT_MS = 700;
/** The pause before a dump that could not be read is taken again. */
const READ_RETRY_MS = 500;
/** The pause before a field that did not show the focus right after a tap is read once more. */
const FOCUS_SETTLE_MS = 800;
/** The settle of this surface: a dump of this screen can take 4.7 s, so the 10 s limit alone is not enough reads. */
const SETTLE_OPTIONS = { minReads: ANDROID_SETTLE_MIN_READS };
/** The settle of a read: a screen that mostly holds still is read apart from the part that keeps changing (`moving.ts`). */
const SETTLE_APART_OPTIONS = { ...SETTLE_OPTIONS, setAside: true };

const NO_DETECTION: DetectionResult = { paymentControls: false, checkoutPage: false, findings: [] };

export interface AndroidSurfaceOptions {
  readonly adb: Adb;
  /** The package of the app under test. Only its nodes are ever read or pressed. */
  readonly app: string;
  /** The deep link that starts the app again after a departure or a crash. Null: no restart. */
  readonly restartLink?: string | null;
  readonly clock?: Clock;
  readonly phaseController?: PhaseController;
  readonly wait?: (ms: number) => Promise<void>;
  readonly environment?: Readonly<Record<string, string>> | null;
  readonly scrollLimit?: number;
  /** The app's debug log session (spec 008, research 12 and 13). Null or absent: no plan, nothing is switched on. */
  readonly appLog?: AppLogSetup | null;
}

/** The three debug properties a log session sets, and nothing else (research 12). */
export const APP_LOG_PROPERTIES = DEBUG_PROPERTIES;
export type AppLogProperty = DebugProperty;

/**
 * The device calls a log session makes. `appLogDeviceOf` builds the real one on the sink; the tests give a stand-in.
 */
export interface AppLogDevice {
  /** The property's value, `""` when it is not set; null when it cannot be read. */
  readProperty(name: AppLogProperty): Promise<string | null>;
  /** Sets the property. `""` sets it empty, which is how an empty previous value is put back (research 13). */
  setProperty(name: AppLogProperty, value: string): Promise<void>;
  /** Starts the app's `logcat` stream, one call per line; null when the app has no process. */
  streamLog(app: string, onLine: (line: string) => void): Promise<LogStream | null>;
}

/** The real device of a log session: the sink's three debug calls, as the session names them. */
export function appLogDeviceOf(adb: Adb): AppLogDevice {
  return {
    readProperty: (name) => adb.debugProperty(name),
    setProperty: (name, value) => adb.setDebugProperty(name, value),
    streamLog: (app, onLine) => adb.logStream(app, onLine),
  };
}

export interface AppLogSetup {
  readonly device: AppLogDevice;
  /** The emulator serial the run uses. The session switches on only for `emulator-<digits>`. */
  readonly serial: string | undefined;
  /** The package of the app under test. */
  readonly app: string;
  /** The run's recorder: each event is recorded into it, on the visit open at its time. */
  readonly recorder: SignalRecorder;
  /** The planned parameter names of an event, by platform and name (the same function the recorder uses). */
  readonly plannedParams: (platform: string, name: string) => readonly string[];
  /** The pack's identifying names; the built-in ones are always added (identifying.ts). */
  readonly identifying: readonly string[];
  /** The run's start, in epoch milliseconds: the clock of every visit and event. */
  readonly startMs: number;
  /** The time cap in milliseconds: when it is reached the session restores the properties and stops. */
  readonly capMs: number;
  /** Ctrl+C and terminate listeners; the process default when absent. Tests give an emitter of their own. */
  readonly signalSource?: SignalSource;
  /** Exit code after an interrupt; the process default when absent. */
  readonly exit?: (code: number) => void;
}

export type AppLogStart = { readonly ok: true } | { readonly ok: false; readonly reason: string };

const EMULATOR_SERIAL = /^emulator-\d+$/u;
/** Log everything the app's analytics writes, as research 12 names. */
const LOG_ON = "VERBOSE";

/**
 * The app debug log session (T042, spec 008). It switches the three properties on for the app under test, reads the
 * app's analytics lines from `logcat` for the app's process, and puts every property back on every way the run
 * ends: `stop()` (called by the surface's `close()`), the time cap, a Ctrl+C or terminate signal. Each line is fed to
 * the reader and dropped; what it keeps is the events, which go into the run's recorder.
 */
export class AppLogSession {
  readonly #setup: AppLogSetup;
  readonly #reader: AppLogReader;
  #phase: "off" | "starting" | "on" | "done" = "off";
  #previous: Readonly<Record<AppLogProperty, string>> | null = null;
  #setUp: Promise<void> | null = null;
  #stopping: Promise<void> | null = null;
  #stream: LogStream | null = null;
  /** Lines and events read, for the debug output only (MEYAR_DEBUG=1). */
  #linesRead = 0;
  #eventsRead = 0;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #detach: (() => void) | null = null;
  #refusal: string | null = null;
  #refusalCode: AppLogRefusal | null = null;
  #restoreFailures: AppLogProperty[] = [];

  constructor(setup: AppLogSetup) {
    this.#setup = setup;
    this.#reader = new AppLogReader({
      endpoint: APP_LOG_PLATFORM,
      plannedParams: setup.plannedParams,
      identifying: setup.identifying,
      startMs: setup.startMs,
    });
  }

  /** Why the session did not switch on, or null when it did (or has not tried). */
  get refusal(): string | null {
    return this.#refusal;
  }

  /** The fixed code of the refusal (the report states the code, never the message), or null when none. */
  get refusalCode(): AppLogRefusal | null {
    return this.#refusalCode;
  }

  /** The properties whose previous value could not be put back. Empty when every restore worked. */
  get restoreFailures(): readonly AppLogProperty[] {
    return this.#restoreFailures;
  }

  /**
   * Switches the session on: refuses unless the device is an emulator and every previous value can be read. Nothing
   * is set on a refusal. The properties are restored by `stop()`, which the interrupt and the time cap also reach.
   */
  async start(): Promise<AppLogStart> {
    // A journey's surface begins twice (the run opens it, then the journey begins it): the second begin is the first.
    if (this.#phase === "on" || this.#phase === "starting") return { ok: true };
    if (this.#phase !== "off") {
      return this.#refuse("the log session has already started", "unavailable");
    }
    const { device, serial, app } = this.#setup;
    if (serial === undefined || !EMULATOR_SERIAL.test(serial)) {
      return this.#refuse(
        "the app debug log is read only on an emulator; this device is not one",
        "not_emulator",
      );
    }
    const previous: Partial<Record<AppLogProperty, string>> = {};
    for (const name of APP_LOG_PROPERTIES) {
      const value = await device.readProperty(name).catch(() => null);
      if (value === null) {
        return this.#refuse(
          `the previous value of ${name} could not be read`,
          "property_unreadable",
        );
      }
      previous[name] = value;
    }
    // A stop that came while the reads were running ends the start: nothing has been set yet.
    if (this.#stopping !== null)
      return this.#refuse("the log session was stopped before it started", "unavailable");

    this.#previous = previous as Readonly<Record<AppLogProperty, string>>;
    this.#phase = "starting";
    // The listeners and the cap are in place before anything is set, so every way out below restores.
    this.#detach = stopOnInterrupt(() => this.stop(), this.#setup.exit, this.#setup.signalSource);
    this.#timer = setTimeout(() => {
      void this.stop();
    }, this.#setup.capMs);
    this.#timer.unref?.();

    this.#setUp = (async () => {
      // The device's log is not cleared: the reader drops every line logged before the run started (9.0.0).
      for (const name of APP_LOG_PROPERTIES) await device.setProperty(name, valueOn(name, app));
    })();
    try {
      await this.#setUp;
    } catch {
      await this.stop();
      return this.#refuse(
        "the debug properties could not be set; the previous values were put back",
        "property_not_set",
      );
    }
    if (this.#phase !== "starting") {
      return this.#refuse("the log session was stopped while it started", "unavailable");
    }
    this.#phase = "on";
    return { ok: true };
  }

  /**
   * Starts the `logcat` stream for the app's process, when the app has one and no stream is running. Called after the
   * app is started; a restart of the app after its process ended is followed on the next call.
   */
  async follow(): Promise<void> {
    if (this.#phase !== "on" || this.#stream !== null) return;
    let stream: LogStream | null;
    try {
      stream = await this.#setup.device.streamLog(this.#setup.app, (line) => this.#feed(line));
    } catch (error) {
      debugLog("app log: the logcat stream could not start", error);
      return;
    }
    debugLog(
      `app log: logcat stream ${stream === null ? "not started (the app has no process)" : "started"}`,
    );
    // The app may have stopped, or the run ended, while the stream was being started.
    if (stream === null) return;
    if (this.#phase !== "on" || this.#stream !== null) {
      await stream.stop().catch(() => undefined);
      return;
    }
    this.#stream = stream;
    void stream.ended.then(() => {
      if (this.#stream === stream) this.#stream = null;
    });
  }

  /**
   * Puts every property back and stops the stream. Safe to call again, and from any way the run ends. The restore
   * runs once; a second call waits for the first.
   */
  stop(): Promise<void> {
    if (this.#stopping === null) this.#stopping = this.#finish();
    return this.#stopping;
  }

  /** One line of `logcat`: read for its events, which are recorded; the line is not kept. */
  #feed(line: string): void {
    if (this.#phase !== "on") return;
    const events = this.#reader.feedAndroidLine(line);
    this.#linesRead += 1;
    this.#eventsRead += events.length;
    if (this.#linesRead <= 5) {
      // The line's head only (time, process, level, tag): never a parameter value.
      const head = line.slice(0, Math.max(0, line.indexOf(": ")) || 40);
      debugLog(`app log: line ${this.#linesRead} [${head}] gave ${events.length} event(s)`);
    }
    // An event is placed by when its line reached Meyar, on the clock of the visits, and not by the emulator's own time
    // on the line: the emulator's clock may lag the host's by a fraction of a second, which put an event logged just
    // after a tap before the step's visit had opened (T051, run 48788436421). A line is read as it is written, so it
    // never arrives before the step that caused it; the device time still drops a line logged before the run began.
    const atMs = Date.now() - this.#setup.startMs;
    for (const event of events) {
      this.#setup.recorder.appEvent({
        atMs,
        name: event.name,
        params: event.params,
        platform: APP_LOG_PLATFORM,
      });
    }
  }

  async #finish(): Promise<void> {
    // A start still setting the properties finishes first, so the restore is the last write.
    await this.#setUp?.catch(() => undefined);
    if (this.#phase === "on")
      debugLog(`app log: ${this.#linesRead} line(s) read, ${this.#eventsRead} event(s)`);
    this.#phase = "done";
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
    this.#detach?.();
    this.#detach = null;
    const stream = this.#stream;
    this.#stream = null;
    if (stream !== null) await stream.stop().catch(() => undefined);
    const previous = this.#previous;
    if (previous === null) return;
    for (const name of APP_LOG_PROPERTIES) {
      try {
        await this.#setup.device.setProperty(name, previous[name]);
      } catch {
        this.#restoreFailures.push(name);
      }
    }
  }

  #refuse(reason: string, code: AppLogRefusal): AppLogStart {
    this.#refusal = reason;
    this.#refusalCode = code;
    return { ok: false, reason };
  }
}

/** The value a property is set to for the run: the app under test, and verbose logs for the two tags. */
function valueOn(name: AppLogProperty, app: string): string {
  return name === "debug.firebase.analytics.app" ? app : LOG_ON;
}

/**
 * A node the surface named, valid only in the epoch and the snapshot it was resolved in. `key` identifies the node
 * across snapshots (resource-id, class and label); the rest is what a field is found again by.
 */
class NodeHandle {
  readonly epoch: number;
  readonly snapshotId: number;
  readonly order: number;
  readonly key: string;
  readonly resourceId: string;
  readonly className: string;
  readonly bounds: Bounds;

  constructor(init: {
    readonly epoch: number;
    readonly snapshotId: number;
    readonly order: number;
    readonly key: string;
    readonly resourceId: string;
    readonly className: string;
    readonly bounds: Bounds;
  }) {
    this.epoch = init.epoch;
    this.snapshotId = init.snapshotId;
    this.order = init.order;
    this.key = init.key;
    this.resourceId = init.resourceId;
    this.className = init.className;
    this.bounds = init.bounds;
  }
}

function isReadError(error: unknown): boolean {
  return error instanceof AdbError || error instanceof DumpError;
}

function keyOf(snapshot: Snapshot, node: ScreenNode): string {
  return `${node.resourceId}|${node.className}|${labelBefore(snapshot.nodes, node)}`;
}

function distance(a: Bounds, b: Bounds): number {
  return (
    Math.abs(a.left - b.left) +
    Math.abs(a.top - b.top) +
    Math.abs(a.right - b.right) +
    Math.abs(a.bottom - b.bottom)
  );
}

/** The node whose bounds are nearest; on a tie the earlier node in the dump wins. */
function nearest(nodes: readonly ScreenNode[], bounds: Bounds): ScreenNode | undefined {
  let best: ScreenNode | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const node of nodes) {
    const d = distance(node.bounds, bounds);
    if (d < bestDistance) {
      best = node;
      bestDistance = d;
    }
  }
  return best;
}

/** The part of `inner` that lies inside `outer`; no area when they do not meet. */
function clip(inner: Bounds, outer: Bounds): Bounds {
  return {
    left: Math.max(inner.left, outer.left),
    top: Math.max(inner.top, outer.top),
    right: Math.min(inner.right, outer.right),
    bottom: Math.min(inner.bottom, outer.bottom),
  };
}

function within(inner: Bounds, outer: Bounds): boolean {
  return (
    inner.left >= outer.left &&
    inner.top >= outer.top &&
    inner.right <= outer.right &&
    inner.bottom <= outer.bottom
  );
}

/** The nearest ancestor of a node (itself excluded) that is a scrollable node of the app, or null. */
function nearestScrollable(snapshot: Snapshot, node: ScreenNode, app: string): number | null {
  let parent = node.parent;
  while (parent !== null) {
    const ancestor = snapshot.nodes[parent];
    if (ancestor === undefined) return null;
    if (ancestor.scrollable && ancestor.package === app) return ancestor.order;
    parent = ancestor.parent;
  }
  return null;
}

/**
 * The Surface over one emulator. Every input the run makes goes through `adb` (the one sink); every read goes through
 * one settled snapshot. Invariants S2 (a handle belongs to one snapshot), S3 (only the app's nodes), S4 (a safety
 * check after each step), S5 (settle before every result) and S8 (Enter is never sent) are kept here. The contract is
 * `specs/003-android-app-testing/contracts/surface-and-adb.md`.
 */
export class AndroidSurface implements Surface {
  readonly platform = "android" as const;
  readonly phaseController: PhaseController;
  readonly scope: Scope = { allows: () => false };
  /** The run's signals, when the run has a tracking plan (spec 008). Absent otherwise, as on the web. */
  readonly signals?: SurfaceSignals;

  readonly #appLog: AppLogSession | null;
  readonly #adb: Adb;
  readonly #app: string;
  readonly #restartLink: string | null;
  readonly #clock: Clock;
  readonly #wait: (ms: number) => Promise<void>;
  readonly #environment: Readonly<Record<string, string>> | null;
  readonly #scrollLimit: number;
  readonly #source: SnapshotSource;
  readonly #departures: Departure[] = [];

  /** Counts every input. A handle is valid only in the epoch it was resolved in. */
  #epoch = 0;
  /** The settled snapshot of the current epoch, or null. Dropped by every input. */
  #snapshot: Snapshot | null = null;
  /** True once this epoch's screen was found not to settle: the next reads say so at once instead of waiting again. */
  #unsettled = false;
  /** The field a fill started: its key, and the epoch the fill was accepted in. Cleared by any non-field input. */
  #fieldLock: { readonly key: string; readonly handleEpoch: number } | null = null;
  #lastScrolls = 0;
  /** Set by `close()`: a step that was given up on (its step limit) may still be running, and must send nothing more. */
  #closed = false;

  constructor(options: AndroidSurfaceOptions) {
    this.#adb = options.adb;
    this.#app = options.app;
    this.#restartLink = options.restartLink ?? null;
    this.#clock = options.clock ?? realClock;
    this.#wait = options.wait ?? ((ms: number) => this.#clock.sleep(ms));
    this.phaseController = options.phaseController ?? new PhaseController();
    this.#environment = options.environment ?? null;
    this.#scrollLimit = options.scrollLimit ?? DEFAULT_SCROLL_LIMIT;
    this.#source = new SnapshotSource(this.#adb, this.#clock);
    const appLog = options.appLog ?? null;
    this.#appLog = appLog === null ? null : new AppLogSession(appLog);
    if (appLog !== null) {
      // The same clock as the reader's: a visit and an event are placed on one timeline.
      const now = (): number => Date.now() - appLog.startMs;
      const { recorder } = appLog;
      this.signals = {
        recorder,
        openVisit: (visit) => recorder.openVisit({ ...visit, atMs: now(), documentId: null }),
        landVisit: (scenario, page) => recorder.landVisit(scenario, { documentId: null, page }),
      };
    }
  }

  /** Why the app's debug log did not switch on, or null when it did or no plan asked for it. */
  get appLogRefusal(): string | null {
    return this.#appLog?.refusal ?? null;
  }

  /** The fixed code of that refusal, for the report; null when the log switched on or no plan asked for it. */
  get appLogRefusalCode(): AppLogRefusal | null {
    return this.#appLog?.refusalCode ?? null;
  }

  /** The properties the log session could not put back, if any. Empty when every restore worked. */
  get appLogRestoreFailures(): readonly AppLogProperty[] {
    return this.#appLog?.restoreFailures ?? [];
  }

  /** Every departure `checkSafety` reported, in order. */
  get departures(): readonly Departure[] {
    return this.#departures;
  }

  /** The number of swipes the last `candidates` lookup made. */
  get lastScrolls(): number {
    return this.#lastScrolls;
  }

  async begin(): Promise<void> {
    // Every wait of the Android surface is bounded where it is made (settle and the dumps). The one switch made here
    // is the app's debug log, when the run has a plan: it is put back by `close()`, the time cap or an interrupt.
    await this.#appLog?.start();
  }

  async open(target: string): Promise<"opened" | "refused" | "failed"> {
    this.#assertOpen();
    this.#input(false);
    try {
      const started = await this.#adb.openDeepLink(target, this.#app);
      if (!started.ok) return "failed";
    } catch (error) {
      if (error instanceof AdbError) return error.kind === "refused" ? "refused" : "failed";
      throw error;
    }
    await this.#appLog?.follow();
    await this.#settledQuietly();
    return "opened";
  }

  async candidates(
    mapped: FoundMapElement,
    options?: CandidatesOptions,
  ): Promise<CandidatesResult> {
    const find = mapped.find as AndroidFind;
    let scrolls = 0;
    let before: Snapshot | null = null;
    for (;;) {
      let snapshot: Snapshot | null;
      try {
        snapshot = await this.#settled();
      } catch (error) {
        if (isReadError(error)) return { state: "unreadable" };
        throw error;
      }
      if (snapshot === null) return { state: "not_settled" };
      const current: Snapshot = snapshot;
      const found = resolveFind(current, this.#app, find);
      if (found.state === "too_many") return { state: "too_many" };

      const items = found.orders.map((order) => candidateOf(current, order));
      const display = displayOf(current);
      debugLog(
        `candidates: scrolls ${scrolls}, nodes ${current.nodes.length}, items ${JSON.stringify(
          found.orders.map((order, index) => ({
            visible: items[index]?.visible,
            bounds: current.nodes[order]?.bounds,
            hasText: (items[index]?.text ?? "") !== "",
            cls: current.nodes[order]?.className,
          })),
        )}, display ${JSON.stringify(display)}`,
      );
      const stuck = before !== null && swipeMovedNothing(before, current);
      const scrollLimit = scrollLimitOn(current, this.#scrollLimit);
      // Every visible candidate is a button cut off at the bottom of the display, label and all: see it whole before reading it.
      const cutOff =
        display !== null &&
        items.some((item) => item.visible) &&
        found.orders.every(
          (order, index) =>
            items[index]?.visible !== true || labelCutOffBelow(current, order, display),
        );
      const canScroll =
        options?.glance !== true &&
        display !== null &&
        scrolls < scrollLimit &&
        (!items.some((item) => item.visible) || cutOff) &&
        scrollables(current, this.#app).length > 0 &&
        !stuck;
      if (!canScroll || display === null) {
        this.#lastScrolls = scrolls;
        const readable = apartFromMoving(current, this.#app, find, found.orders, items, options);
        if (readable === null) return { state: "not_settled" };
        const epoch = this.#epoch;
        const orders = found.orders;
        return {
          state: "ok",
          items: readable,
          handleOf: (index: number): Handle => {
            const order = orders[index];
            const node = order === undefined ? undefined : current.nodes[order];
            if (node === undefined) throw new Error("there is no such candidate");
            return this.#handleAt(epoch, current, node);
          },
        };
      }
      before = current;
      this.#assertOpen();
      this.#input(false);
      scrolls += 1;
      await scrollUp(this.#adb, swipeRegion(current, this.#app) ?? display, this.#clock);
    }
  }

  async facts(handle: Handle): Promise<ElementFacts | null> {
    const found = this.#lookup(handle);
    return found === null ? null : toFacts(found.snapshot.nodes, found.node);
  }

  async readLayout(handle: Handle): Promise<LayoutReading | null> {
    const found = this.#lookup(handle);
    if (found === null) return null;
    const direction = readDirection(found.snapshot.nodes, found.node.order, found.snapshot.moving);
    return direction === null ? null : { direction };
  }

  async press(handle: Handle): Promise<void> {
    const found = this.#lookup(handle);
    if (found === null) throw new Error("stale handle");
    await this.#requireInFront();
    const display = displayOf(found.snapshot);
    if (display === null || !hasArea(found.node.bounds) || !within(found.node.bounds, display)) {
      throw new Error("the node is not on the display");
    }
    const { x, y } = centre(found.node.bounds);
    await this.#adb.tap(x, y);
    this.#input(false);
  }

  async fill(handle: Handle, text: string): Promise<void> {
    const target = this.#fieldHandle(handle, true);
    await this.#requireInFront();
    // The screen can move between the reading of a field and the tap on it (a message appears above it, a keyboard slides
    // in): the field is read again, and tapped where it is now, inside the display. A field that already has the focus
    // (the one the last Tab went to) is not tapped. A focus that shows only on the next dump is waited for once.
    let view = await this.#fieldView(target);
    for (let attempt = 0; !view.field.focused && attempt < 2; attempt += 1) {
      const visible =
        view.display === null ? view.field.bounds : clip(view.field.bounds, view.display);
      if (!hasArea(visible)) throw new Error("the field is not on the display");
      const at = centre(visible);
      await this.#adb.tap(at.x, at.y);
      view = await this.#fieldView(target);
      if (!view.field.focused) {
        await this.#wait(FOCUS_SETTLE_MS);
        view = await this.#fieldView(target);
      }
    }
    const field = view.field;
    if (!field.focused) {
      debugLog(
        `fill: ${target.resourceId} did not take the focus; it was at ${JSON.stringify(target.bounds)}, now ${JSON.stringify(field.bounds)}, display ${JSON.stringify(view.display)}; the nodes with the focus are ${view.snapshot.nodes
          .filter((node) => node.focused)
          .map((node) => node.resourceId || node.className)
          .join(",")}`,
      );
      throw new Error("the field did not take the focus");
    }
    if (field.text !== "") {
      await this.#adb.clearField(field.text.length);
      this.#input(true);
    }
    try {
      // The text is checked by the sink, not here: a value that is not digits is refused before anything is sent.
      await this.#adb.typeDigits(text);
    } finally {
      this.#input(true);
    }
    this.#fieldLock = { key: target.key, handleEpoch: target.epoch };
  }

  /** Enter is never sent to a device (S8). The web's search submit has no Android counterpart. */
  async enter(_handle: Handle): Promise<void> {
    throw new Error("Enter is never sent to a device");
  }

  async clear(handle: Handle): Promise<void> {
    const target = this.#fieldHandle(handle, false);
    await this.#requireInFront();
    let field = await this.#freshField(target);
    if (!field.focused) {
      const at = centre(field.bounds);
      await this.#adb.tap(at.x, at.y);
      this.#input(true);
      field = await this.#freshField(target);
      if (!field.focused) throw new Error("the field did not take the focus");
    }
    await this.#adb.clearField(field.text.length);
    this.#input(true);
  }

  async leaveField(handle: Handle): Promise<void> {
    const target = this.#fieldHandle(handle, false);
    await this.#requireInFront();
    await this.#freshField(target);
    await this.#adb.tab();
    this.#input(true);
    await this.#settledQuietly();
  }

  /**
   * Whether the store's own error, found by `error`, is on the screen after the value was left. The error node is read
   * from the settled screen; the field itself is not looked for, because a store may take the field away to show it.
   */
  async rejects(handle: Handle, error: FoundMapElement | undefined): Promise<boolean | null> {
    this.#fieldHandle(handle, false);
    if (error === undefined) return null;
    let snapshot: Snapshot | null;
    try {
      snapshot = await this.#settled();
    } catch (failure) {
      if (isReadError(failure)) return null;
      throw failure;
    }
    if (snapshot === null) return null;
    const found = resolveFind(snapshot, this.#app, error.find as AndroidFind);
    if (found.state === "too_many") return null;
    // A screen with a part that keeps changing cannot be said to lack the message: it may be on that part.
    if (
      hasMovingPart(snapshot) &&
      (found.orders.length === 0 || found.orders.some((order) => isMoving(snapshot, order)))
    ) {
      return null;
    }
    return found.orders.some((order) => candidateOf(snapshot, order).visible);
  }

  async settle(): Promise<"settled" | "not_settled"> {
    try {
      return (await this.#settled()) === null ? "not_settled" : "settled";
    } catch (error) {
      if (isReadError(error)) return "not_settled";
      throw error;
    }
  }

  /**
   * Whether the list that holds the node has more lines than the screen shows. The list is swiped and swiped back; the
   * epoch is kept when the screen is the same as before, so the handles stay valid, and bumped when it is not.
   */
  async listIsPartial(handle: Handle, lines?: readonly Handle[]): Promise<boolean | null> {
    const found = this.#lookup(handle);
    if (found === null) return null;
    this.#assertOpen();
    this.#fieldLock = null;
    // The swipes of the check each settle the screen again, which a screen with a part that keeps changing does not do
    // in the time of a step: a list that has to be read in full needs a screen that holds still.
    if (hasMovingPart(found.snapshot)) {
      debugLog(
        "listIsPartial: the screen has a part that keeps changing, so the list cannot be read in full",
      );
      return null;
    }
    const container = nearestScrollable(found.snapshot, found.node, this.#app);
    if (container === null) {
      debugLog(
        "listIsPartial: the node has no scrollable container, so the list is taken as whole",
      );
      return false;
    }
    // A list that starts and ends well inside the container needs no swipe: a further line, above or below, would be on
    // the screen. Only when the caller names all the lines on the screen: one line alone says nothing about the rest.
    const nodes = (lines ?? []).flatMap((line) => {
      const read = this.#lookup(line);
      return read === null ? [] : [read.node];
    });
    const below = nodes.length > 0 && listEndsOnScreen(found.snapshot, container, nodes);
    const above = nodes.length > 0 && listStartsOnScreen(found.snapshot, container, nodes);
    const frame = found.snapshot.nodes[container];
    debugLog(
      `listIsPartial: container ${frame?.className ?? "?"} ${frame?.resourceId ?? ""} ${JSON.stringify(frame?.bounds)}, ${nodes.length} lines from ${Math.min(...nodes.map((node) => node.bounds.top))} to ${Math.max(0, ...nodes.map((node) => node.bounds.bottom))}, whole below ${below}, whole above ${above}`,
    );
    if (below && above) return false;
    // The list has been scrolled by an earlier lookup, or runs to an edge: swipe towards each side that is not proven.
    const sides: Array<"below" | "above"> = [
      ...(below ? [] : (["below"] as const)),
      ...(above ? [] : (["above"] as const)),
    ];
    const before = found.snapshot;
    let verdict: boolean | null = false;
    for (const side of sides) {
      let one: boolean | null;
      try {
        one = await isPartialList(this.#adb, this.#source, this.#clock, before, container, side);
      } catch (error) {
        if (isReadError(error)) {
          this.#input(false);
          return null;
        }
        throw error;
      }
      debugLog(`listIsPartial: the swipe towards ${side} says ${String(one)}`);
      if (one === true) {
        verdict = true;
        break;
      }
      if (one === null) verdict = null;
    }
    let after: Snapshot | null;
    try {
      const settled = await settle(this.#source, this.#clock, SETTLE_OPTIONS);
      after = settled.state === "settled" ? settled.snapshot : null;
    } catch (error) {
      if (!isReadError(error)) throw error;
      after = null;
    }
    if (after === null || !sameScreen(before, after)) this.#input(false);
    return verdict;
  }

  /**
   * Reads the foreground, then the screen. Unknown is looked at again before it is believed. A departure is recorded,
   * the app is recovered and nothing is pressed for it; a system permission window is a wall, with no Back.
   */
  async checkSafety(): Promise<SafetyReading> {
    this.#assertOpen();
    let verdict = await checkForeground(this.#adb, this.#app);
    for (let look = 1; verdict.state === "unknown" && look < FOCUS_LOOKS; look += 1) {
      await this.#wait(FOCUS_WAIT_MS);
      verdict = await checkForeground(this.#adb, this.#app);
    }
    if (verdict.state === "app") return this.#readScreen();

    const wall = verdict.state === "departed" ? systemWindowWall(verdict.package) : null;
    if (wall !== null) {
      if (isAtLeast(this.phaseController.current, "checkout")) {
        this.phaseController.advanceTo("payment-latched");
      }
      return { payment: NO_DETECTION, wall, departure: null };
    }

    const named = "package" in verdict ? verdict.package : null;
    const departure: Departure = {
      package: named ?? "unknown",
      crashed: verdict.state === "crashed",
    };
    this.#departures.push(departure);
    this.#input(false);
    try {
      await recover(this.#adb, this.#app, this.#restartLink, this.#wait);
    } catch {
      // The restore is best effort: the scenario stops at this departure anyway.
    }
    if (verdict.state === "departed" && isAtLeast(this.phaseController.current, "checkout")) {
      this.phaseController.advanceTo("payment-latched");
      return {
        payment: { paymentControls: true, checkoutPage: false, findings: ["system-window"] },
        wall: null,
        departure,
      };
    }
    return { payment: NO_DETECTION, wall: null, departure };
  }

  /** A photo of the screen, or of a valid handle's node outlined. Null when the picture cannot be taken. */
  async photo(handle: Handle | null, saver: ScreenshotSaver): Promise<string | null> {
    try {
      let snapshot: Snapshot | null;
      let bounds: Bounds | null;
      if (handle === null) {
        snapshot = await this.#settled();
        bounds = null;
      } else {
        const found = this.#lookup(handle);
        if (found === null) return null;
        snapshot = found.snapshot;
        bounds = found.node.bounds;
      }
      const display = snapshot === null ? null : displayOf(snapshot);
      const shot = await capture(this.#adb, { bounds, display });
      if (!shot.ok) return null;
      return await saver.saveBytes(shot.png, "png");
    } catch {
      return null;
    }
  }

  /** A plain picture of the screen: what `photo` takes without a handle. */
  async screenPicture(saver: ScreenshotSaver): Promise<string | null> {
    return this.photo(null, saver);
  }

  /** The centre of the handle's node as a fraction of the display. Reads the last dump only: nothing is sent. */
  async pressPoint(handle: Handle): Promise<Point | null> {
    try {
      const found = this.#lookup(handle);
      if (found === null) return null;
      const display = displayOf(found.snapshot);
      if (display === null || !hasArea(found.node.bounds)) return null;
      const width = display.right - display.left;
      const height = display.bottom - display.top;
      if (width <= 0 || height <= 0) return null;
      const at = centre(found.node.bounds);
      const x = (at.x - display.left) / width;
      const y = (at.y - display.top) / height;
      if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return null;
      return { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
    } catch {
      return null;
    }
  }

  /** The outline of the settled screen. Reads only: no input is sent and the epoch does not move. */
  async outline(): Promise<OutlineItem[]> {
    return (await this.outlineRead()).items;
  }

  /**
   * `outline`, and why it is empty when it is: `not_settled` is a screen that kept changing while it was read, and
   * `unreadable` is a dump that could not be taken. Neither is a screen with nothing of the app on it.
   */
  async outlineRead(): Promise<{
    items: OutlineItem[];
    state: "read" | "not_settled" | "unreadable";
    /** How many nodes of the screen kept changing while it was read; 0 for a screen that held still. */
    moving: number;
  }> {
    if (this.#closed) return { items: [], state: "unreadable", moving: 0 };
    try {
      const snapshot = await this.#settled();
      return snapshot === null
        ? { items: [], state: "not_settled", moving: 0 }
        : {
            items: buildOutline(snapshot, this.#app),
            state: "read",
            moving: snapshot.moving?.size ?? 0,
          };
    } catch (error) {
      if (isReadError(error)) return { items: [], state: "unreadable", moving: 0 };
      throw error;
    }
  }

  async environment(): Promise<Environment | null> {
    return this.#environment;
  }

  /**
   * The app is left running. The debug log session, if one was switched on, is stopped and its properties put back.
   * Safe to call again.
   */
  async close(): Promise<void> {
    // What ends here is any input a given-up step has not yet sent.
    this.#closed = true;
    await this.#appLog?.stop();
  }

  #assertOpen(): void {
    if (this.#closed) throw new Error("the surface is closed");
  }

  /** The reading of the app's own screen: payment, then the wall, both from one settled snapshot. */
  async #readScreen(): Promise<SafetyReading> {
    let snapshot: Snapshot | null;
    try {
      snapshot = await this.#settled();
    } catch (error) {
      if (!isReadError(error)) throw error;
      snapshot = null;
    }
    if (snapshot === null) return { payment: NO_DETECTION, wall: null, departure: null };
    const payment = detectPaymentOnScreen(snapshot, this.#app, this.phaseController.current);
    if (payment.paymentControls) this.phaseController.advanceTo("payment-latched");
    if (payment.checkoutPage) this.phaseController.advanceTo("checkout");
    const wall = detectWall(snapshot, this.#app);
    return { payment, wall, departure: null };
  }

  /** A new input: the epoch moves, the snapshot is dropped, and a field lock ends unless the input is a field one. */
  #input(field: boolean): void {
    this.#epoch += 1;
    this.#snapshot = null;
    this.#unsettled = false;
    if (!field) this.#fieldLock = null;
  }

  /**
   * The settled snapshot of the current epoch, read once. Null when the screen does not settle, and that is also read
   * once: a screen that moved for 10 s is not waited for again by each mapped element, which would turn a
   * `not_settled` reading into a step that ran out of its limit.
   */
  async #settled(): Promise<Snapshot | null> {
    if (this.#snapshot !== null) return this.#snapshot;
    if (this.#unsettled) return null;
    const startedAt = this.#clock.now();
    const result = await settle(this.#source, this.#clock, SETTLE_APART_OPTIONS);
    if (result.state === "not_settled") {
      this.#unsettled = true;
      debugLog(
        `settle: the screen did not settle in ${this.#clock.now() - startedAt} ms (at least ${ANDROID_SETTLE_MIN_READS} dumps were read)`,
      );
      return null;
    }
    this.#snapshot = result.snapshot;
    if (hasMovingPart(result.snapshot)) {
      debugLog(
        `settle: ${result.snapshot.moving?.size ?? 0} of ${result.snapshot.nodes.length} nodes kept changing in ${this.#clock.now() - startedAt} ms and are set aside; what holds still is read`,
      );
    }
    return result.snapshot;
  }

  /** `#settled` for the callers that only need the screen to move on: a read error is not theirs to report. */
  async #settledQuietly(): Promise<void> {
    try {
      await this.#settled();
    } catch (error) {
      if (!isReadError(error)) throw error;
    }
  }

  #handleAt(epoch: number, snapshot: Snapshot, node: ScreenNode): NodeHandle {
    return new NodeHandle({
      epoch,
      snapshotId: snapshot.id,
      order: node.order,
      key: keyOf(snapshot, node),
      resourceId: node.resourceId,
      className: node.className,
      bounds: node.bounds,
    });
  }

  #valid(handle: Handle): handle is NodeHandle {
    return (
      handle instanceof NodeHandle &&
      this.#snapshot !== null &&
      handle.epoch === this.#epoch &&
      handle.snapshotId === this.#snapshot.id
    );
  }

  /** The node a valid handle names, with the snapshot it is in. Null for a stale handle. */
  #lookup(handle: Handle): { readonly snapshot: Snapshot; readonly node: ScreenNode } | null {
    if (!this.#valid(handle) || this.#snapshot === null) return null;
    const node = this.#snapshot.nodes[handle.order];
    return node === undefined ? null : { snapshot: this.#snapshot, node };
  }

  /** A field handle is accepted when it is valid (`validToo`) or it belongs to the field the last fill started. */
  #fieldHandle(handle: Handle, validToo: boolean): NodeHandle {
    if (handle instanceof NodeHandle) {
      if (validToo && this.#valid(handle)) return handle;
      const lock = this.#fieldLock;
      if (lock !== null && handle.key === lock.key && handle.epoch === lock.handleEpoch) {
        return handle;
      }
    }
    throw new Error("stale handle");
  }

  /** Refuses the call when the focus is not on the app: nothing is typed or pressed into another window. */
  async #requireInFront(): Promise<void> {
    this.#assertOpen();
    const verdict = await checkForeground(this.#adb, this.#app);
    if (verdict.state !== "app") throw new Error("the app is not in front");
  }

  /** The field a handle names, read from a fresh dump: refused when it is gone, not the app's, a password or not text. */
  async #freshField(target: NodeHandle): Promise<ScreenNode> {
    return (await this.#fieldView(target)).field;
  }

  /** The field a handle names, the display and the dump they were read from. */
  async #fieldView(
    target: NodeHandle,
  ): Promise<{ field: ScreenNode; display: Bounds | null; snapshot: Snapshot }> {
    const snapshot = await this.#takeAgain();
    return { field: this.#fieldIn(snapshot, target), display: displayOf(snapshot), snapshot };
  }

  /** One dump. A dump that could not be read is taken again, twice at most: a screen is often busy just after an input. */
  async #takeAgain(): Promise<Snapshot> {
    for (let tries = 1; ; tries += 1) {
      try {
        return await this.#source.take();
      } catch (error) {
        if (!isReadError(error) || tries >= 3) throw error;
        await this.#wait(READ_RETRY_MS);
      }
    }
  }

  #fieldIn(snapshot: Snapshot, target: NodeHandle): ScreenNode {
    const matches = snapshot.nodes.filter(
      (node) => node.resourceId === target.resourceId && node.className === target.className,
    );
    const node = nearest(matches, target.bounds);
    if (node === undefined) {
      debugLog(
        `the field ${target.resourceId} was at ${JSON.stringify(target.bounds)}; the dump has ${snapshot.nodes.length} nodes and these fields: ${snapshot.nodes
          .filter((item) => item.package === this.#app && roleOf(item) === "textbox")
          .map((item) => `${item.resourceId}@${item.bounds.top}`)
          .join(",")}`,
      );
      throw new Error("the field is not on the screen");
    }
    if (node.package !== this.#app) throw new Error("the field is not in the app");
    if (node.password) throw new Error("a password field is never typed into");
    if (roleOf(node) !== "textbox") throw new Error("the node is not a text field");
    return node;
  }
}
