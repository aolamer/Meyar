import fs from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import type { ProjectView, ViewStep } from "../ai/project-view.js";
import { readProposal } from "../ai/proposals.js";
import { loadMap } from "../map/load.js";
import { PERSONAS_FILE } from "../personas/schema.js";
import type { Platform } from "../profile.js";
import { readScenarioIds } from "../report/proposals-read.js";
import { PATH_FILE, parsePathRecord } from "../run/path.js";
import { approvalStatus, loadScenarios, verbsOf } from "../run/scenario.js";
import { RunError } from "../scan/errors.js";
import { resolveProject } from "./resolve.js";

export interface ProjectViewInput {
  /** The project folder: relative paths below are read from it, and the personas file is in it. */
  readonly dir: string;
  readonly config: string | null;
  readonly pack: string | null;
  readonly map: string;
  readonly scenarios: string;
  /** The surface the view is of; the web when absent. An app's view reads that app's part of the map (`android` or `ios`). */
  readonly platform?: Platform;
}

/** `android` or `ios` when the value says so; any other value is not an app. */
function appPlatformOf(value: unknown): "android" | "ios" | null {
  return value === "android" || value === "ios" ? value : null;
}

/** A slot whose value is a store path: one leading slash, and not an address that starts with two. */
function isPath(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//");
}

/** A slot whose value is a deep link of the app: a scheme, `://`, and something after it. */
function isLink(value: unknown): value is string {
  return typeof value === "string" && /^[a-z][a-z0-9+.-]*:\/\/\S+$/iu.test(value);
}

function personaIds(file: string): string[] {
  if (!fs.existsSync(file)) return [];
  let data: unknown;
  try {
    data = parse(fs.readFileSync(file, "utf8"));
  } catch {
    return [];
  }
  if (typeof data !== "object" || data === null || !("personas" in data)) return [];
  const list: unknown = data.personas;
  if (!Array.isArray(list)) return [];
  const ids: string[] = [];
  for (const item of list as unknown[]) {
    if (typeof item === "object" && item !== null && "id" in item && typeof item.id === "string") {
      ids.push(item.id);
    }
  }
  return ids;
}

/**
 * The view of a project the AI layer may suggest from, read with the same defaults and loaders `meyar run` uses: the web
 * part of the map, or with `platform: "android"` or `"ios"` the app's. A missing map is an error, and so is an app's view of
 * a map with no part for that app; a missing scenarios file is not (it has no journeys yet).
 */
export async function buildProjectView(input: ProjectViewInput): Promise<ProjectView> {
  const { dir } = input;
  const mapFile = path.resolve(dir, input.map);
  if (!fs.existsSync(mapFile)) {
    throw new RunError(
      "invalid_options",
      `The store map ${input.map} is missing. Build it first, with meyar inspect and meyar map check, then run this again.`,
    );
  }
  const { pack, profile } = resolveProject(
    { config: input.config, pack: input.pack, countries: null, stage: null, flags: [] },
    dir,
  );
  const map = loadMap(mapFile);
  const platform = input.platform ?? "web";
  const appPart = platform === "android" ? map.android : platform === "ios" ? map.ios : undefined;
  if (platform !== "web" && appPart === undefined) {
    throw new RunError(
      "invalid_options",
      `The map ${input.map} has no ${platform} part. Build it first, with meyar inspect --platform ${platform}, then run this again.`,
    );
  }
  const scenariosFile = path.resolve(dir, input.scenarios);
  const present = fs.existsSync(scenariosFile);

  const slots: Record<string, string> = {};
  const slotValues = platform === "web" ? map.slots : appPart?.slots;
  for (const [name, value] of Object.entries(slotValues ?? {})) {
    if (platform === "web" ? isPath(value) : isLink(value)) slots[name] = value as string;
  }
  const slotNameOf = (target: string): string => {
    const match = Object.keys(slots).find((name) => slots[name] === target);
    return match ?? "(path)";
  };
  const toView = (step: {
    verb: string;
    target: string | null;
    page: string | null;
  }): ViewStep => ({
    verb: step.verb,
    // A coupon code is the developer's own text: the view names it as a blank, and never shows it.
    target:
      step.verb === "open" && step.target !== null
        ? slotNameOf(step.target)
        : step.verb === "apply_coupon"
          ? "(code)"
          : step.target,
    page: step.page,
  });

  const approved = present
    ? loadScenarios(scenariosFile, platform).filter(
        (scenario) => approvalStatus(scenario) === "approved",
      )
    : [];

  const mapped: ReadonlyArray<readonly [string, string]> =
    platform === "web"
      ? Object.entries(map.elements ?? {}).map(([id, element]) => [id, element.page])
      : Object.entries(appPart?.elements ?? {}).map(([id, element]) => [id, element.screen]);
  const elements = mapped
    .map(([id, page]) => ({
      id,
      page,
      // The pack's own kind of element (money, layout, action...), never how the map finds it.
      type: pack.elements.get(id)?.type ?? "element",
    }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const pages = [...new Set(elements.map((element) => element.page))].sort();

  return {
    platform,
    profile: {
      countries: [...profile.countries],
      stage: profile.stage,
      flags: [...profile.flags],
      businessType: profile.businessType,
      customerType: profile.customerType,
      languages: [...profile.languages],
      paymentMethods: [...profile.paymentMethods],
      environment: profile.environment,
    },
    rules: pack.rules.map((rule) => ({ id: rule.id, title: rule.title.en })),
    pages,
    elements,
    slots,
    journeys: approved.map((scenario) => ({
      id: scenario.id,
      steps: scenario.steps.map(toView),
    })),
    journeyIds: present ? readScenarioIds(scenariosFile) : [],
    personas: personaIds(path.join(dir, PERSONAS_FILE)).map((id) => ({ id })),
    verbs: [...verbsOf(platform)],
  };
}

/** The surface a report folder is of, from its path.json; the web when the folder has none or it cannot be read. */
export function platformOfReport(reportDir: string): Platform {
  try {
    const record = parsePathRecord(fs.readFileSync(path.join(reportDir, PATH_FILE), "utf8"));
    if (record !== null) return record.platform;
  } catch {
    // No path.json (an old report): fall through to the report itself.
  }
  try {
    const report: unknown = JSON.parse(
      fs.readFileSync(path.join(reportDir, "report.json"), "utf8"),
    );
    if (typeof report === "object" && report !== null && "platform" in report) {
      return appPlatformOf(report.platform) ?? "web";
    }
  } catch {
    // Not a report folder: the caller's own check says so.
  }
  return "web";
}

/**
 * The surface a proposal is for: a check by the platform its rule applies to, a journey by the platform it names. A
 * persona, or a proposal that cannot be read, is read as the web, as before.
 */
export async function platformOfProposal(dir: string, id: string): Promise<Platform> {
  const proposal = await readProposal(dir, id);
  const payload: unknown = proposal?.payload;
  if (typeof payload !== "object" || payload === null) return "web";
  if (proposal?.kind === "journey") {
    return "platform" in payload ? (appPlatformOf(payload.platform) ?? "web") : "web";
  }
  if (proposal?.kind === "check" && "applies_to" in payload) {
    const applies: unknown = payload.applies_to;
    if (typeof applies === "object" && applies !== null && "platforms" in applies) {
      const platforms: unknown = applies.platforms;
      if (Array.isArray(platforms) && platforms.length === 1) {
        return appPlatformOf(platforms[0]) ?? "web";
      }
    }
  }
  return "web";
}
