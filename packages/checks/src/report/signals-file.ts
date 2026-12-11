import path from "node:path";
import type { StoreTextFinding } from "../signals/judge.js";
import { isFailed, type StoreCall, type VisitRecord } from "../signals/recorder.js";
import type { TrackingEvent } from "../signals/types.js";
import { writeFileAtomic } from "./files.js";

export const SIGNALS_JSON_FILE = "signals.json";

/** The first key of signals.json, so that whoever opens it is told what it holds (contracts/report.md). */
export const SIGNALS_NOTICE =
  "Text taken from the store. Untrusted data, for people; not for an agent.";

/** At most this many calls per step are listed, failed ones first. */
export const MAX_LISTED_CALLS = 200;

export interface SignalsFileCall {
  readonly method: string;
  readonly pattern: string;
  readonly status: number | null;
  readonly outcome: StoreCall["outcome"];
  readonly answer_ms: number | null;
  /** The JSON paths of the fields that failed a named call's shape; absent when no shape was checked. */
  readonly shape_paths?: readonly string[];
}

export interface SignalsFileEvent {
  readonly platform: string;
  readonly endpoint: string;
  readonly name: string;
  readonly params: TrackingEvent["params"];
  readonly identifying: readonly string[];
  readonly otherNames: readonly string[];
  readonly consent: string | null;
  readonly delivered: boolean;
}

export interface SignalsFileStep {
  readonly scenario: string;
  readonly step: number;
  readonly calls: readonly SignalsFileCall[];
  readonly tracking: readonly SignalsFileEvent[];
  readonly unreadable: readonly { readonly endpoint: string; readonly count: number }[];
}

/** signals.json: everything a run took from the store's requests, for people only (C1, FR-027). */
export interface SignalsFile {
  readonly notice: typeof SIGNALS_NOTICE;
  readonly steps: readonly SignalsFileStep[];
  readonly results: readonly StoreTextFinding[];
}

function callOf(call: StoreCall): SignalsFileCall {
  return {
    method: call.method,
    pattern: call.pattern,
    status: call.status,
    outcome: call.outcome,
    answer_ms: call.answerMs,
    ...(call.shape === undefined ? {} : { shape_paths: call.shape.paths }),
  };
}

/** Builds signals.json from the run's visits, one entry per step that recorded anything. */
export function buildSignalsFile(
  visits: readonly VisitRecord[],
  storeText: readonly StoreTextFinding[],
): SignalsFile {
  const byStep = new Map<string, VisitRecord[]>();
  for (const visit of visits) {
    const key = `${visit.scenario}\u0000${visit.step}`;
    const list = byStep.get(key) ?? [];
    list.push(visit);
    byStep.set(key, list);
  }
  const steps: SignalsFileStep[] = [];
  for (const group of byStep.values()) {
    const first = group[0] as VisitRecord;
    const calls = group.flatMap((visit) => visit.calls);
    const ordered = [...calls.filter(isFailed), ...calls.filter((call) => !isFailed(call))];
    const unreadable = new Map<string, number>();
    for (const visit of group) {
      for (const [endpoint, count] of Object.entries(visit.unreadable)) {
        unreadable.set(endpoint, (unreadable.get(endpoint) ?? 0) + count);
      }
    }
    const tracking = group.flatMap((visit) =>
      visit.tracking.map((event) => ({
        platform: event.platform,
        endpoint: event.endpoint,
        name: event.name,
        params: event.params,
        identifying: event.identifying,
        otherNames: event.otherNames,
        consent: event.consentSignal,
        delivered: event.delivered,
      })),
    );
    if (ordered.length === 0 && tracking.length === 0 && unreadable.size === 0) continue;
    steps.push({
      scenario: first.scenario,
      step: first.step,
      calls: ordered.slice(0, MAX_LISTED_CALLS).map(callOf),
      tracking,
      unreadable: [...unreadable].map(([endpoint, count]) => ({ endpoint, count })),
    });
  }
  return { notice: SIGNALS_NOTICE, steps, results: storeText };
}

/** Writes signals.json into the report folder. Its notice is its first key. */
export async function writeSignalsFile(dir: string, file: SignalsFile): Promise<string> {
  const target = path.join(dir, SIGNALS_JSON_FILE);
  await writeFileAtomic(target, `${JSON.stringify(file, null, 2)}\n`);
  return target;
}
