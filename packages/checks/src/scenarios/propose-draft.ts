import fs from "node:fs";
import { parseStructured } from "../files.js";
import type { MeyarMap } from "../map/schema.js";
import { PLATFORMS, type Platform } from "../profile.js";
import { isOrderVerb, loadScenarios, parseScenarios, type Scenario } from "../run/scenario.js";
import {
  cannotText,
  checkAgainstProject,
  checkDraft,
  type DraftCannot,
  type DraftJourney,
  type JourneyView,
  knownPagesOf,
  type Problem,
  printable,
  reviewNotes,
  reviewOf,
  whySentence,
} from "./draft.js";
import { type Proposal, renderProposals } from "./propose.js";

/**
 * The one check of a drafted journey, shared by `meyar scenarios propose --from` and the desktop tool
 * meyar_draft_journey, so that both refuse and write the same way. It opens no page.
 */

/** Every journey of a scenarios file, of every platform; none when the file is not there. */
export function allScenariosIn(file: string): Scenario[] {
  if (!fs.existsSync(file)) return [];
  return PLATFORMS.flatMap((name) => loadScenarios(file, name));
}

/**
 * The ids of the journeys of this platform in a scenarios file, and the ids of the journeys of every other
 * platform. An id is unique in the whole file, so a web journey and an iOS journey never share one.
 */
export function idsInFile(file: string, platform: Platform) {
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

export interface DraftRequest {
  /** The draft's name as a problem line shows it. */
  readonly draftName: string;
  readonly text: string;
  readonly platform: Platform;
  /** The element ids the pack and the project define. */
  readonly elements: ReadonlySet<string>;
  readonly map: MeyarMap;
  /** The profile has an `orders` block: without one, a journey that signs in or orders is refused. */
  readonly ordersSet: boolean;
  /** The scenarios file, as the developer named it, and its path. */
  readonly scenariosName: string;
  readonly scenariosFile: string;
  /** The proposal file, as the developer named it, and its path. */
  readonly outName: string;
  readonly outFile: string;
  readonly today: string;
  /** Shows each coupon code as (code). Set for every answer a machine reads. */
  readonly hideCodes: boolean;
}

export interface DraftReport {
  readonly journeys: readonly JourneyView[];
  readonly cannot: readonly DraftCannot[];
  /** The proposal file's name when it was written, else null. */
  readonly written: string | null;
  /** The approve command for the written proposal, as the developer types it; null when nothing was written. */
  readonly approve: string | null;
}

export type DraftOutcome =
  | { readonly refused: true; readonly problems: readonly Problem[] }
  | { readonly refused: false; readonly report: DraftReport };

/** Each journey that signs in or orders, at its first such step, in a project that says nothing of orders yet. */
function ordersMissing(journeys: readonly DraftJourney[]): Problem[] {
  return journeys.flatMap((journey) => {
    const at = journey.steps.findIndex((step) => isOrderVerb(step.verb));
    if (at < 0) return [];
    return [
      {
        line: journey.stepLines[at] ?? journey.line,
        message: `Journey ${journey.id} uses ${journey.steps[at]?.verb}, and the profile has no orders block. Add an orders block first, then propose again.`,
      },
    ];
  });
}

/**
 * Checks a draft against the file, the map and the project. Any problem refuses the whole draft and writes
 * nothing. Otherwise the proposal is written, keeping the journeys it already holds.
 */
export function proposeDraft(request: DraftRequest): DraftOutcome {
  const idSets = new Map(
    PLATFORMS.map((name) => [name, idsInFile(request.scenariosFile, name)] as const),
  );
  const check = checkDraft(request.draftName, request.text, request.platform);
  const problems = [
    ...check.problems,
    ...(request.ordersSet ? [] : ordersMissing(check.draft.journeys)),
    ...checkAgainstProject(check.draft, {
      scenariosName: request.scenariosName,
      elements: request.elements,
      map: request.map,
      existingOurs: (platform) => idSets.get(platform)?.ours ?? new Set<string>(),
      existingTheirs: (platform) => idSets.get(platform)?.theirs ?? new Set<string>(),
    }),
  ];
  if (problems.length > 0) return { refused: true, problems };

  const known = knownPagesOf(request.map, allScenariosIn(request.scenariosFile));
  const journeys = check.draft.journeys.map((journey) =>
    reviewOf(journey, request.map, known, request.hideCodes),
  );
  const proposals: Proposal[] = check.draft.journeys.map((journey) => ({
    id: journey.id,
    title: journey.title,
    from: journey.from,
    platform: journey.platform,
    language: journey.language,
    steps: journey.steps,
  }));
  let written: string | null = null;
  if (proposals.length > 0) {
    fs.writeFileSync(
      request.outFile,
      renderProposals(proposals, request.today, keptProposals(request.outFile)),
    );
    written = request.outName;
  }
  const platformFlag = request.platform === "web" ? "" : ` --platform ${request.platform}`;
  const approve =
    written === null ? null : `meyar scenarios approve --from ${request.outName}${platformFlag}`;
  return { refused: false, report: { journeys, cannot: check.draft.cannot, written, approve } };
}

/** The refusal as lines: the count, then each problem with its file and line, as the other files name them. */
export function problemLines(file: string, problems: readonly Problem[]): string[] {
  return [
    `${problems.length} problem(s) in ${file}. Nothing was written.`,
    ...problems.map(
      (problem) => `${problem.line > 0 ? `${file}:${problem.line}` : file}: ${problem.message}`,
    ),
  ];
}

/** The report as the JSON that `--json` prints. */
export function draftJson(report: DraftReport) {
  return {
    journeys: report.journeys.map((view) => ({
      id: view.id,
      title: printable(view.title),
      platform: view.platform,
      language: view.language,
      journey: view.line,
      steps: view.steps,
      newPages: view.newPages,
      notes: reviewNotes(view),
    })),
    cannot: report.cannot.map((item) => ({
      part: cannotText(item.part),
      why: item.why,
      sentence: whySentence(item.why),
    })),
    written: report.written,
    approve: report.approve,
  };
}
