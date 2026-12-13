import path from "node:path";
import { z } from "zod";
import { STAGES, type Stage } from "../profile.js";
import { writeFileAtomic } from "../report/files.js";
import { bi, esc, SCRIPT, STYLE } from "../report/html.js";
import {
  amountText,
  type Bilingual,
  CHAIN_TEXT,
  chainLineText,
  describeResult,
  STATUS_LABEL,
  TRACKING_TEXT,
} from "../report/text.js";
import { type ChainLine, RESULT_STATUSES, type RuleResult } from "../run/types.js";

// Spec 010 (US8, FR-064, FR-065, W-S6, W-S10): the report of a watched journey. It is its own report: no score, never
// compared with a run, and the person's word is marked as theirs. Arabic here is a draft for the owner's review, like the
// other Arabic tables in report/text.ts.

export const WATCHED_JSON_FILE = "watched.json";
export const WATCHED_HTML_FILE = "watched.html";
export const WATCHED_DIR = "meyar-watched";
/** Written beside the two files, so git ignores the folder as the research folder does (the same `*` line). */
const IGNORE_FILE = ".gitignore";
const IGNORE_BODY = "*\n";

export type WatchedEnding = "completed" | "closed" | "time_limit" | "left_site";
export type WatchedWord = "yes" | "no" | "not_answered";
/** Where the walk handed the window over: at the payment step, at the checkout page, or at the first page (no journey). */
export type WatchedWhere = "payment" | "checkout" | "first_page";

export interface WatchedFacts {
  readonly generatedAt: string;
  readonly toolVersion: string;
  readonly store: { readonly host: string };
  readonly profile: { readonly countries: readonly string[]; readonly stage: Stage | null };
  /** The currency is the pack's, as a run's report holds it: the total is written in it. */
  readonly pack: { readonly id: string; readonly version: string; readonly currency: string };
  /** null: the window was handed over at the first page. */
  readonly journey: { readonly id: string; readonly title: string } | null;
  /** null with no journey. */
  readonly handedOverAt: { readonly step: number; readonly verb: string } | null;
  readonly where: WatchedWhere;
  /** The steps Meyar walked. */
  readonly steps: readonly {
    readonly index: number;
    readonly verb: string;
    readonly outcome: string;
  }[];
  readonly end: {
    readonly how: "closed" | "time_limit";
    readonly leftStore: boolean;
    readonly cameBack: boolean;
    readonly popupsRefused: number;
  };
  readonly word: WatchedWord;
  /** In halalas, read just before the handover; null when it could not be read. */
  readonly total: { readonly halalas: number } | null;
  /** The plan's events and chains, judged for this journey. */
  readonly results: readonly RuleResult[];
  /** The plan's chains; empty when the plan has none. */
  readonly chains: readonly ChainLine[];
  readonly notInJourney: number;
}

export interface WatchedReport {
  readonly reportVersion: "1.0";
  readonly kind: "watched";
  readonly generatedAt: string;
  readonly toolVersion: string;
  readonly store: { readonly host: string };
  readonly profile: { readonly countries: readonly string[]; readonly stage: Stage | null };
  readonly pack: { readonly id: string; readonly version: string; readonly currency: string };
  readonly journey: { readonly id: string; readonly title: string } | null;
  readonly handedOverAt: { readonly step: number; readonly verb: string } | null;
  readonly where: WatchedWhere;
  readonly steps: readonly {
    readonly index: number;
    readonly verb: string;
    readonly outcome: string;
  }[];
  readonly end: WatchedFacts["end"];
  /** The person's word. Meyar did not see it: it is marked as theirs wherever it is shown. */
  readonly order_completed_by_word: WatchedWord;
  readonly ending: WatchedEnding;
  readonly total: { readonly halalas: number } | null;
  readonly results: readonly RuleResult[];
  readonly chains: readonly ChainLine[];
  readonly notInJourney: number;
}

const WORD_CODE = /^[a-z_]{1,40}$/u;
const SHORT = z.string().max(200);
const BILINGUAL = z.object({ ar: z.string().max(300), en: z.string().max(300) }).strict();

