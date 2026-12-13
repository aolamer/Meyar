import fs from "node:fs";
import path from "node:path";
import type { OrdersConfig } from "../config/orders.js";
import { FileError } from "../files.js";
import { loadMap } from "../map/load.js";
import type { MeyarMap } from "../map/schema.js";
import {
  approvalStatus,
  hasOrderSteps,
  journeyText,
  loadScenarios,
  type Scenario,
} from "../run/scenario.js";
import { RunError } from "../scan/errors.js";
import { type Candidate, candidatesFor, writeApprovals } from "../scenarios/approve.js";
import {
  cannotText,
  hideCode,
  knownPagesOf,
  reviewLines,
  reviewNotes,
  reviewOf,
  whySentence,
} from "../scenarios/draft.js";
import { proposeScenarios, renderProposals } from "../scenarios/propose.js";
import {
  allScenariosIn,
  draftJson,
  idsInFile,
  problemLines,
  proposeDraft,
} from "../scenarios/propose-draft.js";
import { DEFAULT_PROPOSAL_FILE, type ScenariosArgs } from "./args.js";
import type { Io } from "./io.js";
import { resolveProject } from "./resolve.js";

/**
 * What an order step does, in words, before the developer says yes (spec 010, FR-084): where, with what, and that it is an
 * order. The addresses are the profile's own; no account, and no name of one, is shown.
 */
function orderLines(scenario: Scenario, orders: OrdersConfig | undefined): string[] {
  if (!hasOrderSteps(scenario)) return [];
  const lines: string[] = [];
  if (scenario.steps.some((step) => step.verb === "sign_in")) {
    lines.push("SIGNS IN with the test account of the profile, on the store's own sign-in page.");
  }
  const order = scenario.steps.find((step) => step.verb === "place_order");
  if (order !== undefined) {
    const declined = order.expect === "declined";
    lines.push(
      declined
        ? `PLACES AN ORDER with ${order.target}, with a test card that the gateway should refuse.`
        : `PLACES AN ORDER with ${order.target}.`,
    );
    const { sandbox, live } = orders ?? {};
    if (sandbox !== undefined) {
      lines.push(`  With meyar orders run --on sandbox: at ${sandbox.address}, a test store.`);
    }
    if (live !== undefined && !declined) {
      lines.push(`  With meyar orders run --on live: at ${live.address}. That order is REAL.`);
    }
  }
  if (orders === undefined) {
    lines.push("The profile has no orders block yet: add one before this journey can run.");
  } else {
    lines.push("  No other command takes this journey.");
  }
  return lines;
}

/** The project's orders block, read only when a journey asks for it. */
function ordersOf(args: ScenariosArgs): OrdersConfig | undefined {
  return resolveProject({
    config: args.config,
    pack: args.pack,
    countries: null,
    stage: null,
    flags: [],
  }).config?.orders;
}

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

/** The slots of the map that a platform's journeys are filled from: the web's, Android's or iOS's part. */
function slotsOf(
  map: MeyarMap,
  platform: ScenariosArgs["platform"],
): Readonly<Record<string, string>> {
  if (platform === "android") return map.android?.slots ?? {};
  if (platform === "ios") return map.ios?.slots ?? {};
  return map.slots ?? {};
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
          journey: journeyText(scenario.steps.map((step) => hideCode(step, true))),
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
  if (args.from !== null) return proposeFromDraft(args, io, today);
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
 * meyar scenarios propose --from <draft>: checks a drafted journey against the map, the pack and the
 * project, opens nothing, and writes the proposal. Any problem refuses the whole draft, exit 2.
 */
function proposeFromDraft(args: ScenariosArgs, io: Io, today: string): number {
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
  const { pack, config } = resolveProject({
    config: args.config,
    pack: args.pack,
    countries: null,
    stage: null,
    flags: [],
  });
  // The checks need the map's elements: a missing or unreadable map stops the command here.
  const map = loadMap(path.resolve(args.map));
  const outcome = proposeDraft({
    draftName: draftFile,
    text,
    platform: args.platform,
    elements: new Set(pack.elements.keys()),
    map,
    ordersSet: config?.orders !== undefined,
    scenariosName: args.scenarios,
    scenariosFile: path.resolve(args.scenarios),
    outName: args.out ?? DEFAULT_PROPOSAL_FILE,
    outFile: path.resolve(args.out ?? DEFAULT_PROPOSAL_FILE),
    today,
    hideCodes: args.json,
  });
  if (outcome.refused) {
    for (const line of problemLines(draftFile, outcome.problems)) io.err(`${line}\n`);
    return 2;
  }
  const { report } = outcome;
  if (args.json) {
    io.out(`${JSON.stringify(draftJson(report), null, 2)}\n`);
    return 0;
  }
  if (report.journeys.length === 0) io.out("Nothing to propose.\n");
  for (const view of report.journeys) {
    for (const line of reviewLines(view, false)) io.out(`${line}\n`);
    for (const note of reviewNotes(view)) io.out(`${note}\n`);
  }
  if (report.cannot.length > 0) {
    io.out("\nNo journey can do:\n");
    for (const item of report.cannot) {
      io.out(`  ${cannotText(item.part)}: ${whySentence(item.why)}\n`);
    }
  }
  if (report.written !== null) {
    io.out(
      `\nWrote ${report.written}. Nothing runs yet: read it, then approve in your own terminal with\n  ${report.approve}\n`,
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
  const orders = candidates.some((candidate) => hasOrderSteps(candidate.scenario))
    ? ordersOf(args)
    : undefined;
  const showDetail = (scenario: Scenario): void => {
    const others = allScenariosIn(scenariosFile).filter((other) => other.id !== scenario.id);
    const view = reviewOf(scenario, map, knownPagesOf(map, others), false);
    for (const line of reviewLines(view, true)) io.out(`${line}\n`);
    for (const note of reviewNotes(view)) io.out(`${note}\n`);
    for (const line of orderLines(scenario, orders)) io.out(`${line}\n`);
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
