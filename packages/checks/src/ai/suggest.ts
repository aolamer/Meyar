import { createHash } from "node:crypto";
import path from "node:path";
import { z } from "zod";
import { writeFileAtomic } from "../report/files.js";
import { cleanNote } from "./clean.js";
import type { AskFailure, AskResult, ModelClient } from "./client/client.js";
import { hostOf } from "./disclosure.js";
import { suggestInstructions, suggestInstructionsSha256 } from "./instructions.js";
import type { ProjectView, ViewStep } from "./project-view.js";
import {
  type DraftResult,
  type DropReason,
  journeyProposal,
  listProposals,
  PROPOSALS_DIR,
  type ProposedBy,
  personaProposal,
  writeProposal,
} from "./proposals.js";
import type { ModelSummary } from "./review.js";
import { draftsOf, personaDraftsOf, suggestSchema } from "./schema.js";
import { type AiSettings, asHttpInterface } from "./types.js";

/*
 * One call to the developer's model that proposes journeys (contracts/model-interface.md section 5). The text is built here from
 * the view alone, so what leaves the machine is exactly what analysisRequest returns; every draft is checked by proposals.ts, and
 * only the proposals folder is written.
 */

export interface AnalysisCounts {
  readonly rules: number;
  readonly pages: number;
  readonly elements: number;
  readonly journeys: number;
  readonly personas: number;
}

export interface AnalysisRequest {
  readonly text: string;
  readonly counts: AnalysisCounts;
}

export interface SuggestInput {
  readonly view: ProjectView;
  readonly settings: AiSettings;
  readonly client: ModelClient;
  readonly projectDir: string;
  readonly dryRun: boolean;
  readonly layerVersion: string;
  /** A clock in milliseconds, for tests; default `Date.now`. */
  readonly now?: () => number;
  /** The day of the call, YYYY-MM-DD, for tests; default from the clock. */
  readonly today?: () => string;
  /** Lowers settings.maxMinutes for this call; never raises it. */
  readonly maxMinutes?: number;
}

export type SuggestOutcome =
  | { readonly kind: "stopped"; readonly why: "nothing_to_ask"; readonly message: string }
  | {
      readonly kind: "dry_run";
      readonly model: ModelSummary;
      readonly counts: AnalysisCounts;
      readonly requestBytes: number;
      readonly requestSha256: string;
    }
  | {
      readonly kind: "done";
      readonly model: ModelSummary;
      readonly counts: AnalysisCounts;
      readonly written: string[];
      readonly dropped: { readonly id: string | null; readonly why: DropReason }[];
      readonly needsMapEntry: { readonly id: string; readonly names: string[] }[];
      readonly failure: AskFailure | null;
      readonly exit: 0 | 3;
    };

export const ANALYSIS_FILE = "analysis.json";

const NOTHING_TO_ASK = "The map has no page: there is nothing to build a journey from.";
const SENTENCE =
  "Propose at most five journeys that reach a page or an element no approved journey reaches.";
const EMPTY = "-";
const MAX_RULE_TITLE = 120;
const MAX_OUTPUT_TOKENS = 2000;
const MINUTE_MS = 60_000;
const MAX_TIMEOUT_MS = 5 * MINUTE_MS;
/** A profile value is printed only when it is a plain word: a mail address, a link or a path never is. */
const PLAIN_WORD = /^[\p{L}\p{N}_ .-]{1,40}$/u;

const COUNT = z.number().int().min(0);

const ANALYSIS_SCHEMA = z
  .object({
    version: z.literal("1.0"),
    layerVersion: z.string(),
    askedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u),
    model: z
      .object({
        interface: z.enum(["messages", "chat"]),
        name: z.string(),
        where: z.enum(["local", "hosted"]),
        host: z.string(),
      })
      .strict(),
    sent: z
      .object({
        calls: COUNT,
        bytes: COUNT,
        items: z
          .object({ rules: COUNT, pages: COUNT, elements: COUNT, journeys: COUNT, personas: COUNT })
          .strict(),
      })
      .strict(),
    answerUnusable: z.boolean(),
    proposals: z
      .object({ written: COUNT, dropped: z.record(z.string(), z.number().int().min(1)) })
      .strict(),
    instructionsSha256: z.string().regex(/^[0-9a-f]{64}$/u),
    command: z.enum(["suggest", "regress"]).optional(),
    notCoverable: z.string().optional(),
  })
  .strict();

