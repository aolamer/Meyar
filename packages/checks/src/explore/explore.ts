import fs from "node:fs";
import path from "node:path";
import { ScreenshotSaver } from "../browser/screenshot.js";
import { createBrowserSession } from "../browser/session.js";
import type { ConfigFile } from "../config/schema.js";
import { UNTRUSTED_NOTICE } from "../map/inspect.js";
import { loadMap } from "../map/load.js";
import type { MeyarMap } from "../map/schema.js";
import type { LoadedPack } from "../pack/load.js";
import { PRODUCT_NAME } from "../product.js";
import { groupOf, type Profile } from "../profile.js";
import {
  type ElementResult,
  type Exploration,
  type ExplorePreferences,
  parseExplorationFile,
} from "../report/explore-file.js";
import { writeFileAtomic } from "../report/files.js";
import { PathRecorder } from "../run/path.js";
import { loadScenarios } from "../run/scenario.js";
import { createSiteScope } from "../safety/scope.js";
import { RunError } from "../scan/errors.js";
import { WebSurface } from "../surface/web.js";
import { normalise } from "./addresses.js";
import { elementResults, type Looked, lookAround } from "./look.js";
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
import { NO_PRESSES, walkApproved } from "./walk.js";

/** The proposed map is always written beside the accepted map, under this name. */
export const PROPOSED_MAP_FILE = "meyar.map.proposed.json";
/** The pause between two page loads from the command line (FR-004). Tests set zero through MainDeps. */
export const EXPLORE_PAUSE_MS = 1000;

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
  const session = await createBrowserSession({
    scope,
    startUrl: start,
    productName: PRODUCT_NAME,
    productVersion: options.version,
    sandbox: options.sandbox,
    headed: options.headed,
  });
  const surface = new WebSurface(session);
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
    } satisfies Exploration),
  );

  await writeExploration(options.outDir, exploration, {
    screens: new Map(),
    photos: new Map(),
    path: recorder.toRecord(),
  });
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
