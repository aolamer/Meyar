import type { ElementCheck } from "../map/check.js";
import { androidRows, androidWarnings, backendLine, plainText } from "../report/android.js";
import type { ReportDiff } from "../report/diff.js";
import {
  ANDROID_TEXT,
  describeResult,
  NOT_LEGAL_ADVICE,
  PERSONA_LABEL,
  personaText,
  profileText,
  REASON_TEXT,
} from "../report/text.js";
import { isAndroidReport, type ResultStatus, type RunReport } from "../run/types.js";

const LABEL: Record<ResultStatus, string> = {
  pass: "PASS",
  fail: "FAIL",
  not_applicable: "N/A",
  could_not_test: "COULD NOT TEST",
  map_stale: "MAP STALE",
};

/** The Android header in English, as the web summary is: platform, app, emulator, then the backend. */
function androidHead(report: RunReport): string[] {
  const [platform, app, ...environment] = androidRows(report);
  return [
    `${platform?.label.en}: ${platform?.value.en}`,
    `${app?.label.en}: ${app?.value.en}`,
    environment.map((row) => `${row.label.en}: ${row.value.en}`).join(" · "),
  ];
}

/** Plain text for a terminal. It holds rule wording, fixed reasons and numbers, never store text. */
export function formatReport(report: RunReport, diff: ReportDiff | null = null): string {
  const android = isAndroidReport(report);
  const lines = [
    ...(android ? androidHead(report) : []),
    `Meyar ${report.tool.version} · pack ${report.pack.id} ${report.pack.version} · profile ${profileText(report.profile)}`,
    ...(report.persona === undefined
      ? []
      : [`${PERSONA_LABEL.en} ${personaText(report.persona).en}`]),
    `Store ${report.store}`,
  ];
  if (android) {
    lines.push(
      backendLine(report).en,
      ...(report.backend?.signedIn === true ? [ANDROID_TEXT.signedIn.en] : []),
      ...androidWarnings(report).map((warning) => warning.en),
    );
  }
  lines.push("");
  for (const result of report.results) {
    const label = LABEL[result.status];
    const severity =
      result.status === "pass" || result.status === "not_applicable" ? "" : ` [${result.severity}]`;
    lines.push(`${label.padEnd(15)} ${result.ruleId}${severity}  ${result.title.en}`);
    for (const detail of describeResult(result, report.pack.currency, "en"))
      lines.push(`${"".padEnd(16)}${detail}`);
  }
  const { counts } = report;
  lines.push(
    "",
    `${counts.pass} passed, ${counts.fail} failed, ${counts.not_applicable} not applicable, ` +
      `${counts.could_not_test} could not test, ${counts.map_stale} map stale` +
      `${report.score === null ? "" : ` · score ${report.score}`}`,
  );
  if (report.timedOut) lines.push("The time cap ended the run early.");
  if (report.blockedNavigations.length > 0) {
    lines.push(`${report.blockedNavigations.length} navigation(s) outside the store were refused.`);
  }
  if (counts.map_stale > 0)
    lines.push("The store map is stale for some rules: repair the map and run again.");
  if (android && report.leftApp !== undefined && report.leftApp.length > 0) {
    lines.push(
      "",
      `${ANDROID_TEXT.leftAppTitle.en}:`,
      ...report.leftApp.map(
        (left) => `  ${plainText(left.scenario)} · step ${left.step} · ${plainText(left.package)}`,
      ),
      ANDROID_TEXT.leftAppSentence.en,
    );
  }
  if (diff !== null) lines.push(...diffLines(diff));
  lines.push(NOT_LEGAL_ADVICE.en);
  return `${lines.join("\n")}\n`;
}

const CHECK_LABEL = {
  ok: "ok",
  stale: "STALE",
  absent: "absent",
  not_reached: "not reached",
} as const;

/** One line per mapped element; the photo shows the element outlined. Numbers and ids only. */
export function formatMapCheck(checks: readonly ElementCheck[], currency: string): string {
  const lines = checks.map((check) => {
    const detail =
      check.status === "ok"
        ? [
            check.value === null ? null : `reads ${check.value.toFixed(2)} ${currency}`,
            check.screenshot,
          ]
        : [
            check.why === null
              ? null
              : (REASON_TEXT[check.why as keyof typeof REASON_TEXT]?.en ?? check.why),
          ];
    return `${CHECK_LABEL[check.status].padEnd(12)} ${check.element.padEnd(24)} page ${check.page.padEnd(10)} ${detail.filter((part) => part !== null).join(" · ")}`.trimEnd();
  });
  const stale = checks.filter((check) => check.status === "stale").length;
  lines.push(
    "",
    stale === 0
      ? "No mapped element is stale. Open the photos to see each one outlined."
      : `${stale} mapped element(s) are stale: repair them in the map.`,
  );
  return `${lines.join("\n")}\n`;
}

const CHANGE_TEXT = {
  fixed: "fixed",
  regressed: "got worse",
  changed: "changed",
  new: "new",
  removed: "removed",
} as const;

/** The change since the previous run, as lines of a terminal summary: ids and numbers only. */
function diffLines(diff: ReportDiff): string[] {
  if (diff.notCompared === true) return [ANDROID_TEXT.notCompared.en];
  const score =
    diff.previous.score === null || diff.score === null
      ? ""
      : ` · score ${diff.previous.score} → ${diff.score}`;
  const lines = [`Since the run of ${diff.previous.generatedAt.slice(0, 10)}${score}`];
  if (diff.entries.length === 0) lines.push("  nothing changed");
  for (const entry of diff.entries) {
    lines.push(
      `  ${CHANGE_TEXT[entry.change].padEnd(9)} ${entry.ruleId}  ${entry.from ?? "-"} → ${entry.to ?? "-"}`,
    );
  }
  return lines;
}
