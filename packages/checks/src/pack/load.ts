import fs from "node:fs";
import path from "node:path";
import { type ExploreHints, loadExploreHints } from "../explore/hints.js";
import { type Expr, ExpressionError, namesIn, parseExpression } from "../expr/expr.js";
import { FileError, type ParsedFile, parseStructured, validateFile } from "../files.js";
import {
  CALL_READINGS,
  HAS_VALUE,
  HAS_ZERO,
  type Measure,
  READINGS,
  STATIC_TYPES,
} from "../measure.js";
import type { AppliesTo, Severity, Stage } from "../profile.js";
import { loadTemplates, type ScenarioTemplate } from "../scenarios/template.js";
import { type LoadedTracking, TrackingPackFileSchema, trackingFrom } from "../signals/endpoints.js";
import { type Area, prefixOf } from "./areas.js";
import { isOwnElement, OWN_PREFIX } from "./own-elements.js";
import {
  type ElementDefinition,
  ElementsFileSchema,
  type GatewayFile,
  GatewaysFileSchema,
  type PackFile,
  PackFileSchema,
  type RuleFile,
  RuleFileSchema,
  toAppliesTo,
} from "./schema.js";

export type ParsedExpect =
  | { readonly kind: "equals"; readonly expr: Expr; readonly within: number }
  | { readonly kind: "not_equals"; readonly expr: Expr; readonly within: number }
  | { readonly kind: "at_least"; readonly expr: Expr }
  | { readonly kind: "at_most"; readonly expr: Expr };

export type IfAbsent = "fail" | "zero" | "not_applicable";

export type NeedLayer = "static" | "browser" | "signal" | "call";

/** An element a rule needs, and what its absence or a zero reading means for the rule. */
export interface LoadedNeed {
  readonly element: string;
  /**
   * `static` elements are read from the served HTML; `signal` elements are counts over the whole run
   * and `call` ids are the map's named calls (spec 008); the rest need the browser and a mapped locator.
   */
  readonly layer: NeedLayer;
  readonly ifAbsent: IfAbsent;
  readonly ifZero: "not_applicable" | null;
}

export interface LoadedRule {
  readonly id: string;
  readonly file: string;
  readonly title: RuleFile["title"];
  readonly needs: readonly LoadedNeed[];
  readonly measure: { readonly element: string; readonly as: Measure };
  readonly expect: ParsedExpect;
  readonly severity: Severity;
  readonly severityByStage: Readonly<Partial<Record<Stage, Severity>>>;
  readonly appliesTo: AppliesTo;
  readonly legal: boolean;
  readonly source: string | null;
  /** `project` for a rule in the project's meyar-rules/ folder, `pack` for one a bundled or developer pack ships. */
  readonly origin: RuleOrigin;
  /** The developer's regression note, present only on a project rule that carries one. */
  readonly regression: {
    readonly from: string;
    readonly bugPresent: boolean;
    readonly on: string;
  } | null;
}

export type RuleOrigin = "pack" | "project";

/** The keys only a rule in the project's meyar-rules/ folder may carry. */
const PROJECT_ONLY_KEYS = ["proposed_by", "regression", "approved"] as const;

export interface LoadedPack {
  readonly dir: string;
  readonly id: string;
  readonly version: string;
  readonly countries: readonly string[];
  readonly currency: string;
  readonly constants: ReadonlyMap<string, number>;
  readonly elements: ReadonlyMap<string, ElementDefinition>;
  readonly rules: readonly LoadedRule[];
  /** The journeys the pack can propose, from its scenarios/ folder. */
  readonly templates: readonly ScenarioTemplate[];
  /**
   * The pack's explore.yaml, or null when it has none. Optional so that a pack built by hand, as some
   * tests build one, need not carry it.
   */
  readonly exploreHints?: ExploreHints | null;
  /** The pack's tracking.yaml, or null when it has none. Optional, as exploreHints is. */
  readonly tracking?: LoadedTracking | null;
  /** The areas pack.yaml names, in file order; an empty list when it names none. Optional, as exploreHints is. */
  readonly areas?: readonly Area[];
  /**
   * The gateways gateways.yaml lists (published test cards and codes, with sources); an empty list when
   * the pack has no such file. Optional, as exploreHints is, so a pack built by hand need not carry it.
   */
  readonly gateways?: readonly GatewayFile[];
}

