import fs from "node:fs";
import path from "node:path";
import { ScreenshotSaver } from "../browser/screenshot.js";
import { createBrowserSession } from "../browser/session.js";
import type { ConfigFile } from "../config/schema.js";
import type { Cover } from "../entry/cover.js";
import type { EntryStep } from "../entry/load.js";
import type { EntryPlan } from "../entry/plan.js";
import type { OutlineItem } from "../map/inspect.js";
import { UNTRUSTED_NOTICE } from "../map/inspect.js";
import { loadMap } from "../map/load.js";
import type { MeyarMap } from "../map/schema.js";
import type { LoadedPack } from "../pack/load.js";
import { PRODUCT_NAME } from "../product.js";
import { groupOf, type Profile } from "../profile.js";
import {
  COVER_RECORDS_MAX,
  type ElementResult,
  ENTRY_RECORDS_MAX,
  type Exploration,
  type ExplorePreferences,
  parseExplorationFile,
} from "../report/explore-file.js";
import { writeFileAtomic } from "../report/files.js";
import { elementsOfStep } from "../run/choice.js";
import { PathRecorder } from "../run/path.js";
import { loadScenarios } from "../run/scenario.js";
import type { ElementFacts } from "../safety/gate.js";
import type { PhaseController } from "../safety/phases.js";
import { createSiteScope } from "../safety/scope.js";
import { RunError } from "../scan/errors.js";
import { type TrackingSeenFile, TrackingSeenFileSchema } from "../signals/propose.js";
import { SignalRecorder, type VisitRecord } from "../signals/recorder.js";
import { WebSignals } from "../signals/web.js";
import type {
  CandidatesOptions,
  CandidatesResult,
  Environment,
  FoundMapElement,
  Handle,
  LayoutReading,
  Point,
  SafetyReading,
  Scope,
  SurfaceSignals,
} from "../surface/surface.js";
import { type ExplorePageRead, WebSurface } from "../surface/web.js";
import { normalise } from "./addresses.js";
import {
  type ExploreSurface,
  elementResults,
  kindsNotReached,
  type Looked,
  lookAround,
} from "./look.js";
import { packGroups } from "./preferences.js";
import {
  compareWithMap,
  journeyFeeds,
  proposeJourneys,
  proposeMap,
  stepPageOf,
} from "./propose.js";
import { writeExploration } from "./report.js";
import { loadRobots, robotsAllows } from "./robots.js";
import { proposeSlots } from "./slots.js";
import { NO_PRESSES, type Walked, walkApproved } from "./walk.js";

/** The proposed map is always written beside the accepted map, under this name. */
export const PROPOSED_MAP_FILE = "meyar.map.proposed.json";
/** The pause between two page loads from the command line (FR-004). Tests set zero through MainDeps. */
export const EXPLORE_PAUSE_MS = 1000;
/** The scenario name of the look pass, as the path record names it; its visits are named by it too. */
const LOOK_SCENARIO = "explore";
/**
 * The seen file of an exploration (contracts/cli.md): the tracking events of both passes, as names,
 * beside explore.json. `meyar tracking propose` reads it (spec 008, T038).
 */
export const TRACKING_SEEN_FILE = "tracking-seen.json";

export interface ExploreOptions {
  readonly url: string;
  readonly version: string;
  readonly pack: LoadedPack;
  readonly profile: Profile;
  readonly config: ConfigFile | null;
  readonly preferences: ExplorePreferences;
  /** The accepted map the proposal is compared with; it need not exist. */
  readonly mapFile: string;
  /** The journeys file: its ids are not proposed again. It need not exist. */
  readonly scenariosFile: string;
  readonly outDir: string;
  readonly proposalFile: string;
  readonly sandbox: boolean;
  readonly headed: boolean;
  readonly pauseMs: number;
  /** The date the proposed journeys are written with (YYYY-MM-DD). */
  readonly today: string;
  readonly now?: () => number;
  /**
   * The project's entry steps (spec 010, T050). Absent means no plan: no cover is looked for and nothing acts.
   */
  readonly entrySteps?: readonly EntryStep[];
}

/** What an exploration wrote, for the terminal summary. */
export interface ExploreOutcome {
  readonly code: 0 | 2;
  readonly exploration: Exploration;
  readonly seconds: number;
  /** The files written; the map and journeys are null when nothing was proposed. */
  readonly files: {
    readonly map: string | null;
    readonly journeys: string | null;
    readonly report: string;
    /** The accepted map the proposal is accepted into, as the developer named it; for the summary only. */
    readonly accepted?: string;
  };
}

