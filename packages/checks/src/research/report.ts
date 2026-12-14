import { readFile } from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic } from "../report/files.js";
import { bi, esc, SCRIPT } from "../report/html.js";
import type { Bilingual, Lang } from "../report/text.js";
import { type PathRecord, writePath } from "../run/path.js";
import { READ_LIST } from "./read-list.js";
import {
  findForbiddenKey,
  RESEARCH_FILE,
  RESEARCH_WORKLIST_FILE,
  type ResearchFile,
  ResearchFileSchema,
  type StoriesFile,
  StoriesFileSchema,
} from "./schema.js";
import {
  AGENT_ROUTE_NOTE,
  andMore,
  DO_NOT_COMMIT_OR_PUBLISH,
  EGRESS_CHECKED,
  ENDED_BECAUSE_LABEL,
  NO_PICTURES_KEPT,
  NO_READ_SENT,
  NO_RULE_RUN,
  NO_VERDICT_NOT_YOURS,
  NOT_LEGAL_ADVICE,
  NOT_REACHED,
  NOT_YOUR_SITE,
  OWN_SITE_HINT,
  profileLine,
  READS_SENT,
  READS_TITLE,
  REFUSED_REASON_LABEL,
  REFUSED_REASONS,
  RESEARCH_KIND_LABEL,
  RESEARCH_LABEL,
  RESEARCH_PAGE_KINDS,
  RESEARCH_TITLE,
  type ResearchPageKind,
  ROBOTS_NOT_PERMISSION,
  STORIES_LABEL,
  UNTRUSTED_TEXT_NOTE,
  WALL_LABEL,
  WALL_NOTE,
} from "./text.js";

/*
 * The research report (spec 009, T025): research.json, research.html and path.json in the visit folder.
 * The HTML is one offline file in Arabic and English with the switch the other reports have; every
 * sentence it states comes from research/text.ts, and every text taken from the site is escaped and
 * sits under the untrusted note. It holds no verdict of any kind.
 */

/** The report's file name in the visit folder. */
export const RESEARCH_HTML = "research.html";

/** A picture the report may name: `evidence/<plain file name>`, the only shape the path reader accepts. */
const EVIDENCE_REF = /^evidence\/[A-Za-z0-9._-]+$/u;

/** The links_out reasons, in the order the report shows them (contracts/report.md). */
const LINK_REASONS = [
  "off_site",
  "robots",
  "variant",
  "action",
  "file",
  "never",
  "budget",
] as const;
type LinkReason = (typeof LINK_REASONS)[number];

/** The refusals a page or a visit counted, each with its words; a file written before spec 011 has fewer. */
function refusalItems(counts: ResearchFile["refused_requests"], zeros: boolean): string {
  return REFUSED_REASONS.flatMap((reason) => {
    const n = counts[reason];
    if (n === undefined || (n === 0 && !zeros)) return [];
    return [`<li>${code(reason)} ${bi(REFUSED_REASON_LABEL[reason])}: ${count(n)}</li>`];
  }).join("");
}

const ENTRY_LABEL = new Map(READ_LIST.map((entry) => [entry.id, entry.label]));

/** A page's read `POST`s: where each went and which kind of read it was; nothing of what it carried. */
function readsHtml(page: ResearchFile["pages"][number]): string {
  const reads = page.read_posts;
  if (reads === undefined) return "";
  const list = reads.map(
    (read) =>
      `${ltr(read.host)} ${code(read.path)} — ${bi(ENTRY_LABEL.get(read.entry) ?? READS_TITLE)}`,
  );
  const more = page.read_posts_more ?? 0;
  if (more > 0) list.push(bi(andMore(more)));
  return `<p class="meta">${bi(READS_TITLE)}: ${list.length === 0 ? bi(UI.none) : list.join(", ")}</p>`;
}

type Page = ResearchFile["pages"][number];

/** Why a link was not followed, in the summary's words; a reason the contract names keeps its words. */
const SKIP_WORDS: Record<LinkReason, Bilingual> = {
  off_site: { ar: "نطاق آخر", en: "other domain" },
  robots: { ar: "robots", en: "robots" },
  variant: { ar: "متغيّر", en: "variant" },
  action: { ar: "action", en: "action" },
  file: { ar: "file", en: "file" },
  never: { ar: "never", en: "never" },
  budget: { ar: "budget", en: "budget" },
};