function readText(file: string): string {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    throw new FileError({ file, line: 0, message: "The file cannot be read" });
  }
}

function parseExpect(
  file: string,
  parsed: ParsedFile,
  rule: RuleFile,
): { expect: ParsedExpect; sources: { path: string[]; expr: Expr }[] } {
  const compile = (key: string, text: string): Expr => {
    try {
      return parseExpression(text);
    } catch (error) {
      const detail =
        error instanceof ExpressionError
          ? `${error.message} (at character ${error.offset + 1})`
          : "Invalid";
      throw new FileError({
        file,
        ruleId: rule.id,
        line: parsed.lineOf(["expect", key]),
        message: `expect.${key}: ${detail}`,
      });
    }
  };
  const expect = rule.expect;
  if ("equals" in expect) {
    const expr = compile("equals", expect.equals);
    return {
      expect: { kind: "equals", expr, within: expect.within ?? 0 },
      sources: [{ path: ["expect", "equals"], expr }],
    };
  }
  if ("not_equals" in expect) {
    const expr = compile("not_equals", expect.not_equals);
    return {
      expect: { kind: "not_equals", expr, within: expect.within ?? 0 },
      sources: [{ path: ["expect", "not_equals"], expr }],
    };
  }
  if ("at_least" in expect) {
    const expr = compile("at_least", expect.at_least);
    return {
      expect: { kind: "at_least", expr },
      sources: [{ path: ["expect", "at_least"], expr }],
    };
  }
  const expr = compile("at_most", expect.at_most);
  return { expect: { kind: "at_most", expr }, sources: [{ path: ["expect", "at_most"], expr }] };
}

/** A built-in call id: `call.*`, named in the project's map rather than in elements.yaml. */
function isCallId(id: string): boolean {
  return id.startsWith("call.");
}

/**
 * The readings an id can give: a call's are built in, any other id reads the type of its elements.yaml
 * entry. Null for an id that is defined nowhere.
 */
function readingsOf(
  elements: ReadonlyMap<string, ElementDefinition>,
  id: string,
): readonly Measure[] | null {
  if (isCallId(id)) return CALL_READINGS;
  const definition = elements.get(id);
  return definition === undefined ? null : READINGS[definition.type];
}

/** An element that is not defined is reported where the rule is checked; until then it counts as a browser one. */
function layerOf(elements: ReadonlyMap<string, ElementDefinition>, id: string): NeedLayer {
  if (isCallId(id)) return "call";
  const definition = elements.get(id);
  if (definition?.type === "signal") return "signal";
  return definition !== undefined && STATIC_TYPES.has(definition.type) ? "static" : "browser";
}

/** Loads one rule file. `origin` says whether it came from a pack or from the project's meyar-rules/ folder. */
export function loadRule(
  file: string,
  elements: ReadonlyMap<string, ElementDefinition>,
  constants: ReadonlyMap<string, number>,
  origin: RuleOrigin = "pack",
): LoadedRule {
  return loadRuleText(file, readText(file), elements, constants, origin);
}

