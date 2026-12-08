import path from "node:path";
import { parseWorklistFile, type WorklistFile } from "../report/ai-files.js";
import { writeFileAtomic } from "../report/files.js";
import type { ModelClient } from "./client/client.js";
import { instructionsSha256, reviewInstructions } from "./instructions.js";
import { type ModelSummary, type ReviewOutcome, reviewReport } from "./review.js";
import { REVIEW_SCHEMA } from "./schema.js";
import type { AiSettings } from "./types.js";

export interface WorklistInput {
  readonly reportDir: string;
  readonly settings: AiSettings;
  readonly layerVersion: string;
  /** The flag's cap; when absent the settings' cap applies. Already range-checked by the caller. */
  readonly maxImages?: number;
  /** A clock in milliseconds, for tests; default `Date.now`. */
  readonly now?: () => number;
}

export interface PlannedWorklist {
  readonly kind: "planned";
  readonly model: ModelSummary;
  readonly worklist: WorklistFile;
}

export type WorklistOutcome = Extract<ReviewOutcome, { kind: "stopped" }> | PlannedWorklist;

/** The client of a dry run: the agent route makes no request, so any use of it is a bug and says so. */
const NO_REQUEST_CLIENT: ModelClient = {
  interface: "chat",
  async ask() {
    throw new Error("the agent route makes no request");
  },
};

/**
 * The pictures an agent may read, planned by `reviewReport` itself in dry-run mode (contracts/agent-route.md section 2).
 * The time cap does not apply to a worklist: nothing waits, so no minutes cap is passed.
 */
export async function planWorklist(input: WorklistInput): Promise<WorklistOutcome> {
  const now = input.now ?? Date.now;
  const outcome = await reviewReport({
    reportDir: input.reportDir,
    settings: input.settings,
    client: NO_REQUEST_CLIENT,
    dismissed: [],
    dryRun: true,
    layerVersion: input.layerVersion,
    maxImages: input.maxImages,
    maxMinutes: Number.POSITIVE_INFINITY,
    now,
  });
  if (outcome.kind === "stopped") return outcome;
  if (outcome.kind !== "dry_run") throw new Error("a dry run returned a result of another kind");

  const { settings } = input;
  const worklist: WorklistFile = {
    version: "1.0",
    layerVersion: input.layerVersion,
    preparedAt: new Date(now()).toISOString(),
    model: { interface: "agent", name: settings.model, where: settings.where },
    instructions: {
      text: reviewInstructions(settings.notesIn),
      sha256: instructionsSha256(settings.notesIn),
    },
    answerSchema: REVIEW_SCHEMA,
    pictures: outcome.planned.map((picture) => ({
      file: picture.file,
      sha256: picture.sha256,
      bytes: picture.bytes,
    })),
    notListed: outcome.notSent.map((item) => ({ file: item.file, why: item.why })),
    capReached: outcome.notSent.some((item) => item.why === "cap") ? "images" : null,
  };
  return { kind: "planned", model: outcome.model, worklist };
}

/** Writes `<reportDir>/ai/worklist.json` atomically, after it parses back through the worklist schema. */
export async function writeWorklist(reportDir: string, worklist: WorklistFile): Promise<void> {
  const text = `${JSON.stringify(worklist, null, 2)}\n`;
  if (parseWorklistFile(text) === null) {
    throw new Error("the worklist does not match its schema");
  }
  await writeFileAtomic(path.join(reportDir, "ai", "worklist.json"), text);
}
