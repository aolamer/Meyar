import path from "node:path";
import type { EvidenceFiles } from "./evidence.js";
import {
  DECIDED_BY_MEANINGS,
  DECIDED_BY_WORDS,
  formatCost,
  formatDuration,
  LIMIT_WORDS,
  NO_LIMIT_WORD,
  PAYMENT_OUTCOME_WORDS,
  REASON_WORDS,
  SEVERITY_WORDS,
  STATUS_WORDS,
  UI_LABELS,
  VERDICT_MEANINGS,
  VERDICT_WORDS,
} from "./messages.js";
import type {
  BilingualText,
  CheckResult,
  CheckStatus,
  Evidence,
  PaymentAttempt,
  ScanReport,
} from "./model.js";

const CONTENT_SECURITY_POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'";

const IMAGE_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

const STYLE = `
body{margin:0;background:#f4f5f7;color:#1c2330;font-family:"Noto Naskh Arabic","Noto Sans Arabic","Segoe UI",Tahoma,Arial,sans-serif;line-height:1.7}
.lang-input{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
main{max-width:940px;margin:0 auto;padding:16px 16px 48px;direction:rtl;text-align:start}
#lang-en:checked ~ main{direction:ltr}
#lang-en:checked ~ main [lang="ar"]{display:none}
#lang-ar:checked ~ main [lang="en"]{display:none}
#lang-ar:checked ~ main .lang-switch label[for="lang-ar"],#lang-en:checked ~ main .lang-switch label[for="lang-en"]{font-weight:700;text-decoration:underline}
#lang-ar:focus-visible ~ main .lang-switch label[for="lang-ar"],#lang-en:focus-visible ~ main .lang-switch label[for="lang-en"]{outline:3px solid #2b6cb0;outline-offset:2px}
.lang-switch{display:flex;gap:16px;justify-content:flex-end}
.lang-switch label{cursor:pointer;color:#2b6cb0}
h1{font-size:1.5em;margin:8px 0}
h3{margin:0 0 4px;font-size:1.1em}
h4{margin:12px 0 4px;font-size:.95em;color:#4b5563}
.verdict{display:inline-block;padding:6px 14px;border-radius:8px;font-size:1.15em;background:#e5e7eb}
.verdict-ready{background:#d1f0dc;color:#14532d}
.verdict-not_ready{background:#fde2e0;color:#7a1510}
.verdict-incomplete{background:#fdf0c7;color:#6b4a00}
.warning{background:#fdf0c7;border-radius:8px;padding:8px 12px}
.notice{color:#4b5563;font-size:.95em}
.card{background:#fff;border:1px solid #d6dae1;border-radius:10px;padding:12px 16px;margin:12px 0}
.rule{border-inline-start:6px solid #9ca3af}
.status-pass{border-inline-start-color:#1e7b46}
.status-fail{border-inline-start-color:#b42318}
.status-could_not_test{border-inline-start-color:#9a6700}
.badge{display:inline-block;padding:0 8px;border-radius:999px;background:#eef1f5;font-size:.9em;margin-inline-end:4px}
.hint{color:#4b5563;font-size:.95em}
.reason{background:#f5f7fa;border-radius:8px;padding:6px 10px}
img{display:block;max-width:100%;height:auto;border:1px solid #c9ced6;border-radius:6px;margin:6px 0}
figure{margin:8px 0}
figcaption{font-size:.9em;color:#4b5563}
.missing{color:#6b7280;font-style:italic}
code,.ltr{direction:ltr;unicode-bidi:isolate;overflow-wrap:anywhere}
dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:8px 0}
dt{font-weight:600}
dd{margin:0}
details{margin-top:8px}
ul{padding-inline-start:20px}
`;

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Escapes text for an HTML text node or a quoted attribute. Every value from the store or the model goes through this. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/gu, (character) => ESCAPES[character] ?? character);
}

/** The address as a link when it is http or https; otherwise plain text. */
function addressLink(value: string): string {
  const text = escapeHtml(value);
  let url: URL | null = null;
  try {
    url = new URL(value.trim());
  } catch {
    url = null;
  }
  if (url === null || (url.protocol !== "http:" && url.protocol !== "https:")) {
    return `<span class="ltr">${text}</span>`;
  }
  return `<a class="ltr" href="${escapeHtml(url.href)}" rel="noopener noreferrer">${text}</a>`;
}

