import fs from "node:fs";
import { FileError, type ParsedFile, parseStructured } from "../files.js";

/**
 * The answer-shape checker (spec 008, research 8). A shape file holds a small subset of JSON Schema: the fields the
 * frontend reads are there, with the right type. Anything else a schema could say is refused at load, so a shape
 * never silently checks less than its author meant. The report carries paths and counts, never a value from the
 * answer.
 */

/** The longest answer, in bytes, that is checked; a longer one is not checked. */
export const MAX_SHAPE_ANSWER_BYTES = 1024 * 1024;
/** The deepest nesting of shape levels a shape file may hold; the root is level 1. */
export const MAX_SHAPE_DEPTH = 6;
/** The most failing paths a result lists. */
export const MAX_SHAPE_PATHS = 20;

const SHAPE_TYPES = ["object", "array", "string", "number", "integer", "boolean", "null"] as const;
export type ShapeType = (typeof SHAPE_TYPES)[number];

/** The keywords a shape may use. Any other keyword is refused when the file is loaded. */
const KEYWORDS: ReadonlySet<string> = new Set(["type", "required", "properties", "items"]);

export interface Shape {
  readonly type?: ShapeType | readonly ShapeType[];
  readonly required?: readonly string[];
  readonly properties?: Readonly<Record<string, Shape>>;
  readonly items?: Shape;
}

export interface ShapeResult {
  /** How many fields were missing or of the wrong type. */
  readonly errors: number;
  /** The JSON paths of the first failing fields, at most `MAX_SHAPE_PATHS`. */
  readonly paths: readonly string[];
}

/**
 * Reads a shape file. A file that cannot be read, is not JSON or YAML, or uses a keyword the subset does not know,
 * or nests deeper than `MAX_SHAPE_DEPTH`, stops the load with a `FileError` that names the file (and the line).
 */
export function loadShape(file: string): Shape {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    throw new FileError({ file, line: 0, message: "The shape file cannot be read" });
  }
  const parsed = parseStructured(file, text);
  if (!isPlainObject(parsed.data)) {
    throw new FileError({ file, line: parsed.lineOf([]), message: "A shape must be an object" });
  }
  return readShape(file, parsed, parsed.data, [], 1);
}

function readShape(
  file: string,
  parsed: ParsedFile,
  node: unknown,
  at: readonly PropertyKey[],
  depth: number,
): Shape {
  const line = (path: readonly PropertyKey[]): number => parsed.lineOf(path);
  if (depth > MAX_SHAPE_DEPTH) {
    throw new FileError({
      file,
      line: line(at),
      message: `The shape nests deeper than ${MAX_SHAPE_DEPTH} levels`,
    });
  }
  if (!isPlainObject(node)) {
    throw new FileError({ file, line: line(at), message: "A shape level must be an object" });
  }
  for (const keyword of Object.keys(node)) {
    if (!KEYWORDS.has(keyword)) {
      throw new FileError({
        file,
        line: line([...at, keyword]),
        message: `The keyword "${keyword}" is not supported; a shape may use type, required, properties and items`,
      });
    }
  }
  const shape: {
    type?: ShapeType | readonly ShapeType[];
    required?: readonly string[];
    properties?: Record<string, Shape>;
    items?: Shape;
  } = {};
  if (node.type !== undefined) {
    const types = Array.isArray(node.type) ? node.type : [node.type];
    const valid =
      types.length > 0 &&
      types.every((t) => isShapeType(t)) &&
      new Set(types).size === types.length;
    if (!valid) {
      throw new FileError({
        file,
        line: line([...at, "type"]),
        message: `type must be one of ${SHAPE_TYPES.join(", ")}, or a list of them with no repeats`,
      });
    }
    shape.type = Array.isArray(node.type) ? (node.type as ShapeType[]) : (node.type as ShapeType);
  }
  if (node.required !== undefined) {
    if (!Array.isArray(node.required) || !node.required.every((r) => typeof r === "string")) {
      throw new FileError({
        file,
        line: line([...at, "required"]),
        message: "required must be a list of field names",
      });
    }
    shape.required = node.required as string[];
  }
  if (node.properties !== undefined) {
    if (!isPlainObject(node.properties)) {
      throw new FileError({
        file,
        line: line([...at, "properties"]),
        message: "properties must be an object",
      });
    }
    const properties: Record<string, Shape> = {};
    for (const name of Object.keys(node.properties)) {
      properties[name] = readShape(
        file,
        parsed,
        node.properties[name],
        [...at, "properties", name],
        depth + 1,
      );
    }
    shape.properties = properties;
  }
  if (node.items !== undefined) {
    shape.items = readShape(file, parsed, node.items, [...at, "items"], depth + 1);
  }
  return shape;
}

