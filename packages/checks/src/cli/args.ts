import path from "node:path";
import { parseArgs } from "node:util";
import type { AppAnswer, ScopeAnswer } from "../config/init.js";
import { DEFAULT_CONFIG_FILE } from "../config/load.js";
import { identifierNotBootedError } from "../ios/types.js";
import { ELEMENT_ID } from "../map/schema.js";
import { RULE_ID } from "../pack/schema.js";
import {
  CUSTOMER_TYPES,
  type CustomerType,
  FLAG_NAME,
  MODES,
  type Mode,
  type Platform,
  STAGES,
  type Stage,
} from "../profile.js";
import { SETUP_FOLDER } from "../setup/proposal.js";
import type { ProductionScope } from "./backend.js";

/** The platforms the commands take. Each app platform (android, ios) has its own run, and inspect and map check too. */
const COMMAND_PLATFORMS = ["web", "android", "ios"] as const;

/** Where a run writes its report when `--report-dir` is not given (`--no-report` writes none). */
export const DEFAULT_REPORT_DIR = "meyar-report";

export interface CommonArgs {
  readonly url: string;
  readonly pack: string | null;
  readonly map: string;
  readonly scenarios: string;
  readonly json: boolean;
  readonly maxMinutes: number | null;
  readonly sandbox: boolean;
  readonly headed: boolean;
  /** The config file, or null for the one in the working folder. */
  readonly config: string | null;
}

export interface RunArgs extends Omit<CommonArgs, "url" | "pack"> {
  /** The address, or null to take it from the config file. */
  readonly url: string | null;
  /** A folder or the id of a bundled pack, or null to take it from the config file or the country. */
  readonly pack: string | null;
  readonly countries: readonly string[] | null;
  readonly stage: Stage | null;
  readonly flags: readonly string[];
  /** Where to write report.html, report.json, report.junit.xml and the photos; nothing is written without it. */
  readonly reportDir: string | null;
  /** An earlier report.json to compare with; by default the one already in the report folder. */
  readonly previous: string | null;
  /** The platform the run drives: the web by default; an Android run takes no address (`android.app` names the app). */
  readonly platform: Platform;
  /** Android only: which emulator, from `--serial`; null when the flag is absent. */
  readonly serial: string | null;
  /** iOS only: which Simulator, from `--udid` (a UUID); absent for the other platforms and when the flag is not given. */
  readonly udid?: string;
  /** An app run only (every other command refuses it): consent to run against the backend the config declares as production. */
  readonly confirmProduction?: boolean;
  /** An app run only: the level of this one run; the flag can only lower what the project permits. Absent when not given. */
  readonly productionScope?: ProductionScope | null;
  /** Web only: the id of an approved persona in meyar.personas.yaml that sets the browser; null for none. */
  readonly persona: string | null;
  /** The tracking plan from --tracking, or null when the flag is absent. */
  readonly tracking: string | null;
  /** True when --no-tracking is given: the plan is ignored for this run. */
  readonly noTracking: boolean;
  /** The areas named with --area, each id once, in the order given; empty when none. */
  readonly areas: readonly string[];
  /** The journeys named with --scenario (run only), each id once; empty when none. */
  readonly journeys: readonly string[];
  /** The rules or tracking events named with --rule, each once; empty when none. */
  readonly rules: readonly string[];
  /** True when --all is given: everything is checked. */
  readonly all: boolean;
  /** True when --list is given: the choices are printed and nothing is checked. */
  readonly list: boolean;
}

export interface InitArgs {
  /** The project folder to look at; the config file is written to the current folder. */
  readonly dir: string;
  readonly out: string;
  readonly defaults: boolean;
  readonly force: boolean;
  readonly confirmPermission: boolean;
  readonly mode: Mode | null;
  readonly url: string | null;
  readonly countries: readonly string[] | null;
  readonly customer: CustomerType | null;
  readonly languages: readonly string[] | null;
  readonly payments: readonly string[] | null;
  readonly stage: Stage | null;
  readonly vatRegistered: boolean | null;
  /** Presets the app question's answer, so it is never asked; `test` is written to the config as none. */
  readonly apps: AppAnswer | null;
  /** Presets what a plain run checks: all, area ids, or "later" as the one word of the list. Null when absent. */
  readonly scope: ScopeAnswer | null;
  /** Lists the open questions and writes nothing; goes with --json for the JSON form. */
  readonly questions: boolean;
  /** With --questions: the JSON form. */
  readonly json: boolean;
}

export interface ScenariosArgs {
  readonly action: "propose" | "approve" | "status";
  /** The scenarios to approve, by id; with none, every one that is waiting. */
  readonly ids: readonly string[];
  /** The platform the journeys are for; the web unless --platform says android. */
  readonly platform: Platform;
  readonly config: string | null;
  readonly pack: string | null;
  readonly map: string;
  readonly scenarios: string;
  /** propose: where the proposal is written. */
  readonly out: string | null;
  /** approve: a proposal file to take scenarios from. */
  readonly from: string | null;
  readonly yes: boolean;
  readonly json: boolean;
}

export interface InspectArgs extends CommonArgs {
  readonly scenario: string | null;
  readonly steps: number | null;
  /** True with --cover: only what covers the page is outlined, and nothing is pressed (spec 010, FR-025). */
  readonly cover: boolean;
}

export interface MapCheckArgs extends CommonArgs {
  readonly out: string;
}

/** `meyar explore [<address>] [options]`: finds the pages and elements, and proposes the map and the journeys. */
export interface ExploreArgs {
  /** The store address, or null to take it from the config's target.url. */
  readonly url: string | null;
  readonly pack: string | null;
  readonly config: string | null;
  /** The accepted map the proposal is compared with; the proposal is written beside it. */
  readonly map: string;
  readonly scenarios: string;
  /** The exploration folder. */
  readonly out: string;
  /** The proposed journeys file. */
  readonly proposalOut: string;
  readonly interests: readonly string[];
  readonly languages: readonly string[];
  readonly cart: "yes" | "no" | null;
  readonly pages: number | null;
  readonly maxMinutes: number | null;
  readonly first: readonly string[];
  readonly never: readonly string[];
  readonly defaults: boolean;
  readonly json: boolean;
  readonly sandbox: boolean;
  /** The app explored with --platform android|ios; absent for the web. */
  readonly platform?: "android" | "ios";
  /** `--confirm-production`: an app exploration against a production backend. Absent when the flag is not given. */
  readonly confirmProduction?: true;
  /** Android only: the emulator, from --serial; null when absent (the config's or the only one running). */
  readonly serial?: string | null;
  /** iOS only: the Simulator, from --udid; null when absent. */
  readonly udid?: string | null;
  /** Apps only: the production level, from --production-scope; null when absent. */
  readonly productionScope?: ProductionScope | null;
}

/** The base folder of research visits (`--report-dir`); each visit makes its own dated folder inside it. */
export const DEFAULT_RESEARCH_DIR = "meyar-research";

/**
 * `meyar research <address> [options]` maps a public site, and `meyar research confirm <address>` is
 * the person's confirmation of one (contracts/cli.md). The options are exactly the contract's: none
 * of them confirms, changes the user agent, switches robots off, or allows a non-GET request.
 */
export interface ResearchArgs {
  /** confirm: ask the person in the terminal and write the record; visit: map the site. */
  readonly action: "visit" | "confirm";
  /** The address of the site; https is assumed when the scheme is left out. */
  readonly address: string;
  /** --max-pages: 1 to 60; null takes the visit's default. Above the ceiling is refused, never clamped. */
  readonly maxPages: number | null;
  /** --max-minutes: 1 to 15; null takes the visit's default. Above the ceiling is refused, never clamped. */
  readonly maxMinutes: number | null;
  /** --read-posts, or 0 with --no-read-posts: read `POST`s a page may send; null takes the visit's default. */
  readonly readPostsPerPage: number | null;
  /** --read-posts-per-visit, or 0 with --no-read-posts; null takes the visit's default. */
  readonly readPostsPerVisit: number | null;
  /** --keep-pictures: keep the pages' pictures in evidence/ instead of deleting them. */
  readonly keepPictures: boolean;
  /** --stories: have the AI layer draft advisory stories from the pictures after the visit. */
  readonly stories: boolean;
  /** The base folder the visit's dated folder is created in. */
  readonly reportDir: string;
  /** --lang of the terminal text and the report's first view; null takes the project's. */
  readonly lang: "ar" | "en" | null;
  readonly json: boolean;
}

/** `meyar map accept [<element-id>...] [--all] [--slots] [--from <file>] [--map <file>]`. */
export interface MapAcceptArgs {
  /** The element ids named on the command line, each once. */
  readonly ids: readonly string[];
  readonly all: boolean;
  readonly slots: boolean;
  /** The proposal to accept from. */
  readonly from: string;
  /** The map to write. */
  readonly map: string;
}

/** The platforms an app's inspect and map check run on: the app is named by the config, so there is no address. */
export type AppToolPlatform = "android" | "ios";

/** `meyar inspect|map-check --platform android|ios`: the app is named by the config, so there is no address. */
export interface AppToolArgs
  extends Omit<
    RunArgs,
    | "reportDir"
    | "previous"
    | "url"
    | "persona"
    | "udid"
    | "platform"
    | "tracking"
    | "noTracking"
    | "areas"
    | "journeys"
    | "rules"
    | "all"
    | "list"
  > {
  readonly platform: AppToolPlatform;
  /** iOS only: which Simulator, from `--udid`; null for Android and when the flag is absent. */
  readonly udid: string | null;
  /** inspect: a slot of the map or a deep link to open first; nothing is opened when null. */
  readonly open: string | null;
  /** map-check: the folder the outlined photos are written to. */
  readonly out: string;
}

export interface McpArgs {
  /** The project the tools work in. */
  readonly dir: string;
}

/** `meyar dashboard <report-dir>…`: the report folders to read, the port on loopback, and the time limit. */
export interface DashboardArgs {
  readonly folders: readonly string[];
  readonly port: number;
  /** Minutes until it stops by itself; null runs until Ctrl+C. */
  readonly forMinutes: number | null;
}

/** The dismissals file both `ai review` (reads it) and `ai dismiss` (adds to it) use by default. */
export const DEFAULT_DISMISSED_FILE = "meyar.dismissed.yaml";

export interface AiReviewArgs {
  readonly action: "review";
  readonly reportDir: string;
  readonly config: string;
  readonly dismissed: string;
  readonly dryRun: boolean;
  /** A flag replaces the settings' cap; null when the flag is absent. */
  readonly maxImages: number | null;
  readonly maxMinutes: number | null;
}

export interface AiDismissArgs {
  readonly action: "dismiss";
  readonly reportDir: string;
  readonly findingId: string;
  readonly dismissed: string;
}

/** `meyar ai suggest`: the project's own files are read with the run's options; nothing else is taken. */
export interface AiSuggestArgs {
  readonly action: "suggest";
  readonly config: string;
  readonly dryRun: boolean;
  /** A flag lowers the settings' cap; null when the flag is absent. */
  readonly maxMinutes: number | null;
  readonly map: string;
  readonly scenarios: string;
  readonly pack: string | null;
  /** The surface the journeys are for: the web unless --platform says android (then the android part of the map is read). */
  readonly platform: Platform;
}

/**
 * `meyar ai regress`: one bug, named by a finding of the report or by the developer's note (with an optional picture of
 * the report). Exactly one of findingId and note is set.
 */
export interface AiRegressArgs {
  readonly action: "regress";
  readonly reportDir: string;
  readonly findingId: string | null;
  readonly note: string | null;
  /** A plain file name, as --picture gives it; the picture is evidence/<name> in the report. */
  readonly picture: string | null;
  readonly config: string;
  readonly dryRun: boolean;
  readonly maxMinutes: number | null;
  readonly map: string;
  readonly scenarios: string;
  readonly pack: string | null;
}

/**
 * `meyar ai measure`: the layer's model over a folder of labelled cases, counted against their planted problems. It
 * reads the cases folder and the config only, and writes nothing.
 */
export interface AiMeasureArgs {
  readonly action: "measure";
  readonly config: string;
  /** The cases folder as the developer gave it; the default is the demo's cases. */
  readonly cases: string;
  readonly dryRun: boolean;
  readonly maxMinutes: number | null;
}

/**
 * `meyar ai import <report-dir>`: the developer's command that reads the agent's answers file, drops and
 * counts what the contract refuses, and writes the findings and the disclosure. It takes no cap and no
 * --dry-run: it sends nothing by design.
 */
export interface AiImportArgs {
  readonly action: "import";
  readonly reportDir: string;
  readonly config: string;
  readonly dismissed: string;
}

