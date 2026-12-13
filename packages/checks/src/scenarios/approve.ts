import fs from "node:fs";
import { Document, isMap, isSeq, parseDocument, type YAMLSeq } from "yaml";
import { FileError } from "../files.js";
import {
  approvalStatus,
  loadScenarios,
  type Scenario,
  scenarioHash,
  stepToFile,
} from "../run/scenario.js";
import { RunError } from "../scan/errors.js";

/**
 * What approving would do to one scenario:
 * - `new`: it is in the proposal file and not yet in the scenarios file;
 * - `stamp`: it is in the scenarios file, written by hand, with no approval;
 * - `changed`: it was approved, and its steps are not the ones approved;
 * - `differs`: the proposal has the id of an approved scenario but other steps.
 * A `changed` or `differs` one is replaced only when the developer names its id.
 */
export type Kind = "new" | "stamp" | "changed" | "differs";

export interface Candidate {
  readonly kind: Kind;
  readonly scenario: Scenario;
}

/** Whether two journeys do the same steps in the same language: a different language is a different journey. */
function sameSteps(a: Scenario, b: Scenario): boolean {
  return (
    scenarioHash("x", a.steps, undefined, a.language ?? null) ===
    scenarioHash("x", b.steps, undefined, b.language ?? null)
  );
}

/** The scenarios that approving could touch. Nothing is written. */
export function candidatesFor(
  existing: readonly Scenario[],
  proposed: readonly Scenario[] | null,
): Candidate[] {
  if (proposed === null) {
    return existing.flatMap((scenario): Candidate[] => {
      const status = approvalStatus(scenario);
      if (status === "approved") return [];
      return [{ kind: status === "unapproved" ? "stamp" : "changed", scenario }];
    });
  }
  return proposed.flatMap((scenario): Candidate[] => {
    const match = existing.find((entry) => entry.id === scenario.id);
    if (match === undefined) return [{ kind: "new", scenario }];
    if (sameSteps(match, scenario)) {
      return approvalStatus(match) === "approved" ? [] : [{ kind: "stamp", scenario: match }];
    }
    return [{ kind: "differs", scenario }];
  });
}

export interface Written {
  readonly added: readonly string[];
  readonly stamped: readonly string[];
  readonly replaced: readonly string[];
}

function fileForm(
  scenario: Scenario,
  approval: { on: string; hash: string },
): Record<string, unknown> {
  return {
    id: scenario.id,
    title: scenario.title,
    ...(scenario.from === null ? {} : { from: scenario.from }),
    ...(scenario.platform === "web" ? {} : { platform: scenario.platform }),
    ...(scenario.language == null ? {} : { language: scenario.language }),
    steps: scenario.steps.map(stepToFile),
    approved: approval,
  };
}

/**
 * Stamps the chosen scenarios in the scenarios file with the day and a fingerprint. The text of
 * every other scenario, and the comments around them, stay as the developer wrote them.
 */
export function writeApprovals(file: string, chosen: readonly Candidate[], today: string): Written {
  let doc: Document;
  if (fs.existsSync(file)) {
    loadScenarios(file);
    doc = parseDocument(fs.readFileSync(file, "utf8"), { uniqueKeys: true });
  } else {
    doc = new Document({ version: 1, scenarios: [] });
  }
  const seq = doc.get("scenarios", true);
  if (!isSeq(seq)) {
    throw new FileError({ file, line: 1, message: "The file has no scenarios list" });
  }
  const list = seq as YAMLSeq;
  // `scenarios: []` becomes a block list once there is something in it.
  if (list.items.length === 0) list.flow = false;
  const added: string[] = [];
  const stamped: string[] = [];
  const replaced: string[] = [];
  for (const { kind, scenario } of chosen) {
    const approval = {
      on: today,
      hash: scenarioHash(scenario.id, scenario.steps, scenario.platform, scenario.language ?? null),
    };
    const index = list.items.findIndex((item) => isMap(item) && item.get("id") === scenario.id);
    if (kind === "new") {
      if (index !== -1)
        throw new RunError("invalid_options", `${scenario.id} is already in ${file}`);
      list.add(doc.createNode(fileForm(scenario, approval)));
      added.push(scenario.id);
    } else if (kind === "stamp") {
      const item = list.items[index];
      if (!isMap(item)) throw new RunError("invalid_options", `${scenario.id} is not in ${file}`);
      item.set("approved", doc.createNode(approval));
      stamped.push(scenario.id);
    } else {
      if (index === -1) throw new RunError("invalid_options", `${scenario.id} is not in ${file}`);
      list.items[index] = doc.createNode(fileForm(scenario, approval));
      replaced.push(scenario.id);
    }
  }
  fs.writeFileSync(file, doc.toString({ lineWidth: 0 }));
  return { added, stamped, replaced };
}
