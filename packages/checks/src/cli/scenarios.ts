import fs from "node:fs";
import path from "node:path";
import { FileError, parseStructured } from "../files.js";
import { loadMap } from "../map/load.js";
import type { MeyarMap } from "../map/schema.js";
import { PLATFORMS } from "../profile.js";
import {
  approvalStatus,
  journeyText,
  loadScenarios,
  parseScenarios,
  type Scenario,
} from "../run/scenario.js";
import { RunError } from "../scan/errors.js";
import { type Candidate, candidatesFor, writeApprovals } from "../scenarios/approve.js";
import {
  cannotText,
  checkAgainstProject,
  checkDraft,
  knownPagesOf,
  type Problem,
  printable,
  reviewLines,
  reviewNotes,
  reviewOf,
  whySentence,
} from "../scenarios/draft.js";
import { type Proposal, proposeScenarios, renderProposals } from "../scenarios/propose.js";
import { DEFAULT_PROPOSAL_FILE, type ScenariosArgs } from "./args.js";
import type { Io } from "./io.js";
import { resolveProject } from "./resolve.js";

const STATUS_TEXT = {
  approved: "approved",
  unapproved: "NOT APPROVED",
  changed: "CHANGED",
} as const;

/** A journey on one line, and its language after it when the file names one, so the developer sees what they approve. */
function journeyLine(scenario: Scenario): string {
  const language = scenario.language ? ` [language: ${scenario.language}]` : "";
  return `${journeyText(scenario.steps)}${language}`;
}

/** The approval command for a journey of this platform, as the developer types it. */
function approveCommand(platform: ScenariosArgs["platform"]): string {
  return platform === "web"
    ? "meyar scenarios approve <id>"
    : `meyar scenarios approve <id> --platform ${platform}`;
}

/**
 * The ids of the journeys of this platform in a scenarios file, and the ids of the journeys of every other platform. An
 * id is unique in the whole file, so a web journey and an iOS journey never share one.
 */
function idsInFile(file: string, platform: ScenariosArgs["platform"]) {
  const ours = new Set<string>();
  const theirs = new Set<string>();
  if (fs.existsSync(file)) {
    for (const name of PLATFORMS) {
      const ids = loadScenarios(file, name).map((scenario) => scenario.id);
      for (const id of ids) (name === platform ? ours : theirs).add(id);
    }
  }
  return { ours, theirs };
}

/** The slots of the map that a platform's journeys are filled from: the web's, Android's or iOS's part. */
function slotsOf(
  map: MeyarMap,
  platform: ScenariosArgs["platform"],
): Readonly<Record<string, string>> {
  if (platform === "android") return map.android?.slots ?? {};
  if (platform === "ios") return map.ios?.slots ?? {};
  return map.slots ?? {};
}

/** Every journey of a scenarios file, of every platform; none when the file is not there. */
function allScenariosIn(file: string): Scenario[] {
  if (!fs.existsSync(file)) return [];
  return PLATFORMS.flatMap((name) => loadScenarios(file, name));
}

/** The map, or null when it is missing or cannot be read: the lines that need it then say so, and nothing else stops. */
function mapOrNull(file: string): MeyarMap | null {
  try {
    return loadMap(path.resolve(file));
  } catch {
    return null;
  }
}

function status(args: ScenariosArgs, io: Io): number {
  const scenarios = loadScenarios(path.resolve(args.scenarios), args.platform);
  if (args.json) {
    io.out(
      `${JSON.stringify(
        scenarios.map((scenario) => ({
          id: scenario.id,
          status: approvalStatus(scenario),
          approvedOn: scenario.approval?.on ?? null,
          journey: journeyText(scenario.steps),
          ...(scenario.language ? { language: scenario.language } : {}),
          ...(args.platform === "web" ? {} : { platform: args.platform }),
        })),
        null,
        2,
      )}\n`,
    );
    return 0;
  }
  for (const scenario of scenarios) {
    io.out(
      `${STATUS_TEXT[approvalStatus(scenario)].padEnd(13)} ${scenario.id}  ${journeyLine(scenario)}\n`,
    );
  }
  const waiting = scenarios.filter((scenario) => approvalStatus(scenario) !== "approved");
  if (waiting.length > 0) {
    io.out(
      `\n${waiting.length} scenario(s) will not run until approved: ${approveCommand(args.platform)}\n`,
    );
  }
  return 0;
}

