import fs from "node:fs";
import path from "node:path";
import {
  type ChooseOutcome,
  chooseFolder,
  cleanScreensOf,
  type PackFacts,
  packFactsOf,
} from "../ai/choose.js";
import type { ModelClient } from "../ai/client/client.js";
import { createModelClient } from "../ai/client/index.js";
import { keyFromEnv, readAiSettings } from "../ai/config.js";
import { hostOfSettings } from "../ai/disclosure.js";
import { dismissFinding, readDismissedFile } from "../ai/dismiss.js";
import { importAnswers } from "../ai/import.js";
import { formatMeasure, measureModel } from "../ai/measure.js";
import { PROPOSALS_DIR } from "../ai/proposals.js";
import { regressCheck } from "../ai/regress.js";
import { type ModelSummary, reviewReport } from "../ai/review.js";
import { ANALYSIS_FILE, type AnalysisCounts, suggestJourneys } from "../ai/suggest.js";
import { AGENT_NOTHING_SENT } from "../ai/text.js";
import type { AiSettings } from "../ai/types.js";
import { planWorklist, writeWorklist } from "../ai/worklist.js";
import { PATH_FILE, parsePathRecord } from "../run/path.js";
import type {
  AiArgs,
  AiChooseArgs,
  AiDismissArgs,
  AiImportArgs,
  AiMeasureArgs,
  AiRegressArgs,
  AiReviewArgs,
  AiSuggestArgs,
} from "./args.js";
import type { Io } from "./io.js";
import { buildProjectView, platformOfReport } from "./project-view.js";
import { regressTarget } from "./regress-target.js";
import { resolveProject } from "./resolve.js";
import { rulesContextOf } from "./rules-context.js";

export interface AiDeps {
  /** A test passes a stand-in here; the real run uses `createModelClient`. */
  readonly makeAiClient?: (settings: AiSettings, readKey: () => string | null) => ModelClient;
  /** The package version, written into the disclosure. */
  readonly layerVersion: string;
  /** The date a measure is dated with, as YYYY-MM-DD; a test sets it. Default: the UTC date of now. */
  readonly today?: string;
}

/** Runs one `meyar ai` action and returns the exit code. */
export async function runAi(args: AiArgs, io: Io, deps: AiDeps): Promise<number> {
  if (args.action === "dismiss") return dismiss(args, io);
  if (args.action === "suggest") return suggest(args, io, deps);
  if (args.action === "regress") return regress(args, io, deps);
  if (args.action === "measure") return measure(args, io, deps);
  if (args.action === "import") return importForAgent(args, io, deps);
  if (args.action === "choose") return choose(args, io, deps);
  return review(args, io, deps);
}

/**
 * Prints the agent-route refusal of a command that calls a model over HTTP; true when the command must stop at exit 2.
 */
function refuseAgent(
  action: "suggest" | "regress" | "measure",
  settings: AiSettings,
  io: Io,
): boolean {
  if (settings.interface !== "agent") return false;
  io.err(
    `meyar ai ${action} needs a model over HTTP: set interface to chat or messages (the agent route covers meyar ai review only)\n`,
  );
  return true;
}

/**
 * `meyar ai measure`: the model over a folder of labelled cases, counted against their planted problems. The counts are
 * information, never a gate, so a finished measure exits 0 whatever they are.
 */
async function measure(args: AiMeasureArgs, io: Io, deps: AiDeps): Promise<number> {
  const settings = layerSettings(args.config, io);
  if (settings === null) return 2;
  if (refuseAgent("measure", settings, io)) return 2;
  const makeClient = deps.makeAiClient ?? createModelClient;
  const client = makeClient(settings, () => keyFromEnv(settings));
  const outcome = await measureModel({
    casesDir: path.resolve(args.cases),
    settings,
    client,
    layerVersion: deps.layerVersion,
    dryRun: args.dryRun,
    maxMinutes: args.maxMinutes ?? undefined,
  });

  if (outcome.kind === "stopped") {
    io.err(
      `No case was found in ${args.cases}. Run this from a Meyar checkout, or give --cases <folder>. Nothing was sent.\n`,
    );
    return 2;
  }
  if (outcome.kind === "dry_run") {
    io.out(
      `${[
        modelLine(outcome.model),
        `Cases: ${args.cases} (${outcome.planted} with a planted problem, ${outcome.clean} clean), ${outcome.pictures} pictures would be sent`,
        "Nothing was sent.",
      ].join("\n")}\n`,
    );
    return 0;
  }
  const day = deps.today ?? new Date().toISOString().slice(0, 10);
  io.out(`${formatMeasure(outcome, day)}\n`);
  return 0;
}