/** What analysis.json holds: no key, no request text, no answer text, no reason. */
export interface AnalysisFile {
  readonly version: "1.0";
  readonly layerVersion: string;
  readonly askedAt: string;
  readonly model: ModelSummary;
  readonly sent: { readonly calls: number; readonly bytes: number; readonly items: AnalysisCounts };
  readonly answerUnusable: boolean;
  readonly proposals: {
    readonly written: number;
    readonly dropped: Readonly<Record<string, number>>;
  };
  readonly instructionsSha256: string;
  /** Which command wrote the file; absent for a journey suggestion. */
  readonly command?: "suggest" | "regress";
  /** Set by a check request whose model said the bug cannot be observed by code: the measurement it lacks. */
  readonly notCoverable?: string;
}

/** The lists of one call, as analysisRequest prints them, before its closing sentence. Built from the view only. */
export function analysisLists(view: ProjectView): { lines: string[]; counts: AnalysisCounts } {
  const counts: AnalysisCounts = {
    rules: view.rules.length,
    pages: view.pages.length,
    elements: view.elements.length,
    journeys: view.journeys.length,
    personas: view.personas.length,
  };
  const profile = view.profile;
  const lines = [
    // Only an app request says so: a web request stays as it always was, byte for byte.
    ...(view.platform === "android"
      ? ["Platform: android (an app on an emulator; a page below is a screen of the app)"]
      : []),
    ...(view.platform === "ios"
      ? ["Platform: ios (an app on the iOS Simulator; a page below is a screen of the app)"]
      : []),
    "Profile:",
    `- countries: ${listOf(profile.countries)}`,
    `- stage: ${wordOf(profile.stage)}`,
    `- flags: ${listOf(profile.flags)}`,
    `- business type: ${wordOf(profile.businessType)}`,
    `- customer type: ${wordOf(profile.customerType)}`,
    `- languages: ${listOf(profile.languages)}`,
    `- payment methods: ${listOf(profile.paymentMethods)}`,
    `- environment: ${wordOf(profile.environment)}`,
    "Rules:",
    ...itemsOr(view.rules.map((rule) => `- ${rule.id}: ${titleOf(rule.title)}`)),
    "Pages:",
    ...itemsOr(view.pages.map((page) => `- ${page}`)),
    "Elements:",
    ...itemsOr(view.elements.map((item) => `- ${item.id} (${item.page}, ${item.type})`)),
    "Approved journeys:",
    ...itemsOr(view.journeys.map((journey) => `- ${journey.id}: ${stepsOf(journey.steps)}`)),
    "Personas:",
    ...itemsOr(view.personas.map((persona) => `- ${persona.id}`)),
    "Verbs:",
    ...itemsOr(view.verbs.length > 0 ? [`- ${view.verbs.join(", ")}`] : []),
  ];
  return { lines, counts };
}

/** The user text of one journey suggestion call: the lists, then the sentence that asks for journeys. */
export function analysisRequest(view: ProjectView): AnalysisRequest {
  const { lines, counts } = analysisLists(view);
  return { text: [...lines, SENTENCE].join("\n"), counts };
}

