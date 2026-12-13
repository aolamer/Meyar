import { stringify } from "yaml";
import { z } from "zod";
import { BUILT_IN_IDENTIFYING, isIdentifying } from "./identifying.js";
import { GA4_DOCUMENTED_NAMES } from "./parsers/ga4.js";
import { STEP_KINDS, type StepKind, type TrackingPlanSchema } from "./plan.js";

/**
 * `meyar tracking propose` (spec 008, data-model "Proposed plan"): the tracking events a run or an
 * exploration recorded, turned into a plan the developer edits and approves. Only parameter names
 * come through, each as `present`; a value never enters the proposal, and an identifying name is
 * left out entirely.
 */

/** A page and a platform name, as the plan schema states them. */
const PAGE = /^[a-z][a-z0-9_]*$/u;
const NAME = /^[a-z][a-z0-9_]*$/u;
/** The schema's limits, repeated here because plan.ts does not export them. */
const MAX_PARAMS_PER_EVENT = 30;
const MAX_NAME_LENGTH = 100;

/**
 * What `tracking-seen.json` holds (written by the explorer, T038): per step, the page the step
 * landed on (or null), its step kind, and the tracking events seen in it. Names only, no values.
 */
export const TrackingSeenFileSchema = z.object({
  steps: z.array(
    z.object({
      scenario: z.string(),
      step: z.number().int().nonnegative(),
      page: z.string().nullable(),
      kind: z.string(),
      events: z.array(
        z.object({
          platform: z.string(),
          endpoint: z.string(),
          name: z.string(),
          paramNames: z.array(z.string()),
          identifying: z.array(z.string()),
        }),
      ),
    }),
  ),
});
export type TrackingSeenFile = z.infer<typeof TrackingSeenFileSchema>;

/**
 * The parts of signals.json this module reads. Zod drops every key not named here, so a parameter
 * value that signals.json holds is never copied out of the parsed object. `params` is read for its
 * names only.
 */
const SignalsInputSchema = z.object({
  steps: z.array(
    z.object({
      scenario: z.string(),
      step: z.number().int().nonnegative(),
      tracking: z.array(
        z.object({
          platform: z.string(),
          endpoint: z.string(),
          name: z.string(),
          params: z.record(z.string(), z.unknown()),
          identifying: z.array(z.string()),
          otherNames: z.array(z.string()),
        }),
      ),
    }),
  ),
});

/** The parts of report.json this module reads: each step's verb, and its page when the report names one. */
const ReportInputSchema = z.object({
  steps: z.array(
    z.object({
      scenario: z.string(),
      index: z.number().int().nonnegative(),
      verb: z.string(),
      page: z.string().nullable().optional(),
    }),
  ),
});

/**
 * Turns signals.json and report.json into the seen shape. A step's page is the report's `page` when
 * it has one, else null, and its kind is the step's verb. A signals step with no report step is
 * left out, since its page and kind are unknown. Throws when either file has the wrong shape.
 */
export function seenFromSignals(signals: unknown, report: unknown): TrackingSeenFile {
  const signalsData = SignalsInputSchema.parse(signals);
  const reportData = ReportInputSchema.parse(report);
  const stepOf = new Map<string, { verb: string; page: string | null }>();
  for (const step of reportData.steps) {
    stepOf.set(`${step.scenario}\u0000${step.index}`, {
      verb: step.verb,
      page: step.page ?? null,
    });
  }
  const steps: TrackingSeenFile["steps"][number][] = [];
  for (const step of signalsData.steps) {
    const known = stepOf.get(`${step.scenario}\u0000${step.step}`);
    if (known === undefined) continue;
    steps.push({
      scenario: step.scenario,
      step: step.step,
      page: known.page,
      kind: known.verb,
      events: step.tracking.map((event) => ({
        platform: event.platform,
        endpoint: event.endpoint,
        name: event.name,
        paramNames: [...Object.keys(event.params), ...event.otherNames],
        identifying: event.identifying,
      })),
    });
  }
  return { steps };
}

/** The plan file's shape, as the schema reads it. */
export type ProposedPlan = z.infer<typeof TrackingPlanSchema>;

type On = { page: string } | { step: StepKind };

