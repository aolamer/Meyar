import type { ElementCheck } from "../map/check.js";
import type { LoadedPack } from "../pack/load.js";
import {
  androidRows,
  androidWarnings,
  backendLine,
  plainText,
  signedIn,
} from "../report/android.js";
import { type DiffEntry, groupDiffEntries, type ReportDiff } from "../report/diff.js";
import { iosHelperLine, iosWalls, iosWarnings } from "../report/ios.js";
import {
  ANDROID_TEXT,
  amountText,
  approvalSentences,
  chainLineText,
  describeResult,
  ENTRY_KIND_TEXT,
  ENTRY_TEXT,
  IOS_TEXT,
  NOT_CHOSEN_TEXT,
  NOT_COMPARED_TEXT,
  NOT_LEGAL_ADVICE,
  NOTHING_CHECKED_TEXT,
  notComparedText,
  numberText,
  ordersSection,
  PERSONA_LABEL,
  partialText,
  personaText,
  profileText,
  REASON_TEXT,
  SIGNALS_TEXT,
  STOPPED_TEXT,
  stoppedJourneys,
  TRACKING_TEXT,
  UNCONFIRMED_TEXT,
  unconfirmedLine,
} from "../report/text.js";
import {
  type IosEnvironmentReport,
  isAppReport,
  leftAppName,
  platformOf,
  type ResultStatus,
  type RunReport,
} from "../run/types.js";

const LABEL: Record<ResultStatus, string> = {
  pass: "PASS",
  fail: "FAIL",
  not_applicable: "N/A",
  could_not_test: "COULD NOT TEST",
  map_stale: "MAP STALE",
};

/**
 * The two terminal lines a production run states about its backend, or null for a test run: the
 * header line that comes before the platform line, and the declared-backend line that replaces the
 * test backend's line. One helper for both platforms, so Android and iOS agree.
 */
function productionBackendLines(
  report: RunReport,
): { readonly head: string; readonly backend: string } | null {
  const backend = report.backend;
  if (backend?.kind !== "production") return null;
  const scope = backend.scope === "full" ? "full" : "read-only";
  return {
    head: `Backend: PRODUCTION (${scope}), confirmed ${plainText(backend.confirmedProduction ?? "")}`,
    backend: `backend: ${plainText(backend.url)}  (declared production by the developer; Meyar does not observe or limit the app's network traffic)`,
  };
}

/**
 * The app header in English, as the web summary is: platform, app, emulator, then the backend.
 * The labels are Android wording; the iOS ones are added with the iOS report (spec 005, user story 6).
 */
// iOS wording: added with the iOS report (spec 005, user story 6)
function androidHead(report: RunReport): string[] {
  const production = productionBackendLines(report);
  const [platform, app, ...environment] = androidRows(report);
  return [
    ...(production === null ? [] : [production.head]),
    `${platform?.label.en}: ${platform?.value.en}`,
    `${app?.label.en}: ${app?.value.en}`,
    environment.map((row) => `${row.label.en}: ${row.value.en}`).join(" · "),
  ];
}

/** The Simulator environment of an iOS report, or undefined for a report of another platform. */
function iosEnvironmentOf(report: RunReport): IosEnvironmentReport | undefined {
  const environment = report.environment;
  return environment !== undefined && "helper" in environment ? environment : undefined;
}

/**
 * The first lines of an iOS run, as contracts/config-and-cli.md section 5 gives them: the app and version, the Simulator,
 * the helper, the declared test backend and whether the app was signed in. A value that cannot be read says so.
 * On a production run the backend line names the production backend, after a header line of its own.
 */
function iosHead(report: RunReport): string[] {
  const env = iosEnvironmentOf(report);
  const production = productionBackendLines(report);
  const text = (value: string | undefined): string => plainText(value ?? "unknown");
  // The contract states the screen in pixels (1206x2622), the helper reports points and a scale.
  const screen =
    env?.screen === undefined || env.screen === "unknown"
      ? "unknown"
      : `${Math.round(env.screen.width * env.screen.scale)}x${Math.round(env.screen.height * env.screen.scale)}`;
  // The runtime is read as "iOS 26.5"; the line adds its own "iOS".
  const version = text(env?.iosVersion).replace(/^iOS\s+/u, "");
  const app = report.app;
  const build = app !== undefined && "build" in app ? app.build : undefined;
  const lines = [
    ...(production === null ? [] : [production.head]),
    `Meyar ${report.tool.version}  platform: ios  app: ${text(app?.id)} ${text(app?.versionName)} (${text(build)})`,
    `${text(env?.device)}  iOS ${version}  ${screen}  language ${text(env?.language)}  text size ${text(env?.textSize)}  appearance ${text(env?.appearance)}`,
    `helper: ${text(env?.helper.name)} ${text(env?.helper.version)} (built with Xcode ${text(env?.xcode)})`,
    production === null
      ? `test backend: ${text(report.backend?.url)}  (declared by the developer; Meyar does not observe or limit the app's network traffic)`
      : production.backend,
    `signed in: ${report.backend?.signedIn === true ? "yes" : "no"}`,
  ];
  return lines;
}

