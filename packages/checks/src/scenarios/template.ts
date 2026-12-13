import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { FileError, parseStructured, validateFile } from "../files.js";
import { SLOT_NAME } from "../map/schema.js";
import { AppliesToSchema, toAppliesTo } from "../pack/schema.js";
import type { AppliesTo } from "../profile.js";
import { type RawStep, RegularStepSchema, SCENARIO_ID, toStep } from "../run/scenario.js";

const PLACEHOLDER = /\{([^{}]*)\}/gu;

const TemplateFileSchema = z
  .object({
    id: z.string().regex(SCENARIO_ID, { message: "lower-case words joined by hyphens" }),
    title: z.object({ ar: z.string().min(1).max(200), en: z.string().min(1).max(200) }).strict(),
    applies_to: AppliesToSchema.optional(),
    /** The store-specific paths the steps use, written as {name} and given by `slots` in the map. */
    slots: z.array(z.string().regex(SLOT_NAME)).max(10).optional(),
    steps: z.array(RegularStepSchema).min(1).max(40),
  })
  .strict();

/** A journey a pack knows how to propose, with blanks the store's own map fills. */
export interface ScenarioTemplate {
  readonly id: string;
  readonly file: string;
  readonly title: { readonly ar: string; readonly en: string };
  readonly appliesTo: AppliesTo;
  readonly slots: readonly string[];
  readonly steps: readonly RawStep[];
}

function slotsUsed(steps: readonly RawStep[]): string[] {
  const names = new Set<string>();
  for (const step of steps) {
    for (const match of (step.target ?? "").matchAll(PLACEHOLDER)) names.add(match[1] ?? "");
  }
  return [...names];
}

function loadTemplate(file: string): ScenarioTemplate {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    throw new FileError({ file, line: 0, message: "The file cannot be read" });
  }
  const parsed = parseStructured(file, text);
  const template = validateFile(file, parsed, TemplateFileSchema);
  if (path.basename(file) !== `${template.id}.yaml`) {
    throw new FileError({
      file,
      ruleId: template.id,
      line: parsed.lineOf(["id"]),
      message: `A scenario template file is named after the template: ${template.id}.yaml`,
    });
  }
  const steps = template.steps.map(toStep);
  const declared = template.slots ?? [];
  const used = slotsUsed(steps);
  for (const name of used) {
    if (!declared.includes(name)) {
      throw new FileError({
        file,
        ruleId: template.id,
        line: parsed.lineOf(["steps"]),
        message: `{${name}} is used in a step but not listed in slots`,
      });
    }
  }
  for (const name of declared) {
    if (!used.includes(name)) {
      throw new FileError({
        file,
        ruleId: template.id,
        line: parsed.lineOf(["slots"]),
        message: `The slot ${name} is listed but no step uses it`,
      });
    }
  }
  return {
    id: template.id,
    file,
    title: template.title,
    appliesTo: toAppliesTo(template.applies_to),
    slots: declared,
    steps,
  };
}

/** Reads a pack's scenarios/ folder, if it has one. A problem names the file and the line. */
export function loadTemplates(dir: string): ScenarioTemplate[] {
  const folder = path.join(dir, "scenarios");
  if (!fs.existsSync(folder)) return [];
  const templates: ScenarioTemplate[] = [];
  const seen = new Set<string>();
  for (const name of fs.readdirSync(folder).sort()) {
    const file = path.join(folder, name);
    if (!name.endsWith(".yaml")) {
      throw new FileError({ file, line: 0, message: "Scenario template files end in .yaml" });
    }
    const template = loadTemplate(file);
    if (seen.has(template.id)) {
      throw new FileError({
        file,
        ruleId: template.id,
        line: 1,
        message: "The template id is already defined",
      });
    }
    seen.add(template.id);
    templates.push(template);
  }
  return templates;
}

/** The steps of a template with its blanks filled; null if a slot has no value. */
export function fillTemplate(
  template: ScenarioTemplate,
  slots: Readonly<Record<string, string>>,
): RawStep[] | null {
  if (template.slots.some((name) => slots[name] === undefined)) return null;
  return template.steps.map((step) => ({
    ...step,
    target:
      step.target === null
        ? null
        : step.target.replace(PLACEHOLDER, (_all, name: string) => slots[name] ?? ""),
  }));
}
