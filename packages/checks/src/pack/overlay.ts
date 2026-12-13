import fs from "node:fs";
import path from "node:path";
import { contentHash, stampStatus } from "../approval/stamp.js";
import { FileError, parseStructured, validateFile } from "../files.js";
import { type LoadedTracking, TrackingPackFileSchema, trackingFrom } from "../signals/endpoints.js";
import { identifyingNames } from "../signals/identifying.js";
import { type LoadedPack, type LoadedRule, loadRule } from "./load.js";
import { isOwnElement, MAX_OWN_ELEMENTS } from "./own-elements.js";
import { type ElementDefinition, ElementsFileSchema } from "./schema.js";

/** The project's own folder of rules, beside its config file. */
export const RULES_DIR_NAME = "meyar-rules";

function readText(file: string): string {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    throw new FileError({ file, line: 0, message: "The file cannot be read" });
  }
}

function isDirectory(dir: string): boolean {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function entriesOf(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    throw new FileError({ file: dir, line: 0, message: "The folder cannot be read" });
  }
}

/**
 * The project's tracking.yaml added to the pack's. It can add endpoints, identifying names and events
 * out of reach, and never remove one: the engine's names are always kept, as a pack may add safety
 * words and never remove them. An endpoint id the pack has is refused.
 */
function overlayTracking(base: LoadedTracking | null, file: string): LoadedTracking {
  const parsed = parseStructured(file, readText(file));
  const added = validateFile(file, parsed, TrackingPackFileSchema);
  const extra = trackingFrom(added);
  const known = new Set((base?.endpoints ?? []).map((endpoint) => endpoint.id));
  for (const [index, endpoint] of extra.endpoints.entries()) {
    if (known.has(endpoint.id)) {
      throw new FileError({
        file,
        line: parsed.lineOf(["endpoints", index, "id"]),
        message: `${endpoint.id} is already defined in the pack's tracking.yaml`,
      });
    }
  }
  const outOfReach: Record<string, Record<string, string[]>> = {};
  for (const source of [base?.outOfReach ?? {}, extra.outOfReach]) {
    for (const [reason, byPlatform] of Object.entries(source)) {
      outOfReach[reason] ??= {};
      const merged = outOfReach[reason];
      for (const [platform, events] of Object.entries(byPlatform)) {
        merged[platform] = [...new Set([...(merged[platform] ?? []), ...events])];
      }
    }
  }
  return {
    endpoints: [...(base?.endpoints ?? []), ...extra.endpoints],
    identifying: identifyingNames([...(base?.identifying ?? []), ...extra.identifying]),
    outOfReach,
  };
}

/** A rule with `proposed_by` runs only when its stamp matches the rule as it now stands. */
function checkApproval(file: string, id: string): void {
  const parsed = parseStructured(file, readText(file));
  const data = parsed.data as Record<string, unknown> | null;
  if (data === null || typeof data !== "object" || data.proposed_by === undefined) return;
  const status = stampStatus(data.approved, contentHash(data, ["regression", "approved"]));
  if (status === "approved") return;
  const message =
    status === "unapproved"
      ? "This rule was proposed with a model's help and is not approved."
      : "This rule was changed after it was approved.";
  throw new FileError({
    file,
    ruleId: id,
    line: parsed.lineOf(["proposed_by"]),
    message: `${message} Read it, then: meyar rules approve ${id}`,
  });
}

/**
 * The pack with the project's own rules added. A project folder with no meyar-rules/ gives back the
 * same pack object. Rules come after the pack's; an element or a rule id the pack has is refused.
 * Reads files only.
 */
export function withProjectRules(pack: LoadedPack, projectDir: string): LoadedPack {
  const root = path.join(projectDir, RULES_DIR_NAME);
  if (!fs.existsSync(root)) return pack;
  if (!isDirectory(root)) {
    throw new FileError({ file: root, line: 0, message: `${RULES_DIR_NAME} must be a folder` });
  }

  const elements = new Map<string, ElementDefinition>(pack.elements);
  const elementsFile = path.join(root, "elements.yaml");
  if (fs.existsSync(elementsFile)) {
    const parsed = parseStructured(elementsFile, readText(elementsFile));
    const data = validateFile(elementsFile, parsed, ElementsFileSchema);
    let owned = 0;
    for (const [id, definition] of Object.entries(data.elements)) {
      const line = parsed.lineOf(["elements", id]);
      if (isOwnElement(id)) {
        owned += 1;
        if (owned > MAX_OWN_ELEMENTS) {
          throw new FileError({
            file: elementsFile,
            line,
            message: `${id} is own element ${owned}: a project names at most ${MAX_OWN_ELEMENTS}. Remove one, or move it out of elements.yaml`,
          });
        }
      }
      if (pack.elements.has(id)) {
        throw new FileError({
          file: elementsFile,
          line,
          message: `${id} is already defined in the pack's elements.yaml`,
        });
      }
      if (pack.constants.has(id)) {
        throw new FileError({
          file: elementsFile,
          line,
          message: `${id} is a constant of pack.yaml`,
        });
      }
      elements.set(id, definition);
    }
  }

  // The layout of a pack's folder: rules/*.yaml beside elements.yaml. A rule file placed directly in
  // meyar-rules/ is refused, so a misplaced rule is never silently skipped.
  for (const entry of entriesOf(root)) {
    if (
      entry.name === "elements.yaml" ||
      entry.name === "rules" ||
      entry.name === "tracking.yaml"
    ) {
      continue;
    }
    if (entry.name.endsWith(".yaml")) {
      throw new FileError({
        file: path.join(root, entry.name),
        line: 0,
        message: `Put a rule in the rules/ folder: ${RULES_DIR_NAME}/rules/${entry.name}`,
      });
    }
  }
  const rulesDir = path.join(root, "rules");
  const files: string[] = [];
  if (fs.existsSync(rulesDir)) {
    if (!isDirectory(rulesDir)) {
      throw new FileError({ file: rulesDir, line: 0, message: "rules must be a folder" });
    }
    for (const entry of entriesOf(rulesDir)
      .map((item) => item.name)
      .sort()) {
      const file = path.join(rulesDir, entry);
      if (!entry.endsWith(".yaml")) {
        throw new FileError({ file, line: 0, message: "Rule files end in .yaml" });
      }
      files.push(file);
    }
  }

  const packRuleFile = new Map(pack.rules.map((rule) => [rule.id, rule.file] as const));
  const overlayFile = new Map<string, string>();
  const rules: LoadedRule[] = [];
  for (const file of files) {
    const rule = loadRule(file, elements, pack.constants, "project");
    const earlier = packRuleFile.get(rule.id) ?? overlayFile.get(rule.id);
    if (earlier !== undefined) {
      throw new FileError({
        file,
        ruleId: rule.id,
        line: 1,
        message: `The rule is already defined in ${earlier}`,
      });
    }
    overlayFile.set(rule.id, file);
    checkApproval(file, rule.id);
    rules.push(rule);
  }

  const trackingFile = path.join(root, "tracking.yaml");
  const tracking = fs.existsSync(trackingFile)
    ? overlayTracking(pack.tracking ?? null, trackingFile)
    : (pack.tracking ?? null);
  return { ...pack, elements, rules: [...pack.rules, ...rules], tracking };
}
