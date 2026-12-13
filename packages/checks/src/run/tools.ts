import path from "node:path";
import { cleanText } from "../android/outline.js";
import { AndroidSurface } from "../android/session.js";
import { ScreenshotSaver } from "../browser/screenshot.js";
import { createBrowserSession } from "../browser/session.js";
import type { Contact } from "../config/schema.js";
import { EntryActor } from "../entry/act.js";
import type { Cover } from "../entry/cover.js";
import type { EntryPlan } from "../entry/plan.js";
import { callChecks, checkPageElements, type ElementCheck } from "../map/check.js";
import { formatAndroidOutline, formatCoverOutline, formatOutline } from "../map/inspect.js";
import type { MeyarMap } from "../map/schema.js";
import type { LoadedPack } from "../pack/load.js";
import { PRODUCT_NAME } from "../product.js";
import { createSiteScope } from "../safety/scope.js";
import { RunError } from "../scan/errors.js";
import { WebSurface } from "../surface/web.js";
import {
  ANDROID_STEP_LIMIT_MS,
  type AndroidRunOptions,
  androidMapView,
  DEFAULT_ANDROID_MAX_MINUTES,
  openAndroidSurface,
  preflightAndroid,
} from "./android.js";
import { runScenario } from "./runner.js";
import { requireRunnable, type Scenario } from "./scenario.js";

interface ToolOptions {
  readonly storeUrl: string;
  readonly version: string;
  readonly maxMinutes?: number;
  readonly sandbox?: boolean;
  readonly headed?: boolean;
}

function parseStore(storeUrl: string): URL {
  let url: URL;
  try {
    url = new URL(storeUrl);
  } catch {
    throw new RunError("invalid_options", "The store address is not a valid address");
  }
  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username !== "" ||
    url.password !== ""
  ) {
    throw new RunError(
      "invalid_options",
      "The store address must be http:// or https:// without a user name or password",
    );
  }
  return url;
}

/** A web surface over a fresh browser session. The tools here read the page path, so they hold the web type. */
async function openWeb(options: ToolOptions, url: URL): Promise<WebSurface> {
  const session = await createBrowserSession({
    scope: createSiteScope(url.origin),
    startUrl: url.href,
    productName: PRODUCT_NAME,
    productVersion: options.version,
    sandbox: options.sandbox,
    headed: options.headed,
  });
  return new WebSurface(session);
}

export interface InspectOptions extends ToolOptions {
  /** With these, the scenario runs (through the safety layers) and the page it stops on is outlined. */
  readonly journey?: {
    readonly scenario: Scenario;
    readonly pack: LoadedPack;
    readonly map: MeyarMap;
    readonly steps?: number;
  };
  /** The project's entry steps (spec 010): the approved ones may close what covers the page before it is outlined. */
  readonly entry?: EntryPlan;
}

/** The outline text, and whether something still covers the page once it was read. */
export interface InspectReading {
  readonly text: string;
  readonly covered: boolean;
}

/** The deadline a visit gets when the developer gave no time: five minutes, as a run has. */
function deadlineOf(maxMinutes: number | undefined): number {
  return Date.now() + (maxMinutes ?? 5) * 60_000;
}

/**
 * Lets the approved entry steps close what covers the page on its first look, as a run does. The actor presses only
 * what the entry gate allows; a step that does not fit the page is never pressed.
 */
async function clearEntry(
  surface: WebSurface,
  plan: EntryPlan,
  page: string | null,
  deadline: number,
): Promise<void> {
  // Asked first, so that a page that turns out to be the payment locks the phase before an entry step may press.
  await surface.checkSafety();
  const actor = new EntryActor({
    surface,
    steps: plan.steps,
    scenario: null,
    language: plan.language,
    // A visit to read a page gives no consent: the consent words of a project are not read here.
    consentWords: [],
    mayPress: true,
    deadline: () => deadline,
  });
  await actor.clearPage({ page, step: null, firstPage: true });
  if (actor.records.some((record) => record.outcome === "done")) await surface.settle();
}

