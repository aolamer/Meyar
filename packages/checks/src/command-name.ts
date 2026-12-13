import { PRODUCT_NAME } from "./product.js";

/** The npm package name. Scoped, so the one-off form must name it in full. */
const PACKAGE_NAME = "@aolamer/meyar";

/** How the person started Meyar: from a global install, from their project, or through npx once. */
export type CommandForm = "global" | "project" | "one-off";

export interface CommandStart {
  /** The path the process was started with (process.argv[1]), before links are followed. */
  readonly entry: string | undefined;
  /** The folder the command was run in. */
  readonly cwd: string;
  /** The version in Meyar's own package.json. */
  readonly version: string;
}

/** Splits a path on either slash so Windows paths compare the same way as POSIX ones. */
function segmentsOf(path: string): readonly string[] {
  return path
    .replace(/\\/g, "/")
    .split("/")
    .filter((segment) => segment !== "");
}

/** Windows drive letters are case-insensitive, so a path with one is compared without case. */
function hasDriveLetter(path: string): boolean {
  return /^[a-zA-Z]:/.test(path);
}

function isPrefixOf(prefix: readonly string[], whole: readonly string[], fold: boolean): boolean {
  if (prefix.length > whole.length) return false;
  return prefix.every((segment, i) => {
    const other = whole[i] ?? "";
    return fold ? segment.toLowerCase() === other.toLowerCase() : segment === other;
  });
}

/** npm keeps one-off packages in `<cache>/_npx/<hash>/node_modules/...`. */
function isOneOff(entry: readonly string[]): boolean {
  return entry.some((segment, i) => segment === "_npx" && i + 1 < entry.length);
}

/**
 * A project install is an entry inside a node_modules folder whose parent is the cwd or a
 * folder above it. Anything else, including a global install, counts as global.
 */
function isProjectInstall(entry: string, cwd: string): boolean {
  const fold = hasDriveLetter(entry) || hasDriveLetter(cwd);
  const entrySegments = segmentsOf(entry);
  const cwdSegments = segmentsOf(cwd);
  return entrySegments.some((segment, i) => {
    if (segment !== "node_modules") return false;
    return isPrefixOf(entrySegments.slice(0, i), cwdSegments, fold);
  });
}

/** Decides which form of the command the person ran, so the printed command works for them. */
export function commandForm(start: CommandStart): CommandForm {
  if (start.entry === undefined) return "global";
  const entrySegments = segmentsOf(start.entry);
  if (isOneOff(entrySegments)) return "one-off";
  if (isProjectInstall(start.entry, start.cwd)) return "project";
  return "global";
}

/** The command to print for the person, in the form they used. */
export function commandName(start: CommandStart): string {
  switch (commandForm(start)) {
    case "global":
      return PRODUCT_NAME;
    case "project":
      return `npx ${PRODUCT_NAME}`;
    case "one-off":
      return `npx ${PACKAGE_NAME}@${start.version}`;
  }
}

/**
 * The words the parser reads after `meyar`, as the first word of a command line. A test checks
 * this list against COMMAND_OPTIONS and the parser, so a printed command must be one of them.
 */
export const COMMAND_WORDS = [
  "run",
  "inspect",
  "init",
  "map",
  "map-check",
  "scenarios",
  "explore",
  "setup",
  "research",
  "watch",
  "orders",
  "ai",
  "dashboard",
  "proposals",
  "rules",
  "personas",
  "tracking",
  "pack",
  "helper",
  "skill",
  "mcp",
] as const;

const COMMAND_STARTS = ["--help", "--version", ...COMMAND_WORDS].join("|");

/**
 * `meyar` as the program's name: one space, then a flag or a command word. It is not replaced
 * after `npx `, nor when a letter, digit or one of `/ @ . - _ :` is in front of it, so a scope,
 * a path, a file name or a `meyar-` name stays.
 */
const PROGRAM_NAME_IN_TEXT = new RegExp(
  `(?<![\\p{L}\\p{N}/@.\\-_:])(?<!npx )meyar (?=(?:${COMMAND_STARTS})(?![\\p{L}\\p{N}_-]))`,
  "gu",
);

/**
 * Replaces the program's name in printed text with the name the person runs, so a printed
 * command works for them. A text that has been through once is unchanged: the new name is never
 * a `meyar` after `npx ` or `/`, which the pattern skips.
 */
export function withCommandName(text: string, name: string): string {
  if (name === PRODUCT_NAME) return text;
  return text.replace(PROGRAM_NAME_IN_TEXT, () => `${name} `);
}