/** Loads one rule from its text; `file` names it for the messages and for the one-rule-per-file check. Reads nothing. */
export function loadRuleText(
  file: string,
  text: string,
  elements: ReadonlyMap<string, ElementDefinition>,
  constants: ReadonlyMap<string, number>,
  origin: RuleOrigin = "pack",
): LoadedRule {
  const parsed = parseStructured(file, text);
  const rule = validateFile(file, parsed, RuleFileSchema);
  const fail = (key: PropertyKey[], message: string): never => {
    throw new FileError({ file, ruleId: rule.id, line: parsed.lineOf(key), message });
  };
  if (origin === "pack") {
    for (const key of PROJECT_ONLY_KEYS) {
      if (rule[key] !== undefined) {
        fail([key], `${key}: only a rule in the project's meyar-rules/ folder carries ${key}`);
      }
    }
  }

  const expectedName = `${rule.id}.yaml`;
  if (path.basename(file) !== expectedName) {
    fail(["id"], `one rule per file, and the file is named after the rule: ${expectedName}`);
  }

  const needs: LoadedNeed[] = rule.needs.map((need) =>
    typeof need === "string"
      ? { element: need, layer: layerOf(elements, need), ifAbsent: "fail", ifZero: null }
      : {
          element: need.element,
          layer: layerOf(elements, need.element),
          ifAbsent: need.if_absent ?? "fail",
          ifZero: need.if_zero ?? null,
        },
  );
  const ids = needs.map((need) => need.element);
  for (const [index, need] of needs.entries()) {
    if (ids.indexOf(need.element) !== index)
      fail(["needs", index], `${need.element} is listed twice`);
  }
  const measuredId = typeof rule.measure === "string" ? rule.measure : rule.measure.element;
  if (!ids.includes(measuredId)) {
    fail(["measure"], `measure ${measuredId} is not in needs`);
  }
  const allowed = readingsOf(elements, measuredId);
  if (allowed === null) {
    fail(["measure"], `${measuredId} is not defined in elements.yaml`);
  }
  const measuredKind = isCallId(measuredId)
    ? "a call"
    : `type ${(elements.get(measuredId) as ElementDefinition).type}`;
  const measure: { element: string; as: Measure } = {
    element: measuredId,
    as:
      typeof rule.measure === "string"
        ? ((allowed as readonly Measure[])[0] as Measure)
        : rule.measure.as,
  };
  if (!(allowed as readonly Measure[]).includes(measure.as)) {
    fail(
      ["measure"],
      `${measuredId} has ${measuredKind}; it can be measured as ${(allowed as readonly Measure[]).join(", ")}`,
    );
  }
  if (measure.as === "order" && (elements.get(measuredId) as ElementDefinition).many !== true) {
    fail(["measure"], "order reads the prices of a list: the element needs many: true");
  }

  const { expect, sources } = parseExpect(file, parsed, rule);
  const named = new Set<string>();
  for (const source of sources) {
    for (const name of namesIn(source.expr)) {
      if (!ids.includes(name) && !constants.has(name)) {
        fail(source.path, `${name} is neither in needs nor a constant of pack.yaml`);
      }
      named.add(name);
    }
  }

  for (const [index, need] of needs.entries()) {
    const definition = elements.get(need.element);
    if (definition === undefined && isCallId(need.element)) {
      // A call has no zero reading and carries no number an expression can use.
      if (named.has(need.element)) {
        fail(
          ["needs", index],
          `${need.element} is a call: rules can only use the number of a money, count or field element`,
        );
      }
      if (need.ifZero !== null || need.ifAbsent === "zero") {
        fail(["needs", index], `${need.element} is a call, which has no zero reading`);
      }
      continue;
    }
    if (definition === undefined) {
      fail(["needs", index], `${need.element} is not defined in elements.yaml`);
      continue;
    }
    const valued =
      (measure.as === "value" && need.element === measure.element) || named.has(need.element);
    if (valued && !HAS_VALUE.has(definition.type)) {
      fail(
        ["needs", index],
        `${need.element} has type ${definition.type}; rules can only use the number of a money, count or field element`,
      );
    }
    if (!HAS_ZERO.has(definition.type) && (need.ifZero !== null || need.ifAbsent === "zero")) {
      fail(["needs", index], `${need.element} is not money or a count, so it has no zero reading`);
    }
    if (measure.as === "present" && need.element === measure.element && need.ifAbsent !== "fail") {
      fail(
        ["needs", index],
        "a rule that measures presence decides absence itself: leave if_absent out",
      );
    }
  }

  return {
    id: rule.id,
    file,
    title: rule.title,
    needs,
    measure,
    expect,
    severity: rule.severity,
    severityByStage: rule.severity_by_stage ?? {},
    appliesTo: toAppliesTo(rule.applies_to),
    legal: rule.legal === true,
    source: rule.source ?? null,
    origin,
    regression:
      rule.regression === undefined
        ? null
        : {
            from: rule.regression.from,
            bugPresent: rule.regression.bug_present,
            on: rule.regression.on,
          },
  };
}

/**
 * Loads a pack folder: pack.yaml, elements.yaml and rules/*.yaml, one rule per file. Any problem
 * stops the run before a store is visited and names the file, the rule and the line.
 */