/** Headings and field labels of the page; the sentences themselves all come from research/text.ts. */
const UI = {
  site: { ar: "الموقع", en: "Site" },
  address: { ar: "عنوان البداية", en: "Start address" },
  date: { ar: "التاريخ", en: "Date" },
  ended: { ar: "لماذا انتهت الزيارة", en: "Why it ended" },
  reached: { ar: "ما وُصِل إليه بتتبّع الروابط", en: "What was reached by following links" },
  kind: { ar: "النوع", en: "Kind" },
  firstPage: { ar: "أول صفحة من هذا النوع", en: "First page of the kind" },
  steps: { ar: "خطوات الروابط", en: "Link steps" },
  pages: { ar: "الصفحات التي فُتحت", en: "Pages opened" },
  pageTitle: { ar: "عنوان الصفحة", en: "Page title" },
  stepsFromStart: { ar: "الخطوات من صفحة البداية", en: "Steps from the start page" },
  linksTo: { ar: "روابطها إلى صفحات فُتحت", en: "Links to pages that were opened" },
  linksOut: { ar: "روابط لم تُتبَّع، بعددها", en: "Links not followed, by count" },
  wall: { ar: "حاجز", en: "Wall" },
  tracking: { ar: "التتبّع", en: "Tracking" },
  consent: { ar: "إشعار الموافقة", en: "Consent notice" },
  consentButtons: {
    ar: "أزرار الإشعار كما كتبها الموقع",
    en: "Notice buttons as the site writes them",
  },
  ownCalls: { ar: "نداءات الموقع الأولى (GET)", en: "The site's own calls (GET)" },
  refusedHere: {
    ar: "طلبات رفضها الزائر من هذه الصفحة",
    en: "Requests the visit refused from this page",
  },
  picture: { ar: "صورة الصفحة", en: "Page picture" },
  walls: { ar: "الحواجز", en: "Walls" },
  refusals: { ar: "الطلبات التي رفضها الزائر، بعددها", en: "Requests the visit refused, by count" },
  skipped: { ar: "روابط لم تُتبَّع", en: "Links not followed" },
  total: { ar: "المجموع", en: "Total" },
  via: { ar: "عبر", en: "via" },
  trackingSection: { ar: "التتبّع وإشعارات الموافقة", en: "Tracking and consent notices" },
  trackingNames: {
    ar: "أسماء خدمات التتبّع كما تسمّيها الحزمة",
    en: "Tracking service names, as the pack names them",
  },
  consentSeen: { ar: "صفحات أظهرت إشعار موافقة", en: "Pages that showed a consent notice" },
  hosts: { ar: "المضيفون", en: "Hosts" },
  scope: { ar: "النطاق الذي بقيت فيه الزيارة", en: "The domain the visit stayed in" },
  sharedPlatform: { ar: "نطاق منصة مشتركة", en: "a shared platform domain" },
  hostCol: { ar: "المضيف", en: "Host" },
  pagesCol: { ar: "صفحات فُتحت منها", en: "Pages opened from it" },
  subresource: {
    ar: "مضيفون طلبتها الصفحات لطلبات فرعية فقط",
    en: "Hosts contacted for sub-requests only",
  },
  budgets: { ar: "حدود الزيارة", en: "Visit budgets" },
  budgetPages: { ar: "الصفحات", en: "Pages" },
  budgetMinutes: { ar: "الدقائق", en: "Minutes" },
  pause: { ar: "التوقف بين تحميل الصفحات (بالملي ثانية)", en: "Pause between page loads (ms)" },
  pageTimeout: {
    ar: "أقصى وقت لتحميل صفحة واحدة (بالملي ثانية)",
    en: "One page load cut off after (ms)",
  },
  ceilings: { ar: "الحد القصوى المسموح", en: "Allowed ceiling" },
  duty: { ar: "المسؤولية", en: "Responsibility" },
  storiesFile: { ar: "الملف", en: "File" },
  model: { ar: "النموذج", en: "Model" },
  instructions: { ar: "بصمة التعليمات (sha256)", en: "Instructions hash (sha256)" },
  picturesSent: { ar: "الصور التي أُرسِلت", en: "Pictures sent" },
  none: { ar: "لا شيء", en: "none" },
} as const satisfies Record<string, Bilingual>;