function propose(args: ScenariosArgs, io: Io, today: string): number {
  if (args.from !== null) return proposeDraft(args, io, today);
  const { pack, profile } = resolveProject({
    config: args.config,
    pack: args.pack,
    countries: null,
    stage: null,
    flags: [],
  });
  const map = loadMap(path.resolve(args.map));
  const scenariosFile = path.resolve(args.scenarios);
  const ids = idsInFile(scenariosFile, args.platform);
  const { proposals, skipped } = proposeScenarios({
    templates: pack.templates,
    profile,
    platform: args.platform,
    slots: slotsOf(map, args.platform),
    existing: new Set([...ids.ours, ...ids.theirs]),
    existingOnOtherPlatform: ids.theirs,
  });
  for (const entry of skipped) io.out(`skipped  ${entry.id}: ${entry.why}\n`);
  if (proposals.length === 0) {
    io.out("Nothing to propose.\n");
    return 0;
  }
  const out = args.out ?? DEFAULT_PROPOSAL_FILE;
  fs.writeFileSync(path.resolve(out), renderProposals(proposals, today));
  for (const proposal of proposals)
    io.out(`proposed ${proposal.id}  ${journeyText(proposal.steps)}\n`);
  const platformFlag = args.platform === "web" ? "" : ` --platform ${args.platform}`;
  io.out(
    `\nWrote ${out}. Nothing runs yet: read it, change it if you want, then\n  meyar scenarios approve --from ${out}${platformFlag}\n`,
  );
  return 0;
}

/**
 * The journeys already in a proposal file, as they read, so that a new proposal keeps them. A file that
 * cannot be read stops the command, and is left as it is.
 */
function keptProposals(file: string): Record<string, unknown>[] {
  if (!fs.existsSync(file)) return [];
  const text = fs.readFileSync(file, "utf8");
  for (const name of PLATFORMS) parseScenarios(file, text, name, true);
  const parsed = parseStructured(file, text);
  const data: unknown = parsed.data;
  if (typeof data !== "object" || data === null || !("scenarios" in data)) return [];
  const list: unknown = data.scenarios;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (entry): entry is Record<string, unknown> =>
      typeof entry === "object" && entry !== null && !Array.isArray(entry),
  );
}

/** The problem lines, each with its file and line, as the other files name them. */
function printProblems(io: Io, file: string, problems: readonly Problem[]): void {
  io.err(`${problems.length} problem(s) in ${file}. Nothing was written.\n`);
  for (const problem of problems) {
    const where = problem.line > 0 ? `${file}:${problem.line}` : file;
    io.err(`${where}: ${problem.message}\n`);
  }
}

/**
 * meyar scenarios propose --from <draft>: checks a drafted journey against the map, the pack and the
 * project, opens nothing, and writes the proposal. Any problem refuses the whole draft, exit 2.
 */
function proposeDraft(args: ScenariosArgs, io: Io, today: string): number {
  const draftFile = args.from ?? "";
  let text: string;
  try {
    text = fs.readFileSync(path.resolve(draftFile), "utf8");
  } catch {
    throw new FileError({
      file: draftFile,
      line: 0,
      message: "The draft cannot be read: check the path the command was given",
    });
  }
  const { pack } = resolveProject({
    config: args.config,
    pack: args.pack,
    countries: null,
    stage: null,
    flags: [],
  });
  // The checks need the map's elements: a missing or unreadable map stops the command here.
  const map = loadMap(path.resolve(args.map));
  const scenariosFile = path.resolve(args.scenarios);
  const idSets = new Map(PLATFORMS.map((name) => [name, idsInFile(scenariosFile, name)] as const));
  const check = checkDraft(draftFile, text, args.platform);
  const problems = [
    ...check.problems,
    ...checkAgainstProject(check.draft, {
      scenariosName: args.scenarios,
      elements: new Set(pack.elements.keys()),
      map,
      existingOurs: (platform) => idSets.get(platform)?.ours ?? new Set<string>(),
      existingTheirs: (platform) => idSets.get(platform)?.theirs ?? new Set<string>(),
    }),
  ];
  if (problems.length > 0) {
    printProblems(io, draftFile, problems);
    return 2;
  }

  const known = knownPagesOf(map, allScenariosIn(scenariosFile));
  const views = check.draft.journeys.map((journey) => reviewOf(journey, map, known, args.json));
  const proposals: Proposal[] = check.draft.journeys.map((journey) => ({
    id: journey.id,
    title: journey.title,
    from: journey.from,
    platform: journey.platform,
    language: journey.language,
    steps: journey.steps,
  }));
  const out = args.out ?? DEFAULT_PROPOSAL_FILE;
  const outPath = path.resolve(out);
  let written: string | null = null;
  if (proposals.length > 0) {
    fs.writeFileSync(outPath, renderProposals(proposals, today, keptProposals(outPath)));
    written = out;
  }
  const platformFlag = args.platform === "web" ? "" : ` --platform ${args.platform}`;
  const approve = `meyar scenarios approve --from ${out}${platformFlag}`;
  if (args.json) {
    io.out(
      `${JSON.stringify(
        {
          journeys: views.map((view) => ({
            id: view.id,
            title: printable(view.title),
            platform: view.platform,
            language: view.language,
            journey: view.line,
            steps: view.steps,
            newPages: view.newPages,
            notes: reviewNotes(view),
          })),
          cannot: check.draft.cannot.map((item) => ({
            part: cannotText(item.part),
            why: item.why,
            sentence: whySentence(item.why),
          })),
          written,
          approve: written === null ? null : approve,
        },
        null,
        2,
      )}\n`,
    );
    return 0;
  }
  if (views.length === 0) io.out("Nothing to propose.\n");
  for (const view of views) {
    for (const line of reviewLines(view, false)) io.out(`${line}\n`);
    for (const note of reviewNotes(view)) io.out(`${note}\n`);
  }
  if (check.draft.cannot.length > 0) {
    io.out("\nNo journey can do:\n");
    for (const item of check.draft.cannot) {
      io.out(`  ${cannotText(item.part)}: ${whySentence(item.why)}\n`);
    }
  }
  if (written !== null) {
    io.out(
      `\nWrote ${written}. Nothing runs yet: read it, then approve in your own terminal with\n  ${approve}\n`,
    );
  }
  return 0;
}

