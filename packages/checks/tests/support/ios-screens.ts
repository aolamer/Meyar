import { readFileSync } from "node:fs";
import path from "node:path";
import {
  CONTENT_SIZES,
  type ContentSize,
  type HelperElement,
  type HelperSnapshot,
  type HelperState,
} from "../../src/ios/types.js";

/**
 * The screen graphs of the iOS fake (`fake-sim.ts`). A folder holds `graph.json`, which names each screen's snapshot
 * and picture files and gives its state, its readings and its transitions, in the shape the helper answers today.
 * The first graphs are hand-written; the recorded ones replace them when the Simulator recordings are saved.
 */

/** The input that moves the app from one screen to another, keyed by the point, the digits or the link. */
export type IosTransition =
  | { readonly on: "tap"; readonly x: number; readonly y: number; readonly to: string }
  | { readonly on: "type"; readonly text: string; readonly to: string }
  | { readonly on: "link"; readonly url: string; readonly to: string };

/** The readings the sink takes on a screen: the text size, the appearance and the languages. */
export interface IosReadings {
  readonly contentSize: ContentSize | "unknown";
  readonly appearance: "light" | "dark" | "unknown";
  readonly languages: readonly string[] | null;
}

export interface IosScreen {
  readonly snapshot: HelperSnapshot;
  /** The picture of the screen as PNG bytes, or `null` when the fake draws a blank one of the screen's size. */
  readonly picture: Uint8Array | null;
  readonly state: HelperState;
  readonly readings: IosReadings;
  readonly transitions: readonly IosTransition[];
}

export interface IosGraph {
  readonly start: string;
  readonly screens: Readonly<Record<string, IosScreen>>;
}

/** The fixture folders, `packages/checks/tests/fixtures/ios/<name>/`. */
export const IOS_FIXTURES = path.join(import.meta.dirname, "..", "fixtures", "ios");

interface GraphFile {
  readonly start: string;
  readonly screens: Readonly<
    Record<
      string,
      {
        readonly snapshot: string;
        readonly picture: string | null;
        readonly state: HelperState;
        readonly readings: IosReadings;
        readonly transitions: readonly IosTransition[];
      }
    >
  >;
}

/** Throws when the graph names a screen it does not hold, or a transition goes to one. The fake relies on this. */
export function checkIosGraph(graph: IosGraph): IosGraph {
  if (graph.screens[graph.start] === undefined) {
    throw new Error(`the start screen "${graph.start}" is not in the graph`);
  }
  for (const [name, screen] of Object.entries(graph.screens)) {
    for (const transition of screen.transitions) {
      if (graph.screens[transition.to] === undefined) {
        throw new Error(
          `screen "${name}" has a transition to the unknown screen "${transition.to}"`,
        );
      }
    }
  }
  return graph;
}

function readSnapshot(file: string): HelperSnapshot {
  const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<HelperSnapshot>;
  if (!Array.isArray(parsed.elements) || typeof parsed.truncated !== "boolean") {
    throw new Error(`${file} is not a helper snapshot (elements and truncated)`);
  }
  return parsed as HelperSnapshot;
}

function checkReadings(screen: string, readings: IosReadings): IosReadings {
  const sizes: readonly string[] = [...CONTENT_SIZES, "unknown"];
  const appearances = ["light", "dark", "unknown"];
  const languages = readings.languages;
  if (!sizes.includes(readings.contentSize)) {
    throw new Error(`screen "${screen}" has a text size the sink does not name`);
  }
  if (!appearances.includes(readings.appearance)) {
    throw new Error(`screen "${screen}" has an appearance the sink does not name`);
  }
  if (languages !== null && !languages.every((language) => typeof language === "string")) {
    throw new Error(`screen "${screen}" has languages that are not strings`);
  }
  return readings;
}

/** Loads `graph.json` and each screen's snapshot and picture from a folder. */
export function loadIosGraph(folder: string): IosGraph {
  const file = JSON.parse(readFileSync(path.join(folder, "graph.json"), "utf8")) as GraphFile;
  const screens: Record<string, IosScreen> = {};
  for (const [name, screen] of Object.entries(file.screens)) {
    screens[name] = {
      snapshot: readSnapshot(path.join(folder, screen.snapshot)),
      picture:
        screen.picture === null
          ? null
          : new Uint8Array(readFileSync(path.join(folder, screen.picture))),
      state: screen.state,
      readings: checkReadings(name, screen.readings),
      transitions: screen.transitions,
    };
  }
  return checkIosGraph({ start: file.start, screens });
}

// ---------------------------------------------------------------------------------------------------------------------
// Hand-written screens: a small tree of elements in points, built in a test instead of a folder of JSON.

/** A frame in points: x, y, width, height. */
export type Box = readonly [number, number, number, number];

/** One element of a hand-written screen. Its children are listed after it, in document order. */
export interface El {
  readonly type: string;
  readonly frame: Box;
  readonly identifier?: string;
  readonly label?: string;
  readonly value?: string | null;
  readonly placeholder?: string | null;
  readonly secure?: boolean;
  readonly focused?: boolean;
  readonly children?: readonly El[];
}

/** The centre of a frame, which is where a tap on the element lands. A test uses frames whose centre is whole. */
export function centreOf(frame: Box): { readonly x: number; readonly y: number } {
  return { x: frame[0] + frame[2] / 2, y: frame[1] + frame[3] / 2 };
}

/** The elements of a tree in the order the helper sends them: depth first, parents before children. */
export function snapshotOf(root: El): HelperSnapshot {
  const elements: HelperElement[] = [];
  const add = (spec: El, depth: number, parent: number | null): void => {
    const order = elements.length;
    const childOrders: number[] = [];
    const [x, y, width, height] = spec.frame;
    elements.push({
      order,
      depth,
      parent,
      children: childOrders,
      type: spec.type,
      identifier: spec.identifier ?? "",
      label: spec.label ?? "",
      value: spec.value ?? null,
      placeholder: spec.placeholder ?? null,
      frame: { x, y, width, height },
      enabled: true,
      selected: false,
      focused: spec.focused ?? false,
      hittable: spec.type === "button",
      secure: spec.secure ?? false,
    });
    for (const child of spec.children ?? []) {
      childOrders.push(elements.length);
      add(child, depth + 1, order);
    }
  };
  add(root, 0, null);
  return { elements, truncated: false };
}

/** A screen of 390 by 844 points at scale 3, in the app's foreground, with no system window and no keyboard. */
export function screenOf(
  root: El,
  options: {
    readonly transitions?: readonly IosTransition[];
    readonly modal?: HelperState["modal"];
    readonly app?: HelperState["app"];
  } = {},
): IosScreen {
  return {
    snapshot: snapshotOf(root),
    picture: null,
    state: {
      app: options.app ?? "foreground",
      modal: options.modal ?? "none",
      keyboardUp: false,
      screen: { width: 390, height: 844, scale: 3 },
    },
    readings: { contentSize: "large", appearance: "light", languages: ["en"] },
    transitions: options.transitions ?? [],
  };
}

/** The application's own root: the whole screen, which every hand-written screen starts from. */
export function appRoot(...children: El[]): El {
  return { type: "application", frame: [0, 0, 390, 844], label: "Meyar Demo", children };
}

/** A graph of hand-written screens, checked the same way a loaded one is. */
export function graphOf(start: string, screens: Record<string, IosScreen>): IosGraph {
  return checkIosGraph({ start, screens });
}