/** The report's own styles: the other reports' look, without their verdict badges. */
const STYLE = `
:root{color-scheme:light dark;--bg:#fff;--fg:#1b1b1f;--mute:#5b5b66;--line:#d9d9e0;--card:#f7f7fa;--warn:#8a5a00}
@media (prefers-color-scheme:dark){:root{--bg:#141418;--fg:#ececf1;--mute:#a4a4b0;--line:#34343c;--card:#1c1c22;--warn:#f0c060}}
*{box-sizing:border-box}body{margin:0;font:16px/1.55 system-ui,"Segoe UI",Tahoma,"Noto Naskh Arabic",sans-serif;background:var(--bg);color:var(--fg)}
main{max-width:60rem;margin:0 auto;padding:1.5rem 1rem 4rem}
html[lang=ar] [data-l=en],html[lang=en] [data-l=ar]{display:none}
h1{font-size:1.6rem;margin:0}h2{font-size:1.2rem;margin:2rem 0 .75rem}h3{font-size:1.05rem;margin:1.25rem 0 .5rem}
.top{display:flex;flex-wrap:wrap;gap:1rem;justify-content:space-between;align-items:flex-start}
.meta{color:var(--mute);margin:.25rem 0;font-size:.95rem}
.label{font-weight:700;border:1px solid var(--line);background:var(--card);border-radius:.4rem;padding:.5rem .75rem;margin:.75rem 0}
.warn{color:var(--warn);margin:.25rem 0}
.lang button{margin-inline-end:.25rem}
button{font:inherit;padding:.35rem .8rem;border:1px solid var(--line);background:var(--card);color:var(--fg);border-radius:.4rem;cursor:pointer}
table{border-collapse:collapse;width:100%}th,td{text-align:start;border-bottom:1px solid var(--line);padding:.35rem .5rem}
ul.counts{display:flex;flex-wrap:wrap;gap:.5rem;list-style:none;margin:.25rem 0;padding:0}
ul.counts li{border:1px solid var(--line);border-radius:.4rem;padding:.2rem .6rem}
.result{border:1px solid var(--line);border-radius:.6rem;padding:.9rem 1rem;margin:.75rem 0;background:var(--card)}
.result header{display:flex;flex-wrap:wrap;gap:.4rem .6rem;align-items:center}
img{max-width:min(100%,26rem);height:auto;border:1px solid var(--line);border-radius:.4rem}
`;

/** Escaped text in a `<bdi>`, so site text keeps its direction and cannot become markup. */
function plain(value: string): string {
  return `<bdi>${esc(value)}</bdi>`;
}

/** Escaped text in a left-to-right `<bdi>`: an address, a host or a path. */
function ltr(value: string): string {
  return `<bdi dir="ltr">${esc(value)}</bdi>`;
}

/** Escaped text in a left-to-right `<code>`: an identifier of the record. */
function code(value: string): string {
  return `<code dir="ltr">${esc(value)}</code>`;
}

function count(value: number): string {
  return `<bdi>${value}</bdi>`;
}

function notice(): string {
  return `<p class="warn">${bi(UNTRUSTED_TEXT_NOTE)}</p>`;
}

/**
 * A page photograph as the report and path record name it: a relative name under `evidence/`. A
 * picture whose value is not such a plain name shows as no picture at all, so a hostile record
 * cannot point the reader's browser anywhere else.
 */
function evidenceRef(picture: string | null): string | null {
  if (picture === null) return null;
  const ref = picture.startsWith("evidence/") ? picture : `evidence/${picture}`;
  return EVIDENCE_REF.test(ref) ? ref : null;
}

/**
 * One row per page kind except `unknown` (contracts/report.md rule 3). A kind the record's reach
 * array lacks is filled from its own pages, so the table never claims a kind is unreachable while a
 * page of it is listed.
 */
function reachRows(record: ResearchFile): ResearchFile["reach"] {
  const byKind = new Map<ResearchPageKind, ResearchFile["reach"][number]>();
  for (const row of record.reach) byKind.set(row.kind, row);
  const firstById = new Map<ResearchPageKind, string>();
  for (const page of record.pages) {
    if (page.kind === "unknown" || firstById.has(page.kind)) continue;
    firstById.set(page.kind, page.id);
  }
  const kinds = RESEARCH_PAGE_KINDS.filter((kind) => kind !== "unknown");
  return kinds.map((kind) => {
    const row = byKind.get(kind);
    if (row !== undefined) return row;
    const pageId = firstById.get(kind);
    if (pageId === undefined) return { kind, reached: false, first_page: null, steps: 0 };
    const page = record.pages.find((entry) => entry.id === pageId);
    return {
      kind,
      reached: true,
      first_page: pageId,
      steps: page === undefined ? 0 : page.steps_from_start,
    };
  });
}

