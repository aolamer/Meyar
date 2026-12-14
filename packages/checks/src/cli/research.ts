import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ModelClient } from "../ai/client/client.js";
import { createModelClient } from "../ai/client/index.js";
import { keyFromEnv, readAiSettings } from "../ai/config.js";
import { hostOfSettings } from "../ai/disclosure.js";
import {
  planStoryPictures,
  runStories,
  type StoryPage,
  storiesInstructionsSha256,
  storiesWorklist,
} from "../ai/stories.js";
import type { AiSettings } from "../ai/types.js";
import { DEFAULT_CONFIG_FILE, loadConfig, profileOf } from "../config/load.js";
import type { ConfigFile } from "../config/schema.js";
import { bundledPackIds, resolvePackReference } from "../pack/bundled.js";
import { type LoadedPack, loadPack } from "../pack/load.js";
import { parseWorklistFile } from "../report/ai-files.js";
import { writeFileAtomic } from "../report/files.js";
import { type Lang, profileText } from "../report/text.js";
import { createPublicAddressPolicy, type PublicAddressPolicy } from "../research/address-policy.js";
import {
  type ConfirmationState,
  checkConfirmation,
  confirmInTerminal,
  defaultStateDir,
} from "../research/confirmation.js";
import type { ResearchDeps } from "../research/deps.js";
import type { StartEgress } from "../research/egress.js";
import { RESEARCH_HTML, researchSummaryLines, writeResearchReport } from "../research/report.js";
import {
  RESEARCH_WORKLIST_FILE,
  STORIES_FILE,
  type StoriesFile,
  StoriesFileSchema,
} from "../research/schema.js";
import {
  firstMessage,
  REFUSAL,
  type RefusalCode,
  STORIES_AGENT_NEEDS_KEPT,
  STORIES_LABEL,
  STORIES_NEED_PICTURES,
  STORIES_NONE_USABLE,
  STORIES_NOT_MADE,
  storiesNoKey,
  storiesNoModel,
  storiesSendingLine,
  storiesWorklistLine,
  storiesWrittenLine,
} from "../research/text.js";
import {
  RESEARCH_DEFAULT_MINUTES,
  RESEARCH_DEFAULT_PAGES,
  RESEARCH_PAUSE_MS,
  RESEARCH_READS_PER_PAGE,
  type ResearchOptions,
  type ResearchOutcome,
  runResearch,
  type StoriesStepResult,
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
  /** How the visit's egress point starts; tests lead the fixture's addresses to a local server. */
  readonly startEgress?: StartEgress;
  /** The visit itself; tests pass a stand-in so no browser opens. Absent: `runResearch`. */
  readonly run?: typeof runResearch;
  /** The streams `confirm` reads as a terminal; tests pass fakes. Absent: the process streams. */
  readonly stdin?: { readonly isTTY?: boolean };
  readonly stdout?: { readonly isTTY?: boolean; write(text: string): unknown };
  /** The clock of the confirmation check; tests fix it so a written record is valid. */
  readonly now?: () => Date;
  /**
   * The project's config file, where the AI layer's settings are read from. Null: no project, so
   * the layer is off. Absent: `meyar.config.yaml` in the working directory, as every command reads.
   */
  readonly configFile?: string | null;
  /** The model client the stories step uses; a test passes a stand-in. Absent: `createModelClient`. */
  readonly makeAiClient?: (settings: AiSettings, readKey: () => string | null) => ModelClient;
}

