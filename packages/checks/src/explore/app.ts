import fs from "node:fs";
import path from "node:path";
import { AndroidSurface } from "../android/session.js";
import { REFUSED_SCHEMES } from "../android/types.js";
import { parseAmount } from "../checks/amounts.js";
import type { ConfigFile, Contact } from "../config/schema.js";
import { untilInFront } from "../ios/guard.js";
import { type OutlineItem, UNTRUSTED_NOTICE } from "../map/inspect.js";
import { loadMap } from "../map/load.js";
import type { AndroidFind, Find, MeyarMap } from "../map/schema.js";
import type { LoadedPack } from "../pack/load.js";
import type { ElementDefinition } from "../pack/schema.js";
import type { Profile } from "../profile.js";
import {
  type Candidate,
  type ElementResult,
  type Exploration,
  type ExplorePreferences,
  type JourneyWalk,
  PAGE_KINDS,
  type PageFound,
  parseExplorationFile,
  REASON_CODES,
  type SkipReason,
} from "../report/explore-file.js";
import { writeFileAtomic } from "../report/files.js";
import {
  ANDROID_STEP_LIMIT_MS,
  type AndroidRunOptions,
  androidMapView,
  openAndroidSurface,
  preflightAndroid,
} from "../run/android.js";
import {
  type IosRunOptions,
  iosLookSurface,
  iosMapView,
  openIosSurface,
  preflightIos,
  stopOnInterrupt,
  validateLink,
} from "../run/ios.js";
import { PathRecorder } from "../run/path.js";
import { runScenario } from "../run/runner.js";
import {
  approvalStatus,
  isRunnable,
  loadScenarios,
  READ_ONLY_VERBS,
  type Scenario,
  type Step,
} from "../run/scenario.js";
import type { AndroidBackend, StepRecord } from "../run/types.js";
import { RunError } from "../scan/errors.js";
import { type Proposal, proposeScenarios, renderProposals } from "../scenarios/propose.js";
import type { Surface } from "../surface/surface.js";
import { containsAny } from "../text/fold.js";
import type { CandidateDraft } from "./candidates.js";
import { chooseCandidate } from "./choose.js";
import { type ExploreOutcome, notLookedFor, PROPOSED_MAP_FILE } from "./explore.js";
import type { ElementHint, ExploreHints } from "./hints.js";
import { type ElementState, elementResults, SKIPPED_KEPT } from "./look.js";
import { journeyFeeds } from "./propose.js";
import { writeExploration } from "./report.js";
import { kindOfStepPage, NO_PRESSES, type Presses } from "./walk.js";

/** The app's exploration reads the start screen and the deep links the developer lists; the app part is proposed (story 5). */

/** What the app exploration runs against: the Android settings or the iOS ones, as `resolveAndroidRun` or `resolveIosRun` gave them. */
export type AppTarget =
  | { readonly platform: "android"; readonly android: AndroidRunOptions }
  | { readonly platform: "ios"; readonly ios: IosRunOptions };

export type AppExploreOptions = AppTarget & {
  readonly version: string;
  readonly pack: LoadedPack;
  readonly profile: Profile;
  readonly config: ConfigFile | null;
  readonly preferences: ExplorePreferences;
  /** The accepted map the proposal is compared with; it need not exist. */
  readonly mapFile: string;
  /** The journeys file: its approved app journeys are walked; it need not exist. */
  readonly scenariosFile: string;
  readonly outDir: string;
  readonly proposalFile: string;
  /** The date the proposed journeys are written with (YYYY-MM-DD). */
  readonly today: string;
  readonly now?: () => number;
};

const NO_EXPLORE_YAML =
  "The rule pack has no explore.yaml, so it cannot be explored with. Give a pack that has one.";
