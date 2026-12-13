import type { ScreenshotSaver } from "../browser/screenshot.js";
import type { Cover } from "../entry/cover.js";
import type { OutlineItem } from "../map/inspect.js";
import type { AndroidFind, Find, MapElement } from "../map/schema.js";
import type { Platform } from "../profile.js";
import type { Wall } from "../run/walls.js";
import type { ElementFacts } from "../safety/gate.js";
import type { DetectionResult } from "../safety/payment-detect.js";
import type { PhaseController } from "../safety/phases.js";
import type { SignalRecorder } from "../signals/recorder.js";

/** The platform a run drives: the one definition in profile.ts, re-exported so callers keep importing it from here. */
export type { Platform };

/** True for a platform that drives a native app (Android or iOS), as opposed to the web. */
export function isAppPlatform(platform: Platform): boolean {
  return platform === "android" || platform === "ios";
}

/** The part of a site scope the gate and the runner need. The web's `SiteScope` satisfies it. */
export interface Scope {
  allows(url: URL): boolean;
}

/** Opaque to everything outside a surface: a live element on the web, a node snapshot on Android. */
export type Handle = unknown;

/**
 * A mapped element that is not absent, the only kind a surface is asked to find. A web run holds web finds and an
 * Android run holds Android finds; each surface reads only its own kind.
 */
export type FoundMapElement = Omit<Exclude<MapElement, { readonly state: "absent" }>, "find"> & {
  readonly find: Find | AndroidFind;
};

/** One node a mapped element's selector matched, as read from the screen. */
export interface Candidate {
  readonly visible: boolean;
  readonly text: string;
  readonly label: string;
}

export type CandidatesResult =
  | {
      readonly state: "ok";
      readonly items: Candidate[];
      /** The handle of the candidate at `index`, in the order of `items`. */
      handleOf(index: number): Handle;
    }
  | { readonly state: "too_many" | "unreadable" | "not_found" | "not_settled" };

/** What the caller will do with the candidates: it lets a surface know which parts of the screen the answer depends on. */
export interface CandidatesOptions {
  /**
   * The element is read only for the layout of what it holds (`readLayout`). A part of the screen under it that keeps
   * changing, a banner that turns over, is then left out of the reading instead of making the element unreadable.
   */
  readonly layout?: boolean;
  /** The caller uses the label of a match (the text before it): for `after` or a guard of the pack. */
  readonly label?: boolean;
  /** The caller reads every match together (a count, a sum): a match that left the screen would change the answer. */
  readonly all?: boolean;
  /**
   * Only the screen as it is now: no second look for an element that is not there, and no swipe. For telling which
   * page the screen is (`runner.ts`, the page check), never for reading a value.
   */
  readonly glance?: boolean;
}

export interface LayoutReading {
  readonly direction?: 0 | 1;
  readonly overflow?: number;
  readonly clipped?: number;
}

/** A departure from the app under test, as a surface reports it. Web never reports one. */
export interface Departure {
  /** The package that had the focus when the shopper was found outside the app. */
  readonly package: string;
  /** True when the app's own process was gone: a crash, not a visit elsewhere. */
  readonly crashed: boolean;
}

/** Environment facts a surface can report about the app under test. Web reports none. */
export type Environment = Readonly<Record<string, string>>;

export interface SafetyReading {
  readonly payment: DetectionResult;
  readonly wall: Wall | null;
  readonly departure: Departure | null;
}

/**
 * A press the platform refused because the element at the point is not the one the gate approved (S12). The step ends as
 * `stale`: nothing is retried and no second press is made on the element that is there now.
 */
export class StaleElementError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StaleElementError";
  }
}

/**
 * A choice the surface could not make: the option is not in the list (`element_not_found`), is there twice
 * (`element_ambiguous`), or the element is not a list of choices at all (`guard_failed`). Nothing was chosen.
 */
export class ChoiceError extends Error {
  readonly why: "element_not_found" | "element_ambiguous" | "guard_failed";

  constructor(why: "element_not_found" | "element_ambiguous" | "guard_failed", message: string) {
    super(message);
    this.name = "ChoiceError";
    this.why = why;
  }
}

/** A link inside one item of a list: its full address, its name as the page shows it, and the handle that presses it. */
export interface ItemLink {
  readonly address: string;
  readonly name: string;
  readonly handle: Handle;
}

/** Where something is on a picture of the screen: the centre, as fractions from the left and the top (0 to 1). */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * The run's signals as a surface offers them (spec 008): the recorder, and the two moments of a
 * step's visit. A visit opens when the step starts and lands when the step reached its page, so
 * what the step's own press sends counts for it (research 10).
 */
