import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_CONFIG_FILE, loadConfig, profileOf } from "../config/load.js";
import type { ConfigFile } from "../config/schema.js";
import { bundledPackIds, resolvePackReference } from "../pack/bundled.js";
import { type LoadedPack, loadPack } from "../pack/load.js";
import { type Lang, profileText } from "../report/text.js";
import { createPublicAddressPolicy, type PublicAddressPolicy } from "../research/address-policy.js";
import {
  type ConfirmationState,
  checkConfirmation,
  confirmInTerminal,
  defaultStateDir,
} from "../research/confirmation.js";
import type { ResearchDeps } from "../research/deps.js";
import { RESEARCH_HTML, researchSummaryLines, writeResearchReport } from "../research/report.js";
import { firstMessage, REFUSAL, type RefusalCode } from "../research/text.js";
import {
  RESEARCH_DEFAULT_MINUTES,
  RESEARCH_DEFAULT_PAGES,
  RESEARCH_PAUSE_MS,
  type ResearchOptions,
  type ResearchOutcome,
  runResearch,
} from "../research/visit.js";
import { RunError } from "../scan/errors.js";
import type { ResearchArgs } from "./args.js";
import type { Io } from "./io.js";

/*
 * The `meyar research` command (spec 009, T026). The command wires the real guards together — the
 * public-address policy, the remembered confirmation, the report writer, the default pack — and
 * only the terminal prints: the first message before the visit, the summary after it, and a
 * refusal's words. The command itself never writes a confirmation and never opens a page: the
 * confirmation is `confirmInTerminal`'s act, and the opening is the visit's.
 */

export interface ResearchCommandDeps {
  /** The CLI's version; the visit announces itself as `Meyar/<version>`. */
  readonly version: string;
  /** The address policy; tests pass one that answers without DNS. Absent: the real one. */
  readonly policy?: PublicAddressPolicy;
  /** The pause between page loads; tests set zero. The command line offers no option for it. */
  readonly pauseMs?: number;
  /** The user-level confirmation state; tests point it at a temporary directory. Absent: the default. */
  readonly stateDir?: ConfirmationState;
  /** The confirmation prompt; tests answer it without a person. Absent: the process terminal. */
  readonly prompt?: (question: string) => Promise<string>;
  /** Extra browser launch arguments; the e2e harness maps fixture hosts onto the loopback with them. */
  readonly launchArgs?: readonly string[];
  /** The visit itself; tests pass a stand-in so no browser opens. Absent: `runResearch`. */
  readonly run?: typeof runResearch;
  /** The streams `confirm` reads as a terminal; tests pass fakes. Absent: the process streams. */
  readonly stdin?: { readonly isTTY?: boolean };
  readonly stdout?: { readonly isTTY?: boolean; write(text: string): unknown };
  /** The clock of the confirmation check; tests fix it so a written record is valid. */
  readonly now?: () => Date;
}

/** The project's config file when the command runs inside a project; null outside one. */
function projectOf(cwd: string): { readonly config: ConfigFile; readonly file: string } | null {
  const file = path.resolve(cwd, DEFAULT_CONFIG_FILE);
  return fs.existsSync(file) ? { config: loadConfig(file), file } : null;
}

/** The terminal language: --lang first, then the project's first language, else English. */
function langOf(argsLang: "ar" | "en" | null, config: ConfigFile | null): Lang {
  if (argsLang !== null) return argsLang;
  return config?.languages?.[0] === "ar" ? "ar" : "en";
}

/**
 * The bundled pack for countries, as the run resolver chooses: exactly one match, or a refusal that
 * names the cause. Research has no --pack option (contracts/cli.md), so a project that needs a
 * particular pack lists it in its config.
 */
function bundledPackFor(countries: readonly string[]): LoadedPack {
  const matches = bundledPackIds()
    .map((id) => loadPack(resolvePackReference(id)))
    .filter((pack) => pack.countries.some((country) => countries.includes(country)));
  const only = matches.length === 1 ? matches[0] : undefined;
  if (only !== undefined) return only;
  throw new RunError(
    "invalid_options",
    matches.length === 0
      ? `No bundled rule pack covers ${countries.join(", ")}. List one pack in meyar.config.yaml.`
      : `More than one bundled pack covers ${countries.join(", ")}: list one pack in meyar.config.yaml.`,
  );
}

/**
 * The pack whose explore words classify the pages, loaded the way `meyar explore` loads its default:
 * the config's pack, else the bundled pack for the config's countries, else the one bundled pack.
 * No rule of it is ever loaded or run; a visit reads explore.yaml only.
 */
