import { createHash } from "node:crypto";
import { READINGS } from "../measure.js";
import type { ElementDefinition } from "../pack/schema.js";
import { cleanNote } from "./clean.js";
import type { AskFailure, AskResult, ModelClient } from "./client/client.js";
import { hostOf } from "./disclosure.js";
import { regressInstructions, regressInstructionsSha256 } from "./instructions.js";
import type { ProjectView } from "./project-view.js";
import {
  checkRuleBody,
  type DropReason,
  journeyProposal,
  listProposals,
  type ProposalFile,
  type ProposedBy,
  writeProposal,
} from "./proposals.js";
import type { ModelSummary } from "./review.js";
import { checkDraftOf, regressSchema } from "./schema.js";
import {
  type AnalysisCounts,
  type AnalysisFile,
  analysisLists,
  writeAnalysisFile,
} from "./suggest.js";
import { type AiSettings, asHttpInterface } from "./types.js";

/*
 * One check for one bug (contracts/model-interface.md section 5, spec FR-050 to FR-054). ONE call to the developer's model asks for
 * a check in a fixed form, or for "not coverable by code yet". Code builds the rule from the draft and checks it with the loader the
 * run uses; the check is written as a proposal and never approved here. Only the proposals folder is written.
 */

/** An element the pack (with the project's own rules) defines: its kind, and whether it may match many nodes. */
export interface DefinedElement {
  readonly type: ElementDefinition["type"];
  readonly many: boolean;
}

/** The bug a developer names: where it came from, its category, its page, and their own words. */
export interface RegressTarget {
  /** "finding f-3" or "note". Stored as the rule's regression source; never sent. */
  readonly from: string;
  readonly category: string;
  readonly page: string | null;
  /** The developer's own words; cleaned here, at most 240 characters. */
  readonly note: string | null;
  readonly report: string | null;
  readonly picture: string | null;
}

export interface RegressInput {
  readonly view: ProjectView;
  readonly defined: ReadonlyMap<string, DefinedElement>;
  readonly constants: ReadonlyMap<string, number>;
  readonly target: RegressTarget;
  readonly settings: AiSettings;
  readonly client: ModelClient;
  readonly projectDir: string;
  readonly dryRun: boolean;
  readonly layerVersion: string;
  /** A clock in milliseconds, for tests; default the system clock. */
  readonly now?: () => number;
  /** The day of the call, YYYY-MM-DD, for tests; default from the clock. */
  readonly today?: () => string;
  /** Lowers settings.maxMinutes for this call; never raises it. */
  readonly maxMinutes?: number;
}

export type RegressDropReason =
  | "bad_id"
  | "already_exists"
  | "bad_element"
  | "bad_measure"
  | "bad_expect"
  | "bad_text"
  | "invalid_rule"
  | "not_a_check";

export type RegressOutcome =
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
      readonly check: {
        readonly id: string;
        readonly file: string;
        readonly needsMapEntry: string[];
      } | null;
      readonly journey: {
        readonly id: string;
        readonly file: string;
        readonly needsMapEntry: string[];
      } | null;
      readonly notCoverable: string | null;
      readonly dropped: readonly {
        readonly what: "check" | "journey";
        readonly why: RegressDropReason | DropReason;
      }[];
      readonly failure: AskFailure | null;
      readonly exit: 0 | 3;
    };

const NOTHING_TO_ASK =
  "The map has no page, or the pack defines no element: there is nothing to build a check from.";
const REGRESS_SENTENCE = "Propose one check for this bug, or say it cannot be covered.";
const FALLBACK_MISSING = "a measurement the engine does not have";
const EMPTY = "-";
const MAX_OUTPUT_TOKENS = 1500;
const MINUTE_MS = 60_000;
const MAX_TIMEOUT_MS = 5 * MINUTE_MS;
const MAX_ABS_VALUE = 1e9;
const CHECK_ID = /^[a-z][a-z0-9-]{0,39}$/u;
const EXPECT_KINDS: readonly string[] = ["equals", "not_equals", "at_least", "at_most"];

interface CheckAnswer {
  readonly coverable: true;
  readonly check: Record<string, unknown>;
  readonly journey: unknown;
}
interface NotCoverableAnswer {
  readonly coverable: false;
  readonly missing: string;
}

