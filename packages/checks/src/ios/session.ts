import { apartFromMoving, scrollLimitOn, swipeMovedNothing } from "../android/apart.js";
import { readDirection } from "../android/direction.js";
import { toFacts } from "../android/facts.js";
import { candidateOf, resolveFind } from "../android/find.js";
import { hasMovingPart, isMoving, partlySettled, signatureOf } from "../android/moving.js";
import { buildOutline } from "../android/outline.js";
import { detectPaymentOnScreen } from "../android/payment.js";
import {
  type Clock,
  displayOf,
  isPartialList,
  listEndsOnScreen,
  listStartsOnScreen,
  realClock,
  sameScreen,
  scrollables,
  scrollUp,
  settle,
  swipeRegion,
} from "../android/screen.js";
import { outlinePng, photoMatchesDisplay, pngSize } from "../android/shot.js";
import type { Bounds, ScreenNode, Snapshot } from "../android/types.js";
import { detectWall } from "../android/walls.js";
import type { ScreenshotSaver } from "../browser/screenshot.js";
import { debugLog } from "../debug.js";
import type { OutlineItem } from "../map/inspect.js";
import type { IosFind } from "../map/schema.js";
import type { ElementFacts } from "../safety/gate.js";
import type { DetectionResult } from "../safety/payment-detect.js";
import { isAtLeast, PhaseController } from "../safety/phases.js";
import { refusedWording } from "../safety/wordlists.js";
import { APP_LOG_PLATFORM, AppLogReader } from "../signals/app-log.js";
import type { SignalRecorder } from "../signals/recorder.js";
import type { RawParamValue, TrackingEvent } from "../signals/types.js";
import {
  type CandidatesOptions,
  type CandidatesResult,
  type Departure,
  type Environment,
  type FoundMapElement,
  type Handle,
  type LayoutReading,
  type Point,
  type SafetyReading,
  type Scope,
  StaleElementError,
  type Surface,
  type SurfaceSignals,
} from "../surface/surface.js";
import { type Freshness, guard } from "./guard.js";
import {
  coveredByOther,
  fieldIn,
  handleAt,
  NodeHandle,
  nearestScrollable,
  pixelsOf,
  pointOf,
  pointsSwiper,
  tapAimOf,
  tappableAround,
} from "./handles.js";
import { HelperError } from "./helper-client.js";
import type { DebugLogSink, LogStream } from "./sim.js";
import {
  IosSnapshotSource,
  isReadError,
  type ScreenInfo,
  type SnapshotRecord,
  screenOf,
} from "./source.js";
import { isPaced, type Sim, validateDigits } from "./types.js";

/** The swipes one lookup may make to find a node that is off the screen. */
const DEFAULT_SCROLL_LIMIT = 4;
/**
 * An unknown reading is looked at up to this many times, in all, before it is believed. A link that starts the app on a
 * GitHub runner takes 5 to 12 s (the helper's /open waits for it), and the helper answers `unknown` or does not answer
 * while it starts: three looks 0.7 s apart (1.4 s) ended the first step of a journey as a departure from an unknown
 * package, and the rest of the journey was skipped (ios-full-3, quick 48051407389: five tests of four journeys, all at
 * step 0). Nothing is pressed or typed while the surface looks, so waiting costs time and nothing else; a real departure
 * stays one after the looks.
 */
const FOCUS_LOOKS = 8;
const FOCUS_WAIT_MS = 1000;
/**
 * An element that is not on the screen at all is looked for again, after a pause, this many times before it is called
 * missing. SwiftUI draws the screen that a link or a press leads to some seconds after the old one answers as settled
 * (two equal reads), more on a loaded runner: ios-full-2 (run 48026730678) found no `add_to_cart` 2 s after the product
 * link, so the journey ended as map stale and the login wall was never met. Only an absence waits; a found element costs
 * nothing, and a mapped element that is really gone costs the looks (12 s, inside the 60 s of a step).
 */
const ABSENCE_LOOKS = 6;
const ABSENCE_WAIT_MS = 2000;
/** The pause before a field that did not show the focus right after a tap is read once more. */
const FOCUS_SETTLE_MS = 800;

/** The settle of a read: a screen that mostly holds still is read apart from the part that keeps changing (`moving.ts`). */
const SETTLE_APART_OPTIONS = { setAside: true };

/**
 * The reads a field is left on when the screen had a part that keeps changing: the one the field is found in and two
 * more, this far apart. Only a static text that is the same in all of them is tapped to take the focus away, so the tap
 * never aims at a banner that turns over between the read and the tap (the helper would refuse it, S12).
 */
const LEAVE_READS = 3;
const LEAVE_READ_GAP_MS = 400;

const NO_DETECTION: DetectionResult = { paymentControls: false, checkoutPage: false, findings: [] };

/**
 * How long the first analytics record is waited for after the app is launched with the debug arguments, before the
 * fallback writes the debug defaults (research 12). Ten seconds: a debug build logs its first events within a few seconds
 * of the launch, and a loaded GitHub runner takes longer than that to start the app.
 */