/**
 * The facts the profile took by default, as short lines (FR-005). Nothing for an empty list or an absent
 * field, so those reports stay the same to the byte.
 */
function unconfirmedTerminal(report: RunReport): string[] {
  const facts = report.unconfirmed;
  if (facts === undefined) return [];
  if (facts === null) return [UNCONFIRMED_TEXT.heading.en, `  ${UNCONFIRMED_TEXT.notRecorded.en}`];
  if (facts.length === 0) return [];
  return [
    UNCONFIRMED_TEXT.heading.en,
    ...facts.map((fact) => `  ${unconfirmedLine(fact, report.profile).en}`),
    `  ${UNCONFIRMED_TEXT.way.en}`,
  ];
}

/**
 * At most three lines on entry (FR-033, spec 010): what was chosen, how many covers stayed, and the command that shows
 * them. Nothing at all when there is nothing to say.
 */
function entryTerminal(report: RunReport): string[] {
  const chosen = (report.entry ?? []).filter(
    (record) => record.outcome === "done" && record.kind !== "close" && record.value !== null,
  );
  const picked = [
    ...new Map(chosen.map((record) => [`${record.kind}|${record.value}`, record])).values(),
  ];
  const stayed = (report.covers ?? []).filter((cover) => cover.handledBy === null).length;
  return [
    ...(picked.length === 0
      ? []
      : [
          `${ENTRY_TEXT.chosenHead.en}: ${picked
            .map((record) => `${ENTRY_KIND_TEXT[record.kind].en} ${record.value ?? ""}`)
            .join(", ")}`,
        ]),
    ...ENTRY_TEXT.coverLines(stayed, report.store),
  ];
}

