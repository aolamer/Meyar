import fs from "node:fs";
import path from "node:path";
import {
  acceptProposal,
  dropProposal,
  mapElementOf,
  type ProposalFile,
  readProposal,
} from "../ai/proposals.js";
import { AGENT_NOTHING_SENT } from "../ai/text.js";
import { acceptProposal as acceptMapEntries } from "../map/accept.js";
import { loadMap } from "../map/load.js";
import { MapFileSchema } from "../map/schema.js";
import { loadPersonas } from "../personas/load.js";
import { PERSONAS_FILE } from "../personas/schema.js";
import {
  PROPOSALS_DIR_NAME,
  type ProposalSummary,
  readProposalSummaries,
  readScenarioIds,
} from "../report/proposals-read.js";
import type { ProposalsArgs } from "./args.js";
import type { Io } from "./io.js";
import { buildProjectView, platformOfProposal } from "./project-view.js";
import { rulesContextOf } from "./rules-context.js";

/** The ids of the personas file; a missing or unreadable file has none. */
function personaIdsOf(file: string): string[] {
  try {
    return loadPersonas(file).map((persona) => persona.id);
  } catch {
    return [];
  }
}

/** A value as JSON with its keys in order, so two finds that differ only in key order compare equal. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * The map-element proposals the map already holds as they propose: their element, with the same page and find. The
 * state is read from the map each time, never stored, as a journey's is read from the scenarios file.
 */
async function mapElementsHeld(
  dir: string,
  mapFile: string,
  summaries: readonly ProposalSummary[],
): Promise<string[]> {
  const ids = summaries.filter((item) => item.valid && item.kind === "map-element");
  if (ids.length === 0) return [];
  let elements: Record<string, unknown>;
  try {
    const raw = JSON.parse(fs.readFileSync(mapFile, "utf8")) as { elements?: unknown };
    elements =
      typeof raw.elements === "object" && raw.elements !== null
        ? (raw.elements as Record<string, unknown>)
        : {};
  } catch {
    return [];
  }
  const held: string[] = [];
  for (const item of ids) {
    const proposal = await readProposal(dir, item.id);
    const named = proposal === null ? null : mapElementOf(proposal.payload);
    if (named === null) continue;
    const entry = elements[named.element] as { page?: unknown; find?: unknown } | undefined;
    if (
      entry !== undefined &&
      canonical(entry.page) === canonical(named.entry.page) &&
      "find" in named.entry &&
      canonical(entry.find) === canonical(named.entry.find)
    ) {
      held.push(item.id);
    }
  }
  return held;
}

/**
 * The state a proposal shows in `list`: invalid, accepted (its id is in the scenarios or personas file, or the map holds
 * its element as proposed), needs a map entry, or proposed.
 */
function stateOf(item: ProposalSummary, accepted: ReadonlySet<string>): string {
  if (!item.valid) return "invalid";
  if (accepted.has(item.id)) return "accepted";
  if (item.needsMapEntry.length > 0) return `needs map entry (${item.needsMapEntry.join(", ")})`;
  return "proposed";
}

/** One step as `verb target page`, with `-` where the step has no target or page. */
function stepLine(step: unknown): string {
  if (typeof step === "string") return `${step} - -`;
  if (typeof step !== "object" || step === null) return "- - -";
  const fields = step as Record<string, unknown>;
  const verb = Object.keys(fields).find((key) => key !== "page" && key !== "variant") ?? "-";
  const target = fields[verb];
  const page = fields.page;
  return `${verb} ${typeof target === "string" ? target : "-"} ${typeof page === "string" ? page : "-"}`;
}

/** A payload value shown on the terminal only when it is plain words; anything else is a dash. */
function plain(value: unknown): string {
  return typeof value === "string" && /^[\p{L}\p{N} ._:-]{1,60}$/u.test(value) ? value : "-";
}