export interface SurfaceSignals {
  readonly recorder: SignalRecorder;
  openVisit(visit: { scenario: string; step: number; page: string | null }): void;
  landVisit(scenario: string, page: string | null): void;
}

/** The one interface the run logic depends on. Platform code implements it; nothing else acts. */
export interface Surface {
  readonly platform: Platform;
  readonly phaseController: PhaseController;
  readonly scope: Scope;
  /** The run's signals; absent when the surface records none. */
  readonly signals?: SurfaceSignals;

  /** Makes the run's timeouts the surface's own. Called once before the first step. */
  begin(): Promise<void>;
  /** The whole address of the page now shown. Web only: an app's screen has none. */
  address?(): string;
  open(target: string): Promise<"opened" | "refused" | "failed">;
  candidates(mapped: FoundMapElement, options?: CandidatesOptions): Promise<CandidatesResult>;
  facts(handle: Handle): Promise<ElementFacts | null>;
  readLayout(handle: Handle): Promise<LayoutReading | null>;
  press(handle: Handle): Promise<void>;
  /**
   * Chooses the option whose text is `option` (exact after trimming) in a list. Added for the entry steps' `choose`:
   * only the web has a list to choose from. Absent on platforms that have none.
   */
  choose?(handle: Handle, option: string): Promise<void>;
  /**
   * The visible links inside one item of a list, in document order (spec 010, T072). Web only: an app's item has no
   * address to read. Reads only; nothing is pressed.
   */
  itemLinks?(handle: Handle): Promise<readonly ItemLink[]>;
  /**
   * Whether a visible link, button or submit input of the page leads to the checkout, by its words or its address (spec
   * 010, T072). True when it cannot be read, so the press is refused. Reads only.
   */
  checkoutControlVisible?(): Promise<boolean>;
  /**
   * Goes back one page, as the browser does (spec 010, T074). "refused" when there is no earlier page to go back to;
   * "failed" when the browser did not go back. Web only.
   */
  back?(): Promise<"moved" | "refused" | "failed">;
  fill(handle: Handle, text: string): Promise<void>;
  /** Presses Enter in a field: the only key a step sends. Added for the search step's submit. */
  enter(handle: Handle): Promise<void>;
  clear(handle: Handle): Promise<void>;
  leaveField(handle: Handle): Promise<void>;
  rejects(handle: Handle, error: FoundMapElement | undefined): Promise<boolean | null>;
  settle(): Promise<"settled" | "not_settled">;
  /**
   * Whether the list that holds this node has more lines than the screen shows, so that a sum over the lines read
   * would be partial. Android only; the web reads whole pages, so it says no. Null when it cannot be told.
   * `lines` are all the nodes the element was read from (the handle is one of them); a list that clearly ends on the
   * screen is whole without a swipe.
   */
  listIsPartial(handle: Handle, lines?: readonly Handle[]): Promise<boolean | null>;
  checkSafety(): Promise<SafetyReading>;
  photo(handle: Handle | null, saver: ScreenshotSaver): Promise<string | null>;
  /**
   * One plain picture of the screen, with nothing outlined, for the path record: the whole page on the web (the viewport
   * when the page is very tall), the screen on Android. Null when it cannot be taken. It reads only.
   */
  screenPicture(saver: ScreenshotSaver): Promise<string | null>;
  /**
   * Where the handle's element is on the last picture `screenPicture` took (or on the screen, when none was taken). It
   * reads only: nothing is pressed, typed or scrolled. Null when the element has no area or lies outside the picture.
   */
  pressPoint(handle: Handle): Promise<Point | null>;
  /**
   * The cover over the page: one layer (a dialog, a modal, a fixed layer, or another site's frame) that holds at least
   * half of the grid of points over the screen. Null when the page is not covered, and when it cannot be read. Web
   * only; it reads and changes nothing.
   */
  cover?(): Promise<Cover | null>;
  /**
   * The cover over one element: its centre, once in view, is under a layer that is neither it, nor inside it, nor
   * around it. Null when it is not covered, has no box, or cannot be read. The scroll positions are put back.
   */
  coverOf?(handle: Handle): Promise<Cover | null>;
  /**
   * Whether the element is inside the layer that covers the page now, or, with `over`, the layer that covers that
   * element now. False when there is no such cover, and on any failure.
   */
  insideCover?(handle: Handle, over?: Handle): Promise<boolean>;
  /** What the screen holds. `amounts` adds the amounts shown as plain text, for `meyar inspect` (web only). */
  outline(options?: { readonly amounts?: boolean }): Promise<OutlineItem[]>;
  environment(): Promise<Environment | null>;
  close(): Promise<void>;
}