function headHtml(record: ResearchFile): string {
  return `<div class="top">
  <div>
    <h1>${bi(RESEARCH_TITLE)}</h1>
    <p class="label">${bi(RESEARCH_LABEL)}</p>
    <p class="meta">${bi(UI.site)}: ${ltr(record.host)} · ${bi(UI.address)}: ${ltr(record.address)}</p>
    <p class="meta">${bi(UI.date)}: ${plain(record.started.slice(0, 10))} · ${bi(UI.ended)}: ${bi(ENDED_BECAUSE_LABEL[record.ended_because])}</p>
    <p class="warn">${bi(NOT_YOUR_SITE)}</p>
    ${record.egress === "checked" ? `<p class="meta">${bi(EGRESS_CHECKED)}</p>` : ""}
  </div>
  <div class="lang"><button type="button" data-set-lang="ar" lang="ar">العربية</button><button type="button" data-set-lang="en" lang="en">English</button></div>
</div>`;
}

function reachedHtml(record: ResearchFile): string {
  const rows = reachRows(record)
    .map((row) => {
      const where = row.first_page === null ? "—" : code(row.first_page);
      const how = row.reached ? count(row.steps) : bi(NOT_REACHED);
      return `<tr><td>${bi(RESEARCH_KIND_LABEL[row.kind])}</td><td>${where}</td><td>${how}</td></tr>`;
    })
    .join("");
  return `<section><h2>${bi(UI.reached)}</h2><table><thead><tr><th>${bi(UI.kind)}</th><th>${bi(UI.firstPage)}</th><th>${bi(UI.steps)}</th></tr></thead><tbody>${rows}</tbody></table></section>`;
}

function pictureHtml(page: Page, record: ResearchFile): string {
  const ref = evidenceRef(page.picture);
  if (record.pictures === "kept" && ref !== null) {
    return `<img src="${esc(ref)}" alt="${esc(page.id)}">`;
  }
  return bi(NO_PICTURES_KEPT);
}

function pageHtml(page: Page, record: ResearchFile): string {
  const links =
    page.links_to.length === 0 ? bi(UI.none) : page.links_to.map((id) => code(id)).join(", ");
  const notFollowed = LINK_REASONS.flatMap((reason) => {
    const n = page.links_out[reason];
    return n === 0 ? [] : [`<li>${code(reason)}: ${count(n)}</li>`];
  }).join("");
  const wall =
    page.wall === null
      ? ""
      : `<p class="meta">${bi(UI.wall)}: ${bi(WALL_LABEL[page.wall.kind])} · ${code(page.wall.page)}</p>`;
  const tracking =
    page.tracking.length === 0
      ? ""
      : `<p class="meta">${bi(UI.tracking)}: ${page.tracking.map((name) => plain(name)).join(", ")}</p>`;
  const consent =
    page.consent.seen === false
      ? ""
      : `<p class="meta">${bi(UI.consent)} — ${bi(UI.consentButtons)}: ${
          page.consent.buttons.length === 0
            ? bi(UI.none)
            : page.consent.buttons.map((label) => plain(label)).join(", ")
        }</p>`;
  const ownCalls =
    page.own_calls.length === 0
      ? ""
      : `<p class="meta">${bi(UI.ownCalls)}: ${page.own_calls
          .map((call) => `${ltr(call.host)} ${code(call.path)}`)
          .join(", ")}</p>`;
  const refusedHere = refusalItems(page.refused_requests, false);
  return `<article class="result" id="${esc(page.id)}">
  <header>${code(page.id)} · ${bi(RESEARCH_KIND_LABEL[page.kind])}</header>
  <p class="meta">${bi(UI.address)}: ${ltr(page.address)}</p>
  <p class="meta">${bi(UI.pageTitle)}: ${plain(page.title)}</p>
  <p class="meta">${bi(UI.stepsFromStart)}: ${count(page.steps_from_start)}</p>
  <p class="meta">${bi(UI.linksTo)}: ${links}</p>
  ${notFollowed === "" ? "" : `<p class="meta">${bi(UI.linksOut)}</p><ul class="counts">${notFollowed}</ul>`}
  ${wall}
  ${tracking}
  ${consent}
  ${ownCalls}
  ${readsHtml(page)}
  ${refusedHere === "" ? "" : `<p class="meta">${bi(UI.refusedHere)}</p><ul class="counts">${refusedHere}</ul>`}
  <p class="meta">${bi(UI.picture)}: ${pictureHtml(page, record)}</p>
</article>`;
}