/** Both languages of one piece of text; the stylesheet shows the one chosen by the toggle. */
function bilingual(text: BilingualText): string {
  return `<span lang="ar" dir="rtl">${escapeHtml(text.ar)}</span><span lang="en" dir="ltr">${escapeHtml(text.en)}</span>`;
}

function imageSource(file: string, files: EvidenceFiles): string | null {
  const mime = IMAGE_TYPES[path.extname(file).toLowerCase()];
  const bytes = files.get(file);
  if (mime === undefined || bytes === undefined) return null;
  return `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
}

function row(label: BilingualText, value: string): string {
  return `<dt>${bilingual(label)}</dt><dd>${value}</dd>`;
}

function renderEvidence(item: Evidence, files: EvidenceFiles): string {
  const label = bilingual(item.label);
  const page = item.pageUrl === "" ? "" : `<p class="hint">${addressLink(item.pageUrl)}</p>`;
  if (item.type === "screenshot") {
    const source = item.file === undefined ? null : imageSource(item.file, files);
    const image =
      source === null
        ? `<p class="missing">${bilingual(UI_LABELS.imageMissing)}</p>`
        : `<img src="${escapeHtml(source)}" alt="${escapeHtml(`${item.label.ar} / ${item.label.en}`)}">`;
    return `<figure>${image}<figcaption>${label}</figcaption></figure>${page}`;
  }
  if (item.type === "value") {
    return `<p>${label}: <bdi class="ltr">${escapeHtml(item.value ?? "")}</bdi></p>${page}`;
  }
  return `<p>${label}: ${addressLink(item.value ?? item.pageUrl)}</p>`;
}

function renderFacts(facts: Record<string, unknown>): string {
  const entries = Object.entries(facts);
  if (entries.length === 0) return "";
  const items = entries
    .map(
      ([key, value]) =>
        `<dt><code>${escapeHtml(key)}</code></dt><dd><code>${escapeHtml(JSON.stringify(value) ?? "")}</code></dd>`,
    )
    .join("");
  return `<details><summary>${bilingual(UI_LABELS.details)}</summary><dl>${items}</dl></details>`;
}

function renderResult(result: CheckResult, files: EvidenceFiles): string {
  const decided =
    result.decidedBy === undefined
      ? ""
      : `<p><strong>${bilingual(DECIDED_BY_WORDS[result.decidedBy])}</strong> ${bilingual(DECIDED_BY_MEANINGS[result.decidedBy])}</p>`;
  const reason =
    result.reason === undefined
      ? ""
      : `<div class="reason"><p><strong>${bilingual(UI_LABELS.reason)}:</strong> ${bilingual(REASON_WORDS[result.reason].meaning)}</p><p><strong>${bilingual(UI_LABELS.whatYouCanDo)}:</strong> ${bilingual(REASON_WORDS[result.reason].action)}</p></div>`;
  const evidence =
    result.evidence.length === 0
      ? ""
      : `<h4>${bilingual(UI_LABELS.evidence)}</h4>${result.evidence.map((item) => renderEvidence(item, files)).join("")}`;
  return `<section class="card rule status-${escapeHtml(result.status)}" id="rule-${escapeHtml(result.ruleId)}">
<header>
<h3>${bilingual(result.title)}</h3>
<p><span class="badge">${bilingual(STATUS_WORDS[result.status])}</span><span class="badge">${bilingual(SEVERITY_WORDS[result.severity])}</span><code>${escapeHtml(result.ruleId)}</code></p>
</header>
<p>${bilingual(result.summary)}</p>
${decided}
${reason}
<p><strong>${bilingual(UI_LABELS.fix)}:</strong> ${bilingual(result.fix)}</p>
${evidence}
${result.facts === undefined ? "" : renderFacts(result.facts)}
</section>`;
}

function renderPayment(attempt: PaymentAttempt): string {
  const rows = [
    row(UI_LABELS.testPayment, bilingual(PAYMENT_OUTCOME_WORDS[attempt.outcome])),
    row(UI_LABELS.recordedAt, `<span class="ltr">${escapeHtml(attempt.recordedAt)}</span>`),
  ];
  if (attempt.submittedAt !== undefined) {
    rows.push(
      row(UI_LABELS.submittedAt, `<span class="ltr">${escapeHtml(attempt.submittedAt)}</span>`),
    );
  }
  if (attempt.orderReference !== undefined) {
    rows.push(row(UI_LABELS.orderReference, `<code>${escapeHtml(attempt.orderReference)}</code>`));
  }
  rows.push(row(UI_LABELS.address, addressLink(attempt.pageUrl)));
  return `<section class="card"><h2>${bilingual(UI_LABELS.testPayment)}</h2><dl>${rows.join("")}</dl></section>`;
}

function renderUsage(report: ScanReport): string {
  const { usage } = report;
  const limit = usage.limitReached === null ? NO_LIMIT_WORD : LIMIT_WORDS[usage.limitReached];
  const rows = [
    row(UI_LABELS.model, `<code>${escapeHtml(usage.model)}</code>`),
    row(UI_LABELS.requests, String(usage.requests)),
    row(UI_LABELS.inputTokens, String(usage.inputTokens)),
    row(UI_LABELS.cacheWriteTokens, String(usage.cacheWriteTokens)),
    row(UI_LABELS.cacheReadTokens, String(usage.cacheReadTokens)),
    row(UI_LABELS.outputTokens, String(usage.outputTokens)),
    row(UI_LABELS.cost, bilingual(formatCost(usage.estimatedCostUsd))),
    row(UI_LABELS.limitReached, bilingual(limit)),
    row(UI_LABELS.duration, bilingual(formatDuration(report.durationSeconds))),
  ];
  return `<section class="card"><h2>${bilingual(UI_LABELS.usage)}</h2><dl>${rows.join("")}</dl></section>`;
}

function renderCounts(results: readonly CheckResult[]): string {
  const statuses: CheckStatus[] = ["pass", "fail", "could_not_test"];
  return statuses
    .map((status) => {
      const count = results.filter((result) => result.status === status).length;
      return `<span class="badge">${bilingual(STATUS_WORDS[status])}: ${count}</span>`;
    })
    .join("");
}

/**
 * The report as one self-contained HTML file. Arabic and right to left by
 * default; an English toggle in CSS only; screenshots inline as data URIs;
 * no script and no external resource, held by a content security policy.
 */
export function renderReportHtml(report: ScanReport, evidence: EvidenceFiles): string {
  const blocked =
    report.store.blockedNavigations.length === 0
      ? `<p>${bilingual(UI_LABELS.none)}</p>`
      : `<ul>${report.store.blockedNavigations.map((address) => `<li><span class="ltr">${escapeHtml(address)}</span></li>`).join("")}</ul>`;
  const results =
    report.results.length === 0
      ? `<p>${bilingual(UI_LABELS.noResults)}</p>`
      : report.results.map((result) => renderResult(result, evidence)).join("\n");
  const title = `${UI_LABELS.title.ar} / ${UI_LABELS.title.en}`;

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<input type="radio" name="language" id="lang-ar" class="lang-input" checked>
<input type="radio" name="language" id="lang-en" class="lang-input">
<main>
<nav class="lang-switch"><label for="lang-ar">العربية</label><label for="lang-en">English</label></nav>
<header>
<h1>${bilingual(UI_LABELS.title)}</h1>
<p><span class="verdict verdict-${escapeHtml(report.verdict)}">${bilingual(VERDICT_WORDS[report.verdict])}</span></p>
<p>${bilingual(VERDICT_MEANINGS[report.verdict])}</p>
${report.complete ? "" : `<p class="warning">${bilingual(UI_LABELS.incomplete)}</p>`}
<p class="notice">${bilingual(report.notLegalAdvice)}</p>
</header>
<section class="card">
<dl>
${row(UI_LABELS.store, addressLink(report.store.url))}
${row(UI_LABELS.pack, `<code>${escapeHtml(report.pack.id)}</code> <code>${escapeHtml(report.pack.version)}</code>`)}
${row(UI_LABELS.tool, `<span>${escapeHtml(report.product.name)}</span> <code>${escapeHtml(report.product.version)}</code>`)}
${row(UI_LABELS.startedAt, `<span class="ltr">${escapeHtml(report.startedAt)}</span>`)}
</dl>
</section>
<section class="card">
<h2>${bilingual(UI_LABELS.results)}</h2>
<p>${renderCounts(report.results)}</p>
</section>
${results}
${renderUsage(report)}
${report.paymentAttempt === undefined ? "" : renderPayment(report.paymentAttempt)}
<section class="card">
<h2>${bilingual(UI_LABELS.blockedNavigations)}</h2>
${blocked}
</section>
<footer class="notice">
<p>${bilingual(UI_LABELS.createdBy)}: ${escapeHtml(report.product.name)} ${escapeHtml(report.product.version)}</p>
</footer>
</main>
</body>
</html>
`;
}