/**
 * `meyar ai choose <exploration-folder>`: asks the model which candidate of each element is the element (FR-033). Off by
 * default; with interface agent it writes the worklist for the developer's agent and sends nothing.
 */
export interface AiChooseArgs {
  readonly action: "choose";
  readonly folder: string;
  readonly config: string;
  readonly dryRun: boolean;
  /** A flag replaces the settings' cap; null when the flag is absent. */
  readonly maxImages: number | null;
  readonly maxMinutes: number | null;
}

export type AiArgs =
  | AiReviewArgs
  | AiDismissArgs
  | AiSuggestArgs
  | AiRegressArgs
  | AiMeasureArgs
  | AiImportArgs
  | AiChooseArgs;

/** The folder `meyar ai measure` reads when --cases is not given. */
export const DEFAULT_CASES_FOLDER = "fixtures/ai/cases";

export type ProposalAction = "list" | "show" | "accept" | "drop";

/** `meyar proposals list|show|accept|drop`: none of them needs the layer or a model. */
export interface ProposalsArgs {
  readonly action: ProposalAction;
  /** The proposal id for show, accept and drop; null for list. */
  readonly id: string | null;
  readonly scenarios: string;
  readonly map: string;
  readonly config: string | null;
  /** The project folder: the proposals folder is <dir>/meyar-proposals. */
  readonly dir: string;
}

/** `meyar rules approve <id>...`: a reviewer's approval of rules a model helped propose; the only file it writes is the rule's. */
export interface RulesArgs {
  readonly action: "approve";
  readonly ids: readonly string[];
  /** The project folder: the rules are in <dir>/meyar-rules/rules/. */
  readonly dir: string;
  readonly yes: boolean;
}

/** `meyar personas approve <id>...`: a reviewer's approval of personas, once read; the only file it writes is meyar.personas.yaml. */
export interface PersonasArgs {
  readonly action: "approve";
  readonly ids: readonly string[];
  /** The project folder: the personas are in <dir>/meyar.personas.yaml. */
  readonly dir: string;
  readonly yes: boolean;
}

export type SkillAction = "install" | "zip" | "instructions";

export interface SkillArgs {
  readonly action: SkillAction;
  /** zip: the skill; instructions: claude-project or chatgpt. */
  readonly name: string | null;
  /** install: the project folder (default .). */
  readonly dir: string;
  /** install: agents, claude or all. */
  readonly target: "agents" | "claude" | "all";
  readonly force: boolean;
  /** zip: where the file goes. */
  readonly out: string | null;
  readonly json: boolean;
}

export interface PackCheckArgs {
  /** A pack folder, or the id of a bundled pack. */
  readonly pack: string;
  readonly json: boolean;
}

/** `meyar tracking check [--tracking <file>] [--pack <folder|id>] [--scenarios <file>] [--json]` (spec 008). */
export interface TrackingCheckArgs {
  /** The plan from --tracking, or null to take the run's: the config's, else meyar.tracking.yaml when it exists. */
  readonly tracking: string | null;
  readonly pack: string | null;
  readonly scenarios: string;
  readonly json: boolean;
}

/** `meyar tracking propose <folder> [--out <file>]` (spec 008): the proposal from a report or exploration folder. */
export interface TrackingProposeArgs {
  /** The report folder (signals.json) or exploration folder (tracking-seen.json) the events come from. */
  readonly folder: string;
  /** Where the proposal goes; the default is meyar.tracking.proposed.yaml in the current directory. */
  readonly out: string;
}

/**
 * `meyar setup propose|accept|status` (contracts/cli.md "meyar setup"). Propose takes an address and the picks file; accept
 * takes the lines the developer names and the fingerprint of a yes given in the chat; status reads the project's files.
 */
export type SetupArgs =
  | {
      readonly action: "propose";
      readonly address: string;
      /** The picks file, or null when the agent gave none. */
      readonly from: string | null;
      readonly map: string;
      readonly config: string | null;
      readonly pack: string | null;
      readonly out: string;
      readonly maxMinutes: number;
      readonly sandbox: boolean;
      readonly json: boolean;
    }
  | {
      readonly action: "accept";
      /** The line keys named on the command line, each once. */
      readonly keys: readonly string[];
      readonly except: readonly string[];
      /** The fingerprint of the list, given when the yes was given in the chat; null for the terminal. */
      readonly chat: string | null;
      readonly map: string;
    }
  | {
      readonly action: "status";
      readonly map: string;
      readonly config: string | null;
      readonly scenarios: string;
      readonly json: boolean;
    };

/**
 * `meyar orders`: the sandbox mark, the readiness check, the permission for live orders, the list of orders and the
 * developer's settling of one. `run` is named here so that its refusal is a parsed command; it places nothing yet.
 */
export type OrdersArgs =
  | { readonly action: "mark"; readonly config: string | null }
  | {
      readonly action: "check";
      readonly config: string | null;
      readonly pack: string | null;
      readonly scenarios: string;
      readonly json: boolean;
      readonly sandbox: boolean;
    }
  | { readonly action: "allow"; readonly config: string | null }
  | { readonly action: "list"; readonly json: boolean }
  | {
      readonly action: "settle";
      /** The order's number, or null when the order is named by its id. */
      readonly number: string | null;
      /** The store's host, to tell two stores' equal numbers apart; null when not given. */
      readonly store: string | null;
      readonly id: string | null;
    }
  | {
      readonly action: "run";
      /** The store the order test places orders on: sandbox, or live (a terminal only, with the permission). Null when --on is not given: no default. */
      readonly on: "sandbox" | "live" | null;
      /** The journeys named with --scenario, each id once; empty when none. */
      readonly journeys: readonly string[];
      readonly config: string | null;
      readonly pack: string | null;
      readonly map: string;
      readonly scenarios: string;
      readonly tracking: string | null;
      readonly noTracking: boolean;
      /** --max-minutes, or null for the run's default. */
      readonly maxMinutes: number | null;
      /** The report folder (default meyar-orders), or null with --no-report. */
      readonly reportDir: string | null;
      readonly previous: string | null;
      readonly json: boolean;
      /** False with --no-sandbox: the browser's own sandbox is off, as for run. It is not the store's sandbox. */
      readonly sandbox: boolean;
    };

export type ParsedCommand =
  | { readonly command: "help" }
  | { readonly command: "version" }
  | { readonly command: "run"; readonly args: RunArgs }
  | { readonly command: "init"; readonly args: InitArgs }
  | { readonly command: "scenarios"; readonly args: ScenariosArgs }
  | { readonly command: "inspect"; readonly args: InspectArgs }
  | { readonly command: "map-check"; readonly args: MapCheckArgs }
  | { readonly command: "map-accept"; readonly args: MapAcceptArgs }
  | { readonly command: "explore"; readonly args: ExploreArgs }
  | { readonly command: "setup"; readonly args: SetupArgs }
  | { readonly command: "research"; readonly args: ResearchArgs }
  | { readonly command: "watch"; readonly args: WatchArgs }
  | { readonly command: "orders"; readonly args: OrdersArgs }
  | { readonly command: "android-inspect"; readonly args: AppToolArgs }
  | { readonly command: "android-map-check"; readonly args: AppToolArgs }
  | { readonly command: "pack-check"; readonly args: PackCheckArgs }
  | { readonly command: "tracking-check"; readonly args: TrackingCheckArgs }
  | { readonly command: "tracking-propose"; readonly args: TrackingProposeArgs }
  | { readonly command: "skill"; readonly args: SkillArgs }
  | { readonly command: "mcp"; readonly args: McpArgs }
  | { readonly command: "ai"; readonly args: AiArgs }
  | { readonly command: "proposals"; readonly args: ProposalsArgs }
  | { readonly command: "rules"; readonly args: RulesArgs }
  | { readonly command: "personas"; readonly args: PersonasArgs }
  | { readonly command: "dashboard"; readonly args: DashboardArgs }
  | { readonly command: "helper-build" }
  | { readonly command: "error"; readonly message: string };

/** Messages name the option that is wrong and never repeat what was typed. */
const OPTIONS = {
  pack: { type: "string" },
  config: { type: "string" },
  dir: { type: "string" },
  defaults: { type: "boolean" },
  force: { type: "boolean" },
  from: { type: "string" },
  "report-dir": { type: "string" },
  previous: { type: "string" },
  yes: { type: "boolean" },
  all: { type: "boolean" },
  slots: { type: "boolean" },
  "confirm-permission": { type: "boolean" },
  mode: { type: "string" },
  url: { type: "string" },
  customer: { type: "string" },
  target: { type: "string" },
  language: { type: "string", multiple: true },
  payment: { type: "string", multiple: true },
  "vat-registered": { type: "string" },
  apps: { type: "string" },
  questions: { type: "boolean" },
  scope: { type: "string", multiple: true },
  map: { type: "string" },
  scenarios: { type: "string" },
  scenario: { type: "string", multiple: true },
  on: { type: "string" },
  area: { type: "string", multiple: true },
  rule: { type: "string", multiple: true },
  list: { type: "boolean" },
  platform: { type: "string" },
  open: { type: "string" },
  serial: { type: "string" },
  port: { type: "string" },
  for: { type: "string" },
  steps: { type: "string" },
  cover: { type: "boolean" },
  out: { type: "string" },
  country: { type: "string", multiple: true },
  stage: { type: "string" },
  flag: { type: "string", multiple: true },
  json: { type: "boolean" },
  "max-minutes": { type: "string" },
  "dry-run": { type: "boolean" },
  "max-images": { type: "string" },
  dismissed: { type: "string" },
  note: { type: "string" },
  picture: { type: "string" },
  cases: { type: "string" },
  persona: { type: "string" },
  tracking: { type: "string" },
  "no-tracking": { type: "boolean" },
  "no-report": { type: "boolean" },
  "no-sandbox": { type: "boolean" },
  headed: { type: "boolean" },
  udid: { type: "string" },
  "confirm-production": { type: "boolean" },
  "production-scope": { type: "string" },
  interest: { type: "string", multiple: true },
  cart: { type: "string" },
  pages: { type: "string" },
  "max-pages": { type: "string" },
  "no-read-posts": { type: "boolean" },
  "read-posts": { type: "string" },
  "read-posts-per-visit": { type: "string" },
  "keep-pictures": { type: "boolean" },
  lang: { type: "string" },
  stories: { type: "boolean" },
  first: { type: "string", multiple: true },
  never: { type: "string", multiple: true },
  "proposal-out": { type: "string" },
  except: { type: "string", multiple: true },
  chat: { type: "string" },
  store: { type: "string" },
  id: { type: "string" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
} as const;

const fail = (message: string): ParsedCommand => ({ command: "error", message });

/** Where the project's files are. They are given to every command of a project as one set, so each of them takes all four. */
const FILE_OPTIONS = ["config", "pack", "map", "scenarios"] as const;
const PROFILE_OPTIONS = ["country", "stage", "flag"] as const;
const APP_OPTIONS = ["serial", "udid", "confirm-production", "production-scope"] as const;
const BROWSER_OPTIONS = ["no-sandbox", "headed"] as const;

/**
 * The options each command acts on, for the commands that do not check their own above. An option that is known but not
 * in its command's list is refused by name: accepted and ignored, it would let a developer believe it worked (spec 010,
 * FR-014). `meyar run --scenario` was such an option up to 0.3.2.
 */
export const COMMAND_OPTIONS = {
  run: [
    ...FILE_OPTIONS,
    ...PROFILE_OPTIONS,
    ...APP_OPTIONS,
    ...BROWSER_OPTIONS,
    ...(["platform", "json", "max-minutes", "persona", "previous"] as const),
    ...(["report-dir", "no-report", "tracking", "no-tracking"] as const),
    ...(["area", "scenario", "rule", "all", "list"] as const),
  ],
  inspect: [
    ...FILE_OPTIONS,
    ...BROWSER_OPTIONS,
    ...(["platform", "steps", "max-minutes", "cover"] as const),
    "scenario",
  ],
  "map check": [
    ...FILE_OPTIONS,
    ...BROWSER_OPTIONS,
    ...(["platform", "out", "json", "max-minutes"] as const),
  ],
  "inspect --platform": [
    ...FILE_OPTIONS,
    ...PROFILE_OPTIONS,
    ...(["platform", "serial", "udid", "open"] as const),
  ],
  "map check --platform": [
    ...FILE_OPTIONS,
    ...PROFILE_OPTIONS,
    ...APP_OPTIONS,
    ...(["platform", "out", "json", "max-minutes"] as const),
  ],
  init: [
    ...(["dir", "out", "defaults", "force", "confirm-permission", "mode", "url"] as const),
    ...(["country", "customer", "language", "payment", "stage"] as const),
    ...(["vat-registered", "apps", "scope", "questions", "json"] as const),
  ],
  "scenarios propose": [...FILE_OPTIONS, "platform", "out", "from", "json"],
  "scenarios approve": [...FILE_OPTIONS, "platform", "from", "yes"],
  "scenarios status": [...FILE_OPTIONS, "platform", "json"],
  "skill install": ["dir", "target", "force", "json"],
  "skill zip": ["out"],
  "skill instructions": [],
  "pack check": [...FILE_OPTIONS, "json"],
  mcp: ["dir"],
  "helper build": [],
  "setup propose": ["from", "map", "config", "pack", "out", "max-minutes", "no-sandbox", "json"],
  "setup accept": ["map", "except", "chat"],
  "setup status": ["map", "config", "scenarios", "json"],
  watch: [
    ...FILE_OPTIONS,
    ...(["no-sandbox", "scenario", "max-minutes", "tracking", "report-dir", "json"] as const),
  ],
  "orders mark": ["config"],
  "orders check": ["config", "pack", "scenarios", "json", "no-sandbox"],
  "orders allow": ["config"],
  "orders list": ["json"],
  "orders settle": ["store", "id"],
  "orders run": [
    ...FILE_OPTIONS,
    ...(["on", "scenario", "tracking", "no-tracking", "max-minutes", "report-dir"] as const),
    ...(["no-report", "previous", "json", "no-sandbox"] as const),
  ],
} as const satisfies Readonly<Record<string, readonly (keyof typeof OPTIONS)[]>>;

/** The ids given with a repeatable option, split on commas and spaces as --scope is, each id once. */
function idsOf(given: readonly string[] | undefined): string[] {
  const ids = (given ?? []).flatMap((value) => value.split(/[\s,]+/u).filter((id) => id !== ""));
  return [...new Set(ids)];
}

/** The command's name in COMMAND_OPTIONS, or null when its own parser already refuses what it does not take. */
function optionsKeyOf(parsed: ParsedCommand): keyof typeof COMMAND_OPTIONS | null {
  switch (parsed.command) {
    case "run":
    case "inspect":
    case "init":
    case "mcp":
      return parsed.command;
    case "map-check":
      return "map check";
    case "android-inspect":
      return "inspect --platform";
    case "android-map-check":
      return "map check --platform";
    case "scenarios":
      return `scenarios ${parsed.args.action}`;
    case "skill":
      return `skill ${parsed.args.action}`;
    case "pack-check":
      return "pack check";
    case "setup":
      return `setup ${parsed.args.action}`;
    case "watch":
      return "watch";
    case "orders":
      return `orders ${parsed.args.action}`;
    case "helper-build":
      return "helper build";
    default:
      return null;
  }
}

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
  const command = parseOperands(values, positionals);
  const key = optionsKeyOf(command);
  if (key === null) return command;
  const acted: readonly string[] = COMMAND_OPTIONS[key];
  const unused = Object.entries(values).find(
    ([name, value]) => value !== undefined && !acted.includes(name),
  );
  return unused === undefined
    ? command
    : fail(
        `--${unused[0]} has no effect on meyar ${key}, so nothing was started. See meyar --help.`,
      );
}