export function loadPack(dir: string): LoadedPack {
  const packFile = path.join(dir, "pack.yaml");
  const packParsed = parseStructured(packFile, readText(packFile));
  const pack: PackFile = validateFile(packFile, packParsed, PackFileSchema);
  const constants = new Map(Object.entries(pack.constants ?? {}));

  const elementsFile = path.join(dir, "elements.yaml");
  const elementsParsed = parseStructured(elementsFile, readText(elementsFile));
  const elementsData = validateFile(elementsFile, elementsParsed, ElementsFileSchema);
  const elements = new Map(Object.entries(elementsData.elements));
  for (const name of elements.keys()) {
    if (isOwnElement(name)) {
      throw new FileError({
        file: elementsFile,
        line: elementsParsed.lineOf(["elements", name]),
        message: `${name} starts with ${OWN_PREFIX}, which belongs to a project: a pack cannot define it`,
      });
    }
    if (isCallId(name)) {
      throw new FileError({
        file: elementsFile,
        line: elementsParsed.lineOf(["elements", name]),
        message: `${name} is a built-in call: a call is named in the project's map, not in elements.yaml`,
      });
    }
    if (constants.has(name)) {
      throw new FileError({ file: elementsFile, line: 0, message: `${name} is also a constant` });
    }
  }

  const rulesDir = path.join(dir, "rules");
  let names: string[];
  try {
    names = fs.readdirSync(rulesDir).sort();
  } catch {
    throw new FileError({ file: rulesDir, line: 0, message: "The rules folder cannot be read" });
  }
  const rules: LoadedRule[] = [];
  const seen = new Map<string, string>();
  for (const name of names) {
    const file = path.join(rulesDir, name);
    if (!name.endsWith(".yaml")) {
      throw new FileError({ file, line: 0, message: "Rule files end in .yaml" });
    }
    const rule = loadRule(file, elements, constants);
    const earlier = seen.get(rule.id);
    if (earlier !== undefined) {
      throw new FileError({
        file,
        ruleId: rule.id,
        line: 1,
        message: `The rule is already defined in ${earlier}`,
      });
    }
    seen.set(rule.id, file);
    rules.push(rule);
  }

  checkAreaIds(packFile, packParsed, pack.areas, rules);
  const templates = loadTemplates(dir);
  return {
    dir,
    id: pack.id,
    version: pack.version,
    countries: pack.countries,
    currency: pack.currency,
    constants,
    elements,
    rules,
    templates,
    exploreHints: loadExploreHints(dir, elements, templates),
    tracking: loadTracking(dir),
    areas: pack.areas ?? [],
    gateways: loadGateways(dir),
  };
}

/**
 * An area whose id is a rule prefix must hold that prefix. Otherwise the prefix would fall in an area
 * of its own with the same id, and two areas would share one id.
 */
function checkAreaIds(
  file: string,
  parsed: ParsedFile,
  areas: PackFile["areas"],
  rules: readonly LoadedRule[],
): void {
  if (areas === undefined) return;
  const prefixes = new Set(rules.map((rule) => prefixOf(rule.id)));
  areas.forEach((area, index) => {
    if (!prefixes.has(area.id) || area.rules.includes(area.id)) return;
    const owner = areas.find((other) => other.rules.includes(area.id));
    const where = owner === undefined ? "no area" : `the area ${owner.id}`;
    throw new FileError({
      file,
      line: parsed.lineOf(["areas", index, "id"]),
      message: `area ${area.id} has the rule prefix ${area.id}, which belongs to ${where}: add ${area.id} to the rules of area ${area.id}, or rename the area`,
    });
  });
}

/** The pack's optional tracking.yaml, or null. A problem names the file and the line. */
function loadTracking(dir: string): LoadedTracking | null {
  const file = path.join(dir, "tracking.yaml");
  if (!fs.existsSync(file)) return null;
  const parsed = parseStructured(file, readText(file));
  return trackingFrom(validateFile(file, parsed, TrackingPackFileSchema));
}

/** The pack's optional gateways.yaml, or an empty list. A problem names the file and the line. */
function loadGateways(dir: string): readonly GatewayFile[] {
  const file = path.join(dir, "gateways.yaml");
  if (!fs.existsSync(file)) return [];
  const parsed = parseStructured(file, readText(file));
  return validateFile(file, parsed, GatewaysFileSchema).gateways;
}
