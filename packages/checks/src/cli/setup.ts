import fs from "node:fs";
import path from "node:path";
import { DEFAULT_CONFIG_FILE, loadConfig, unconfirmedOf } from "../config/load.js";
import type { ConfigFile } from "../config/schema.js";
import { ENTRY_FILE, type EntryStep, entryStatus, entryStepsBeside } from "../entry/load.js";
import { UNTRUSTED_NOTICE } from "../map/inspect.js";
import { loadMap } from "../map/load.js";
import { isAbsent, type MeyarMap } from "../map/schema.js";
import {
  EXPLORATION_FILE,
  type Exploration,
  parseExplorationFile,
} from "../report/explore-file.js";
import { approvalStatus, loadScenarios } from "../run/scenario.js";
import { mapAcceptance, planAccept, requireFingerprint, writeAccepted } from "../setup/accept.js";
import { type GroupKey, groupOf, writeSetupPage } from "../setup/page.js";
import { loadPicks } from "../setup/picks.js";
import {
  isAcceptable,
  lineKey,
  loadProposal,
  SETUP_PROPOSAL_FILE,
  type SetupLine,
  type SetupProposal,
  storeText,
  writeProposal,
} from "../setup/proposal.js";
import { proposeSetup } from "../setup/propose.js";
import { acceptText, GROUP_TEXT, lineText } from "../setup/text.js";
import type { SetupArgs } from "./args.js";
import type { Io } from "./io.js";
import { resolveProject } from "./resolve.js";

/*
 * `meyar setup propose | accept | status` (spec 010, contracts/cli.md, research 8, 9).
 * Propose checks the picks, the explorer's finds and the map on the live store. Accept writes what
 * the developer said yes to. Status reads the files and names the one next command. None of them
 * approves a journey.
 */

/**
 * What the command needs from main: the version, the date and whether input is a terminal.
 * Tests pass a stand-in for propose.
 */
export interface SetupDeps {
  readonly version: string;
  readonly today?: string;
  readonly interactive?: boolean;
  readonly propose?: typeof proposeSetup;
}

/** The folder `meyar explore` writes to by default; setup reads the last exploration from it. */
const EXPLORE_FOLDER = "meyar-explore";
const PREVIOUS_MAP_FILE = "meyar.map.previous.json";

const RESEARCH_SETUP =
  "This is a research project, so there is no setup to propose. Setup is for builder and audit " +
  "projects; to map a public site, run meyar research <address>.";

function today(deps: SetupDeps): string {
  return deps.today ?? new Date().toISOString().slice(0, 10);
}

/** Two addresses name one store when they parse to the same address; an invalid one names none. */
function sameStore(recorded: string, address: string): boolean {
  try {
    return new URL(recorded).href === new URL(address).href;
  } catch {
    return false;
  }
}

/** The last exploration of this store, or null when its folder holds none for it. */
function explorationFor(address: string): Exploration | null {
  const file = path.resolve(EXPLORE_FOLDER, EXPLORATION_FILE);
  if (!fs.existsSync(file)) return null;
  const exploration = parseExplorationFile(fs.readFileSync(file, "utf8"));
  return sameStore(exploration.store, address) ? exploration : null;
}

function configOf(option: string | null): ConfigFile | null {
  const file = path.resolve(option ?? DEFAULT_CONFIG_FILE);
  return fs.existsSync(file) ? loadConfig(file) : null;
}

/** One line of the list in English, its key, and the store's own text as it is safe to show. */
function listEntry(line: SetupLine): string[] {
  const rows = [`  ${lineKey(line)}  ${lineText(line).en}`];
  const shown = storeText(line.text);
  if (shown !== "") rows.push(`      the store shows: "${shown}"`);
  return rows;
}

/** The list as the terminal shows it: grouped as the proposal orders it, store text as data. */
function proposalText(proposal: SetupProposal, page: string): string {
  const rows: string[] = [UNTRUSTED_NOTICE];
  let current: GroupKey | null = null;
  for (const line of proposal.lines) {
    const group = groupOf(line);
    if (group !== current) {
      current = group;
      rows.push("", GROUP_TEXT[group].en);
    }
    rows.push(...listEntry(line));
  }
  rows.push(
    "",
    `Page: ${page}`,
    `Fingerprint: ${proposal.fingerprint}`,
    proposal.lines.some(isAcceptable)
      ? "Next: meyar setup accept"
      : "Nothing in this list can be accepted. Give other picks with --from, or run: meyar explore <address>",
  );
  return `${rows.join("\n")}\n`;
}

