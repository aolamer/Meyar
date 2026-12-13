import type { PromptRecord } from "../browser/prompts.js";
import type { CoverRecord, EntryRecord } from "../entry/act.js";
import { groupOf } from "../profile.js";
import {
  isAppReport,
  leftAppName,
  platformOf,
  type ResultStatus,
  type RuleResult,
  type RunReport,
  type StepRecord,
} from "../run/types.js";
import type { StoreTextFinding } from "../signals/judge.js";
import type { ConsentSignal, RawParamValue } from "../signals/types.js";
import { advisoryNotUsedBlock } from "./advisory.js";
import { androidRows, androidWarnings, backendLine, plainText, signedIn } from "./android.js";
import { type Change, type DiffEntry, groupDiffEntries, type ReportDiff } from "./diff.js";
import { iosHelperLine, iosRows, iosWalls, iosWarnings } from "./ios.js";
import { promptFor } from "./prompt.js";
import type {
  SignalsFile,
  SignalsFileCall,
  SignalsFileEvent,
  SignalsFileStep,
} from "./signals-file.js";
import {
  ANDROID_TEXT,
  approvalSentences,
  type Bilingual,
  CHAIN_TEXT,
  chainLineText,
  describeResult,
  ENTRY_KIND_TEXT,
  ENTRY_OUTCOME_TEXT,
  ENTRY_REFUSAL_TEXT,
  ENTRY_TEXT,
  ENTRY_WHAT_TEXT,
  groupTitle,
  IOS_TEXT,
  NOT_CHOSEN_TEXT,
  NOT_COMPARED_TEXT,
  NOT_LEGAL_ADVICE,
  NOTHING_CHECKED_TEXT,
  notComparedText,
  ordersSection,
  PERSONA_LABEL,
  partialText,
  personaText,
  profileText,
  REGRESSION_TEXT,
  SEVERITY_LABEL,
  SIGNALS_TEXT,
  STATUS_LABEL,
  STOPPED_TEXT,
  stoppedJourneys,
  TRACKING_TEXT,
  UNCONFIRMED_TEXT,
  unconfirmedLine,
} from "./text.js";

export interface HtmlOptions {
  /** Photos by their report-relative path; a result whose photo is missing shows without one. */
  readonly evidence: ReadonlyMap<string, Uint8Array>;
  readonly diff: ReportDiff | null;
  /**
   * signals.json's content, the store's own text (contracts/report.md). Absent or null (an app run,
   * or an old caller) means no frame at all.
   */
  readonly signals?: SignalsFile | null;
}

const MAX_IMAGE_BYTES = 1_500_000;
const MAX_URL_SHOWN = 120;