function parseOperands(values: ParsedValues, positionals: readonly string[]): ParsedCommand {
  const [first, ...rest] = positionals;
  // `meyar orders` takes its own options and refuses the others by name, as parseCommand does for the rest.
  if (first === "orders") return parseOrders(values, rest);
  // --tracking is read by meyar tracking check as well as meyar run, so this branch comes before the guard below.
  if (first === "tracking") return parseTracking(values, rest);
  // --tracking and --no-tracking belong to meyar run alone; every other command refuses them as unknown options.
  if (
    first !== "run" &&
    first !== "watch" &&
    (values.tracking !== undefined || values["no-tracking"] === true)
  ) {
    return fail("An option is not known or is missing its value. See meyar --help.");
  }
  if (first === "run" && values.tracking !== undefined && values["no-tracking"] === true) {
    return fail("--tracking and --no-tracking cannot be given together.");
  }
  // --no-report belongs to meyar run alone, as --no-tracking does.
  if (first !== "run" && values["no-report"] === true) {
    return fail("An option is not known or is missing its value. See meyar --help.");
  }
  if (first === "run" && values["no-report"] === true && values["report-dir"] !== undefined) {
    return fail("--report-dir and --no-report cannot be given together.");
  }
  if (first === "explore") return parseExplore(values, rest);
  if (first === "research") return parseResearch(values, rest);
  if (first === "watch") return parseWatch(values, rest);
  // These options belong to research alone; every other command refuses them by name.
  for (const name of RESEARCH_ONLY_OPTIONS) {
    if (values[name] !== undefined) return fail(`--${name} goes with research.`);
  }
  // These options belong to explore alone; every other command refuses them by name.
  for (const name of EXPLORE_ONLY_OPTIONS) {
    if (values[name] !== undefined) return fail(`--${name} goes with explore.`);
  }
  // The ai branch returns first: its --max-minutes range (1 to 60) is not the run's (1 to 120).
  if (first === "ai") return parseAi(values, rest);
  if (first === "dashboard") return parseDashboard(values, rest);
  if (first === "proposals") return parseProposals(values, rest);
  if (first === "rules") return parseRules(values, rest);
  if (first === "personas") return parsePersonas(values, rest);
  if (first === "map" && rest[0] === "accept") return parseMapAccept(values, rest.slice(1));
  // These options belong to the ai command alone; every other command refuses them as unknown.
  if (
    values["dry-run"] !== undefined ||
    values["max-images"] !== undefined ||
    values.dismissed !== undefined ||
    values.note !== undefined ||
    values.picture !== undefined ||
    values.cases !== undefined
  ) {
    return fail("An option is not known or is missing its value. See meyar --help.");
  }
  // --port and --for belong to the dashboard alone.
  if (values.port !== undefined || values.for !== undefined) {
    return fail("An option is not known or is missing its value. See meyar --help.");
  }
  // --all and --slots belong to map accept alone.
  if (values.all !== undefined && first !== "run") return fail("--all goes with map accept.");
  if (values.slots !== undefined) return fail("--slots goes with map accept.");
  const isMapCheck = first === "map" && rest[0] === "check";
  const command = isMapCheck ? "map-check" : first;
  const operands = isMapCheck ? rest.slice(1) : rest;
  const isTool = command === "run" || command === "inspect" || command === "map-check";
  // --serial is read by an Android run, inspect or map check only (an iOS run refuses it by name below); every other
  // command refuses it as an unknown option.
  if (
    values.serial !== undefined &&
    !(isTool && (values.platform === "android" || values.platform === "ios"))
  ) {
    return fail("An option is not known or is missing its value. See meyar --help.");
  }
  // --udid names an iOS Simulator for an iOS run, inspect or map check; every other command refuses it as an unknown option.
  if (values.udid !== undefined && !(isTool && values.platform === "ios")) {
    return fail("An option is not known or is missing its value. See meyar --help.");
  }
  // --persona is the web run's alone; every other command refuses it as an unknown option.
  if (values.persona !== undefined && command !== "run") {
    return fail("An option is not known or is missing its value. See meyar --help.");
  }
  // --confirm-production and --production-scope belong to `meyar run` and `meyar map-check` on an app platform (a
  // map check walks the approved journeys, presses included); every other command, and the web, refuses them as
  // unknown options.
  if (
    (values["confirm-production"] !== undefined || values["production-scope"] !== undefined) &&
    !(
      (command === "run" || command === "map-check") &&
      (values.platform === "android" || values.platform === "ios")
    )
  ) {
    return fail("An option is not known or is missing its value. See meyar --help.");
  }
  if (
    values["production-scope"] !== undefined &&
    values["production-scope"] !== "read_only" &&
    values["production-scope"] !== "full"
  ) {
    return fail("--production-scope takes read_only or full.");
  }
  // --cover belongs to inspect alone; every other command refuses it as an unknown option.
  if (values.cover !== undefined && first !== "inspect") {
    return fail("An option is not known or is missing its value. See meyar --help.");
  }
  // --apps presets the init interview's app question; every other command refuses it as an unknown option.
  if (values.apps !== undefined && command !== "init") {
    return fail("An option is not known or is missing its value. See meyar --help.");
  }
  if (first === "scenarios") return parseScenarios(values, rest);
  if (first === "setup") return parseSetup(values, rest);
  // --from is read by scenarios propose and approve, map accept and setup propose; every other command refuses it.
  if (values.from !== undefined) {
    return fail("--from goes with scenarios propose and approve, map accept and setup propose.");
  }
  // --except and --chat are read by setup accept alone.
  if (values.except !== undefined || values.chat !== undefined) {
    return fail("An option is not known or is missing its value. See meyar --help.");
  }
  // --platform is read by the scenarios command, run, inspect and map check; the others refuse it as an unknown option.
  if (values.platform !== undefined && !isTool) {
    return fail("An option is not known or is missing its value. See meyar --help.");
  }
  // --open outlines the screen a deep link opens: an app's inspect only.
  if (
    values.open !== undefined &&
    !(command === "inspect" && (values.platform === "android" || values.platform === "ios"))
  ) {
    return fail("An option is not known or is missing its value. See meyar --help.");
  }
  if (first === "helper") return parseHelper(rest);
  if (first === "pack") return parsePackCheck(values, rest);
  if (first === "skill") return parseSkill(values, rest);
  if (first === "mcp") {
    return rest.length > 0
      ? fail("meyar mcp takes --dir only.")
      : { command: "mcp", args: { dir: values.dir ?? "." } };
  }
  if (command === "init") return parseInit(values, operands);
  if (command === "scenarios") return parseScenarios(values, operands);
  if (command !== "run" && command !== "inspect" && command !== "map-check") {
    return fail("The command is not known. See meyar --help.");
  }
  const platform = values.platform ?? "web";
  if (!(COMMAND_PLATFORMS as readonly string[]).includes(platform)) {
    return fail(`--platform is one of ${COMMAND_PLATFORMS.join(", ")}.`);
  }
  if (command === "run" && platform === "ios") {
    if (operands.length > 0)
      return fail("An iOS run takes no address. The app is named by ios.app.");
    if (values["no-sandbox"] === true) return fail("--no-sandbox does not apply to iOS.");
    if (values.headed === true) return fail("--headed does not apply to iOS.");
    if (values.serial !== undefined) {
      return fail("--serial is the Android emulator flag and does not apply to iOS.");
    }
    if (
      values.udid !== undefined &&
      !/^[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}$/u.test(values.udid)
    ) {
      return fail(identifierNotBootedError(values.udid).message);
    }
  }
  if (command !== "run" && platform === "ios") {
    if (operands.length > 0) {
      return fail(
        `An iOS ${command === "inspect" ? "inspect" : "map check"} takes no address. The app is named by ios.app.`,
      );
    }
    if (values["no-sandbox"] === true || values.headed === true) {
      return fail("--no-sandbox and --headed have no meaning on iOS.");
    }
    if (values.serial !== undefined) {
      return fail("--serial is the Android emulator flag and does not apply to iOS.");
    }
    if (values.scenario !== undefined || values.steps !== undefined) {
      return fail("--scenario and --steps are not available on iOS.");
    }
    if (values.cover === true) return fail("--cover is not available on iOS.");
    if (
      values.udid !== undefined &&
      !/^[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}$/u.test(values.udid)
    ) {
      return fail(identifierNotBootedError(values.udid).message);
    }
  }
  if (command !== "run" && platform === "android") {
    if (operands.length > 0) {
      return fail(
        `An Android ${command === "inspect" ? "inspect" : "map check"} takes no address. The app is named by android.app.`,
      );
    }
    if (values["no-sandbox"] === true || values.headed === true) {
      return fail("--no-sandbox and --headed have no meaning on Android.");
    }
    if (values.serial !== undefined && !/^emulator-\d+$/u.test(values.serial)) {
      return fail(
        "--serial takes an emulator serial such as emulator-5554; only emulators are used.",
      );
    }
    if (values.scenario !== undefined || values.steps !== undefined) {
      return fail("--scenario and --steps are not available on Android.");
    }
    if (values.cover === true) return fail("--cover is not available on Android.");
  }
  if (command === "run") {
    if (values.persona !== undefined) {
      if (!isPersonaId(values.persona)) return fail(PERSONA_ID_MESSAGE);
    }
    if (platform === "android") {
      if (operands.length > 0)
        return fail("An Android run takes no address. The app is named by android.app.");
      if (values["no-sandbox"] === true || values.headed === true) {
        return fail("--no-sandbox and --headed have no meaning on Android.");
      }
      if (values.serial !== undefined && !/^emulator-\d+$/u.test(values.serial)) {
        return fail(
          "--serial takes an emulator serial such as emulator-5554; only emulators are used.",
        );
      }
    }
  }
  const [url, ...extra] = operands;
  const appTool = command !== "run" && (platform === "android" || platform === "ios");
  if (!appTool && (extra.length > 0 || (url === undefined && command !== "run"))) {
    return fail("Give exactly one store address after the command.");
  }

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

  const common = {
    url: url as string,
    pack: values.pack ?? null,
    map: values.map ?? "meyar.map.json",
    scenarios: values.scenarios ?? "meyar.scenarios.yaml",
    json: values.json === true,
    maxMinutes,
    sandbox: values["no-sandbox"] !== true,
    headed: values.headed === true,
    config: values.config ?? null,
  };
  const productionScope: ProductionScope | null =
    values["production-scope"] === "read_only"
      ? "read_only"
      : values["production-scope"] === "full"
        ? "full"
        : null;
  if (appTool) {
    // The kind names are kept for the Android commands; the args carry the platform (android or ios).
    return {
      command: command === "inspect" ? "android-inspect" : "android-map-check",
      args: {
        ...common,
        pack: common.pack,
        config: values.config ?? null,
        countries: countries === null ? null : countries.map((country) => country.toUpperCase()),
        stage: stage as Stage | null,
        flags: [...new Set(flags)],
        platform: platform as AppToolPlatform,
        serial: values.serial ?? null,
        udid: values.udid ?? null,
        open: values.open ?? null,
        out: values.out ?? "meyar-map-check",
        // Set only when given (map-check alone takes them), so every other call's arguments are what they were.
        ...(values["confirm-production"] === true ? { confirmProduction: true } : {}),
        ...(productionScope === null ? {} : { productionScope }),
      },
    };
  }
  if (command === "inspect") {
    if (values.cover === true && values.scenario !== undefined) {
      return fail("--cover and --scenario cannot be given together.");
    }
    if (values.cover === true && values.steps !== undefined) {
      return fail("--cover and --steps cannot be given together.");
    }
    if (values.scenario === undefined && steps !== null)
      return fail("--steps goes with --scenario.");
    if (values.scenario !== undefined && values.scenario.length > 1)
      return fail("meyar inspect takes one --scenario. Give one journey id.");
    return {
      command,
      args: {
        ...common,
        scenario: values.scenario?.[0] ?? null,
        steps,
        cover: values.cover === true,
      },
    };
  }
  if (command === "run") {
    const choiceOptions = [values.area, values.scenario, values.rule];
    const choiceCount = choiceOptions.filter((given) => given !== undefined).length;
    if (values.all === true && choiceCount > 0) {
      return fail("--all goes alone: drop --area, --scenario and --rule, or drop --all.");
    }
    if (values.list === true && (choiceCount > 0 || values.all === true)) {
      return fail(
        "--list prints the choices and checks nothing: drop --all, --area, --scenario and --rule.",
      );
    }
    return {
      command,
      args: {
        ...common,
        url: url ?? null,
        pack: common.pack,
        config: values.config ?? null,
        reportDir:
          values["no-report"] === true ? null : (values["report-dir"] ?? DEFAULT_REPORT_DIR),
        previous: values.previous ?? null,
        countries: countries === null ? null : countries.map((country) => country.toUpperCase()),
        stage: stage as Stage | null,
        flags: [...new Set(flags)],
        platform: platform as Platform,
        serial: values.serial ?? null,
        // Set only when given, so every other run's arguments are exactly what they were.
        ...(values["confirm-production"] === true ? { confirmProduction: true } : {}),
        ...(productionScope === null ? {} : { productionScope }),
        ...(platform === "ios" && values.udid !== undefined ? { udid: values.udid } : {}),
        persona: values.persona ?? null,
        tracking: values.tracking ?? null,
        noTracking: values["no-tracking"] === true,
        areas: idsOf(values.area),
        journeys: idsOf(values.scenario),
        rules: idsOf(values.rule),
        all: values.all === true,
        list: values.list === true,
      },
    };
  }
  return { command, args: { ...common, pack: common.pack, out: values.out ?? "meyar-map-check" } };
}

