import { ScreenshotSaver } from "../browser/screenshot.js";
import type { BlockedNavigation } from "../browser/session.js";
import { createBrowserSession } from "../browser/session.js";
import type { Contact } from "../config/schema.js";
import { checkPageElements } from "../map/check.js";
import { isAbsent, type MeyarMap } from "../map/schema.js";
import type { LoadedPack } from "../pack/load.js";
import { PRODUCT_NAME } from "../product.js";
import { appliesTo, inScope, normalizeProfile, type ProfileInput } from "../profile.js";
import { createSiteScope, type SiteScope } from "../safety/scope.js";
import { RunError } from "../scan/errors.js";
import { readStaticElements } from "../static/read.js";
import type { Platform, Surface } from "../surface/surface.js";
import { WebSurface } from "../surface/web.js";
import { type Blocking, evaluateRule } from "./evaluate.js";
import { runScenario } from "./runner.js";
import type { Scenario } from "./scenario.js";
import {
  type BlockedNavigationRecord,
  countResults,
  type EvidenceRecord,
  type Observation,
  REPORT_VERSION,
  type RunReport,
  STATIC_PAGE,
  type StepRecord,
  scoreOf,
} from "./types.js";

export interface RunChecksOptions {
  /** The platform the run drives. Only `web` runs today. */
  readonly platform?: Platform;
  readonly storeUrl: string;
  readonly pack: LoadedPack;
  readonly map: MeyarMap;
  readonly scenarios: readonly Scenario[];
  readonly profile: ProfileInput;
  readonly version: string;
  /** The time cap in minutes; every run has one. */
  readonly maxMinutes?: number;
  /** Chromium's sandbox; on unless the caller says otherwise. */
  readonly sandbox?: boolean;
  readonly headed?: boolean;
  readonly settleMs?: number;
  /** What the project supplied for steps that fill a checkout form; none when absent. */
  readonly contact?: Contact | null;
  /** Where to keep a photo of each element the rules read; no photos when absent. */
  readonly evidenceDir?: string;
}

export const DEFAULT_MAX_MINUTES = 5;

/** A surface opened for one scenario, and what it refused while it was open. */
export interface OpenedSurface {
  readonly surface: Surface;
  blockedNavigations(): readonly BlockedNavigation[];
  close(): Promise<void>;
}

/**
 * The one place a run opens its surfaces. The web surface is built over a fresh browser session;
 * Android is not built yet and refuses before anything starts.
 */
export async function openSurface(
  platform: Platform,
  options: {
    readonly scope: SiteScope;
    readonly startUrl: string;
    readonly version: string;
    readonly sandbox?: boolean;
    readonly headed?: boolean;
    readonly settleMs?: number;
  },
): Promise<OpenedSurface> {
  if (platform === "android") throw new Error("Android runs are not available yet");
  const session = await createBrowserSession({
    scope: options.scope,
    startUrl: options.startUrl,
    productName: PRODUCT_NAME,
    productVersion: options.version,
    sandbox: options.sandbox,
    headed: options.headed,
    settleMs: options.settleMs,
  });
  const surface = new WebSurface(session);
  return {
    surface,
    blockedNavigations: () => surface.blockedNavigations,
    close: () => surface.close(),
  };
}

function parseStoreUrl(storeUrl: string): URL {
  let url: URL;
  try {
    url = new URL(storeUrl);
  } catch {
    throw new RunError("invalid_options", "The store address is not a valid address");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new RunError("invalid_options", "The store address must start with http:// or https://");
  }
  if (url.username !== "" || url.password !== "") {
    throw new RunError(
      "invalid_options",
      "The store address must not contain a user name or password",
    );
  }
  return url;
}

/** Elements the active rules read, by the page they sit on in the map. */
function needsByPage(pack: LoadedPack, map: MeyarMap): Map<string, string[]> {
  const byPage = new Map<string, string[]>();
  for (const rule of pack.rules) {
    for (const { element: need, layer } of rule.needs) {
      // A static element is read from the served page, never from a mapped place in the browser.
      if (layer === "static") continue;
      const mapped = map.elements[need];
      if (mapped === undefined || isAbsent(mapped)) continue;
      const list = byPage.get(mapped.page) ?? [];
      if (!list.includes(need)) list.push(need);
      byPage.set(mapped.page, list);
    }
  }
  return byPage;
}

/** The static elements the active rules need, each once. */
function staticNeeds(rules: LoadedPack["rules"]): string[] {
  return [
    ...new Set(
      rules.flatMap((rule) =>
        rule.needs.filter((need) => need.layer === "static").map((need) => need.element),
      ),
    ),
  ];
}

/**
 * Runs the scenarios against the store and decides every rule of the pack. Rules that apply to
 * another country are not applicable and need no browser. Nothing here asks a model.
 */
