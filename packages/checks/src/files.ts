import { type Document, isMap, isSeq, LineCounter, type Node, parseDocument } from "yaml";
import type { ZodType } from "zod";

/** A problem in a file the developer or a contributor wrote; names the file, the rule and the line. */
export class FileError extends Error {
  readonly file: string;
  readonly ruleId: string | null;
  /** 1-based line, or 0 when no line applies. */
  readonly line: number;

  constructor(fields: { file: string; ruleId?: string | null; line: number; message: string }) {
    const ruleId = fields.ruleId ?? null;
    const where = `${fields.file}${fields.line > 0 ? `:${fields.line}` : ""}`;
    super(`${where}: ${ruleId === null ? "" : `rule ${ruleId}: `}${fields.message}`);
    this.name = "FileError";
    this.file = fields.file;
    this.ruleId = ruleId;
    this.line = fields.line;
  }
}

export interface ParsedFile {
  readonly data: unknown;
  /** The line of the node at a path inside the data, or of the nearest parent that exists. */
  lineOf(path: readonly PropertyKey[]): number;
}

function nodeLine(node: unknown, lineCounter: LineCounter, fallback: number): number {
  const range = (node as Node | null | undefined)?.range;
  return range ? lineCounter.linePos(range[0]).line : fallback;
}

/** Reads YAML or JSON (JSON is YAML) and remembers where every node is. Duplicate keys are errors. */
export function parseStructured(file: string, text: string): ParsedFile {
  const lineCounter = new LineCounter();
  const doc: Document.Parsed = parseDocument(text, { lineCounter, uniqueKeys: true });
  const first = doc.errors[0] as (Error & { pos?: [number, number]; code?: string }) | undefined;
  if (first !== undefined) {
    const line = first.pos === undefined ? 1 : lineCounter.linePos(first.pos[0]).line;
    const detail =
      first.code === "DUPLICATE_KEY" ? "A key appears twice" : "Not valid YAML or JSON";
    throw new FileError({ file, line, message: detail });
  }
  let data: unknown;
  try {
    data = doc.toJS();
  } catch {
    throw new FileError({ file, line: 1, message: "An alias is unknown or expands too far" });
  }
  const lineOf = (path: readonly PropertyKey[]): number => {
    let node: unknown = doc.contents;
    for (const segment of path) {
      let next: unknown;
      if (isMap(node) && typeof segment === "string" && node.has(segment)) {
        next = node.get(segment, true);
      } else if (isSeq(node) && typeof segment === "number" && segment < node.items.length) {
        next = node.items[segment];
      } else {
        break;
      }
      if (next === null || next === undefined) break;
      node = next;
    }
    return nodeLine(node, lineCounter, 1);
  };
  return { data, lineOf };
}

/** Validates parsed data; the first problem is reported with its path and line. */
export function validateFile<T>(
  file: string,
  parsed: ParsedFile,
  schema: ZodType<T>,
  ruleId?: string | null,
): T {
  const result = schema.safeParse(parsed.data);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const path = issue?.path ?? [];
  const at = path.length === 0 ? "" : `${path.join(".")}: `;
  throw new FileError({
    file,
    ruleId,
    line: parsed.lineOf(path),
    message: `${at}${issue?.message ?? "Invalid"}`,
  });
}