/** The text of one check call: the lists of analysisRequest, then the bug, the note and a closing sentence of its own. */
export function regressRequest(input: Pick<RegressInput, "view" | "defined" | "target">): {
  text: string;
  counts: AnalysisCounts;
} {
  const { view, defined, target } = input;
  const { lines, counts } = analysisLists(view);
  const page = target.page;
  const reached =
    page === null
      ? "unknown"
      : view.journeys.some((journey) => journey.steps.some((step) => step.page === page))
        ? "yes"
        : "no";
  const onPage =
    page === null
      ? []
      : view.elements
          .filter((item) => item.page === page)
          .map((item) => `- ${item.id} (${item.type})`);
  const may = [...defined]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, element]) => {
      const mapped = view.elements.some((item) => item.id === id) ? "mapped" : "not mapped";
      return `- ${id} (${element.type}, ${mapped}): ${READINGS[element.type].join(", ")}`;
    });
  const note = target.note === null ? "" : cleanNote(target.note, "other");
  const text = [
    ...lines,
    "Bug:",
    `- category: ${target.category}`,
    `- page: ${page ?? EMPTY}`,
    "Elements the map has on that page:",
    ...itemsOr(onPage),
    "Elements the rules may use:",
    ...itemsOr(may),
    `Reached by an approved journey: ${reached}`,
    "Developer's note:",
    note === "" ? EMPTY : `- ${note}`,
    REGRESS_SENTENCE,
  ].join("\n");
  return { text, counts };
}

/** Runs one check call. Nothing is sent when the map has no page or the pack no element; with dryRun nothing is called or written. */
export async function regressCheck(input: RegressInput): Promise<RegressOutcome> {
  const { view, defined, target, settings, client, projectDir } = input;
  if (view.pages.length === 0 || defined.size === 0) {
    return { kind: "stopped", why: "nothing_to_ask", message: NOTHING_TO_ASK };
  }
  const request = regressRequest({ view, defined, target });
  const system = regressInstructions();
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

  // askedAt is the call's own time, as in suggest.ts; a test passes `now` so nothing depends on the clock.
  // biome-ignore lint/complexity/useDateNow: the clock only stamps askedAt; the proposal never reads it.
  const now = input.now ?? (() => new Date().getTime());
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
      schema: regressSchema(view.verbs),
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      timeoutMs,
    });
  } catch {
    result = null;
  }

  const failure: AskFailure | null = result !== null && !result.ok ? result.why : null;
  const answer =
    result?.ok && result.stop !== "refusal" && result.stop !== "length"
      ? answerOf(result.json)
      : null;

  let check: { id: string; file: string; needsMapEntry: string[] } | null = null;
  let journey: { id: string; file: string; needsMapEntry: string[] } | null = null;
  let notCoverable: string | null = null;
  const dropped: { what: "check" | "journey"; why: RegressDropReason | DropReason }[] = [];
  let writtenCount = 0;

  if (answer !== null) {
    if (!answer.coverable) {
      notCoverable = cleanOr(answer.missing, FALLBACK_MISSING);
    } else {
      const proposedBy: ProposedBy = {
        model: settings.model,
        interface: asHttpInterface(settings.interface),
        on: today(),
        from: {
          report: target.report,
          pictures: target.picture === null ? [] : [target.picture],
        },
      };
      const existing = new Set((await listProposals(projectDir)).map((listed) => listed.id));

      const built = checkOf(answer.check, { ...input, proposedBy, existing });
      if (built.ok) {
        const file = await writeProposal(projectDir, built.proposal);
        existing.add(built.proposal.id);
        writtenCount += 1;
        check = {
          id: built.proposal.id,
          file,
          needsMapEntry: [...built.proposal.needs_map_entry],
        };
      } else {
        dropped.push({ what: "check", why: built.why });
      }

      // A journey is judged on its own: it is written only for a page no approved journey reaches.
      const draft = answer.journey;
      const steps: unknown =
        typeof draft === "object" && draft !== null && "steps" in draft ? draft.steps : undefined;
      const page = target.page;
      const reached =
        page !== null &&
        view.journeys.some((item) => item.steps.some((step) => step.page === page));
      if (page !== null && !reached && Array.isArray(steps) && steps.length > 0) {
        const outcome = journeyProposal(draft, { view, proposedBy, existingProposalIds: existing });
        if (outcome.ok) {
          const file = await writeProposal(projectDir, outcome.proposal);
          writtenCount += 1;
          journey = {
            id: outcome.proposal.id,
            file,
            needsMapEntry: [...outcome.proposal.needs_map_entry],
          };
        } else {
          dropped.push({ what: "journey", why: outcome.why });
        }
      }
    }
  }

  const droppedCounts: Record<string, number> = {};
  for (const item of dropped) {
    droppedCounts[item.why] = (droppedCounts[item.why] ?? 0) + 1;
  }
  const analysis: AnalysisFile = {
    version: "1.0",
    layerVersion: input.layerVersion,
    askedAt: new Date(start).toISOString(),
    model: modelOf(settings),
    sent: { calls: 1, bytes: Buffer.byteLength(joined, "utf8"), items: request.counts },
    answerUnusable: answer === null,
    proposals: { written: writtenCount, dropped: droppedCounts },
    instructionsSha256: regressInstructionsSha256(),
    command: "regress",
    ...(notCoverable === null ? {} : { notCoverable }),
  };
  await writeAnalysisFile(projectDir, analysis);

  return {
    kind: "done",
    model: modelOf(settings),
    counts: request.counts,
    check,
    journey,
    notCoverable,
    dropped,
    failure,
    exit: answer === null ? 3 : 0,
  };
}