/** The `on` of a step: its page when it has a usable one, else its step kind; null when neither fits the plan. */
function onOf(step: TrackingSeenFile["steps"][number]): On | null {
  if (step.page !== null && PAGE.test(step.page)) return { page: step.page };
  if ((STEP_KINDS as readonly string[]).includes(step.kind)) {
    return { step: step.kind as StepKind };
  }
  return null;
}

function onKey(on: On): string {
  return "page" in on ? `page:${on.page}` : `step:${on.step}`;
}

/** A lower-case hyphenated id that starts with a letter, from the platform and the name. */
function slug(text: string): string {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
  const id = /^[a-z]/u.test(words) ? words : `event-${words}`;
  return id.replace(/-+$/u, "");
}

interface Group {
  readonly platform: string;
  readonly endpoint: string;
  readonly name: string;
  readonly on: On;
  readonly names: Set<string>;
}

/**
 * The plan a seen file proposes, pure: one planned event per distinct (platform, endpoint, name,
 * `on`), its parameters the non-identifying names seen, each `present`. Events come in a stable
 * order and their ids are made unique in that order, so a second call gives the same plan.
 */
export function proposePlan(seen: TrackingSeenFile): ProposedPlan {
  const groups = new Map<string, Group>();
  for (const step of seen.steps) {
    const on = onOf(step);
    if (on === null) continue;
    for (const event of step.events) {
      if (!NAME.test(event.platform)) continue;
      if (event.name.length === 0 || event.name.length > MAX_NAME_LENGTH) continue;
      const key = JSON.stringify([event.platform, event.endpoint, event.name, onKey(on)]);
      const group = groups.get(key) ?? {
        platform: event.platform,
        endpoint: event.endpoint,
        name: event.name,
        on,
        names: new Set<string>(),
      };
      const identifying = [...event.identifying, ...BUILT_IN_IDENTIFYING];
      for (const name of event.paramNames) {
        if (name.length === 0 || name.length > MAX_NAME_LENGTH) continue;
        // A GA4 signals file written before the parser's documented names still holds short names (FR-048).
        const documented =
          event.platform === "ga4" ? (GA4_DOCUMENTED_NAMES.get(name) ?? name) : name;
        if (isIdentifying(name, identifying) || isIdentifying(documented, identifying)) continue;
        group.names.add(documented);
      }
      groups.set(key, group);
    }
  }

  const ordered = [...groups.values()].sort(
    (a, b) =>
      compare(a.platform, b.platform) ||
      compare(a.name, b.name) ||
      compare(onKey(a.on), onKey(b.on)) ||
      compare(a.endpoint, b.endpoint),
  );
  const used = new Set<string>();
  const events = ordered.map((group): ProposedPlan["events"][number] => {
    const base = slug(`${group.platform}-${group.name}`);
    let id = base;
    for (let suffix = 2; used.has(id); suffix += 1) id = `${base}-${suffix}`;
    used.add(id);
    const params: Record<string, "present"> = Object.create(null);
    for (const name of [...group.names].sort(compare).slice(0, MAX_PARAMS_PER_EVENT)) {
      params[name] = "present";
    }
    const event: ProposedPlan["events"][number] = {
      id,
      platform: group.platform,
      name: group.name,
      on: group.on,
    };
    if (Object.keys(params).length > 0) event.params = params;
    return event;
  });
  return { version: 1, events };
}

function compare(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** The header of a proposal: what it is, and that the developer edits and approves it. */
const PROPOSAL_HEADER = [
  "# Proposed by `meyar tracking propose` from the tracking events one run or exploration recorded.",
  "# This is a proposal for you to edit and approve, not a plan yet: check each event, then save",
  "# the approved plan as meyar.tracking.yaml. Only parameter names are here, each marked present;",
  "# no value from the store is written.",
  "",
].join("\n");

/** The proposal as YAML text: the header, then the plan. */
export function proposalYaml(plan: ProposedPlan): string {
  // A shared `on` is written out in full on each event: the developer edits this file by hand, and an anchor (`&a1`,
  // `*a1`) would hide the page an event is on.
  return `${PROPOSAL_HEADER}${stringify(plan, { aliasDuplicateObjects: false })}`;
}