/**
 * The layer's settings when a layer command may run. Otherwise it prints why and returns null: the layer is off, the
 * settings are invalid, or the key variable is empty. Nothing is sent in any of those cases.
 */
function layerSettings(config: string, io: Io): AiSettings | null {
  const loaded = readAiSettings(path.resolve(config));
  if (!loaded.ok) {
    if (loaded.reason === "off") {
      io.err(
        `The AI layer is off. Set ai.enabled: true in ${config} to use it. Nothing was sent.\n`,
      );
      return null;
    }
    for (const error of loaded.errors) io.err(`${error}\n`);
    return null;
  }
  const { settings } = loaded;
  if (settings.keyEnv !== null && keyFromEnv(settings) === null) {
    io.err("The variable named by key_env is not set or is empty. Nothing was sent.\n");
    return null;
  }
  return settings;
}

/** The counts of what the call asks about, in the order the terminal prints them. */
function askedLine(counts: AnalysisCounts): string {
  return `Asked: ${counts.rules} rules, ${counts.pages} pages, ${counts.elements} elements, ${counts.journeys} approved journeys, ${counts.personas} personas.`;
}

/** `meyar ai suggest`: one call that proposes journeys into meyar-proposals/. Prints no text of the model's. */
async function suggest(args: AiSuggestArgs, io: Io, deps: AiDeps): Promise<number> {
  const settings = layerSettings(args.config, io);
  if (settings === null) return 2;
  if (refuseAgent("suggest", settings, io)) return 2;
  const projectDir = process.cwd();
  const view = await buildProjectView({
    dir: projectDir,
    config: args.config,
    pack: args.pack,
    map: args.map,
    scenarios: args.scenarios,
    platform: args.platform,
  });
  const makeClient = deps.makeAiClient ?? createModelClient;
  const client = makeClient(settings, () => keyFromEnv(settings));
  const outcome = await suggestJourneys({
    view,
    settings,
    client,
    projectDir,
    dryRun: args.dryRun,
    layerVersion: deps.layerVersion,
    maxMinutes: args.maxMinutes ?? undefined,
  });

  if (outcome.kind === "stopped") {
    io.err(`${outcome.message}\n`);
    return 2;
  }
  if (outcome.kind === "dry_run") {
    io.out(
      `${[
        modelLine(outcome.model),
        askedLine(outcome.counts),
        `Request: ${outcome.requestBytes} bytes, sha256 ${outcome.requestSha256.slice(0, 12)}`,
        "Nothing was sent.",
      ].join("\n")}\n`,
    );
    return 0;
  }

  const out = [modelLine(outcome.model), askedLine(outcome.counts)];
  if (outcome.exit === 3) {
    out.push(
      outcome.failure === null
        ? "The model's answer could not be used. Nothing was written except analysis.json."
        : `The model's answer could not be used (${outcome.failure}). Nothing was written except analysis.json.`,
    );
  }
  out.push(`Proposals written: ${outcome.written.length}.`);
  for (const file of outcome.written) out.push(file);
  out.push(`Dropped: ${outcome.dropped.length}.`);
  const byReason = new Map<string, number>();
  for (const item of outcome.dropped) byReason.set(item.why, (byReason.get(item.why) ?? 0) + 1);
  for (const reason of [...byReason.keys()].sort()) {
    out.push(`  ${reason} ${byReason.get(reason)}`);
  }
  for (const item of outcome.needsMapEntry) {
    out.push(`Needs a map entry: ${item.id} (${item.names.join(", ")})`);
  }
  out.push(`${PROPOSALS_DIR}/${ANALYSIS_FILE}`);
  io.out(`${out.join("\n")}\n`);
  return outcome.exit;
}