/**
 * The elements a developer's interests and cart answer leave out, and why (research 10 and 11). When the interests are
 * narrower than the pack's groups, an element is looked for when a rule of an interest reads it, or when it sits on a
 * page that a journey feeding an interest walks.
 */
export function notLookedFor(
  pack: LoadedPack,
  preferences: ExplorePreferences,
  hintPage: (id: string) => string | undefined,
): Map<string, "interest" | "cart_not_allowed"> {
  const left = new Map<string, "interest" | "cart_not_allowed">();
  const interests = new Set(preferences.interests.value);
  const fed = new Set<string>();
  for (const rule of pack.rules) {
    if (!interests.has(groupOf(rule.id))) continue;
    for (const need of rule.needs) fed.add(need.element);
    fed.add(rule.measure.element);
  }
  const walked = new Set<string>();
  for (const template of pack.templates) {
    if (![...journeyFeeds(template, pack)].some((group) => interests.has(group))) continue;
    for (const step of template.steps) {
      const page = stepPageOf(step);
      if (page !== null) walked.add(page);
      // A journey is proposed whole, so what its steps press or read is looked for too.
      for (const id of elementsOfStep(step)) fed.add(id);
    }
  }
  // Interests that cover every group of the pack narrow nothing: every element is looked for.
  const narrowed = packGroups(pack).some((group) => !interests.has(group));
  for (const id of pack.elements.keys()) {
    const page = hintPage(id) ?? "";
    if (preferences.cart.value === "no" && (page === "cart" || page.startsWith("checkout"))) {
      left.set(id, "cart_not_allowed");
    } else if (narrowed && !fed.has(id) && !walked.has(page)) {
      left.set(id, "interest");
    }
  }
  return left;
}

/** The language of the slots: that of the pack's language-specific journeys, else the profile's first (research 7). */
function journeysLanguage(pack: LoadedPack, profile: Profile): string {
  for (const template of pack.templates) {
    const first = template.appliesTo.languages?.[0];
    if (first !== undefined) return first;
  }
  return profile.languages[0] ?? "ar";
}

function existingJourneys(file: string): Set<string> {
  if (!fs.existsSync(file)) return new Set();
  return new Set(loadScenarios(file).map((scenario) => scenario.id));
}

function mapOrNull(file: string): MeyarMap | null {
  return fs.existsSync(file) ? loadMap(file) : null;
}

/**
 * The explorer's web surface with the look pass's recording visits (research 19): every page the
 * pass opens opens a visit and lands it on the document the page shows, so the tracking requests of
 * that page are recorded as its events. It changes nothing else the explorer does: every call is
 * the web surface's own.
 */
class RecordingSurface implements ExploreSurface {
  readonly platform = "web" as const;
  readonly phaseController: PhaseController;
  readonly scope: Scope;
  readonly signals?: SurfaceSignals;
  readonly #base: WebSurface;
  /** The pages opened, by visit step and the path of the address each landed on. */
  readonly #opened: { readonly step: number; readonly path: string }[] = [];
  #nextStep = 0;

  constructor(base: WebSurface) {
    this.#base = base;
    this.phaseController = base.phaseController;
    this.scope = base.scope;
    this.signals = base.signals;
  }

  get openedPages(): readonly { readonly step: number; readonly path: string }[] {
    return this.#opened;
  }

  async open(target: string): Promise<"opened" | "refused" | "failed"> {
    this.#nextStep += 1;
    const step = this.#nextStep;
    this.signals?.openVisit({ scenario: LOOK_SCENARIO, step, page: null });
    const result = await this.#base.open(target);
    if (result === "opened") {
      this.signals?.landVisit(LOOK_SCENARIO, null);
      this.#opened.push({ step, path: this.#base.currentPath() });
    }
    return result;
  }

  async begin(): Promise<void> {
    return this.#base.begin();
  }

  async candidates(
    mapped: FoundMapElement,
    _options?: CandidatesOptions,
  ): Promise<CandidatesResult> {
    return this.#base.candidates(mapped);
  }

  async facts(handle: Handle): Promise<ElementFacts | null> {
    return this.#base.facts(handle);
  }

  async readLayout(handle: Handle): Promise<LayoutReading | null> {
    return this.#base.readLayout(handle);
  }

  async press(handle: Handle): Promise<void> {
    return this.#base.press(handle);
  }

  async fill(handle: Handle, text: string): Promise<void> {
    return this.#base.fill(handle, text);
  }

  async enter(handle: Handle): Promise<void> {
    return this.#base.enter(handle);
  }

  async clear(handle: Handle): Promise<void> {
    return this.#base.clear(handle);
  }

