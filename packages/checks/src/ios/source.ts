/**
 * Reads the screen through the helper: one `state` and one `snapshot` per read, adapted to the node model the Android
 * modules already read. The source keeps the helper's raw elements and the screen size of the last few snapshots,
 * because a tap's `expect` needs the raw type, identifier and label and a point needs the frame in points.
 *
 * A read that the helper could not give (a timeout, no connection, a refusal while a modal is in front, a tree that is
 * refused) is a read error: `take` raises a `RetryableReadError`, which the shared `settle` retries. A reply that says the
 * request itself was wrong or unauthorised is not a read error, and propagates.
 */

import type { Clock, RetryableError } from "../android/screen.js";
import type { Snapshot } from "../android/types.js";
import { HelperError, type HelperErrorCode } from "./helper-client.js";
import { adaptSnapshot, TreeError } from "./tree.js";
import type { HelperElement, HelperSnapshot, HelperState, Sim } from "./types.js";

/** The helper answers that mean the request itself was wrong; they are not a screen that could not be read. */
const REQUEST_ERRORS: ReadonlySet<HelperErrorCode> = new Set([
  "unauthorized",
  "bad_argument",
  "unknown_route",
]);

/** The helper answers that are read errors when they come from the snapshot or the state call. */
const READ_ERRORS: ReadonlySet<HelperErrorCode> = new Set([
  "timeout",
  "unreachable",
  "not_listening",
  "refused",
]);

/** How many recent snapshots keep their raw elements. A handle is only ever read from the current one. */
const KEPT_SNAPSHOTS = 3;
/** The pause before a snapshot that could not be read is taken again. */
const READ_RETRY_MS = 500;

/** A read that failed for a reason that a second try may cure. `settle` retries it. */
export class RetryableReadError extends Error implements RetryableError {
  readonly retryable = true as const;

  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = "RetryableReadError";
  }
}

/** The screen size in points and the scale that turns points into pixels, from the state of one read. */
export interface ScreenInfo {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
}

/**
 * The screen the elements were read on. The helper's `state.screen` is the runner's own reading of the display, and on
 * iOS 26.5 it said 320 x 480 points while the app's frame was 402 x 874 (spike.md, F17 and F8 on leg A). The frame of the
 * application element, the first element, is what the elements' own frames are measured in, so it wins when it is a
 * usable size; the scale is the state's.
 */
export function screenOf(state: HelperState, elements: readonly HelperElement[]): ScreenInfo {
  const root = elements.find((element) => element.type === "application");
  const frame = root?.frame;
  const usable =
    frame !== undefined &&
    Number.isFinite(frame.width) &&
    Number.isFinite(frame.height) &&
    frame.width > 0 &&
    frame.height > 0;
  return {
    width: usable ? frame.width : state.screen.width,
    height: usable ? frame.height : state.screen.height,
    scale: state.screen.scale,
  };
}

/** What one snapshot was read from: the helper's elements, and the screen they were read on. */
export interface SnapshotRecord {
  readonly elements: readonly HelperElement[];
  readonly screen: ScreenInfo;
}

/** True for an error that is a screen not read (so an input is not to be sent on its strength). */
export function isReadError(error: unknown): boolean {
  if (error instanceof RetryableReadError || error instanceof TreeError) return true;
  return error instanceof HelperError && READ_ERRORS.has(error.code);
}

/** Reads the helper's state and snapshot, adapts them, and numbers each snapshot. */
export class IosSnapshotSource {
  #nextId = 1;
  readonly #records = new Map<number, SnapshotRecord>();

  constructor(
    private readonly sim: Pick<Sim, "state" | "snapshot">,
    private readonly app: string,
    private readonly clock: Clock,
  ) {}

  /** One read. Read errors are raised as `RetryableReadError`; request errors propagate unchanged. */
  async take(): Promise<Snapshot> {
    let state: HelperState;
    let answer: HelperSnapshot;
    try {
      state = await this.sim.state();
      answer = await this.sim.snapshot();
    } catch (error) {
      if (error instanceof HelperError && REQUEST_ERRORS.has(error.code)) throw error;
      throw new RetryableReadError("the helper did not give the screen", { cause: error });
    }
    const id = this.#nextId;
    this.#nextId += 1;
    let screen: ScreenInfo;
    let snapshot: Snapshot;
    try {
      screen = screenOf(state, answer.elements);
      snapshot = adaptSnapshot(answer, {
        id,
        takenAt: this.clock.now(),
        scale: screen.scale,
        bundleId: this.app,
        foreground: state.app === "foreground",
      });
    } catch (error) {
      if (error instanceof TreeError) {
        throw new RetryableReadError("the screen could not be read", { cause: error });
      }
      throw error;
    }
    this.#remember(id, { elements: answer.elements, screen });
    return snapshot;
  }

  /** One read, taken again when it could not be read: twice at most, as a screen is often busy just after an input. */
  async takeAgain(wait: (ms: number) => Promise<void>): Promise<Snapshot> {
    for (let tries = 1; ; tries += 1) {
      try {
        return await this.take();
      } catch (error) {
        if (!isReadError(error) || tries >= 3) throw error;
        await wait(READ_RETRY_MS);
      }
    }
  }

  /** The raw elements of a snapshot taken recently, indexed by order. Undefined when it was taken too long ago. */
  rawOf(snapshotId: number): readonly HelperElement[] | undefined {
    return this.#records.get(snapshotId)?.elements;
  }

  /** The record (raw elements and screen) of a snapshot taken recently. Undefined when it was taken too long ago. */
  recordOf(snapshotId: number): SnapshotRecord | undefined {
    return this.#records.get(snapshotId);
  }

  #remember(id: number, record: SnapshotRecord): void {
    this.#records.set(id, record);
    while (this.#records.size > KEPT_SNAPSHOTS) {
      const oldest = this.#records.keys().next().value;
      if (oldest === undefined) break;
      this.#records.delete(oldest);
    }
  }
}
