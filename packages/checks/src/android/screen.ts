/**
 * Settling, scrolling and partial-list detection on top of the dump. Every wait and every time reading goes through
 * a `Clock`, so the tests drive these functions with a fake clock. Nothing here names a node to swipe on: a swipe
 * starts and ends in the middle of the display.
 * The contract is `specs/003-android-app-testing/research.md` section 9, `contracts/map-android.md` section 4 and
 * `contracts/surface-and-adb.md` invariants S2 and S5.
 */

import { debugLog } from "../debug.js";
import { DumpError, descendants, hasArea, parseDump } from "./dump.js";
import {
  describePartlySettled,
  PARTLY_SETTLED_MIN_READS,
  PARTLY_SETTLED_WINDOW,
  partlySettled,
  signatureOf,
} from "./moving.js";
import type { Adb } from "./types.js";
import { AdbError, type Bounds, type ScreenNode, type Snapshot } from "./types.js";

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
};

/** Takes dumps from the device and numbers them, so every snapshot has an id no other snapshot has. */
export class SnapshotSource {
  private nextId = 1;

  constructor(
    private readonly adb: Pick<Adb, "dump">,
    private readonly clock: Clock,
  ) {}

  /** An `AdbError` or `DumpError` from the dump or the parse propagates unchanged. */
  async take(): Promise<Snapshot> {
    const xml = await this.adb.dump();
    const snapshot = parseDump(xml, this.nextId, this.clock.now());
    this.nextId += 1;
    return snapshot;
  }
}

/** True when both dumps show the same nodes, in the same order, with the same visible state. */
export function sameScreen(a: Snapshot, b: Snapshot): boolean {
  if (a.nodes.length !== b.nodes.length) return false;
  for (let i = 0; i < a.nodes.length; i++) {
    const x = a.nodes[i];
    const y = b.nodes[i];
    if (!x || !y) return false;
    if (signatureOf(x) !== signatureOf(y)) return false;
  }
  return true;
}

/**
 * `settled` is a screen that gave two equal dumps, or, when the caller asked to set a moving part aside, a screen whose
 * snapshot carries `moving`: the nodes that never held still (see `moving.ts`).
 */
export type SettleResult = { state: "settled"; snapshot: Snapshot } | { state: "not_settled" };

/** An error whose source says that trying again may succeed. */
export interface RetryableError extends Error {
  readonly retryable: true;
}

export function isRetryable(error: unknown): error is RetryableError {
  return error instanceof Error && (error as { retryable?: unknown }).retryable === true;
}

/** One dump, or null when the dump says the screen is changing (retried by the caller). */
async function attempt(source: Pick<SnapshotSource, "take">): Promise<Snapshot | null> {
  try {
    return await source.take();
  } catch (error) {
    if (error instanceof DumpError) return null;
    if (
      error instanceof AdbError &&
      (error.kind === "not_settled" || error.kind === "unreadable")
    ) {
      return null;
    }
    if (isRetryable(error)) return null;
    throw error;
  }
}

/**
 * How many dumps an Android screen gets before it is called unsettled. A dump of an animated Flutter screen took 4.7 s
 * on the emulator of the Mac (the production run of 2026-12-09), so the 10 s limit alone allowed two of them: two
 * dumps of a screen that is still drawing differ, and a screen that was readable was reported as empty.
 */
export const ANDROID_SETTLE_MIN_READS = 4;

/**
 * How many more dumps are asked for, when the caller sets a moving part aside, if the dumps that were read are too few
 * to tell it (a busy screen answers some dumps with "no idle state"), the last one was not read, or they do not show a
 * screen that mostly holds still (the app was still drawing it). A dump costs about 5 to 7 s on a slow emulator, so
 * the wait is bounded: two more, and then the screen is given up.
 */
export const SETTLE_EXTRA_ATTEMPTS = 2;

/**
 * Waits until two dumps at least `minGapMs` apart show the same screen. Gives up with `not_settled` once `maxMs` have
 * passed since the first dump and at least `minReads` dumps were tried (a dump that reports a busy screen counts, one
 * that is read does too). The first dump is always taken, even when `maxMs` is 0; `minReads` is 1 unless a caller
 * knows its dumps are slow.
 *
 * With `setAside`, a screen that never gave two equal dumps is not given up on when most of it did hold still: the
 * last dump comes back as `settled` with `moving` naming the nodes that kept changing (`partlySettled`). A caller that
 * takes that snapshot reads nothing from those nodes.
 */