function recordOf(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** What a proposal would do, by kind: the steps of a journey, the conditions of a persona, the reading of a check. */
function detailLines(proposal: ProposalFile): string[] {
  const payload = proposal.payload;
  // The find and the page's words are store text: only the element, the page and the tally of the answers are shown.
  if (proposal.kind === "map-element") {
    const answers = Array.isArray(payload.answers) ? (payload.answers as unknown[]) : [];
    const tally = (word: string): number =>
      answers.filter((item) => recordOf(item).answer === word).length;
    const code = recordOf(payload.code_choice);
    return [
      `Element: ${plain(payload.element)}`,
      `Page: ${plain(payload.page)}`,
      `Answers: yes ${tally("yes")}, no ${tally("no")}, unsure ${tally("unsure")}`,
      `Code's own choice: ${plain(code.candidate)}`,
      // An opinion that came by the agent route says that Meyar cannot check what the agent read (Principle II).
      ...(proposal.proposed_by.interface === "agent" ? [AGENT_NOTHING_SENT.en] : []),
    ];
  }
  if (proposal.kind === "persona") {
    return [
      `Screen: ${plain(payload.screen)}`,
      `Language: ${plain(payload.language)}`,
      `Text size: ${plain(payload.text_size)}`,
      `Dark mode: ${payload.dark_mode === true ? "yes" : payload.dark_mode === false ? "no" : "-"}`,
    ];
  }
  if (proposal.kind === "check") {
    const measure = recordOf(payload.measure);
    const [kind, value] = Object.entries(recordOf(payload.expect))[0] ?? [];
    return [
      `Measures: ${plain(measure.element)}, ${plain(measure.as)}`,
      `Expects: ${plain(kind)} ${typeof value === "number" && Number.isFinite(value) ? String(value) : "-"}`,
      `Severity: ${plain(payload.severity)}`,
    ];
  }
  const steps = Array.isArray(payload.steps) ? (payload.steps as unknown[]) : [];
  return ["Steps:", ...steps.map((step) => `  ${stepLine(step)}`)];
}

async function list(args: ProposalsArgs, io: Io): Promise<number> {
  const dir = path.resolve(args.dir);
  const summaries = await readProposalSummaries(dir);
  if (summaries.length === 0) {
    io.out("No proposals.\n");
    return 0;
  }
  const accepted = new Set([
    ...readScenarioIds(path.resolve(dir, args.scenarios)),
    ...personaIdsOf(path.resolve(dir, PERSONAS_FILE)),
    ...(await mapElementsHeld(dir, path.resolve(dir, args.map), summaries)),
  ]);
  const out = summaries.map(
    (item) => `${item.id}  ${item.kind ?? "-"}  ${stateOf(item, accepted)}\n`,
  );
  io.out(out.join(""));
  return 0;
}

async function show(args: ProposalsArgs, io: Io): Promise<number> {
  const dir = path.resolve(args.dir);
  const id = args.id ?? "";
  const proposal: ProposalFile | null = await readProposal(dir, id);
  if (proposal === null) {
    const exists = fs.existsSync(path.join(dir, PROPOSALS_DIR_NAME, `${id}.yaml`));
    io.err(
      exists
        ? `The proposal file for ${id} is not valid. Drop it with meyar proposals drop ${id}.\n`
        : "No such proposal.\n",
    );
    return 2;
  }
  const out = [
    `Reason: ${proposal.reason}`,
    `Proposed by: ${proposal.proposed_by.model} (${proposal.proposed_by.interface}) on ${proposal.proposed_by.on}`,
    `Kind: ${proposal.kind}`,
    ...detailLines(proposal),
    proposal.needs_map_entry.length === 0
      ? "Needs a map entry: none"
      : `Needs a map entry: ${proposal.needs_map_entry.join(", ")}`,
  ];
  io.out(`${out.join("\n")}\n`);
  return 0;
}

/** The map file's previous copy, kept as `meyar map accept` keeps it (cli/map-accept.ts). */
const PREVIOUS_MAP_FILE = "meyar.map.previous.json";

/**
 * Writes a map-element proposal's element into the map, as `meyar map accept <element>` would: the same merge and the same
 * refusals. Only this command line does it; no agent surface does (contracts/cli.md).
 */
function acceptMapElement(
  proposal: ProposalFile,
  mapFile: string,
  mapName: string,
  io: Io,
): number {
  const named = mapElementOf(proposal.payload);
  if (named === null) {
    io.err("Not added: the proposal is not valid.\n");
    return 2;
  }
  const proposed = MapFileSchema.safeParse({
    version: 1,
    elements: { [named.element]: named.entry },
  });
  if (!proposed.success) {
    io.err("Not added: the proposal is not valid.\n");
    return 2;
  }
  const exists = fs.existsSync(mapFile);
  const map = exists ? loadMap(mapFile) : null;
  const result = acceptMapEntries(map, proposed.data, {
    ids: [named.element],
    all: false,
    slots: false,
  });
  const { model, interface: via, on } = proposal.proposed_by;
  const origin = `${model} (${via}) on ${on}`;
  if (result.refused) {
    io.err(
      `Not added: ${named.element} is marked absent in ${mapName}. Only you change an absent entry, by hand.\n`,
    );
    return 2;
  }
  const accepted = result.lines.some(
    (line) => line.outcome === "added" || line.outcome === "replaced",
  );
  if (!accepted) {
    io.out(
      `${named.element} is already in ${mapName} as proposed. Nothing was written. Proposed by ${origin}.\n`,
    );
    return 0;
  }

  const body = `${JSON.stringify(result.map, null, 2)}\n`;
  if (!MapFileSchema.safeParse(JSON.parse(body)).success) {
    io.err("The accepted map is not valid, so nothing was written.\n");
    return 2;
  }
  // Written to a temporary file beside the map and renamed over it, as `meyar map accept` does; the old map is kept first.
  const temporary = `${mapFile}.tmp-${process.pid}`;
  fs.writeFileSync(temporary, body);
  try {
    if (exists) fs.copyFileSync(mapFile, path.join(path.dirname(mapFile), PREVIOUS_MAP_FILE));
    fs.renameSync(temporary, mapFile);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  const kept = exists ? ` Previous map kept as ${PREVIOUS_MAP_FILE}.` : "";
  io.out(`Accepted ${named.element} into ${mapName}, proposed by ${origin}.${kept}\n`);
  return 0;
}

async function accept(args: ProposalsArgs, io: Io): Promise<number> {
  const dir = path.resolve(args.dir);
  const id = args.id ?? "";
  const named = await readProposal(dir, id);
  if (named?.kind === "map-element") {
    return acceptMapElement(named, path.resolve(dir, args.map), args.map, io);
  }
  const view = await buildProjectView({
    dir,
    config: args.config,
    pack: null,
    map: args.map,
    scenarios: args.scenarios,
    platform: await platformOfProposal(dir, id),
  });
  // A check is measured against the pack's elements and constants, with the project's own rules.
  const rules = rulesContextOf({ config: args.config, pack: null, dir });
  const result = await acceptProposal({
    projectDir: dir,
    id,
    scenariosFile: path.resolve(dir, args.scenarios),
    view,
    rules,
  });
  if (result.ok) {
    if (result.file.startsWith("meyar-rules/")) {
      const rule = path.basename(result.file, ".yaml");
      io.out(
        `Added ${result.file} as NOT approved. Every run stops until you approve it: meyar rules approve ${rule}\n`,
      );
      return 0;
    }
    if (result.file === PERSONAS_FILE) {
      io.out(
        `Added persona ${id} to ${PERSONAS_FILE} as NOT approved. Review it, then: meyar personas approve ${id}\n`,
      );
      return 0;
    }
    io.out(
      `Added ${id} to ${args.scenarios} as NOT approved. Review it, then: meyar scenarios approve ${id}\n`,
    );
    return 0;
  }
  const reason =
    result.why === "not_found"
      ? "No such proposal."
      : result.why === "unsupported_kind"
        ? "Only a journey, a check or a persona proposal can be accepted here."
        : result.why === "needs_map_entry"
          ? `Not added: needs map entry: ${(result.names ?? []).join(", ")}.`
          : result.why === "already_in_scenarios"
            ? "Not added: already in the scenarios file."
            : result.why === "already_in_personas"
              ? `Not added: ${id} is already in ${PERSONAS_FILE}.`
              : result.why === "already_in_rules"
                ? `Not added: meyar-rules/rules/regress.${id}.yaml already exists.`
                : "Not added: the proposal is not valid.";
  io.err(`${reason}\n`);
  return 2;
}

async function drop(args: ProposalsArgs, io: Io): Promise<number> {
  const id = args.id ?? "";
  if (await dropProposal(path.resolve(args.dir), id)) {
    io.out(`Dropped ${id}.\n`);
    return 0;
  }
  io.err("No such proposal.\n");
  return 2;
}

/** `meyar proposals list|show|accept|drop`: reads and moves proposal files; never calls a model. */
export async function runProposals(args: ProposalsArgs, io: Io): Promise<number> {
  if (args.action === "list") return list(args, io);
  if (args.action === "show") return show(args, io);
  if (args.action === "accept") return accept(args, io);
  return drop(args, io);
}
