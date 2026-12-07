import path from "node:path";
import type { ModelClient } from "../ai/client/client.js";
import { createModelClient } from "../ai/client/index.js";
import { keyFromEnv, readAiSettings } from "../ai/config.js";
import { dismissFinding, readDismissedFile } from "../ai/dismiss.js";
import { type ModelSummary, reviewReport } from "../ai/review.js";
import type { AiSettings } from "../ai/types.js";
import type { AiArgs, AiDismissArgs, AiReviewArgs } from "./args.js";
import type { Io } from "./io.js";

export interface AiDeps {
  /** A test passes a stand-in here; the real run uses `createModelClient`. */
  readonly makeAiClient?: (settings: AiSettings, readKey: () => string | null) => ModelClient;
  /** The package version, written into the disclosure. */
  readonly layerVersion: string;
}

/** Runs `meyar ai review` or `meyar ai dismiss` and returns the exit code. */
export async function runAi(args: AiArgs, io: Io, deps: AiDeps): Promise<number> {
  if (args.action === "dismiss") return dismiss(args, io);
  return review(args, io, deps);
}

/** The model's name, and where it runs: this machine, or the host of a hosted service. Never a key or an address with a path. */
function modelLine(model: ModelSummary): string {
  const where = model.where === "local" ? "local machine" : `hosted service at ${model.host}`;
  return `Model: ${model.name} (${model.interface}, ${where})`;
}

async function review(args: AiReviewArgs, io: Io, deps: AiDeps): Promise<number> {
  const loaded = readAiSettings(path.resolve(args.config));
  if (!loaded.ok) {
    if (loaded.reason === "off") {
      io.err(
        `The AI layer is off. Set ai.enabled: true in ${args.config} to use it. Nothing was sent.\n`,
      );
      return 2;
    }
    for (const error of loaded.errors) io.err(`${error}\n`);
    return 2;
  }
  const { settings } = loaded;
  if (settings.keyEnv !== null && keyFromEnv(settings) === null) {
    io.err("The variable named by key_env is not set or is empty. Nothing was sent.\n");
    return 2;
  }

  let dismissed: Awaited<ReturnType<typeof readDismissedFile>>;
  try {
    dismissed = await readDismissedFile(path.resolve(args.dismissed));
  } catch (error) {
    // The one error here is the fixed sentence of the dismissals reader; it carries no value from the file.
    if (!(error instanceof Error)) throw error;
    io.err(`${error.message}\n`);
    return 2;
  }

  const makeClient = deps.makeAiClient ?? createModelClient;
  const client = makeClient(settings, () => keyFromEnv(settings));
  const outcome = await reviewReport({
    reportDir: args.reportDir,
    settings,
    client,
    dismissed,
    dryRun: args.dryRun,
    layerVersion: deps.layerVersion,
    maxImages: args.maxImages ?? undefined,
    maxMinutes: args.maxMinutes ?? undefined,
  });

  if (outcome.kind === "stopped") {
    io.err(`${outcome.message}\n`);
    return 2;
  }
  if (outcome.kind === "dry_run") {
    const out = [modelLine(outcome.model), `Would send ${outcome.planned.length} pictures:`];
    for (const picture of outcome.planned) {
      out.push(`  ${picture.file}  ${picture.bytes} bytes  sha256 ${picture.sha256.slice(0, 12)}`);
    }
    if (outcome.notSent.length > 0) {
      out.push(`Would not send ${outcome.notSent.length}:`);
      for (const item of outcome.notSent) out.push(`  ${item.file}  ${item.why}`);
    }
    out.push("Nothing was sent.");
    io.out(`${out.join("\n")}\n`);
    return 0;
  }

  const found = Object.entries(outcome.byCategory)
    .filter(([, count]) => count > 0)
    .map(([category, count]) => `${category}=${count}`);
  const out = [
    modelLine(outcome.model),
    `Pictures read: ${outcome.read}, left: ${outcome.left}`,
    found.length === 0 ? "Findings: none" : `Findings: ${found.join(", ")}`,
    `Answers that could not be used: ${outcome.answersUnusable}`,
    `Findings dismissed by the team: ${outcome.dismissedLeftOut}`,
  ];
  if (outcome.capReached !== null) out.push(`Stopped early: ${outcome.capReached}`);
  for (const file of outcome.written) out.push(`Written: ${path.join(args.reportDir, file)}`);
  io.out(`${out.join("\n")}\n`);
  return outcome.exit;
}

async function dismiss(args: AiDismissArgs, io: Io): Promise<number> {
  const today = new Date().toISOString().slice(0, 10);
  let result: Awaited<ReturnType<typeof dismissFinding>>;
  try {
    result = await dismissFinding(args.reportDir, args.findingId, args.dismissed, today);
  } catch (error) {
    // As in review: the one error here is the dismissals reader's fixed sentence.
    if (!(error instanceof Error)) throw error;
    io.err(`${error.message}\n`);
    return 2;
  }
  if (!result.ok) {
    io.err(
      result.reason === "no_findings"
        ? "This report has no findings file.\n"
        : "No finding with that id in this report.\n",
    );
    return 2;
  }
  io.out(
    result.added
      ? `Dismissed ${args.findingId}. Written: ${args.dismissed}\n`
      : "Already dismissed.\n",
  );
  return 0;
}