/** `meyar setup propose <address>`: checks the picks, the finds and the map; writes the list. */
async function proposeCommand(
  args: Extract<SetupArgs, { action: "propose" }>,
  io: Io,
  deps: SetupDeps,
): Promise<number> {
  const say = args.json ? io.err : io.out;
  const config = configOf(args.config);
  if (config?.mode === "research") {
    io.err(`${RESEARCH_SETUP}\n`);
    return 2;
  }
  const project = resolveProject({
    config: args.config,
    pack: args.pack,
    countries: null,
    stage: null,
    flags: [],
  });
  const mapFile = path.resolve(args.map);
  const map = fs.existsSync(mapFile) ? loadMap(mapFile) : null;
  const picks = args.from === null ? null : loadPicks(path.resolve(args.from));
  const exploration = explorationFor(args.address);
  if (picks === null && exploration === null && map === null) {
    io.err(
      "There is nothing to check yet: no picks, no exploration and no map. " +
        "Run: meyar explore <address>, or give a picks file with --from.\n",
    );
    return 2;
  }
  if (exploration === null) {
    say(
      "The explorer's finds are not included: there is no exploration of this store. " +
        `Add them with: meyar explore ${args.address}\n`,
    );
  }
  const outDir = path.resolve(args.out);
  const propose = deps.propose ?? proposeSetup;
  const proposal = await propose({
    storeUrl: args.address,
    version: deps.version,
    sandbox: args.sandbox,
    pack: project.pack,
    profile: project.profile,
    map,
    entrySteps: entryStepsBeside(args.map),
    picks,
    exploration,
    outDir,
    maxMinutes: args.maxMinutes,
  });
  await writeProposal(path.resolve(SETUP_PROPOSAL_FILE), proposal);
  const page = await writeSetupPage(proposal, outDir);
  if (args.json) {
    io.out(`${JSON.stringify(proposal, null, 2)}\n`);
  } else {
    io.out(proposalText(proposal, page));
  }
  return 0;
}

/** The words of a plan's line: what happens to it, and why it stays. */
function outcomeText(key: string, outcome: string, line: SetupLine | undefined): string {
  switch (outcome) {
    case "added":
      return "will be written";
    case "replaced":
      return "will replace the map's entry";
    case "same":
      return "already in the map";
    case "left_different":
      return "stays: it differs from the map; name it to replace it";
    case "left_out":
      return "stays: not named";
    case "cannot_accept":
      return `stays: ${line === undefined ? "it cannot be accepted" : acceptText(line).en}`;
    default:
      return `refused: ${key} is not in the list`;
  }
}

/** `meyar setup accept`: shows what it will write, then writes it on a yes (terminal or chat). */
async function acceptCommand(
  args: Extract<SetupArgs, { action: "accept" }>,
  io: Io,
  deps: SetupDeps,
): Promise<number> {
  const mapFile = path.resolve(args.map);
  const entryFile = path.join(path.dirname(mapFile), ENTRY_FILE);
  const proposalFile = path.resolve(SETUP_PROPOSAL_FILE);
  const proposal = loadProposal(proposalFile);
  if (args.chat !== null) requireFingerprint(proposal, args.chat, proposalFile);
  const map: MeyarMap | null = fs.existsSync(mapFile) ? loadMap(mapFile) : null;
  const entryText = fs.existsSync(entryFile) ? fs.readFileSync(entryFile, "utf8") : null;
  const plan = planAccept({
    proposal,
    map,
    entryText,
    choice: { named: args.keys, except: args.except },
    how: args.chat === null ? "terminal" : "chat",
    today: today(deps),
  });

  const width = Math.max(0, ...plan.lines.map((line) => line.key.length));
  const rows = plan.lines.map((line) => {
    const found = proposal.lines.find((candidate) => lineKey(candidate) === line.key);
    return `  ${line.key.padEnd(width)}  ${outcomeText(line.key, line.outcome, found)}`;
  });
  io.out(`${rows.join("\n")}\n`);
  if (plan.refused) {
    io.err(
      "Nothing was written: a name given here is not in the list, or cannot be accepted. " +
        "The lines above say which.\n",
    );
    return 2;
  }
  const changes = plan.lines.filter(
    (line) => line.outcome === "added" || line.outcome === "replaced",
  );
  if (changes.length === 0 && plan.lines.every((line) => line.outcome === "same")) {
    io.out("Nothing to write: everything in the list is already in your map and entry file.\n");
    return 0;
  }
  if (changes.length === 0) {
    io.err(
      "Nothing was written: no line in the list can be accepted now. The lines above say why.\n",
    );
    return 2;
  }

  if (args.chat === null) {
    if (deps.interactive !== true || io.ask === undefined) {
      io.err(
        "Nothing was written. A yes is given in the terminal, or recorded from the chat with " +
          "--chat <fingerprint> after the developer has seen this list.\n",
      );
      return 2;
    }
    const answer = await io.ask("Write these into your map and entry file? (yes/no)");
    if (answer?.trim().toLowerCase() !== "yes") {
      io.out("Nothing was written.\n");
      return 0;
    }
  }

  await writeAccepted({ map: mapFile, entry: entryFile }, plan);
  const wrote: string[] = [];
  if (plan.entryText !== null) wrote.push(ENTRY_FILE);
  const mapChanged = changes.some((line) => !line.key.startsWith("entry:"));
  if (mapChanged) wrote.push(args.map);
  const kept = mapChanged && map !== null ? ` (previous map kept as ${PREVIOUS_MAP_FILE})` : "";
  io.out(`Wrote ${wrote.join(" and ")}${kept}.\n`);
  const waiting = plan.lines.filter(
    (line) => line.outcome === "left_different" || line.outcome === "left_out",
  );
  if (waiting.length > 0) {
    io.out(`Still to name: ${waiting.map((line) => line.key).join(", ")}\n`);
  }
  io.out("Next: meyar scenarios propose\n");
  return 0;
}