type CheckOutcome =
  | { readonly ok: true; readonly proposal: ProposalFile }
  | { readonly ok: false; readonly why: RegressDropReason };

/**
 * Builds the check proposal from a draft, in the order of the contract: the first failing rule is the drop reason. The rule is
 * checked by the loader the run uses; nothing is written here.
 */
function checkOf(
  draft: Record<string, unknown>,
  ctx: RegressInput & { readonly proposedBy: ProposedBy; readonly existing: ReadonlySet<string> },
): CheckOutcome {
  const { view, defined, constants, target, proposedBy, existing } = ctx;
  const today = ctx.today ?? defaultToday;

  const id = draft.id;
  if (typeof id !== "string" || !CHECK_ID.test(id)) return { ok: false, why: "bad_id" };
  const ruleId = `regress.${id}`;
  if (existing.has(id) || view.rules.some((rule) => rule.id === ruleId)) {
    return { ok: false, why: "already_exists" };
  }

  const element = draft.element;
  const definition = typeof element === "string" ? defined.get(element) : undefined;
  if (typeof element !== "string" || definition === undefined)
    return { ok: false, why: "bad_element" };
  const measure = draft.measure;
  const readings: readonly string[] = READINGS[definition.type];
  if (typeof measure !== "string" || !readings.includes(measure)) {
    return { ok: false, why: "bad_measure" };
  }

  const kind = draft.expect_kind;
  const value = draft.expect_value;
  if (
    typeof kind !== "string" ||
    !EXPECT_KINDS.includes(kind) ||
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    Math.abs(value) > MAX_ABS_VALUE
  ) {
    return { ok: false, why: "bad_expect" };
  }

  const titleEn = textOf(draft.title_en);
  const titleAr = textOf(draft.title_ar);
  const reason = textOf(draft.reason);
  if (titleEn === "" || titleAr === "" || reason === "") return { ok: false, why: "bad_text" };

  const fields: Record<string, unknown> = {
    id: ruleId,
    title: { ar: titleAr, en: titleEn },
    needs: [element],
    measure: { element, as: measure },
    expect: { [kind]: value },
    severity: draft.severity,
    applies_to: { platforms: [view.platform] },
    regression: { from: target.from, bug_present: true, on: today() },
  };
  try {
    checkRuleBody(fields, proposedBy, defined, constants);
  } catch {
    return { ok: false, why: "invalid_rule" };
  }

  return {
    ok: true,
    proposal: {
      kind: "check",
      id,
      proposed_by: proposedBy,
      reason,
      needs_map_entry: view.elements.some((item) => item.id === element)
        ? []
        : [`elements.${element}`],
      payload: fields,
    },
  };
}

/** The answer's shape the code needs, or null when it is not one. */
function answerOf(json: unknown): CheckAnswer | NotCoverableAnswer | null {
  if (typeof json !== "object" || json === null || Array.isArray(json)) return null;
  const coverable: unknown = "coverable" in json ? json.coverable : undefined;
  if (typeof coverable !== "boolean") return null;
  if (!coverable) {
    const missing: unknown = "missing_measurement" in json ? json.missing_measurement : undefined;
    return typeof missing === "string" ? { coverable: false, missing } : null;
  }
  const check = checkDraftOf(json);
  if (check === null) return null;
  const journey: unknown = "journey" in json ? json.journey : undefined;
  return { coverable: true, check, journey };
}

/** The note cleaner's text of a value, or the empty string when it is not text. */
function textOf(value: unknown): string {
  return typeof value === "string" ? cleanNote(value, "other") : "";
}

function cleanOr(value: string, fallback: string): string {
  const cleaned = cleanNote(value, "other");
  return cleaned === "" ? fallback : cleaned;
}

function itemsOr(items: readonly string[]): string[] {
  return items.length === 0 ? [EMPTY] : [...items];
}

function modelOf(settings: AiSettings): ModelSummary {
  return {
    name: settings.model,
    interface: asHttpInterface(settings.interface),
    where: settings.where,
    host: hostOf(settings.baseUrl),
  };
}

function sha256Hex(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function defaultToday(): string {
  return new Date().toISOString().slice(0, 10);
}
