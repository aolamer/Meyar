import type { MapCall } from "../map/schema.js";
import type { Measure } from "../measure.js";
import type { Observation } from "../run/types.js";
import { isFailed, type StoreCall, type VisitRecord } from "./recorder.js";

/**
 * The observations key of the signal elements. They sit on no page: a count over the whole run is
 * one reading, whatever page the journeys reached.
 */
export const SIGNALS_PAGE = "(signals)";

/** At most this many failed calls are listed as evidence (T021). */
export const MAX_FAILED_EVIDENCE = 20;

/** A signal element of the pack, as the run reads it. */
export interface SignalElement {
  readonly id: string;
  readonly signal: "failed_calls" | "console_errors";
}

/** One failed call as evidence. The pattern is the store's own path, so it goes to signals.json only. */
export interface FailedCallEvidence {
  readonly scenario: string;
  readonly step: number;
  readonly method: string;
  readonly pattern: string;
  readonly status: number | null;
}

/**
 * The run-wide sums for the pack's signal elements. With no visit at all there is nothing to count,
 * so no observation is made and the rule is "could not test" with `page_not_reached`.
 */
export function signalObservations(
  visits: readonly VisitRecord[],
  elements: readonly SignalElement[],
): Map<string, Observation> {
  const observations = new Map<string, Observation>();
  if (visits.length === 0) return observations;
  let failed = 0;
  let consoleErrors = 0;
  for (const visit of visits) {
    failed += visit.calls.filter(isFailed).length;
    consoleErrors += visit.consoleErrors;
  }
  for (const element of elements) {
    const value = element.signal === "failed_calls" ? failed : consoleErrors;
    observations.set(element.id, {
      state: "found",
      value,
      readings: { [element.signal]: value },
    });
  }
  return observations;
}

/** Whether a kept call is the named call: the same method, and the same path or one under a final `*`. */
export function matchesCall(
  call: Pick<StoreCall, "method" | "pattern">,
  named: { readonly method: string; readonly path: string },
): boolean {
  if (call.method.toUpperCase() !== named.method.toUpperCase()) return false;
  const path = call.pattern.split("?")[0] ?? "";
  return named.path.endsWith("*") ? path.startsWith(named.path.slice(0, -1)) : path === named.path;
}

/**
 * The readings of each named call, by the page the map gives it. The visits to that page are read in
 * order and the first matching call supplies the readings. A page never reached gives no
 * observation; a page reached with no matching call reads `made: 0` and nothing else, so a rule on
 * its status is "could not test" with `unreadable_value` (contracts/map-calls.md).
 */
export function callObservations(
  visits: readonly VisitRecord[],
  calls: Readonly<Record<string, MapCall>>,
): Map<string, Map<string, Observation>> {
  const byPage = new Map<string, Map<string, Observation>>();
  for (const [id, named] of Object.entries(calls)) {
    const onPage = visits.filter((visit) => visit.page === named.page);
    if (onPage.length === 0) continue;
    const call = onPage.flatMap((visit) => visit.calls).find((c) => matchesCall(c, named));
    const readings: Partial<Record<Measure, number>> = { made: call === undefined ? 0 : 1 };
    if (call !== undefined) {
      if (call.status !== null) readings.status = call.status;
      if (call.answerMs !== null) readings.answer_ms = call.answerMs;
      if (named.shape !== undefined && call.shape !== undefined) {
        readings.shape_errors = call.shape.errors;
      }
    }
    const seen = byPage.get(named.page) ?? new Map<string, Observation>();
    seen.set(id, { state: "found", value: null, readings });
    byPage.set(named.page, seen);
  }
  return byPage;
}

/** The first failed calls of the run, in the order they were made, for signals.json. */
export function failedCallEvidence(visits: readonly VisitRecord[]): FailedCallEvidence[] {
  const evidence: FailedCallEvidence[] = [];
  for (const visit of visits) {
    for (const call of visit.calls) {
      if (!isFailed(call)) continue;
      if (evidence.length >= MAX_FAILED_EVIDENCE) return evidence;
      evidence.push({
        scenario: visit.scenario,
        step: visit.step,
        method: call.method,
        pattern: call.pattern,
        status: call.status,
      });
    }
  }
  return evidence;
}