export async function settle(
  source: Pick<SnapshotSource, "take">,
  clock: Clock,
  options?: { minGapMs?: number; maxMs?: number; minReads?: number; setAside?: boolean },
): Promise<SettleResult> {
  const minGapMs = options?.minGapMs ?? 400;
  const maxMs = options?.maxMs ?? 10000;
  const minReads = options?.minReads ?? 1;
  const first = clock.now();

  const seen: Snapshot[] = [];
  let attempts = 0;
  const attemptOnce = async (): Promise<Snapshot | null> => {
    attempts += 1;
    const read = await attempt(source);
    debugLog(
      `settle: dump ${attempts} at ${clock.now() - first} ms: ${read === null ? "no read (the screen is busy or the dump failed)" : `${read.nodes.length} nodes`}`,
    );
    if (read !== null) {
      seen.push(read);
      if (seen.length > PARTLY_SETTLED_WINDOW) seen.shift();
    }
    return read;
  };
  const giveUp = (last: Snapshot | null): SettleResult => {
    if (options?.setAside !== true) return { state: "not_settled" };
    // Only when the last attempt read the screen: an older dump is not what is on the display now.
    if (last === null) {
      debugLog(
        "settle: not partly settled: the last dump was not read, so what was read is older than the screen",
      );
      return { state: "not_settled" };
    }
    debugLog(`settle: ${describePartlySettled(seen)}`);
    const apart = partlySettled(seen);
    return apart === null ? { state: "not_settled" } : { state: "settled", snapshot: apart };
  };

  let previous = await attemptOnce();
  let previousAt = clock.now();
  let reads = 1;
  let extra = 0;
  for (;;) {
    if (reads >= minReads && clock.now() - first >= maxMs) {
      // With a moving part set aside, the dumps must be enough to tell it: three read, the last one read, and not a
      // screen that is still drawing over them (an app launching after a link gave two dumps of 17 and 4 nodes before
      // its home page of 75, ledger R41). Else a few more dumps are taken.
      const judgeable =
        options?.setAside !== true ||
        (previous !== null &&
          seen.length >= PARTLY_SETTLED_MIN_READS &&
          partlySettled(seen) !== null);
      if (judgeable || extra >= SETTLE_EXTRA_ATTEMPTS) return giveUp(previous);
      extra += 1;
    }
    const wait = previousAt + minGapMs - clock.now();
    if (wait > 0) await clock.sleep(wait);
    const next = await attemptOnce();
    reads += 1;
    const nextAt = clock.now();
    if (previous && next && sameScreen(previous, next)) {
      return { state: "settled", snapshot: next };
    }
    previous = next;
    previousAt = next ? next.takenAt : nextAt;
  }
}

/** The bounds of the root node (order 0), or null for an empty snapshot. */
export function displayOf(snapshot: Snapshot): Bounds | null {
  return snapshot.nodes[0]?.bounds ?? null;
}

const SWIPE_MS = 300;

/** Clamps a swipe point so it lies strictly inside the display. */
function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

async function swipeAcross(
  adb: Pick<Adb, "swipe">,
  display: Bounds,
  clock: Clock,
  fromFraction: number,
  toFraction: number,
): Promise<void> {
  const height = display.bottom - display.top;
  const x = clamp(
    Math.floor((display.left + display.right) / 2),
    display.left + 1,
    display.right - 2,
  );
  const y1 = clamp(
    display.top + Math.floor(height * fromFraction),
    display.top + 1,
    display.bottom - 2,
  );
  const y2 = clamp(
    display.top + Math.floor(height * toFraction),
    display.top + 1,
    display.bottom - 2,
  );
  await adb.swipe(x, y1, x, y2);
  await clock.sleep(SWIPE_MS);
}

/** One swipe upward (finger from 70% to 30% of the height) through the middle of the display. */
export async function scrollUp(
  adb: Pick<Adb, "swipe">,
  display: Bounds,
  clock: Clock,
): Promise<void> {
  await swipeAcross(adb, display, clock, 0.7, 0.3);
}

/** The reverse swipe (30% to 70%), to put a list back where it was. */
export async function scrollBack(
  adb: Pick<Adb, "swipe">,
  display: Bounds,
  clock: Clock,
): Promise<void> {
  await swipeAcross(adb, display, clock, 0.3, 0.7);
}

/** `inner` cut to lie inside `outer`; an empty rectangle when they do not meet. */
function within(inner: Bounds, outer: Bounds): Bounds {
  return {
    left: Math.max(inner.left, outer.left),
    top: Math.max(inner.top, outer.top),
    right: Math.min(inner.right, outer.right),
    bottom: Math.min(inner.bottom, outer.bottom),
  };
}

/**
 * Where a swipe may go: the largest scrollable node of `app`, cut to the display. A soft keyboard takes the lower part of
 * the display and a page made room for it is a smaller container, so the swipe stays above the keys (a finger that began
 * on them would press keys, not scroll). The whole display when the app has no scrollable node with an area.
 */
export function swipeRegion(snapshot: Snapshot, app: string): Bounds | null {
  const display = displayOf(snapshot);
  if (display === null) return null;
  let best: Bounds | null = null;
  for (const order of scrollables(snapshot, app)) {
    const bounds = snapshot.nodes[order]?.bounds;
    if (bounds === undefined) continue;
    const visible = within(bounds, display);
    if (!hasArea(visible)) continue;
    if (best === null || area(visible) > area(best)) best = visible;
  }
  return best ?? display;
}

function area(bounds: Bounds): number {
  return (bounds.right - bounds.left) * (bounds.bottom - bounds.top);
}