export async function runChecks(options: RunChecksOptions): Promise<RunReport> {
  const profile = normalizeProfile(options.profile);
  const storeUrl = parseStoreUrl(options.storeUrl);
  const maxMinutes = options.maxMinutes ?? DEFAULT_MAX_MINUTES;
  if (!Number.isFinite(maxMinutes) || maxMinutes <= 0 || maxMinutes > 120) {
    throw new RunError("invalid_options", "The time cap must be between 0 and 120 minutes");
  }
  const generatedAt = new Date().toISOString();
  const deadline = Date.now() + maxMinutes * 60_000;
  const scope = createSiteScope(storeUrl.origin);
  const observations = new Map<string, Map<string, Observation>>();
  /** The first scenario to read each element supplies its reading. */
  const observedIn = new Map<string, string>();
  const evidence = new Map<string, EvidenceRecord>();
  const saver = options.evidenceDir === undefined ? null : new ScreenshotSaver(options.evidenceDir);
  const steps: StepRecord[] = [];
  const blockedNavigations: BlockedNavigationRecord[] = [];
  let blocking: Blocking | null = null;
  let timedOut = false;

  const applicable = options.pack.rules.filter(
    (rule) => inScope(rule.id, profile) && appliesTo(rule.appliesTo, profile),
  );
  const needs = needsByPage({ ...options.pack, rules: applicable }, options.map);

  if (applicable.length > 0) {
    // The static layer first: it needs no browser, so it answers even when no scenario runs.
    const staticRead = await readStaticElements({
      storeUrl,
      scope,
      pack: options.pack,
      ids: staticNeeds(applicable),
      userAgent: `${PRODUCT_NAME}/${options.version}`,
      deadline,
    });
    if (staticRead.size > 0) observations.set(STATIC_PAGE, staticRead);
    for (const scenario of options.scenarios) {
      const opened = await openSurface(options.platform ?? "web", {
        scope,
        startUrl: storeUrl.href,
        version: options.version,
        sandbox: options.sandbox,
        headed: options.headed,
        settleMs: options.settleMs,
      });
      const { surface } = opened;
      try {
        const outcome = await runScenario({
          surface,
          scenario,
          pack: options.pack,
          map: options.map,
          needsByPage: needs,
          storeUrl,
          contact: options.contact,
          deadline,
          afterPage:
            saver === null
              ? undefined
              : async (page) => {
                  // A photo is a courtesy: failing to take one never changes a result.
                  try {
                    const wanted = (needs.get(page) ?? []).filter((id) => !evidence.has(id));
                    const elements = Object.fromEntries(
                      wanted.flatMap((id) => {
                        const mapped = options.map.elements[id];
                        return mapped === undefined ? [] : [[id, mapped] as const];
                      }),
                    );
                    if (wanted.length === 0) return;
                    const found = await checkPageElements(
                      surface,
                      page,
                      { ...options.map, elements },
                      options.pack,
                      saver,
                    );
                    for (const check of found) {
                      if (check.status === "ok" && check.screenshot !== null) {
                        evidence.set(check.element, {
                          element: check.element,
                          page,
                          file: check.screenshot,
                        });
                      }
                    }
                  } catch {
                    // no photo for these elements
                  }
                },
        });
        steps.push(...outcome.steps);
        for (const [page, seen] of outcome.observations) {
          const merged = observations.get(page) ?? new Map<string, Observation>();
          for (const [id, observation] of seen) {
            if (merged.has(id)) continue;
            merged.set(id, observation);
            observedIn.set(id, scenario.id);
          }
          observations.set(page, merged);
        }
        blocking ??= outcome.blocking;
        if (outcome.blocking?.kind === "time_cap") timedOut = true;
        for (const blocked of opened.blockedNavigations()) {
          blockedNavigations.push({ url: blocked.url, via: blocked.via });
        }
      } finally {
        await opened.close();
      }
      if (timedOut) break;
    }
  }

  const results = options.pack.rules.map((rule) => {
    const result = evaluateRule(rule, {
      map: options.map,
      constants: options.pack.constants,
      profile,
      observations,
      blocking,
    });
    const scenario =
      result.elements.map((element) => observedIn.get(element)).find((id) => id !== undefined) ??
      null;
    return { ...result, scenario };
  });

  return {
    reportVersion: REPORT_VERSION,
    generatedAt,
    tool: { name: PRODUCT_NAME, version: options.version },
    pack: {
      id: options.pack.id,
      version: options.pack.version,
      currency: options.pack.currency,
    },
    store: storeUrl.origin,
    profile,
    results,
    steps,
    blockedNavigations,
    counts: countResults(results),
    score: scoreOf(results),
    timedOut,
    evidence: [...evidence.values()],
  };
}