export const FIRST_RECORD_WAIT_MS = 10_000;
/** How often that wait looks for a record. */
const FIRST_RECORD_POLL_MS = 500;

/**
 * The iOS side of the signals (spec 008). An app has no document, so its visits are told apart by time: each event of the
 * app log is kept on the visit open at its time (the recorder's rule for an app). `startMs` is the origin of every time in
 * the run, the recorder's and the app log reader's.
 */
export class IosSignals implements SurfaceSignals {
  readonly recorder: SignalRecorder;
  /** Epoch milliseconds at the run's start. */
  readonly startMs: number;

  constructor(recorder: SignalRecorder, startMs: number = Date.now()) {
    this.recorder = recorder;
    this.startMs = startMs;
  }

  /** Milliseconds since the run's start. */
  now(): number {
    return Date.now() - this.startMs;
  }

  openVisit(visit: { scenario: string; step: number; page: string | null }): void {
    this.recorder.openVisit({ ...visit, atMs: this.now(), documentId: null });
  }

  landVisit(scenario: string, page: string | null): void {
    this.recorder.landVisit(scenario, { documentId: null, page });
  }

  /**
   * One event read from the app log. Its values are already split to the plan's (app-log.ts), so the names that were
   * dropped are handed back with an empty value: the recorder then counts them as identifying or other, as it does for a
   * web request, and no value is ever passed on.
   */
  recordEvent(event: TrackingEvent): void {
    const params: Record<string, RawParamValue> = { ...event.params };
    for (const name of [...event.identifying, ...event.otherNames]) params[name] = "";
    this.recorder.appEvent({
      atMs: event.atMs,
      name: event.name,
      params,
      platform: APP_LOG_PLATFORM,
    });
  }
}

export interface IosLogSessionOptions {
  /** The debug-log calls of the sink (sim.ts). */
  readonly sink: DebugLogSink;
  /** The sink's launch and terminate, which the fallback uses to start the app again. */
  readonly sim: Pick<Sim, "launchApp" | "stopApp">;
  readonly signals: IosSignals;
  /** The endpoint the app's events are reported under, from the tracking plan. */
  readonly endpoint: string;
  /** The parameters the plan names for an event, by platform and name (as the web recorder takes them). */
  readonly plannedParams: (platform: string, name: string) => readonly string[];
  /** The pack's identifying names; the built-in ones are always added (identifying.ts). */
  readonly identifying: readonly string[];
  /** Waits; the tests pass a stand-in that moves the stream on. */
  readonly sleep?: (ms: number) => Promise<void>;
  /** How long the first analytics record is waited for before the fallback; FIRST_RECORD_WAIT_MS when absent. */
  readonly firstRecordWaitMs?: number;
}

/**
 * The app's Firebase debug log for one run (spec 008, research 12). `start` opens the log stream, then launches the app with
 * the debug arguments. When no analytics record comes within FIRST_RECORD_WAIT_MS, the fallback writes the two debug
 * defaults, stops the app and launches it again, and `fallbackUsed` says so for the report. `stop` ends the stream and
 * deletes the defaults; the surface calls it on close. It is safe to call `stop` twice, and a record that comes after
 * `stop` is not read.
 */
export class IosLogSession {
  readonly #options: IosLogSessionOptions;
  #reader: AppLogReader | null = null;
  #stream: LogStream | null = null;
  #records = 0;
  /** Lines of the stream read, for the debug output only (MEYAR_DEBUG=1). */
  #lines = 0;
  #fallback = false;
  #state: "not_started" | "started" | "unavailable" = "not_started";
  #stopped = false;
  #started: Promise<"started" | "unavailable"> | null = null;

  constructor(options: IosLogSessionOptions) {
    this.#options = options;
  }

  /** The run's signals: the recorder the events go to. */
  get signals(): IosSignals {
    return this.#options.signals;
  }

  /** True when the fallback wrote the app's debug defaults in this run. The report names it (T044). */
  get fallbackUsed(): boolean {
    return this.#fallback;
  }

  /** `started` once the stream runs; `unavailable` when the app's executable is unknown or the app would not launch. */
  get state(): "not_started" | "started" | "unavailable" {
    return this.#state;
  }

  /** Starts once: a journey's surface begins twice (the run opens it, then the journey begins it), and the second is the first. */
  start(): Promise<"started" | "unavailable"> {
    this.#started ??= this.#start();
    return this.#started;
  }