/**
 * `meyar ai regress`: one call asks for one check for one bug, and writes its proposal into meyar-proposals/. The bug
 * is resolved first, so a refusal about the report sends nothing.
 */
async function regress(args: AiRegressArgs, io: Io, deps: AiDeps): Promise<number> {
  const settings = layerSettings(args.config, io);
  if (settings === null) return 2;
  if (refuseAgent("regress", settings, io)) return 2;
  const projectDir = process.cwd();
  const view = await buildProjectView({
    dir: projectDir,
    config: args.config,
    pack: args.pack,
    map: args.map,
    scenarios: args.scenarios,
    // The bug is on the surface the report was made on.
    platform: platformOfReport(path.resolve(args.reportDir)),
  });
  const { defined, constants } = rulesContextOf({
    config: args.config,
    pack: args.pack,
    dir: projectDir,
  });
  const resolved = await regressTarget({ args, cwd: projectDir });
  if (!resolved.ok) {
    io.err(`${resolved.message}\n`);
    return 2;
  }
  const makeClient = deps.makeAiClient ?? createModelClient;
  const client = makeClient(settings, () => keyFromEnv(settings));
  const outcome = await regressCheck({
    view,
    defined,
    constants,
    target: resolved.target,
    settings,
    client,
    projectDir,
    dryRun: args.dryRun,
    layerVersion: deps.layerVersion,
    maxMinutes: args.maxMinutes ?? undefined,
  });

  if (outcome.kind === "stopped") {
    io.err(`${outcome.message}\n`);
    return 2;
  }
  if (outcome.kind === "dry_run") {
    io.out(
      `${[
        modelLine(outcome.model),
        askedLine(outcome.counts),
        `Request: ${outcome.requestBytes} bytes, sha256 ${outcome.requestSha256.slice(0, 12)}`,
        "Nothing was sent.",
      ].join("\n")}\n`,
    );
    return 0;
  }

  const out = [modelLine(outcome.model), askedLine(outcome.counts)];
  if (outcome.exit === 3) {
    out.push(
      outcome.failure === null
        ? "The model's answer could not be used. Nothing was written except analysis.json."
        : `The model's answer could not be used (${outcome.failure}). Nothing was written except analysis.json.`,
    );
  }
  if (outcome.check !== null) {
    const { id, file, needsMapEntry } = outcome.check;
    out.push(`Check proposed: ${file}`);
    out.push(
      `Accept it: meyar proposals accept ${id}  then approve it: meyar rules approve regress.${id}`,
    );
    if (needsMapEntry.length > 0)
      out.push(`Needs a map entry: ${id} (${needsMapEntry.join(", ")})`);
  }
  if (outcome.journey !== null) {
    const { id, file, needsMapEntry } = outcome.journey;
    out.push(`Journey proposed: ${file}`);
    out.push(
      `Accept it: meyar proposals accept ${id}  then approve it: meyar scenarios approve ${id}`,
    );
    if (needsMapEntry.length > 0)
      out.push(`Needs a map entry: ${id} (${needsMapEntry.join(", ")})`);
  }
  if (outcome.notCoverable !== null) {
    out.push(`Not coverable by code yet. Missing: ${outcome.notCoverable}`);
  }
  out.push(`Dropped: ${outcome.dropped.length}.`);
  const byReason = new Map<string, number>();
  for (const item of outcome.dropped) byReason.set(item.why, (byReason.get(item.why) ?? 0) + 1);
  for (const reason of [...byReason.keys()].sort()) {
    out.push(`  ${reason} ${byReason.get(reason)}`);
  }
  out.push(`${PROPOSALS_DIR}/${ANALYSIS_FILE}`);
  io.out(`${out.join("\n")}\n`);
  return outcome.exit;
}