/** Counts the fields of `value` that are missing or of the wrong type, and lists the first paths that failed. */
export function checkShape(shape: Shape, value: unknown): ShapeResult {
  const found: { errors: number; paths: string[] } = { errors: 0, paths: [] };
  walk(shape, value, "$", found);
  return { errors: found.errors, paths: found.paths };
}

function walk(
  shape: Shape,
  value: unknown,
  path: string,
  found: { errors: number; paths: string[] },
): void {
  if (shape.type !== undefined && !matchesType(shape.type, value)) {
    fail(path, found);
    return;
  }
  if (shape.required !== undefined && isPlainObject(value)) {
    for (const name of shape.required) {
      if (!Object.hasOwn(value, name)) fail(childPath(path, name), found);
    }
  }
  if (shape.properties !== undefined && isPlainObject(value)) {
    for (const [name, child] of Object.entries(shape.properties)) {
      if (Object.hasOwn(value, name)) {
        walk(child, value[name], childPath(path, name), found);
      }
    }
  }
  if (shape.items !== undefined && Array.isArray(value)) {
    const items = shape.items;
    value.forEach((item, index) => {
      walk(items, item, `${path}[${index}]`, found);
    });
  }
}

function fail(path: string, found: { errors: number; paths: string[] }): void {
  found.errors += 1;
  if (found.paths.length < MAX_SHAPE_PATHS) found.paths.push(path);
}

/**
 * Checks a response body against a shape. Only a JSON answer (a content type that names JSON) under
 * `MAX_SHAPE_ANSWER_BYTES` is checked; any other answer returns null, which means "not checked". An answer that is
 * not valid JSON counts as one error at `$`. The parser's own message is never kept: it can quote the answer.
 */
export function checkAnswer(
  shape: Shape,
  contentType: string | null,
  bodyText: string,
): ShapeResult | null {
  if (contentType === null || !contentType.toLowerCase().includes("json")) return null;
  if (Buffer.byteLength(bodyText, "utf8") >= MAX_SHAPE_ANSWER_BYTES) return null;
  let json: unknown;
  try {
    json = JSON.parse(bodyText);
  } catch {
    return { errors: 1, paths: ["$"] };
  }
  return checkShape(shape, json);
}

function matchesType(type: ShapeType | readonly ShapeType[], value: unknown): boolean {
  const types = Array.isArray(type) ? type : [type];
  for (const t of types) {
    if (typeIs(t, value)) return true;
  }
  return false;
}

function typeIs(type: ShapeType, value: unknown): boolean {
  switch (type) {
    case "object":
      return isPlainObject(value);
    case "array":
      return Array.isArray(value);
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "boolean":
      return typeof value === "boolean";
    case "null":
      return value === null;
  }
}

/** A path segment for a field: `.name` when the name is a plain word, else `["name"]`. The name comes from the shape. */
function childPath(path: string, name: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/u.test(name)
    ? `${path}.${name}`
    : `${path}[${JSON.stringify(name)}]`;
}

function isShapeType(value: unknown): value is ShapeType {
  return typeof value === "string" && (SHAPE_TYPES as readonly string[]).includes(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
