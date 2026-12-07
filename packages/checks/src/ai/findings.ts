import fs from "node:fs";
import path from "node:path";
import { replaceAdvisoryBlock } from "../report/advisory.js";
import type { DisclosureFile, FindingCategory, FindingsFile } from "../report/ai-files.js";
import { writeFileAtomic } from "../report/files.js";
import { ADVISORY_HEADING, type Bilingual } from "../report/text.js";
import {
  AI_LABEL,
  CATEGORY_NAMES,
  DISMISSED_LINE,
  MODEL_LINE,
  PICTURES_BESIDE,
  PICTURES_READ,
  REPORTED_NOTHING,
} from "./text.js";
import type { AiSettings, CleanedAnswer } from "./types.js";

export interface Dismissal {
  readonly pictureSha256: string;
  readonly category: FindingCategory;
}

export interface PictureReading {
  /** "evidence/screen-3.jpg" */
  readonly file: string;
  readonly sha256: string;
  /** Null when the answer was unusable or the picture was not read. */
  readonly answer: CleanedAnswer | null;
  /** The rule id of a code result this picture's page relates to, or null. Computed by the caller. */
  readonly relatesTo: string | null;
}

const PICTURE = /^evidence\/[A-Za-z0-9._-]+$/u;

/** The findings file for one run: numbered in reading order, with the dismissed ones left out. */
export function buildFindingsFile(input: {
  settings: Pick<AiSettings, "interface" | "model" | "where">;
  readings: readonly PictureReading[];
  dismissed: readonly Dismissal[];
}): FindingsFile {
  const gone = new Set(input.dismissed.map((d) => dismissKey(d.pictureSha256, d.category)));
  const reportedNothing: string[] = [];
  const findings: FindingsFile["findings"][number][] = [];
  let dismissedLeftOut = 0;
  for (const reading of input.readings) {
    if (reading.answer === null) continue;
    if (reading.answer.reportedNothing) reportedNothing.push(reading.file);
    for (const found of reading.answer.findings) {
      if (gone.has(dismissKey(reading.sha256, found.category))) {
        dismissedLeftOut += 1;
        continue;
      }
      findings.push({
        id: `f${findings.length + 1}`,
        picture: reading.file,
        pictureSha256: reading.sha256,
        category: found.category,
        region: found.region,
        note: found.note,
        relatesTo: reading.relatesTo,
      });
    }
  }
  return {
    version: "1.0",
    model: {
      interface: input.settings.interface,
      name: input.settings.model,
      where: input.settings.where,
    },
    label: AI_LABEL,
    findings,
    reportedNothing,
    dismissedLeftOut,
  };
}

function dismissKey(sha256: string, category: FindingCategory): string {
  return `${sha256}\u0000${category}`;
}

/** Writes `<dir>/ai/findings.json` atomically. */
export async function writeFindings(dir: string, file: FindingsFile): Promise<void> {
  await writeFileAtomic(
    path.join(dir, "ai", "findings.json"),
    `${JSON.stringify(file, null, 2)}\n`,
  );
}