function packOf(config: ConfigFile | null, projectFile: string | null): LoadedPack {
  const packs = config?.packs;
  if (packs !== undefined && packs.length > 1) {
    throw new RunError(
      "invalid_options",
      "One rule pack per run for now: list one pack in the config.",
    );
  }
  const named = packs?.[0];
  if (named !== undefined) {
    return loadPack(resolvePackReference(named, path.dirname(projectFile ?? process.cwd())));
  }
  const countries = config?.countries;
  if (countries !== undefined && countries.length > 0) return bundledPackFor(countries);
  // Outside a project there are no countries to choose by: the one bundled pack is the default.
  const ids = bundledPackIds();
  const only = ids.length === 1 ? ids[0] : undefined;
  if (only !== undefined) return loadPack(resolvePackReference(only));
  throw new RunError(
    "invalid_options",
    "No project config names a rule pack. Run meyar init, or list one pack in meyar.config.yaml.",
  );
}

/** The visit's address: https assumed when the scheme is left out (contracts/cli.md). */
function withScheme(address: string): string {
  return /^[a-z][a-z0-9+.-]*:/iu.test(address) ? address : `https://${address}`;
}

/** A refusal's words, with the cause named when the visit gives one; always exit 2. */
function printRefusal(io: Io, code: RefusalCode, detail: string | undefined, lang: Lang): number {
  const words = REFUSAL[code][lang];
  io.err(`${detail === undefined ? words : `${words} (${detail})`}\n`);
  return 2;
}

/** The state directory of the confirmations: the caller's, or the user's own configuration folder. */
function stateDirOf(deps: ResearchCommandDeps): ConfirmationState {
  return deps.stateDir ?? { dir: defaultStateDir(process.env, process.platform, os.homedir()) };
}

/**
 * The summary of contracts/cli.md as a JSON object: ids, kinds and counts, and where the report is.
 * It is the record's own numbers, so nothing is printed that the visit did not observe.
 */
function summaryObject(
  outcome: Extract<ResearchOutcome, { kind: "visited" }>,
): Record<string, unknown> {
  const record = outcome.record;
  const elapsed = Date.parse(record.ended) - Date.parse(record.started);
  const seconds = Number.isFinite(elapsed) ? Math.max(0, Math.round(elapsed / 1000)) : 0;
  const links = record.pages.reduce(
    (sum, page) => sum + Object.values(page.links_out).reduce((total, count) => total + count, 0),
    0,
  );
  return {
    host: record.host,
    address: record.address,
    seconds,
    pages: record.pages.length,
    budgets: { pages: record.budgets.pages, minutes: record.budgets.minutes },
    ended_because: record.ended_because,
    reach: record.reach,
    walls: record.walls,
    links_not_followed: links,
    refused_requests: record.refused_requests,
    pictures: record.pictures,
    report: path.join(outcome.folder, RESEARCH_HTML),
  };
}

/**
 * `meyar research confirm <address>`: the person's confirmation, in the terminal. `confirmInTerminal`
 * prints the statement, reads the answer and writes the record; the command only carries the real
 * terminal to it and turns its result into an exit code.
 */
async function confirmCommand(
  args: ResearchArgs,
  io: Io,
  deps: ResearchCommandDeps,
): Promise<number> {
  const lang = langOf(args.lang, projectOf(process.cwd())?.config ?? null);
  const result = await confirmInTerminal(
    args.address,
    { stdin: deps.stdin ?? process.stdin, stdout: deps.stdout ?? process.stdout },
    {
      now: (deps.now ?? (() => new Date()))(),
      state: stateDirOf(deps),
      version: deps.version,
      lang,
      ...(deps.prompt === undefined ? {} : { prompt: deps.prompt }),
    },
  );
  if (result.ok) return 0;
  // The cause, in the visit's own words: only a person in a terminal can give this, and an address
  // with no site behind it has nothing to confirm. A typed text that is not the domain says nothing
  // new — the statement the person just read is the cause.
  io.err(
    `${REFUSAL[result.reason === "not_a_terminal" ? "not_a_terminal" : "not_public"][lang]}\n`,
  );
  return 2;
}

/**
 * `meyar research`: the address and the confirmation are checked before anything is printed, the
 * first message goes out before the visit, the summary after it. A visited site exits 0 unless no
 * page could be opened or the start page refused the visit (contracts/cli.md); a refusal exits 2.
 */