type ParsedValues = ReturnType<
  typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true; strict: true }>
>["values"];

/** The options each ai action takes; any other option given with it is refused. */
export const AI_OPTIONS = {
  review: ["config", "dry-run", "max-images", "max-minutes", "dismissed"],
  dismiss: ["dismissed"],
  suggest: ["config", "dry-run", "max-minutes", "map", "scenarios", "pack", "platform"],
  regress: ["config", "dry-run", "max-minutes", "map", "scenarios", "pack", "note", "picture"],
  measure: ["config", "dry-run", "max-minutes", "cases"],
  import: ["config", "dismissed"],
  choose: ["config", "dry-run", "max-images", "max-minutes"],
} as const;

/** The most characters a --note may hold, once its ends are trimmed. */
const NOTE_MAX_CHARACTERS = 240;
/** A picture is named by its plain file name, never a path: the folder is always evidence/. */
const PICTURE_NAME = /^[A-Za-z0-9._-]+$/u;

/** A whole number from `min` to `max` written in plain digits, or null when the text is not one. */
function wholeInRange(text: string, min: number, max: number): number | null {
  if (!/^\d{1,4}$/u.test(text)) return null;
  const value = Number(text);
  return value >= min && value <= max ? value : null;
}

function parseAi(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  const [action, ...rest] = operands;
  if (
    action !== "review" &&
    action !== "dismiss" &&
    action !== "suggest" &&
    action !== "regress" &&
    action !== "measure" &&
    action !== "import" &&
    action !== "choose"
  ) {
    return fail(
      "meyar ai takes review, choose, import, dismiss, suggest, regress or measure. See meyar --help.",
    );
  }
  const allowed: readonly string[] = AI_OPTIONS[action];
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && !allowed.includes(name)) {
      return fail(`meyar ai ${action} does not take --${name}. See meyar --help.`);
    }
  }
  if (action === "regress") return parseRegress(values, rest);
  if (action === "measure") return parseMeasure(values, rest);
  if (action === "choose") return parseChoose(values, rest);
  if (action === "suggest") {
    if (rest.length !== 0) return fail("meyar ai suggest takes no operand. See meyar --help.");
    let maxMinutes: number | null = null;
    if (values["max-minutes"] !== undefined) {
      maxMinutes = wholeInRange(values["max-minutes"], 1, 60);
      if (maxMinutes === null) return fail("--max-minutes must be a whole number from 1 to 60.");
    }
    const platform = values.platform ?? "web";
    if (!(COMMAND_PLATFORMS as readonly string[]).includes(platform)) {
      return fail(`--platform is one of ${COMMAND_PLATFORMS.join(", ")}.`);
    }
    return {
      command: "ai",
      args: {
        action,
        config: values.config ?? DEFAULT_CONFIG_FILE,
        dryRun: values["dry-run"] === true,
        maxMinutes,
        platform: platform as Platform,
        map: values.map ?? "meyar.map.json",
        scenarios: values.scenarios ?? "meyar.scenarios.yaml",
        pack: values.pack ?? null,
      },
    };
  }
  const dismissed = values.dismissed ?? DEFAULT_DISMISSED_FILE;
  if (action === "import") {
    const [reportDir] = rest;
    if (rest.length !== 1 || reportDir === undefined) {
      return fail("meyar ai import takes one report folder. See meyar --help.");
    }
    return {
      command: "ai",
      args: { action, reportDir, config: values.config ?? DEFAULT_CONFIG_FILE, dismissed },
    };
  }
  if (action === "dismiss") {
    const [reportDir, findingId] = rest;
    if (rest.length !== 2 || reportDir === undefined || findingId === undefined) {
      return fail("meyar ai dismiss takes a report folder and a finding id. See meyar --help.");
    }
    return { command: "ai", args: { action, reportDir, findingId, dismissed } };
  }
  const [reportDir] = rest;
  if (rest.length !== 1 || reportDir === undefined) {
    return fail("meyar ai review takes one report folder. See meyar --help.");
  }
  let maxImages: number | null = null;
  if (values["max-images"] !== undefined) {
    maxImages = wholeInRange(values["max-images"], 1, 500);
    if (maxImages === null) return fail("--max-images must be a whole number from 1 to 500.");
  }
  let maxMinutes: number | null = null;
  if (values["max-minutes"] !== undefined) {
    maxMinutes = wholeInRange(values["max-minutes"], 1, 60);
    if (maxMinutes === null) return fail("--max-minutes must be a whole number from 1 to 60.");
  }
  return {
    command: "ai",
    args: {
      action,
      reportDir,
      config: values.config ?? DEFAULT_CONFIG_FILE,
      dismissed,
      dryRun: values["dry-run"] === true,
      maxImages,
      maxMinutes,
    },
  };
}

/** `meyar ai choose <exploration-folder> [options]`: one folder, and the caps of the layer's own options. */
function parseChoose(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  const [folder] = operands;
  if (operands.length !== 1 || folder === undefined) {
    return fail("meyar ai choose takes one exploration folder. See meyar --help.");
  }
  let maxImages: number | null = null;
  if (values["max-images"] !== undefined) {
    maxImages = wholeInRange(values["max-images"], 1, 500);
    if (maxImages === null) return fail("--max-images must be a whole number from 1 to 500.");
  }
  let maxMinutes: number | null = null;
  if (values["max-minutes"] !== undefined) {
    maxMinutes = wholeInRange(values["max-minutes"], 1, 60);
    if (maxMinutes === null) return fail("--max-minutes must be a whole number from 1 to 60.");
  }
  return {
    command: "ai",
    args: {
      action: "choose",
      folder,
      config: values.config ?? DEFAULT_CONFIG_FILE,
      dryRun: values["dry-run"] === true,
      maxImages,
      maxMinutes,
    },
  };
}

/**
 * `meyar ai regress <report-dir> <finding-id>` or `meyar ai regress <report-dir> --note <text> [--picture <name>]`.
 * A finding brings its own picture and words, so --note and --picture are refused with a finding id.
 */
function parseRegress(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  const [reportDir, findingId, ...extra] = operands;
  if (reportDir === undefined || extra.length > 0) {
    return fail(
      "meyar ai regress takes a report folder, then a finding id or --note. See meyar --help.",
    );
  }
  if (findingId !== undefined) {
    if (values.note !== undefined) {
      return fail("meyar ai regress with a finding id takes no --note. See meyar --help.");
    }
    if (values.picture !== undefined) {
      return fail("meyar ai regress with a finding id takes no --picture. See meyar --help.");
    }
  } else {
    if (values.picture !== undefined && values.note === undefined) {
      return fail("--picture needs --note. See meyar --help.");
    }
    if (values.note === undefined) {
      return fail(
        "meyar ai regress takes a finding id, or --note with the developer's own words. See meyar --help.",
      );
    }
  }

  let note: string | null = null;
  if (findingId === undefined) {
    const trimmed = (values.note ?? "").trim();
    if (trimmed === "" || [...trimmed].length > NOTE_MAX_CHARACTERS) {
      return fail("--note must be 1 to 240 characters. See meyar --help.");
    }
    note = trimmed;
  }
  let picture: string | null = null;
  if (values.picture !== undefined) {
    if (!PICTURE_NAME.test(values.picture)) {
      return fail("--picture must be a plain file name, such as screen-2.png. See meyar --help.");
    }
    picture = values.picture;
  }
  let maxMinutes: number | null = null;
  if (values["max-minutes"] !== undefined) {
    maxMinutes = wholeInRange(values["max-minutes"], 1, 60);
    if (maxMinutes === null) return fail("--max-minutes must be a whole number from 1 to 60.");
  }
  return {
    command: "ai",
    args: {
      action: "regress",
      reportDir,
      findingId: findingId ?? null,
      note,
      picture,
      config: values.config ?? DEFAULT_CONFIG_FILE,
      dryRun: values["dry-run"] === true,
      maxMinutes,
      map: values.map ?? "meyar.map.json",
      scenarios: values.scenarios ?? "meyar.scenarios.yaml",
      pack: values.pack ?? null,
    },
  };
}

/** `meyar ai measure [--cases <folder>]`: it takes no operand. */
function parseMeasure(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  if (operands.length !== 0) return fail("meyar ai measure takes no operand. See meyar --help.");
  let maxMinutes: number | null = null;
  if (values["max-minutes"] !== undefined) {
    maxMinutes = wholeInRange(values["max-minutes"], 1, 60);
    if (maxMinutes === null) return fail("--max-minutes must be a whole number from 1 to 60.");
  }
  return {
    command: "ai",
    args: {
      action: "measure",
      config: values.config ?? DEFAULT_CONFIG_FILE,
      cases: values.cases ?? DEFAULT_CASES_FOLDER,
      dryRun: values["dry-run"] === true,
      maxMinutes,
    },
  };
}