const ResultSchema = z
  .object({
    ruleId: z.string().min(1).max(200),
    title: BILINGUAL,
    severity: z.enum(["blocker", "advice"]),
    status: z.enum(RESULT_STATUSES),
    reason: z.string().max(64).nullable(),
    measured: z
      .object({
        element: SHORT,
        value: z.number().nullable(),
        as: z.string().max(32),
      })
      .strict()
      .nullable(),
    expected: z
      .object({
        comparison: z.enum(["equals", "not_equals", "at_least", "at_most"]),
        value: z.number(),
        tolerance: z.number(),
      })
      .strict()
      .nullable(),
    elements: z.array(SHORT).max(50),
    scenario: SHORT.nullable(),
    legal: z.boolean(),
    source: z.string().max(300).nullable(),
    tracking: z
      .object({
        platform: z.string().max(32),
        name: SHORT,
        verdict: z.string().max(32).nullable(),
        param: SHORT.nullable(),
        occurrences: z
          .object({ judged: z.number().int().min(0), passed: z.number().int().min(0) })
          .strict(),
        decidedBy: z
          .object({ scenario: SHORT, step: z.number().int().min(0) })
          .strict()
          .nullable(),
        accounts: z.number().int().min(0).optional(),
        chain: SHORT.optional(),
        stoppedAt: z
          .object({
            scenario: SHORT,
            step: z.number().int().min(0),
            verb: z.string().max(64),
            element: SHORT.nullable(),
            reason: z.string().max(64).nullable(),
          })
          .strict()
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

/**
 * The strict schema of watched.json: a report with any other field is refused, so a score, a page or a picture cannot be
 * written by accident (W-S10). It runs before every write.
 */
export const WatchedSchema = z
  .object({
    reportVersion: z.literal("1.0"),
    kind: z.literal("watched"),
    generatedAt: z.string().min(1).max(64),
    toolVersion: z.string().min(1).max(32),
    store: z.object({ host: z.string().min(1).max(253) }).strict(),
    profile: z
      .object({ countries: z.array(z.string().max(8)).max(20), stage: z.enum(STAGES).nullable() })
      .strict(),
    pack: z
      .object({ id: z.string().max(100), version: z.string().max(64), currency: z.string().max(8) })
      .strict(),
    journey: z
      .object({ id: z.string().max(100), title: z.string().max(300) })
      .strict()
      .nullable(),
    handedOverAt: z
      .object({ step: z.number().int().min(0), verb: z.string().regex(WORD_CODE) })
      .strict()
      .nullable(),
    where: z.enum(["payment", "checkout", "first_page"]),
    steps: z
      .array(
        z
          .object({
            index: z.number().int().min(0),
            verb: z.string().regex(WORD_CODE),
            outcome: z.string().regex(WORD_CODE),
          })
          .strict(),
      )
      .max(500),
    end: z
      .object({
        how: z.enum(["closed", "time_limit"]),
        leftStore: z.boolean(),
        cameBack: z.boolean(),
        popupsRefused: z.number().int().min(0),
      })
      .strict(),
    order_completed_by_word: z.enum(["yes", "no", "not_answered"]),
    ending: z.enum(["completed", "closed", "time_limit", "left_site"]),
    total: z
      .object({ halalas: z.number().int().min(0) })
      .strict()
      .nullable(),
    results: z.array(ResultSchema).max(500),
    chains: z
      .array(z.object({ id: SHORT, first: SHORT, links: z.array(SHORT).max(50) }).strict())
      .max(50),
    notInJourney: z.number().int().min(0),
  })
  .strict();

/** How the journey ended, first match wins: left, completed, time limit, closed. */
function endingOf(facts: WatchedFacts): WatchedEnding {
  if (facts.end.leftStore && !facts.end.cameBack) return "left_site";
  if (facts.word === "yes") return "completed";
  if (facts.end.how === "time_limit") return "time_limit";
  return "closed";
}

/** The watched report of one journey: the facts, and how it ended. Keeps nothing the schema does not list. */
export function watchedReport(facts: WatchedFacts): WatchedReport {
  return {
    reportVersion: "1.0",
    kind: "watched",
    generatedAt: facts.generatedAt,
    toolVersion: facts.toolVersion,
    store: { host: facts.store.host },
    profile: { countries: [...facts.profile.countries], stage: facts.profile.stage },
    pack: { ...facts.pack },
    journey: facts.journey === null ? null : { ...facts.journey },
    handedOverAt: facts.handedOverAt === null ? null : { ...facts.handedOverAt },
    where: facts.where,
    steps: facts.steps.map((step) => ({ ...step })),
    end: { ...facts.end },
    order_completed_by_word: facts.word,
    ending: endingOf(facts),
    total: facts.total === null ? null : { halalas: facts.total.halalas },
    results: [...facts.results],
    chains: facts.chains.map((chain) => ({ ...chain, links: [...chain.links] })),
    notInJourney: facts.notInJourney,
  };
}

/**
 * The fixed words of a watched report, in Arabic and English. Only these, the pack's titles and the store's host and
 * numbers reach a file; no text the store showed.
 */
export const WATCHED_TEXT = {
  title: { ar: "رحلة أكملها شخص", en: "Watched journey" },
  placed: {
    ar: "وصل معيار إلى خطوة الدفع، ثم أتمّ شخص الطلب.",
    en: "Meyar walked to the payment step. A person placed the order.",
  },
  handedOver: {
    ar: "وصل معيار إلى خطوة الدفع، ثم سلّم النافذة إلى شخص.",
    en: "Meyar walked to the payment step, then handed the window to a person.",
  },
  placedCheckout: {
    ar: "وصل معيار إلى صفحة إتمام الطلب، ثم أتمّ شخص الطلب.",
    en: "Meyar walked to the checkout page. A person placed the order.",
  },
  handedOverCheckout: {
    ar: "وصل معيار إلى صفحة إتمام الطلب، ثم سلّم النافذة إلى شخص.",
    en: "Meyar walked to the checkout page, then handed the window to a person.",
  },
  noJourney: {
    ar: "فتح معيار المتجر وسلّم النافذة إلى شخص عند صفحته الأولى.",
    en: "Meyar opened the store and handed the window to a person at its first page.",
  },
  handedOverAt: (at: { readonly step: number; readonly verb: string }): Bilingual => ({
    ar: `سُلّمت النافذة عند الخطوة ${at.step} (${at.verb})`,
    en: `Handed over at step ${at.step} (${at.verb})`,
  }),
  wordNote: {
    ar: "هذا قول الشخص. لم يتحقق منه معيار.",
    en: "This is the person's word. Meyar did not see it.",
  },
  word: { ar: "اكتمل الطلب (بحسب قول الشخص)", en: "Order completed (the person's word)" },
  wordValue: {
    yes: { ar: "نعم", en: "yes" },
    no: { ar: "لا", en: "no" },
    not_answered: { ar: "لا إجابة", en: "not answered" },
  } satisfies Record<WatchedWord, Bilingual>,
  journey: { ar: "الرحلة", en: "Journey" },
  store: { ar: "المتجر", en: "Store" },
  profile: { ar: "ملف المشروع", en: "Project profile" },
  pack: { ar: "الحزمة", en: "Pack" },
  date: { ar: "التاريخ", en: "Date" },
  total: { ar: "الإجمالي قبل التسليم", en: "Total before the handover" },
  totalUnread: { ar: "تعذّرت قراءة الإجمالي", en: "The total could not be read" },
  leftStore: { ar: "غادر الدفعُ المتجر", en: "The payment left the store" },
  back: { ar: "وعاد إلى المتجر", en: "it came back to the store" },
  notBack: { ar: "ولم يعد إلى المتجر", en: "it did not come back to the store" },
  popups: (count: number): Bilingual => ({
    ar: `النوافذ المنبثقة التي رُفضت: ${count}`,
    en: `${count} pop-up window${count === 1 ? "" : "s"} refused`,
  }),
  steps: { ar: "الخطوات التي نفّذها معيار", en: "Steps Meyar walked" },
  results: { ar: "نتائج التتبع", en: "Tracking results" },
  chains: CHAIN_TEXT.title,
  notInJourney: (count: number): Bilingual => ({
    ar: `أحداث وسلاسل في الخطة لا تخص هذه الرحلة: ${count}`,
    en: `Events and chains of the plan that are not in this journey: ${count}`,
  }),
  ending: { ar: "الانتهاء", en: "Ending" },
  endings: {
    completed: { ar: "اكتملت الرحلة", en: "completed" },
    closed: { ar: "أُغلقت النافذة", en: "closed" },
    time_limit: { ar: "انتهى الحد الزمني", en: "time limit" },
    left_site: { ar: "غادرت الرحلة المتجر ولم تعد", en: "left the store and did not return" },
  } satisfies Record<WatchedEnding, Bilingual>,
  footer: { ar: "أُنشئ بواسطة معيار", en: "Made by Meyar" },
} as const;

/** The sentence about the handover, whatever the ending, in both languages. */
function walkedSentence(report: WatchedReport): Bilingual {
  if (report.journey === null) return WATCHED_TEXT.noJourney;
  const checkout = report.where === "checkout";
  if (report.order_completed_by_word === "yes") {
    return checkout ? WATCHED_TEXT.placedCheckout : WATCHED_TEXT.placed;
  }
  return checkout ? WATCHED_TEXT.handedOverCheckout : WATCHED_TEXT.handedOver;
}

/** The total as the run's reports write money; the words when it could not be read. */
function totalText(report: WatchedReport, lang: "ar" | "en"): string {
  if (report.total === null) return WATCHED_TEXT.totalUnread[lang];
  return amountText(report.total.halalas / 100, report.pack.currency, lang);
}

function bilingualTotal(report: WatchedReport): Bilingual {
  return { ar: totalText(report, "ar"), en: totalText(report, "en") };
}

function dateText(generatedAt: string): string {
  return `${generatedAt.slice(0, 16).replace("T", " ")} UTC`;
}

function stepsHtml(report: WatchedReport): string {
  if (report.steps.length === 0) return "";
  const items = report.steps
    .map(
      (step) =>
        `<li><bdi dir="ltr">${esc(String(step.index))} · ${esc(step.verb)}</bdi> · <code>${esc(step.outcome)}</code></li>`,
    )
    .join("");
  return `<section><h2>${bi(WATCHED_TEXT.steps)}</h2><ol>${items}</ol></section>`;
}

/** What a result says beside its status: the run's own sentences, and the detail that failed by its name. */
function resultLines(result: RuleResult, currency: string): readonly Bilingual[] {
  const ar = describeResult(result, currency, "ar");
  const lines = describeResult(result, currency, "en").map((en, at) => ({ ar: ar[at] ?? "", en }));
  const { tracking } = result;
  if (tracking?.verdict === "fail_param" && tracking.param !== null) {
    const { paramOf } = TRACKING_TEXT;
    lines.push({
      ar: `${paramOf.ar}: ${tracking.param}`,
      en: `${paramOf.en}: ${tracking.param}`,
    });
  }
  return lines;
}

function resultsHtml(report: WatchedReport): string {
  if (report.results.length === 0) return "";
  const items = report.results
    .map(
      (result) =>
        `<div class="result"><h3>${bi(result.title)}</h3><p class="meta"><bdi dir="ltr">${esc(result.ruleId)}</bdi> · ${bi(STATUS_LABEL[result.status])}</p>${resultLines(
          result,
          report.pack.currency,
        )
          .map((line) => `<p>${bi(line)}</p>`)
          .join("")}</div>`,
    )
    .join("");
  return `<section class="results"><h2>${bi(WATCHED_TEXT.results)}</h2>${items}</section>`;
}

function chainsHtml(report: WatchedReport): string {
  const blocks = report.chains.flatMap((chain) => {
    const line = chainLineText(chain, report.results);
    return line === null
      ? []
      : [
          `<div class="chain"><h3><code dir="ltr">${esc(chain.id)}</code></h3><p class="meta"><bdi>${bi(line)}</bdi></p></div>`,
        ];
  });
  return blocks.length === 0
    ? ""
    : `<section class="chains"><h2>${bi(WATCHED_TEXT.chains)}</h2>${blocks.join("")}</section>`;
}

function leftStoreHtml(report: WatchedReport): string {
  const lines: string[] = [];
  if (report.end.leftStore) {
    const back = report.end.cameBack ? WATCHED_TEXT.back : WATCHED_TEXT.notBack;
    lines.push(`<p>${bi(WATCHED_TEXT.leftStore)}, ${bi(back)}.</p>`);
  }
  if (report.end.popupsRefused > 0) {
    lines.push(`<p class="meta">${bi(WATCHED_TEXT.popups(report.end.popupsRefused))}</p>`);
  }
  return lines.join("");
}

/**
 * The watched report as one offline page: no script from outside, no request, no picture. Both languages are in
 * the page with a toggle; every text is escaped.
 */
export function renderWatchedHtml(report: WatchedReport): string {
  const journey =
    report.journey === null
      ? ""
      : `<p>${bi(WATCHED_TEXT.journey)}: <bdi>${esc(report.journey.title)}</bdi></p>`;
  const word = `<p>${bi(WATCHED_TEXT.word)}: <strong>${bi(WATCHED_TEXT.wordValue[report.order_completed_by_word])}</strong></p>`;
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Meyar · معيار · Watched journey</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<div class="top">
  <div>
    <h1>${bi(WATCHED_TEXT.title)}</h1>
    <p class="meta">${bi(WATCHED_TEXT.store)}: <bdi dir="ltr">${esc(report.store.host)}</bdi></p>
    <p class="meta">${bi(WATCHED_TEXT.profile)}: <bdi dir="ltr">${esc(report.profile.countries.join(", "))}${report.profile.stage === null ? "" : ` · ${esc(report.profile.stage)}`}</bdi></p>
    <p class="meta">${bi(WATCHED_TEXT.pack)}: <bdi dir="ltr">${esc(report.pack.id)} ${esc(report.pack.version)}</bdi></p>
    <p class="meta">${bi(WATCHED_TEXT.date)}: <bdi>${esc(dateText(report.generatedAt))}</bdi> · Meyar <bdi>${esc(report.toolVersion)}</bdi></p>
  </div>
  <div class="lang"><button type="button" data-set-lang="ar" lang="ar">العربية</button><button type="button" data-set-lang="en" lang="en">English</button></div>
</div>
<div class="summary">
  ${journey}
  <p>${bi(walkedSentence(report))}</p>
  ${report.handedOverAt === null ? "" : `<p class="meta">${bi(WATCHED_TEXT.handedOverAt(report.handedOverAt))}</p>`}
  ${word}
  <p class="meta">${bi(WATCHED_TEXT.wordNote)}</p>
  <p>${bi(WATCHED_TEXT.total)}: <bdi dir="ltr">${bi(bilingualTotal(report))}</bdi></p>
  ${leftStoreHtml(report)}
  <p>${bi(WATCHED_TEXT.ending)}: <strong>${bi(WATCHED_TEXT.endings[report.ending])}</strong></p>
  ${report.notInJourney === 0 ? "" : `<p class="meta">${bi(WATCHED_TEXT.notInJourney(report.notInJourney))}</p>`}
</div>
${stepsHtml(report)}${resultsHtml(report)}${chainsHtml(report)}
<footer><p>${bi(WATCHED_TEXT.footer)}</p></footer>
</main>
<script>${SCRIPT}</script>
</body>
</html>
`;
}

/** Writes watched.json, watched.html and the folder's .gitignore, each atomically. Refuses a report the schema rejects. */
export async function writeWatched(
  dir: string,
  report: WatchedReport,
): Promise<{ readonly json: string; readonly html: string }> {
  const checked = WatchedSchema.safeParse(report);
  if (!checked.success) {
    const issue = checked.error.issues[0];
    throw new Error(
      `The watched report is not in the watched format: ${issue?.path.join(".") ?? ""} ${issue?.message ?? ""}`.trim(),
    );
  }
  const json = path.join(dir, WATCHED_JSON_FILE);
  const html = path.join(dir, WATCHED_HTML_FILE);
  await writeFileAtomic(path.join(dir, IGNORE_FILE), IGNORE_BODY);
  await writeFileAtomic(json, `${JSON.stringify(report, null, 2)}\n`);
  await writeFileAtomic(html, renderWatchedHtml(report));
  return { json, html };
}

/** The terminal's lines, in English: the same facts as the page, with the person's word marked as theirs. */
export function watchedText(report: WatchedReport): string {
  const lines: string[] = [];
  lines.push(
    report.journey === null
      ? `${WATCHED_TEXT.title.en}: no journey, handed over at the first page`
      : `${WATCHED_TEXT.title.en}: ${report.journey.title}`,
  );
  lines.push(walkedSentence(report).en);
  if (report.handedOverAt !== null) {
    lines.push(WATCHED_TEXT.handedOverAt(report.handedOverAt).en);
  }
  lines.push(
    `${WATCHED_TEXT.word.en}: ${WATCHED_TEXT.wordValue[report.order_completed_by_word].en}`,
  );
  lines.push(WATCHED_TEXT.wordNote.en);
  lines.push(`${WATCHED_TEXT.total.en}: ${bilingualTotal(report).en}`);
  if (report.end.leftStore) {
    const back = report.end.cameBack ? WATCHED_TEXT.back.en : WATCHED_TEXT.notBack.en;
    lines.push(`${WATCHED_TEXT.leftStore.en}, ${back}.`);
  }
  if (report.end.popupsRefused > 0) lines.push(WATCHED_TEXT.popups(report.end.popupsRefused).en);
  lines.push(`${WATCHED_TEXT.ending.en}: ${WATCHED_TEXT.endings[report.ending].en}`);
  for (const result of report.results) {
    lines.push(`${result.ruleId}: ${STATUS_LABEL[result.status].en}`);
    for (const line of resultLines(result, report.pack.currency)) lines.push(`  ${line.en}`);
  }
  for (const chain of report.chains) {
    const line = chainLineText(chain, report.results);
    if (line !== null) lines.push(`${chain.id}: ${line.en}`);
  }
  if (report.notInJourney > 0) lines.push(WATCHED_TEXT.notInJourney(report.notInJourney).en);
  return `${lines.join("\n")}\n`;
}

/** 1 when a result failed, else 0. A watched report has no score to read. */
export function watchedExitCode(report: WatchedReport): 0 | 1 {
  return report.results.some((result) => result.status === "fail") ? 1 : 0;
}
