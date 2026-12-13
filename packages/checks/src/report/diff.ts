import { z } from "zod";
import { FileError } from "../files.js";
import { platformOf, RESULT_STATUSES, type ResultStatus, type RunReport } from "../run/types.js";

export type Change = "fixed" | "regressed" | "changed" | "new" | "removed";

export interface DiffEntry {
  readonly ruleId: string;
  readonly title: { readonly ar: string; readonly en: string };
  readonly change: Change;
  readonly from: ResultStatus | null;
  readonly to: ResultStatus | null;
}

export interface ReportDiff {
  readonly previous: {
    readonly generatedAt: string;
    readonly score: number | null;
    readonly packVersion: string;
  };
  readonly score: number | null;
  /** Current score minus the previous one, when both runs had one. */
  readonly scoreChange: number | null;
  /** Only the rules whose result changed, were added or were removed. */
  readonly entries: readonly DiffEntry[];
  /**
   * Rules decided in one of the two runs only, when one of them checked part of the pack (FR-015).
   * Counted, never named as fixed, new or gone; 0 when both runs checked everything.
   */
  readonly notComparedCount: number;
  /** Set when nothing is compared: `entries` is empty. Why: another platform, another order side, or a person's order. */
  readonly notCompared?: true;
  readonly notComparedWhy?: "platform" | "orders" | "person";
}

/** The part of an earlier report the comparison reads. A report from another major version is refused. */
const PreviousSchema = z.object({
  reportVersion: z.string().regex(/^1\.\d+$/u, { message: "a report of format 1.x" }),
  generatedAt: z.string().min(1).max(64),
  /** Absent on a web report, which counts as "web". */
  platform: z.string().min(1).max(32).optional(),
  score: z.number().min(0).max(100).nullable(),
  /** Absent on a report that checked everything; a part compares only the rules both runs decided. */
  choice: z.object({ kind: z.enum(["all", "part"]) }).optional(),
  /** Absent on a report with no order test; read for the side (sandbox, live or none) and for a person's order (FR-085). */
  orders: z
    .array(z.object({ where: z.enum(["sandbox", "live"]), by: z.enum(["meyar", "person"]) }))
    .max(200)
    .optional(),
  pack: z.object({ version: z.string().max(64) }),
  results: z
    .array(
      z.object({
        ruleId: z.string().min(1).max(200),
        title: z.object({ ar: z.string().max(300), en: z.string().max(300) }),
        status: z.enum(RESULT_STATUSES),
        measured: z.object({ value: z.number().nullable() }).nullable(),
      }),
    )
    .max(2000),
});

export type PreviousReport = z.infer<typeof PreviousSchema>;

/**
 * The side of a report's orders: "none" with no order test, else the stores its orders were placed on. Results on
 * different sides are never compared (FR-085).
 */
export function orderSide(orders: readonly { readonly where: string }[] | undefined): string {
  if (orders === undefined || orders.length === 0) return "none";
  return [...new Set(orders.map((order) => order.where))].sort().join("+");
}

/** Reads a report.json written by an earlier run. */
export function parsePreviousReport(file: string, text: string): PreviousReport {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new FileError({ file, line: 0, message: "The earlier report is not valid JSON" });
  }
  // A watched journey (spec 010, US8) is never compared with a run: refused by name.
  if (typeof data === "object" && data !== null && "kind" in data && data.kind === "watched") {
    throw new FileError({
      file,
      line: 0,
      message:
        "The earlier report is a watched journey: a watched journey is never compared with a run",
    });
  }
  const parsed = PreviousSchema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new FileError({
      file,
      line: 0,
      message:
        `The earlier report is not a Meyar report of this format: ${issue?.path.join(".") ?? ""} ${issue?.message ?? ""}`.trim(),
    });
  }
  return parsed.data;
}

const BAD: ReadonlySet<ResultStatus> = new Set(["could_not_test", "map_stale"]);

function changeOf(from: ResultStatus, to: ResultStatus): Change {
  if (from === "fail" && to === "pass") return "fixed";
  if (to === "fail") return "regressed";
  if (from === "pass" && BAD.has(to)) return "regressed";
  return "changed";
}