/** Runs one suggestion call: nothing is sent when the map has no page; with dryRun nothing is called or written. */
export async function suggestJourneys(input: SuggestInput): Promise<SuggestOutcome> {
  const { view, settings, client, projectDir } = input;
  if (view.pages.length === 0) {
    return { kind: "stopped", why: "nothing_to_ask", message: NOTHING_TO_ASK };
  }
  const request = analysisRequest(view);
  const system = suggestInstructions();
  const joined = `${system}\n${request.text}`;
  if (input.dryRun) {
    return {
      kind: "dry_run",
      model: modelOf(settings),
      counts: request.counts,
      requestBytes: Buffer.byteLength(joined, "utf8"),
      requestSha256: sha256Hex(joined),
    };
  }

  const now = input.now ?? Date.now;
  const today = input.today ?? defaultToday;
  const start = now();
  const minutes = Math.min(settings.maxMinutes, input.maxMinutes ?? settings.maxMinutes);
  const timeoutMs = Math.min(minutes * MINUTE_MS, MAX_TIMEOUT_MS);

  // A client that throws is an unusable answer, never an error that leaves the run.
  let result: AskResult | null;
  try {
    result = await client.ask({
      system,
      text: request.text,
      schema: suggestSchema(view.verbs),
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      timeoutMs,
    });
  } catch {
    result = null;
  }

  let answerUnusable = true;
  let failure: AskFailure | null = null;
  const written: string[] = [];
  const dropped: { id: string | null; why: DropReason }[] = [];
  const needsMapEntry: { id: string; names: string[] }[] = [];
  const droppedCounts: Record<string, number> = {};

  if (result !== null && !result.ok) {
    failure = result.why;
  } else if (
    result !== null &&
    result.stop !== "refusal" &&
    result.stop !== "length" &&
    isAnswerShape(result.json)
  ) {
    answerUnusable = false;
    const existing = new Set((await listProposals(projectDir)).map((listed) => listed.id));
    const proposedBy: ProposedBy = {
      model: settings.model,
      interface: asHttpInterface(settings.interface),
      on: today(),
      from: { report: null, pictures: [] },
    };
    const keep = async (draft: unknown, outcome: DraftResult): Promise<void> => {
      if (!outcome.ok) {
        dropped.push({ id: idOf(draft), why: outcome.why });
        droppedCounts[outcome.why] = (droppedCounts[outcome.why] ?? 0) + 1;
        return;
      }
      existing.add(outcome.proposal.id);
      written.push(await writeProposal(projectDir, outcome.proposal));
      if (outcome.proposal.needs_map_entry.length > 0) {
        needsMapEntry.push({
          id: outcome.proposal.id,
          names: [...outcome.proposal.needs_map_entry],
        });
      }
    };
    // Each draft is judged on its own; an id taken by an earlier draft of this call counts as existing.
    for (const draft of draftsOf(result.json)) {
      await keep(
        draft,
        journeyProposal(draft, { view, proposedBy, existingProposalIds: existing }),
      );
    }
    // A persona names no page, element or path, so it needs no map entry.
    for (const draft of personaDraftsOf(result.json)) {
      await keep(
        draft,
        personaProposal(draft, { view, proposedBy, existingProposalIds: existing }),
      );
    }
  }

  const analysis: AnalysisFile = {
    version: "1.0",
    layerVersion: input.layerVersion,
    askedAt: new Date(start).toISOString(),
    model: modelOf(settings),
    sent: {
      calls: 1,
      bytes: Buffer.byteLength(joined, "utf8"),
      items: request.counts,
    },
    answerUnusable,
    proposals: { written: written.length, dropped: droppedCounts },
    instructionsSha256: suggestInstructionsSha256(),
  };
  await writeAnalysisFile(projectDir, analysis);

  return {
    kind: "done",
    model: modelOf(settings),
    counts: request.counts,
    written,
    dropped,
    needsMapEntry,
    failure,
    exit: answerUnusable ? 3 : 0,
  };
}

/** Writes analysis.json in the proposals folder, atomically. The only writer of that file. */
export async function writeAnalysisFile(projectDir: string, analysis: AnalysisFile): Promise<void> {
  await writeFileAtomic(
    path.join(projectDir, PROPOSALS_DIR, ANALYSIS_FILE),
    `${JSON.stringify(analysis, null, 2)}\n`,
  );
}

/** The file's content if it is a valid analysis.json, else null. */
export function parseAnalysisFile(text: string): AnalysisFile | null {
  try {
    const parsed = ANALYSIS_SCHEMA.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function modelOf(settings: AiSettings): ModelSummary {
  return {
    name: settings.model,
    interface: asHttpInterface(settings.interface),
    where: settings.where,
    host: hostOf(settings.baseUrl),
  };
}

/** An answer with a journeys list or a personas list; an older answer with only journeys is still usable. */
function isAnswerShape(json: unknown): boolean {
  return (
    typeof json === "object" &&
    json !== null &&
    !Array.isArray(json) &&
    (("journeys" in json && Array.isArray(json.journeys)) ||
      ("personas" in json && Array.isArray(json.personas)))
  );
}

function idOf(draft: unknown): string | null {
  return typeof draft === "object" &&
    draft !== null &&
    "id" in draft &&
    typeof draft.id === "string"
    ? draft.id
    : null;
}

function listOf(values: readonly string[]): string {
  const plain = values.filter((value) => PLAIN_WORD.test(value));
  return plain.length === 0 ? EMPTY : plain.join(", ");
}

function wordOf(value: string | null): string {
  return value !== null && PLAIN_WORD.test(value) ? value : EMPTY;
}

function titleOf(title: string): string {
  return [...cleanNote(title, "other")].slice(0, MAX_RULE_TITLE).join("");
}

function stepsOf(steps: readonly ViewStep[]): string {
  if (steps.length === 0) return EMPTY;
  return steps
    .map((step) => `${step.verb} ${step.target ?? EMPTY} ${step.page ?? EMPTY}`)
    .join(" | ");
}

function itemsOr(items: readonly string[]): string[] {
  return items.length === 0 ? [EMPTY] : [...items];
}

function sha256Hex(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function defaultToday(): string {
  return new Date().toISOString().slice(0, 10);
}