/** The facts `status` reads from the project's files, one field for each thing it says. */
interface Facts {
  readonly profile: { readonly there: boolean; readonly unconfirmed: number };
  /** Counts over the pack's elements; null without a profile to name the pack, or without a map. */
  readonly pack: {
    readonly elements: number;
    readonly inMap: number;
    readonly absent: number;
  } | null;
  readonly map: {
    readonly there: boolean;
    readonly acceptance: "accepted" | "changed" | "none" | null;
  };
  readonly entry: {
    readonly approved: number;
    readonly changed: number;
    readonly unapproved: number;
  } | null;
  readonly proposal: {
    readonly lines: number;
    /** Lines a plain accept would still write; none after the list was accepted. */
    readonly waiting: number;
    readonly blocked: number;
  } | null;
  readonly journeys: { readonly approved: number; readonly waiting: number } | null;
  readonly next: string;
}

const ACCEPTANCE_WORDS = {
  accepted: "accepted",
  changed: "changed since it was accepted",
  none: "never accepted",
} as const;

function plural(count: number, one: string): string {
  return count === 1 ? one : `${one}s`;
}

function countOf(statuses: readonly string[], wanted: string): number {
  return statuses.filter((status) => status === wanted).length;
}

/** How many lines a plain `setup accept` would still write into the files as they are now. */
function waitingLines(proposal: SetupProposal, map: MeyarMap | null, mapOption: string): number {
  const entryFile = path.join(path.dirname(path.resolve(mapOption)), ENTRY_FILE);
  const plan = planAccept({
    proposal,
    map,
    entryText: fs.existsSync(entryFile) ? fs.readFileSync(entryFile, "utf8") : null,
    choice: { named: [], except: [] },
    how: "terminal",
    today: proposal.made.slice(0, 10),
  });
  return plan.lines.filter((line) => line.outcome === "added" || line.outcome === "replaced")
    .length;
}