  async leaveField(handle: Handle): Promise<void> {
    return this.#base.leaveField(handle);
  }

  async rejects(handle: Handle, error: FoundMapElement | undefined): Promise<boolean | null> {
    return this.#base.rejects(handle, error);
  }

  async settle(): Promise<"settled" | "not_settled"> {
    return this.#base.settle();
  }

  async listIsPartial(handle: Handle, lines?: readonly Handle[]): Promise<boolean | null> {
    return this.#base.listIsPartial(handle, lines);
  }

  async checkSafety(): Promise<SafetyReading> {
    return this.#base.checkSafety();
  }

  async photo(handle: Handle | null, saver: ScreenshotSaver): Promise<string | null> {
    return this.#base.photo(handle, saver);
  }

  // The cover reads and the choice of an option are the web surface's own: an entry step needs them to act (spec 010).
  async cover(): Promise<Cover | null> {
    return this.#base.cover();
  }

  async coverOf(handle: Handle): Promise<Cover | null> {
    return this.#base.coverOf(handle);
  }

  async insideCover(handle: Handle, over?: Handle): Promise<boolean> {
    return this.#base.insideCover(handle, over);
  }

  async choose(handle: Handle, option: string): Promise<void> {
    return this.#base.choose(handle, option);
  }

  async screenPicture(saver: ScreenshotSaver): Promise<string | null> {
    return this.#base.screenPicture(saver);
  }

  async pressPoint(handle: Handle): Promise<Point | null> {
    return this.#base.pressPoint(handle);
  }

  async outline(): Promise<OutlineItem[]> {
    return this.#base.outline();
  }

  async environment(): Promise<Environment | null> {
    return this.#base.environment();
  }

  async readForExplore(): Promise<ExplorePageRead> {
    return this.#base.readForExplore();
  }

  async close(): Promise<void> {
    return this.#base.close();
  }
}

/** One event of tracking-seen.json: the platform, the endpoint, the name and the parameter names. */
function seenEventsOf(visit: VisitRecord): TrackingSeenFile["steps"][number]["events"] {
  return visit.tracking.map((event) => ({
    platform: event.platform,
    endpoint: event.endpoint,
    name: event.name,
    paramNames: [...Object.keys(event.params), ...event.otherNames],
    identifying: [...event.identifying],
  }));
}

/**
 * The seen file of an exploration (T038, research 19): one entry per page the look pass opened and
 * per visit the walks opened, with the tracking events recorded in it. Names only, never a value
 * (FR-026): with no plan every parameter is kept as a name. The look pass has no page names, so its
 * page and kind are the page kind the explorer gave the page and a proposal names that page; a walk
 * visit's page is the step's page, and its kind the step's verb. The look pass's visit is the one
 * that landed on the page's address; a visit with no step record (an open that never produced a
 * page) is left out.
 */
function trackingSeenOf(
  recorder: SignalRecorder,
  opened: readonly { readonly step: number; readonly path: string }[],
  looked: Looked,
  walked: Walked | null,
): TrackingSeenFile {
  const visits = recorder.visits();
  const steps: TrackingSeenFile["steps"] = [];
  const unclaimed = [...opened];
  for (const [index, page] of looked.pages.entries()) {
    let path: string;
    try {
      path = new URL(page.address).pathname;
    } catch {
      path = page.address;
    }
    const at = unclaimed.findIndex((entry) => entry.path === path);
    const logged = at < 0 ? undefined : (unclaimed.splice(at, 1)[0] as (typeof unclaimed)[number]);
    const visit =
      logged === undefined
        ? undefined
        : visits.find(
            (candidate) => candidate.scenario === LOOK_SCENARIO && candidate.step === logged.step,
          );
    steps.push({
      scenario: LOOK_SCENARIO,
      step: index,
      page: page.kind,
      kind: page.kind,
      events: visit === undefined ? [] : seenEventsOf(visit),
    });
  }
  for (const walk of walked?.walks ?? []) {
    // JourneyWalk keeps each step as the run's StepRecord; its shape is not re-checked here.
    const records = walk.steps as readonly { readonly index: number; readonly verb: string }[];
    for (const visit of visits) {
      if (visit.scenario !== walk.journey) continue;
      const verb = records.find((record) => record.index === visit.step)?.verb;
      if (verb === undefined) continue;
      steps.push({
        scenario: walk.journey,
        step: visit.step,
        page: visit.page,
        kind: verb,
        events: seenEventsOf(visit),
      });
    }
  }
  return { steps };
}

