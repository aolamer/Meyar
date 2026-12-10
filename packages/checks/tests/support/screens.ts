import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * A screen graph for the fake device: what each screen looks like (its dump), what the window manager shows as its
 * focus, which text fields the fake rewrites, and how many dumps differ before the screen settles. Transitions say
 * how an input moves from one screen to another. See `specs/003-android-app-testing/` and the fake in `fake-adb.ts`.
 */

export interface ScreenSpec {
  /** The XML of the screen's dump, read from its `*.xml` file. */
  readonly xml: string;
  /** `app` (the graph's own app) or the package that holds the focus on this screen. */
  readonly windows: string;
  /** Resource-ids of the text fields whose text and focused flag the fake rewrites. */
  readonly fields: readonly string[];
  /** The first N dumps after arriving differ (an extra node), then the screen settles. */
  readonly unstableDumps: number;
  /**
   * What differs between those dumps: `part` is one extra node (a banner that turns over, the rest of the screen holds
   * still); `all` is every node (a screen that is still drawing).
   */
  readonly churn: "part" | "all";
}

/** A test on the typed value of a field. `negate` inverts the match. */
export interface Condition {
  readonly field: string;
  readonly matches: string;
  readonly negate?: boolean;
}

/** What makes a transition happen. */
export type Trigger =
  | { readonly link: string }
  | { readonly tapId: string }
  | { readonly tapText: string }
  | { readonly tab: true }
  | { readonly back: true }
  | { readonly swipe: true }
  | { readonly digits: true };

export interface Transition {
  /** A screen name, or `*` for any screen. */
  readonly from: string;
  readonly on: Trigger;
  readonly if?: Condition;
  readonly to?: string;
  /** The app dies: no process, the launcher has the focus. */
  readonly crash?: boolean;
}

export interface Graph {
  readonly app: string;
  readonly start: string;
  readonly display: { readonly width: number; readonly height: number };
  readonly screens: Readonly<Record<string, ScreenSpec>>;
  readonly transitions: readonly Transition[];
  /** Whether the app has a process when the device starts. */
  readonly processRunning: boolean;
}

/** The shape of `graph.json`: screens name their XML file. */
interface GraphFile {
  readonly app: string;
  readonly start: string;
  readonly display: { readonly width: number; readonly height: number };
  readonly screens: Readonly<
    Record<
      string,
      {
        readonly xml: string;
        readonly windows?: string;
        readonly fields?: readonly string[];
        readonly unstableDumps?: number;
        readonly churn?: "part" | "all";
      }
    >
  >;
  readonly transitions: readonly Transition[];
  readonly processRunning?: boolean;
}

/** Throws when the graph names a screen it does not hold. The fake relies on this. */
export function checkGraph(graph: Graph): Graph {
  if (graph.screens[graph.start] === undefined) {
    throw new Error(`the start screen "${graph.start}" is not in the graph`);
  }
  for (const transition of graph.transitions) {
    if (transition.from !== "*" && graph.screens[transition.from] === undefined) {
      throw new Error(`a transition starts from the unknown screen "${transition.from}"`);
    }
    if (transition.to !== undefined && graph.screens[transition.to] === undefined) {
      throw new Error(`a transition goes to the unknown screen "${transition.to}"`);
    }
  }
  return graph;
}

/** Loads `graph.json` and the XML of each screen from a folder. */
export function loadGraph(folder: string): Graph {
  const file = JSON.parse(readFileSync(path.join(folder, "graph.json"), "utf8")) as GraphFile;
  const screens: Record<string, ScreenSpec> = {};
  for (const [name, screen] of Object.entries(file.screens)) {
    screens[name] = {
      xml: readFileSync(path.join(folder, screen.xml), "utf8").trim(),
      windows: screen.windows ?? "app",
      fields: screen.fields ?? [],
      unstableDumps: screen.unstableDumps ?? 0,
      churn: screen.churn ?? "part",
    };
  }
  return checkGraph({
    app: file.app,
    start: file.start,
    display: file.display,
    screens,
    transitions: file.transitions,
    processRunning: file.processRunning ?? true,
  });
}