function pagesHtml(record: ResearchFile): string {
  const pages =
    record.pages.length === 0
      ? `<p>${bi(UI.none)}</p>`
      : record.pages.map((page) => pageHtml(page, record)).join("\n");
  return `<section><h2>${bi(UI.pages)}</h2>${notice()}${pages}</section>`;
}

function wallsHtml(record: ResearchFile): string {
  const walls =
    record.walls.length === 0
      ? `<p>${bi(UI.none)}</p>`
      : record.walls
          .map(
            (wall) =>
              `<article class="result"><header><span class="warn">${bi(WALL_LABEL[wall.kind])}</span> ${code(wall.page)} · ${ltr(wall.host)}</header><p>${bi(WALL_NOTE)}</p></article>`,
          )
          .join("\n");
  const refusals = refusalItems(record.refused_requests, true);
  const reads =
    record.read_posts === undefined
      ? ""
      : record.read_posts.sent === 0
        ? `<p class="meta">${bi(NO_READ_SENT)}</p>`
        : `<p class="meta">${bi(READS_SENT)}: ${count(record.read_posts.sent)}</p>`;
  const skipped =
    record.skipped.kept.length === 0
      ? `<p>${bi(UI.none)}</p>`
      : `<ul>${record.skipped.kept
          .map(
            (item) =>
              `<li>${code(item.from)} → ${ltr(item.address)} · ${code(item.reason)} · ${bi(UI.via)} ${code(item.via)}</li>`,
          )
          .join("")}</ul>`;
  return `<section><h2>${bi(UI.walls)}</h2>${notice()}${walls}
  ${reads}
  <h3>${bi(UI.refusals)}</h3><ul class="counts">${refusals}</ul>
  <h3>${bi(UI.skipped)}</h3>${skipped}<p class="meta">${bi(UI.total)}: ${count(record.skipped.total)}</p></section>`;
}

function trackingHtml(record: ResearchFile): string {
  const names: string[] = [];
  for (const page of record.pages) {
    for (const name of page.tracking) if (!names.includes(name)) names.push(name);
  }
  const namesBlock =
    names.length === 0
      ? `<p>${bi(UI.none)}</p>`
      : `<p>${names.map((name) => plain(name)).join(", ")}</p>`;
  const consentPages = record.pages.filter((page) => page.consent.seen);
  const consentBlock =
    consentPages.length === 0
      ? `<p>${bi(UI.none)}</p>`
      : consentPages
          .map(
            (page) =>
              `<p class="meta">${code(page.id)}: ${
                page.consent.buttons.length === 0
                  ? bi(UI.none)
                  : page.consent.buttons.map((label) => plain(label)).join(", ")
              }</p>`,
          )
          .join("");
  return `<section><h2>${bi(UI.trackingSection)}</h2>${notice()}
  <h3>${bi(UI.trackingNames)}</h3>${namesBlock}
  <h3>${bi(UI.consentSeen)}</h3>${consentBlock}</section>`;
}

function hostsHtml(record: ResearchFile): string {
  const rows = record.hosts
    .map(
      (host) =>
        `<tr><td>${ltr(host.host)}</td><td>${code(host.robots)}</td><td>${count(host.pages)}</td></tr>`,
    )
    .join("");
  const table =
    rows === ""
      ? `<p>${bi(UI.none)}</p>`
      : `<table><thead><tr><th>${bi(UI.hostCol)}</th><th>robots</th><th>${bi(UI.pagesCol)}</th></tr></thead><tbody>${rows}</tbody></table>`;
  const subs =
    record.subresource_hosts.length === 0
      ? bi(UI.none)
      : record.subresource_hosts.map((host) => ltr(host)).join(", ");
  return `<section><h2>${bi(UI.hosts)}</h2>${notice()}
  <p class="meta">${bi(UI.scope)}: ${code(record.scope.domain)}${
    record.scope.shared_platform ? ` · ${bi(UI.sharedPlatform)}` : ""
  }</p>
  ${table}
  <p class="meta">${bi(UI.subresource)}: ${subs}</p></section>`;
}

function budgetsHtml(record: ResearchFile): string {
  const b = record.budgets;
  return `<section><h2>${bi(UI.budgets)}</h2><ul class="counts">
  <li>${bi(UI.budgetPages)}: ${count(b.pages)}</li>
  <li>${bi(UI.budgetMinutes)}: ${count(b.minutes)}</li>
  <li>${bi(UI.pause)}: ${count(b.pause_ms)}</li>
  <li>${bi(UI.pageTimeout)}: ${count(b.page_timeout_ms)}</li>
  <li>${bi(UI.ceilings)} ${bi(UI.budgetPages)}: ${count(b.ceilings.pages)}</li>
  <li>${bi(UI.ceilings)} ${bi(UI.budgetMinutes)}: ${count(b.ceilings.minutes)}</li>
  </ul></section>`;
}

