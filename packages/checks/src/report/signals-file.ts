import path from "node:path";
import { NOT_KEPT } from "../signals/identifying.js";
import type { StoreTextFinding } from "../signals/judge.js";
import { isFailed, type StoreCall, type VisitRecord } from "../signals/recorder.js";
import type { ParamValue, TrackingEvent } from "../signals/types.js";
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

/**
 * The ordinary product fields whose values signals.json keeps: GA4's `items`, TikTok's and Firebase's
 * (the same names) and Meta's `contents` (id, content_* and the rest). `coupon` and `search_term` are
 * deliberately not here: a search word is the shopper's, and a coupon can be a person's (T076).
 */
const KEPT_PRODUCT_FIELDS: ReadonlySet<string> = new Set([
  "item_id",
  "item_name",
  "item_brand",
  "item_category",
  "item_category2",
  "item_category3",
  "item_category4",
  "item_category5",
  "item_variant",
  "item_list_id",
  "item_list_name",
  "price",
  "quantity",
  "index",
  "discount",
  "currency",
  "affiliation",
  "location_id",
  "promotion_id",
  "promotion_name",
  "creative_name",
  "creative_slot",
  "id",
  "content_id",
  "content_name",
  "content_type",
  "content_category",
  "brand",
  "item_price",
]);

/** One product as signals.json writes it: its ordinary fields as they are, every other with NOT_KEPT. */
function productForFile(product: Readonly<Record<string, ParamValue>>): Record<string, ParamValue> {
  return Object.fromEntries(
    Object.entries(product).map(([field, value]) => [
      field,
      KEPT_PRODUCT_FIELDS.has(field) ? value : NOT_KEPT,
    ]),
  );
}

/**
 * The parameters that hold a shopper's own words: a coupon code and a search word, as GA4, Firebase, Meta and TikTok name
 * them. A plan may ask that one is there, so the judge reads it, but no file of a run holds its value (FR-073).
 */
const SHOPPER_TEXT: ReadonlySet<string> = new Set([
  "coupon",
  "search_term",
  "search_string",
  "query",
]);

/** Whether a parameter, by its name or as the field of a product (`items.coupon`), holds a shopper's own words. */
function isShopperText(name: string): boolean {
  return SHOPPER_TEXT.has(name.slice(name.lastIndexOf(".") + 1));
}

/** A failed text value as the files write it: a shopper's own words are there by name only. */
function findingForFile(finding: StoreTextFinding): StoreTextFinding {
  const { ruleId, param } = finding;
  if (!isShopperText(param.name)) return finding;
  const expected = param.expected === null ? null : NOT_KEPT;
  return { ruleId, param: { name: param.name, sent: NOT_KEPT, expected } };
}

/** A tracking event's parameters as signals.json writes them: product lists and a shopper's own words change. */
function paramsForFile(params: TrackingEvent["params"]): TrackingEvent["params"] {
  return Object.fromEntries(
    Object.entries(params).map(([name, value]) => [
      name,
      Array.isArray(value)
        ? (value as readonly Readonly<Record<string, ParamValue>>[]).map(productForFile)
        : isShopperText(name) && value !== ""
          ? NOT_KEPT
          : value,
    ]),
  );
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
        params: paramsForFile(event.params),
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
  return { notice: SIGNALS_NOTICE, steps, results: storeText.map(findingForFile) };
}

/** Writes signals.json into the report folder. Its notice is its first key. */
export async function writeSignalsFile(dir: string, file: SignalsFile): Promise<string> {
  const target = path.join(dir, SIGNALS_JSON_FILE);
  await writeFileAtomic(target, `${JSON.stringify(file, null, 2)}\n`);
  return target;
}