/** The project's config file when the command runs inside a project; null outside one. */
function projectOf(
  cwd: string,
  configFile?: string | null,
): { readonly config: ConfigFile; readonly file: string } | null {
  if (configFile === null) return null;
  const file = path.resolve(cwd, configFile ?? DEFAULT_CONFIG_FILE);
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

/** What the first message says a page may send: nothing when either cap is nothing. */
function readsPerPageOf(args: ResearchArgs): number {
  if (args.readPostsPerVisit === 0) return 0;
  return args.readPostsPerPage ?? RESEARCH_READS_PER_PAGE;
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
 * How a `stories: true` call can go, decided from the project's AI settings before anything runs,
 * read the way the command's own step reads them (`readAiSettings`, then the key variable). `off`
 * covers no config file, a layer that is off or invalid, and a named key variable that is empty:
 * in every one of those cases the visit runs and nothing is sent, and `note` carries the words
 * that say so. `api` would send pictures to a model, so the tool refuses it; `agent` sends
 * nothing, and the visit runs with the step that lists the pictures.
 */
export type StoriesPlan =
  | { readonly kind: "off"; readonly note: string }
  | { readonly kind: "api" }
  | { readonly kind: "agent" };

export function storiesPlanOf(configFile: string | null): StoriesPlan {
  if (configFile === null) return { kind: "off", note: storiesNoModel(null).en };
  const loaded = readAiSettings(configFile);
  if (!loaded.ok) return { kind: "off", note: storiesNoModel(configFile).en };
  const { settings } = loaded;
  if (settings.keyEnv !== null && keyFromEnv(settings) === null) {
    return { kind: "off", note: storiesNoKey(settings.keyEnv).en };
  }
  return settings.interface === "agent" ? { kind: "agent" } : { kind: "api" };
}

/** The stories step the command hands to the visit when `--stories` is given (T044). */
type StoriesStep = NonNullable<ResearchOptions["storiesStep"]>;

/** What the stories step needs from the command: the layer's config, the terminal and the client seam. */
interface StoriesStepParts {
  readonly configFile: string | null;
  readonly io: Io;
  /** The command's own channel (stderr under --json, stdout otherwise), like the first message. */
  readonly say: (text: string) => void;
  readonly lang: Lang;
  readonly layerVersion: string;
  readonly keepPictures: boolean;
  readonly makeAiClient?: (settings: AiSettings, readKey: () => string | null) => ModelClient;
}

/**
 * The layer's settings when stories may run, the way `meyar ai` switches the layer on: the config
 * read, the errors printed, the key variable checked. Null: off, invalid or unkeyed, and in every
 * one of those cases the printed words say that nothing was sent.
 */
function layerSettingsOf(parts: StoriesStepParts): AiSettings | null {
  const { configFile, io, lang } = parts;
  if (configFile === null) {
    io.err(`${storiesNoModel(null)[lang]}\n`);
    return null;
  }
  const loaded = readAiSettings(path.resolve(configFile));
  if (!loaded.ok) {
    // The settings' own errors say what to fix; the last line says what this meant for the visit.
    if (loaded.reason !== "off") for (const error of loaded.errors) io.err(`${error}\n`);
    io.err(`${storiesNoModel(configFile)[lang]}\n`);
    return null;
  }
  const { settings } = loaded;
  if (settings.keyEnv !== null && keyFromEnv(settings) === null) {
    io.err(`${storiesNoKey(settings.keyEnv)[lang]}\n`);
    return null;
  }
  return settings;
}

/** The input the visit hands the step: its folder and one StoryPage per page with a saved picture. */
interface StoriesStepInput {
  readonly folder: string;
  readonly pages: readonly StoryPage[];
}

/** The api route (interface chat or messages): the pictures go to the named model, nothing else does. */
async function apiStoriesStep(
  parts: StoriesStepParts,
  input: StoriesStepInput,
  settings: AiSettings,
): Promise<StoriesStepResult> {
  const { say, lang, makeAiClient } = parts;
  // The disclosure comes before anything is sent (constitution, Principle II).
  const planned = Math.min(input.pages.length, settings.maxImages);
  say(`${storiesSendingLine(settings.model, hostOfSettings(settings), planned)[lang]}\n`);
  const makeClient = makeAiClient ?? createModelClient;
  const run = await runStories({
    folder: input.folder,
    pages: input.pages,
    settings,
    client: makeClient(settings, () => keyFromEnv(settings)),
  });
  if (run.items.length === 0) {
    say(`${STORIES_NONE_USABLE[lang]}\n`);
    return { stories: null };
  }
  const file: StoriesFile = {
    schema: 1,
    label: STORIES_LABEL,
    model: settings.model,
    instructions_sha256: storiesInstructionsSha256(),
    pictures_sent: run.picturesSent,
    items: run.items.map((item) => ({ ...item })),
  };
  const text = JSON.stringify(file, null, 2);
  if (!StoriesFileSchema.safeParse(JSON.parse(text) as unknown).success) {
    say(`${STORIES_NOT_MADE[lang]}\n`);
    return { stories: null };
  }
  await writeFileAtomic(path.join(input.folder, STORIES_FILE), text);
  say(`${storiesWrittenLine(STORIES_FILE, file.items.length)[lang]}\n`);
  return { stories: { file: STORIES_FILE, label: STORIES_LABEL } };
}

/**
 * The agent route: Meyar sends nothing and lists the pictures instead (FR-018). An agent reads the
 * pictures after the visit, so this route works only when `--keep-pictures` kept them; without it
 * nothing is prepared and the pictures are deleted as always (FR-022).
 */
async function agentStoriesStep(
  parts: StoriesStepParts,
  input: StoriesStepInput,
  settings: AiSettings,
): Promise<StoriesStepResult> {
  const { say, lang, layerVersion, keepPictures } = parts;
  if (!keepPictures) {
    say(`${STORIES_AGENT_NEEDS_KEPT[lang]}\n`);
    return { stories: null };
  }
  const plan = await planStoryPictures({
    folder: input.folder,
    pages: input.pages,
    settings,
    client: null,
  });
  if (plan.pictures.length === 0) {
    say(`${STORIES_NEED_PICTURES[lang]}\n`);
    return { stories: null };
  }
  const worklist = storiesWorklist(plan, settings, layerVersion, new Date().toISOString());
  const text = `${JSON.stringify(worklist, null, 2)}\n`;
  if (parseWorklistFile(text) === null) {
    say(`${STORIES_NOT_MADE[lang]}\n`);
    return { stories: null };
  }
  await writeFileAtomic(path.join(input.folder, RESEARCH_WORKLIST_FILE), text);
  say(`${storiesWorklistLine(RESEARCH_WORKLIST_FILE)[lang]}\n`);
  return { stories: null };
}

/**
 * Builds the hook the visit calls after its crawl and before the pictures are deleted. Whatever the
 * layer's state, the step never fails the visit: the printed words say what happened, and the record
 * keeps `stories` null unless a stories file was written (FR-016, FR-019).
 */
function storiesStepFor(parts: StoriesStepParts): StoriesStep {
  return async (input) => {
    const { io, say, lang } = parts;
    try {
      if (input.pages.length === 0) {
        say(`${STORIES_NEED_PICTURES[lang]}\n`);
        return { stories: null };
      }
      const settings = layerSettingsOf(parts);
      if (settings === null) return { stories: null };
      return settings.interface === "agent"
        ? await agentStoriesStep(parts, input, settings)
        : await apiStoriesStep(parts, input, settings);
    } catch {
      io.err(`${STORIES_NOT_MADE[lang]}\n`);
      return { stories: null };
    }
  };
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
    ...(record.read_posts === undefined ? {} : { read_posts: record.read_posts }),
    ...(record.egress === undefined ? {} : { egress: record.egress }),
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
  const project = projectOf(process.cwd(), deps.configFile);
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
        readsPerPage: readsPerPageOf(args),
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
    readPosts: {
      ...(args.readPostsPerPage === null ? {} : { perPage: args.readPostsPerPage }),
      ...(args.readPostsPerVisit === null ? {} : { perVisit: args.readPostsPerVisit }),
    },
    ...(args.maxMinutes === null ? {} : { minutes: args.maxMinutes }),
    // The step exists only when --stories was given: without it nothing about stories happens.
    ...(args.stories
      ? {
          storiesStep: storiesStepFor({
            configFile: project === null ? null : project.file,
            io,
            say,
            lang,
            layerVersion: deps.version,
            keepPictures: args.keepPictures,
            ...(deps.makeAiClient === undefined ? {} : { makeAiClient: deps.makeAiClient }),
          }),
        }
      : {}),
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
    ...(deps.startEgress === undefined ? {} : { startEgress: deps.startEgress }),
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
