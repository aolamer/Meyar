import type { ScreenshotSaver } from "../browser/screenshot.js";
import type { OutlineItem } from "../map/inspect.js";
import type { AndroidFind, Find, MapElement } from "../map/schema.js";
import type { Wall } from "../run/walls.js";
import type { ElementFacts } from "../safety/gate.js";
import type { DetectionResult } from "../safety/payment-detect.js";
import type { PhaseController } from "../safety/phases.js";

/** The platform a run drives. Only `web` exists until the Android surface is built. */
export type Platform = "web" | "android";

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

/** Where something is on a picture of the screen: the centre, as fractions from the left and the top (0 to 1). */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** The one interface the run logic depends on. Platform code implements it; nothing else acts. */
export interface Surface {
  readonly platform: Platform;
  readonly phaseController: PhaseController;
  readonly scope: Scope;

  /** Makes the run's timeouts the surface's own. Called once before the first step. */
  begin(): Promise<void>;
  open(target: string): Promise<"opened" | "refused" | "failed">;
  candidates(mapped: FoundMapElement): Promise<CandidatesResult>;
  facts(handle: Handle): Promise<ElementFacts | null>;
  readLayout(handle: Handle): Promise<LayoutReading | null>;
  press(handle: Handle): Promise<void>;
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
  outline(): Promise<OutlineItem[]>;
  environment(): Promise<Environment | null>;
  close(): Promise<void>;
}
