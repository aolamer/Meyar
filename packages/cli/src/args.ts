import { parseArgs } from "node:util";

/** The scan options the command line can set. The caller adds the product name. */
export interface ScanInput {
  storeUrl: string;
  outDir?: string;
  packDir?: string;
  model?: string;
  limits?: { maxCostUsd?: number; maxMinutes?: number };
  sandbox?: boolean;
  headed?: boolean;
}

export type ParsedArgs =
  | { kind: "help" }
  | { kind: "version" }
  | { kind: "scan"; input: ScanInput }
  | { kind: "error"; message: string };

const OPTIONS = {
  out: { type: "string", multiple: true },
  pack: { type: "string", multiple: true },
  model: { type: "string", multiple: true },
  "max-cost": { type: "string", multiple: true },
  "max-minutes": { type: "string", multiple: true },
  "no-sandbox": { type: "boolean", multiple: true },
  headed: { type: "boolean", multiple: true },
  help: { type: "boolean", multiple: true },
  version: { type: "boolean", multiple: true },
} as const;

const BOOLEAN_OPTIONS = new Set(["no-sandbox", "headed", "help", "version"]);

const HELP_HINT = "Use --help to see the options.";
const DECIMAL = /^(?:\d+(?:\.\d+)?|\.\d+)$/;
const OPTION_IN_MESSAGE = /'(--?[A-Za-z][A-Za-z-]{0,30})(?: <value>)?'/;

function fail(message: string): ParsedArgs {
  return { kind: "error", message };
}

function positiveDecimal(text: string): number | undefined {
  if (!DECIMAL.test(text)) return undefined;
  const value = Number(text);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

/** Names the option from a parseArgs message only when it is a plain option name. */
function parseFailure(error: unknown): string {
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  const match = error instanceof Error ? OPTION_IN_MESSAGE.exec(error.message) : null;
  const name = match?.[1];
  if (code === "ERR_PARSE_ARGS_UNKNOWN_OPTION") {
    const named = name === undefined ? "Unknown option." : `Unknown option ${name}.`;
    return `${named} ${HELP_HINT}`;
  }
  if (code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE" && name !== undefined) {
    return BOOLEAN_OPTIONS.has(name.replace(/^-+/, ""))
      ? `${name} does not take a value.`
      : `${name} needs a value.`;
  }
  return `The options could not be read. ${HELP_HINT}`;
}

function readFlags(args: readonly string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      strict: true,
      options: OPTIONS,
    });
    return { ok: true as const, values, positionals };
  } catch (error) {
    return { ok: false as const, message: parseFailure(error) };
  }
}

/**
 * Reads the arguments after the program name. Help wins over everything that parses, then
 * version. Messages name the option at fault and never repeat a value the user typed.
 */
export function parseCommandLine(args: readonly string[]): ParsedArgs {
  const read = readFlags(args);
  if (!read.ok) return fail(read.message);
  const { values, positionals } = read;

  if (values.help !== undefined) return { kind: "help" };
  if (values.version !== undefined) return { kind: "version" };

  const given: [string, readonly unknown[] | undefined][] = [
    ["--out", values.out],
    ["--pack", values.pack],
    ["--model", values.model],
    ["--max-cost", values["max-cost"]],
    ["--max-minutes", values["max-minutes"]],
    ["--no-sandbox", values["no-sandbox"]],
    ["--headed", values.headed],
  ];
  for (const [name, list] of given) {
    if (list !== undefined && list.length > 1) return fail(`${name} is given more than once.`);
  }

  const valued: [string, string[] | undefined][] = [
    ["--out", values.out],
    ["--pack", values.pack],
    ["--model", values.model],
    ["--max-cost", values["max-cost"]],
    ["--max-minutes", values["max-minutes"]],
  ];
  for (const [name, list] of valued) {
    const text = list?.[0];
    if (text !== undefined && (text === "" || text.startsWith("--"))) {
      return fail(`${name} needs a value.`);
    }
  }

  if (positionals.length > 1) return fail("Give one store address only.");
  const [storeUrl] = positionals;
  if (storeUrl === undefined || storeUrl.trim() === "") {
    return fail("A store address is required.");
  }

  const maxCostText = values["max-cost"]?.[0];
  const maxMinutesText = values["max-minutes"]?.[0];
  const maxCostUsd = maxCostText === undefined ? undefined : positiveDecimal(maxCostText);
  if (maxCostText !== undefined && maxCostUsd === undefined) {
    return fail("--max-cost must be a positive number, such as 1 or 0.5.");
  }
  const maxMinutes = maxMinutesText === undefined ? undefined : positiveDecimal(maxMinutesText);
  if (maxMinutesText !== undefined && maxMinutes === undefined) {
    return fail("--max-minutes must be a positive number, such as 1 or 0.5.");
  }

  const input: ScanInput = { storeUrl };
  const outDir = values.out?.[0];
  if (outDir !== undefined) input.outDir = outDir;
  const packDir = values.pack?.[0];
  if (packDir !== undefined) input.packDir = packDir;
  const model = values.model?.[0];
  if (model !== undefined) input.model = model;
  const limits: NonNullable<ScanInput["limits"]> = {};
  if (maxCostUsd !== undefined) limits.maxCostUsd = maxCostUsd;
  if (maxMinutes !== undefined) limits.maxMinutes = maxMinutes;
  if (Object.keys(limits).length > 0) input.limits = limits;
  if (values["no-sandbox"] !== undefined) input.sandbox = false;
  if (values.headed !== undefined) input.headed = true;

  return { kind: "scan", input };
}