const DASHBOARD_DEFAULT_PORT = 4180;
const DASHBOARD_MAX_MINUTES = 1440;

/** `meyar dashboard <report-dir>…`: only --port and --for are its own; every other option is refused. */
function parseDashboard(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && name !== "port" && name !== "for") {
      return fail(`meyar dashboard does not take --${name}. See meyar --help.`);
    }
  }
  if (operands.length === 0) {
    return fail("meyar dashboard takes one or more report folders. See meyar --help.");
  }
  let port = DASHBOARD_DEFAULT_PORT;
  if (values.port !== undefined) {
    port = /^\d{1,5}$/u.test(values.port) ? Number(values.port) : Number.NaN;
    if (!(port >= 1 && port <= 65535)) return fail("--port takes a whole number from 1 to 65535.");
  }
  let forMinutes: number | null = null;
  if (values.for !== undefined) {
    forMinutes = /^\d+(?:\.\d+)?$/u.test(values.for) ? Number(values.for) : Number.NaN;
    if (!(forMinutes > 0 && forMinutes <= DASHBOARD_MAX_MINUTES)) {
      return fail(`--for takes a number of minutes above 0 and at most ${DASHBOARD_MAX_MINUTES}.`);
    }
  }
  return { command: "dashboard", args: { folders: operands, port, forMinutes } };
}

const PROPOSAL_ACTIONS = ["list", "show", "accept", "drop"] as const;
/** The options each proposals action takes: the same project files as the run, and the folder. */
const PROPOSAL_OPTIONS = ["scenarios", "map", "config", "dir"] as const;

/** `meyar proposals`: the id is checked here, before any file is named by it. */
function parseProposals(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && !(PROPOSAL_OPTIONS as readonly string[]).includes(name)) {
      return fail(`meyar proposals does not take --${name}. See meyar --help.`);
    }
  }
  const [action, ...rest] = operands;
  if (!(PROPOSAL_ACTIONS as readonly (string | undefined)[]).includes(action)) {
    return fail("meyar proposals takes list, show, accept or drop. See meyar --help.");
  }
  const common = {
    scenarios: values.scenarios ?? "meyar.scenarios.yaml",
    map: values.map ?? "meyar.map.json",
    config: values.config ?? null,
    dir: values.dir ?? ".",
  };
  if (action === "list") {
    if (rest.length > 0) return fail("meyar proposals list takes options only.");
    return { command: "proposals", args: { action, id: null, ...common } };
  }
  const [id, ...extra] = rest;
  if (id === undefined || extra.length > 0) {
    return fail(`meyar proposals ${action} takes one proposal id. See meyar --help.`);
  }
  if (!/^[a-z][a-z0-9-]*$/u.test(id) || id.length > 60) {
    return fail("A proposal id is lower-case words joined by hyphens, at most 60 characters.");
  }
  return { command: "proposals", args: { action: action as ProposalAction, id, ...common } };
}

/** `meyar rules approve`: the ids are checked here, before any file is named by them; --dir and --yes are the only options. */
function parseRules(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && name !== "dir" && name !== "yes") {
      return fail(`meyar rules does not take --${name}. See meyar --help.`);
    }
  }
  const [action, ...ids] = operands;
  if (action !== "approve") return fail("meyar rules takes approve. See meyar --help.");
  if (ids.length === 0) {
    return fail("meyar rules approve takes one or more rule ids. See meyar --help.");
  }
  if (!ids.every((id) => RULE_ID.test(id))) {
    return fail("A rule id is lower-case words joined by dots, such as checkout.vat.");
  }
  return {
    command: "rules",
    args: {
      action,
      ids: [...new Set(ids)],
      dir: values.dir ?? ".",
      yes: values.yes === true,
    },
  };
}

const PERSONA_ID = /^[a-z][a-z0-9-]*$/u;
const PERSONA_ID_MESSAGE =
  "A persona id is lower-case words joined by hyphens, at most 60 characters.";

/** A persona id: lower-case words joined by hyphens, at most 60 characters. */
function isPersonaId(id: string): boolean {
  return PERSONA_ID.test(id) && id.length <= 60;
}

/** `meyar personas approve`: the ids are checked here, before any file is named by them; --dir and --yes are the only options. */
function parsePersonas(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && name !== "dir" && name !== "yes") {
      return fail(`meyar personas does not take --${name}. See meyar --help.`);
    }
  }
  const [action, ...ids] = operands;
  if (action !== "approve") return fail("meyar personas takes approve. See meyar --help.");
  if (ids.length === 0) {
    return fail("meyar personas approve takes one or more persona ids. See meyar --help.");
  }
  if (!ids.every(isPersonaId)) return fail(PERSONA_ID_MESSAGE);
  return {
    command: "personas",
    args: {
      action,
      ids: [...new Set(ids)],
      dir: values.dir ?? ".",
      yes: values.yes === true,
    },
  };
}

const SKILL_ACTIONS = ["install", "zip", "instructions"] as const;
const INSTRUCTION_TARGETS = ["claude-project", "chatgpt"] as const;

function parseSkill(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  const [action, name, ...extra] = operands;
  if (!(SKILL_ACTIONS as readonly (string | undefined)[]).includes(action)) {
    return fail(`meyar skill takes one of: ${SKILL_ACTIONS.join(", ")}.`);
  }
  const target = values.target ?? "all";
  if (target !== "agents" && target !== "claude" && target !== "all") {
    return fail("--target is one of agents, claude, all.");
  }
  if (extra.length > 0) return fail("meyar skill takes one name at most.");
  if (action === "install") {
    if (name !== undefined) return fail("meyar skill install takes options only.");
    if (values.out !== undefined) return fail("--out goes with zip.");
  } else {
    if (values.target !== undefined || values.force === true) {
      return fail("--target and --force go with install.");
    }
    if (name === undefined) {
      return fail(
        action === "zip"
          ? "Give the skill to zip after meyar skill zip."
          : `Give one of ${INSTRUCTION_TARGETS.join(", ")} after meyar skill instructions.`,
      );
    }
    if (action === "instructions" && !(INSTRUCTION_TARGETS as readonly string[]).includes(name)) {
      return fail(`meyar skill instructions takes one of: ${INSTRUCTION_TARGETS.join(", ")}.`);
    }
    if (action === "instructions" && values.out !== undefined) return fail("--out goes with zip.");
  }
  return {
    command: "skill",
    args: {
      action: action as SkillAction,
      name: name ?? null,
      dir: values.dir ?? ".",
      target,
      force: values.force === true,
      out: values.out ?? null,
      json: values.json === true,
    },
  };
}

const SETUP_ACTIONS = ["propose", "accept", "status"] as const;
const FINGERPRINT = /^sha256:[0-9a-f]{64}$/u;
/** A line key: an element id, `page:<name>`, or `entry:<id>`, whose id may hold a hyphen. */
const SETUP_KEY = /^(?:(?:page|entry):)?[a-z][a-z0-9_.-]*$/u;

/**
 * `meyar setup propose|accept|status`: the operands and the values are checked here. An option a setup action does not
 * act on is refused by COMMAND_OPTIONS, by name, as every command's are.
 */
function parseSetup(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  const [action, ...rest] = operands;
  if (action === undefined || !(SETUP_ACTIONS as readonly string[]).includes(action)) {
    return fail(`meyar setup takes one of: ${SETUP_ACTIONS.join(", ")}. See meyar --help.`);
  }
  if (action === "propose") {
    if (rest.length !== 1) return fail("meyar setup propose takes one store address.");
    const maxMinutes =
      values["max-minutes"] === undefined ? 10 : wholeInRange(values["max-minutes"], 1, 60);
    if (maxMinutes === null) {
      return fail("--max-minutes takes a whole number from 1 to 60 for setup propose.");
    }
    return {
      command: "setup",
      args: {
        action: "propose",
        address: rest[0] as string,
        from: values.from ?? null,
        map: values.map ?? "meyar.map.json",
        config: values.config ?? null,
        pack: values.pack ?? null,
        out: values.out ?? SETUP_FOLDER,
        maxMinutes,
        sandbox: values["no-sandbox"] !== true,
        json: values.json === true,
      },
    };
  }
  if (action === "accept") {
    if (!rest.every((key) => SETUP_KEY.test(key))) {
      return fail(
        "A line key is an element id such as checkout.vat, or page:<name>, or entry:<id>. See meyar setup status.",
      );
    }
    if (values.chat !== undefined && !FINGERPRINT.test(values.chat)) {
      return fail("--chat takes the fingerprint that meyar setup propose printed: sha256:<hex>.");
    }
    const except = [...new Set(values.except ?? [])];
    if (!except.every((key) => SETUP_KEY.test(key))) {
      return fail("--except takes a line key, as accept does, given more than once if needed.");
    }
    return {
      command: "setup",
      args: {
        action: "accept",
        keys: [...new Set(rest)],
        except,
        chat: values.chat ?? null,
        map: values.map ?? "meyar.map.json",
      },
    };
  }
  if (rest.length > 0) return fail("meyar setup status takes no address. See meyar --help.");
  return {
    command: "setup",
    args: {
      action: "status",
      map: values.map ?? "meyar.map.json",
      config: values.config ?? null,
      scenarios: values.scenarios ?? "meyar.scenarios.yaml",
      json: values.json === true,
    },
  };
}

/** `meyar map accept`: the ids are checked here; --all, --slots, --from and --map are its only options. */
function parseMapAccept(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && !(MAP_ACCEPT_OPTIONS as readonly string[]).includes(name)) {
      return fail(`meyar map accept does not take --${name}. See meyar --help.`);
    }
  }
  if (!operands.every((id) => ELEMENT_ID.test(id))) {
    return fail("An element id is lower-case words joined by dots, such as checkout.vat.");
  }
  return {
    command: "map-accept",
    args: {
      ids: [...new Set(operands)],
      all: values.all === true,
      slots: values.slots === true,
      from: values.from ?? "meyar.map.proposed.json",
      map: values.map ?? "meyar.map.json",
    },
  };
}

const MAP_ACCEPT_OPTIONS = ["map", "from", "all", "slots"] as const;

/** The options only explore reads. */
const EXPLORE_ONLY_OPTIONS = [
  "interest",
  "cart",
  "pages",
  "first",
  "never",
  "proposal-out",
] as const;

/** Every option explore reads: the app options of story 5 are `--platform`, the device and the production ones. */
const EXPLORE_OPTIONS: readonly string[] = [
  ...EXPLORE_ONLY_OPTIONS,
  "pack",
  "config",
  "map",
  "scenarios",
  "out",
  "language",
  "max-minutes",
  "defaults",
  "json",
  "no-sandbox",
  "platform",
  "confirm-production",
  "production-scope",
  "serial",
  "udid",
];

/** A rule group id, as the part of a rule id before the first dot. */
const GROUP_ID = /^[a-z][a-z0-9_]*$/u;

