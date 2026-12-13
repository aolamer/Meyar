import { groupOf } from "../profile.js";
import {
  androidEnvironmentOf,
  isAppReport,
  platformOf,
  type ReportOrder,
  type RuleResult,
  type RunReport,
} from "../run/types.js";
import { iosEnvironmentOf } from "./ios.js";
import {
  describeResult,
  NOT_LEGAL_ADVICE,
  ORDER_TEXT,
  orderLines,
  partialText,
  personaText,
  profileText,
  STATUS_LABEL,
} from "./text.js";

/** Characters XML 1.0 cannot hold are dropped; the five special ones are escaped. */
export function xml(text: string): string {
  return text
    .replace(/[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu, "")
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;")
    .replace(/'/gu, "&apos;");
}

function testCase(result: RuleResult, currency: string): string {
  const group = groupOf(result.ruleId);
  const english = describeResult(result, currency, "en").join("; ");
  const arabic = describeResult(result, currency, "ar").join("؛ ");
  const head = `    <testcase classname="${xml(group)}" name="${xml(`${result.ruleId} ${result.title.en}`)}" time="0">`;
  const out = `      <system-out>${xml(`${result.title.ar}${arabic === "" ? "" : `\n${arabic}`}`)}</system-out>\n`;
  let body: string;
  if (result.status === "fail") {
    body = `      <failure message="${xml(english)}" type="${xml(result.severity)}">${xml(`${STATUS_LABEL.fail.en}: ${english}`)}</failure>\n`;
  } else if (result.status === "pass") {
    body = "";
  } else {
    // Not applicable, could not test and map stale are not failures: meyar run exits 0 for them.
    body = `      <skipped message="${xml(`${STATUS_LABEL[result.status].en}${english === "" ? "" : `: ${english}`}`)}"/>\n`;
  }
  return `${head}\n${body}${out}    </testcase>\n`;
}

/** An order passes when it was placed, or when it was declined as the journey expected. */
function orderPassed(order: ReportOrder): boolean {
  return order.state === "placed" || (order.state === "declined" && order.expected === "declined");
}

function orderCase(order: ReportOrder, report: RunReport): string {
  const head = `    <testcase classname="meyar.orders" name="${xml(`${order.journey} ${order.where} ${order.method}`)}" time="0">`;
  const lines = orderLines(order, report.pack.currency);
  const en = lines.map((line) => line.en).join("; ");
  const ar = lines.map((line) => line.ar).join("؛ ");
  const out = `      <system-out>${xml(`${ORDER_TEXT.heading.ar}\n${ar}`)}</system-out>\n`;
  const body = orderPassed(order)
    ? ""
    : `      <failure message="${xml(ORDER_TEXT.state[order.state].en)}" type="fail">${xml(`${ORDER_TEXT.state[order.state].en}: ${en}`)}</failure>\n`;
  return `${head}\n${body}${out}    </testcase>\n`;
}

/**
 * JUnit XML for CI dashboards: one suite per rule group, a failure for each failed rule, a skip for
 * each rule that was not applicable, could not be tested or has a stale map. Text is rule wording,
 * fixed reasons and numbers.
 */
export function renderJunit(report: RunReport): string {
  const groups = new Map<string, RuleResult[]>();
  for (const result of report.results) {
    const group = groupOf(result.ruleId);
    groups.set(group, [...(groups.get(group) ?? []), result]);
  }
  const tally = (results: readonly RuleResult[]) => ({
    tests: results.length,
    failures: results.filter((result) => result.status === "fail").length,
    skipped: results.filter((result) => result.status !== "fail" && result.status !== "pass")
      .length,
  });
  // The order cases count in the totals of the run (FR-085); a run with no orders has the same totals as before.
  const orders = report.orders ?? [];
  const orderFailures = orders.filter((order) => !orderPassed(order)).length;
  const total = tally(report.results);
  const allTests = total.tests + orders.length;
  const allFailures = total.failures + orderFailures;
  const app = isAppReport(report);
  const partial = partialText(report.choice);
  const androidProperties: [string, string][] = app
    ? [
        ["platform", platformOf(report)],
        ...(platformOf(report) === "android"
          ? ([
              ["androidRelease", androidEnvironmentOf(report)?.androidRelease ?? "unknown"],
              ["sdk", String(androidEnvironmentOf(report)?.sdk ?? "unknown")],
            ] as [string, string][])
          : []),
        // The iOS properties name the runtime and the Simulator the run used (spec 005, user story 6).
        ...(platformOf(report) === "ios"
          ? ([
              ["iosVersion", iosEnvironmentOf(report)?.iosVersion ?? "unknown"],
              ["device", iosEnvironmentOf(report)?.device ?? "unknown"],
            ] as [string, string][])
          : []),
        ["appVersionName", report.app?.versionName ?? "unknown"],
      ]
    : [];
  const properties = [
    ["tool", `${report.tool.name} ${report.tool.version}`],
    ["pack", `${report.pack.id} ${report.pack.version}`],
    ["profile", profileText(report.profile)],
    ...(report.persona === undefined ? [] : [["persona", personaText(report.persona).en]]),
    ["store", report.store],
    ["score", report.score === null ? "none" : String(report.score)],
    // Beside the score: a part run says which part it checked (FR-015).
    ...(partial === null ? [] : [["choice", partial.en]]),
    ["reportVersion", report.reportVersion],
    ["notice", NOT_LEGAL_ADVICE.en],
    ...androidProperties,
  ]
    .map(
      ([name, value]) => `      <property name="${xml(name ?? "")}" value="${xml(value ?? "")}"/>`,
    )
    .join("\n");
  const suites = [...groups].map(([group, results]) => {
    const count = tally(results);
    return `  <testsuite name="${xml(group)}" tests="${count.tests}" failures="${count.failures}" errors="0" skipped="${count.skipped}" time="0" timestamp="${xml(report.generatedAt)}">\n${results.map((result) => testCase(result, report.pack.currency)).join("")}  </testsuite>\n`;
  });
  // One case for each order of an order test (spec 010, FR-085): passed when placed, or declined as it was expected.
  const orderCases = orders.map((order) => orderCase(order, report));
  const ordersSuite =
    orders.length === 0
      ? ""
      : `  <testsuite name="meyar.orders" tests="${orders.length}" failures="${orderFailures}" errors="0" skipped="0" time="0" timestamp="${xml(report.generatedAt)}">\n${orderCases.join("")}  </testsuite>\n`;
  const base = app ? `meyar.${platformOf(report)}.${report.app?.id ?? "unknown"}` : "meyar";
  const suiteName = partial === null ? base : `${base} ${partial.en}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="${xml(suiteName)}" tests="${allTests}" failures="${allFailures}" errors="0" skipped="${total.skipped}" time="0">
  <properties>
${properties}
  </properties>
${suites.join("")}${ordersSuite}</testsuites>
`;
}
