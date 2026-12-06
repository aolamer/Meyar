import { parseArgs } from "node:util";

export interface RunArgs {
  readonly url: string;
  readonly pack: string;
  readonly map: string;
  readonly scenarios: string;
  readonly countries: readonly string[] | null;
  readonly json: boolean;
  readonly maxMinutes: number | null;
  readonly sandbox: boolean;
  readonly headed: boolean;
}

export type ParsedCommand =
  | { readonly command: "help" }
  | { readonly command: "version" }
  | { readonly command: "run"; readonly args: RunArgs }
  | { readonly command: "error"; readonly message: string };

/** Messages name the option that is wrong and never repeat what was typed. */
const OPTIONS = {
  pack: { type: "string" },
  map: { type: "string" },
  scenarios: { type: "string" },
  country: { type: "string", multiple: true },
  json: { type: "boolean" },
  "max-minutes": { type: "string" },
  "no-sandbox": { type: "boolean" },
  headed: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
} as const;

export function parseCommand(argv: readonly string[]): ParsedCommand {
  let parsed: ReturnType<
    typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true; strict: true }>
  >;
  try {
    parsed = parseArgs({ args: [...argv], options: OPTIONS, allowPositionals: true, strict: true });
  } catch {
    return {
      command: "error",
      message: "An option is not known or is missing its value. See meyar --help.",
    };
  }
  const { values, positionals } = parsed;
  if (values.help === true || (positionals.length === 0 && argv.length === 0))
    return { command: "help" };
  if (values.version === true) return { command: "version" };
  const [command, url, ...extra] = positionals;
  if (command !== "run")
    return { command: "error", message: "The command is not known. See meyar --help." };
  if (url === undefined || extra.length > 0) {
    return {
      command: "error",
      message: "Give exactly one store address: meyar run <address> --pack <folder>.",
    };
  }
  if (values.pack === undefined) {
    return { command: "error", message: "Give the rule pack folder with --pack <folder>." };
  }
  let maxMinutes: number | null = null;
  if (values["max-minutes"] !== undefined) {
    const value = values["max-minutes"];
    maxMinutes = /^\d+(?:\.\d+)?$/u.test(value) ? Number(value) : Number.NaN;
    if (!(maxMinutes > 0 && maxMinutes <= 120)) {
      return { command: "error", message: "--max-minutes must be a number from 1 to 120." };
    }
  }
  const countries = values.country ?? null;
  if (countries !== null && !countries.every((country) => /^[A-Za-z]{2}$/u.test(country))) {
    return { command: "error", message: "--country takes a two-letter country code such as SA." };
  }
  return {
    command: "run",
    args: {
      url,
      pack: values.pack,
      map: values.map ?? "meyar.map.json",
      scenarios: values.scenarios ?? "meyar.scenarios.yaml",
      countries: countries === null ? null : countries.map((country) => country.toUpperCase()),
      json: values.json === true,
      maxMinutes,
      sandbox: values["no-sandbox"] !== true,
      headed: values.headed === true,
    },
  };
}

export const HELP_TEXT = `meyar - deterministic QA checks for web projects, starting with Saudi e-commerce

Usage:
  meyar run <address> --pack <folder> [options]

Runs the scenarios against the store at <address> and decides each rule of the pack from what
the page shows at the mapped elements. It reads pages; it never pays and never places an order.
Scan only stores you own or have permission to test.

Options:
  --pack <folder>       rule pack to check against (required)
  --map <file>          store map (default meyar.map.json)
  --scenarios <file>    scenarios to run (default meyar.scenarios.yaml)
  --country <code>      country the project sells to, repeatable (default: the pack's countries)
  --max-minutes <n>     time cap in minutes (default 5)
  --json                print the report as JSON instead of text
  --no-sandbox          start the browser without its sandbox (only inside a container)
  --headed              show the browser window
  -h, --help            show this text
  -v, --version         show the version

Exit codes: 0 no rule failed, 1 at least one rule failed, 2 the run could not start.
`;