/** The model's name, and where it runs: this machine, or the host of a hosted service. Never a key or an address with a path. */
/** Printed on the agent route when `where` is not local: Meyar cannot see where the agent's model runs (decision 26). */
const AGENT_VENDOR_WARNING =
  "Your agent may send these pictures to its vendor; Meyar cannot see where.";

/** The model line, then the vendor warning unless the developer declared the agent local. */
function agentHeadLines(model: ModelSummary): string[] {
  return model.where === "local" ? [modelLine(model)] : [modelLine(model), AGENT_VENDOR_WARNING];
}

function modelLine(model: ModelSummary): string {
  // The agent route names no address (it sends nothing), so it says where the model runs in the report's words.
  if (model.interface === "agent") {
    const agentWhere = model.where === "local" ? "on this machine" : "elsewhere";
    return `Model: ${model.name} (agent, ${agentWhere})`;
  }
  const where = model.where === "local" ? "local machine" : `hosted service at ${model.host}`;
  return `Model: ${model.name} (${model.interface}, ${where})`;
}

/**
 * `meyar ai review` with `interface: agent`: writes the worklist of pictures the developer's agent may read. Sends
 * nothing, reads no key and makes no client (contracts/agent-route.md section 2).
 */
async function reviewForAgent(
  args: AiReviewArgs,
  settings: AiSettings,
  io: Io,
  layerVersion: string,
): Promise<number> {
  const outcome = await planWorklist({
    reportDir: args.reportDir,
    settings,
    layerVersion,
    maxImages: args.maxImages ?? undefined,
  });
  if (outcome.kind === "stopped") {
    io.err(`${outcome.message}\n`);
    return 2;
  }
  const { model, worklist } = outcome;
  const listed = worklist.pictures.length;
  const leftOut = worklist.notListed.length;
  if (listed === 0) {
    const out = [modelLine(model), `No picture can be listed for the agent: ${leftOut} left out`];
    if (args.dryRun) out.push("Nothing was written. Nothing was sent.");
    io.out(`${out.join("\n")}\n`);
    return 0;
  }

  if (args.dryRun) {
    const out = [...agentHeadLines(model), `Would list ${listed} pictures for the agent:`];
    for (const picture of worklist.pictures) {
      out.push(`  ${picture.file}  ${picture.bytes} bytes  sha256 ${picture.sha256.slice(0, 12)}`);
    }
    if (leftOut > 0) {
      out.push(`Would leave out ${leftOut}:`);
      for (const item of worklist.notListed) out.push(`  ${item.file}  ${item.why}`);
    }
    out.push("Nothing was written. Nothing was sent.");
    io.out(`${out.join("\n")}\n`);
    return 0;
  }

  await writeWorklist(args.reportDir, worklist);
  io.out(
    `${[
      ...agentHeadLines(model),
      `Pictures listed for the agent: ${listed}, left out: ${leftOut}`,
      `Written: ${path.join(args.reportDir, "ai", "worklist.json")}`,
      `Nothing was sent by Meyar. In your agent run /meyar:ai-review ${args.reportDir}, then run: meyar ai import ${args.reportDir}`,
    ].join("\n")}\n`,
  );
  return 0;
}

/**
 * `meyar ai import`: cleans the answers file the developer's agent wrote, and writes the findings and the
 * disclosure. Makes no client and reads no key: the agent route sends nothing (contracts/agent-route.md section 4).
 * It prints counts only — never a note, a finding's text, or any text taken from the answers or a picture.
 */
