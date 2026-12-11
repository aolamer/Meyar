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
  /** Set when the earlier run was another platform: nothing is compared and `entries` is empty. */
  readonly notCompared?: true;
}

/** The part of an earlier report the comparison reads. A report from another major version is refused. */
const PreviousSchema = z.object({
  reportVersion: z.string().regex(/^1\.\d+$/u, { message: "a report of format 1.x" }),
  generatedAt: z.string().min(1).max(64),
  /** Absent on a web report, which counts as "web". */
  platform: z.string().min(1).max(32).optional(),
  score: z.number().min(0).max(100).nullable(),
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

/** Reads a report.json written by an earlier run. */
export function parsePreviousReport(file: string, text: string): PreviousReport {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new FileError({ file, line: 0, message: "The earlier report is not valid JSON" });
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

/** What changed between the previous run and this one, rule by rule. */
export function diffReports(previous: PreviousReport, current: RunReport): ReportDiff {
  // A run is compared only with an earlier run of the same platform (FR-052).
  if ((previous.platform ?? "web") !== platformOf(current)) {
    return {
      previous: {
        generatedAt: previous.generatedAt,
        score: previous.score,
        packVersion: previous.pack.version,
      },
      score: current.score,
      scoreChange: null,
      entries: [],
      notCompared: true,
    };
  }
  const before = new Map(previous.results.map((result) => [result.ruleId, result]));
  const entries: DiffEntry[] = [];
  for (const result of current.results) {
    const earlier = before.get(result.ruleId);
    if (earlier === undefined) {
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
    scoreChange:
      previous.score === null || current.score === null ? null : current.score - previous.score,
    entries,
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