function dutyHtml(record: ResearchFile): string {
  return `<section><h2>${bi(UI.duty)}</h2>
  <p>${bi(NOT_LEGAL_ADVICE)}</p>
  <p>${bi(ROBOTS_NOT_PERMISSION)}</p>
  <p>${bi(DO_NOT_COMMIT_OR_PUBLISH)}</p>
  <p>${bi(NO_VERDICT_NOT_YOURS)}</p>
  <p>${bi(NO_RULE_RUN)}</p>
  <p class="meta">${bi(profileLine(record.profile))}</p>
  ${record.own_site_hint ? `<p class="meta">${bi(OWN_SITE_HINT)}</p>` : ""}
</section>`;
}

/**
 * What the stories section holds: on the api route the file's contents when
 * `research-stories.json` sits in the folder and parses (the reference alone when it does not,
 * so a removed file, FR-019, takes the items away and nothing else), and on the agent route —
 * the record's `stories` is null but the worklist sits in the folder — the cannot-check sentence
 * instead (FR-018). With neither file there is no section at all.
 */
type StoriesSection =
  | {
      readonly kind: "file";
      readonly ref: NonNullable<ResearchFile["stories"]>;
      readonly file: StoriesFile | null;
    }
  | { readonly kind: "agent" };

async function storiesSectionOf(
  folder: string,
  record: ResearchFile,
): Promise<StoriesSection | null> {
  if (record.stories !== null) {
    let file: StoriesFile | null = null;
    try {
      const text = await readFile(path.join(folder, record.stories.file), "utf8");
      file = StoriesFileSchema.parse(JSON.parse(text) as unknown);
    } catch {
      file = null;
    }
    return { kind: "file", ref: record.stories, file };
  }
  try {
    await readFile(path.join(folder, RESEARCH_WORKLIST_FILE), "utf8");
    return { kind: "agent" };
  } catch {
    return null;
  }
}

function storiesHtml(section: StoriesSection): string {
  if (section.kind === "agent") {
    return `<section><h2>${bi(STORIES_LABEL)}</h2><p>${bi(AGENT_ROUTE_NOTE)}</p></section>`;
  }
  const head = `<section><h2>${bi(section.ref.label)}</h2><p class="meta">${bi(UI.storiesFile)}: ${code(section.ref.file)}</p>`;
  const file = section.file;
  if (file === null) return `${head}</section>`;
  // Every item is plain escaped text: a hostile note cannot become markup or a command.
  const items = file.items
    .map(
      (item) =>
        `<li>${code(item.id)} · ${code(item.kind)} · ${code(item.page)} — ${plain(item.text)}</li>`,
    )
    .join("");
  return `${head}
  <p class="meta">${bi(UI.model)}: ${plain(file.model)}</p>
  <p class="meta">${bi(UI.instructions)}: ${code(file.instructions_sha256)}</p>
  <p class="meta">${bi(UI.picturesSent)}: ${count(file.pictures_sent)}</p>
  <ul>${items}</ul>
</section>`;
}

/**
 * One offline HTML page for the visit: no network load, Arabic and English together with the
 * language switch. Sections in the order of contracts/report.md; the label, the site, the date and
 * the not-your-site words sit above every section.
 */
function renderResearchHtml(
  record: ResearchFile,
  lang: Lang,
  stories: StoriesSection | null,
): string {
  return `<!doctype html>
<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>${esc(RESEARCH_TITLE.en)} · Meyar</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${headHtml(record)}
${reachedHtml(record)}
${pagesHtml(record)}
${wallsHtml(record)}
${trackingHtml(record)}
${hostsHtml(record)}
${budgetsHtml(record)}
${dutyHtml(record)}
${stories === null ? "" : storiesHtml(stories)}
</main>
<script>${SCRIPT}</script>
</body>
</html>
`;
}

/**
 * The pages in the order the visit opened them, rebuilt by walking `links_to` from the start page
 * breadth-first, ties in link order (the walk's own order); a page no opened link leads to is kept
 * last, in record order.
 */