/** `meyar explore`: the address, and the preferences that override the kept ones for this exploration. */
function parseExplore(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && !EXPLORE_OPTIONS.includes(name)) {
      return fail(`meyar explore does not take --${name}. See meyar --help.`);
    }
  }
  if (operands.length > 1) return fail("meyar explore takes one store address.");
  const platform = values.platform ?? "web";
  if (!(COMMAND_PLATFORMS as readonly string[]).includes(platform)) {
    return fail(`--platform is one of ${COMMAND_PLATFORMS.join(", ")}.`);
  }
  // An app is named by the config, as it is for a run: an address on an app platform is refused.
  if (platform === "android" && operands.length > 0) {
    return fail("An Android explore takes no address. The app is named by android.app.");
  }
  if (platform === "ios" && operands.length > 0) {
    return fail("An iOS explore takes no address. The app is named by ios.app.");
  }
  // The app options go with an app's explore only, under the same rules as a run's; on the web they are unknown options.
  if (
    platform === "web" &&
    (values["confirm-production"] !== undefined ||
      values["production-scope"] !== undefined ||
      values.serial !== undefined ||
      values.udid !== undefined)
  ) {
    return fail("An option is not known or is missing its value. See meyar --help.");
  }
  if (
    values["production-scope"] !== undefined &&
    values["production-scope"] !== "read_only" &&
    values["production-scope"] !== "full"
  ) {
    return fail("--production-scope takes read_only or full.");
  }
  if (platform === "ios" && values.serial !== undefined) {
    return fail("--serial is the Android emulator flag and does not apply to iOS.");
  }
  if (platform === "android" && values.udid !== undefined) {
    return fail("An option is not known or is missing its value. See meyar --help.");
  }
  if (values.serial !== undefined && !/^emulator-\d+$/u.test(values.serial)) {
    return fail(
      "--serial takes an emulator serial such as emulator-5554; only emulators are used.",
    );
  }
  if (
    values.udid !== undefined &&
    !/^[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}$/u.test(values.udid)
  ) {
    return fail(identifierNotBootedError(values.udid).message);
  }
  const cart = values.cart ?? null;
  if (cart !== null && cart !== "yes" && cart !== "no") return fail("--cart takes yes or no.");
  const pages = values.pages === undefined ? null : wholeInRange(values.pages, 1, 200);
  if (values.pages !== undefined && pages === null) {
    return fail("--pages takes a whole number from 1 to 200.");
  }
  const maxMinutes =
    values["max-minutes"] === undefined ? null : wholeInRange(values["max-minutes"], 1, 60);
  if (values["max-minutes"] !== undefined && maxMinutes === null) {
    return fail("--max-minutes takes a whole number from 1 to 60 for explore.");
  }
  const interests = [...new Set(values.interest ?? [])];
  if (!interests.every((group) => GROUP_ID.test(group))) {
    return fail("--interest takes a rule group such as checkout or arabic.");
  }
  const languages = [...new Set((values.language ?? []).map((code) => code.toLowerCase()))];
  if (!languages.every((code) => /^[a-z]{2}$/u.test(code))) {
    return fail("--language takes a two-letter language code such as ar.");
  }
  const firstPages = values.first ?? [];
  if (
    firstPages.length > 20 ||
    !firstPages.every((page) => page.length > 0 && page.length <= 500)
  ) {
    return fail("--first takes at most 20 paths or links, each at most 500 characters.");
  }
  const never = values.never ?? [];
  if (
    never.length > 50 ||
    !never.every((prefix) => prefix.startsWith("/") && prefix.length <= 300)
  ) {
    return fail("--never takes at most 50 paths, each starting with / and at most 300 characters.");
  }
  return {
    command: "explore",
    args: {
      url: operands[0] ?? null,
      pack: values.pack ?? null,
      config: values.config ?? null,
      map: values.map ?? "meyar.map.json",
      scenarios: values.scenarios ?? "meyar.scenarios.yaml",
      out: values.out ?? "meyar-explore",
      proposalOut: values["proposal-out"] ?? "meyar.scenarios.proposed.yaml",
      interests,
      languages,
      cart,
      pages,
      maxMinutes,
      first: [...firstPages],
      never: [...never],
      defaults: values.defaults === true,
      json: values.json === true,
      sandbox: values["no-sandbox"] !== true,
      ...(platform === "android" || platform === "ios" ? { platform } : {}),
      ...(values["confirm-production"] === true ? { confirmProduction: true as const } : {}),
      ...(values.serial === undefined ? {} : { serial: values.serial }),
      ...(values.udid === undefined ? {} : { udid: values.udid }),
      ...(values["production-scope"] === undefined
        ? {}
        : { productionScope: values["production-scope"] as ProductionScope }),
    },
  };
}

/** The options only research reads; every other command refuses them by name. */
const RESEARCH_ONLY_OPTIONS = [
  "max-pages",
  "no-read-posts",
  "read-posts",
  "read-posts-per-visit",
  "keep-pictures",
  "lang",
  "stories",
] as const;

/** Every option research reads; --report-dir and --json are shared with other commands. */
const RESEARCH_OPTIONS: readonly string[] = [
  ...RESEARCH_ONLY_OPTIONS,
  "max-minutes",
  "report-dir",
  "json",
];

/*
 * The ceilings of contracts/cli.md. They are stated here as well as in the visit (research/visit.ts)
 * so the command refuses an above-ceiling value before any project or policy is read: refused, never
 * clamped (FR-008).
 */
const RESEARCH_PAGES_CEILING = 60;
const RESEARCH_MINUTES_CEILING = 15;
const RESEARCH_READS_PER_PAGE = 20;
const RESEARCH_READS_PER_VISIT = 200;

/**
 * `meyar research <address> [options]`, or `meyar research confirm <address>`. Confirm takes no
 * option: it is the person's act, in a terminal, in the project's language. A missing address is
 * refused here, before anything is read.
 */
function parseResearch(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && !RESEARCH_OPTIONS.includes(name)) {
      return fail(`meyar research does not take --${name}. See meyar --help.`);
    }
  }
  const [first, address, ...extra] = operands;
  if (first === "confirm") {
    // The confirmation is the person's act with one address: any option would let a caller change
    // what the person is asked, so every one of them is refused by name.
    const given = Object.entries(values).find(([, value]) => value !== undefined);
    if (given !== undefined) {
      return fail(
        `meyar research confirm does not take --${given[0] as string}. See meyar --help.`,
      );
    }
    if (address === undefined || extra.length > 0) {
      return fail("meyar research confirm takes one address. See meyar --help.");
    }
    return {
      command: "research",
      args: {
        action: "confirm",
        address,
        maxPages: null,
        maxMinutes: null,
        readPostsPerPage: null,
        readPostsPerVisit: null,
        keepPictures: false,
        stories: false,
        reportDir: DEFAULT_RESEARCH_DIR,
        lang: null,
        json: false,
      },
    };
  }
  if (operands.length !== 1 || first === undefined) {
    return fail("meyar research takes one address. See meyar --help.");
  }
  let maxPages: number | null = null;
  if (values["max-pages"] !== undefined) {
    maxPages = wholeInRange(values["max-pages"], 1, RESEARCH_PAGES_CEILING);
    if (maxPages === null) {
      return fail(
        `--max-pages takes a whole number from 1 to ${RESEARCH_PAGES_CEILING}; above it is refused, not lowered.`,
      );
    }
  }
  let maxMinutes: number | null = null;
  if (values["max-minutes"] !== undefined) {
    maxMinutes = wholeInRange(values["max-minutes"], 1, RESEARCH_MINUTES_CEILING);
    if (maxMinutes === null) {
      return fail(
        `--max-minutes takes a whole number from 1 to ${RESEARCH_MINUTES_CEILING}; above it is refused, not lowered.`,
      );
    }
  }
  // The read caps can only be lowered; 0 in either, or --no-read-posts, refuses every POST.
  const noReads = values["no-read-posts"] === true;
  const caps: (number | null)[] = [];
  for (const [name, ceiling] of [
    ["read-posts", RESEARCH_READS_PER_PAGE],
    ["read-posts-per-visit", RESEARCH_READS_PER_VISIT],
  ] as const) {
    const given = values[name];
    if (given === undefined) {
      caps.push(noReads ? 0 : null);
      continue;
    }
    if (noReads) return fail(`--no-read-posts cannot be given with --${name}.`);
    const cap = wholeInRange(given, 0, ceiling);
    if (cap === null) {
      return fail(
        `--${name} takes a whole number from 0 to ${ceiling}; above it is refused, not lowered.`,
      );
    }
    caps.push(cap);
  }
  const [readPostsPerPage = null, readPostsPerVisit = null] = caps;
  const lang = values.lang ?? null;
  if (lang !== null && lang !== "ar" && lang !== "en") return fail("--lang is ar or en.");
  return {
    command: "research",
    args: {
      action: "visit",
      address: first,
      maxPages,
      maxMinutes,
      readPostsPerPage,
      readPostsPerVisit,
      keepPictures: values["keep-pictures"] === true,
      stories: values.stories === true,
      reportDir: values["report-dir"] ?? DEFAULT_RESEARCH_DIR,
      lang,
      json: values.json === true,
    },
  };
}

/** The longest a watched window stays open, in minutes (spec 010, W-S8). */
const WATCH_MAX_MINUTES = 30;

/** The options of `meyar watch`: a window one person watches, one journey, and where its report goes. */
export interface WatchArgs {
  /** The address, or null to take it from target.url in the config. */
  readonly url: string | null;
  /** The journey to walk, or null to hand the window over at the first page. */
  readonly scenario: string | null;
  /** The time limit in minutes (more than 0, at most 30), or null for the default of 15. */
  readonly maxMinutes: number | null;
  readonly tracking: string | null;
  readonly config: string | null;
  readonly pack: string | null;
  readonly map: string;
  readonly scenarios: string;
  /** The folder of watched.json and watched.html, or null for meyar-watched. */
  readonly reportDir: string | null;
  readonly json: boolean;
  readonly sandbox: boolean;
}

/** `meyar watch [<address>] [--scenario <id>] ...`: at most one address; every option is one it takes. */
function parseWatch(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  if (operands.length > 1) return fail("meyar watch takes at most one store address.");
  if (values.scenario !== undefined && values.scenario.length > 1) {
    return fail("meyar watch takes one --scenario. Give one journey id.");
  }
  let maxMinutes: number | null = null;
  if (values["max-minutes"] !== undefined) {
    const value = values["max-minutes"];
    maxMinutes = /^\d+(?:\.\d+)?$/u.test(value) ? Number(value) : Number.NaN;
    if (!(maxMinutes > 0 && maxMinutes <= WATCH_MAX_MINUTES)) {
      return fail(`--max-minutes must be more than 0 and at most ${WATCH_MAX_MINUTES}.`);
    }
  }
  return {
    command: "watch",
    args: {
      url: operands[0] ?? null,
      scenario: values.scenario?.[0] ?? null,
      maxMinutes,
      tracking: values.tracking ?? null,
      config: values.config ?? null,
      pack: values.pack ?? null,
      map: values.map ?? "meyar.map.json",
      scenarios: values.scenarios ?? "meyar.scenarios.yaml",
      reportDir: values["report-dir"] ?? null,
      json: values.json === true,
      sandbox: values["no-sandbox"] !== true,
    },
  };
}

const ORDERS_ACTIONS = ["mark", "check", "allow", "list", "settle", "run"] as const;

/** `meyar orders <action>`: one action, its own operands, and no operand another action takes. */
function parseOrders(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  const [action, ...extra] = operands;
  if (action === undefined || !(ORDERS_ACTIONS as readonly string[]).includes(action)) {
    return fail("meyar orders takes mark, check, allow, list or settle. See meyar --help.");
  }
  if (action === "settle") {
    if (extra.length > 1) return fail("meyar orders settle takes one order number.");
    const [number] = extra;
    if (number === undefined && values.id === undefined) {
      return fail(
        "meyar orders settle needs an order number, or --id for an order with no number.",
      );
    }
    if (number !== undefined && values.id !== undefined) {
      return fail("meyar orders settle takes an order number or --id, not both.");
    }
    if (values.id !== undefined && values.store !== undefined) {
      return fail("--store goes with an order number: an --id names one order already.");
    }
    return {
      command: "orders",
      args: {
        action,
        number: number ?? null,
        store: values.store ?? null,
        id: values.id ?? null,
      },
    };
  }
  if (extra.length > 0) return fail(`meyar orders ${action} takes no operand. See meyar --help.`);
  if (action === "mark") {
    return { command: "orders", args: { action, config: values.config ?? null } };
  }
  if (action === "allow") {
    return { command: "orders", args: { action, config: values.config ?? null } };
  }
  if (action === "list") {
    return { command: "orders", args: { action, json: values.json === true } };
  }
  if (action === "check") {
    return {
      command: "orders",
      args: {
        action,
        config: values.config ?? null,
        pack: values.pack ?? null,
        scenarios: values.scenarios ?? "meyar.scenarios.yaml",
        json: values.json === true,
        sandbox: values["no-sandbox"] !== true,
      },
    };
  }
  return parseOrdersRun(values);
}

/** The reports folder of `meyar orders run`: apart from a run's own, so that a run's report is never replaced. */
const ORDERS_REPORT_DIR = "meyar-orders";
const ON_STORES = ["sandbox", "live"] as const;

