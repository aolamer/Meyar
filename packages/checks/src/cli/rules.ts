import fs from "node:fs";
import path from "node:path";
import { parseDocument } from "yaml";
import { contentHash, type StampStatus, stampStatus } from "../approval/stamp.js";
import { FileError, parseStructured, validateFile } from "../files.js";
import { RULES_DIR_NAME } from "../pack/overlay.js";
import { type RuleFile, RuleFileSchema } from "../pack/schema.js";
import { writeFileAtomic } from "../report/files.js";
import { RunError } from "../scan/errors.js";
import type { RulesArgs } from "./args.js";
import type { Io } from "./io.js";

const STATUS_TEXT: Record<StampStatus, string> = {
  approved: "approved",
  unapproved: "not approved",
  changed: "changed after it was approved",
};

/** The answers that approve; anything else, an empty answer included, leaves the rule as it is. */
const YES = ["yes", "y", "نعم"];

/** A rule that may be approved: its file as the loader reads it, and its approval state. */
interface Pending {
  readonly id: string;
  readonly file: string;
  readonly text: string;
  /** The file as YAML gives it: the hash of the approved content is taken from this. */
  readonly data: unknown;
  readonly rule: RuleFile;
  readonly status: StampStatus;
}

function readText(file: string): string {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    throw new FileError({ file, line: 0, message: "The file cannot be read" });
  }
}

/** Reads and validates one rule file the way the loader does, so a file it would refuse is refused here too. */
function readPending(file: string, id: string): Pending | null {
  const text = readText(file);
  const parsed = parseStructured(file, text);
  const rule = validateFile(file, parsed, RuleFileSchema);
  if (path.basename(file) !== `${rule.id}.yaml`) {
    throw new FileError({
      file,
      ruleId: rule.id,
      line: parsed.lineOf(["id"]),
      message: `one rule per file, and the file is named after the rule: ${rule.id}.yaml`,
    });
  }
  if (rule.proposed_by === undefined) return null;
  const status = stampStatus(
    (parsed.data as Record<string, unknown>).approved,
    contentHash(parsed.data, ["regression", "approved"]),
  );
  return { id, file, text, data: parsed.data, rule, status };
}

function expectText(expectation: RuleFile["expect"]): string {
  if ("equals" in expectation) {
    const within = expectation.within === undefined ? "" : ` (within ${expectation.within})`;
    return `equals ${expectation.equals}${within}`;
  }
  if ("not_equals" in expectation) {
    const within = expectation.within === undefined ? "" : ` (within ${expectation.within})`;
    return `not equals ${expectation.not_equals}${within}`;
  }
  if ("at_least" in expectation) return `at least ${expectation.at_least}`;
  return `at most ${expectation.at_most}`;
}

function summaryOf(item: Pending): string {
  const { rule } = item;
  const proposedBy = rule.proposed_by;
  const measure =
    typeof rule.measure === "string"
      ? rule.measure
      : `${rule.measure.element} as ${rule.measure.as}`;
  const needs = rule.needs.map((need) => (typeof need === "string" ? need : need.element));
  return [
    `${rule.id}  ${rule.title.en}`,
    `  Severity: ${rule.severity}`,
    `  Needs: ${needs.join(", ")}`,
    `  Measures: ${measure}`,
    `  Expects: ${expectText(rule.expect)}`,
    `  Proposed by: ${proposedBy?.model ?? "-"} on ${proposedBy?.on ?? "-"}`,
    `  Status: ${STATUS_TEXT[item.status]}`,
    "",
  ].join("\n");
}

/**
 * `meyar rules approve <id>...`: stamps each named rule of meyar-rules/rules/ with the day and the hash of
 * its content, after the developer has read a summary of it. Nothing is written unless every id is found.
 */
export async function runRules(args: RulesArgs, io: Io): Promise<number> {
  const today = new Date().toISOString().slice(0, 10);
  const pending: Pending[] = [];
  let missing = false;
  for (const id of args.ids) {
    const file = path.resolve(args.dir, RULES_DIR_NAME, "rules", `${id}.yaml`);
    if (!fs.existsSync(file)) {
      io.err(`${id}: no such rule in ${RULES_DIR_NAME}/.\n`);
      missing = true;
      continue;
    }
    const item = readPending(file, id);
    if (item === null) {
      io.err(`${id} was not proposed with a model's help and needs no approval.\n`);
      missing = true;
      continue;
    }
    pending.push(item);
  }
  if (missing) return 2;
  if (!args.yes && io.ask === undefined) {
    throw new RunError(
      "invalid_options",
      "Nobody can be asked: give --yes to approve the named rules.",
    );
  }

  const chosen: Pending[] = [];
  for (const item of pending) {
    io.out(summaryOf(item));
    if (args.yes) {
      chosen.push(item);
      continue;
    }
    const reply = await io.ask?.(`Approve ${item.id}? (yes/no) [no]: `);
    if (reply !== undefined && YES.includes(reply.trim().toLowerCase())) chosen.push(item);
  }

  for (const item of chosen) {
    const doc = parseDocument(item.text, { uniqueKeys: true });
    const hash = contentHash(item.data, ["regression", "approved"]);
    doc.set("approved", doc.createNode({ on: today, hash }));
    // The developer's own flow lists ([a, b]) stay as they wrote them: no padding inside the brackets.
    await writeFileAtomic(item.file, doc.toString({ lineWidth: 0, flowCollectionPadding: false }));
  }
  io.out(
    chosen.length === 0
      ? "Nothing approved.\n"
      : `Approved: ${chosen.map((item) => item.id).join(", ")}\n`,
  );
  return 0;
}