/**
 * One exploration of a web store (story 1): reads the robots file, looks around with plain page loads, and writes the
 * proposed map, the proposed journeys and the report. It never presses, types or chooses on the store. Exit 2 when
 * nothing could be proposed: the first page failed (nothing is written) or showed a wall (the report alone is written).
 */
export async function runExplore(options: ExploreOptions): Promise<ExploreOutcome> {
  const now = options.now ?? Date.now;
  const started = new Date(now());
  const hints = options.pack.exploreHints;
  if (hints === null || hints === undefined) {
    throw new RunError(
      "invalid_options",
      "The rule pack has no explore.yaml, so it cannot be explored with. Give a pack that has one.",
    );
  }
  const url = new URL(options.url);
  const start = normalise(url.href);
  const scope = createSiteScope(url.origin);
  const deadline = started.getTime() + options.preferences.max_minutes.value * 60_000;
  const map = mapOrNull(options.mapFile);

  const robots = await loadRobots(url.origin, {
    scope,
    userAgent: `${PRODUCT_NAME}/${options.version}`,
    deadline,
  });
  const leftOut = notLookedFor(
    options.pack,
    options.preferences,
    (id) => hints.elements.get(id)?.page,
  );
  const lookFor = new Set([...options.pack.elements.keys()].filter((id) => !leftOut.has(id)));

  fs.mkdirSync(options.outDir, { recursive: true });
  const recorder = new PathRecorder("web", started.toISOString());
  const screenSaver = new ScreenshotSaver(options.outDir, "screen");
  const photoSaver = new ScreenshotSaver(options.outDir, "screenshot");
  // The explorer records the store's tracking requests, always refusing them (research 19): the
  // pack's endpoints, with the project's own as a run gets them, and `send` off whatever the
  // profile says. No plan is explored with, so only parameter names are kept.
  const signalRecorder = new SignalRecorder({
    identifying: options.pack.tracking?.identifying ?? [],
    plannedParams: () => [],
    send: false,
  });
  let sessions = 0;
  const signalsFor = (): WebSignals =>
    new WebSignals({
      recorder: signalRecorder,
      scope,
      storeHost: url.host,
      planEndpoints: [],
      packEndpoints: options.pack.tracking?.endpoints ?? [],
      send: false,
      now: () => Date.now() - started.getTime(),
      documentPrefix: `s${++sessions}-`,
    });
  const session = await createBrowserSession({
    scope,
    startUrl: start,
    productName: PRODUCT_NAME,
    productVersion: options.version,
    sandbox: options.sandbox,
    headed: options.headed,
    signals: signalsFor(),
  });
  const surface = new RecordingSurface(new WebSurface(session));
  const entry: EntryPlan | undefined =
    options.entrySteps === undefined
      ? undefined
      : {
          steps: options.entrySteps,
          language: options.profile.languages[0] ?? null,
          // A picture that cannot be taken gives null and changes nothing.
          photo: () => surface.photo(null, photoSaver).catch(() => null),
        };
  let looked: Looked;
  try {
    looked = await lookAround({
      surface,
      pack: options.pack,
      hints,
      start,
      scope,
      robotsAllows: (pathAndQuery) => robotsAllows(robots.rules, pathAndQuery),
      pages: options.preferences.pages.value,
      perKind: options.preferences.per_kind.value,
      first: options.preferences.first.value,
      never: options.preferences.never.value,
      languages: options.preferences.languages.value,
      lookFor,
      deadline,
      pauseMs: options.pauseMs,
      screenSaver,
      photoSaver,
      recorder,
      evidenceDir: options.outDir,
      now,
      ...(entry === undefined ? {} : { entry }),
    });
  } finally {
    await surface.close();
  }
  if (looked.firstPage === "failed") {
    throw new RunError("store_unreachable", `The store page could not be opened: ${url.origin}`);
  }

  const proposing = looked.firstPage === "opened";

  // The second pass (story 3): the approved journeys, each walked once, after looking around.
  const journeysOnFile = fs.existsSync(options.scenariosFile)
    ? loadScenarios(options.scenariosFile, "web")
    : [];
  let candidateCount = looked.candidateCount;
  const walked =
    proposing && journeysOnFile.length > 0
      ? await walkApproved({
          open: async () =>
            new WebSurface(
              await createBrowserSession({
                scope,
                startUrl: start,
                productName: PRODUCT_NAME,
                productVersion: options.version,
                sandbox: options.sandbox,
                headed: options.headed,
                signals: signalsFor(),
              }),
            ),
          scenarios: journeysOnFile,
          pack: options.pack,
          hints,
          map: map ?? { version: 1, elements: {} },
          cartAllowed: options.preferences.cart.value === "yes",
          contact: options.config?.contact ?? null,
          storeUrl: url,
          deadline,
          lookFor,
          states: looked.states,
          firstPage: looked.pages.length + 1,
          nextId: () => {
            candidateCount += 1;
            return `c${candidateCount}`;
          },
          screenSaver,
          photoSaver,
          recorder,
          evidenceDir: options.outDir,
          ...(entry === undefined ? {} : { entry }),
        })
      : null;

  const results: ElementResult[] = elementResults(
    options.pack,
    hints,
    looked,
    lookFor,
    (id) => leftOut.get(id) ?? "interest",
    walked?.reached ?? new Set(),
  );
  const slotsFound = proposing
    ? proposeSlots(looked.forSlots, {
        journeysLanguage: journeysLanguage(options.pack, options.profile),
        stopWords: hints.stopWords,
      })
    : { slots: {}, findings: [], notes: [] };
  const store = url.href.slice(0, 300);
  const proposal = proposeMap(results, slotsFound.slots, store);
  const marks = compareWithMap(proposal, map);
  const compared = results.map((result) => {
    const mark = marks.get(result.element);
    return mark === undefined ? result : { ...result, compared: mark };
  });
  const journeys = proposing
    ? proposeJourneys({
        pack: options.pack,
        profile: options.profile,
        slots: slotsFound.slots,
        interests: options.preferences.interests.value,
        existing: existingJourneys(options.scenariosFile),
        date: options.today,
        contact: options.config?.contact !== undefined,
      })
    : { text: "", proposed: [], notProposed: [] };

  const entryRecords = [...looked.entry, ...(walked?.entry ?? [])];
  const coverRecords = [...looked.covers, ...(walked?.covers ?? [])];
  const exploration: Exploration = parseExplorationFile(
    JSON.stringify({
      version: 1,
      notice: UNTRUSTED_NOTICE,
      meyar: { version: options.version.slice(0, 64) },
      started: started.toISOString(),
      finished: new Date(now()).toISOString(),
      store,
      platform: "web",
      mode: options.profile.mode,
      stage: options.profile.stage,
      pack: { id: options.pack.id, version: options.pack.version },
      preferences: options.preferences,
      pages: [...looked.pages, ...(walked?.pages ?? [])],
      skipped: looked.skipped,
      walks: walked?.walks ?? [],
      presses: walked?.presses ?? NO_PRESSES,
      elements: compared,
      slots: slotsFound.slots,
      journeys: { proposed: journeys.proposed, not_proposed: journeys.notProposed },
      findings: [
        ...looked.findings,
        ...slotsFound.findings.map((finding) => ({
          kind: finding.kind,
          page: finding.page,
          text: "",
        })),
      ],
      stopped_by:
        looked.stoppedBy === "done" && walked?.timedOut === true ? "time_cap" : looked.stoppedBy,
      kinds_not_reached: kindsNotReached([...looked.pages, ...(walked?.pages ?? [])], hints),
      // Absent when there are none (spec 010, T050): the look pass's, then the walks'.
      ...(entryRecords.length === 0 ? {} : { entry: entryRecords.slice(0, ENTRY_RECORDS_MAX) }),
      ...(coverRecords.length === 0 ? {} : { covers: coverRecords.slice(0, COVER_RECORDS_MAX) }),
    } satisfies Exploration),
  );

  await writeExploration(options.outDir, exploration, {
    screens: new Map(),
    photos: new Map(),
    path: recorder.toRecord(),
  });
  // The events of both passes, as names, for `tracking propose` (T038). Written whenever the
  // exploration folder is, also when nothing was proposed.
  await writeFileAtomic(
    path.join(options.outDir, TRACKING_SEEN_FILE),
    `${JSON.stringify(
      TrackingSeenFileSchema.parse(
        trackingSeenOf(signalRecorder, surface.openedPages, looked, walked),
      ),
      null,
      2,
    )}\n`,
  );
  const report = path.join(options.outDir, "explore.html");
  if (!proposing) {
    return {
      code: 2,
      exploration,
      seconds: Math.round((now() - started.getTime()) / 1000),
      files: { map: null, journeys: null, report },
    };
  }
  const mapFile = path.join(path.dirname(options.mapFile), PROPOSED_MAP_FILE);
  await writeFileAtomic(mapFile, `${JSON.stringify(proposal, null, 2)}\n`);
  await writeFileAtomic(options.proposalFile, journeys.text);
  return {
    code: 0,
    exploration,
    seconds: Math.round((now() - started.getTime()) / 1000),
    files: { map: mapFile, journeys: options.proposalFile, report },
  };
}