/** Escapes text for HTML, in a text node or a quoted attribute. */
function esc(text: string): string {
  return text
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;")
    .replace(/'/gu, "&#39;");
}

/* The texts are fixed; this mirrors html.ts's bilingual spans without importing html.ts. */
function bi(text: Bilingual): string {
  return `<span data-l="ar" lang="ar">${esc(text.ar)}</span><span data-l="en" lang="en">${esc(text.en)}</span>`;
}

function percent(fraction: number): string {
  return `${(fraction * 100).toFixed(1)}%`;
}

function findingHtml(finding: FindingsFile["findings"][number]): string {
  const shot = PICTURE.test(finding.picture)
    ? `<div style="position:relative;display:inline-block"><img src="${esc(finding.picture)}" alt="">${
        finding.region === null
          ? ""
          : `<span class="ai-region" style="position:absolute;left:${percent(finding.region.x)};top:${percent(finding.region.y)};width:${percent(finding.region.w)};height:${percent(finding.region.h)}"></span>`
      }</div>`
    : "";
  return `<article class="ai-finding" data-category="${esc(finding.category)}" id="${esc(finding.id)}">
<h3>${bi(CATEGORY_NAMES[finding.category])} <small><code dir="ltr">${esc(finding.id)}</code></small></h3>
${shot}
<p dir="auto">${esc(finding.note)}</p>
</article>`;
}

function modelLineHtml(findings: FindingsFile, disclosure: DisclosureFile): string {
  const { name, interface: via } = findings.model;
  const where = MODEL_LINE(findings.model.where);
  const en = `Read by <bdi dir="ltr">${esc(name)}</bdi> (<code dir="ltr">${esc(via)}</code> interface), ${esc(where.en)}, at <bdi dir="ltr">${esc(disclosure.model.host)}</bdi>.`;
  const ar = `قرأ الصور <bdi dir="ltr">${esc(name)}</bdi> (واجهة <code dir="ltr">${esc(via)}</code>)، ${esc(where.ar)}، على <bdi dir="ltr">${esc(disclosure.model.host)}</bdi>.`;
  return `<p><span data-l="ar" lang="ar">${ar}</span><span data-l="en" lang="en">${en}</span></p>`;
}

/** The inner HTML (between the two markers) for a findings file and its disclosure. Every piece of text is escaped. */
export function renderAdvisoryInner(findings: FindingsFile, disclosure: DisclosureFile): string {
  const pictures = new Set<string>([
    ...findings.findings.map((f) => f.picture),
    ...findings.reportedNothing,
  ]);
  const parts: string[] = [
    `<h2>${bi(ADVISORY_HEADING)}</h2>`,
    `<p class="ai-label">${bi(AI_LABEL)}</p>`,
    modelLineHtml(findings, disclosure),
    `<p>${bi(PICTURES_READ(pictures.size))}</p>`,
    ...findings.findings.map(findingHtml),
  ];
  if (findings.reportedNothing.length > 0) {
    const items = findings.reportedNothing
      .map((file) => `<li><code dir="ltr">${esc(file)}</code> ${bi(REPORTED_NOTHING)}</li>`)
      .join("");
    parts.push(`<ul class="ai-nothing">${items}</ul>`);
  }
  if (findings.dismissedLeftOut > 0) {
    parts.push(`<p>${bi(DISMISSED_LINE(findings.dismissedLeftOut))}</p>`);
  }
  parts.push(`<p>${bi(PICTURES_BESIDE)}</p>`);
  return `<section id="advisory">\n${parts.join("\n")}\n</section>`;
}

/**
 * Puts the advisory block into `<dir>/report.html`, changing only the text between the markers. When the report
 * has no markers (or does not exist) writes `<dir>/ai/findings.html` instead. Never touches report.json or the junit file.
 */
export async function publishAdvisory(
  dir: string,
  findings: FindingsFile,
  disclosure: DisclosureFile,
): Promise<{ where: "report.html" | "findings.html" }> {
  const inner = renderAdvisoryInner(findings, disclosure);
  const reportPath = path.join(dir, "report.html");
  const raw = await readIfExists(reportPath);
  if (raw !== null) {
    const text = raw.toString("utf8");
    // A file that is not valid UTF-8 would change bytes on a round trip, so it is not edited.
    const replaced = Buffer.from(text, "utf8").equals(raw)
      ? replaceAdvisoryBlock(text, inner)
      : null;
    if (replaced !== null) {
      await writeFileAtomic(reportPath, replaced);
      return { where: "report.html" };
    }
  }
  await writeFileAtomic(path.join(dir, "ai", "findings.html"), standalonePage(inner));
  return { where: "findings.html" };
}

async function readIfExists(file: string): Promise<Buffer | null> {
  try {
    return await fs.promises.readFile(file);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

function standalonePage(inner: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(ADVISORY_HEADING.en)}</title>
</head>
<body>
${inner}
</body>
</html>
`;
}