/** The outline of one page of the store, for building the map. Presses nothing unless an approved entry step fits. */
export async function inspectStore(options: InspectOptions): Promise<InspectReading> {
  // An order step is taken by `meyar orders run` only (spec 010, O-S1): refused before the browser opens.
  const [journey] =
    options.journey === undefined ? [] : requireRunnable([options.journey.scenario]);
  const url = parseStore(options.storeUrl);
  const surface = await openWeb(options, url);
  const deadline = deadlineOf(options.maxMinutes);
  try {
    if (options.journey === undefined || journey === undefined) {
      if ((await surface.open(url.href)) !== "opened") {
        throw new RunError(
          "store_unreachable",
          `The store page could not be opened: ${url.origin}`,
        );
      }
      if (options.entry !== undefined && options.entry.steps.length > 0) {
        // Only the store's own first page is known by its address: a step for another page waits for a journey.
        await clearEntry(surface, options.entry, url.pathname === "/" ? "home" : null, deadline);
      }
    } else {
      await runScenario({
        surface,
        scenario: journey,
        pack: options.journey.pack,
        map: options.journey.map,
        needsByPage: new Map(),
        storeUrl: url,
        deadline,
        maxSteps: options.journey.steps,
        ...(options.entry === undefined ? {} : { entry: options.entry }),
      });
    }
    await surface.checkSafety();
    const covered = (await surface.cover()) !== null;
    const items = await surface.outline({ amounts: true });
    return { text: formatOutline(items, surface.currentPath()), covered };
  } finally {
    await surface.close();
  }
}

/** How long `inspect --cover` waits for something to cover the page, and how often it looks. */
const COVER_WAIT_MS = 3_000;
const COVER_POLL_MS = 100;

/** The cover the page shows now, or null when none appears within the wait. Reads only. */
async function waitForCover(surface: WebSurface): Promise<Cover | null> {
  const end = Date.now() + COVER_WAIT_MS;
  for (;;) {
    const cover = await surface.cover();
    if (cover !== null || Date.now() >= end) return cover;
    await new Promise((resolve) => setTimeout(resolve, COVER_POLL_MS));
  }
}

/**
 * The outline of only what covers the page (`inspect --cover`): the controls and texts inside the cover, under the same
 * first lines as every outline. It presses nothing, approved entry steps included: it exists to show the cover.
 */
export async function inspectCover(options: ToolOptions): Promise<string> {
  const url = parseStore(options.storeUrl);
  const surface = await openWeb(options, url);
  try {
    if ((await surface.open(url.href)) !== "opened") {
      throw new RunError("store_unreachable", `The store page could not be opened: ${url.origin}`);
    }
    await surface.checkSafety();
    const cover = await waitForCover(surface);
    // Another site's frame has no text Meyar can read: nothing inside it is outlined.
    const items = cover === null || cover.kind === "frame" ? [] : await surface.outlineInside();
    return formatCoverOutline(items, surface.currentPath(), cover);
  } finally {
    await surface.close();
  }
}

export interface MapCheckOptions extends ToolOptions {
  readonly pack: LoadedPack;
  readonly map: MeyarMap;
  readonly scenarios: readonly Scenario[];
  readonly outDir: string;
  /** The project's entry steps (spec 010): approved ones may close a cover on the pages the journeys reach. */
  readonly entry?: EntryPlan;
}

/** Walks the scenarios and checks every mapped element on the pages reached, with an outlined photo of each. */
export async function checkMap(options: MapCheckOptions): Promise<ElementCheck[]> {
  const scenarios = requireRunnable(options.scenarios);
  const url = parseStore(options.storeUrl);
  const saver = new ScreenshotSaver(path.resolve(options.outDir));
  const checks: ElementCheck[] = [];
  // One time cap for the whole check, not one for each scenario.
  const deadline = deadlineOf(options.maxMinutes);
  for (const scenario of scenarios) {
    const surface = await openWeb(options, url);
    try {
      await runScenario({
        surface,
        scenario,
        pack: options.pack,
        map: options.map,
        needsByPage: new Map(),
        storeUrl: url,
        deadline,
        ...(options.entry === undefined ? {} : { entry: options.entry }),
        afterPage: async (page) => {
          const seen = new Set(checks.map((check) => check.element));
          const found = await checkPageElements(surface, page, options.map, options.pack, saver);
          checks.push(...found.filter((check) => !seen.has(check.element)));
        },
      });
    } finally {
      await surface.close();
    }
  }
  addNotReached(checks, options.map);
  checks.push(...callChecks(options.map));
  return checks;
}

/** Every mapped element no scenario reached is listed, so a map entry is never silently unchecked. */
function addNotReached(checks: ElementCheck[], map: MeyarMap): void {
  const seen = new Set(checks.map((check) => check.element));
  for (const [element, mapped] of Object.entries(map.elements)) {
    if (!seen.has(element)) {
      checks.push({
        element,
        page: mapped.page,
        status: "not_reached",
        why: null,
        value: null,
        screenshot: null,
      });
    }
  }
}