/** Why the two runs are not compared at all, or null when they are: another platform, another order side, a person's order. */
function notComparedWhy(
  previous: PreviousReport,
  current: RunReport,
): ReportDiff["notComparedWhy"] | null {
  if ((previous.platform ?? "web") !== platformOf(current)) return "platform";
  const currentOrders = current.orders;
  if (currentOrders?.some((order) => order.by === "person") === true) return "person";
  if (previous.orders?.some((order) => order.by === "person") === true) return "person";
  if (orderSide(previous.orders) !== orderSide(currentOrders)) return "orders";
  return null;
}

/** What changed between the previous run and this one, rule by rule. */
export function diffReports(previous: PreviousReport, current: RunReport): ReportDiff {
  const why = notComparedWhy(previous, current);
  // A run is compared only with an earlier run of the same platform (FR-052), on the same order side (FR-085),
  // and never with a person's order: its word is not a result (spec 010, FR-085).
  if (why !== null) {
    return {
      previous: {
        generatedAt: previous.generatedAt,
        score: previous.score,
        packVersion: previous.pack.version,
      },
      score: current.score,
      scoreChange: null,
      entries: [],
      notComparedCount: 0,
      notCompared: true,
      notComparedWhy: why,
    };
  }
  const before = new Map(previous.results.map((result) => [result.ruleId, result]));
  const entries: DiffEntry[] = [];
  // When either run checked part of the pack, a rule in one run only has nothing to compare (FR-015).
  const partial = previous.choice?.kind === "part" || current.choice?.kind === "part";
  let notComparedCount = 0;
  for (const result of current.results) {
    const earlier = before.get(result.ruleId);
    if (earlier === undefined) {
      if (partial) {
        notComparedCount += 1;
        continue;
      }
      entries.push({
        ruleId: result.ruleId,
        title: result.title,
        change: "new",
        from: null,
        to: result.status,
      });
      continue;
    }
    before.delete(result.ruleId);
    if (earlier.status !== result.status) {
      entries.push({
        ruleId: result.ruleId,
        title: result.title,
        change: changeOf(earlier.status, result.status),
        from: earlier.status,
        to: result.status,
      });
    } else if (
      result.status === "fail" &&
      earlier.measured?.value !== undefined &&
      result.measured?.value !== undefined &&
      earlier.measured.value !== result.measured.value
    ) {
      entries.push({
        ruleId: result.ruleId,
        title: result.title,
        change: "changed",
        from: "fail",
        to: "fail",
      });
    }
  }
  for (const gone of before.values()) {
    if (partial) {
      notComparedCount += 1;
      continue;
    }
    entries.push({
      ruleId: gone.ruleId,
      title: gone.title,
      change: "removed",
      from: gone.status,
      to: null,
    });
  }
  return {
    previous: {
      generatedAt: previous.generatedAt,
      score: previous.score,
      packVersion: previous.pack.version,
    },
    score: current.score,
    // A score over different sets of rules is not a change, so a part run has none (FR-015).
    scoreChange:
      partial || previous.score === null || current.score === null
        ? null
        : current.score - previous.score,
    entries,
    notComparedCount,
  };
}

/** A planned tracking event's result has this rule id prefix (spec 008, contracts/report.md). */
const TRACKING_PREFIX = "tracking.";

export interface GroupedDiff {
  /** The rules of the pack: every entry that is not a tracking event. */
  readonly rules: readonly DiffEntry[];
  /** The tracking events whose result changed, were added or were removed. */
  readonly tracking: readonly DiffEntry[];
}

/** Splits the entries into the pack's rules and the tracking events, keeping each one's order. */
export function groupDiffEntries(entries: readonly DiffEntry[]): GroupedDiff {
  const rules: DiffEntry[] = [];
  const tracking: DiffEntry[] = [];
  for (const entry of entries) {
    (entry.ruleId.startsWith(TRACKING_PREFIX) ? tracking : rules).push(entry);
  }
  return { rules, tracking };
}