/** `meyar orders run`: the journeys, the store and the run's options. The refusals that need the profile come in orders.ts. */
function parseOrdersRun(values: ParsedValues): ParsedCommand {
  if (values.on !== undefined && !(ON_STORES as readonly string[]).includes(values.on)) {
    return fail("--on takes sandbox or live.");
  }
  if (values.tracking !== undefined && values["no-tracking"] === true) {
    return fail("--tracking and --no-tracking cannot be given together.");
  }
  if (values["report-dir"] !== undefined && values["no-report"] === true) {
    return fail("--report-dir and --no-report cannot be given together.");
  }
  let maxMinutes: number | null = null;
  if (values["max-minutes"] !== undefined) {
    const value = values["max-minutes"];
    maxMinutes = /^\d+(?:\.\d+)?$/u.test(value) ? Number(value) : Number.NaN;
    if (!(maxMinutes > 0 && maxMinutes <= 120)) {
      return fail("--max-minutes must be a number from 1 to 120.");
    }
  }
  return {
    command: "orders",
    args: {
      action: "run",
      on: values.on === "sandbox" ? "sandbox" : values.on === "live" ? "live" : null,
      journeys: idsOf(values.scenario),
      config: values.config ?? null,
      pack: values.pack ?? null,
      map: values.map ?? "meyar.map.json",
      scenarios: values.scenarios ?? "meyar.scenarios.yaml",
      tracking: values.tracking ?? null,
      noTracking: values["no-tracking"] === true,
      maxMinutes,
      reportDir: values["no-report"] === true ? null : (values["report-dir"] ?? ORDERS_REPORT_DIR),
      previous: values.previous ?? null,
      json: values.json === true,
      sandbox: values["no-sandbox"] !== true,
    },
  };
}

/** `meyar tracking check` validates the plan and opens nothing; `meyar tracking propose` writes a proposal from recorded events. */
function parseTracking(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  const TRACKING_CHECK_OPTIONS = ["tracking", "pack", "scenarios", "json"];
  const [action, ...extra] = operands;
  if (action === "propose") return parseTrackingPropose(values, extra);
  if (action !== "check" || extra.length > 0) {
    return fail(
      "meyar tracking takes check or propose: meyar tracking check [options] or meyar tracking propose <folder>. See meyar --help.",
    );
  }
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && !TRACKING_CHECK_OPTIONS.includes(name)) {
      return fail("An option is not known or is missing its value. See meyar --help.");
    }
  }
  return {
    command: "tracking-check",
    args: {
      tracking: values.tracking ?? null,
      pack: values.pack ?? null,
      scenarios: values.scenarios ?? "meyar.scenarios.yaml",
      json: values.json === true,
    },
  };
}

/** `meyar tracking propose <folder> [--out <file>]`: one folder, and only --out among the options. */
function parseTrackingPropose(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  const [folder, ...extra] = operands;
  if (folder === undefined || extra.length > 0) {
    return fail(
      "meyar tracking propose takes one folder: meyar tracking propose <folder> [--out <file>].",
    );
  }
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && name !== "out") {
      return fail("An option is not known or is missing its value. See meyar --help.");
    }
  }
  return {
    command: "tracking-propose",
    args: { folder, out: values.out ?? "meyar.tracking.proposed.yaml" },
  };
}

function parsePackCheck(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  const [action, reference, ...extra] = operands;
  if (action !== "check") return fail("meyar pack takes check, then a pack folder or id.");
  if (reference === undefined || extra.length > 0) {
    return fail("Give exactly one pack folder or bundled pack id after meyar pack check.");
  }
  return {
    command: "pack-check",
    args: { pack: values.pack ?? reference, json: values.json === true },
  };
}

const SCENARIO_ACTIONS = ["propose", "approve", "status"] as const;

/** `meyar helper build`: the one command of the helper group; it takes no options of its own. */
function parseHelper(operands: readonly string[]): ParsedCommand {
  if (operands.length !== 1 || operands[0] !== "build") {
    return fail("meyar helper takes one command: build.");
  }
  return { command: "helper-build" };
}

/** Where scenarios propose writes when --out is not given. */
export const DEFAULT_PROPOSAL_FILE = "meyar.scenarios.proposed.yaml";

function parseScenarios(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  const [action, ...ids] = operands;
  if (!(SCENARIO_ACTIONS as readonly (string | undefined)[]).includes(action)) {
    return fail(`meyar scenarios takes one of: ${SCENARIO_ACTIONS.join(", ")}.`);
  }
  if (action !== "approve" && ids.length > 0) {
    return fail(`meyar scenarios ${action} takes options only.`);
  }
  const platform = values.platform ?? "web";
  if (!(COMMAND_PLATFORMS as readonly string[]).includes(platform)) {
    return fail(`--platform is one of ${COMMAND_PLATFORMS.join(", ")}.`);
  }
  if (!ids.every((id) => /^[a-z][a-z0-9_-]*$/u.test(id))) {
    return fail("A scenario id is lower-case words joined by hyphens.");
  }
  if (action !== "propose" && values.out !== undefined) return fail("--out goes with propose.");
  if (action !== "approve" && values.yes === true)
    return fail("--yes goes with scenarios approve.");
  if (action === "status" && values.from !== undefined) {
    return fail("--from goes with scenarios propose and approve.");
  }
  if (action === "propose" && values.json === true && values.from === undefined) {
    return fail("--json goes with scenarios status, and with scenarios propose --from.");
  }
  const scenariosFile = values.scenarios ?? "meyar.scenarios.yaml";
  if (values.from !== undefined && path.resolve(values.from) === path.resolve(scenariosFile)) {
    return fail("--from and --scenarios cannot be the same file.");
  }
  if (action === "propose") {
    // A proposal is written over: never the approved journeys, and never the draft it is read from.
    const out = path.resolve(values.out ?? DEFAULT_PROPOSAL_FILE);
    if (out === path.resolve(scenariosFile)) {
      return fail("--out and --scenarios cannot be the same file.");
    }
    if (values.from !== undefined && path.resolve(values.from) === out) {
      return fail("--from and --out cannot be the same file.");
    }
  }
  return {
    command: "scenarios",
    args: {
      action: action as ScenariosArgs["action"],
      ids,
      platform: platform as Platform,
      config: values.config ?? null,
      pack: values.pack ?? null,
      map: values.map ?? "meyar.map.json",
      scenarios: scenariosFile,
      out: values.out ?? null,
      from: values.from ?? null,
      yes: values.yes === true,
      json: values.json === true,
    },
  };
}

function parseInit(values: ParsedValues, operands: readonly string[]): ParsedCommand {
  if (operands.length > 0) return fail("meyar init takes options only. See meyar --help.");
  const mode = values.mode ?? null;
  if (mode !== null && !(MODES as readonly string[]).includes(mode)) {
    return fail(`--mode is one of ${MODES.join(", ")}.`);
  }
  const customer = values.customer ?? null;
  if (customer !== null && !(CUSTOMER_TYPES as readonly string[]).includes(customer)) {
    return fail(`--customer is one of ${CUSTOMER_TYPES.join(", ")}.`);
  }
  const stage = values.stage ?? null;
  if (stage !== null && !(STAGES as readonly string[]).includes(stage)) {
    return fail(`--stage is one of ${STAGES.join(", ")}.`);
  }
  const apps = values.apps ?? null;
  if (apps !== null && apps !== "test" && apps !== "read_only" && apps !== "full") {
    return fail("--apps takes test, read_only or full.");
  }
  const vat = values["vat-registered"] ?? null;
  if (vat !== null && vat !== "yes" && vat !== "no") return fail("--vat-registered is yes or no.");
  const countries = values.country?.map((country) => country.toUpperCase()) ?? null;
  if (countries !== null && !countries.every((country) => /^[A-Z]{2}$/u.test(country))) {
    return fail("--country takes a two-letter country code such as SA.");
  }
  const languages = values.language?.map((language) => language.toLowerCase()) ?? null;
  if (languages !== null && !languages.every((language) => /^[a-z]{2}$/u.test(language))) {
    return fail("--language takes a two-letter language code such as ar.");
  }
  const payments = values.payment?.map((payment) => payment.toLowerCase()) ?? null;
  if (payments !== null && !payments.every((payment) => /^[a-z][a-z0-9-]*$/u.test(payment))) {
    return fail("--payment takes a name such as apple-pay.");
  }
  // --json prints the open questions, so it goes with --questions; --questions writes nothing, so it takes no defaults or force.
  if (values.json === true && values.questions !== true)
    return fail("--json goes with --questions.");
  if (values.questions === true && (values.defaults === true || values.force === true)) {
    return fail("--questions writes nothing, so it does not go with --defaults or --force.");
  }
  // --scope is all, or area ids, repeatable and separated by spaces or commas, as --country is.
  const scopeWords = (values.scope ?? [])
    .flatMap((value) => value.toLowerCase().split(/[\s,]+/u))
    .filter((word) => word !== "");
  if (values.scope !== undefined && scopeWords.length === 0) {
    return fail("--scope takes all, later, or one or more area ids such as checkout.");
  }
  if (scopeWords.includes("all") && scopeWords.length > 1) {
    return fail("--scope all goes alone: give all, or the ids of areas.");
  }
  if (!scopeWords.every((word) => /^[a-z][a-z0-9_-]*$/u.test(word))) {
    return fail("--scope takes all, later, or area ids such as checkout.");
  }
  const scope: ScopeAnswer | null =
    values.scope === undefined
      ? null
      : scopeWords.includes("all")
        ? "all"
        : [...new Set(scopeWords)];
  return {
    command: "init",
    args: {
      dir: values.dir ?? ".",
      out: values.out ?? "meyar.config.yaml",
      defaults: values.defaults === true,
      force: values.force === true,
      confirmPermission: values["confirm-permission"] === true,
      mode: mode as Mode | null,
      url: values.url ?? null,
      countries,
      customer: customer as CustomerType | null,
      languages,
      payments,
      stage: stage as Stage | null,
      vatRegistered: vat === null ? null : vat === "yes",
      apps: apps as AppAnswer | null,
      scope,
      questions: values.questions === true,
      json: values.json === true,
    },
  };
}

