import fs from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import type { ProjectView, ViewStep } from "../ai/project-view.js";
import { loadMap } from "../map/load.js";
import { PERSONAS_FILE } from "../personas/schema.js";
import { readScenarioIds } from "../report/proposals-read.js";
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
}

/** A slot whose value is a store path: one leading slash, and not an address that starts with two. */
function isPath(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//");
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
 * The view of a web project the AI layer may suggest from, read with the same defaults and loaders `meyar run` uses.
 * A missing map is an error; a missing scenarios file is not (it has no journeys yet).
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
  const scenariosFile = path.resolve(dir, input.scenarios);
  const present = fs.existsSync(scenariosFile);

  const slots: Record<string, string> = {};
  for (const [name, value] of Object.entries(map.slots ?? {})) {
    if (isPath(value)) slots[name] = value;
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
    target: step.verb === "open" && step.target !== null ? slotNameOf(step.target) : step.target,
    page: step.page,
  });

  const approved = present
    ? loadScenarios(scenariosFile, "web").filter(
        (scenario) => approvalStatus(scenario) === "approved",
      )
    : [];

  const elements = Object.entries(map.elements)
    .map(([id, element]) => ({
      id,
      page: element.page,
      // The pack's own kind of element (money, layout, action...), never how the map finds it.
      type: pack.elements.get(id)?.type ?? "element",
    }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const pages = [...new Set(elements.map((element) => element.page))].sort();

  return {
    platform: "web",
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
    verbs: [...verbsOf("web")],
  };
}
