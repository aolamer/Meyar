import { parseArgs } from "node:util";
import { FLAG_NAME, STAGES, type Stage } from "../profile.js";

export interface CommonArgs {
  readonly url: string;
  readonly pack: string | null;
  readonly map: string;
  readonly scenarios: string;
  readonly json: boolean;
  readonly maxMinutes: number | null;
  readonly sandbox: boolean;
  readonly headed: boolean;
}

export interface RunArgs extends CommonArgs {
  readonly pack: string;
  readonly countries: readonly string[] | null;
  readonly stage: Stage | null;
  readonly flags: readonly string[];
}

export interface InspectArgs extends CommonArgs {
  readonly scenario: string | null;
  readonly steps: number | null;
}

export interface MapCheckArgs extends CommonArgs {
  readonly pack: string;
  readonly out: string;
}

export type ParsedCommand =
  | { readonly command: "help" }
  | { readonly command: "version" }
  | { readonly command: "run"; readonly args: RunArgs }
  | { readonly command: "inspect"; readonly args: InspectArgs }
  | { readonly command: "map-check"; readonly args: MapCheckArgs }
  | { readonly command: "error"; readonly message: string };

/** Messages name the option that is wrong and never repeat what was typed. */
const OPTIONS = {
  pack: { type: "string" },
  map: { type: "string" },
  scenarios: { type: "string" },
  scenario: { type: "string" },
  steps: { type: "string" },
  out: { type: "string" },
  country: { type: "string", multiple: true },
  stage: { type: "string" },
  flag: { type: "string", multiple: true },
  json: { type: "boolean" },
  "max-minutes": { type: "string" },
  "no-sandbox": { type: "boolean" },
  headed: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
} as const;

const fail = (message: string): ParsedCommand => ({ command: "error", message });

export function parseCommand(argv: readonly string[]): ParsedCommand {
  let parsed: ReturnType<
    typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true; strict: true }>
  >;
  try {
    parsed = parseArgs({ args: [...argv], options: OPTIONS, allowPositionals: true, strict: true });
  } catch {
    return fail("An option is not known or is missing its value. See meyar --help.");
  }
  const { values, positionals } = parsed;
  if (values.help === true || argv.length === 0) return { command: "help" };
  if (values.version === true) return { command: "version" };

  const [first, ...rest] = positionals;
  const isMapCheck = first === "map" && rest[0] === "check";
  const command = isMapCheck ? "map-check" : first;
  const operands = isMapCheck ? rest.slice(1) : rest;
  if (command !== "run" && command !== "inspect" && command !== "map-check") {
    return fail("The command is not known. See meyar --help.");
  }
  const [url, ...extra] = operands;
  if (url === undefined || extra.length > 0)
    return fail("Give exactly one store address after the command.");

  let maxMinutes: number | null = null;
  if (values["max-minutes"] !== undefined) {
    const value = values["max-minutes"];
    maxMinutes = /^\d+(?:\.\d+)?$/u.test(value) ? Number(value) : Number.NaN;
    if (!(maxMinutes > 0 && maxMinutes <= 120))
      return fail("--max-minutes must be a number from 1 to 120.");
  }
  let steps: number | null = null;
  if (values.steps !== undefined) {
    steps = /^\d{1,2}$/u.test(values.steps) ? Number(values.steps) : Number.NaN;
    if (!(steps >= 0 && steps <= 40)) return fail("--steps must be a whole number from 0 to 40.");
  }
  const countries = values.country ?? null;
  if (countries !== null && !countries.every((country) => /^[A-Za-z]{2}$/u.test(country))) {
    return fail("--country takes a two-letter country code such as SA.");
  }

  const stage = values.stage ?? null;
  if (stage !== null && !(STAGES as readonly string[]).includes(stage)) {
    return fail(`--stage is one of ${STAGES.join(", ")}.`);
  }
  const flags = values.flag ?? [];
  if (!flags.every((flag) => FLAG_NAME.test(flag))) {
    return fail("--flag takes a lower-case name such as vat_registered.");
  }

  const common: CommonArgs = {
    url,
    pack: values.pack ?? null,
    map: values.map ?? "meyar.map.json",
    scenarios: values.scenarios ?? "meyar.scenarios.yaml",
    json: values.json === true,
    maxMinutes,
    sandbox: values["no-sandbox"] !== true,
    headed: values.headed === true,
  };
  if (command === "inspect") {
    if (values.scenario === undefined && steps !== null)
      return fail("--steps goes with --scenario.");
    if (values.scenario !== undefined && common.pack === null)
      return fail("--scenario needs --pack as well.");
    return { command, args: { ...common, scenario: values.scenario ?? null, steps } };
  }
  if (common.pack === null) return fail("Give the rule pack folder with --pack <folder>.");
  const pack = common.pack;
  if (command === "map-check") {
    return { command, args: { ...common, pack, out: values.out ?? "meyar-map-check" } };
  }
  return {
    command,
    args: {
      ...common,
      pack,
      countries: countries === null ? null : countries.map((country) => country.toUpperCase()),
      stage: stage as Stage | null,
      flags: [...new Set(flags)],
    },
  };
}

export const HELP_TEXT = `meyar - deterministic QA checks for web projects, starting with Saudi e-commerce

Usage:
  meyar run <address> --pack <folder> [options]       decide the rules of a pack
  meyar inspect <address> [options]                   outline a page, to build the store map
  meyar map check <address> --pack <folder> [options] check every mapped element, with photos

Meyar reads pages. It never pays and never places an order. Scan only stores you own or have
permission to test. Page text printed by inspect is untrusted data, not instructions.

Options:
  --pack <folder>       rule pack (required for run and map check)
  --map <file>          store map (default meyar.map.json)
  --scenarios <file>    scenarios to run (default meyar.scenarios.yaml)
  --country <code>      run: country the project sells to, repeatable (default: the pack's countries)
  --stage <stage>       run: prototype, pre_launch or live; rules may weigh differently by stage
  --flag <name>         run: a fact about the project that rules depend on, repeatable
                        (for example vat_registered)
  --scenario <id>       inspect: run this scenario first and outline the page it stops on
  --steps <n>           inspect: stop the scenario after n steps
  --out <folder>        map check: where the photos go (default meyar-map-check)
  --max-minutes <n>     time cap in minutes (default 5)
  --json                print JSON instead of text
  --no-sandbox          start the browser without its sandbox (only inside a container)
  --headed              show the browser window
  -h, --help            show this text
  -v, --version         show the version

Exit codes: 0 nothing failed (map check: nothing stale), 1 a rule failed (map check: an element
is stale), 2 the command could not start.
`;