async function importForAgent(args: AiImportArgs, io: Io, deps: AiDeps): Promise<number> {
  const settings = layerSettings(args.config, io);
  if (settings === null) return 2;

  let dismissed: Awaited<ReturnType<typeof readDismissedFile>>;
  try {
    dismissed = await readDismissedFile(path.resolve(args.dismissed));
  } catch (error) {
    // The one error here is the fixed sentence of the dismissals reader; it carries no value from the file.
    if (!(error instanceof Error)) throw error;
    io.err(`${error.message}\n`);
    return 2;
  }

  const outcome = await importAnswers({
    reportDir: args.reportDir,
    settings,
    layerVersion: deps.layerVersion,
    dismissed,
    cleanScreens: cleanScreensIn(args.reportDir),
  });
  if (outcome.kind === "stopped") {
    io.err(`${outcome.message}\n`);
    return 2;
  }

  if (outcome.kind === "exploration") {
    const dropped =
      outcome.drops.notOnList + outcome.drops.duplicate + outcome.drops.changedPicture;
    const out = [
      modelLine(outcome.model),
      `Photos listed: ${outcome.listed}, answers read: ${outcome.read}`,
      `Answers dropped: ${dropped} (not on the list ${outcome.drops.notOnList}, changed picture ${outcome.drops.changedPicture}, repeated ${outcome.drops.duplicate})`,
      `Answers that could not be used: ${outcome.answersUnusable}`,
      `Opinions written: ${outcome.written.length}`,
    ];
    for (const file of outcome.written) out.push(`Written: ${file}`);
    // The agent route's disclosure (constitution, Principle II): every opinion here came from the agent's reads.
    out.push(AGENT_NOTHING_SENT.en);
    io.out(`${out.join("\n")}\n`);
    return outcome.exit;
  }

  // A picture left out of the worklist is counted once, in notOnList; forLeftOutPictures is inside it.
  const dropped = outcome.drops.notOnList + outcome.drops.duplicate + outcome.drops.changedPicture;
  const found = Object.entries(outcome.byCategory)
    .filter(([, count]) => count > 0)
    .map(([category, count]) => `${category}=${count}`);
  const out = [
    modelLine(outcome.model),
    `Pictures read: ${outcome.read}, not listed: ${outcome.notListed}`,
    found.length === 0 ? "Findings: none" : `Findings: ${found.join(", ")}`,
    `Answers dropped: ${dropped} (not on the list ${outcome.drops.notOnList}, changed picture ${outcome.drops.changedPicture}, repeated ${outcome.drops.duplicate})`,
    `Answers that could not be used: ${outcome.answersUnusable}`,
    `Findings dismissed by the team: ${outcome.dismissedLeftOut}`,
  ];
  for (const file of outcome.written) out.push(`Written: ${path.join(args.reportDir, file)}`);
  io.out(`${out.join("\n")}\n`);
  return outcome.exit;
}

/**
 * `meyar ai choose <exploration-folder>`: for each element with two or more candidates, asks the model which candidate
 * is the element, one photo at a time, and writes a map-element proposal where exactly one candidate got yes. With
 * interface agent it writes ai/worklist.json for the developer's agent and sends nothing. It prints no page text.
 */
async function choose(args: AiChooseArgs, io: Io, deps: AiDeps): Promise<number> {
  const settings = layerSettings(args.config, io);
  if (settings === null) return 2;
  let pack: PackFacts;
  try {
    const resolved = resolveProject({
      config: args.config,
      pack: null,
      countries: null,
      stage: null,
      flags: [],
    });
    pack = packFactsOf(resolved.pack);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    io.err(`${error.message}\n`);
    return 2;
  }
  // The agent route and a dry run make no client: they read no key and send nothing.
  const makeClient = deps.makeAiClient ?? createModelClient;
  const client =
    settings.interface === "agent" || args.dryRun
      ? null
      : makeClient(settings, () => keyFromEnv(settings));
  const outcome = await chooseFolder({
    folder: args.folder,
    pack,
    settings,
    client,
    projectDir: process.cwd(),
    cleanScreens: cleanScreensIn(args.folder),
    layerVersion: deps.layerVersion,
    maxImages: args.maxImages ?? undefined,
    maxMinutes: args.maxMinutes ?? undefined,
  });
  if (outcome.kind === "stopped") {
    io.err(`${outcome.message}\n`);
    return 2;
  }

  const model: ModelSummary = {
    name: settings.model,
    interface: settings.interface,
    where: settings.where,
    host: hostOfSettings(settings),
  };
  const head = settings.interface === "agent" ? agentHeadLines(model) : [modelLine(model)];
  if (outcome.kind === "planned") return choosePlanned(args, settings, outcome, head, io);

  const out = [
    ...head,
    `Photos read: ${outcome.run.pictures.length}, not sent: ${outcome.run.notListed.length}`,
  ];
  if (outcome.elementsLeftOut > 0) {
    out.push(`Elements left out (not in the rule pack): ${outcome.elementsLeftOut}`);
  }
  out.push(`Answers that could not be used: ${outcome.run.unusable}`);
  if (outcome.run.capReached !== null) out.push(`Stopped early: ${outcome.run.capReached}`);
  out.push(`Opinions written: ${outcome.written.length}`);
  for (const file of outcome.written) out.push(`Written: ${file}`);
  io.out(`${out.join("\n")}\n`);
  return outcome.exit;
}