function visitOrder(pages: ResearchFile["pages"]): ResearchFile["pages"] {
  const byId = new Map<string, Page>();
  for (const page of pages) if (!byId.has(page.id)) byId.set(page.id, page);
  const start = pages.find((page) => page.steps_from_start === 0) ?? pages[0];
  if (start === undefined) return [];
  const ordered: ResearchFile["pages"] = [];
  const seen = new Set<string>([start.id]);
  const queue: Page[] = [start];
  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head];
    if (current === undefined) continue;
    ordered.push(current);
    for (const id of current.links_to) {
      const linked = byId.get(id);
      if (linked === undefined || seen.has(linked.id)) continue;
      seen.add(linked.id);
      queue.push(linked);
    }
  }
  for (const page of pages) if (!seen.has(page.id)) ordered.push(page);
  return ordered;
}

/**
 * The path record exactly as the explorer writes it (run/path.ts): one screen per opened page, no
 * presses — a research visit presses nothing. The picture is the evidence-relative name only when
 * the shape the path reader accepts holds; otherwise no picture is recorded.
 */
function pathRecordOf(record: ResearchFile): PathRecord {
  return {
    version: "1.0",
    platform: "web",
    startedAt: record.started,
    screens: visitOrder(record.pages).map((page) => ({
      id: page.id,
      scenario: "research",
      page: page.kind,
      picture: evidenceRef(page.picture),
      size: null,
      contactTyped: false,
    })),
    presses: [],
  };
}

export interface ResearchReportOptions {
  /** The validated visit record (data-model.md); it is never written unless the schema takes it. */
  readonly record: ResearchFile;
  /** The visit folder (research/folder.ts) the three files are written into. */
  readonly folder: string;
  /** The report's first view; both languages are in the file, the switch changes the view. */
  readonly lang: Lang;
}

/**
 * Writes research.json, research.html and path.json into the visit folder. The record is checked
 * (strict schema, and no forbidden key at any depth) before anything is written, so a record that
 * would carry a verdict leaves the folder exactly as it was.
 */
export async function writeResearchReport(options: ResearchReportOptions): Promise<void> {
  const forbidden = findForbiddenKey(options.record);
  if (forbidden !== null) throw new Error(`The record holds a forbidden key: ${forbidden}`);
  const valid = ResearchFileSchema.parse(options.record);
  // The stories section reads the folder's stories or worklist file, so it must be built before
  // anything is written; it changes no other section (FR-019).
  const stories = await storiesSectionOf(options.folder, valid);
  await writeFileAtomic(path.join(options.folder, RESEARCH_FILE), JSON.stringify(valid, null, 2));
  await writeFileAtomic(
    path.join(options.folder, RESEARCH_HTML),
    renderResearchHtml(valid, options.lang, stories),
  );
  if (!(await writePath(options.folder, pathRecordOf(valid)))) {
    throw new Error("The path record could not be written");
  }
}

function duration(seconds: number, lang: Lang): string {
  const minutes = Math.floor(seconds / 60);
  if (lang === "en") return minutes > 0 ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
  return minutes > 0 ? `${minutes} د ${seconds % 60} ث` : `${seconds} ث`;
}

/** The links not followed, totalled over the pages, with the non-zero reasons in the summary's words. */
function linksNotFollowed(record: ResearchFile, lang: Lang): { total: number; parts: string[] } {
  const byReason = new Map<LinkReason, number>();
  let total = 0;
  for (const page of record.pages) {
    for (const reason of LINK_REASONS) {
      const n = page.links_out[reason];
      if (n === 0) continue;
      byReason.set(reason, (byReason.get(reason) ?? 0) + n);
      total += n;
    }
  }
  const parts = LINK_REASONS.flatMap((reason) => {
    const n = byReason.get(reason);
    return n === undefined ? [] : [`${SKIP_WORDS[reason][lang]} ${n}`];
  });
  return { total, parts };
}

function stepWord(steps: number, lang: Lang): string {
  if (lang === "en") return steps === 1 ? "step" : "steps";
  return steps === 1 ? "خطوة" : "خطوات";
}

