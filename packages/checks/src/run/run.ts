import { createBrowserSession } from "../browser/session.js";
import { isAbsent, type MeyarMap } from "../map/schema.js";
import type { LoadedPack } from "../pack/load.js";
import { PRODUCT_NAME } from "../product.js";
import { appliesTo, inScope, normalizeProfile, type ProfileInput } from "../profile.js";
import { createSiteScope } from "../safety/scope.js";
import { RunError } from "../scan/errors.js";
import { type Blocking, evaluateRule } from "./evaluate.js";
import { runScenario } from "./runner.js";
import type { Scenario } from "./scenario.js";
import {
  type BlockedNavigationRecord,
  countResults,
  type Observation,
  type RunReport,
  type StepRecord,
  scoreOf,
} from "./types.js";

export interface RunChecksOptions {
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
}

export const DEFAULT_MAX_MINUTES = 5;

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
    for (const { element: need } of rule.needs) {
      const mapped = map.elements[need];
      if (mapped === undefined || isAbsent(mapped)) continue;
      const list = byPage.get(mapped.page) ?? [];
      if (!list.includes(need)) list.push(need);
      byPage.set(mapped.page, list);
    }
  }
  return byPage;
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
  const deadline = Date.now() + maxMinutes * 60_000;
  const scope = createSiteScope(storeUrl.origin);
  const observations = new Map<string, Map<string, Observation>>();
  const steps: StepRecord[] = [];
  const blockedNavigations: BlockedNavigationRecord[] = [];
  let blocking: Blocking | null = null;
  let timedOut = false;

  const applicable = options.pack.rules.filter(
    (rule) => inScope(rule.id, profile) && appliesTo(rule.appliesTo, profile),
  );
  const needs = needsByPage({ ...options.pack, rules: applicable }, options.map);

  if (applicable.length > 0) {
    for (const scenario of options.scenarios) {
      const session = await createBrowserSession({
        scope,
        startUrl: storeUrl.href,
        productName: PRODUCT_NAME,
        productVersion: options.version,
        sandbox: options.sandbox,
        headed: options.headed,
        settleMs: options.settleMs,
      });
      try {
        const outcome = await runScenario({
          session,
          scenario,
          pack: options.pack,
          map: options.map,
          needsByPage: needs,
          storeUrl,
          deadline,
        });
        steps.push(...outcome.steps);
        for (const [page, seen] of outcome.observations) {
          const merged = observations.get(page) ?? new Map<string, Observation>();
          for (const [id, observation] of seen) if (!merged.has(id)) merged.set(id, observation);
          observations.set(page, merged);
        }
        blocking ??= outcome.blocking;
        if (outcome.blocking?.kind === "time_cap") timedOut = true;
        for (const blocked of session.blockedNavigations) {
          blockedNavigations.push({ url: blocked.url, via: blocked.via });
        }
      } finally {
        await session.close();
      }
      if (timedOut) break;
    }
  }

  const results = options.pack.rules.map((rule) =>
    evaluateRule(rule, {
      map: options.map,
      constants: options.pack.constants,
      profile,
      observations,
      blocking,
    }),
  );

  return {
    tool: { name: PRODUCT_NAME, version: options.version },
    pack: { id: options.pack.id, version: options.pack.version },
    store: storeUrl.origin,
    profile,
    results,
    steps,
    blockedNavigations,
    counts: countResults(results),
    score: scoreOf(results),
    timedOut,
  };
}