async function approve(args: ScenariosArgs, io: Io, today: string): Promise<number> {
  const scenariosFile = path.resolve(args.scenarios);
  const existing = fs.existsSync(scenariosFile) ? loadScenarios(scenariosFile, args.platform) : [];
  const proposed =
    args.from === null ? null : loadScenarios(path.resolve(args.from), args.platform);
  const candidates = candidatesFor(existing, proposed);
  // What a journey does and which controls it presses, read from the map before each question (FR-070).
  const map = mapOrNull(args.map);

  for (const id of args.ids) {
    if (!candidates.some((candidate) => candidate.scenario.id === id)) {
      io.err(`${id}: nothing to approve under that id.\n`);
      return 2;
    }
  }
  const named = new Set(args.ids);
  const eligible = (candidate: Candidate): boolean =>
    named.size > 0
      ? named.has(candidate.scenario.id)
      : candidate.kind === "new" || candidate.kind === "stamp";
  const showDetail = (scenario: Scenario): void => {
    const others = allScenariosIn(scenariosFile).filter((other) => other.id !== scenario.id);
    const view = reviewOf(scenario, map, knownPagesOf(map, others), false);
    for (const line of reviewLines(view, true)) io.out(`${line}\n`);
    for (const note of reviewNotes(view)) io.out(`${note}\n`);
  };

  const chosen: Candidate[] = [];
  const left: Candidate[] = [];
  for (const candidate of candidates) {
    if (!eligible(candidate)) {
      left.push(candidate);
      continue;
    }
    const line = `${candidate.scenario.id}  ${journeyLine(candidate.scenario)}`;
    if (named.size > 0 || args.yes) {
      showDetail(candidate.scenario);
      chosen.push(candidate);
    } else if (io.ask === undefined) {
      throw new RunError(
        "invalid_options",
        "Nobody can be asked: name the scenarios to approve, or give --yes to approve every new one.",
      );
    } else {
      showDetail(candidate.scenario);
      const reply = await io.ask(`Approve ${line}? (yes/no) [no]: `);
      (["yes", "y", "نعم"].includes((reply ?? "").trim().toLowerCase()) ? chosen : left).push(
        candidate,
      );
    }
  }
  const written =
    chosen.length === 0
      ? { added: [], stamped: [], replaced: [] }
      : writeApprovals(scenariosFile, chosen, today);
  const done = [...written.added, ...written.stamped, ...written.replaced];
  io.out(done.length === 0 ? "Nothing approved.\n" : `Approved: ${done.join(", ")}\n`);
  for (const candidate of left) {
    const why =
      candidate.kind === "changed"
        ? "changed after it was approved: name its id to approve the new steps"
        : candidate.kind === "differs"
          ? "has other steps than the approved scenario of that id: name its id to replace it"
          : named.size > 0
            ? "not named"
            : "left as it is";
    io.out(`Not approved: ${candidate.scenario.id} (${why})\n`);
  }
  return 0;
}

/** meyar scenarios propose | approve | status. Only approve ever edits meyar.scenarios.yaml. */
export async function runScenarios(args: ScenariosArgs, io: Io): Promise<number> {
  const today = new Date().toISOString().slice(0, 10);
  if (args.action === "status") return status(args, io);
  if (args.action === "propose") return propose(args, io, today);
  return approve(args, io, today);
}

export type { Scenario };