function factsOf(args: Extract<SetupArgs, { action: "status" }>): Facts {
  const config: ConfigFile | null = configOf(args.config);
  const mapFile = path.resolve(args.map);
  const map = fs.existsSync(mapFile) ? loadMap(mapFile) : null;
  const packIds =
    config === null || config.mode === "research"
      ? null
      : [
          ...resolveProject({
            config: args.config,
            pack: null,
            countries: null,
            stage: null,
            flags: [],
          }).pack.elements.keys(),
        ];
  const pack =
    map === null || packIds === null
      ? null
      : {
          elements: packIds.length,
          inMap: packIds.filter(
            (id) => map.elements[id] !== undefined && !isAbsent(map.elements[id]),
          ).length,
          absent: packIds.filter(
            (id) => map.elements[id] !== undefined && isAbsent(map.elements[id]),
          ).length,
        };
  const steps: readonly EntryStep[] = entryStepsBeside(args.map);
  const statuses = steps.map(entryStatus);
  const proposalFile = path.resolve(SETUP_PROPOSAL_FILE);
  const proposal = fs.existsSync(proposalFile) ? loadProposal(proposalFile) : null;
  const scenarios = path.resolve(args.scenarios);
  const journeys = fs.existsSync(scenarios)
    ? loadScenarios(scenarios, "web").map(approvalStatus)
    : null;
  const facts: Omit<Facts, "next"> = {
    profile: {
      there: config !== null,
      unconfirmed: config === null ? 0 : unconfirmedOf(config).length,
    },
    pack,
    map: { there: map !== null, acceptance: map === null ? null : mapAcceptance(map) },
    entry:
      steps.length === 0
        ? null
        : {
            approved: countOf(statuses, "approved"),
            changed: countOf(statuses, "changed"),
            unapproved: countOf(statuses, "unapproved"),
          },
    proposal:
      proposal === null
        ? null
        : {
            lines: proposal.lines.length,
            waiting: waitingLines(proposal, map, args.map),
            blocked: proposal.lines.filter(
              (line) => line.state === "not_found" || line.state === "refused",
            ).length,
          },
    journeys:
      journeys === null
        ? null
        : {
            approved: countOf(journeys, "approved"),
            waiting: journeys.length - countOf(journeys, "approved"),
          },
  };
  return { ...facts, next: nextCommand(facts) };
}

/** The first thing that is missing, as one command. */
function nextCommand(facts: Omit<Facts, "next">): string {
  if (!facts.profile.there) return "meyar init";
  if (facts.proposal !== null && facts.proposal.waiting > 0) return "meyar setup accept";
  if (!facts.map.there) return "meyar explore <address>";
  const entryWaits = facts.entry !== null && facts.entry.changed + facts.entry.unapproved > 0;
  // A map written by hand was never accepted here, and works as it is: only a changed one is looked at again.
  if (facts.map.acceptance === "changed" || entryWaits) return "meyar setup propose <address>";
  if (facts.journeys === null) return "meyar scenarios propose";
  if (facts.journeys.waiting > 0) return "meyar scenarios approve";
  return "meyar run";
}

function statusText(facts: Facts): string {
  const profile = facts.profile.there
    ? `Profile: there, ${facts.profile.unconfirmed} unconfirmed ` +
      plural(facts.profile.unconfirmed, "fact")
    : "Profile: missing";
  let map = "Map: missing";
  if (facts.map.there && facts.map.acceptance !== null) {
    const words = ACCEPTANCE_WORDS[facts.map.acceptance];
    map =
      facts.pack === null
        ? `Map: ${words}`
        : `Map: ${facts.pack.inMap} of ${facts.pack.elements} pack elements in it, ` +
          `${facts.pack.absent} absent, ` +
          `${facts.pack.elements - facts.pack.inMap - facts.pack.absent} missing; ${words}`;
  }
  const entry =
    facts.entry === null
      ? "Entry steps: none"
      : `Entry steps: ${facts.entry.approved} approved, ${facts.entry.changed} changed, ` +
        `${facts.entry.unapproved} not approved`;
  const proposal =
    facts.proposal === null
      ? "Proposal: none"
      : `Proposal: ${facts.proposal.lines} lines, ${facts.proposal.waiting} to accept, ` +
        `${facts.proposal.blocked} not found or refused`;
  const journeys =
    facts.journeys === null
      ? "Journeys: none"
      : `Journeys: ${facts.journeys.approved} approved, ${facts.journeys.waiting} waiting`;
  return `${[profile, map, entry, proposal, journeys].join("\n")}\nNext: ${facts.next}\n`;
}

/** `meyar setup status`: opens nothing; says what the project's files hold, and what is next. */
function statusCommand(args: Extract<SetupArgs, { action: "status" }>, io: Io): number {
  const facts = factsOf(args);
  io.out(args.json ? `${JSON.stringify(facts, null, 2)}\n` : statusText(facts));
  return 0;
}

/** Runs one `meyar setup` command and returns its exit code: 0 done, 2 refused or nothing to do. */
export async function setupCommand(args: SetupArgs, io: Io, deps: SetupDeps): Promise<number> {
  switch (args.action) {
    case "propose":
      return await proposeCommand(args, io, deps);
    case "accept":
      return await acceptCommand(args, io, deps);
    case "status":
      return statusCommand(args, io);
  }
}