/** The words of a journey's path that name the cart, checkout, payment or account: such a link is not opened (research 18). */
const ACTION_WORDS = new Set([
  "cart",
  "carts",
  "checkout",
  "payment",
  "payments",
  "account",
  "accounts",
]);
const FIELD_ROLES = new Set(["textbox", "searchbox"]);
/** The find's fields in the order a key lists them: a web find's, then an app find's. */
const FIND_KEY_FIELDS = ["css", "id", "text", "role", "name", "after"] as const;
const PRESS_VERBS = new Set<string>(Object.keys(NO_PRESSES));
const MAX_DRAFTS = 10;
const EMPTY_MAP: MeyarMap = { version: 1, elements: {} };

/** A started app as the exploration reads it: its first-pass surface, its backend, and a fresh surface per journey. */
interface Session {
  readonly app: string;
  readonly backend: AndroidBackend;
  /** The surface the first pass reads through. It never scrolls, so it never swipes (S18). */
  readonly look: Surface;
  /** Starts the app's start screen. False when it cannot be opened, so nothing can be read. */
  start(): Promise<boolean>;
  /** A fresh surface for one approved journey; the app is stopped first, as a run does. */
  journey(): Promise<Surface>;
  close(): Promise<void>;
}

async function androidSession(options: AndroidRunOptions): Promise<Session> {
  const preflight = await preflightAndroid(options);
  const restartLink = options.restartLink ?? null;
  const look = new AndroidSurface({
    adb: preflight.adb,
    app: preflight.app.id,
    restartLink,
    scrollLimit: 0,
  });
  return {
    app: preflight.app.id,
    backend: preflight.backend,
    look,
    async start() {
      await look.begin();
      // A link is the app's start on Android; with none, the screen in front is read, and a departure from the app is not.
      if (restartLink !== null) return (await look.open(restartLink)) === "opened";
      return (await look.checkSafety()).departure === null;
    },
    journey: () => openAndroidSurface(preflight, { restartLink }),
    async close() {
      // Nothing is held: the app is left as it is.
    },
  };
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function iosSession(options: IosRunOptions): Promise<Session> {
  const preflight = await preflightIos(options);
  const releaseInterrupt = stopOnInterrupt(() => preflight.sim.helperStop());
  try {
    await preflight.sim.helperStart();
  } catch (error) {
    releaseInterrupt();
    throw error;
  }
  const look = iosLookSurface(preflight);
  return {
    app: preflight.app.id,
    backend: preflight.backend,
    look,
    async start() {
      await look.begin();
      if ((await preflight.sim.launchApp()) !== "ok") return false;
      // The launch returns before the app is in front on a slow Mac: the start screen is read once it is, or as it is.
      await untilInFront(preflight.sim, sleepMs, Date.now);
      return true;
    },
    journey: () => openIosSurface(preflight),
    async close() {
      releaseInterrupt();
      await preflight.sim.helperStop();
    },
  };
}

/** Why a deep link is not opened, as a skip reason, or null when it may be opened (`--open` validates it the same way). */
function refusedLink(
  link: string,
  platform: "android" | "ios",
  schemes: readonly string[],
): SkipReason | null {
  if (platform === "ios") {
    if (!validateLink(link, schemes).ok) return "off_site";
  } else {
    const colon = link.indexOf(":");
    const scheme = colon < 0 ? "" : link.slice(0, colon).toLowerCase();
    if (scheme === "" || (REFUSED_SCHEMES as readonly string[]).includes(scheme)) return "off_site";
  }
  const words = link.toLowerCase().split(/[^a-z]+/u);
  return words.some((word) => ACTION_WORDS.has(word)) ? "action" : null;
}

/** The kind of a screen from the explore.yaml words that its outline contains; no word, no kind ("other"). */
function classifyScreen(
  outline: readonly OutlineItem[],
  hints: ExploreHints,
): { kind: PageFound["kind"]; hints: string[] } {
  const text = outline.map((item) => `${item.text}\n${item.label}`).join("\n");
  for (const kind of PAGE_KINDS) {
    if (kind === "other") break;
    const words = hints.pages[kind]?.words ?? [];
    const matched = words.filter((word) => containsAny(text, [word]));
    if (matched.length > 0) {
      return { kind, hints: matched.map((word) => `word ${word}`.slice(0, 200)) };
    }
  }
  return { kind: "other", hints: [] };
}

/** The find as a key: its fields in a fixed order, so two finds that name the same thing have the same key. */
function findKey(find: Find | AndroidFind): string {
  const values: Readonly<Record<string, string | undefined>> = find;
  return JSON.stringify(FIND_KEY_FIELDS.map((field) => values[field] ?? null));
}

/** The order a find is tried in: an id or a role first, a text after it (research 8). */
function orderOf(find: AndroidFind): CandidateDraft["order"] {
  return find.text === undefined ? "role" : "css";
}

/**
 * The candidates for one element from the outline of a screen. Each takes the outline item's own find (the id, text or
 * role the app's outline names it by), so the map entry it becomes is one a run can resolve; a look-alike is marked, not
 * dropped. An item without a find is not a candidate: nothing names it. Counts, layouts and links are not read on an
 * app (research 18).
 */
function appDrafts(
  definition: ElementDefinition,
  hint: ElementHint,
  outline: readonly OutlineItem[],
): CandidateDraft[] {
  const words = [...(definition.label_any ?? []), ...hint.words];
  const labelNone = definition.label_none ?? [];
  const roles = definition.roles ?? ["button", "link"];
  const drafts: CandidateDraft[] = [];
  const named = new Set<string>();
  for (const [index, item] of outline.entries()) {
    const { find } = item;
    // A generic role find is the outline's name for a bare text, which no map find can hold; a generic item with an id
    // (an amount's TextView) is kept. A field has no text of its own, only a label.
    if (find === undefined || find.role === "generic") continue;
    if (item.text.trim() === "" && definition.type !== "field") continue;
    let wanted: boolean;
    switch (definition.type) {
      case "action":
        wanted = roles.includes(item.role) && containsAny(item.text, words);
        break;
      case "text":
        wanted = containsAny(item.text, words);
        break;
      case "field":
        wanted = FIELD_ROLES.has(item.role) && containsAny(`${item.text} ${item.label}`, words);
        break;
      case "money":
        wanted = containsAny(item.label, words) && parseAmount(item.text) !== null;
        break;
      default:
        wanted = false;
    }
    if (!wanted) continue;
    const key = findKey(find);
    if (named.has(key)) continue;
    named.add(key);
    drafts.push({
      find,
      order: orderOf(find),
      text: item.text.slice(0, 80),
      index,
      lookAlike: containsAny(`${item.text} ${item.label}`, labelNone),
    });
  }
  return drafts.slice(0, MAX_DRAFTS);
}

/** Skipped links, counted by reason; the first ones are listed one by one, as the web explorer lists them. */
function skipLog() {
  const counts: Partial<Record<SkipReason, number>> = {};
  const first: { address: string; reason: SkipReason }[] = [];
  const seen = new Set<string>();
  return {
    skip(address: string, reason: SkipReason): void {
      const key = `${reason} ${address}`;
      if (seen.has(key)) return;
      seen.add(key);
      counts[reason] = (counts[reason] ?? 0) + 1;
      if (first.length < SKIPPED_KEPT) first.push({ address: address.slice(0, 2048), reason });
    },
    summary: () => ({ counts, first }),
  };
}

/** The slot name of a screen: its kind, else a number; a name already taken is numbered. */
function slotName(kind: PageFound["kind"], n: number, taken: Record<string, string>): string {
  const base = kind === "other" ? `screen_${n}` : kind;
  return taken[base] === undefined ? base : `screen_${n}`;
}

/** The journey with the `{slot}` placeholders of its open steps filled from the known slots; an unknown one stays as written. */
function filledSteps(steps: readonly Step[], slots: Readonly<Record<string, string>>): Step[] {
  return steps.map((step) => {
    if (step.verb !== "open" || step.target === null || !step.target.includes("{")) return step;
    const target = step.target.replace(/\{([^{}]*)\}/gu, (whole: string, name: string) => {
      return slots[name] ?? whole;
    });
    return { ...step, target };
  });
}

function reasonOf(step: StepRecord): (typeof REASON_CODES)[number] {
  const reason = step.reason;
  return reason !== null && (REASON_CODES as readonly string[]).includes(reason)
    ? (reason as (typeof REASON_CODES)[number])
    : "step_failed";
}

function walkRecord(
  scenario: Scenario,
  whyNot: JourneyWalk["why_not"],
  steps: StepRecord[] = [],
  usedProposed: string[] = [],
): JourneyWalk {
  const stopped = steps.find((step) => step.outcome !== "done" && step.outcome !== "skipped");
  return {
    journey: scenario.id,
    walked: whyNot === null,
    why_not: whyNot,
    steps,
    stopped_at: stopped === undefined ? null : { step: stopped.index, reason: reasonOf(stopped) },
    used_proposed: usedProposed,
  };
}

/** The app part of the accepted map, when it has one. */
function partOf(map: MeyarMap | null, platform: "android" | "ios") {
  return platform === "android" ? map?.android : map?.ios;
}

/** new, same or different against the accepted map's entry; an absent entry there is different (FR-016). */
function markOf(
  element: { readonly screen: string; readonly find: Find | AndroidFind },
  existing:
    | { readonly screen?: string; readonly state?: string; readonly find?: Find | AndroidFind }
    | undefined,
): "new" | "same" | "different" {
  if (existing === undefined) return "new";
  if (existing.state !== undefined) return "different";
  const same =
    existing.screen === element.screen &&
    existing.find !== undefined &&
    findKey(existing.find) === findKey(element.find);
  return same ? "same" : "different";
}

/**
 * One exploration of an Android or iOS app (story 5). It starts the app, reads its start screen and the screens of the
 * deep links the developer lists (validated as `--open` validates them), walks each approved app journey once through
 * the runner, and proposes the app's part of the map and its journeys. It taps, types and swipes nothing outside an
 * approved journey (S18): the first pass reads through a surface that never scrolls. Exit 2 when nothing was read.
 */
export async function exploreApp(options: AppExploreOptions): Promise<ExploreOutcome> {
  const now = options.now ?? Date.now;
  const started = new Date(now());
  const hints = options.pack.exploreHints;
  if (hints === null || hints === undefined) throw new RunError("invalid_options", NO_EXPLORE_YAML);
  const session =
    options.platform === "android"
      ? await androidSession(options.android)
      : await iosSession(options.ios);
  try {
    return await exploreSession(session, options, hints, started, now);
  } finally {
    await session.close();
  }
}

async function exploreSession(
  session: Session,
  options: AppExploreOptions,
  hints: ExploreHints,
  started: Date,
  now: () => number,
): Promise<ExploreOutcome> {
  const { pack, preferences: prefs, platform } = options;
  const store = `${platform}-app://${session.app}`;
  const deadline = started.getTime() + prefs.max_minutes.value * 60_000;
  const map = fs.existsSync(options.mapFile) ? loadMap(options.mapFile) : null;
  const leftOut = notLookedFor(pack, prefs, (id) => hints.elements.get(id)?.page);
  const lookFor = new Set([...pack.elements.keys()].filter((id) => !leftOut.has(id)));
  const recorder = new PathRecorder(platform, started.toISOString());
  fs.mkdirSync(options.outDir, { recursive: true });

  const states = new Map<string, ElementState>();
  for (const id of hints.elements.keys()) {
    states.set(id, { decided: null, chosen: null, others: [], lookedOn: [], photos: 0 });
  }
  const pages: PageFound[] = [];
  const skipped = skipLog();
  let candidateCount = 0;
  const nextId = (): string => {
    candidateCount += 1;
    return `c${candidateCount}`;
  };
  const look = session.look;

  /** Chooses the element of each hint whose page is `name`, on the screen just read; returns the ones chosen now. */
  // Candidates are judged on the surface that read the screen: a surface keeps its own read of the screen until its own
  // next input, so the first pass's surface still holds the screen it last read while a journey moves on.
  const chooseOn = async (
    on: Surface,
    n: number,
    name: string,
    outline: readonly OutlineItem[],
  ): Promise<{ id: string; candidate: Candidate }[]> => {
    const chosen: { id: string; candidate: Candidate }[] = [];
    for (const [id, hint] of hints.elements) {
      if (hint.page !== name || !lookFor.has(id)) continue;
      const state = states.get(id);
      const definition = pack.elements.get(id);
      if (state === undefined || definition === undefined || state.decided !== null) continue;
      const drafts = appDrafts(definition, hint, outline);
      if (drafts.length === 0) {
        state.lookedOn.push(n);
        continue;
      }
      const choice = await chooseCandidate({
        surface: on,
        elementId: id,
        definition,
        page: { n, name },
        drafts,
        saver: null,
        photosLeft: 0,
        nextId,
      });
      state.others.push(...choice.candidates.filter((candidate) => candidate !== choice.chosen));
      if (choice.chosen !== null) {
        state.decided = "proposed";
        state.chosen = choice.chosen;
        chosen.push({ id, candidate: choice.chosen });
      } else if (choice.tie) {
        state.decided = "tie";
      } else {
        state.lookedOn.push(n);
      }
    }
    return chosen;
  };

  /** Reads the screen in front: a departure, a wall, or the kind and the candidates of the screen (research 18). */
  const readScreen = async (
    address: string,
  ): Promise<{ outcome: "opened" | "wall" | "left"; kind: PageFound["kind"] }> => {
    const reading = await look.checkSafety();
    if (reading.departure !== null) return { outcome: "left", kind: "other" };
    const n = pages.length + 1;
    recorder.screen(`page-${n}`, null, null);
    if (reading.wall !== null) {
      pages.push({
        n,
        address: address.slice(0, 2048),
        kind: "other",
        language: "und",
        hints: [],
        title: "",
        screen: null,
        wall: reading.wall === "login" || reading.wall === "otp" ? reading.wall : "bot",
      });
      return { outcome: "wall", kind: "other" };
    }
    const outline = await look.outline();
    const classified = classifyScreen(outline, hints);
    pages.push({
      n,
      address: address.slice(0, 2048),
      kind: classified.kind,
      language: "und",
      hints: classified.hints,
      title: "",
      screen: null,
      wall: null,
    });
    if (classified.kind !== "other") await chooseOn(look, n, classified.kind, outline);
    return { outcome: "opened", kind: classified.kind };
  };

  // The first pass (story 5): the start screen, then each deep link the developer listed, in order.
  if (!(await session.start())) {
    throw new RunError(
      "prerequisite_missing",
      "The app could not be started, so nothing was read. Check that it is installed, and give it a start link (the map's home slot) for Android.",
    );
  }
  let stoppedBy: Exploration["stopped_by"] = "done";
  const start = await readScreen(store);
  const proposing = start.outcome !== "wall";
  if (start.outcome === "wall") stoppedBy = "wall";
  if (start.outcome === "left") {
    throw new RunError(
      "prerequisite_missing",
      "The app's start screen could not be read, so nothing was read. Open the app first, or give it a start link.",
    );
  }
  const schemes = options.platform === "ios" ? options.ios.urlSchemes : [];
  const slotNames: Record<string, string> = {};
  if (proposing) {
    for (const link of prefs.first.value) {
      if (pages.length >= prefs.pages.value) {
        stoppedBy = "budget";
        skipped.skip(link, "budget");
        continue;
      }
      if (now() >= deadline) {
        stoppedBy = "time_cap";
        skipped.skip(link, "time_cap");
        continue;
      }
      const refusal = refusedLink(link, platform, schemes);
      if (refusal !== null) {
        skipped.skip(link, refusal);
        continue;
      }
      if ((await look.open(link)) !== "opened") {
        skipped.skip(link, "off_site");
        continue;
      }
      const read = await readScreen(link);
      if (read.outcome === "wall") {
        stoppedBy = "wall";
        break;
      }
      if (read.outcome === "left") {
        skipped.skip(link, "off_site");
        continue;
      }
      const name = slotName(read.kind, pages.length, slotNames);
      if (link.length <= 300) {
        slotNames[name] = link;
      }
    }
  }
  await look.close();

  // The second pass (story 5, research 12): each approved journey once, from a fresh start, through the runner's afterPage.
  const scenarios = fs.existsSync(options.scenariosFile)
    ? loadScenarios(options.scenariosFile, platform)
    : [];
  const acceptedSlots = partOf(map, platform)?.slots ?? {};
  const known: Record<string, string> = { ...acceptedSlots, ...slotNames };
  const accepting = map ?? EMPTY_MAP;
  const base = platform === "android" ? androidMapView(accepting) : iosMapView(accepting);
  const live: MeyarMap = { ...base, elements: { ...base.elements } };
  const accepted = new Set(Object.keys(base.elements));
  const proposedIds = new Set<string>();
  const walks: JourneyWalk[] = [];
  const presses: Presses = { ...NO_PRESSES };
  const reached = new Set<string>();
  const contact: Contact | null = options.config?.contact ?? null;
  const readOnly = session.backend.kind === "production" && session.backend.scope === "read_only";
  let timedOut = false;
  if (proposing) {
    for (const scenario of scenarios) {
      // Only `meyar orders run` takes a journey with an order step (spec 010, O-S1).
      if (!isRunnable(scenario)) {
        walks.push(walkRecord(scenario, "places_order"));
        continue;
      }
      if (approvalStatus(scenario) !== "approved") {
        walks.push(walkRecord(scenario, "not_approved"));
        continue;
      }
      // At the read-only production level only the journeys that open and sort are walked (spec 006).
      const readOnlyVerbs: readonly string[] = READ_ONLY_VERBS;
      if (readOnly && scenario.steps.some((step) => !readOnlyVerbs.includes(step.verb))) continue;
      const verbs = new Set(scenario.steps.map((step) => step.verb));
      if (verbs.has("add_to_cart") && prefs.cart.value !== "yes") {
        walks.push(walkRecord(scenario, "cart_not_allowed"));
        continue;
      }
      if (verbs.has("fill_contact") && contact === null) {
        walks.push(walkRecord(scenario, "no_contact"));
        continue;
      }
      if (now() >= deadline) {
        timedOut = true;
        walks.push(walkRecord(scenario, "time_cap"));
        continue;
      }
      recorder.beginScenario(scenario.id);
      const surface = await session.journey();
      try {
        const afterPage = async (page: string): Promise<void> => {
          reached.add(page);
          const outline = await surface.outline();
          const n = pages.length + 1;
          recorder.screen(page, null, null);
          pages.push({
            n,
            address: `${store}/${page}`.slice(0, 2048),
            kind: kindOfStepPage(page),
            language: "und",
            hints: [`journey ${scenario.id}`, `step page ${page}`],
            title: "",
            screen: null,
            wall: null,
          });
          for (const { id, candidate } of await chooseOn(surface, n, page, outline)) {
            if (accepted.has(id)) continue;
            live.elements[id] = { page: candidate.page_name, find: candidate.find };
            proposedIds.add(id);
          }
        };
        const run = await runScenario({
          surface,
          scenario: { ...scenario, steps: filledSteps(scenario.steps, known) },
          pack,
          map: live,
          needsByPage: new Map(),
          storeUrl: new URL(store),
          deadline,
          contact,
          afterPage,
          path: recorder,
          ...(platform === "android" ? { stepLimitMs: ANDROID_STEP_LIMIT_MS } : {}),
        });
        for (const step of run.steps) {
          if (step.outcome === "done" && PRESS_VERBS.has(step.verb)) {
            presses[step.verb as keyof Presses] += 1;
          }
          if (step.outcome === "time_cap") timedOut = true;
        }
        const stepPages = new Set(
          scenario.steps.flatMap((step) => (step.page === null ? [] : [step.page])),
        );
        if (verbs.has("checkout")) stepPages.add("checkout");
        const used = [...proposedIds]
          .filter((id) => {
            const element = live.elements[id];
            return element !== undefined && stepPages.has(element.page);
          })
          .sort();
        walks.push(walkRecord(scenario, null, run.steps, used));
      } finally {
        await surface.close();
      }
    }
  }
  if (timedOut && stoppedBy === "done") stoppedBy = "time_cap";

  const results: ElementResult[] = elementResults(
    pack,
    hints,
    { pages, states },
    lookFor,
    (id) => leftOut.get(id) ?? "interest",
    reached,
  );

  // The proposal: the app's part of the map, with the links that were opened as its slots (research 18).
  const elements: Record<string, { screen: string; find: AndroidFind }> = {};
  for (const result of results) {
    if (result.status !== "proposed" || result.chosen === null) continue;
    elements[result.element] = { screen: result.chosen.page_name, find: result.chosen.find };
  }
  const part = { slots: { ...slotNames }, elements };
  // The map file has a web `elements` too; an app-only proposal gives it an empty one.
  const proposal: MeyarMap =
    platform === "android"
      ? { version: 1, store: store.slice(0, 300), elements: {}, android: part }
      : { version: 1, store: store.slice(0, 300), elements: {}, ios: part };
  const compared = results.map((result) => {
    const element = elements[result.element];
    if (element === undefined) return result;
    const existing = partOf(map, platform)?.elements[result.element];
    return { ...result, compared: markOf(element, existing) };
  });

  const templates = new Map(pack.templates.map((template) => [template.id, template]));
  const wanted = new Set(prefs.interests.value);
  const kept: Proposal[] = [];
  const notProposed: { id: string; why: string }[] = [];
  if (proposing) {
    const found = proposeScenarios({
      templates: pack.templates,
      profile: options.profile,
      platform,
      slots: part.slots,
      existing: new Set(scenarios.map((scenario) => scenario.id)),
    });
    for (const journey of found.proposals) {
      const template = templates.get(journey.id);
      if (template === undefined) {
        notProposed.push({ id: journey.id, why: "not_proposable" });
      } else if (template.steps.some((step) => step.verb === "fill_contact") && contact === null) {
        notProposed.push({ id: journey.id, why: "no_contact" });
      } else if (![...journeyFeeds(template, pack)].some((group) => wanted.has(group))) {
        notProposed.push({ id: journey.id, why: "interest" });
      } else {
        kept.push(journey);
      }
    }
    for (const skip of found.skipped) notProposed.push({ id: skip.id, why: "not_proposable" });
  }

  const exploration: Exploration = parseExplorationFile(
    JSON.stringify({
      version: 1,
      notice: UNTRUSTED_NOTICE,
      meyar: { version: options.version.slice(0, 64) },
      started: started.toISOString(),
      finished: new Date(now()).toISOString(),
      store,
      platform,
      mode: options.profile.mode,
      stage: options.profile.stage,
      pack: { id: pack.id, version: pack.version },
      preferences: prefs,
      backend: session.backend,
      pages,
      skipped: skipped.summary(),
      walks,
      presses,
      elements: compared,
      slots: part.slots,
      journeys: { proposed: kept.map((journey) => journey.id), not_proposed: notProposed },
      findings: [],
      stopped_by: stoppedBy,
    }),
  );

  await writeExploration(options.outDir, exploration, {
    screens: new Map(),
    photos: new Map(),
    path: recorder.toRecord(),
  });
  const report = path.join(options.outDir, "explore.html");
  const seconds = Math.round((now() - started.getTime()) / 1000);
  if (!proposing) {
    return { code: 2, exploration, seconds, files: { map: null, journeys: null, report } };
  }
  const mapFile = path.join(path.dirname(options.mapFile), PROPOSED_MAP_FILE);
  await writeFileAtomic(mapFile, `${JSON.stringify(proposal, null, 2)}\n`);
  await writeFileAtomic(options.proposalFile, renderProposals(kept, options.today));
  return {
    code: 0,
    exploration,
    seconds,
    files: { map: mapFile, journeys: options.proposalFile, report },
  };
}