/** Orders of the scrollable nodes of `app` that have an area, in document order. */
export function scrollables(snapshot: Snapshot, app: string): number[] {
  const out: number[] = [];
  for (const node of snapshot.nodes) {
    if (node.package === app && node.scrollable && hasArea(node.bounds)) out.push(node.order);
  }
  return out;
}

/**
 * True when the lines of a list end well inside their container: below the last line there is room for at least one more
 * line of the same height and for a quarter of the container. A line that existed would be on screen, so nothing is
 * hidden and the list is whole without a swipe. A list that runs down to the container's lower edge is not decided
 * here: only a swipe can tell whether more lines wait below it.
 */
export function listEndsOnScreen(
  snapshot: Snapshot,
  container: number,
  lines: readonly ScreenNode[],
): boolean {
  const frame = snapshot.nodes[container]?.bounds;
  const display = displayOf(snapshot);
  if (frame === undefined || display === null || lines.length === 0) return false;
  const edge = Math.min(frame.bottom, display.bottom);
  const last = lines.reduce((lowest, line) =>
    line.bounds.bottom > lowest.bounds.bottom ? line : lowest,
  );
  const height = last.bounds.bottom - last.bounds.top;
  if (height <= 0) return false;
  const room = edge - last.bounds.bottom;
  return room >= height && room >= (frame.bottom - frame.top) / 4;
}

/**
 * The same for the top: true when above the first line there is room for two more lines of its height. A line of the
 * list that existed above would be on the screen (a list is made of lines that follow each other), so none is hidden.
 * A list that starts at the container's upper edge may have been scrolled: only a swipe down can tell.
 */
export function listStartsOnScreen(
  snapshot: Snapshot,
  container: number,
  lines: readonly ScreenNode[],
): boolean {
  const frame = snapshot.nodes[container]?.bounds;
  const display = displayOf(snapshot);
  if (frame === undefined || display === null || lines.length === 0) return false;
  const edge = Math.max(frame.top, display.top);
  const first = lines.reduce((highest, line) =>
    line.bounds.top < highest.bounds.top ? line : highest,
  );
  const height = first.bounds.bottom - first.bounds.top;
  if (height <= 0) return false;
  return first.bounds.top - edge >= 2 * height;
}

/**
 * The text and resource id of every descendant of `container` that lies on the display, in order: what the list shows,
 * not its node orders. A node with no part on the display is not shown: an iOS tree lists every row of a list that is
 * not lazy, those below the fold with frames below the display, so a list that was scrolled would look the same.
 */
function contentOf(snapshot: Snapshot, container: number): string[] {
  const display = displayOf(snapshot);
  return descendants(snapshot.nodes, container).flatMap((order) => {
    const node = snapshot.nodes[order];
    if (node === undefined) return [];
    // A node with no area (a group that draws nothing) is kept: it says nothing about where the list is.
    if (display !== null && hasArea(node.bounds) && !hasArea(within(node.bounds, display))) {
      return [];
    }
    return [JSON.stringify([node.text, node.resourceId])];
  });
}

/**
 * Decides whether the list under `container` has more content than is on screen in the direction asked (`below`
 * by default): one swipe, a settle, and a comparison of what the container shows. Changed gives true, unchanged false, and a settle that never ends or a
 * container that cannot be found again gives null. The list is always swiped back afterwards, and errors of that
 * restore step are swallowed. An error of the swipe or the settle itself is rethrown after the restore.
 */
export async function isPartialList(
  adb: Pick<Adb, "swipe">,
  source: Pick<SnapshotSource, "take">,
  clock: Clock,
  snapshot: Snapshot,
  container: number,
  towards: "below" | "above" = "below",
): Promise<boolean | null> {
  const display = displayOf(snapshot);
  if (display === null) return null;
  // The swipe goes through the list itself (as far as it is on the display), never through what lies over it.
  const frame = snapshot.nodes[container]?.bounds;
  const region = frame === undefined ? display : within(frame, display);
  const where = hasArea(region) ? region : display;

  const before = contentOf(snapshot, container);
  const original = snapshot.nodes[container];
  let verdict: boolean | null = null;
  let failure: { error: unknown } | null = null;

  // Below: the content moves up and shows what follows. Above: it moves down and shows what came before.
  const go = towards === "below" ? scrollUp : scrollBack;
  const back = towards === "below" ? scrollBack : scrollUp;
  try {
    await go(adb, where, clock);
    const settled = await settle(source, clock);
    if (settled.state === "settled") {
      const found = settled.snapshot.nodes[container];
      if (
        original !== undefined &&
        found !== undefined &&
        found.className === original.className &&
        found.resourceId === original.resourceId
      ) {
        const after = contentOf(settled.snapshot, container);
        verdict = after.length !== before.length || after.some((item, i) => item !== before[i]);
      }
    }
  } catch (error) {
    failure = { error };
  }

  try {
    await back(adb, where, clock);
    await settle(source, clock);
  } catch {
    // The restore is best effort: the verdict does not depend on it.
  }

  if (failure) throw failure.error;
  return verdict;
}
