import fs from "node:fs";
import path from "node:path";
import { type Document, isMap, isSeq, LineCounter, type Node, parseDocument } from "yaml";
import type { Rule, RulePack } from "./schema.js";
import { PackFileSchema, RuleSchema } from "./schema.js";

export class RulePackError extends Error {
  readonly file: string;
  readonly ruleId: string | null;
  /** 1-based line of the offending node, or 0 when no node exists. */
  readonly line: number;

  constructor(fields: {
    file: string;
    ruleId: string | null;
    line: number;
    message: string;
  }) {
    const where = [
      `${fields.file}${fields.line > 0 ? `:${fields.line}` : ""}`,
      fields.ruleId === null ? null : `rule ${fields.ruleId}`,
      fields.message,
    ]
      .filter((part) => part !== null)
      .join(": ");
    super(where);
    this.name = "RulePackError";
    this.file = fields.file;
    this.ruleId = fields.ruleId;
    this.line = fields.line;
  }
}

function nodeLine(node: unknown, lineCounter: LineCounter, fallback: number): number {
  const range = (node as Node | null | undefined)?.range;
  return range ? lineCounter.linePos(range[0]).line : fallback;
}

function lineForPath(
  root: unknown,
  issuePath: PropertyKey[],
  lineCounter: LineCounter,
  fallback: number,
): number {
  let node: unknown = root;
  for (const segment of issuePath) {
    let next: unknown;
    if (isMap(node) && typeof segment === "string" && node.has(segment)) {
      next = node.get(segment, true);
    } else if (
      isSeq(node) &&
      typeof segment === "number" &&
      segment >= 0 &&
      segment < node.items.length
    ) {
      next = node.items[segment];
    } else {
      return nodeLine(node, lineCounter, fallback);
    }
    if (next === null || next === undefined) {
      return nodeLine(node, lineCounter, fallback);
    }
    node = next;
  }
  return nodeLine(node, lineCounter, fallback);
}

function firstLineOfDocError(doc: Document.Parsed, lineCounter: LineCounter): number {
  const error = doc.errors[0] as (Error & { pos?: [number, number] }) | undefined;
  return error?.pos === undefined ? 1 : lineCounter.linePos(error.pos[0]).line;
}

/** Plain data of a parsed document, with aliases resolved. */
function documentData(file: string, doc: Document.Parsed): unknown {
  try {
    return doc.toJS();
  } catch {
    throw new RulePackError({
      file,
      ruleId: null,
      line: 1,
      message: "Invalid YAML: an alias is unknown or expands too far",
    });
  }
}

function describeIssues(issues: readonly { path: PropertyKey[]; message: string }[]): string {
  return issues
    .map((issue) => {
      const at = issue.path.length === 0 ? "" : `${issue.path.join(".")}: `;
      return `${at}${issue.message}`;
    })
    .join("; ");
}

function parseRulesFile(file: string, text: string, seen: Map<string, string>): Rule[] {
  const lineCounter = new LineCounter();
  const doc = parseDocument(text, { lineCounter });
  if (doc.errors.length > 0) {
    throw new RulePackError({
      file,
      ruleId: null,
      line: firstLineOfDocError(doc, lineCounter),
      message: "Invalid YAML",
    });
  }
  const contents = doc.contents;
  if (!isSeq(contents)) {
    throw new RulePackError({
      file,
      ruleId: null,
      line: nodeLine(contents, lineCounter, 1),
      message: "Expected a YAML list of rules",
    });
  }

  const data = documentData(file, doc) as unknown[];
  const rules: Rule[] = [];
  for (const [index, item] of contents.items.entries()) {
    const itemLine = nodeLine(item, lineCounter, 1);
    const raw = (data[index] as { id?: unknown } | null | undefined)?.id;
    const ruleId = typeof raw === "string" || typeof raw === "number" ? String(raw) : null;
    const parsed = RuleSchema.safeParse(data[index]);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new RulePackError({
        file,
        ruleId,
        line: issue
          ? lineForPath(contents, [index, ...issue.path], lineCounter, itemLine)
          : itemLine,
        message: describeIssues(parsed.error.issues),
      });
    }
    const firstFile = seen.get(parsed.data.id);
    if (firstFile !== undefined) {
      throw new RulePackError({
        file,
        ruleId: parsed.data.id,
        line: itemLine,
        message: `Duplicate rule id; first defined in ${firstFile}`,
      });
    }
    seen.set(parsed.data.id, file);
    rules.push(parsed.data);
  }
  return rules;
}

/**
 * Loads a rule pack folder: pack.yaml plus rules/*.yaml. Throws RulePackError,
 * naming file, rule id and line, for anything invalid (FR-037, FR-038).
 */
export function loadRulePack(dir: string): RulePack {
  const packFilePath = path.join(dir, "pack.yaml");
  if (!fs.existsSync(packFilePath)) {
    throw new RulePackError({
      file: packFilePath,
      ruleId: null,
      line: 0,
      message: "pack.yaml not found",
    });
  }

  const packLineCounter = new LineCounter();
  const packDoc = parseDocument(fs.readFileSync(packFilePath, "utf8"), {
    lineCounter: packLineCounter,
  });
  if (packDoc.errors.length > 0) {
    throw new RulePackError({
      file: packFilePath,
      ruleId: null,
      line: firstLineOfDocError(packDoc, packLineCounter),
      message: "Invalid YAML",
    });
  }
  const parsedPack = PackFileSchema.safeParse(documentData(packFilePath, packDoc));
  if (!parsedPack.success) {
    const issue = parsedPack.error.issues[0];
    throw new RulePackError({
      file: packFilePath,
      ruleId: null,
      line: issue ? lineForPath(packDoc.contents, issue.path, packLineCounter, 1) : 1,
      message: issue === undefined ? "Invalid pack.yaml" : describeIssues(parsedPack.error.issues),
    });
  }

  const rulesDir = path.join(dir, "rules");
  const entries = fs.existsSync(rulesDir)
    ? fs
        .readdirSync(rulesDir)
        .filter((name) => name.endsWith(".yaml") || name.endsWith(".yml"))
        .sort()
    : [];

  const seen = new Map<string, string>();
  const rules = entries.flatMap((entry) => {
    const file = path.join(rulesDir, entry);
    return parseRulesFile(file, fs.readFileSync(file, "utf8"), seen);
  });

  if (!rules.some((rule) => rule.enabled)) {
    throw new RulePackError({
      file: rulesDir,
      ruleId: null,
      line: 0,
      message: "The pack has no enabled rule, so a scan would check nothing",
    });
  }

  return { ...parsedPack.data, rules };
}