/** Escapes text for HTML, in a text node or a quoted attribute. */
export function esc(text: string): string {
  return text
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;")
    .replace(/'/gu, "&#39;");
}

/** One sentence in both languages; the page shows the one that matches its language. */
export function bi(text: Bilingual): string {
  return `<span data-l="ar" lang="ar">${esc(text.ar)}</span><span data-l="en" lang="en">${esc(text.en)}</span>`;
}

const UI = {
  title: { ar: "تقرير معيار", en: "Meyar report" },
  score: { ar: "النتيجة", en: "Score" },
  scoreNone: {
    ar: "لم يمكن الحكم على أي قاعدة، فلا توجد نتيجة",
    en: "No rule could be decided, so there is no score",
  },
  scoreHow: {
    ar: "وزن القواعد الناجحة على وزن الناجحة والفاشلة؛ المانع بثلاثة والنصيحة بواحد. ما تعذّر اختباره لا يدخل في النتيجة.",
    en: "Passed weight over passed plus failed weight; a blocker counts 3, advice 1. What could not be tested is not in the score.",
  },
  coverage: { ar: "ما لم يُختبر", en: "Not tested" },
  store: { ar: "المتجر", en: "Store" },
  pack: { ar: "الحزمة", en: "Pack" },
  profile: { ar: "ملف المشروع", en: "Project profile" },
  date: { ar: "التاريخ", en: "Date" },
  filters: { ar: "تصفية", en: "Filter" },
  allGroups: { ar: "كل المجموعات", en: "All groups" },
  results: { ar: "النتائج", en: "Results" },
  scenario: { ar: "السيناريو", en: "Scenario" },
  legal: { ar: "التزام قانوني", en: "Legal duty" },
  source: { ar: "المصدر", en: "Source" },
  copy: { ar: "انسخ كأمر لوكيل البرمجة", en: "Copy as a prompt" },
  copied: { ar: "تم النسخ", en: "Copied" },
  noPhoto: { ar: "لا توجد صورة", en: "No photo" },
  showPhoto: { ar: "الصورة", en: "Photo" },
  photoOf: { ar: "العنصر محاط بإطار أحمر:", en: "Element outlined in red:" },
  scenarios: { ar: "السيناريوهات", en: "Scenarios" },
  safety: { ar: "ما رفضه معيار", en: "What Meyar refused" },
  safetyNote: {
    ar: "هذه عناوين حاولت صفحات المتجر الوصول إليها. تُعرض كنص فقط ولا تُفتح ولا تدخل في أي أمر منسوخ.",
    en: "These are addresses the store's pages tried to reach. They are shown as text only: never opened, never put in a copied prompt.",
  },
  timedOut: { ar: "أنهى الحد الزمني التشغيل مبكرًا.", en: "The time cap ended the run early." },
  since: { ar: "منذ التشغيل السابق", en: "Since the previous run" },
  nothingChanged: { ar: "لم يتغير شيء.", en: "Nothing changed." },
  rule: { ar: "القاعدة", en: "Rule" },
  was: { ar: "كانت", en: "Was" },
  now: { ar: "أصبحت", en: "Now" },
  footer: { ar: "أُنشئ بواسطة", en: "Made by" },
} as const satisfies Record<string, Bilingual>;

const CHANGE_LABEL: Record<Change, Bilingual> = {
  fixed: { ar: "تم الإصلاح", en: "Fixed" },
  regressed: { ar: "ساء", en: "Got worse" },
  changed: { ar: "تغيّر", en: "Changed" },
  new: { ar: "جديدة", en: "New" },
  removed: { ar: "أُزيلت", en: "Removed" },
};

const OUTCOME_LABEL: Record<StepRecord["outcome"], Bilingual> = {
  done: { ar: "تمّت", en: "Done" },
  stale: { ar: "الخريطة قديمة", en: "Map stale" },
  refused: { ar: "رُفضت", en: "Refused" },
  failed: { ar: "فشلت", en: "Failed" },
  wall: { ar: "حاجز", en: "Blocked by a wall" },
  time_cap: { ar: "انتهى الوقت", en: "Time cap" },
  skipped: { ar: "تخطّيت", en: "Skipped" },
};

const STATUS_ORDER: readonly ResultStatus[] = [
  "fail",
  "map_stale",
  "could_not_test",
  "pass",
  "not_applicable",
];

const ARABIC_FIRST = (report: RunReport): boolean =>
  report.profile.languages.length === 0 || report.profile.languages[0] === "ar";

function base64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

function shownUrl(url: string): string {
  const flat = [...url].filter((char) => char >= " " && char !== "\u007f").join("");
  return flat.length > MAX_URL_SHOWN ? `${flat.slice(0, MAX_URL_SHOWN)}…` : flat;
}

/** A link only when the pack gave a plain https address; otherwise the text, escaped. */
function sourceHtml(source: string): string {
  try {
    const url = new URL(source);
    if (url.protocol === "https:" && url.username === "" && url.password === "") {
      return `<a href="${esc(url.href)}" rel="noopener noreferrer">${esc(`${url.host}${url.pathname}`)}</a>`;
    }
  } catch {
    // not an address: shown as text
  }
  return esc(source);
}

/** One call as a list item: the method, the path pattern, the status, the outcome and the answer time. */
function callHtml(call: SignalsFileCall): string {
  const status = call.status === null ? "—" : String(call.status);
  const time = call.answer_ms === null ? "—" : `${call.answer_ms} ms`;
  const shape =
    call.shape_paths === undefined || call.shape_paths.length === 0
      ? ""
      : ` · ${bi(SIGNALS_TEXT.shapeFailed)}: <bdi dir="ltr">${esc(call.shape_paths.join(", "))}</bdi>`;
  return `<li><code dir="ltr">${esc(call.method)}</code> <bdi dir="ltr">${esc(call.pattern)}</bdi> · ${bi(SIGNALS_TEXT.status)} <bdi dir="ltr">${esc(status)}</bdi> · ${bi(SIGNALS_TEXT.outcome[call.outcome])} · ${bi(SIGNALS_TEXT.answerTime)} <bdi dir="ltr">${esc(time)}</bdi>${shape}</li>`;
}

/** A parameter's value as text: a scalar as it is, a list of items (GA4, Firebase) as JSON. */
function paramValueText(value: RawParamValue): string {
  return Array.isArray(value) ? JSON.stringify(value) : String(value);
}

/**
 * One tracking event: its platform and name, whether Meyar let it through, its declared consent,
 * and its parameters. An identifying name is shown as "present" and never with a value.
 */
function trackingEventHtml(event: SignalsFileEvent): string {
  const consent =
    event.consent === null
      ? TRACKING_TEXT.consentValue.not_stated
      : (TRACKING_TEXT.consentValue[event.consent as ConsentSignal] ?? {
          ar: event.consent,
          en: event.consent,
        });
  const params = Object.entries(event.params);
  const paramsLine =
    params.length === 0
      ? `<p class="meta">${bi(TRACKING_TEXT.params)}: ${bi(TRACKING_TEXT.none)}</p>`
      : `<p class="meta">${bi(TRACKING_TEXT.params)}: ${params
          .map(
            ([name, value]) =>
              `<bdi dir="ltr">${esc(name)}</bdi> = <bdi dir="ltr">${esc(paramValueText(value))}</bdi>`,
          )
          .join(" · ")}</p>`;
  const identifying =
    event.identifying.length === 0
      ? ""
      : `<p class="meta">${bi(TRACKING_TEXT.identifying)}: ${event.identifying
          .map((name) => `<bdi dir="ltr">${esc(name)}</bdi> ${bi(TRACKING_TEXT.present)}`)
          .join(" · ")}</p>`;
  const others =
    event.otherNames.length === 0
      ? ""
      : `<p class="meta">${bi(TRACKING_TEXT.otherNames)}: ${event.otherNames
          .map((name) => `<bdi dir="ltr">${esc(name)}</bdi>`)
          .join(" · ")}</p>`;
  return `<li><bdi dir="ltr">${esc(event.platform)}</bdi> · <bdi dir="ltr">${esc(event.name)}</bdi> · ${bi(event.delivered ? TRACKING_TEXT.delivered : TRACKING_TEXT.blocked)} · ${bi(TRACKING_TEXT.consent)}: ${bi(consent)}${paramsLine}${identifying}${others}</li>`;
}

/** Each text value the store sent that made a parameter fail: the parameter, the value sent, the value expected. */
function storeResultsHtml(results: readonly StoreTextFinding[]): string {
  if (results.length === 0) return "";
  const items = results
    .map(
      (finding) =>
        `<li><code dir="ltr">${esc(finding.ruleId)}</code> · ${bi(TRACKING_TEXT.parameter)} <bdi dir="ltr">${esc(finding.param.name)}</bdi> · ${bi(TRACKING_TEXT.sent)} <bdi dir="ltr">${esc(finding.param.sent)}</bdi> · ${bi(TRACKING_TEXT.expected)} <bdi dir="ltr">${esc(finding.param.expected ?? "—")}</bdi></li>`,
    )
    .join("");
  return `<div class="store-step"><h3>${bi(TRACKING_TEXT.valuesTitle)}</h3><ul class="calls">${items}</ul></div>`;
}

/**
 * One step inside the frame: its calls, then its tracking events. The step heading and the frame
 * stay as they are; a step without tracking events shows no tracking block.
 */
function storeStepHtml(step: SignalsFileStep): string {
  const calls =
    step.calls.length === 0
      ? `<p class="meta">${bi(SIGNALS_TEXT.noCalls)}</p>`
      : `<ul class="calls">${step.calls.map(callHtml).join("")}</ul>`;
  const tracking =
    step.tracking.length === 0
      ? ""
      : `<p class="meta">${bi(TRACKING_TEXT.block)}</p><ul class="calls">${step.tracking.map(trackingEventHtml).join("")}</ul>`;
  return `<div class="store-step"><h3>${bi(SIGNALS_TEXT.step)} <bdi>${esc(step.scenario)} · ${esc(String(step.step + 1))}</bdi></h3><p class="meta">${bi(SIGNALS_TEXT.callsTitle)}</p>${calls}${tracking}</div>`;
}

/**
 * The frame: a bordered block labelled as store text, with every step's store text inside. The
 * frame is shown only when there is something in it, and nothing in it is raw HTML.
 */
function storeTextFrameHtml(signals: SignalsFile): string {
  if (signals.steps.length === 0 && signals.results.length === 0) return "";
  return `<section class="store-text"><h2>${bi(SIGNALS_TEXT.frame)}</h2><p class="meta">${bi(SIGNALS_TEXT.frameNote)}</p>${signals.steps
    .map(storeStepHtml)
    .join("")}${storeResultsHtml(signals.results)}</section>`;
}

/**
 * A tracking result's deciding occurrence and, on a failed parameter, the parameter's name from the
 * developer's plan. Ids, names and numbers only: never a value the store sent (contracts/report.md).
 */
function trackingDecisionHtml(result: RuleResult): string {
  const tracking = result.tracking;
  if (tracking === undefined) return "";
  const decided =
    tracking.decidedBy === null
      ? ""
      : `<p class="meta">${bi(TRACKING_TEXT.decidedBy)}: <bdi>${esc(tracking.decidedBy.scenario)} · ${esc(String(tracking.decidedBy.step + 1))}</bdi></p>`;
  const param =
    tracking.verdict === "fail_param" && tracking.param !== null
      ? `<p class="meta">${bi(TRACKING_TEXT.paramOf)}: <bdi dir="ltr">${esc(tracking.param)}</bdi></p>`
      : "";
  return `${decided}${param}`;
}

/**
 * The plan's chains that the run judged, each as one line of links under its id (T080). The results stay where they are:
 * this block only shows their order and their status. Nothing at all with no chain to show.
 */
function chainsHtml(report: RunReport): string {
  const blocks = (report.tracking?.chains ?? []).flatMap((chain) => {
    const line = chainLineText(chain, report.results);
    return line === null
      ? []
      : [
          `<div class="chain"><h3><code dir="ltr">${esc(chain.id)}</code></h3><p class="meta"><bdi>${bi(line)}</bdi></p></div>`,
        ];
  });
  return blocks.length === 0
    ? ""
    : `<section class="chains"><h2>${bi(CHAIN_TEXT.title)}</h2>${blocks.join("")}</section>`;
}

/** The developer's note on a result, after its facts; nothing at all for a result without one. */
function regressionHtml(result: RuleResult): string {
  if (result.regression === undefined) return "";
  const shown = `\n  <p class="meta">${bi(REGRESSION_TEXT.from)} <bdi>${esc(result.regression.from)}</bdi></p>`;
  return result.regression.doesNotCatch
    ? `${shown}\n  <p class="warn">${bi(REGRESSION_TEXT.doesNotCatch)}</p>`
    : shown;
}

/** An image tag for an evidence photo the report already holds; the bytes are embedded, never linked. */
function imageTag(file: string, bytes: Uint8Array, alt: string): string {
  const type = file.endsWith(".png") ? "image/png" : "image/jpeg";
  return `<img alt="${esc(alt)}" src="data:${type};base64,${base64(bytes)}">`;
}

function resultHtml(
  result: RuleResult,
  index: number,
  report: RunReport,
  options: HtmlOptions,
): string {
  const currency = report.pack.currency;
  const facts = describeResult(result, currency, "en").map((_line, position) =>
    bi({
      ar: describeResult(result, currency, "ar")[position] ?? "",
      en: describeResult(result, currency, "en")[position] ?? "",
    }),
  );
  // One photo per result: the element that was measured. Failures show it open; the rest fold it.
  const photos = report.evidence
    .filter((item) => item.element === result.measured?.element)
    .flatMap((item) => {
      const bytes = options.evidence.get(item.file);
      if (bytes === undefined || bytes.length > MAX_IMAGE_BYTES) return [];
      return [
        `<details${result.status === "fail" ? " open" : ""}><summary>${bi(UI.showPhoto)}</summary><figure>${imageTag(item.file, bytes, item.element)}<figcaption>${bi(UI.photoOf)} <bdi>${esc(item.element)}</bdi></figcaption></figure></details>`,
      ];
    });
  const prompt = promptFor(result, report);
  const group = groupOf(result.ruleId);
  return `<article class="result" id="r-${index}" data-status="${result.status}" data-severity="${result.severity}" data-group="${esc(group)}">
  <header>
    <span class="badge ${result.status}">${bi(STATUS_LABEL[result.status])}</span>
    <span class="sev">${bi(SEVERITY_LABEL[result.severity])}</span>
    ${result.legal ? `<span class="legal">${bi(UI.legal)}</span>` : ""}
    <h3>${bi(result.title)}</h3>
    <code dir="ltr">${esc(result.ruleId)}</code>
  </header>
  ${result.scenario === null ? "" : `<p class="meta">${bi(UI.scenario)}: <bdi>${esc(result.scenario)}</bdi></p>`}
  ${facts.length === 0 ? "" : `<ul class="facts">${facts.map((fact) => `<li>${fact}</li>`).join("")}</ul>`}${regressionHtml(result)}${trackingDecisionHtml(result)}
  ${result.source === null ? "" : `<p class="meta">${bi(UI.source)}: <bdi>${sourceHtml(result.source)}</bdi></p>`}
  ${photos.join("\n  ")}
  ${
    prompt === null
      ? ""
      : `<div class="actions"><button type="button" class="copy" data-copy="p-${index}"><span class="idle">${bi(UI.copy)}</span><span class="ok">${bi(UI.copied)}</span></button><pre id="p-${index}" hidden>${esc(prompt)}</pre></div>`
  }
</article>`;
}

function diffHtml(diff: ReportDiff): string {
  if (diff.notCompared === true) {
    return `<section class="diff"><h2>${bi(UI.since)} <small><bdi>${esc(diff.previous.generatedAt.slice(0, 10))}</bdi></small></h2><p>${bi(notComparedText(diff.notComparedWhy))}</p></section>`;
  }
  const score =
    diff.scoreChange === null || diff.previous.score === null || diff.score === null
      ? ""
      : `<p class="meta">${bi(UI.score)}: <bdi>${diff.previous.score} → ${diff.score}</bdi></p>`;
  const { rules, tracking } = groupDiffEntries(diff.entries);
  const uncompared =
    diff.notComparedCount === 0 ? "" : `<p>${bi(NOT_COMPARED_TEXT(diff.notComparedCount))}</p>`;
  const body =
    diff.entries.length === 0
      ? `<p>${bi(UI.nothingChanged)}</p>`
      : `${rules.length === 0 ? "" : diffTableHtml(rules)}${
          tracking.length === 0
            ? ""
            : `<h3>${bi(TRACKING_TEXT.changed)}</h3>${diffTableHtml(tracking)}`
        }`;
  return `<section class="diff"><h2>${bi(UI.since)} <small><bdi>${esc(diff.previous.generatedAt.slice(0, 10))}</bdi></small></h2>${score}${uncompared}${body}</section>`;
}

/**
 * The facts the profile took by default (FR-005). Open when a default kept a check out; nothing at all
 * for an empty list or an absent field, so those reports stay as they were.
 */
function unconfirmedHtml(report: RunReport): string {
  const facts = report.unconfirmed;
  if (facts === undefined) return "";
  if (facts === null) {
    return `<details class="unconfirmed"><summary>${bi(UNCONFIRMED_TEXT.heading)}</summary><p>${bi(UNCONFIRMED_TEXT.notRecorded)}</p></details>\n`;
  }
  if (facts.length === 0) return "";
  const keptOut = facts.some((fact) => fact.rulesKeptOut.length > 0);
  const items = facts
    .map((fact) => `<li>${bi(unconfirmedLine(fact, report.profile))}</li>`)
    .join("");
  return `<details class="unconfirmed"${keptOut ? " open" : ""}><summary>${bi(UNCONFIRMED_TEXT.heading)}</summary><ul>${items}</ul><p>${bi(UNCONFIRMED_TEXT.way)}</p></details>\n`;
}

/**
 * The Orders section (spec 010, FR-085): each order's journey, where, by whom, method, total, number and state, with the
 * fields the journeys differing in method have apart. Nothing for a run with no orders, so such a report is unchanged.
 */
function ordersHtml(report: RunReport): string {
  const lines = ordersSection(report.orders, report.pack.currency, report.orderFields);
  if (lines.length === 0) return "";
  const [heading, ...body] = lines;
  if (heading === undefined) return "";
  const items = body.map((line) => `<p>${bi(line)}</p>`).join("");
  return `<section class="orders"><h2>${bi(heading)}</h2>${items}</section>\n`;
}

/**
 * The approvals a run was given (FR-027): a chat approval is named with the sentence that Meyar cannot check it,
 * and a map changed since it was accepted is said. Terminal approvals are not said here; report.json holds them.
 */
function approvalsHtml(report: RunReport): string {
  const sentences = approvalSentences(report.approvals);
  if (sentences.length === 0) return "";
  const items = sentences.map((sentence) => `<p>${bi(sentence)}</p>`).join("");
  return `<section class="approvals">${items}</section>\n`;
}

/** The journeys that stopped before their end, beside the score: the counts alone would hide them. */
function stoppedHtml(steps: readonly StepRecord[]): string {
  const stopped = stoppedJourneys(steps);
  if (stopped.length === 0) return "";
  const items = stopped.map((journey) => `<li>${bi(STOPPED_TEXT.line(journey))}</li>`).join("");
  return `<div class="stopped"><p class="warn">${bi(STOPPED_TEXT.heading(stopped.length))}</p><ul>${items}</ul></div>`;
}

/** The checks a run did not choose: a closed part, apart from every result (FR-015). */
function notChosenHtml(notChosen: readonly string[] | undefined): string {
  if (notChosen === undefined || notChosen.length === 0) return "";
  const items = notChosen.map((id) => `<li><code dir="ltr">${esc(id)}</code></li>`).join("");
  return `<details class="not-chosen"><summary>${bi(NOT_CHOSEN_TEXT.heading(notChosen.length))}</summary><p>${bi(NOT_CHOSEN_TEXT.sentence)}</p><ul>${items}</ul></details>`;
}

function diffTableHtml(entries: readonly DiffEntry[]): string {
  const rows = entries
    .map(
      (entry) =>
        `<tr><td>${bi(CHANGE_LABEL[entry.change])}</td><td><code dir="ltr">${esc(entry.ruleId)}</code></td><td>${entry.from === null ? "—" : bi(STATUS_LABEL[entry.from])}</td><td>${entry.to === null ? "—" : bi(STATUS_LABEL[entry.to])}</td></tr>`,
    )
    .join("");
  return `<table><thead><tr><th></th><th>${bi(UI.rule)}</th><th>${bi(UI.was)}</th><th>${bi(UI.now)}</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/** A step's place in its list, its landed page and its note, when it has them: ids, numbers and fixed words only. */
function stepDetailHtml(step: StepRecord): string {
  const parts = [
    step.list === undefined || step.place === undefined
      ? ""
      : `${bi(NOTHING_CHECKED_TEXT.place(step.place, step.list))}`,
    step.page === undefined ? "" : `${bi(NOTHING_CHECKED_TEXT.page)}: <bdi>${esc(step.page)}</bdi>`,
    step.note === undefined ? "" : `<span class="meta">${esc(step.note)}</span>`,
  ].filter((part) => part !== "");
  return parts.map((part) => ` · ${part}`).join("");
}

function stepsHtml(report: RunReport): string {
  const byScenario = new Map<string, StepRecord[]>();
  for (const step of report.steps) {
    byScenario.set(step.scenario, [...(byScenario.get(step.scenario) ?? []), step]);
  }
  if (byScenario.size === 0) return "";
  const unchecked = new Set(report.nothingChecked ?? []);
  const blocks = [...byScenario].map(
    ([scenario, steps]) =>
      `<div class="scenario"><h3><bdi>${esc(scenario)}</bdi></h3>${
        unchecked.has(scenario) ? `<p class="meta">${bi(NOTHING_CHECKED_TEXT.sentence)}</p>` : ""
      }<ol>${steps
        .map(
          (step) =>
            `<li><code dir="ltr">${esc(step.verb)}</code> — ${bi(OUTCOME_LABEL[step.outcome])}${step.element === null ? "" : ` <bdi>${esc(step.element)}</bdi>`}${stepDetailHtml(step)}</li>`,
        )
        .join("")}</ol></div>`,
  );
  return `<section><h2>${bi(UI.scenarios)}</h2>${blocks.join("")}</section>`;
}

/** The header of an app run: the Android one, the iOS one, or nothing for a web report. */
function appHeaderHtml(report: RunReport): string {
  if (platformOf(report) === "ios") return iosHtml(report);
  return isAppReport(report) ? androidHtml(report) : "";
}

/**
 * The iOS header: the rows (platform, app, Simulator, helper, Xcode), the helper statement, the fixed backend statement,
 * the sign-in line when there is one, and the warnings. The helper statement is always stated.
 */
function iosHtml(report: RunReport): string {
  const rows = iosRows(report)
    .map((row) => `<li>${bi(row.label)}: <bdi>${bi(row.value)}</bdi></li>`)
    .join("");
  const warnings = iosWarnings(report)
    .map((warning) => `<p class="warn">${bi(warning)}</p>`)
    .join("");
  return `<section class="app"><ul class="counts">${rows}</ul><p>${bi(iosHelperLine(report))}</p><p>${bi(backendLine(report))}</p>${
    signedIn(report) ? `<p class="meta">${bi(ANDROID_TEXT.signedIn)}</p>` : ""
  }${warnings}</section>`;
}

/** The Walls section of an iOS run: each step a system window stopped, with the fixed reason and no text from the window. */
function wallsHtml(report: RunReport): string {
  if (platformOf(report) !== "ios") return "";
  const walls = iosWalls(report);
  if (walls.length === 0) return "";
  const items = walls
    .map(
      (wall) =>
        `<li><bdi>${esc(plainText(wall.scenario))}</bdi> · ${esc(String(wall.step + 1))} · ${bi(IOS_TEXT.wallReason)}</li>`,
    )
    .join("");
  return `<section class="walls"><h2>${bi(IOS_TEXT.wallsTitle)}</h2><ul>${items}</ul></section>`;
}

/**
 * The app header: platform, app, emulator, then the fixed backend statement and its lines.
 * The labels and the backend statement are Android wording; the iOS header is iosHtml.
 */
function androidHtml(report: RunReport): string {
  const rows = androidRows(report)
    .map((row) => `<li>${bi(row.label)}: <bdi>${bi(row.value)}</bdi></li>`)
    .join("");
  const warnings = androidWarnings(report)
    .map((warning) => `<p class="warn">${bi(warning)}</p>`)
    .join("");
  return `<section class="android"><ul class="counts">${rows}</ul><p>${bi(backendLine(report))}</p>${
    signedIn(report) ? `<p class="meta">${bi(ANDROID_TEXT.signedIn)}</p>` : ""
  }${warnings}</section>`;
}

/** Each departure from the app: scenario, step and package as plain text, never a link. */
function leftAppHtml(report: RunReport): string {
  if (report.leftApp === undefined || report.leftApp.length === 0) return "";
  const items = report.leftApp
    .map(
      (left) =>
        `<li><bdi>${esc(plainText(left.scenario))}</bdi> · ${esc(String(left.step + 1))} · <bdi dir="ltr">${esc(plainText(leftAppName(left)))}</bdi></li>`,
    )
    .join("");
  return `<section class="left"><h2>${bi(ANDROID_TEXT.leftAppTitle)}</h2><ul>${items}</ul><p class="meta">${bi(ANDROID_TEXT.leftAppSentence)}</p></section>`;
}

function safetyHtml(report: RunReport): string {
  if (report.blockedNavigations.length === 0 && !report.timedOut) return "";
  const items = report.blockedNavigations
    .map(
      (blocked) =>
        `<li><code dir="ltr">${esc(blocked.via)}</code> <bdi dir="ltr">${esc(shownUrl(blocked.url))}</bdi></li>`,
    )
    .join("");
  return `<section><h2>${bi(UI.safety)}</h2>${report.timedOut ? `<p>${bi(UI.timedOut)}</p>` : ""}${
    items === "" ? "" : `<p class="meta">${bi(UI.safetyNote)}</p><ul>${items}</ul>`
  }</section>`;
}

/** What the entry steps and covers of a run or an exploration hold; the same input for both reports. */
export interface EntryFacts {
  readonly store: string;
  readonly entry?: readonly EntryRecord[];
  readonly covers?: readonly CoverRecord[];
  readonly prompts?: PromptRecord;
}

/** Records of one kind, once each, with how many there were; the first record of a group is the one shown. */
function countedBy<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
): { item: T; count: number }[] {
  const groups = new Map<string, { item: T; count: number }>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { item, count: 1 });
    else group.count += 1;
  }
  return [...groups.values()];
}

/** The count after a line, shown only when the step happened more than once. */
function timesHtml(count: number): string {
  return count > 1 ? ` · ${bi(ENTRY_TEXT.times(count))}` : "";
}

/** The control's name as store text: escaped and isolated, nothing else. */
function controlNameHtml(control: string | undefined): string {
  return control === undefined ? "" : `<bdi>${esc(control)}</bdi>`;
}

/** A step taken: a sheet closed, or a country, language or store chosen, with the control's name. */
function takenHtml(entry: EntryRecord, count: number): string {
  const control = entry.control === undefined ? "" : controlNameHtml(entry.control);
  const sentence =
    entry.kind === "close"
      ? `${bi(ENTRY_TEXT.closed)}${control === "" ? "" : ` ${bi(ENTRY_TEXT.byPressing)} ${control}`}`
      : `${bi({ en: `${ENTRY_TEXT.chose.en} ${ENTRY_KIND_TEXT[entry.kind].en}`, ar: `${ENTRY_TEXT.chose.ar} ${ENTRY_KIND_TEXT[entry.kind].ar}` })}${
          entry.value === null ? "" : ` <bdi dir="ltr">${esc(entry.value)}</bdi>`
        }${control === "" ? "" : ` ${bi(ENTRY_TEXT.on)} ${control}`}`;
  return `<li>${sentence}${timesHtml(count)}</li>`;
}

/** A step that did not work: its id, its outcome, the control, and one sentence on what to do. */
function notWorkedHtml(entry: EntryRecord, count: number): string {
  const what =
    entry.outcome === "refused"
      ? ENTRY_REFUSAL_TEXT[entry.reason ?? "gate"]
      : entry.outcome === "done"
        ? ENTRY_OUTCOME_TEXT.done
        : ENTRY_WHAT_TEXT[entry.outcome];
  const control = entry.control === undefined ? "" : ` ${controlNameHtml(entry.control)}`;
  return `<li><code dir="ltr">${esc(entry.id)}</code> · ${bi(ENTRY_OUTCOME_TEXT[entry.outcome])}${control} — ${bi(what)}${timesHtml(count)}</li>`;
}

/** A cover that stayed or came back: its photo, its page and journey, and the frame sentence when it is another site's. */
function coverHtml(cover: CoverRecord, photo: (file: string | null) => string): string {
  const element =
    cover.extent === "element" && cover.element !== null
      ? ` · <bdi dir="ltr">${esc(cover.element)}</bdi>`
      : "";
  const frame = cover.inFrame ? `<p class="warn">${bi(ENTRY_TEXT.coverFrame)}</p>` : "";
  const back = cover.returned ? `<p class="meta">${bi(ENTRY_TEXT.returned)}</p>` : "";
  return `<li>${photo(cover.photo)}<p>${bi(ENTRY_TEXT.page)} <bdi>${esc(cover.page ?? "—")}</bdi> · ${bi(ENTRY_TEXT.journey)} <bdi>${esc(cover.scenario ?? "—")}</bdi>${element}</p>${frame}${back}</li>`;
}

/** The prompts sentence: "The store showed 2 message boxes and asked for the location once. Meyar dismissed and refused them." */
function promptsHtml(prompts: PromptRecord): string {
  const dialogs = Object.values(prompts.dialogs).reduce((sum, count) => sum + count, 0);
  const { geolocation, notifications } = prompts.permissions;
  const said: Bilingual[] = [
    ...(dialogs > 0 ? [ENTRY_TEXT.promptsShowed(dialogs)] : []),
    ...(geolocation > 0 ? [ENTRY_TEXT.promptsLocation(geolocation)] : []),
    ...(notifications > 0 ? [ENTRY_TEXT.promptsNotifications(notifications)] : []),
  ];
  if (said.length === 0) return "";
  const dismissed =
    dialogs > 0 && geolocation + notifications > 0
      ? ENTRY_TEXT.promptsDismissed
      : dialogs > 0
        ? ENTRY_TEXT.promptsDismissedOnly
        : ENTRY_TEXT.promptsRefused;
  const lead = { en: "The store", ar: "المتجر" };
  const sentence = {
    en: `${lead.en} ${said.map((part) => part.en).join(" and ")}. ${dismissed.en}`,
    ar: `${lead.ar} ${said.map((part) => part.ar).join(" و")}. ${dismissed.ar}`,
  };
  return `<p>${bi(sentence)}</p>`;
}

/**
 * The entry section of a report or an exploration (spec 010, FR-033, FR-035): the steps taken, what did not work,
 * the covers that stayed or came back, and the prompts. Nothing at all when there is nothing to say.
 */
export function entrySectionHtml(
  facts: EntryFacts,
  photo: (file: string | null) => string,
): string {
  const records = facts.entry ?? [];
  const taken = countedBy(
    records.filter((entry) => entry.outcome === "done"),
    (entry) => [entry.kind, entry.id, entry.value ?? "", entry.control ?? ""].join("|"),
  );
  const notWorked = countedBy(
    records.filter((entry) => entry.outcome !== "done"),
    (entry) => [entry.outcome, entry.id, entry.reason ?? "", entry.control ?? ""].join("|"),
  );
  const covers = (facts.covers ?? []).filter((cover) => cover.handledBy === null || cover.returned);
  const prompts = facts.prompts === undefined ? "" : promptsHtml(facts.prompts);
  if (taken.length === 0 && notWorked.length === 0 && covers.length === 0 && prompts === "") {
    return "";
  }
  const takenList =
    taken.length === 0
      ? ""
      : `<ul>${taken.map((group) => takenHtml(group.item, group.count)).join("")}</ul>`;
  const notWorkedList =
    notWorked.length === 0
      ? ""
      : `<h3>${bi(ENTRY_TEXT.didNotWork)}</h3><ul>${notWorked.map((group) => notWorkedHtml(group.item, group.count)).join("")}</ul>`;
  const coversList =
    covers.length === 0
      ? ""
      : `<h3>${bi(ENTRY_TEXT.coversTitle)}</h3><ul class="covers">${covers.map((cover) => coverHtml(cover, photo)).join("")}</ul><p class="meta">${bi(ENTRY_TEXT.inspect)} <code dir="ltr">meyar inspect ${esc(facts.store)} --cover</code></p>`;
  return `<section class="entry"><h2>${bi(ENTRY_TEXT.heading)}</h2>${takenList}${notWorkedList}${coversList}${prompts}</section>`;
}

/** The country, language and store chosen on entry, for the head of the report beside its address (FR-033); nothing when none. */
export function chosenHeadHtml(entry: readonly EntryRecord[] | undefined): string {
  const chosen = countedBy(
    (entry ?? []).filter(
      (record) => record.outcome === "done" && record.kind !== "close" && record.value !== null,
    ),
    (record) => `${record.kind}|${record.value ?? ""}`,
  );
  if (chosen.length === 0) return "";
  const items = chosen
    .map(
      (group) =>
        `${bi(ENTRY_KIND_TEXT[group.item.kind])} <bdi dir="ltr">${esc(group.item.value ?? "")}</bdi>`,
    )
    .join(" · ");
  return `\n    <p class="meta">${bi(ENTRY_TEXT.chosenHead)}: ${items} · ${bi(ENTRY_TEXT.mayDepend)}</p>`;
}

/** A cover's photo from the report's evidence, or the words when there is none the page can show. */
export function coverPhotoHtml(
  file: string | null,
  evidence: ReadonlyMap<string, Uint8Array>,
): string {
  const bytes = file === null ? undefined : evidence.get(file);
  if (file === null || bytes === undefined || bytes.length > MAX_IMAGE_BYTES) {
    return `<p class="meta">${bi(ENTRY_TEXT.noPhoto)}</p>`;
  }
  return `<figure>${imageTag(file, bytes, file)}</figure>`;
}

/**
 * The store-text frame's style, added only to a page that shows the frame, so a report without store
 * text (every app report) keeps its bytes.
 */
const STORE_TEXT_STYLE = `
.store-text{border:2px dashed var(--warn);border-radius:.6rem;padding:.75rem 1rem;margin-top:2rem}
.store-text>h2{margin-top:0}.store-step h3{margin-top:.75rem}.calls{margin:.25rem 0;padding-inline-start:1.25rem}
`;

export const STYLE = `
:root{color-scheme:light dark;--bg:#fff;--fg:#1b1b1f;--mute:#5b5b66;--line:#d9d9e0;--card:#f7f7fa;--fail:#b00020;--pass:#0b6b3a;--warn:#8a5a00;--na:#555}
@media (prefers-color-scheme:dark){:root{--bg:#141418;--fg:#ececf1;--mute:#a4a4b0;--line:#34343c;--card:#1c1c22;--fail:#ff8a9a;--pass:#6fdc9c;--warn:#f0c060;--na:#aaa}}
*{box-sizing:border-box}body{margin:0;font:16px/1.55 system-ui,"Segoe UI",Tahoma,"Noto Naskh Arabic",sans-serif;background:var(--bg);color:var(--fg)}
main{max-width:60rem;margin:0 auto;padding:1.5rem 1rem 4rem}
html[lang=ar] [data-l=en],html[lang=en] [data-l=ar]{display:none}
h1{font-size:1.6rem;margin:0}h2{font-size:1.2rem;margin:2rem 0 .75rem}h3{font-size:1.05rem;margin:0}
.top{display:flex;flex-wrap:wrap;gap:1rem;justify-content:space-between;align-items:flex-start}
.meta{color:var(--mute);margin:.25rem 0;font-size:.95rem}
.lang button{margin-inline-end:.25rem}
button{font:inherit;padding:.35rem .8rem;border:1px solid var(--line);background:var(--card);color:var(--fg);border-radius:.4rem;cursor:pointer}
button:focus-visible,input:focus-visible,select:focus-visible,a:focus-visible{outline:3px solid #2a6df4;outline-offset:2px}
.summary{display:flex;flex-wrap:wrap;gap:1.5rem;align-items:center;background:var(--card);border:1px solid var(--line);border-radius:.6rem;padding:1rem;margin-top:1rem}
.score{font-size:3rem;font-weight:700;line-height:1}.score small{font-size:1rem;font-weight:400;color:var(--mute)}
.counts{display:flex;flex-wrap:wrap;gap:.5rem;list-style:none;margin:0;padding:0}
.counts li{border:1px solid var(--line);border-radius:.4rem;padding:.2rem .6rem}
.filters{display:flex;flex-wrap:wrap;gap:.5rem 1rem;align-items:center;margin:1.25rem 0 0;padding:.75rem;border:1px solid var(--line);border-radius:.6rem}
.filters label{white-space:nowrap}
select{font:inherit;padding:.25rem;background:var(--card);color:var(--fg);border:1px solid var(--line);border-radius:.3rem}
.result{border:1px solid var(--line);border-radius:.6rem;padding:.9rem 1rem;margin:.75rem 0;background:var(--card)}
.result header{display:flex;flex-wrap:wrap;gap:.4rem .6rem;align-items:center}
.result h3{flex-basis:100%}
.badge{font-weight:700;padding:.1rem .6rem;border-radius:.3rem;border:2px solid currentColor}
.badge.fail{color:var(--fail)}.badge.pass{color:var(--pass)}.badge.map_stale,.badge.could_not_test{color:var(--warn)}.badge.not_applicable{color:var(--na)}
.sev,.legal{font-size:.85rem;color:var(--mute);border:1px solid var(--line);border-radius:.3rem;padding:.05rem .45rem}
.facts{margin:.5rem 0;padding-inline-start:1.25rem}
figure{margin:.5rem 0}details{margin:.5rem 0}summary{cursor:pointer;color:var(--mute)}img{max-width:min(100%,26rem);height:auto;border:1px solid var(--line);border-radius:.4rem}figcaption{color:var(--mute);font-size:.9rem}
pre{white-space:pre-wrap;background:var(--bg);border:1px solid var(--line);padding:.6rem;border-radius:.4rem}
.copy .ok,.copy.done .idle{display:none}.copy.done .ok{display:inline}
table{border-collapse:collapse;width:100%}th,td{text-align:start;border-bottom:1px solid var(--line);padding:.35rem .5rem}
small{color:var(--mute);font-weight:400}
.scenario ol{margin:.25rem 0 1rem}
.android{margin-top:1rem}.warn{color:var(--warn);margin:.25rem 0}
footer{margin-top:3rem;color:var(--mute);font-size:.9rem}
@media print{button,.filters,.lang{display:none}.result{break-inside:avoid}}
`;

export const SCRIPT = `
(function(){
var root=document.documentElement;
document.querySelectorAll("[data-set-lang]").forEach(function(b){b.addEventListener("click",function(){var l=b.getAttribute("data-set-lang");root.lang=l;root.dir=l==="ar"?"rtl":"ltr";});});
var boxes=document.querySelectorAll("input[data-filter]");var group=document.getElementById("group-filter");
function apply(){var on={};boxes.forEach(function(b){on[b.getAttribute("data-filter")+":"+b.value]=b.checked;});
document.querySelectorAll(".result").forEach(function(r){r.hidden=!(on["status:"+r.dataset.status]!==false&&on["severity:"+r.dataset.severity]!==false&&(!group.value||group.value===r.dataset.group));});
document.querySelectorAll(".group").forEach(function(g){g.hidden=!g.querySelector(".result:not([hidden])");});}
boxes.forEach(function(b){b.addEventListener("change",apply);});if(group){group.addEventListener("change",apply);}
document.querySelectorAll("[data-copy]").forEach(function(b){b.addEventListener("click",function(){
var text=document.getElementById(b.getAttribute("data-copy")).textContent;
function done(){b.classList.add("done");setTimeout(function(){b.classList.remove("done");},1800);}
function fallback(){var a=document.createElement("textarea");a.value=text;document.body.appendChild(a);a.select();try{document.execCommand("copy");done();}catch(e){}document.body.removeChild(a);}
if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(text).then(done,fallback);}else{fallback();}
});});
})();
`;

/**
 * One offline HTML file: no network, photos embedded, Arabic and English together with a toggle.
 * Every piece of text is escaped, and what reaches the page is rule wording, fixed reasons, ids
 * and numbers; addresses the store tried to reach are shown as text and never as links.
 */
export function renderHtml(report: RunReport, options: HtmlOptions): string {
  const lang = ARABIC_FIRST(report) ? "ar" : "en";
  const { counts } = report;
  const notTested = counts.could_not_test + counts.map_stale;
  const groups = new Map<string, { result: RuleResult; index: number }[]>();
  report.results.forEach((result, index) => {
    const group = groupOf(result.ruleId);
    groups.set(group, [...(groups.get(group) ?? []), { result, index }]);
  });
  const present = STATUS_ORDER.filter((status) => counts[status] > 0);
  const statusBoxes = present
    .map(
      (status) =>
        `<label><input type="checkbox" data-filter="status" value="${status}" checked> ${bi(STATUS_LABEL[status])} (${counts[status]})</label>`,
    )
    .join("");
  const severityBoxes = (["blocker", "advice"] as const)
    .map(
      (severity) =>
        `<label><input type="checkbox" data-filter="severity" value="${severity}" checked> ${bi(SEVERITY_LABEL[severity])}</label>`,
    )
    .join("");
  const groupOptions = [...groups.keys()]
    .map(
      (group) =>
        `<option value="${esc(group)}">${esc(groupTitle(group).en)} / ${esc(groupTitle(group).ar)}</option>`,
    )
    .join("");
  const sections = [...groups]
    .map(([group, entries]) => {
      const sorted = [...entries].sort(
        (a, b) => STATUS_ORDER.indexOf(a.result.status) - STATUS_ORDER.indexOf(b.result.status),
      );
      return `<section class="group" data-group="${esc(group)}"><h2>${bi(groupTitle(group))}</h2>${sorted
        .map(({ result, index }) => resultHtml(result, index, report, options))
        .join("\n")}</section>`;
    })
    .join("\n");
  const partial = partialText(report.choice);
  const storeText =
    options.signals === undefined || options.signals === null
      ? ""
      : storeTextFrameHtml(options.signals);
  return `<!doctype html>
<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Meyar · معيار${partial === null ? "" : ` · ${esc(partial.en)} · ${esc(partial.ar)}`}</title>
<style>${STYLE}${storeText === "" ? "" : STORE_TEXT_STYLE}</style>
</head>
<body>
<main>
<div class="top">
  <div>
    <h1>${bi(UI.title)}</h1>
    <p class="meta">${bi(UI.store)}: <bdi dir="ltr">${esc(report.store)}</bdi></p>${chosenHeadHtml(report.entry)}
    <p class="meta">${bi(UI.pack)}: <bdi dir="ltr">${esc(report.pack.id)} ${esc(report.pack.version)}</bdi> · ${bi(UI.profile)}: <bdi>${esc(profileText(report.profile))}</bdi></p>${
      report.persona === undefined
        ? ""
        : `\n    <p class="meta">${bi(PERSONA_LABEL)}: <bdi>${bi(personaText(report.persona))}</bdi></p>`
    }
    <p class="meta">${bi(UI.date)}: <bdi>${esc(report.generatedAt.slice(0, 16).replace("T", " "))} UTC</bdi> · Meyar <bdi>${esc(report.tool.version)}</bdi> · <bdi>${esc(report.reportVersion)}</bdi></p>
  </div>
  <div class="lang"><button type="button" data-set-lang="ar" lang="ar">العربية</button><button type="button" data-set-lang="en" lang="en">English</button></div>
</div>
${unconfirmedHtml(report)}${approvalsHtml(report)}${appHeaderHtml(report)}
<div class="summary">
  <div>${partial === null ? "" : `<p class="warn">${bi(partial)}</p>`}${
    report.score === null
      ? `<p class="meta">${bi(UI.scoreNone)}</p>`
      : `<div class="score"><bdi>${report.score}</bdi> <small>/ 100</small></div>`
  }<p class="meta">${bi(UI.scoreHow)}</p></div>
  <ul class="counts">${STATUS_ORDER.map((status) => `<li>${bi(STATUS_LABEL[status])}: <bdi>${counts[status]}</bdi></li>`).join("")}<li>${bi(UI.coverage)}: <bdi>${notTested}</bdi></li></ul>
</div>
${stoppedHtml(report.steps)}${ordersHtml(report)}${options.diff === null ? "" : diffHtml(options.diff)}${entrySectionHtml(
  { store: report.store, entry: report.entry, covers: report.covers, prompts: report.prompts },
  (file) => coverPhotoHtml(file, options.evidence),
)}
<div class="filters" role="group" aria-label="${esc(UI.filters.en)}">
  <strong>${bi(UI.filters)}</strong>${statusBoxes}${severityBoxes}
  <select id="group-filter" aria-label="${esc(UI.allGroups.en)}"><option value="">${esc(UI.allGroups.en)} / ${esc(UI.allGroups.ar)}</option>${groupOptions}</select>
</div>
${isAppReport(report) && signedIn(report) ? `<p class="meta">${bi(ANDROID_TEXT.photoLine)}</p>` : ""}
${chainsHtml(report)}${sections}
${notChosenHtml(report.notChosen)}${stepsHtml(report)}${storeText}
${isAppReport(report) ? leftAppHtml(report) : ""}${wallsHtml(report)}
${safetyHtml(report)}
<footer><p>${bi(NOT_LEGAL_ADVICE)}</p></footer>
</main>
${advisoryNotUsedBlock()}
<script>${SCRIPT}</script>
</body>
</html>
`;
}
