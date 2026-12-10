import fs from "node:fs";
import path from "node:path";
import { parse } from "yaml";

/*
 * The read side of meyar-proposals/ for the parts that may not import src/ai (the MCP server and the scenarios
 * reader). It reads three fields and nothing else: a reason, a payload, a model name or a path never leaves here.
 */

export const PROPOSALS_DIR_NAME = "meyar-proposals";

export interface ProposalSummary {
  readonly id: string;
  readonly kind: "journey" | "check" | "persona" | "map-element" | null;
  readonly needsMapEntry: string[];
  readonly valid: boolean;
}

const KINDS = ["journey", "check", "persona", "map-element"] as const;
const NEEDS = /^[a-z][a-z0-9_.]*$/u;

const INVALID = (id: string): ProposalSummary => ({
  id,
  kind: null,
  needsMapEntry: [],
  valid: false,
});

/** The ids of the scenarios in a scenarios file on any platform; none when the file is missing or has no list. */
export function readScenarioIds(file: string): string[] {
  let data: unknown;
  try {
    data = parse(fs.readFileSync(file, "utf8"));
  } catch {
    return [];
  }
  if (typeof data !== "object" || data === null || !("scenarios" in data)) return [];
  const list: unknown = data.scenarios;
  if (!Array.isArray(list)) return [];
  const ids: string[] = [];
  for (const item of list as unknown[]) {
    if (typeof item === "object" && item !== null && "id" in item && typeof item.id === "string") {
      ids.push(item.id);
    }
  }
  return ids;
}

/** One proposal of the folder, read as far as its three fields; an unreadable or invalid file is not valid. */
function summaryOf(projectDir: string, id: string, file: string): ProposalSummary {
  let data: unknown;
  try {
    data = parse(fs.readFileSync(path.join(projectDir, PROPOSALS_DIR_NAME, file), "utf8"));
  } catch {
    return INVALID(id);
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return INVALID(id);
  const { kind, id: declared, needs_map_entry: needs } = data as Record<string, unknown>;
  const kindOk = KINDS.find((known) => known === kind);
  if (kindOk === undefined || declared !== id) return INVALID(id);
  if (!Array.isArray(needs)) return INVALID(id);
  const names: string[] = [];
  for (const name of needs as unknown[]) {
    if (typeof name !== "string" || !NEEDS.test(name)) return INVALID(id);
    names.push(name);
  }
  return { id, kind: kindOk, needsMapEntry: names, valid: true };
}

/** The proposals in <projectDir>/meyar-proposals, sorted by id. Other files in the folder are ignored; nothing is written. */
export async function readProposalSummaries(projectDir: string): Promise<ProposalSummary[]> {
  let names: string[];
  try {
    names = await fs.promises.readdir(path.join(projectDir, PROPOSALS_DIR_NAME));
  } catch {
    return [];
  }
  return names
    .filter((name) => name.endsWith(".yaml"))
    .map((name) => ({ id: name.slice(0, -".yaml".length), file: name }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((item) => summaryOf(projectDir, item.id, item.file));
}