export async function runResearchCommand(
  args: ResearchArgs,
  io: Io,
  deps: ResearchCommandDeps,
): Promise<number> {
  if (args.action === "confirm") return await confirmCommand(args, io, deps);
  const project = projectOf(process.cwd());
  const config = project?.config ?? null;
  const lang = langOf(args.lang, config);
  const pack = packOf(config, project?.file ?? null);
  const address = withScheme(args.address);
  const policy = deps.policy ?? createPublicAddressPolicy();
  const state = stateDirOf(deps);
  const now = deps.now ?? (() => new Date());
  const say = args.json ? io.err : io.out;

  // Steps 1 and 2 of the contract, before anything is printed: a refused address or a missing
  // confirmation makes no request and no folder, and says so with the visit's own words.
  const verdict = await policy.checkAddress(address);
  if (!verdict.ok) return printRefusal(io, "not_public", verdict.reason, lang);
  let start: URL;
  try {
    start = new URL(address);
  } catch {
    return printRefusal(io, "not_public", "scheme", lang);
  }
  const confirmed = checkConfirmation(start.hostname, now(), state);
  if (!confirmed.valid) {
    const code: RefusalCode =
      confirmed.reason === "lapsed"
        ? "lapsed_confirmation"
        : confirmed.reason === "other_site"
          ? "confirmation_other_site"
          : "no_confirmation";
    return printRefusal(io, code, undefined, lang);
  }

  // Step 3: the first message, before the visit, names the duty, the budgets and the folder.
  say(
    `${
      firstMessage({
        host: start.hostname,
        pages: args.maxPages ?? RESEARCH_DEFAULT_PAGES,
        minutes: args.maxMinutes ?? RESEARCH_DEFAULT_MINUTES,
        pauseSeconds: RESEARCH_PAUSE_MS / 1000,
        confirmedOn: confirmed.date,
        validUntil: confirmed.validUntil,
        folder: path.resolve(args.reportDir),
        keepPictures: args.keepPictures,
      })[lang]
    }\n`,
  );

  // Step 4: the visit, then the summary. The pack's rules are never loaded; the visit reads only
  // its explore words, and the report writer validates the record before it writes a file.
  const options: ResearchOptions = {
    address,
    outDir: path.resolve(args.reportDir),
    lang,
    keepPictures: args.keepPictures,
    projectProfile: config === null ? null : profileText(profileOf(config)),
    projectTarget: config?.target?.url ?? null,
    ...(args.maxPages === null ? {} : { pages: args.maxPages }),
    ...(args.maxMinutes === null ? {} : { minutes: args.maxMinutes }),
  };
  const researchDeps: ResearchDeps = {
    pack,
    policy,
    pauseMs: deps.pauseMs ?? RESEARCH_PAUSE_MS,
    stateDir: state,
    now,
    writeReport: (input) =>
      writeResearchReport({ record: input.record, folder: input.folder, lang }),
    version: deps.version,
    ...(deps.prompt === undefined ? {} : { prompt: deps.prompt }),
    ...(deps.launchArgs === undefined ? {} : { launchArgs: deps.launchArgs }),
  };
  const outcome = await (deps.run ?? runResearch)(options, researchDeps);
  if (outcome.kind === "refused") return printRefusal(io, outcome.code, outcome.detail, lang);
  if (args.json) {
    io.out(`${JSON.stringify(summaryObject(outcome), null, 2)}\n`);
    return exitCodeOf(outcome);
  }
  const lines = researchSummaryLines(outcome.record, lang);
  // The contract's summary: the three observed lines, then the report's path, then the label line.
  io.out(
    `${[
      lines[0],
      lines[1],
      lines[2],
      `Report: ${path.join(outcome.folder, RESEARCH_HTML)}`,
      // Any refusal line, then the label line last.
      ...lines.slice(3),
    ]
      .filter((line) => line !== undefined)
      .join("\n")}\n`,
  );
  return exitCodeOf(outcome);
}

/**
 * A visit that wrote its folder is a success unless no page could be read: nothing opened, or the
 * site's slow-down closed it before any page without a wall was read. A slow-down after some pages
 * were read ends the visit with its map and exits 0.
 */
function exitCodeOf(outcome: Extract<ResearchOutcome, { kind: "visited" }>): number {
  const { ended_because: ended, pages } = outcome.record;
  if (ended === "nothing_opened") return 2;
  if (ended === "site_refused") return pages.some((page) => page.wall === null) ? 0 : 2;
  return 0;
}