/** Plain text for a terminal. It holds rule wording, fixed reasons and numbers, never store text. */
export function formatReport(report: RunReport, diff: ReportDiff | null = null): string {
  const app = isAppReport(report);
  const ios = platformOf(report) === "ios";
  const lines = ios
    ? [
        ...iosHead(report),
        ...(report.persona === undefined
          ? []
          : [`${PERSONA_LABEL.en} ${personaText(report.persona).en}`]),
      ]
    : [
        ...(app ? androidHead(report) : []),
        `Meyar ${report.tool.version} · pack ${report.pack.id} ${report.pack.version} · profile ${profileText(report.profile)}`,
        ...(report.persona === undefined
          ? []
          : [`${PERSONA_LABEL.en} ${personaText(report.persona).en}`]),
        `Store ${report.store}`,
      ];
  if (app && !ios) {
    const production = productionBackendLines(report);
    lines.push(
      production === null ? backendLine(report).en : production.backend,
      ...(report.backend?.signedIn === true ? [ANDROID_TEXT.signedIn.en] : []),
      ...androidWarnings(report).map((warning) => warning.en),
    );
  }
  // The fixed statements of an iOS run follow its first lines: the helper, the backend, and the warnings that apply.
  if (ios) {
    lines.push(
      iosHelperLine(report).en,
      backendLine(report).en,
      ...(signedIn(report) ? [ANDROID_TEXT.signedIn.en] : []),
      ...iosWarnings(report).map((warning) => warning.en),
    );
  }
  // The facts the profile took by default come before the results: a default may have kept a check out (FR-005).
  lines.push(...unconfirmedTerminal(report));
  // The orders of an order test come before the results (spec 010, FR-085); nothing for a run with no orders.
  lines.push(
    ...ordersSection(report.orders, report.pack.currency, report.orderFields).map(
      (line) => line.en,
    ),
  );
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
  const partial = partialText(report.choice);
  lines.push(
    "",
    `${counts.pass} passed, ${counts.fail} failed, ${counts.not_applicable} not applicable, ` +
      `${counts.could_not_test} could not test, ${counts.map_stale} map stale` +
      `${report.score === null ? "" : ` · score ${report.score}`}` +
      `${partial === null ? "" : ` · ${partial.en}`}`,
  );
  const stopped = stoppedJourneys(report.steps);
  if (stopped.length > 0) {
    lines.push(STOPPED_TEXT.heading(stopped.length).en);
    lines.push(...stopped.map((journey) => `  ${STOPPED_TEXT.line(journey).en}`));
  }
  const notChosen = report.notChosen?.length ?? 0;
  if (notChosen > 0) lines.push(NOT_CHOSEN_TEXT.line(notChosen).en);
  // One line per journey that nothing judges (spec 010, US7); a journey with nothing to judge is outside the score.
  for (const journey of report.nothingChecked ?? []) {
    lines.push(NOTHING_CHECKED_TEXT.terminal(journey));
  }
  lines.push(...entryTerminal(report));
  // The chat approvals and a changed map, one line each (FR-027); nothing for an approval given in the terminal.
  lines.push(...approvalSentences(report.approvals).map((sentence) => sentence.en));
  // Counts only: the store's own text is in signals.json and report.html (contracts/report.md).
  const recorded = report.steps.flatMap((step) =>
    step.signals === undefined ? [] : [step.signals],
  );
  if (recorded.length > 0) {
    lines.push(
      SIGNALS_TEXT.summary({
        calls: recorded.reduce((sum, signals) => sum + signals.calls.total, 0),
        failed: recorded.reduce((sum, signals) => sum + signals.calls.failed, 0),
        consoleErrors: recorded.reduce((sum, signals) => sum + signals.consoleErrors, 0),
      }).en,
    );
  }
  // The tracking line and its sentence: counts and the delivery word, never a value the store sent.
  if (report.tracking !== undefined) {
    const tracked = report.results.filter((result) => result.tracking !== undefined);
    const countOf = (...statuses: ResultStatus[]): number =>
      tracked.filter((result) => statuses.includes(result.status)).length;
    lines.push(
      TRACKING_TEXT.summary({
        planned: tracked.length,
        pass: countOf("pass"),
        fail: countOf("fail"),
        notTested: countOf("could_not_test", "map_stale"),
        recorded: report.tracking.recorded,
        delivery: report.tracking.delivery,
      }).en,
      TRACKING_TEXT.delivery[report.tracking.delivery].sentence.en,
    );
    // Each chain as one plain line of links, the same content as the report's (T080).
    for (const chain of report.tracking.chains ?? []) {
      const line = chainLineText(chain, report.results);
      if (line !== null) lines.push(`${chain.id}: ${line.en}`);
    }
  }
  if (report.timedOut) lines.push("The time cap ended the run early.");
  if (report.blockedNavigations.length > 0) {
    lines.push(`${report.blockedNavigations.length} navigation(s) outside the store were refused.`);
  }
  if (counts.map_stale > 0)
    lines.push("The store map is stale for some rules: repair the map and run again.");
  // iOS wording: the left-the-app section is structural; its title is Android wording until the iOS report adds its own.
  if (app && report.leftApp !== undefined && report.leftApp.length > 0) {
    lines.push(
      "",
      `${ANDROID_TEXT.leftAppTitle.en}:`,
      ...report.leftApp.map(
        (left) =>
          `  ${plainText(left.scenario)} · step ${left.step + 1} · ${plainText(leftAppName(left))}`,
      ),
      ANDROID_TEXT.leftAppSentence.en,
    );
  }
  const walls = ios ? iosWalls(report) : [];
  if (walls.length > 0) {
    lines.push(
      "",
      `${IOS_TEXT.wallsTitle.en}:`,
      ...walls.map(
        (wall) =>
          `  ${plainText(wall.scenario)} · step ${wall.step + 1} · ${IOS_TEXT.wallReason.en}`,
      ),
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
  when_reached: "named call",
} as const;

/** One line per mapped element; the photo shows the element outlined. Numbers and ids only. */
export function formatMapCheck(
  checks: readonly ElementCheck[],
  pack: Pick<LoadedPack, "currency" | "elements">,
): string {
  // Only an amount of money has the currency: a count of search results is a plain number.
  const reading = (check: ElementCheck, value: number): string =>
    pack.elements.get(check.element)?.type === "money"
      ? amountText(value, pack.currency, "en")
      : numberText(value, "en");
  const lines = checks.map((check) => {
    const detail =
      check.status === "ok"
        ? [check.value === null ? null : `reads ${reading(check, check.value)}`, check.screenshot]
        : [
            check.why === null
              ? null
              : (REASON_TEXT[check.why as keyof typeof REASON_TEXT]?.en ?? check.why),
          ];
    // A named call says what a run does with it, in the place a photographed element says what it reads.
    const note = check.status === "when_reached" ? ["checked when a run reaches the page"] : detail;
    return `${CHECK_LABEL[check.status].padEnd(12)} ${check.element.padEnd(24)} page ${check.page.padEnd(10)} ${note.filter((part) => part !== null).join(" · ")}`.trimEnd();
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
  if (diff.notCompared === true) return [notComparedText(diff.notComparedWhy).en];
  const score = diff.scoreChange === null ? "" : ` · score ${diff.previous.score} → ${diff.score}`;
  const lines = [`Since the run of ${diff.previous.generatedAt.slice(0, 10)}${score}`];
  if (diff.entries.length === 0) lines.push("  nothing changed");
  if (diff.notComparedCount > 0) lines.push(`  ${NOT_COMPARED_TEXT(diff.notComparedCount).en}`);
  const { rules, tracking } = groupDiffEntries(diff.entries);
  for (const entry of rules) lines.push(diffEntryLine(entry));
  if (tracking.length > 0) {
    lines.push(`  ${TRACKING_TEXT.changed.en}`);
    for (const entry of tracking) lines.push(diffEntryLine(entry));
  }
  return lines;
}

function diffEntryLine(entry: DiffEntry): string {
  return `  ${CHANGE_TEXT[entry.change].padEnd(9)} ${entry.ruleId}  ${entry.from ?? "-"} → ${entry.to ?? "-"}`;
}