  async #start(): Promise<"started" | "unavailable"> {
    const { sink, sim, endpoint, plannedParams, identifying, signals, sleep } = this.#options;
    const waitMs = this.#options.firstRecordWaitMs ?? FIRST_RECORD_WAIT_MS;
    try {
      const executable = await sink.executableName();
      debugLog(
        `app log: the app's executable ${executable === null ? "was not found" : "was found"}`,
      );
      if (executable === null) return await this.#settle("unavailable");
      this.#reader = new AppLogReader({
        endpoint,
        plannedParams,
        identifying,
        startMs: signals.startMs,
      });
      this.#stream = sink.startLogStream(executable, (line) => this.#feed(line));
      if ((await sim.launchApp()) === "failed") {
        debugLog("app log: the launch with the debug arguments failed");
        return await this.#settle("unavailable");
      }
      if (await this.#sawRecord(sleep ?? defaultSleep, waitMs))
        return await this.#settle("started");
      // The arguments gave no record in time: the debug defaults are written, the app is stopped and started again.
      debugLog("the debug arguments gave no analytics record; the debug defaults are written");
      this.#fallback = true;
      await sink.writeDebugDefaults();
      await sim.stopApp();
      if ((await sim.launchApp()) === "failed") return await this.#settle("unavailable");
      return await this.#settle("started");
    } catch (error) {
      await this.stop();
      throw error;
    }
  }

  /** Ends the stream and deletes the debug defaults. Idempotent. */
  async stop(): Promise<void> {
    if (this.#stopped) return;
    this.#stopped = true;
    debugLog(`app log: ${this.#lines} line(s) read, ${this.#records} event(s)`);
    this.#stream?.stop();
    try {
      await this.#options.sink.deleteDebugDefaults();
    } catch (error) {
      debugLog("the debug defaults could not be deleted", error);
    }
  }

  /** Ends the start with its state; an unavailable session stops at once, so nothing is left running. */
  async #settle(state: "started" | "unavailable"): Promise<"started" | "unavailable"> {
    this.#state = state;
    if (state === "unavailable") await this.stop();
    return state;
  }

  /** One line of the stream: read, its events kept, and the line dropped. */
  #feed(line: string): void {
    if (this.#stopped || this.#reader === null) return;
    this.#lines += 1;
    for (const event of this.#reader.feedIosRecord(line)) {
      this.#records += 1;
      this.#options.signals.recordEvent(event);
    }
  }

  /** True when an analytics record arrives within the first-record wait. */
  async #sawRecord(sleep: (ms: number) => Promise<void>, waitMs: number): Promise<boolean> {
    for (let waited = 0; ; waited += FIRST_RECORD_POLL_MS) {
      if (this.#records > 0) return true;
      if (waited >= waitMs) return false;
      await sleep(FIRST_RECORD_POLL_MS);
    }
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface IosSurfaceOptions {
  /** The one sink to the Simulator and the helper; `FakeSim` in the tests. */
  readonly sim: Sim;
  /** The bundle identifier of the configured app. Only its nodes are ever read or pressed. */
  readonly app: string;
  readonly clock?: Clock;
  readonly wait?: (ms: number) => Promise<void>;
  readonly phaseController?: PhaseController;
  readonly environment?: Readonly<Record<string, string>>;
  readonly scrollLimit?: number;
  /** The app's debug log, when the run has a tracking plan. Absent otherwise: nothing is switched on or read. */
  readonly logSession?: IosLogSession;
}

/** Where a press was aimed and which element it named, for the debug line of a refusal (no text of the screen is kept). */
function aimNote(aim: ReturnType<typeof tapAimOf>): string {
  return `(${Math.round(aim.x)}, ${Math.round(aim.y)}) naming ${aim.expect.type} "${aim.expect.identifier}"`;
}

/** The identifiers a screen shows, at most 30, for a debug line (no text of the screen is kept). */
function screenIds(snapshot: Snapshot): string {
  const ids = [...new Set(snapshot.nodes.map((node) => node.resourceId).filter((id) => id !== ""))];
  if (ids.length === 0) return "no identifier";
  return ids.length > 30
    ? `${ids.slice(0, 30).join(", ")} and ${ids.length - 30} more`
    : ids.join(", ");
}

/**
 * The Surface over one iOS Simulator. Inputs go through `sim` (the one sink); reads go through the helper and one settled
 * snapshot. Invariants S2 to S6, S8, S9 and S12 are kept here; the contract is
 * `specs/005-ios-app-testing/contracts/surface-and-simulator.md`.
 */
export class IosSurface implements Surface {
  readonly platform = "ios" as const;
  readonly phaseController: PhaseController;
  readonly scope: Scope = { allows: () => false };
  /** The run's signals: undefined when the run has no tracking plan, as the Surface interface allows. */
  readonly signals: IosSignals | undefined;
  /** The app's debug log, or undefined when the run has no tracking plan. T044 reads its `fallbackUsed` and `state`. */
  readonly logSession: IosLogSession | undefined;

  readonly #sim: Sim;
  readonly #app: string;
  readonly #clock: Clock;
  readonly #wait: (ms: number) => Promise<void>;
  readonly #environment: Readonly<Record<string, string>> | null;
  readonly #scrollLimit: number;
  readonly #source: IosSnapshotSource;
  readonly #freshness: Freshness;
  readonly #departures: Departure[] = [];

  /** Counts every input. A handle is valid only in the epoch it was resolved in. */
  #epoch = 0;
  /** The settled snapshot of the current epoch, or null. Dropped by every input. */
  #snapshot: Snapshot | null = null;
  /** The record (raw elements and screen) of `#snapshot`, kept even when the source has let it go. */
  #pinned: { readonly id: number; readonly record: SnapshotRecord } | null = null;
  /** True once this epoch's screen was found not to settle: the next reads say so at once. */
  #unsettled = false;
  /** True when the last screen read had a part that keeps changing; kept across inputs, for the leave of a field. */
  #movingPart = false;
  /** The field a fill started: its key, and the epoch the fill was accepted in. Cleared by any non-field input. */
  #fieldLock: { readonly key: string; readonly handleEpoch: number } | null = null;
  /** When the last input was sent. A guard reading taken before it is stale. */
  /**
   * A counter, not the wall clock, orders inputs and guard readings: two events in one millisecond must still be in a
   * known order, or a reading taken right after an input would be called stale.
   */
  #tick = 0;
  #lastInputAt = Number.NEGATIVE_INFINITY;
  /** The guard's reading after the last open, used by the next `checkSafety` (S9). Cleared by any input. */
  #openReading: SafetyReading | null = null;
  /** Set by `close()`: a step that was given up on may still be running, and must send nothing more. */
  #closed = false;

  constructor(options: IosSurfaceOptions) {
    this.#sim = options.sim;
    this.#app = options.app;
    this.#clock = options.clock ?? realClock;
    this.#wait =
      options.wait ??
      ((ms: number) => (isPaced(this.#sim) ? this.#sim.pause(ms) : this.#clock.sleep(ms)));
    this.phaseController = options.phaseController ?? new PhaseController();
    this.#environment = options.environment ?? null;
    this.#scrollLimit = options.scrollLimit ?? DEFAULT_SCROLL_LIMIT;
    this.logSession = options.logSession;
    this.signals = options.logSession?.signals;
    this.#source = new IosSnapshotSource(this.#sim, this.#app, this.#clock);
    this.#freshness = { lastInput: () => this.#lastInputAt, now: () => ++this.#tick };
  }

  /** Every departure `checkSafety` reported, in order. */
  get departures(): readonly Departure[] {
    return this.#departures;
  }

  /**
   * Runs the guard once so the first read starts from a known state. Presses nothing. With a tracking plan, the app's debug
   * log starts here, before the first step, so the app's first events are read.
   */
  async begin(): Promise<void> {
    await guard(this.#sim, this.#freshness);
    await this.logSession?.start();
  }

  async open(target: string): Promise<"opened" | "refused" | "failed"> {
    this.#assertOpen();
    const outcome = await this.#openLink(target);
    // A refused link was never sent: the Simulator was not asked, so the app cannot have left and nothing changed.
    if (outcome === "refused") return outcome;
    this.#input(false);
    // S9: the guard runs before anything else after an open that was sent. Its reading serves the next check.
    this.#openReading = await this.#guardReading();
    if (outcome === "opened") await this.#settledQuietly();
    // The helper refuses a link while a system alert or sheet is in front (the permission dialog of a first start is one).
    // That is a wall, not a failed step: it is reported as the wall the guard read, which is what the shopper meets.
    if (outcome === "failed" && this.#openReading.wall !== null) return "opened";
    return outcome;
  }

  async candidates(
    mapped: FoundMapElement,
    options?: CandidatesOptions,
  ): Promise<CandidatesResult> {
    const find = mapped.find as IosFind;
    let scrolls = 0;
    let looks = 0;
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
      if (
        options?.glance !== true &&
        found.orders.length === 0 &&
        scrolls === 0 &&
        looks < ABSENCE_LOOKS
      ) {
        looks += 1;
        await this.#lookAgain();
        continue;
      }

      const items = found.orders.map((order) => candidateOf(current, order));
      const display = displayOf(current);
      const stuck = before !== null && swipeMovedNothing(before, current);
      const canScroll =
        options?.glance !== true &&
        display !== null &&
        scrolls < scrollLimitOn(current, this.#scrollLimit) &&
        !items.some((item) => item.visible) &&
        scrollables(current, this.#app).length > 0 &&
        !stuck;
      if (!canScroll || display === null) {
        // Which screen an absent element was given up on, by its identifiers only (no text: a field may hold what was
        // typed). quick 48078146596 lost a cart for 15 s after add_to_cart with nothing in the log to say what was shown.
        if (items.length === 0)
          debugLog(
            `find: ${JSON.stringify(find)} is not on the screen (${looks} looks, ${scrolls} scrolls); it shows ${screenIds(current)}`,
          );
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
            return handleAt(epoch, current, node);
          },
        };
      }
      before = current;
      this.#assertOpen();
      this.#input(false);
      scrolls += 1;
      const swiper = this.#swiperOn(current);
      await scrollUp(swiper, swipeRegion(current, this.#app) ?? display, this.#clock);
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
    await this.#tapNode(found.snapshot, found.node, false);
  }

  async fill(handle: Handle, text: string): Promise<void> {
    const target = this.#fieldHandle(handle, true);
    // The text is only ever the project's own digits: refuse anything else before the field is touched.
    if (!validateDigits(text)) throw new Error("only digits and a plus sign are typed");
    await this.#requireInFront();
    // A field without the focus is tapped as a press is, and read again; a focus shown only on the next read is waited for.
    let view = await this.#fieldView(target);
    for (let attempt = 0; !view.field.focused && attempt < 2; attempt += 1) {
      await this.#tapNode(view.snapshot, view.field, true);
      view = await this.#fieldView(target);
      if (!view.field.focused) {
        await this.#wait(FOCUS_SETTLE_MS);
        view = await this.#fieldView(target);
      }
    }
    if (!view.field.focused) {
      debugLog(`fill: ${target.resourceId} did not take the focus`);
      throw new Error("the field did not take the focus");
    }
    if (view.field.text !== "") {
      await this.#sim.clearField(view.field.text.length);
      this.#input(true);
    }
    try {
      // The sink refuses a value that is not digits before anything is sent.
      await this.#sim.typeDigits(text);
    } finally {
      this.#input(true);
    }
    this.#fieldLock = { key: target.key, handleEpoch: target.epoch };
  }

  /** Enter is never sent to a device (S8). */
  async enter(_handle: Handle): Promise<void> {
    throw new Error("Enter is never sent to a device");
  }

  async clear(handle: Handle): Promise<void> {
    const target = this.#fieldHandle(handle, false);
    await this.#requireInFront();
    let view = await this.#fieldView(target);
    if (!view.field.focused) {
      await this.#tapNode(view.snapshot, view.field, true);
      view = await this.#fieldView(target);
      if (!view.field.focused) throw new Error("the field did not take the focus");
    }
    await this.#sim.clearField(view.field.text.length);
    this.#input(true);
    // The press that took the focus brought the keyboard up again, and a number pad has no key to put it away: it would
    // cover the fields below, and the next fill would find its field under it. The field is left as a shopper leaves it,
    // best effort (the next reading shows what is on the screen).
    try {
      await this.leaveField(handle);
    } catch (error) {
      debugLog("clear: the field could not be left", error);
    }
  }

  /** Leaves the field. "unavailable" is not an error: the next reading shows the field as it is. */
  async leaveField(handle: Handle): Promise<void> {
    const target = this.#fieldHandle(handle, false);
    await this.#requireInFront();
    const view: { field: ScreenNode; snapshot: Snapshot; still?: ReadonlySet<number> } = this
      .#movingPart
      ? await this.#stillView(target)
      : await this.#fieldView(target);
    const place = this.#leaveTarget(view.snapshot, view.field, view.still);
    // Without a place that is safe to press nothing is pressed: the next reading shows the field as it is.
    if (place !== null) {
      const aim = this.#aimOf(view.snapshot, place);
      try {
        await this.#sim.leaveField(aim.x, aim.y, aim.expect);
      } catch (error) {
        if (error instanceof HelperError && error.code === "refused") {
          debugLog(`leave: refused (${error.reason ?? "no reason"}) at ${aimNote(aim)}`);
          throw new StaleElementError("the element at the point is not the one that was approved");
        }
        throw error;
      } finally {
        this.#input(true);
      }
    }
    await this.#settledQuietly();
  }

  /**
   * The static text a tap may take the focus away with: the first one wholly above the field, on the display, whose
   * words (label, value, identifier) the gate would not refuse, with no button, link, cell or switch around it. The Mac
   * chooses it from the snapshot the field was read in; the helper presses only that element (S12). Null when none.
   */
  #leaveTarget(
    snapshot: Snapshot,
    field: ScreenNode,
    still?: ReadonlySet<number>,
  ): ScreenNode | null {
    const record = this.#recordOf(snapshot);
    const fieldRaw = record?.elements[field.order];
    if (record === undefined || fieldRaw === undefined) return null;
    const above = fieldRaw.frame.y;
    for (const raw of record.elements) {
      if (raw.type !== "staticText" || raw.frame.width <= 0 || raw.frame.height <= 0) continue;
      // On a screen with a part that keeps changing, only a text that held still over the reads is a place to tap.
      if (still !== undefined && !still.has(raw.order)) continue;
      if (raw.frame.y + raw.frame.height > above) continue;
      const words = [raw.label, raw.value ?? "", raw.identifier];
      if (words.some((text) => refusedWording(text).length > 0)) continue;
      if (tappableAround(record.elements, raw)) continue;
      // A text under the navigation bar (the page scrolled up for the keyboard) is not what a press there reaches.
      if (coveredByOther(record.elements, raw, record.screen)) continue;
      const node = snapshot.nodes[raw.order];
      if (node === undefined) continue;
      try {
        tapAimOf(raw, record.screen);
      } catch {
        continue;
      }
      return node;
    }
    return null;
  }

  /** Whether the store's own error is on the settled screen after the value was left. */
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
    const found = resolveFind(snapshot, this.#app, error.find as IosFind);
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
   * Whether the list that holds the element has more lines than the screen shows. The list is swiped and swiped back;
   * the epoch is kept when the screen is the same as before, so the handles stay valid, and bumped when it is not.
   */
  async listIsPartial(handle: Handle, lines?: readonly Handle[]): Promise<boolean | null> {
    const found = this.#lookup(handle);
    if (found === null) return null;
    this.#assertOpen();
    this.#fieldLock = null;
    // The swipes of the check each settle the screen again, which a screen with a part that keeps changing does not do:
    // a list that has to be read in full needs a screen that holds still.
    if (hasMovingPart(found.snapshot)) {
      debugLog(
        "listIsPartial: the screen has a part that keeps changing, so the list cannot be read in full",
      );
      return null;
    }
    const container = nearestScrollable(found.snapshot, found.node, this.#app);
    if (container === null) {
      debugLog(
        "listIsPartial: the element has no scrollable container, so the list is taken as whole",
      );
      return false;
    }
    // A list that starts and ends well inside the container needs no swipe, when the caller names all its lines on screen.
    const nodes = (lines ?? []).flatMap((line) => {
      const read = this.#lookup(line);
      return read === null ? [] : [read.node];
    });
    const below = nodes.length > 0 && listEndsOnScreen(found.snapshot, container, nodes);
    const above = nodes.length > 0 && listStartsOnScreen(found.snapshot, container, nodes);
    if (below && above) return false;
    // The list has been scrolled by an earlier lookup, or runs to an edge: swipe towards each side that is not proven.
    const sides: Array<"below" | "above"> = [
      ...(below ? [] : (["below"] as const)),
      ...(above ? [] : (["above"] as const)),
    ];
    const before = found.snapshot;
    const swiper = this.#swiperOn(before);
    let verdict: boolean | null = false;
    for (const side of sides) {
      let one: boolean | null;
      try {
        one = await isPartialList(swiper, this.#source, this.#clock, before, container, side);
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
      const settled = await settle(this.#source, this.#clock);
      after = settled.state === "settled" ? settled.snapshot : null;
    } catch (error) {
      if (!isReadError(error)) throw error;
      after = null;
    }
    if (after === null || !sameScreen(before, after)) this.#input(false);
    return verdict;
  }

  /**
   * The guard's reading of the app, then the screen (S4). A reading that does not come is looked at again before it is
   * believed. A departure is recorded and the app is brought back; a system window is a wall, with no Back.
   */
  async checkSafety(): Promise<SafetyReading> {
    this.#assertOpen();
    const reading = this.#openReading;
    if (reading !== null) {
      this.#openReading = null;
      return reading;
    }
    return this.#guardReading();
  }

  /** A photo of the screen, or of a valid handle's element outlined. Null when the picture cannot be taken. */
  async photo(handle: Handle | null, saver: ScreenshotSaver): Promise<string | null> {
    try {
      let screen: ScreenInfo;
      let bounds: Bounds | null;
      if (handle === null) {
        const state = await this.#sim.state();
        const answer = await this.#sim.snapshot();
        screen = screenOf(state, answer.elements);
        bounds = null;
      } else {
        const found = this.#lookup(handle);
        if (found === null) return null;
        const record = this.#recordOf(found.snapshot);
        if (record === undefined) return null;
        screen = record.screen;
        bounds = found.node.bounds;
      }
      const png = await this.#sim.screenshot();
      // No photo beats an outline in the wrong place: a picture of another size is refused.
      if (pngSize(png) === null || !photoMatchesDisplay(png, pixelsOf(screen))) return null;
      return await saver.saveBytes(bounds === null ? png : outlinePng(png, bounds), "png");
    } catch {
      return null;
    }
  }

  /** A plain picture of the screen: what `photo` takes without a handle. */
  async screenPicture(saver: ScreenshotSaver): Promise<string | null> {
    return this.photo(null, saver);
  }

  /** The centre of the element as a fraction of the screen, in points. Reads only: nothing is sent. */
  async pressPoint(handle: Handle): Promise<Point | null> {
    try {
      const found = this.#lookup(handle);
      if (found === null) return null;
      const record = this.#recordOf(found.snapshot);
      const raw = record?.elements[found.node.order];
      if (record === undefined || raw === undefined) return null;
      return pointOf(raw, record.screen);
    } catch {
      return null;
    }
  }

  /** The outline of the settled screen. Reads only: no input is sent and the epoch does not move. */
  async outline(): Promise<OutlineItem[]> {
    return (await this.outlineRead()).items;
  }

  /**
   * `outline`, and why it is empty when it is (`not_settled`: the screen kept changing; `unreadable`: the helper gave no
   * screen), and how many nodes kept changing while it was read. As the Android surface says it.
   */
  async outlineRead(): Promise<{
    items: OutlineItem[];
    state: "read" | "not_settled" | "unreadable";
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
   * Releases nothing but the debug log: the app and the helper are left running (the run owns the helper). The log stops
   * and its debug defaults are deleted, so a run that ends by close leaves the app as it was. Safe to call again (S6).
   */
  async close(): Promise<void> {
    this.#closed = true;
    await this.logSession?.stop();
  }

  #assertOpen(): void {
    if (this.#closed) throw new Error("the surface is closed");
  }

  /** The sink opens the link. A refusal is told apart from a failure by the message the sink gives. */
  async #openLink(target: string): Promise<"opened" | "refused" | "failed"> {
    try {
      return (await this.#sim.openLink(target)) === "opened" ? "opened" : "failed";
    } catch (error) {
      debugLog("open: the sink did not open the link", error);
      return error instanceof Error && error.message.startsWith("The link is refused")
        ? "refused"
        : "failed";
    }
  }

  /**
   * The guard, with an unknown reading looked at again, then the screen. Shared by `checkSafety` and `open` (S9). A
   * departure is recorded and the app is brought back; a system window is a wall; an unknown reading after the looks
   * is taken as a departure from an unknown package, as Android takes an unknown foreground.
   */
  async #guardReading(): Promise<SafetyReading> {
    let verdict = await guard(this.#sim, this.#freshness);
    for (let look = 1; verdict.state === "unreadable" && look < FOCUS_LOOKS; look += 1) {
      debugLog(`guard: an unreadable reading (${verdict.reason}), look ${look} of ${FOCUS_LOOKS}`);
      await this.#wait(FOCUS_WAIT_MS);
      verdict = await guard(this.#sim, this.#freshness);
    }
    if (verdict.state !== "clear") {
      debugLog(
        `guard: ${verdict.state}${verdict.state === "unreadable" ? ` (${verdict.reason})` : ""}`,
      );
    }
    if (verdict.state === "clear") return this.#readScreen();
    if (verdict.state === "wall") {
      if (isAtLeast(this.phaseController.current, "checkout")) {
        this.phaseController.advanceTo("payment-latched");
      }
      return { payment: NO_DETECTION, wall: "system", departure: null };
    }

    const departure: Departure =
      verdict.state === "departure"
        ? { package: this.#app, crashed: verdict.crashed }
        : { package: "unknown", crashed: false };
    this.#departures.push(departure);
    await this.#recover();
    if (
      verdict.state === "departure" &&
      !verdict.crashed &&
      isAtLeast(this.phaseController.current, "checkout")
    ) {
      this.phaseController.advanceTo("payment-latched");
      return {
        payment: { paymentControls: true, checkoutPage: false, findings: ["system-window"] },
        wall: null,
        departure,
      };
    }
    return { payment: NO_DETECTION, wall: null, departure };
  }

  /** Brings the app back: `activate`, else a launch of the app's own identifier. Best effort; the step ends refused. */
  async #recover(): Promise<void> {
    this.#input(false);
    try {
      await this.#sim.activate();
    } catch {
      try {
        await this.#sim.launchApp();
      } catch {
        // The restore is best effort: the scenario stops at this departure anyway.
      }
    }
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
    // A secret field on a checkout asks for a password or a one-time code at the payment step: the phase latches. The
    // shared detector reads no password field as a card field, so the iOS surface says it here (spec 005, FR-001, FR-002).
    if (
      isAtLeast(this.phaseController.current, "checkout") &&
      snapshot.nodes.some((node) => node.password)
    ) {
      this.phaseController.advanceTo("payment-latched");
    }
    if (payment.checkoutPage) this.phaseController.advanceTo("checkout");
    const wall = detectWall(snapshot, this.#app);
    return { payment, wall, departure: null };
  }

  /** A new input: the epoch moves and the snapshot is dropped; a field lock ends unless the input is a field one. */
  #input(field: boolean): void {
    this.#epoch += 1;
    this.#snapshot = null;
    this.#unsettled = false;
    this.#openReading = null;
    this.#touched();
    if (!field) this.#fieldLock = null;
  }

  /** Records that an input was sent now, so a guard reading taken before it is stale. */
  #touched(): void {
    this.#lastInputAt = ++this.#tick;
  }

  /**
   * The settled snapshot of the current epoch, read once. Null when the screen does not settle, and that is also read
   * once, so a screen that moves is not waited for again by each element.
   */
  async #settled(): Promise<Snapshot | null> {
    if (this.#snapshot !== null) return this.#snapshot;
    if (this.#unsettled) return null;
    const startedAt = this.#clock.now();
    const result = await settle(this.#source, this.#clock, SETTLE_APART_OPTIONS);
    if (result.state === "not_settled") {
      this.#unsettled = true;
      debugLog(`settle: the screen did not settle in ${this.#clock.now() - startedAt} ms`);
      return null;
    }
    this.#keep(result.snapshot);
    this.#movingPart = hasMovingPart(result.snapshot);
    if (this.#movingPart) {
      debugLog(
        `settle: ${result.snapshot.moving?.size ?? 0} of ${result.snapshot.nodes.length} elements kept changing in ${this.#clock.now() - startedAt} ms and are set aside; what holds still is read`,
      );
    }
    return result.snapshot;
  }

  /** Makes a snapshot the screen of this epoch, with the helper's record of it pinned for the taps. */
  #keep(snapshot: Snapshot): void {
    this.#snapshot = snapshot;
    const record = this.#source.recordOf(snapshot.id);
    this.#pinned = record === undefined ? null : { id: snapshot.id, record };
  }

  /**
   * Waits, then takes one more read of the screen. A screen that is the same is kept as it is, so a handle already given
   * for it stays valid and the look costs one read; a screen that moved is dropped, and the loop of `candidates` settles
   * it afresh (the old handles were for the old screen). A read that fails keeps what there is: the next look, or the
   * caller, deals with it.
   */
  async #lookAgain(): Promise<void> {
    await this.#wait(ABSENCE_WAIT_MS);
    this.#assertOpen();
    let next: Snapshot;
    try {
      next = await this.#source.takeAgain(this.#wait);
    } catch (error) {
      if (!isReadError(error)) throw error;
      return;
    }
    if (this.#snapshot !== null && sameScreen(this.#snapshot, next)) return;
    // A screen with a moving part never reads the same twice: the new read is judged with the reads before it, so a look
    // costs one read and not a whole settle. What held still and what moved is told again from the last of them.
    if (this.#snapshot !== null && hasMovingPart(this.#snapshot)) {
      const again = partlySettled([...(this.#snapshot.earlier ?? []), plain(this.#snapshot), next]);
      if (again !== null) {
        this.#keep(again);
        return;
      }
    }
    this.#snapshot = null;
    this.#unsettled = false;
  }

  /** `#settled` for callers that only need the screen to move on; a read error is not theirs to report. */
  async #settledQuietly(): Promise<void> {
    try {
      await this.#settled();
    } catch (error) {
      if (!isReadError(error)) throw error;
    }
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

  /** The raw record of a snapshot: the pinned one for the current snapshot, else the source's recent ones. */
  #recordOf(snapshot: Snapshot): SnapshotRecord | undefined {
    if (this.#pinned !== null && this.#pinned.id === snapshot.id) return this.#pinned.record;
    return this.#source.recordOf(snapshot.id);
  }

  /** The swipe helper for a snapshot's screen: pixels in, points to the sink, and every swipe counts as an input. */
  #swiperOn(snapshot: Snapshot) {
    const record = this.#recordOf(snapshot);
    if (record === undefined) throw new Error("the screen is not known");
    return pointsSwiper(this.#sim, record.screen.scale, () => this.#touched());
  }

  /**
   * One tap at the centre of an element's frame, in points, after the element is checked to lie on the screen. The tap
   * names the element (type, identifier, label) from the snapshot it was read in, so the helper presses only that one.
   * A refusal by the helper ends the step as stale (S12): nothing is retried. The input is counted even when it fails.
   */
  async #tapNode(snapshot: Snapshot, node: ScreenNode, field: boolean): Promise<void> {
    const aim = this.#aimOf(snapshot, node);
    try {
      await this.#sim.tap(aim.x, aim.y, aim.expect);
    } catch (error) {
      if (error instanceof HelperError && error.code === "refused") {
        debugLog(`tap: refused (${error.reason ?? "no reason"}) at ${aimNote(aim)}`);
        throw new StaleElementError("the element at the point is not the one that was approved");
      }
      throw error;
    } finally {
      this.#input(field);
    }
  }

  /** The point and the named element of a tap on a node of a snapshot; throws when the node cannot be pressed. */
  #aimOf(snapshot: Snapshot, node: ScreenNode): ReturnType<typeof tapAimOf> {
    const record = this.#recordOf(snapshot);
    const raw = record?.elements[node.order];
    if (record === undefined || raw === undefined) throw new Error("stale handle");
    return tapAimOf(raw, record.screen);
  }

  /** Refuses the call unless the guard reads the app in front: nothing is typed or pressed into another window. */
  async #requireInFront(): Promise<void> {
    this.#assertOpen();
    const verdict = await guard(this.#sim, this.#freshness);
    if (verdict.state !== "clear") throw new Error("the app is not in front");
  }

  /** The field a handle names and the snapshot it was read from. */
  async #fieldView(target: NodeHandle): Promise<{ field: ScreenNode; snapshot: Snapshot }> {
    const snapshot = await this.#source.takeAgain(this.#wait);
    return { field: fieldIn(snapshot, target, this.#app), snapshot };
  }

  /**
   * The field in the last of `LEAVE_READS` reads, with the elements of that read that are the same in every one of them
   * (by what they show and where, `signatureOf`). For a screen that had a part that keeps changing.
   */
  async #stillView(
    target: NodeHandle,
  ): Promise<{ field: ScreenNode; snapshot: Snapshot; still: ReadonlySet<number> }> {
    const reads: Snapshot[] = [];
    for (let read = 0; read < LEAVE_READS; read += 1) {
      if (read > 0) await this.#wait(LEAVE_READ_GAP_MS);
      reads.push(await this.#source.takeAgain(this.#wait));
    }
    const last = reads[reads.length - 1] as Snapshot;
    const seen = reads.map((read) => new Set(read.nodes.map(signatureOf)));
    const still = new Set(
      last.nodes
        .filter((node) => seen.every((signatures) => signatures.has(signatureOf(node))))
        .map((node) => node.order),
    );
    debugLog(
      `leave: ${last.nodes.length - still.size} of ${last.nodes.length} elements changed over ${LEAVE_READS} reads and are not tapped`,
    );
    return { field: fieldIn(last, target, this.#app), snapshot: last, still };
  }
}

/** A snapshot without what a settle check added to it (the moving part and the reads before it): a read as it was taken. */
function plain(snapshot: Snapshot): Snapshot {
  return {
    id: snapshot.id,
    takenAt: snapshot.takenAt,
    activePackage: snapshot.activePackage,
    nodes: snapshot.nodes,
  };
}