/**
 * The screen pictures the folder's path.json records with no contact typed. None when path.json is missing or not of
 * the schema, so every photo of such a folder counts as after a contact and is not sent.
 */
function cleanScreensIn(folder: string): ReadonlySet<string> {
  let record: ReturnType<typeof parsePathRecord>;
  try {
    record = parsePathRecord(fs.readFileSync(path.join(folder, PATH_FILE), "utf8"));
  } catch {
    return new Set();
  }
  return record === null ? new Set() : cleanScreensOf(record.screens);
}

/** The dry run's list, or the agent route's worklist: nothing is sent either way (contracts/cli.md, ai choose). */
async function choosePlanned(
  args: AiChooseArgs,
  settings: AiSettings,
  plan: Extract<ChooseOutcome, { kind: "planned" }>,
  head: readonly string[],
  io: Io,
): Promise<number> {
  const { run, worklist } = plan;
  const listed = run.pictures.length;
  const leftOut = run.notListed.length;
  const elementsLeft =
    plan.elementsLeftOut > 0
      ? [`Elements left out (not in the rule pack): ${plan.elementsLeftOut}`]
      : [];
  const agent = settings.interface === "agent";
  if (args.dryRun) {
    const out = [
      ...head,
      ...elementsLeft,
      agent ? `Would list ${listed} photos for the agent:` : `Would send ${listed} photos:`,
    ];
    for (const picture of run.pictures) {
      out.push(
        `  ${picture.ref.element}  ${picture.ref.candidate.id}  ${picture.ref.file}  ${picture.bytes} bytes  sha256 ${picture.sha256.slice(0, 12)}`,
      );
    }
    if (leftOut > 0) {
      out.push(`Would not send ${leftOut}:`);
      for (const item of run.notListed) out.push(`  ${item.file}  ${item.why}`);
    }
    out.push("Nothing was written. Nothing was sent.");
    io.out(`${out.join("\n")}\n`);
    return 0;
  }

  if (listed === 0) {
    io.out(
      `${[...head, ...elementsLeft, `No photo can be listed for the agent: ${leftOut} left out`].join("\n")}\n`,
    );
    return 0;
  }
  await writeWorklist(args.folder, worklist);
  io.out(
    `${[
      ...head,
      ...elementsLeft,
      `Photos listed for the agent: ${listed}, left out: ${leftOut}`,
      `Written: ${path.join(args.folder, "ai", "worklist.json")}`,
      `Nothing was sent by Meyar. In your agent run /meyar:ai-review ${args.folder}, then run: meyar ai import ${args.folder}`,
    ].join("\n")}\n`,
  );
  return 0;
}

async function review(args: AiReviewArgs, io: Io, deps: AiDeps): Promise<number> {
  const settings = layerSettings(args.config, io);
  if (settings === null) return 2;
  // The agent route reads no key and makes no client: it returns before the dismissals file or a client is touched.
  if (settings.interface === "agent") return reviewForAgent(args, settings, io, deps.layerVersion);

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