export interface AndroidInspectOptions {
  readonly android: AndroidRunOptions;
  readonly map: MeyarMap;
  /** A slot of the map's Android part, or a deep link, to open first; the screen now in front when absent. */
  readonly open?: string | null;
}

/** The deep link a `--open` value stands for: the value itself when it is a link, else the map's Android slot of that name. */
function openTargetOf(value: string, map: MeyarMap): string {
  if (value.includes("://")) return value;
  const slot = map.android?.slots?.[value];
  if (slot === undefined) {
    throw new RunError(
      "invalid_options",
      "--open takes a slot of the android part of the map, or a deep link such as yourapp://home.",
    );
  }
  return slot;
}

/** What to say under an empty outline: a screen that kept changing or could not be read is not an empty screen. */
export function emptyOutlineNote(read: { items: readonly unknown[]; state: string }): string {
  if (read.items.length > 0) return "";
  if (read.state === "not_settled") {
    return "(the screen did not settle: it kept changing while it was read, which a screen that is still drawing does; run inspect again in a moment, or give --open)\n";
  }
  if (read.state === "unreadable") {
    return "(the screen could not be read this time; run inspect again in a moment)\n";
  }
  return "(no element of the app is on the screen: start the app, or give --open)\n";
}

/** What to say about a screen with a part that kept changing: a map entry must not point at it. */
export function movingNote(moving: number): string {
  if (moving === 0) return "";
  return `(${moving} nodes of the screen kept changing while it was read, a banner that turns over or a ticker; the rest held still. The elements marked "kept changing" are on that part or show its words: do not point a map entry at one of them, a run reads nothing from them)\n`;
}

/**
 * The outline of the screen of the app, for building the Android map. It presses and types nothing, and it does not
 * stop the app: without `--open` it reads the screen the emulator shows now.
 */
export async function inspectAndroid(options: AndroidInspectOptions): Promise<string> {
  const preflight = await preflightAndroid(options.android);
  const surface = new AndroidSurface({
    adb: preflight.adb,
    app: preflight.app.id,
    restartLink: null,
  });
  try {
    let screen = "current";
    if (options.open !== undefined && options.open !== null) {
      const opened = await surface.open(openTargetOf(options.open, options.map));
      if (opened !== "opened") {
        throw new RunError("invalid_options", "The screen could not be opened with that link.");
      }
      screen = cleanText(options.open);
    }
    const read = await surface.outlineRead();
    return `${formatAndroidOutline(read.items, screen, preflight.app.id)}${emptyOutlineNote(read)}${movingNote(read.moving)}`;
  } finally {
    await surface.close();
  }
}

export interface AndroidMapCheckOptions {
  readonly android: AndroidRunOptions;
  readonly pack: LoadedPack;
  readonly map: MeyarMap;
  readonly scenarios: readonly Scenario[];
  readonly outDir: string;
  readonly maxMinutes?: number;
  /** The project's own test contact details: without them a `fill_contact` step is not run and its pages are not reached. */
  readonly contact?: Contact | null;
}

/** The Android map check: the approved journeys walk, every mapped element on a page reached is photographed outlined. */
export async function checkAndroidMap(options: AndroidMapCheckOptions): Promise<ElementCheck[]> {
  const scenarios = requireRunnable(options.scenarios);
  const preflight = await preflightAndroid(options.android);
  const map = androidMapView(options.map);
  const saver = new ScreenshotSaver(path.resolve(options.outDir));
  const checks: ElementCheck[] = [];
  const deadline = Date.now() + (options.maxMinutes ?? DEFAULT_ANDROID_MAX_MINUTES) * 60_000;
  const storeUrl = new URL(`android-app://${preflight.app.id}`);
  for (const scenario of scenarios) {
    const surface = await openAndroidSurface(preflight, {
      restartLink: options.android.restartLink ?? null,
    });
    try {
      await runScenario({
        surface,
        scenario,
        pack: options.pack,
        map,
        needsByPage: new Map(),
        storeUrl,
        deadline,
        stepLimitMs: ANDROID_STEP_LIMIT_MS,
        contact: options.contact ?? null,
        afterPage: async (page) => {
          const seen = new Set(checks.map((check) => check.element));
          const found = await checkPageElements(surface, page, map, options.pack, saver);
          checks.push(...found.filter((check) => !seen.has(check.element)));
        },
      });
    } finally {
      await surface.close();
    }
  }
  addNotReached(checks, map);
  return checks;
}