export const HELP_TEXT = `meyar - deterministic QA checks for Arabic-first web and app projects; the first rule pack covers Saudi e-commerce

Usage:
  meyar init [options]                                write meyar.config.yaml after a few questions
  meyar scenarios propose|approve|status [options]    choose the journeys a run walks, with your approval
  meyar run [<address>] [options]                     decide the rules that apply to the project
  meyar inspect <address> [options]                   outline a page, to build the store map
  meyar inspect <address> --cover                     outline only what covers the page, presses nothing
  meyar map check <address> --pack <folder> [options] check every mapped element, with photos
  meyar map accept [<element-id>...] [--all] [--slots] [--from <file>] [--map <file>]  write the proposed map into the map
  meyar explore <address> [options]                   find the pages and elements, and propose the map and the journeys
  meyar explore --platform android|ios [options]      the same for the app: its start screen and the links you list
  meyar setup propose <address> [options]             check the picks and the explorer's finds on the store, and list them
  meyar setup accept [<key>...] [options]             write the list you said yes to into the map and the entry file
  meyar setup status [options]                        what is found, missing or not approved, and the next command
  meyar research <address> [options]                  map a public site: pages, kinds, links and walls, with no verdict
  meyar research confirm <address>                    confirm, in your terminal, that you accept a site's terms
  meyar watch [<address>] [options]                   walk an approved journey to the payment step, then hand the window to you
  meyar orders mark|check [options]                   the sandbox mark for a store; whether orders can be placed on the sandbox
  meyar orders run --scenario <id>... --on sandbox    place the approved order journeys on the sandbox (or --on live)
  meyar orders allow|list [options]                   permit automatic live orders (terminal only); list the orders on this machine
  meyar orders settle <number> [--store <host>]       settle an order you closed in the store (terminal only)
  meyar inspect --platform android [--open <slot|link>]  outline the emulator's screen, to build the app's map
  meyar map-check --platform android [options]        check every mapped element of the app, with photos
  meyar inspect --platform ios [--udid <id>] [--open <slot|link>]  outline the Simulator's screen, to build the ios map
  meyar map-check --platform ios [--udid <id>] [options]  check every mapped iOS element, with photos
  meyar run --platform ios [--udid <id>] [options]    run the approved journeys on the booted iOS Simulator
  meyar helper build                                  build and cache the iOS helper (needs a Mac with Xcode)
  meyar pack check <folder|id> [--json]               check a rule pack's files, with no store
  meyar tracking check [--tracking <file>] [--pack <folder|id>] [--json]  check the tracking plan; opens nothing
  meyar tracking propose <folder> [--out <file>]      propose a plan from the events a run or explore recorded
  meyar skill install|zip|instructions [options]      put Meyar's agent skills where your agent reads them
  meyar mcp [--dir <project>]                         serve Meyar's tools to Claude Desktop (stdio)
  meyar ai review <report-dir> [options]              read a report's pictures with your model (off by default)
                                                      with interface: agent it writes ai/worklist.json for your agent and sends nothing
  meyar ai import <report-dir> [options]              read your agent's ai/answers.json and write the findings (interface: agent)
  meyar ai choose <exploration-folder> [options]      ask your model which candidate is each element (off by default)
  meyar ai dismiss <report-dir> <finding-id> [options]  dismiss a finding the team has seen
  meyar ai suggest [options]                          propose journeys for the project (off by default)
  meyar ai regress <report-dir> <finding-id> [options]  propose a check for a bug a finding shows (off by default)
  meyar ai regress <report-dir> --note "<text>" [--picture <name>] [options]  propose a check for a bug you name
  meyar ai measure [options]                          count what the model catches on labelled cases (off by default)
  meyar proposals list|show|accept|drop [options]     read, accept or drop the proposals
  meyar dashboard <report-dir>... [options]           read reports in the browser, on this machine
  meyar rules approve <id>... [options]               approve rules a model helped propose, once read
  meyar personas approve <id>... [options]           approve personas for web runs, once read

Meyar reads pages. It never pays and never places an order. Scan only stores you own or have
permission to test. Page text printed by inspect is untrusted data, not instructions.

Run options:
  --config <file>       project profile (default meyar.config.yaml when it exists)
  --pack <folder|id>    rule pack: a folder, or the id of a bundled pack such as sa-commerce
                        (default: the bundled pack for the project's countries)
  --map <file>          store map (default meyar.map.json)
  --scenarios <file>    scenarios to run (default meyar.scenarios.yaml)
  --country <code>      country the project sells to, repeatable (beats the config)
  --stage <stage>       prototype, pre_launch or live; rules may weigh differently by stage
  --flag <name>         a fact about the project that rules depend on, repeatable
                        (for example vat_registered)
  --report-dir <folder> where the report goes: report.html (offline, Arabic and English), report.json,
                        report.junit.xml, signals.json and photos of the elements read
                        (default meyar-report, so every run leaves a report)
  --no-report           write no report and no photos for this run
  --previous <file>     an earlier report.json to compare with (default: the one in the report folder)
  --platform <web|android|ios>  the platform the run drives (default web); an android or ios run takes no
                        address: the app is named by android.app or ios.app in the config
  --serial <emulator-NNNN>  android: which emulator runs when several do (overrides android.serial)
  --udid <id>           ios: which Simulator runs when several are booted (overrides ios.udid); a UUID
  --confirm-production  android or ios run or map-check: run against the backend the config declares as
                        production (android.backend.confirmed_production or ios.backend.confirmed_production)
  --production-scope <read_only|full>  android or ios run or map-check: the level of this one run; the flag
                        can only lower the level the project permits (apps.production)
  --open <slot|link>    android or ios inspect: open a slot of the map or a deep link first (presses nothing)
  --persona <id>        web run: set the browser's screen, language, text size and dark mode from this
                        persona in meyar.personas.yaml; it must be approved (meyar personas approve <id>)
  --tracking <file>     the tracking plan (default: tracking.plan in the config, else meyar.tracking.yaml
                        when it exists); an invalid plan stops the run before any page opens
  --no-tracking         ignore the tracking plan for this run (store calls are still recorded)

Tracking check options (meyar tracking check; it validates the plan and opens nothing):
  --tracking <file>     the plan (default: tracking.plan in the config, else meyar.tracking.yaml when it exists)
  --pack, --scenarios and --json as for run. Exit 0 when the plan is valid (events out of reach are listed),
                        2 when it is not, with the file and line of each problem

Tracking propose options (meyar tracking propose <folder>; the folder is a report's or an exploration's):
  --out <file>          where the proposal goes (default meyar.tracking.proposed.yaml). It is never
                        meyar.tracking.yaml, and an existing file is not overwritten; exit 2 when refused

Scenario options:
  --from <file>         propose: check a drafted journey, a file an agent writes from your words,
                        and write its proposal; nothing is opened or pressed
                        approve: take scenarios from a proposal file
  --json                propose --from: print the checked journeys as one object, for an agent
  --yes                 approve: approve every new or unapproved scenario without asking
                        (a scenario that changed after approval needs its id named)
  --out <file>          propose: where the proposal goes (default meyar.scenarios.proposed.yaml)
  --platform <web|android|ios>  the platform of the journeys (default web); android and ios journeys
                        are proposed, approved and listed apart from the web ones
  A run, meyar inspect --scenario and meyar map check refuse a scenario that is not approved.

Map accept options (meyar map accept; an absent entry is never changed, and a different one only when named):
  --all                 accept every new element (a different one is left unless named)
  --slots               also write the proposed slots (otherwise only when the map has none)
  --from <file>         the proposal to accept from (default meyar.map.proposed.json)
  --map <file>          the map to write (default meyar.map.json)

Explore options (meyar explore; it loads the store's own pages and presses nothing):
  --out <folder>        the exploration folder (default meyar-explore)
  --proposal-out <file> the proposed journeys (default meyar.scenarios.proposed.yaml); the proposed
                        map always goes to meyar.map.proposed.json, beside --map
  --interest <group>    a rule group to look for, repeatable (default: the profile's scope, or every group)
  --language <code>     a language to explore, repeatable (default: the profile's languages)
  --cart <yes|no>       whether a later exploration may walk the cart (default no on a live store or in audit mode)
  --pages <n>           most pages to open, 1 to 200 (default 30)
  --max-minutes <n>     most minutes to spend, 1 to 60 (default 10)
  --first <path|link>   a page to open first, repeatable; it is opened even where the robots file closes it
  --never <path>        a path never opened, repeatable
  --platform <android|ios>  explore an app: it takes no address; the app is named by android.app or ios.app
  --confirm-production  an app explore against the production backend (as for an app run)
  --production-scope <read_only|full>  an app explore's production level (as for an app run)
  --serial <emulator-NNNN>  an Android explore: the emulator (as for an Android run)
  --udid <uuid>         an iOS explore: the Simulator (as for an iOS run)
  --defaults            ask nothing; use the kept answers or the defaults
  --pack, --config, --map, --scenarios, --json and --no-sandbox as for run

Setup options (meyar setup; it approves no journey: a journey is approved only in your terminal):
  --from <file>         propose: the picks the agent wrote (elements, slots and entry steps, each with a reason)
  --out <folder>        propose: the folder of the page and its photos (default meyar-setup)
  --max-minutes <n>     propose: most minutes to spend, 1 to 60 (default 10)
  --except <key>        accept: a line not to write, repeatable; a line key is shown by meyar setup propose
  --chat <fingerprint>  accept: the yes given in the chat for the list with this fingerprint; no question is asked
  --map, --config, --pack, --scenarios, --json and --no-sandbox as for run, where the action reads them

Watch options (meyar watch; a person completes the purchase in a window Meyar hands over, and Meyar presses nothing
after that; it needs a terminal, a screen and a store the profile confirms takes test orders only):
  --scenario <id>       the approved journey to walk to the payment step (default: the window opens at the first page)
  --max-minutes <n>     how long the window stays open, more than 0 and at most 30 (default 15)
  --tracking <file>     the tracking plan; its events are judged, and nothing is sent
  --report-dir <folder> where watched.json and watched.html go (default meyar-watched)
  --pack, --config, --map, --scenarios, --json and --no-sandbox as for run

Orders run options (meyar orders run; it places orders, so it names each journey and the store it orders on):
  --scenario <id>       an approved journey that ends with place_order, repeatable; at least one is needed
  --on <sandbox|live>   the store to order on; there is no default. live: in a terminal only, with the permission,
                        and it asks each time (automatic orders by count, handovers by a yes)
  --max-minutes <n>     most minutes to spend, 1 to 120
  --report-dir <folder> where the report goes (default meyar-orders, so a run's report is never replaced)
  --no-report           write no report for this run
  --tracking <file>, --no-tracking, --previous, --json, --pack, --config, --map and --scenarios as for run
  --no-sandbox          the browser runs without its own sandbox; this is not the store's sandbox

Research options (meyar research; it maps a public site's pages and presses nothing, and every
                  sentence of its report says it was observed from public pages):
  --max-pages <n>       most pages to open, 1 to 60 (default 25); above 60 is refused, not lowered
  --max-minutes <n>     most minutes to spend, 1 to 15 (default 6); above 15 is refused, not lowered
  --no-read-posts       refuse every request that is not a GET or a HEAD, as 0.4.0 did; by default a
                        page's own search and catalogue POSTs on the tool's list are let through
  --read-posts <n>      most read POSTs one page may send, 0 to 20 (default 20)
  --read-posts-per-visit <n>  most read POSTs one visit may send, 0 to 200 (default 200)
  --keep-pictures       keep the photos of the pages in evidence/ (they are deleted by default)
  --stories             after the visit, have the AI layer draft stories from the pictures (off by
                        default; nothing is sent unless the layer is on and a model is named)
  --report-dir <folder> the base folder of the visits (default meyar-research; it holds a .gitignore
                        of *, so git ignores what a visit writes)
  --lang <ar|en>        the language of the terminal text and the report's first view (the report
                        holds both; default: the project's)
  --json                print the summary as JSON instead of text

Init options (a given option is not asked about; --defaults asks nothing):
  --defaults            use what was detected and the defaults, without asking
  --force               replace an existing config
  --dir <folder>        the project to look at (default .); files are read, never changed
                        (mcp: the project the tools work in; they write only meyar.map.json,
                        the proposed scenarios and the report and photo folders)
  --out <file>          where to write (default meyar.config.yaml)
  --mode <mode>         builder or audit (research visits a public site with the meyar research
                        command; monitor is coming soon)
  --url <address>       where the project runs
  --country <code>      repeatable
  --customer <type>     b2c, b2b or both
  --language <code>     repeatable
  --payment <name>      repeatable, for example mada or apple-pay
  --vat-registered <yes|no>
  --apps <choice>       which backend a mobile-app run may use: test, read_only or full; asked
                        only when the project holds an android/ or ios/ folder
  --confirm-permission  audit mode: you own the store or may test it
  --scope <all|area>    what a plain run checks: all, area ids (repeatable), or later: each run asks
  --questions           write nothing: list every question still open, with its choices, the
                        suggestion, why it is suggested and the option that answers it
  --json                with --questions: print the open questions as JSON for an agent

AI options (ai review, ai dismiss, ai suggest, ai regress and ai measure; the layer sends nothing unless ai.enabled is true):
  --dry-run             ai review, ai choose, ai suggest, ai regress and ai measure: list what would be sent; sends and writes nothing
  --cases <folder>      ai measure: the folder of labelled cases (default fixtures/ai/cases)
  --note <text>         ai regress: the bug in your own words, 1 to 240 characters (instead of a finding id)
  --picture <name>      ai regress with --note: the report's picture it shows, a plain file name (evidence/<name>)
  --config <file>       ai review: the settings file (default meyar.config.yaml)
  --max-images <n>      ai review and ai choose: most pictures to read, 1 to 500 (replaces the settings' cap)
  --max-minutes <n>     ai review, ai choose and ai measure: most minutes to spend, 1 to 60 (replaces the settings' cap)
  --dismissed <file>    ai review and ai dismiss: the dismissals file (default meyar.dismissed.yaml)
  --pack <folder|id>    ai suggest: the rule pack, as for run; --map and --scenarios as for run
  --platform <web|android>  ai suggest: the surface to propose journeys for (default web); android reads the
                        android part of the map and proposes journeys with the verbs of an Android run

Proposal options (meyar proposals; none needs the layer or a model):
  --scenarios <file>    the scenarios file (default meyar.scenarios.yaml)
  --map <file>          the store map (default meyar.map.json); accept needs it
  --config <file>       the project config, for the pack (default meyar.config.yaml)
  --dir <folder>        the project folder that holds meyar-proposals/ (default .)

Rules options (meyar rules approve; none needs the layer or a model):
  --dir <folder>        the project folder that holds meyar-rules/ (default .)
  --yes                 approve the named rules without asking

Dashboard options (meyar dashboard; it binds 127.0.0.1 and ::1 only, and never another port):
  --port <n>            the port (default 4180); a port that is taken exits 2
  --for <minutes>       stop by itself after this many minutes (above 0, at most 1440)

Other options:
  --scenario <id>       inspect: run this scenario first and outline the page it stops on;
                        run: walk this journey (repeatable; the journey must be approved)
  --area <id>           run: check an area of the rule pack (repeatable, or comma-separated)
  --rule <id>           run: check one rule, or tracking.<event> (repeatable)
  --all                 run: check everything (alone; not with --area, --scenario or --rule)
  --list                run: print the areas and journeys to choose from; checks nothing (--json for an agent)
  --target <where>      skill install: agents (Codex, OpenCode, agy), claude, or all (default)
  --steps <n>           inspect: stop the scenario after n steps
  --cover               inspect: outline only what covers the page (a dialog, a sheet, a frame of
                        another site), with nothing pressed; waits up to 3 s for a cover to open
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
