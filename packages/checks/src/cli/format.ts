import type { ElementCheck } from "../map/check.js";
import type { LoadedPack } from "../pack/load.js";
import type { Reason, ResultStatus, RuleResult, RunReport } from "../run/types.js";

const LABEL: Record<ResultStatus, string> = {
  pass: "PASS",
  fail: "FAIL",
  not_applicable: "N/A",
  could_not_test: "COULD NOT TEST",
  map_stale: "MAP STALE",
};

const REASON: Record<Reason, string> = {
  out_of_scope: "the rule is outside the scope the project chose",
  not_in_profile: "the rule does not apply to this project's profile",
  not_mapped: "the element is not in the map",
  page_not_reached: "the page was never reached",
  blocked_by_safety: "a safety limit stopped the run before the page",
  blocked_by_wall:
    "a login, one-time code or bot check stands in the way; Meyar does not try to pass it",
  time_cap: "the time cap ended the run before the page",
  element_not_found: "the mapped element is not on the page",
  element_ambiguous: "the mapped element matches more than one place",
  guard_failed: "the mapped element does not look like what the pack expects",
  unreadable_value: "the mapped element holds no readable value",
  confirmed_absent: "the developer confirmed the element is absent",
  zero_value: "the element reads zero, which this rule cannot judge",
  evaluation_error: "the expected value could not be computed",
  step_failed: "a scenario step failed",
};

function profileText(profile: RunReport["profile"]): string {
  return [
    profile.mode,
    profile.countries.join(", "),
    profile.stage,
    profile.customerType,
    profile.languages.join(" "),
    ...profile.flags,
  ]
    .filter((part) => part !== null && part !== "")
    .join(" · ");
}

function amount(value: number | null, currency: string): string {
  return value === null ? "nothing" : `${value.toFixed(2)} ${currency}`;
}

function comparisonText(expected: NonNullable<RuleResult["expected"]>, currency: string): string {
  const tolerance = expected.tolerance > 0 ? ` (within ${expected.tolerance.toFixed(2)})` : "";
  switch (expected.comparison) {
    case "equals":
      return `expected ${amount(expected.value, currency)}${tolerance}`;
    case "not_equals":
      return `expected anything but ${amount(expected.value, currency)}${tolerance}`;
    case "at_least":
      return `expected at least ${amount(expected.value, currency)}`;
    case "at_most":
      return `expected at most ${amount(expected.value, currency)}`;
  }
}

function describe(result: RuleResult, currency: string): string[] {
  const lines: string[] = [];
  if (result.measured !== null && result.expected !== null) {
    if (result.measured.as === "present") {
      const shown = (value: number | null): string =>
        value === 1 ? "on the page" : "not on the page";
      lines.push(
        `${result.measured.element} is ${shown(result.measured.value)}, expected ${shown(result.expected.value)}`,
      );
    } else {
      lines.push(
        `measured ${amount(result.measured.value, currency)}, ${comparisonText(result.expected, currency)}`,
      );
    }
  }
  if (result.reason !== null) {
    const element = result.elements.length > 0 ? ` (${result.elements.join(", ")})` : "";
    lines.push(`${REASON[result.reason]}${element}`);
  }
  return lines;
}

/** Plain text for a terminal. It holds rule wording, fixed reasons and numbers, never store text. */
export function formatReport(report: RunReport, pack: LoadedPack): string {
  const lines = [
    `Meyar ${report.tool.version} · pack ${report.pack.id} ${report.pack.version} · profile ${profileText(report.profile)}`,
    `Store ${report.store}`,
    "",
  ];
  for (const result of report.results) {
    const label = LABEL[result.status];
    const severity =
      result.status === "pass" || result.status === "not_applicable" ? "" : ` [${result.severity}]`;
    lines.push(`${label.padEnd(15)} ${result.ruleId}${severity}  ${result.title.en}`);
    for (const detail of describe(result, pack.currency)) lines.push(`${"".padEnd(16)}${detail}`);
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
  lines.push("Not legal advice. Rules that rest on a legal duty cite their source in the pack.");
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
        : [check.why === null ? null : (REASON[check.why as Reason] ?? check.why)];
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