/** The summary's line on read `POST`s: how many went out, and any refused at a cap or unread. */
function readLines(record: ResearchFile, lang: Lang): string[] {
  if (record.read_posts === undefined) return [];
  const { sent } = record.read_posts;
  const parts = [
    sent === 0
      ? NO_READ_SENT[lang]
      : lang === "en"
        ? `Read requests (POST) sent: ${sent}.`
        : `طلبات القراءة (POST) المرسلة: ${sent}.`,
  ];
  const {
    read_cap: capped = 0,
    body_unreadable: unread = 0,
    bypassed = 0,
  } = record.refused_requests;
  if (capped > 0) {
    parts.push(
      lang === "en"
        ? `Refused at a cap: ${capped} (read_cap).`
        : `رُفض عند الحد: ${capped} (read_cap).`,
    );
  }
  if (unread > 0) {
    parts.push(
      lang === "en"
        ? `Refused unread: ${unread} (body_unreadable).`
        : `رُفض لتعذّر قراءته: ${unread} (body_unreadable).`,
    );
  }
  if (bypassed > 0) {
    parts.push(
      lang === "en"
        ? `Did not pass the egress point: ${bypassed} (bypassed).`
        : `لم يمرّ بمنفذ الخروج: ${bypassed} (bypassed).`,
    );
  }
  return [parts.join(" ")];
}

/**
 * The terminal summary of contracts/cli.md, from the record alone. The contract's "Report:
 * <path>/research.html" line is not here because the record does not carry the folder path; the
 * command, which knows it, prints that line itself.
 */
export function researchSummaryLines(record: ResearchFile, lang: Lang): string[] {
  const elapsed = Date.parse(record.ended) - Date.parse(record.started);
  const seconds = Number.isFinite(elapsed) ? Math.max(0, Math.round(elapsed / 1000)) : 0;
  const notFollowed = linksNotFollowed(record, lang);
  const opened = record.pages.length;
  const notFollowedText =
    notFollowed.total === 0
      ? lang === "en"
        ? "no links not followed"
        : "ولم يُترك أي رابط دون تتبّع"
      : lang === "en"
        ? `${notFollowed.total} ${notFollowed.total === 1 ? "link" : "links"} not followed (${notFollowed.parts.join(", ")})`
        : `ولم تُتبَّع ${notFollowed.total} ${notFollowed.total === 1 ? "رابط" : "روابط"} (${notFollowed.parts.join("، ")})`;
  const openedText =
    opened === 0
      ? lang === "en"
        ? "0 pages opened"
        : "لم تُفتح أي صفحة"
      : lang === "en"
        ? `${opened} pages opened`
        : `فُتحت ${opened} صفحة`;
  const first =
    lang === "en"
      ? `Visited ${record.host} in ${duration(seconds, lang)}: ${openedText} (budget ${record.budgets.pages}), ${notFollowedText}.`
      : `زيارة بحثية إلى ${record.host} في ${duration(seconds, lang)}: ${openedText} (الحد ${record.budgets.pages})، ${notFollowedText}.`;
  const reached = reachRows(record)
    .map((row) => {
      const name = lang === "en" ? row.kind : RESEARCH_KIND_LABEL[row.kind].ar;
      return row.reached
        ? `${name} ${row.steps} ${stepWord(row.steps, lang)}`
        : `${name} ${NOT_REACHED[lang]}`;
    })
    .join(", ");
  const second =
    lang === "en"
      ? `Reached by following links: ${reached}.`
      : `ما وُصِل إليه بتتبّع الروابط: ${reached}.`;
  const walls =
    record.walls.length === 0
      ? lang === "en"
        ? "none"
        : "لا شيء"
      : record.walls.map((wall) => WALL_LABEL[wall.kind][lang]).join(", ");
  const pictures =
    // The contract's summary says the record's own word (deleted | kept); the Arabic drafts follow it.
    record.pictures === "kept"
      ? lang === "en"
        ? "kept"
        : "محفوظة"
      : lang === "en"
        ? "deleted"
        : "محذوفة";
  const third =
    lang === "en"
      ? `Walls: ${walls}. Refused requests that could change the site: ${record.refused_requests.not_get}. Pictures: ${pictures}.`
      : `الحواجز: ${walls}. الطلبات المرفوضة التي يمكن أن تغيّر الموقع: ${record.refused_requests.not_get}. الصور: ${pictures}.`;
  // A refused redirect or sub-request is named by its reason, so a visit that opened nothing says why.
  const { not_public: notPublic, off_scope: offScope } = record.refused_requests;
  const refusedAway =
    notPublic + offScope === 0
      ? []
      : [
          lang === "en"
            ? `Refused as not public: ${notPublic} (not_public). Refused as another site: ${offScope} (off_scope).`
            : `رُفض لأنه غير عام: ${notPublic} (not_public). رُفض لأنه موقع آخر: ${offScope} (off_scope).`,
        ];
  const last =
    lang === "en"
      ? "Every line above was observed from public pages by an automated visit."
      : "كل ما سبق مُلاحَظ من صفحات عامة بزيارة آلية.";
  return [first, second, third, ...refusedAway, ...readLines(record, lang), last];
}
